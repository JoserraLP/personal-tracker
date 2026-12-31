// =============================================================
// T-E13 (issue #225) — Shared test doubles for
// `js/experiences/experiencesRepository.js` (REQ-E11, Q-E03).
//
// Replaces `js/firebase.js` (Auth + Firestore) with an in-memory
// double via `mock.module` (flag `--experimental-test-module-mocks`),
// following the pattern of `tests/wishlist/helpers.mjs`.
//
// No external dependencies and no network: `node:test` plus Map-backed
// stores keyed by document path and scoped per authenticated user
// (SEC-E03) — every path must live under `users/{uid}/…`, so data from
// one user can never be read or written through another user's bucket.
// The Firestore double keeps the semantics the repository relies on:
//   - `set` replaces the document, `update` merges a patch;
//   - `writeBatch` records committed operations per commit and counts
//     every batched op in `writes`;
//   - `getDocs` supports `where` filters plus `orderBy` (the three
//     DB-E02 server queries of ALG-E05) and records every query so a
//     test can assert a second seed performs zero writes (ALG-E04);
//   - every mutation (direct or batched) is appended to `writes`, so
//     idempotency and "no writes" criteria are asserted with
//     `writeCount()` / `writeCountOf(type)` / `batchCount()`.
//
// Only `js/firebase.js` is mocked: `js/experiences/experiencesState.js`
// is a pure module and is imported for real.
// =============================================================

import { mock } from "node:test";

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;

export const UID = "test-uid";

// -------------------------------------------------------------
// In-memory database state (scoped per user)
// -------------------------------------------------------------

/**
 * uid → (document path → shallow document data). The bucket key comes
 * from the `users/{uid}/…` path itself, so each user's store is
 * isolated (SEC-E03).
 */
const stores = new Map();

let autoId = 0;

/** Committed `writeBatch` calls in order: `{ sets, updates, deletes }`. */
export const batches = [];

/** Every mutation in order: `{ type, path }` (batched ops included). */
export const writes = [];

/** Every `getDocs` target: `{ path, constraints }`. */
export const getDocsCalls = [];

/** Every `getDoc` target path. */
export const getDocCalls = [];

export const auth = { currentUser: { uid: UID } };
export const db = Object.freeze({ __fake: "firestore" });

/**
 * Root collections stored FLAT (no `users/{uid}` segment) whose
 * documents carry `ownerId` as a field (DB-CACHE-01, SEC-CACHE-01):
 * `recent_artists/{artistId}`. Ownership there is enforced by the
 * `where("ownerId","==",uid)` filter of every query and by the
 * `ownerId` payload of every write, never by the path. All owners
 * deliberately share ONE bucket, so a missing filter would surface
 * foreign documents instead of hiding them (AC-REPO-01-a).
 */
const FLAT_ROOTS = new Set(["recent_artists"]);

/** Bucket key shared by every flat root collection. */
const FLAT_BUCKET = "__flat_roots__";

/**
 * Validates a document path and returns its bucket key. Anything that
 * is not `users/{uid}/…` — including the bare `users` path, where the
 * uid segment is `undefined` — is rejected so an owner-scope slip fails
 * loudly instead of leaking data between users (SEC-E03). Flat root
 * collections are the documented exception above.
 *
 * Read-only: it never creates a bucket, so it is safe to call while
 * staging a batch that may still be rejected.
 *
 * @param {string} path
 * @returns {string}
 */
function uidOf(path) {
  const segments = path.split("/");
  if (FLAT_ROOTS.has(segments[0])) {
    if (segments.length > 2) {
      throw new Error(`Flat collection documents take a single id: ${path}`);
    }
    return FLAT_BUCKET;
  }
  if (segments[0] !== "users" || !segments[1]) {
    throw new Error(`Document path must live under users/{uid}: ${path}`);
  }
  return segments[1];
}

/**
 * Resolves the per-user bucket for a document or collection path,
 * creating it on first write (SEC-E03).
 *
 * @param {string} path
 * @returns {Map<string, Record<string, unknown>>}
 */
function storeFor(path) {
  const uid = uidOf(path);
  let bucket = stores.get(uid);
  if (bucket === undefined) {
    bucket = new Map();
    stores.set(uid, bucket);
  }
  return bucket;
}

// -------------------------------------------------------------
// Session control (SEC-E03)
// -------------------------------------------------------------

/** Changes (`null` means no session) or restores the current user. */
export function setUser(uid) {
  auth.currentUser = uid === null ? null : { uid };
}

/**
 * Simulates the missing-session shapes `requireSession()` rejects in
 * `js/experiences/experiencesRepository.js`: no `auth.currentUser`, a
 * user object without a string `uid`, or a blank `uid`. Repository
 * entry points then reject with `SESSION_EXPIRED`.
 *
 * @param {"no-user"|"no-uid"|"blank-uid"} [kind]
 */
export function simulateMissingSession(kind = "no-user") {
  if (kind === "no-user") {
    auth.currentUser = null;
  } else if (kind === "no-uid") {
    auth.currentUser = {};
  } else if (kind === "blank-uid") {
    auth.currentUser = { uid: "   " };
  } else {
    throw new Error(`Unknown missing-session kind: ${kind}`);
  }
}

// -------------------------------------------------------------
// Reset and write counters
// -------------------------------------------------------------

/** Clears every user bucket, log and counter. */
export function resetStore() {
  stores.clear();
  batches.length = 0;
  writes.length = 0;
  getDocsCalls.length = 0;
  getDocCalls.length = 0;
  autoId = 0;
}

/** Mutations since the last `resetStore()` (batched ops included). */
export function writeCount() {
  return writes.length;
}

/** Mutations of a `type` (`add`|`set`|`update`|`delete`). */
export function writeCountOf(type) {
  return writes.filter((entry) => entry.type === type).length;
}

/** Committed `writeBatch` commits (an empty commit still counts). */
export function batchCount() {
  return batches.length;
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
// Firestore API used by experiencesRepository.js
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

/** `orderBy(field, direction)` for the DB-E02 server queries (ALG-E05). */
export function orderBy(field, direction = "asc") {
  return { kind: "orderBy", field, direction };
}

/**
 * `limit(n)` for the recent-artists cache query (DB-CACHE-01,
 * AC-REPO-01-a). Recorded with the rest of the constraints so a test
 * can assert the exact server query the repository issued.
 *
 * @param {number} count
 */
export function limit(count) {
  return { kind: "limit", count };
}

/** Unwraps timestamp sentinels so ordered comparisons stay sane. */
function sortable(value) {
  if (
    value !== null &&
    typeof value === "object" &&
    typeof value.toMillis === "function"
  ) {
    try {
      return value.toMillis();
    } catch {
      return null;
    }
  }
  return value;
}

/**
 * Total order used by `where` comparisons and `orderBy` sorting:
 * null/undefined first, then numbers, then everything else by string
 * form (the DB-E02 `startDate` values are `YYYY-MM-DD` strings).
 */
function compareValues(first, second) {
  const a = sortable(first);
  const b = sortable(second);
  const aMissing = a === null || a === undefined;
  const bMissing = b === null || b === undefined;

  if (aMissing && bMissing) return 0;
  if (aMissing) return -1;
  if (bMissing) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;

  const as = String(a);
  const bs = String(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

/**
 * Whether a document carries the ordered field at all. Real Firestore
 * never returns documents that lack an `orderBy` field, so the double
 * must drop them too instead of sorting them in as `undefined` (Q-E03).
 *
 * @param {Record<string, unknown>} data
 * @param {string} field
 * @returns {boolean}
 */
function hasOrderedField(data, field) {
  return (
    Object.prototype.hasOwnProperty.call(data, field) &&
    data[field] !== undefined
  );
}

function matches(data, constraints) {
  return constraints.every((constraint) => {
    const actual = data[constraint.field];
    const expected = constraint.value;

    switch (constraint.op) {
      case "==":
        return actual === expected;
      case "!=":
        return actual !== expected;
      case "<":
        return compareValues(actual, expected) < 0;
      case "<=":
        return compareValues(actual, expected) <= 0;
      case ">":
        return compareValues(actual, expected) > 0;
      case ">=":
        return compareValues(actual, expected) >= 0;
      case "in":
        return Array.isArray(expected) && expected.includes(actual);
      case "array-contains":
        return Array.isArray(actual) && actual.includes(expected);
      default:
        return true;
    }
  });
}

function docSnapshot(ref) {
  getDocCalls.push(ref.path);
  const data = storeFor(ref.path).get(ref.path);
  return {
    id: ref.id,
    ref,
    exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : { ...data }),
  };
}

function collectionSnapshot(ref, constraints = []) {
  const prefix = `${ref.path}/`;
  const wheres = constraints.filter((constraint) => constraint.kind === "where");
  const orderBys = constraints.filter(
    (constraint) => constraint.kind === "orderBy"
  );
  const bucket = storeFor(ref.path);
  const entries = [];

  for (const [path, data] of bucket) {
    if (!path.startsWith(prefix)) continue;
    const id = path.slice(prefix.length);
    if (id.includes("/")) continue; // subcollection
    if (!matches(data, wheres)) continue;
    entries.push({ id, path, data });
  }

  let results = entries;

  if (orderBys.length > 0) {
    // Firestore semantics (Q-E03 / ALG-E05): a document without the
    // ordered field is excluded from the result set entirely — it must
    // not be sorted in with an `undefined` value.
    results = entries.filter((entry) =>
      orderBys.every((order) => hasOrderedField(entry.data, order.field))
    );

    results.sort((first, second) => {
      for (const order of orderBys) {
        const result = compareValues(
          first.data[order.field],
          second.data[order.field]
        );
        if (result !== 0) {
          return order.direction === "desc" ? -result : result;
        }
      }
      return 0;
    });
  }

  // Firestore applies `limit` after the filters and the ordering.
  const limits = constraints.filter(
    (constraint) => constraint.kind === "limit"
  );
  if (limits.length > 0) {
    results = results.slice(0, Math.min(...limits.map((entry) => entry.count)));
  }

  const docs = results.map(({ id, path, data }) => ({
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
  }));

  return { docs, size: docs.length, empty: docs.length === 0 };
}

function applyUpdate(ref, patch) {
  stageOp({ type: "update", ref, data: patch }).apply();
}

/**
 * Validates one batched operation without touching the store and returns
 * the closure that applies it on full success.
 *
 * Throws on an invalid path (SEC-E03) or on an `update` of a document
 * that does not exist, so a caller can stage every op of a batch first
 * and only then write anything (Q-E03).
 *
 * @param {{ type: "set"|"update"|"delete", ref: { path: string }, data?: Record<string, unknown> }} op
 * @returns {{ type: string, path: string, apply: () => void }}
 */
function stageOp(op) {
  const path = op.ref.path;
  uidOf(path); // path guard only — no bucket is created yet

  if (op.type === "update") {
    const existing = stores.get(uidOf(path));
    const current = existing === undefined ? undefined : existing.get(path);
    if (current === undefined) {
      throw new Error(`Document does not exist: ${path}`);
    }
    const next = { ...current, ...op.data };
    return { type: op.type, path, apply: () => storeFor(path).set(path, next) };
  }

  if (op.type === "set") {
    const data = { ...op.data };
    return { type: op.type, path, apply: () => storeFor(path).set(path, data) };
  }

  return { type: op.type, path, apply: () => storeFor(path).delete(path) };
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
  storeFor(path).set(path, { ...data });
  writes.push({ type: "add", path });
  return { id, path, ref: { kind: "doc", path, id } };
}

export async function setDoc(ref, data, options = {}) {
  const merge = options !== null && options.merge === true;

  if (merge) {
    // Firestore `set(..., { merge: true })` patches the document
    // instead of replacing it, so untouched fields survive (the
    // `imageUrl` of a cached artist, AC-REPO-01-b).
    const bucket = storeFor(ref.path);
    const current = bucket.get(ref.path);
    bucket.set(ref.path, { ...(current === undefined ? {} : current), ...data });
  } else {
    storeFor(ref.path).set(ref.path, { ...data });
  }

  writes.push(
    merge ? { type: "set", path: ref.path, merge: true } : { type: "set", path: ref.path }
  );
}

export async function updateDoc(ref, patch) {
  applyUpdate(ref, patch);
  writes.push({ type: "update", path: ref.path });
}

export async function deleteDoc(ref) {
  storeFor(ref.path).delete(ref.path);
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
      // Stage every op first: a path guard or existence failure must be
      // raised before a single document, `writes` entry or batch record
      // changes, so a mid-commit throw can never leave partial state
      // (Q-E03). All ops are validated up front, then applied atomically.
      const staged = ops.map((op) => stageOp(op));

      const record = { sets: [], updates: [], deletes: [] };
      const bucketOf = { set: "sets", update: "updates", delete: "deletes" };

      for (const op of staged) {
        op.apply();
      }
      for (const op of staged) {
        writes.push({ type: op.type, path: op.path });
        record[bucketOf[op.type]].push(op.path);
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
 * experiences repository. Call once per test file, before touching the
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
        orderBy,
        limit,
        serverTimestamp,
        writeBatch,
      },
    });
  }

  return import("../../js/experiences/experiencesRepository.js");
}

// -------------------------------------------------------------
// Paths and direct seeding (no counter side effects)
// -------------------------------------------------------------

/**
 * uid owning the seed/read helpers. When the session is missing or its
 * uid is blank (see `simulateMissingSession("no-uid")` / `"blank-uid"`),
 * it falls back to the default test uid instead of building
 * `users/undefined/…` buckets (REQ-E11).
 *
 * @returns {string}
 */
function currentUid() {
  const uid = auth.currentUser ? auth.currentUser.uid : undefined;
  return typeof uid === "string" && uid.trim() !== "" ? uid : UID;
}

/** `users/{uid}/experience_categories/{categoryId}` (D-E01). */
export function categoryPath(categoryId) {
  return `users/${currentUid()}/experience_categories/${categoryId}`;
}

/** `users/{uid}/experiences/{expId}` (DB-E01). */
export function experiencePath(expId) {
  return `users/${currentUid()}/experiences/${expId}`;
}

/**
 * Writes a category document straight into the current user's bucket.
 * Direct seeds never touch `writes`, so they cannot pollute the
 * idempotency counters.
 */
export function seedCategory(categoryId, data) {
  const path = categoryPath(categoryId);
  storeFor(path).set(path, { ...data });
}

export function getCategory(categoryId) {
  const path = categoryPath(categoryId);
  const data = storeFor(path).get(path);
  if (data === undefined) {
    throw new Error(`Category not found in the store: ${categoryId}`);
  }
  return { ...data };
}

export function hasCategory(categoryId) {
  const path = categoryPath(categoryId);
  return storeFor(path).has(path);
}

/** Writes an experience document straight into the current user's bucket. */
export function seedExperience(expId, data) {
  const path = experiencePath(expId);
  storeFor(path).set(path, { ...data });
}

export function getExperience(expId) {
  const path = experiencePath(expId);
  const data = storeFor(path).get(path);
  if (data === undefined) {
    throw new Error(`Experience not found in the store: ${expId}`);
  }
  return { ...data };
}

export function hasExperience(expId) {
  const path = experiencePath(expId);
  return storeFor(path).has(path);
}

/**
 * Number of documents directly under `users/{uid}/{collection}` for any
 * user — lets a test prove that another user's bucket stays untouched.
 *
 * @param {string} uid
 * @param {string} collectionName
 */
export function countUserDocs(uid, collectionName) {
  const bucket = stores.get(uid);
  if (bucket === undefined) return 0;

  const prefix = `users/${uid}/${collectionName}/`;
  let total = 0;
  for (const path of bucket.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

/** Number of documents directly under the current user's categories. */
export function countCategoryDocs() {
  return countUserDocs(currentUid(), "experience_categories");
}

/** Number of documents directly under the current user's experiences. */
export function countExperienceDocs() {
  return countUserDocs(currentUid(), "experiences");
}

// -------------------------------------------------------------
// Flat root collections (DB-CACHE-01: `recent_artists/{artistId}`)
// -------------------------------------------------------------

/**
 * Number of documents directly under a flat root collection such as
 * `recent_artists`, across every owner — lets a test prove an upsert
 * never duplicated a document (AC-REPO-01-b).
 *
 * @param {string} collectionName
 */
export function countRootDocs(collectionName) {
  const bucket = stores.get(FLAT_BUCKET);
  if (bucket === undefined) return 0;

  const prefix = `${collectionName}/`;
  let total = 0;
  for (const path of bucket.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

/**
 * Reads a flat root document straight from the store (no read traffic,
 * no counters) so field-level assertions bypass the repository mapping.
 *
 * @param {string} collectionName
 * @param {string} id
 * @returns {Record<string, unknown>}
 */
export function getRootDoc(collectionName, id) {
  const path = `${collectionName}/${id}`;
  const bucket = stores.get(FLAT_BUCKET);
  const data = bucket === undefined ? undefined : bucket.get(path);
  if (data === undefined) {
    throw new Error(`Root document not found in the store: ${path}`);
  }
  return { ...data };
}

/**
 * @param {string} collectionName
 * @param {string} id
 * @returns {boolean}
 */
export function hasRootDoc(collectionName, id) {
  const bucket = stores.get(FLAT_BUCKET);
  return bucket !== undefined && bucket.has(`${collectionName}/${id}`);
}
