// =============================================================
// Shared test doubles for `js/games/gamesRepository.js`.
//
// Replaces `js/firebase.js` (Auth + Firestore) and
// `js/games/gamesApiClient.js` with in-memory doubles via
// `mock.module` (flag `--experimental-test-module-mocks`), following
// the pattern of `tests/series/repository-helpers.mjs`.
//
// No external dependencies: `node:test` plus a Map-backed store
// keyed by document path. The Firestore double keeps the same
// ownership semantics the repository relies on:
//   - `set` replaces the document, `update` merges a patch;
//   - `writeBatch` records committed operations per commit;
//   - `runTransaction` reads and writes the latest stored value.
// =============================================================

import { mock } from "node:test";

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;
const API_CLIENT_URL = new URL(
  "../../js/games/gamesApiClient.js",
  import.meta.url
).href;

export const UID = "test-uid";
export const DAY_MS = 24 * 60 * 60 * 1000;

// -------------------------------------------------------------
// In-memory database state
// -------------------------------------------------------------

/** Document path → shallow document data. */
const store = new Map();
let autoId = 0;

/** Committed `writeBatch` calls in order: `{ sets, updates, deletes }`. */
export const batches = [];

export const auth = { currentUser: { uid: UID } };
export const db = Object.freeze({ __fake: "firestore" });

/** Responses and recorded calls of the mocked API client. */
export const apiState = {
  ownedSteam: null,
  additions: null,
  detail: null,
  search: null,
  rawgConfigured: true,
  calls: { ownedSteam: [], additions: [], detail: [], search: [] },
};

/** Changes (`null` means no session) or restores the current user. */
export function setUser(uid) {
  auth.currentUser = uid === null ? null : { uid };
}

/** Clears the database, batch log and API double state. */
export function resetStore() {
  store.clear();
  batches.length = 0;
  autoId = 0;

  apiState.ownedSteam = null;
  apiState.additions = null;
  apiState.detail = null;
  apiState.search = null;
  apiState.rawgConfigured = true;
  apiState.calls.ownedSteam.length = 0;
  apiState.calls.additions.length = 0;
  apiState.calls.detail.length = 0;
  apiState.calls.search.length = 0;
}

// -------------------------------------------------------------
// API client controls
// -------------------------------------------------------------

/** Sets the `/owned` response (value or `(steamId) => value`). */
export function setOwnedSteamResponse(valueOrFactory) {
  apiState.ownedSteam = valueOrFactory;
}

export function getOwnedSteamCalls() {
  return [...apiState.calls.ownedSteam];
}

/** Sets the `/additions` response (value or `(rawgId) => value`). */
export function setRawgAdditionsResponse(valueOrFactory) {
  apiState.additions = valueOrFactory;
}

export function getRawgAdditionsCalls() {
  return [...apiState.calls.additions];
}

/** Sets the RAWG detail response (value or `(rawgId) => value`). */
export function setRawgDetailResponse(valueOrFactory) {
  apiState.detail = valueOrFactory;
}

export function getRawgDetailCalls() {
  return [...apiState.calls.detail];
}

/** Toggles `isRawgConfigured()` inside the API client double. */
export function setRawgConfigured(configured) {
  apiState.rawgConfigured = configured === true;
}

/** Sets the `searchRawgGames` response (value or `(query) => value`). */
export function setRawgSearchResponse(valueOrFactory) {
  apiState.search = valueOrFactory;
}

export function getRawgSearchCalls() {
  return [...apiState.calls.search];
}

// -------------------------------------------------------------
// Sentinels and timestamps
// -------------------------------------------------------------

/** `serverTimestamp()`: recognizable sentinel readable as "now". */
export function serverTimestamp() {
  return {
    __serverTimestamp: true,
    toMillis: () => Date.now(),
  };
}

export function isServerTimestamp(value) {
  return Boolean(value && value.__serverTimestamp === true);
}

/** Fixed timestamp, useful to seed cached docs. */
export function fakeTimestamp(millis) {
  return {
    __timestamp: true,
    toMillis: () => millis,
    valueOf: () => millis,
  };
}

/** Whether a timestamp is within `toleranceMs` of the current time. */
export function isRecentTime(value, toleranceMs = 5000) {
  const millis =
    value && typeof value.toMillis === "function" ? value.toMillis() : null;
  return (
    typeof millis === "number" && Math.abs(millis - Date.now()) <= toleranceMs
  );
}

export const Timestamp = {
  now() {
    const millis = Date.now();
    return {
      __timestamp: true,
      toMillis: () => millis,
      valueOf: () => millis,
    };
  },
  fromMillis(millis) {
    return {
      __timestamp: true,
      toMillis: () => millis,
      valueOf: () => millis,
    };
  },
};

// -------------------------------------------------------------
// Firestore API used by gamesRepository.js
// -------------------------------------------------------------

function pathOf(segments) {
  return segments.join("/");
}

export function collection(_db, ...segments) {
  return { kind: "collection", path: pathOf(segments), segments };
}

export function doc(_db, ...segments) {
  return {
    kind: "doc",
    path: pathOf(segments),
    id: segments[segments.length - 1],
    segments,
  };
}

export function query(source, ...constraints) {
  return { kind: "query", source, constraints };
}

export function where(field, op, value) {
  return { kind: "where", field, op, value };
}

export function arrayRemove(...values) {
  return { __arrayRemove: values };
}

export function onSnapshot(_target, _onData, _onError) {
  return () => {};
}

function matches(data, constraints) {
  return constraints.every((constraint) => {
    const actual = data[constraint.field];
    if (constraint.op === "===") return actual === constraint.value;
    if (constraint.op === "==") return actual === constraint.value;
    if (constraint.op === "array-contains") {
      return Array.isArray(actual) && actual.includes(constraint.value);
    }
    return true;
  });
}

function docSnapshot(ref) {
  const data = store.get(ref.path);
  return {
    id: ref.id,
    ref,
    exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : { ...data }),
  };
}

function applyUpdate(ref, patch) {
  const current = store.get(ref.path);
  if (current === undefined) {
    throw new Error(`Document does not exist: ${ref.path}`);
  }

  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value && value.__arrayRemove !== undefined) {
      const list = Array.isArray(next[key]) ? [...next[key]] : [];
      next[key] = list.filter((item) => !value.__arrayRemove.includes(item));
    } else {
      next[key] = value;
    }
  }
  store.set(ref.path, next);
}

export async function getDoc(ref) {
  return docSnapshot(ref);
}

export async function getDocs(target) {
  const source = target.kind === "query" ? target.source : target;
  const constraints = target.kind === "query" ? target.constraints : [];
  const prefix = `${source.path}/`;

  const docs = [];
  for (const [path, data] of store) {
    if (!path.startsWith(prefix)) continue;
    const id = path.slice(prefix.length);
    if (id.includes("/")) continue; // subcollection
    if (!matches(data, constraints)) continue;
    docs.push({
      id,
      path,
      ref: { kind: "doc", path, id },
      exists: () => true,
      data: () => ({ ...data }),
    });
  }

  return { docs, size: docs.length, empty: docs.length === 0 };
}

export async function addDoc(collectionRef, data) {
  autoId += 1;
  const id = `auto-${autoId}`;
  const path = `${collectionRef.path}/${id}`;
  store.set(path, { ...data });
  return { id, path, ref: { kind: "doc", path, id } };
}

export async function updateDoc(ref, patch) {
  applyUpdate(ref, patch);
}

export async function runTransaction(_db, updateFunction) {
  const transaction = {
    get: (ref) => Promise.resolve(docSnapshot(ref)),
    set: (ref, data) => {
      store.set(ref.path, { ...data });
    },
    update: (ref, patch) => applyUpdate(ref, patch),
    delete: (ref) => {
      store.delete(ref.path);
    },
  };
  return updateFunction(transaction);
}

export function writeBatch(_db) {
  const ops = [];

  return {
    set(ref, data, options) {
      ops.push({ type: "set", ref, data: { ...data }, options });
    },
    update(ref, patch) {
      ops.push({ type: "update", ref, data: { ...patch } });
    },
    delete(ref) {
      ops.push({ type: "delete", ref });
    },
    async commit() {
      const record = { sets: [], updates: [], deletes: [] };
      for (const op of ops) {
        if (op.type === "set") {
          // A real `set` replaces the document (unlike `update`).
          store.set(op.ref.path, { ...op.data });
          record.sets.push(op.ref.path);
        } else if (op.type === "update") {
          applyUpdate(op.ref, op.data);
          record.updates.push(op.ref.path);
        } else {
          store.delete(op.ref.path);
          record.deletes.push(op.ref.path);
        }
      }
      ops.length = 0;
      batches.push(record);
    },
  };
}

// -------------------------------------------------------------
// API client double
// -------------------------------------------------------------

function invoke(valueOrFactory, argument) {
  return typeof valueOrFactory === "function"
    ? valueOrFactory(argument)
    : valueOrFactory;
}

export class FakeGamesApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "GamesApiError";
    this.code = code;
  }
}

async function fetchOwnedSteamGames(steamId) {
  apiState.calls.ownedSteam.push(steamId);
  return invoke(apiState.ownedSteam, steamId);
}

async function fetchRawgAdditions(rawgId) {
  apiState.calls.additions.push(rawgId);
  return invoke(apiState.additions, rawgId);
}

async function fetchRawgGameDetail(rawgId) {
  apiState.calls.detail.push(rawgId);
  return invoke(apiState.detail, rawgId);
}

async function searchRawgGames(query, page = 1) {
  apiState.calls.search.push({ query, page });
  return invoke(apiState.search, query);
}

function isRawgConfigured() {
  return apiState.rawgConfigured;
}

function validateSteamId(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{17}$/.test(value)) {
    throw new FakeGamesApiError(
      "STEAM_ID_INVALID",
      "Introduce un SteamID64 de 17 dígitos (perfil público de Steam)."
    );
  }
  return value;
}

function normalizeAppId(appId) {
  const parsed = Number(appId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function steamHeaderUrl(appId) {
  const normalized = normalizeAppId(appId);
  return normalized === null
    ? null
    : `https://cdn.akamai.steamstatic.com/steam/apps/${normalized}/header.jpg`;
}

function steamStoreUrl(appId) {
  const normalized = normalizeAppId(appId);
  return normalized === null
    ? null
    : `https://store.steampowered.com/app/${normalized}/`;
}

// -------------------------------------------------------------
// Mock installation and repository loading
// -------------------------------------------------------------

let installed = false;

/**
 * Installs the `js/firebase.js` and `js/games/gamesApiClient.js`
 * doubles and returns a freshly imported games repository. Call once
 * per test file, before touching the module under test.
 */
export async function loadRepository() {
  if (!installed) {
    installed = true;

    mock.module(FIREBASE_URL, {
      namedExports: {
        auth,
        db,
        collection,
        doc,
        addDoc,
        getDoc,
        getDocs,
        updateDoc,
        onSnapshot,
        query,
        where,
        serverTimestamp,
        arrayRemove,
        runTransaction,
        Timestamp,
        writeBatch,
      },
    });

    mock.module(API_CLIENT_URL, {
      namedExports: {
        GamesApiError: FakeGamesApiError,
        isRawgConfigured,
        isSteamConfigured: () => true,
        validateSteamId,
        fetchOwnedSteamGames,
        fetchRawgAdditions,
        fetchRawgGameDetail,
        searchRawgGames,
        steamHeaderUrl,
        steamStoreUrl,
      },
    });
  }

  return import("../../js/games/gamesRepository.js");
}

// -------------------------------------------------------------
// Seeding and reading documents
// -------------------------------------------------------------

function currentUid() {
  return auth.currentUser ? auth.currentUser.uid : UID;
}

export function gamePath(gameId) {
  return `users/${currentUid()}/games/${gameId}`;
}

export function dlcPath(gameId, dlcId) {
  return `users/${currentUid()}/games/${gameId}/dlcs/${dlcId}`;
}

export function collectionPath(collectionId) {
  return `users/${currentUid()}/game_collections/${collectionId}`;
}

export function seedGame(gameId, data) {
  store.set(gamePath(gameId), { ...data });
}

export function getStoredGame(gameId) {
  const data = store.get(gamePath(gameId));
  if (data === undefined) {
    throw new Error(`Game not found in the store: ${gameId}`);
  }
  return { ...data };
}

/** Number of documents directly under `users/{uid}/games`. */
export function countGameDocs() {
  const prefix = `${gamePath("")}`;
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

export function seedDlc(gameId, dlcId, data) {
  store.set(dlcPath(gameId, dlcId), { ...data });
}

export function getStoredDlc(gameId, dlcId) {
  const data = store.get(dlcPath(gameId, dlcId));
  if (data === undefined) {
    throw new Error(`DLC not found in the store: ${gameId}/${dlcId}`);
  }
  return { ...data };
}

/** Number of documents directly under `users/{uid}/games/{gameId}/dlcs`. */
export function countDlcDocs(gameId) {
  const prefix = `${dlcPath(gameId, "")}`;
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

export function seedCollection(collectionId, data) {
  store.set(collectionPath(collectionId), { ...data });
}

export function getStoredCollection(collectionId) {
  const data = store.get(collectionPath(collectionId));
  if (data === undefined) {
    throw new Error(`Collection not found in the store: ${collectionId}`);
  }
  return { ...data };
}

export function countCollectionDocs() {
  const prefix = `users/${currentUid()}/game_collections/`;
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

// -------------------------------------------------------------
// Fixtures
// -------------------------------------------------------------

/** Minimal game document with the DB-G01 defaults. */
export function baseGameDoc(overrides = {}) {
  return {
    source: "manual",
    rawgId: null,
    steamAppId: null,
    title: "Juego de prueba",
    titleNormalized: "juego de prueba",
    coverUrl: null,
    backgroundUrl: null,
    releaseDate: null,
    releaseYear: null,
    platforms: [],
    platform: null,
    developers: [],
    publishers: [],
    genres: [],
    rawgTags: [],
    overview: "",
    avgPlaytimeHours: null,
    metacritic: null,
    rawgRating: null,
    rawgRatingCount: null,
    storeUrl: null,
    rawgUrl: null,
    store: null,
    dlcCount: 0,
    ownedDlcCount: 0,
    dlcsSyncedAt: null,
    status: "backlog",
    owned: false,
    playtimeMinutes: 0,
    completionCount: 0,
    startedAt: null,
    completedAt: null,
    lastPlayedAt: null,
    isFavorite: false,
    userRating: null,
    userReview: null,
    tags: [],
    hasSpoilers: false,
    collectionIds: [],
    detailCachedAt: null,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

/** Minimal DLC document with the DB-G02 defaults. */
export function baseDlcDoc(overrides = {}) {
  return {
    title: "DLC de prueba",
    releaseDate: null,
    coverUrl: null,
    steamAppId: null,
    rawgId: null,
    owned: false,
    status: "pending",
    isFavorite: false,
    userRating: null,
    userReview: "",
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

/** Installs a `fetch` that records and fails: tests must not use the network. */
export function installFetchCounter() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    throw new Error(`No network allowed in tests: ${url}`);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}
