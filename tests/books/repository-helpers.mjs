// =============================================================
// Shared test doubles for `js/books/booksRepository.js`.
//
// Replaces `js/firebase.js` (Auth + Firestore) and
// `js/books/booksApiClient.js` with in-memory doubles via
// `mock.module` (flag `--experimental-test-module-mocks`), following
// the pattern of `tests/games/repository-helpers.mjs`.
//
// No external dependencies: `node:test` plus a Map-backed store
// keyed by document path. The Firestore double keeps the same
// ownership semantics the repository relies on:
//   - `set` replaces the document, `update` merges a patch;
//   - `arrayUnion`/`arrayRemove` are applied when a batch commits;
//   - `writeBatch` records committed operations per commit;
//   - `runTransaction` reads and writes the latest stored value;
//   - `getDocs` records every query so tests can assert listing
//     performs zero notes queries (AC-B39).
// =============================================================

import { mock } from "node:test";

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;
const API_CLIENT_URL = new URL(
  "../../js/books/booksApiClient.js",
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

/** Every `getDocs` target: `{ path, constraints }` (AC-B39). */
export const getDocsCalls = [];

export const auth = { currentUser: { uid: UID } };
export const db = Object.freeze({ __fake: "firestore" });

/** Responses and recorded calls of the mocked books API client. */
export const apiState = {
  workDetail: null,
  edition: null,
  volume: null,
  calls: { workDetail: [], edition: [], volume: [] },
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

  apiState.workDetail = null;
  apiState.edition = null;
  apiState.volume = null;
  apiState.calls.workDetail.length = 0;
  apiState.calls.edition.length = 0;
  apiState.calls.volume.length = 0;
}

// -------------------------------------------------------------
// API client controls
// -------------------------------------------------------------

/** Sets the Open Library work detail response (value or factory). */
export function setWorkDetailResponse(valueOrFactory) {
  apiState.workDetail = valueOrFactory;
}

export function getWorkDetailCalls() {
  return [...apiState.calls.workDetail];
}

/** Sets the Open Library edition response (value or factory). */
export function setEditionResponse(valueOrFactory) {
  apiState.edition = valueOrFactory;
}

export function getEditionCalls() {
  return [...apiState.calls.edition];
}

/** Sets the Google Books volume response (value or factory). */
export function setVolumeResponse(valueOrFactory) {
  apiState.volume = valueOrFactory;
}

export function getVolumeCalls() {
  return [...apiState.calls.volume];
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
// Firestore API used by booksRepository.js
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
  const prefix = `${source.path}/`;

  getDocsCalls.push({ path: source.path, constraints });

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

export async function deleteDoc(ref) {
  store.delete(ref.path);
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

export class FakeBooksApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BooksApiError";
    this.code = code;
  }
}

async function fetchOpenLibraryWorkDetail(workId) {
  apiState.calls.workDetail.push(workId);
  return invoke(apiState.workDetail, workId);
}

async function fetchOpenLibraryEdition(editionKey) {
  apiState.calls.edition.push(editionKey);
  return invoke(apiState.edition, editionKey);
}

async function fetchGoogleBooksVolume(volumeId) {
  apiState.calls.volume.push(volumeId);
  return invoke(apiState.volume, volumeId);
}

// -------------------------------------------------------------
// Mock installation and repository loading
// -------------------------------------------------------------

let installed = false;

/**
 * Installs the `js/firebase.js` and `js/books/booksApiClient.js`
 * doubles and returns a freshly imported books repository. Call once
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
        BooksApiError: FakeBooksApiError,
        fetchOpenLibraryWorkDetail,
        fetchOpenLibraryEdition,
        fetchGoogleBooksVolume,
      },
    });
  }

  return import("../../js/books/booksRepository.js");
}

// -------------------------------------------------------------
// Seeding and reading documents
// -------------------------------------------------------------

function currentUid() {
  return auth.currentUser ? auth.currentUser.uid : UID;
}

export function bookPath(bookId) {
  return `users/${currentUid()}/books/${bookId}`;
}

export function notePath(bookId, noteId) {
  return `users/${currentUid()}/books/${bookId}/notes/${noteId}`;
}

export function collectionPath(collectionId) {
  return `users/${currentUid()}/book_collections/${collectionId}`;
}

export function seedBook(bookId, data) {
  store.set(bookPath(bookId), { ...data });
}

export function getStoredBook(bookId) {
  const data = store.get(bookPath(bookId));
  if (data === undefined) {
    throw new Error(`Book not found in the store: ${bookId}`);
  }
  return { ...data };
}

/** Number of documents directly under `users/{uid}/books`. */
export function countBookDocs() {
  const prefix = `${bookPath("")}`;
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

export function seedNote(bookId, noteId, data) {
  store.set(notePath(bookId, noteId), { ...data });
}

export function getStoredNote(bookId, noteId) {
  const data = store.get(notePath(bookId, noteId));
  if (data === undefined) {
    throw new Error(`Note not found in the store: ${bookId}/${noteId}`);
  }
  return { ...data };
}

/** Number of documents directly under `users/{uid}/books/{bookId}/notes`. */
export function countNoteDocs(bookId) {
  const prefix = `${notePath(bookId, "")}`;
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
  const prefix = `users/${currentUid()}/book_collections/`;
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

/** Minimal book document with the DB-B01 defaults. */
export function baseBookDoc(overrides = {}) {
  return {
    source: "manual",
    openLibraryKey: null,
    googleBooksId: null,
    isbn13: null,
    isbn10: null,
    title: "Libro de prueba",
    titleNormalized: "libro de prueba",
    subtitle: null,
    authors: ["Autor de prueba"],
    authorNormalized: "autor de prueba",
    publishYear: null,
    publisher: null,
    totalPages: null,
    language: null,
    seriesName: null,
    seriesIndex: null,
    genres: [],
    genreIds: [],
    coverUrl: null,
    description: "",
    externalRating: null,
    ratingsCount: null,
    catalogUrl: null,
    status: "to_read",
    owned: false,
    format: null,
    currentPage: 0,
    progressPercent: null,
    rereadCount: 0,
    isFavorite: false,
    startedAt: null,
    finishedAt: null,
    userRating: null,
    userReview: null,
    tags: [],
    hasSpoilers: false,
    collectionIds: [],
    metadataCachedAt: null,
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
