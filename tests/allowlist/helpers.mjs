// =============================================================
// Shared fixtures and the in-memory Firestore double for
// `tests/allowlist/` (REQ-L08, NFR-L01).
//
// T-L12 part: pure fixtures for `js/admin/allowlistState.js` — no
// DOM, no network and no Firestore, so nothing here installs a mock
// until `loadRepository()` is called.
//
// T-L13 part: `mock.module` of `js/firebase.js` following the
// pattern of `tests/wishlist/helpers.mjs`: a Map-backed store keyed
// by document path, `writes`/`getDocCalls` logs for the "cero
// escrituras" assertions (AC-L02), and `failGetDocOnCall()` for the
// read-back fallback of ALG-L08 and the fail-closed matrix of
// ALG-L05. No Firestore rules are simulated: AC-L05, AC-L09 and
// AC-L10 are static checks of `firestore.rules` run only by T-L17(b).
//
// Only `node:test` + `node:assert`: no new dependencies (NFR-L01).
// The UTF-8/no-BOM check of AC-L15 is executed by T-L17, not here.
// =============================================================

import { mock } from "node:test";

// -------------------------------------------------------------
// Pure-module fixtures (T-L12, ALG-L01…ALG-L04, DB-L02)
// -------------------------------------------------------------

/** Embedded main administrator (mirror of `isAdmin()` in the rules). */
export const ADMIN_EMAIL = "djoserralozanopinilla@gmail.com";

/**
 * Exact pattern shared with DB-L02 (`data.email.matches(...)` in
 * `firestore.rules`). Kept as a literal so the suite can assert the
 * exported `EMAIL_PATTERN` source byte for byte.
 */
export const EMAIL_PATTERN_SOURCE =
  "^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$";

/** AC-L02 pair: the valid draft and the invalid one. */
export const AC_L02_VALID = "nuevo@example.com";
export const AC_L02_INVALID = "no-es-correo";

/** Values that must normalize to `""` (ALG-L01). */
export const NON_STRING_VALUES = [
  null,
  undefined,
  42,
  0,
  true,
  false,
  {},
  [],
  () => {},
];

/** Addresses accepted by `EMAIL_PATTERN` (after normalization). */
export const VALID_EMAILS = [
  AC_L02_VALID,
  "admin@admin.es",
  "user.name+tag@sub.domain.co.uk",
  "  Nuevo@Example.COM  ",
  "a%b@c.de",
];

/** Addresses rejected by `EMAIL_PATTERN`, even normalized. */
export const INVALID_EMAILS = [
  AC_L02_INVALID,
  "",
  "   ",
  "@missing-local.com",
  "missing-domain@",
  "two@domains@example.com",
  "a@b",
  "a@b.c",
  "space in@mail.com",
  "ñ@correo.es",
];

/**
 * ISO 8601 timestamps with the literal `es-ES` rendering expected
 * from `formatAddedAt` (day + month long name + year, UTC, no NBSP
 * in this formatting, no English month names).
 */
export const ISO_CASES = [
  { iso: "2024-03-05T10:30:00.000Z", expected: "5 de marzo de 2024" },
  { iso: "2024-12-31T23:59:59.000Z", expected: "31 de diciembre de 2024" },
  { iso: "2024-01-01T00:00:00.000Z", expected: "1 de enero de 2024" },
];

let cachedState;

/**
 * Imports the pure module under test once (cached promise). The
 * state module is imported for real: no mock is installed here.
 *
 * @returns {Promise<typeof import("../../js/admin/allowlistState.js")>}
 */
export function loadAllowlistState() {
  if (!cachedState) {
    cachedState = import("../../js/admin/allowlistState.js");
  }
  return cachedState;
}

// -------------------------------------------------------------
// In-memory Firestore double (T-L13, pattern tests/wishlist/)
// -------------------------------------------------------------

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;

/** Collection under test (DB-L01). */
export const COLLECTION = "allowedUsers";

/** Session uid used by the double (any non-empty string works). */
export const UID = "test-uid";

/**
 * What `serverTimestamp()` resolves to on read-back: the double
 * stamps writes with this fixed ISO so assertions are deterministic.
 */
export const SERVER_TIME_ISO = "2024-06-15T12:00:00.000Z";

/** Document path → shallow document data. */
const store = new Map();

/** Every mutation in order: `{ type, path, fields }`. */
export const writes = [];

/** Every `getDoc` target path, in call order. */
export const getDocCalls = [];

let installed = false;
let getDocCount = 0;
/** Absolute 1-based `getDoc` call numbers that must reject. */
let getDocFailures = new Set();

export const auth = { currentUser: { uid: UID } };
export const db = Object.freeze({ __fake: "firestore" });

/** Changes (`null` means no session) or restores the current user. */
export function setUser(uid) {
  auth.currentUser = uid === null ? null : { uid };
}

/**
 * Makes the n-th upcoming `getDoc` call (1-based, counted from now)
 * reject like a network failure. Used for the ALG-L08 read-back
 * (n = 2: the existence probe succeeds, the read-back fails) and for
 * the fail-closed rejection row of ALG-L05 (n = 1).
 *
 * @param {number} n
 */
export function failGetDocOnCall(n) {
  getDocFailures.add(getDocCount + n);
}

/** Clears the store, logs and failure plan. */
export function resetStore() {
  store.clear();
  writes.length = 0;
  getDocCalls.length = 0;
  getDocCount = 0;
  getDocFailures = new Set();
}

/** Number of mutations since the last `resetStore()`. */
export function writeCount() {
  return writes.length;
}

/** `serverTimestamp()` sentinel: resolved to a timestamp on write. */
export function serverTimestamp() {
  return { __serverTimestamp: true };
}

function resolveWriteValue(value) {
  if (value && value.__serverTimestamp === true) {
    return { toDate: () => new Date(SERVER_TIME_ISO) };
  }
  return value;
}

export function collection(_db, name) {
  return { kind: "collection", path: String(name) };
}

export function doc(_db, name, id) {
  return { kind: "doc", path: `${name}/${id}`, id: String(id) };
}

function entryPath(email) {
  return `${COLLECTION}/${String(email).trim().toLowerCase()}`;
}

export async function getDoc(ref) {
  getDocCount += 1;
  getDocCalls.push(ref.path);
  if (getDocFailures.has(getDocCount)) {
    throw Object.assign(new Error("firestore: failed to connect"), {
      code: "unavailable",
    });
  }
  const data = store.get(ref.path);
  return {
    id: ref.id,
    ref,
    exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : { ...data }),
  };
}

export async function getDocs(collectionRef) {
  const prefix = `${collectionRef.path}/`;
  const docs = [];
  for (const [path, data] of store) {
    if (!path.startsWith(prefix)) continue;
    const id = path.slice(prefix.length);
    if (id.includes("/")) continue; // subcollection
    docs.push({
      id,
      exists: () => true,
      data: () => ({ ...data }),
    });
  }
  return { docs, size: docs.length, empty: docs.length === 0 };
}

export async function setDoc(ref, data) {
  const resolved = {};
  for (const [key, value] of Object.entries(data)) {
    resolved[key] = resolveWriteValue(value);
  }
  store.set(ref.path, resolved);
  writes.push({ type: "set", path: ref.path, fields: Object.keys(resolved).sort() });
}

export async function deleteDoc(ref) {
  if (!store.has(ref.path)) {
    // The real client rejects with `not-found` for a missing doc.
    throw Object.assign(new Error("No document to delete."), {
      code: "not-found",
    });
  }
  store.delete(ref.path);
  writes.push({ type: "delete", path: ref.path });
}

// -------------------------------------------------------------
// Seeding and reading documents
// -------------------------------------------------------------

/**
 * Seeds `allowedUsers/{normalizedEmail}` directly. `addedAt` is
 * given in the ISO form the read path produces (contract 4.1).
 *
 * @param {string} email
 * @param {Record<string, unknown>} [overrides]
 */
export function seedEntry(email, overrides = {}) {
  store.set(entryPath(email), {
    email: String(email).trim().toLowerCase(),
    addedBy: ADMIN_EMAIL,
    addedAt: SERVER_TIME_ISO,
    ...overrides,
  });
}

/** Shallow copy of a seeded/created document. Throws if missing. */
export function getEntry(email) {
  const data = store.get(entryPath(email));
  if (data === undefined) {
    throw new Error(`Allowlist entry not found in the store: ${email}`);
  }
  return { ...data };
}

export function hasEntry(email) {
  return store.has(entryPath(email));
}

/** Number of documents directly under `allowedUsers/`. */
export function countEntries() {
  const prefix = `${COLLECTION}/`;
  let total = 0;
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    if (path.slice(prefix.length).includes("/")) continue;
    total += 1;
  }
  return total;
}

// -------------------------------------------------------------
// Mock installation and repository loading
// -------------------------------------------------------------

/**
 * Installs the `js/firebase.js` double and returns a freshly
 * imported allowlist repository. Call once per test file, before
 * touching the module under test (same pattern as
 * `tests/wishlist/helpers.mjs`).
 *
 * @returns {Promise<typeof import("../../js/admin/allowlistRepository.js")>}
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
        getDoc,
        getDocs,
        setDoc,
        deleteDoc,
        serverTimestamp,
      },
    });
  }

  return import("../../js/admin/allowlistRepository.js");
}
