// =============================================================
// Shared test doubles for `js/vinyls/vinylsRepository.js`.
//
// Replaces `js/firebase.js` (Auth + Firestore) and
// `js/vinyls/vinylsApiClient.js` with in-memory doubles via
// `mock.module` (flag `--experimental-test-module-mocks`), following
// the pattern of `tests/books/repository-helpers.mjs`.
//
// No external dependencies: `node:test` plus a Map-backed store
// keyed by document path. The Firestore double keeps the same
// ownership semantics the repository relies on:
//   - `set` replaces the document, `update` merges a patch;
//   - `arrayUnion`/`arrayRemove` are applied when a write commits;
//   - `writeBatch` records committed operations per commit;
//   - `runTransaction` reads and writes the latest stored value and
//     can read a whole collection (shelf duplicate checks);
//   - `getDocs` records every query so tests can assert listing
//     performs zero notes queries (AC-V39).
// =============================================================

import { mock } from "node:test";

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;
const API_CLIENT_URL = new URL(
  "../../js/vinyls/vinylsApiClient.js",
  import.meta.url
).href;

export const UID = "test-uid";

// -------------------------------------------------------------
// In-memory database state
// -------------------------------------------------------------

/** Document path → shallow document data. */
const store = new Map();
let autoId = 0;

/** Committed `writeBatch` calls in order: `{ sets, updates, deletes }`. */
export const batches = [];

/** Every `getDocs` target: `{ path, constraints }` (AC-V39). */
export const getDocsCalls = [];

export const auth = { currentUser: { uid: UID } };
export const db = Object.freeze({ __fake: "firestore" });

/** Responses and recorded calls of the mocked vinyls API client. */
export const apiState = {
  discogsDetail: null,
  musicBrainzDetail: null,
  calls: { discogsDetail: [], musicBrainzDetail: [] },
};

/** Changes (`null` means no session) or restores the current user. */
export function setUser(uid) {
  auth.currentUser = uid === null ? null : { uid };
}

/** Clears the database, batch log, query log and API double state. */
export function resetStore() {
  store.clear();
  batches.length = 0;
  getDocsCalls.length = 0;
  autoId = 0;

  apiState.discogsDetail = null;
  apiState.musicBrainzDetail = null;
  apiState.calls.discogsDetail.length = 0;
  apiState.calls.musicBrainzDetail.length = 0;
}

// -------------------------------------------------------------
// API client controls
// -------------------------------------------------------------

/** Sets the Discogs detail response (value or factory). */
export function setDiscogsDetailResponse(valueOrFactory) {
  apiState.discogsDetail = valueOrFactory;
}

export function getDiscogsDetailCalls() {
  return [...apiState.calls.discogsDetail];
}

/** Sets the MusicBrainz detail response (value or factory). */
export function setMusicBrainzDetailResponse(valueOrFactory) {
  apiState.musicBrainzDetail = valueOrFactory;
}

export function getMusicBrainzDetailCalls() {
  return [...apiState.calls.musicBrainzDetail];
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
// Firestore API used by vinylsRepository.js
// -------------------------------------------------------------

function pathOf(segments) {
  return segments.join("/");
}

export function collection(_db, ...segments) {
  return { kind: "collection", path: pathOf(segments), segments };
}

function nextAutoId() {
  autoId += 1;
  return `auto-${autoId}`;
}

export function doc(_dbOrCollection, ...segments) {
  // `doc(collectionRef)` (auto id) as used by `createCollection`.
  if (_dbOrCollection && _dbOrCollection.kind === "collection") {
    const base = _dbOrCollection;
    const id = nextAutoId();
    return {
      kind: "doc",
      path: `${base.path}/${id}`,
      id,
      segments: [...base.segments, id],
    };
  }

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

export function arrayUnion(...values) {
  return { __arrayUnion: values };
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

function collectionSnapshot(ref, constraints = []) {
  const prefix = `${ref.path}/`;
  const docs = [];

  for (const [path, data] of store) {
    if (!path.startsWith(prefix)) continue;
    const id = path.slice(prefix.length);
    if (id.includes("/")) continue; // subcollection
    if (!matches(data, constraints)) continue;
    docs.push({
      id,
      path,
      ref: {
        kind: "doc",
        path,
        id,
        segments: [...ref.segments, id],
      },
      exists: () => true,
      data: () => ({ ...data }),
    });
  }

  return { docs, size: docs.length, empty: docs.length === 0 };
}

function applyUpdate(ref, patch) {
  const current = store.get(ref.path);
  if (current === undefined) {
    throw new Error(`Document does not exist: ${ref.path}`);
  }

  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value && value.__arrayUnion !== undefined) {
      const list = Array.isArray(next[key]) ? [...next[key]] : [];
      for (const item of value.__arrayUnion) {
        if (!list.includes(item)) list.push(item);
      }
      next[key] = list;
    } else if (value && value.__arrayRemove !== undefined) {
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

  getDocsCalls.push({ path: source.path, constraints });

  return collectionSnapshot(source, constraints);
}

export async function addDoc(collectionRef, data) {
  const id = nextAutoId();
  const path = `${collectionRef.path}/${id}`;
  store.set(path, { ...data });
  return { id, path, ref: { kind: "doc", path, id } };
}

export async function updateDoc(ref, patch) {
  applyUpdate(ref, patch);
}

export async function deleteDoc(ref) {
  store.delete(ref.path);
}

export async function runTransaction(_db, updateFunction) {
  const transaction = {
    get: (ref) =>
      Promise.resolve(
        ref.kind === "collection"
          ? collectionSnapshot(ref)
          : docSnapshot(ref)
      ),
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

export class FakeVinylsApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "VinylsApiError";
    this.code = code;
  }
}

async function fetchDiscogsRelease(releaseId) {
  apiState.calls.discogsDetail.push(releaseId);
  return invoke(apiState.discogsDetail, releaseId);
}

async function fetchMusicBrainzRelease(mbid) {
  apiState.calls.musicBrainzDetail.push(mbid);
  return invoke(apiState.musicBrainzDetail, mbid);
}

// -------------------------------------------------------------
// Mock installation and repository loading
// -------------------------------------------------------------

let installed = false;

/**
 * Installs the `js/firebase.js` and `js/vinyls/vinylsApiClient.js`
 * doubles and returns a freshly imported vinyls repository. Call once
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
        deleteDoc,
        onSnapshot,
        query,
        where,
        serverTimestamp,
        arrayUnion,
        arrayRemove,
        runTransaction,
        Timestamp,
        writeBatch,
      },
    });

    mock.module(API_CLIENT_URL, {
      namedExports: {
        VinylsApiError: FakeVinylsApiError,
        fetchDiscogsRelease,
        fetchMusicBrainzRelease,
      },
    });
  }

  return import("../../js/vinyls/vinylsRepository.js");
}

// -------------------------------------------------------------
// Seeding and reading documents
// -------------------------------------------------------------

function currentUid() {
  return auth.currentUser ? auth.currentUser.uid : UID;
}

export function vinylPath(vinylId) {
  return `users/${currentUid()}/vinyls/${vinylId}`;
}

export function notePath(vinylId, noteId) {
  return `users/${currentUid()}/vinyls/${vinylId}/notes/${noteId}`;
}

export function collectionPath(collectionId) {
  return `users/${currentUid()}/vinyl_collections/${collectionId}`;
}

export function seedVinyl(vinylId, data) {
  store.set(vinylPath(vinylId), { ...data });
}

export function getStoredVinyl(vinylId) {
  const data = store.get(vinylPath(vinylId));
  if (data === undefined) {
    throw new Error(`Vinyl not found in the store: ${vinylId}`);
  }
  return { ...data };
}

/** Number of documents directly under `users/{uid}/vinyls`. */
export function countVinylDocs() {
  const prefix = `${vinylPath("")}`;
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

export function seedNote(vinylId, noteId, data) {
  store.set(notePath(vinylId, noteId), { ...data });
}

export function getStoredNote(vinylId, noteId) {
  const data = store.get(notePath(vinylId, noteId));
  if (data === undefined) {
    throw new Error(`Note not found in the store: ${vinylId}/${noteId}`);
  }
  return { ...data };
}

/** Number of documents directly under `users/{uid}/vinyls/{vinylId}/notes`. */
export function countNoteDocs(vinylId) {
  const prefix = `${notePath(vinylId, "")}`;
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
  const prefix = `users/${currentUid()}/vinyl_collections/`;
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

/** Minimal vinyl document with the DB-V01 defaults. */
export function baseVinylDoc(overrides = {}) {
  return {
    source: "manual",
    discogsReleaseId: null,
    mbid: null,
    barcode: null,
    artist: "Artista de prueba",
    artistNormalized: "artista de prueba",
    title: "Vinilo de prueba",
    titleNormalized: "vinilo de prueba",
    releaseYear: null,
    label: null,
    catalogNumber: null,
    vinylFormat: null,
    rpm: null,
    country: null,
    genres: [],
    tracklist: [],
    coverUrl: null,
    coverDataUrl: null,
    ownershipStatus: "owned",
    acquiredAt: null,
    purchasePrice: null,
    currency: "EUR",
    estimatedValue: null,
    conditionMedia: "",
    conditionSleeve: "",
    decadeId: null,
    catalogUrl: null,
    metadataCachedAt: null,
    isFavorite: false,
    userRating: null,
    userReview: null,
    tags: [],
    collectionIds: [],
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

/** Minimal note document with the DB-V02 defaults. */
export function baseNoteDoc(overrides = {}) {
  return {
    category: "listening",
    trackRef: null,
    content: "Nota de prueba",
    isPinned: false,
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

/** Minimal shelf document with the DB-V03 defaults. */
export function baseCollectionDoc(overrides = {}) {
  return {
    name: "Estantería de prueba",
    description: null,
    createdAt: serverTimestamp(),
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
