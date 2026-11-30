// =============================================================
// Shared test doubles for `js/wishlist/wishlistRepository.js`.
//
// Replaces `js/firebase.js` (Auth + Firestore) with an in-memory
// double via `mock.module` (flag `--experimental-test-module-mocks`),
// following the pattern of `tests/vinyls/repository-helpers.mjs`.
//
// No external dependencies: `node:test` plus a Map-backed store keyed
// by document path. The Firestore double keeps the semantics the
// repository relies on:
//   - `set` replaces the document, `update` merges a patch;
//   - `writeBatch` records committed operations per commit;
//   - `getDocs` records every query so a test can assert a second
//     seed performs zero writes (AC-W01 / DB-W01);
//   - every mutation (direct or batched) is appended to `writes`, so
//     "no writes" acceptance criteria are asserted with `writeCount()`
//     (ALG-W06, ALG-W07, ALG-W03).
//
// Only `js/firebase.js` is mocked: `js/wishlist/wishlistState.js` is a
// pure module and is imported for real.
// =============================================================

import { mock } from "node:test";

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;

export const UID = "test-uid";

// -------------------------------------------------------------
// In-memory database state
// -------------------------------------------------------------

/** Document path → shallow document data. */
const store = new Map();
let autoId = 0;

/** Committed `writeBatch` calls in order: `{ sets, updates, deletes }`. */
export const batches = [];

/** Every mutation in order: `{ type, path }` (direct writes included). */
export const writes = [];

/** Every `getDocs` target: `{ path, constraints }`. */
export const getDocsCalls = [];

/** Every `getDoc` target path. */
export const getDocCalls = [];

export const auth = { currentUser: { uid: UID } };
export const db = Object.freeze({ __fake: "firestore" });

/** Changes (`null` means no session) or restores the current user. */
export function setUser(uid) {
  auth.currentUser = uid === null ? null : { uid };
}

/** Clears the store, logs and counters. */
export function resetStore() {
  store.clear();
  batches.length = 0;
  writes.length = 0;
  getDocsCalls.length = 0;
  getDocCalls.length = 0;
  autoId = 0;
}

/** Number of committed mutations since the last `resetStore()`. */
export function writeCount() {
  return writes.length;
}

/** Number of mutations recorded for a `type` (`set`|`add`|`update`|`delete`). */
export function writeCountOf(type) {
  return writes.filter((entry) => entry.type === type).length;
}

// -------------------------------------------------------------
// Sentinels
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

// -------------------------------------------------------------
// Firestore API used by wishlistRepository.js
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
  // `doc(collectionRef)` (auto id).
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

function matches(data, constraints) {
  return constraints.every((constraint) => {
    const actual = data[constraint.field];
    if (constraint.op === "==") return actual === constraint.value;
    return true;
  });
}

function docSnapshot(ref) {
  getDocCalls.push(ref.path);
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
    next[key] = value;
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
  writes.push({ type: "add", path });
  return { id, path, ref: { kind: "doc", path, id } };
}

export async function setDoc(ref, data) {
  store.set(ref.path, { ...data });
  writes.push({ type: "set", path: ref.path });
}

export async function updateDoc(ref, patch) {
  applyUpdate(ref, patch);
  writes.push({ type: "update", path: ref.path });
}

export async function deleteDoc(ref) {
  store.delete(ref.path);
  writes.push({ type: "delete", path: ref.path });
}

export function writeBatch(_db) {
  const ops = [];

  return {
    set(ref, data) {
      ops.push({ type: "set", ref, data: { ...data } });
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
          store.set(op.ref.path, { ...op.data });
          record.sets.push(op.ref.path);
        } else if (op.type === "update") {
          applyUpdate(op.ref, op.data);
          record.updates.push(op.ref.path);
        } else {
          store.delete(op.ref.path);
          record.deletes.push(op.ref.path);
        }
        writes.push({ type: op.type, path: op.ref.path });
      }
      ops.length = 0;
      batches.push(record);
    },
  };
}

// -------------------------------------------------------------
// Mock installation and repository loading
// -------------------------------------------------------------

let installed = false;

/**
 * Installs the `js/firebase.js` double and returns a freshly imported
 * wishlist repository. Call once per test file, before touching the
 * module under test.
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
        setDoc,
        getDoc,
        getDocs,
        updateDoc,
        deleteDoc,
        query,
        where,
        serverTimestamp,
        writeBatch,
      },
    });
  }

  return import("../../js/wishlist/wishlistRepository.js");
}

// -------------------------------------------------------------
// Seeding and reading documents
// -------------------------------------------------------------

function currentUid() {
  return auth.currentUser ? auth.currentUser.uid : UID;
}

export function categoryPath(categoryId) {
  return `users/${currentUid()}/wishlist_categories/${categoryId}`;
}

export function itemPath(itemId) {
  return `users/${currentUid()}/wishlist_items/${itemId}`;
}

export function libraryPath(library, docId) {
  return `users/${currentUid()}/${library}/${docId}`;
}

export function seedCategory(categoryId, data) {
  store.set(categoryPath(categoryId), { ...data });
}

export function getCategory(categoryId) {
  const data = store.get(categoryPath(categoryId));
  if (data === undefined) {
    throw new Error(`Category not found in the store: ${categoryId}`);
  }
  return { ...data };
}

export function hasCategory(categoryId) {
  return store.has(categoryPath(categoryId));
}

/** Number of documents directly under `users/{uid}/wishlist_categories`. */
export function countCategoryDocs() {
  return countDirectDocs(`users/${currentUid()}/wishlist_categories/`);
}

export function seedItem(itemId, data) {
  store.set(itemPath(itemId), { ...data });
}

export function getItem(itemId) {
  const data = store.get(itemPath(itemId));
  if (data === undefined) {
    throw new Error(`Wishlist item not found in the store: ${itemId}`);
  }
  return { ...data };
}

export function hasItem(itemId) {
  return store.has(itemPath(itemId));
}

/** Number of documents directly under `users/{uid}/wishlist_items`. */
export function countItemDocs() {
  return countDirectDocs(`users/${currentUid()}/wishlist_items/`);
}

export function seedLibraryDoc(library, docId, data) {
  store.set(libraryPath(library, docId), { ...data });
}

export function getLibraryDoc(library, docId) {
  const data = store.get(libraryPath(library, docId));
  if (data === undefined) {
    throw new Error(`Library doc not found in the store: ${library}/${docId}`);
  }
  return { ...data };
}

function countDirectDocs(prefix) {
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

/**
 * Keys whose stored value differs between two snapshots. Used to prove
 * that a promotion writes *exactly* the ALG-W03 fields and nothing else.
 *
 * @param {Record<string, unknown>} before
 * @param {Record<string, unknown>} after
 */
export function changedKeys(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [];
  for (const key of keys) {
    if (!Object.is(before[key], after[key])) changed.push(key);
  }
  return changed.sort();
}

/** `YYYY-MM-DD` in local time, the DB-W01 date shape. */
export function todayLocalIso(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// -------------------------------------------------------------
// Fixtures
// -------------------------------------------------------------

/** Full DB-W01 wishlist item document (contract 4.1). */
export function baseItemDoc(overrides = {}) {
  const date = todayLocalIso();
  return {
    title: "Deseo de prueba",
    description: null,
    url: null,
    coverUrl: null,
    price: null,
    currency: "EUR",
    priority: "normal",
    categoryId: "cat_other",
    status: "pending",
    sourceLibrary: null,
    sourceId: null,
    catalogUrl: null,
    purchasedAt: null,
    addedAt: date,
    updatedAt: date,
    ...overrides,
  };
}

/** Full DB-W01 system category document (seed shape). */
export function baseCategoryDoc(overrides = {}) {
  const date = todayLocalIso();
  return {
    id: "cat_other",
    nameEs: "Otros",
    color: "#90a4ae",
    icon: "📦",
    isSystem: true,
    createdAt: date,
    updatedAt: date,
    ...overrides,
  };
}

/** Minimal vinyl document (DB-V01) with the wishlist defaults. */
export function baseVinylDoc(overrides = {}) {
  return {
    source: "manual",
    title: "Vinilo pendiente",
    artist: "Artista de prueba",
    coverUrl: "https://img.test/vinyl.jpg",
    ownershipStatus: "wishlist",
    acquiredAt: null,
    purchasePrice: null,
    currency: "EUR",
    catalogUrl: null,
    addedAt: "2024-01-01",
    updatedAt: "2024-01-01",
    ...overrides,
  };
}

/** Minimal game document (DB-G01) with the wishlist defaults. */
export function baseGameDoc(overrides = {}) {
  return {
    title: "Juego pendiente",
    rawgId: 42,
    owned: false,
    status: "none",
    coverUrl: "https://img.test/game.jpg",
    addedAt: "2024-01-01",
    updatedAt: "2024-01-01",
    ...overrides,
  };
}

/** Minimal book document (DB-B01) with the wishlist defaults. */
export function baseBookDoc(overrides = {}) {
  return {
    title: "Libro pendiente",
    googleBooksId: "gb-1",
    owned: false,
    status: "none",
    coverUrl: "https://img.test/book.jpg",
    addedAt: "2024-01-01",
    updatedAt: "2024-01-01",
    ...overrides,
  };
}
