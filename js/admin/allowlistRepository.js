// =============================================================
// Firestore repository for the dynamic allowlist.
//
// Collection: allowedUsers/{normalizedEmail}
// Fields: email, addedBy, addedAt (serverTimestamp on create).
// Documents are immutable: no update, ever (DB-L01, D-L05).
//
// Session rules: every CRUD function requires a signed-in user and
// throws SESSION_EXPIRED otherwise (pattern SEC-V03). The access
// gate checkEmailAllowed is the only function that degrades to
// false instead (fail-closed, ALG-L05, D-L04).
// =============================================================

import {
  auth,
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
} from "../firebase.js";

import {
  canRemoveAllowedEmail,
  isAdminEmail,
  isValidEmail,
  normalizeEmail,
} from "./allowlistState.js";

const COLLECTION_NAME = "allowedUsers";
const ADDED_AT_FALLBACK = "—";

/**
 * Error thrown by the allowlist repository. `code` is stable for
 * callers: "SESSION_EXPIRED" | "VALIDATION" | "NOT_FOUND".
 */
export class AllowlistRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message suitable for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "AllowlistRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and document helpers
// -------------------------------------------------------------

/**
 * Require an authenticated session. There is no uid parameter: the
 * only valid source is auth.currentUser.
 *
 * @returns {import("https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js").User}
 * @throws {AllowlistRepositoryError} SESSION_EXPIRED without a session.
 */
function requireSession() {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new AllowlistRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return user;
}

/** @param {string} normalizedEmail */
function allowedUserDocRef(normalizedEmail) {
  return doc(db, COLLECTION_NAME, normalizedEmail);
}

/**
 * Convert a Firestore timestamp (or ISO string) to an ISO string.
 * Unknown/missing values fall back to "—" (never "").
 *
 * @param {unknown} value
 * @returns {string}
 */
function toIsoString(value) {
  if (typeof value === "string" && value.trim() !== "") return value;
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toDate === "function") {
    try {
      return value.toDate().toISOString();
    } catch {
      return ADDED_AT_FALLBACK;
    }
  }
  return ADDED_AT_FALLBACK;
}

/**
 * Map a Firestore document snapshot to the AllowlistEntry contract.
 * The document id is the normalized email (Q-L03).
 *
 * @param {import("https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js").DocumentSnapshot} snapshot
 * @returns {{ email: string, addedBy: string, addedAt: string }}
 */
function toAllowlistEntry(snapshot) {
  const data = snapshot.data() || {};
  return {
    email: snapshot.id,
    addedBy:
      typeof data.addedBy === "string" && data.addedBy.trim() !== ""
        ? normalizeEmail(data.addedBy)
        : "system",
    addedAt: toIsoString(data.addedAt),
  };
}

/**
 * Newest first, client-side. Entries without a real timestamp sort
 * last instead of jumping to the top because of the "—" literal.
 *
 * @param {{ addedAt: string }} a
 * @param {{ addedAt: string }} b
 * @returns {number}
 */
function compareByAddedAtDesc(a, b) {
  const aMissing = a.addedAt === ADDED_AT_FALLBACK;
  const bMissing = b.addedAt === ADDED_AT_FALLBACK;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  if (a.addedAt === b.addedAt) return 0;
  return a.addedAt < b.addedAt ? 1 : -1;
}

// -------------------------------------------------------------
// Access gate (ALG-L05)
// -------------------------------------------------------------

/**
 * Fail-closed access decision used by the app gate.
 *
 * - emailVerified must be exactly true, like firestore.rules.
 * - The embedded admin is allowed without any network access.
 * - Empty email or no session => false.
 * - Any Firestore rejection (network, permission-denied, ...) => false.
 * There is never a fallback to the static list (D-L04).
 *
 * @param {unknown} email
 * @param {unknown} emailVerified
 * @returns {Promise<boolean>}
 */
export async function checkEmailAllowed(email, emailVerified) {
  if (emailVerified !== true) return false;

  const normalized = normalizeEmail(email);
  if (normalized === "") return false;

  // The main admin is embedded in the rules, not in the collection.
  // Avoid a network round-trip that could fail and deny the admin.
  if (isAdminEmail(normalized)) return true;

  if (!auth.currentUser) return false;

  try {
    const snapshot = await getDoc(allowedUserDocRef(normalized));
    return snapshot.exists();
  } catch {
    return false;
  }
}

// -------------------------------------------------------------
// CRUD (admin-only by rules; session required on the client)
// -------------------------------------------------------------

/**
 * List every allowlist document, newest first (client-side sort).
 *
 * @returns {Promise<Array<{ email: string, addedBy: string, addedAt: string }>>}
 * @throws {AllowlistRepositoryError} SESSION_EXPIRED without a session.
 */
export async function listAllowedUsers() {
  requireSession();
  const snapshot = await getDocs(collection(db, COLLECTION_NAME));
  const entries = snapshot.docs.map(toAllowlistEntry);
  return entries.sort(compareByAddedAtDesc);
}

/**
 * Read one allowlist entry by email.
 *
 * @param {unknown} email
 * @returns {Promise<{ email: string, addedBy: string, addedAt: string } | null>}
 * @throws {AllowlistRepositoryError} SESSION_EXPIRED without a session.
 */
export async function getAllowlistEntry(email) {
  requireSession();
  const normalized = normalizeEmail(email);
  if (normalized === "") return null;

  const snapshot = await getDoc(allowedUserDocRef(normalized));
  return snapshot.exists() ? toAllowlistEntry(snapshot) : null;
}

/**
 * Add an authorized email.
 *
 * Validation happens before any write (ALG-L08). If the document
 * already exists the user gets a Spanish warning and nothing is
 * overwritten. After setDoc, the entry is read back so addedAt is a
 * real ISO string; if that read-back fails, addedAt is "—".
 *
 * @param {unknown} email
 * @param {string} addedBy Normalized email of the admin who adds it
 *   ("system" for console-created entries).
 * @returns {Promise<{ email: string, addedBy: string, addedAt: string }>}
 * @throws {AllowlistRepositoryError} VALIDATION or SESSION_EXPIRED.
 */
export async function addAllowedUser(email, addedBy) {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    throw new AllowlistRepositoryError(
      "VALIDATION",
      "El correo no tiene un formato válido."
    );
  }

  requireSession();

  try {
    const tokenResult = await auth.currentUser.getIdTokenResult();
    console.log(
      "admin-users: actor token",
      JSON.stringify({
        email: tokenResult.claims.email,
        email_verified: tokenResult.claims.email_verified,
        signInProvider: tokenResult.signInProvider,
      })
    );
  } catch (diagnosticError) {
    console.error("admin-users: token diagnostics failed", diagnosticError);
  }

  const ref = allowedUserDocRef(normalized);
  console.log("admin-users: precheck getDoc", normalized);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new AllowlistRepositoryError(
      "VALIDATION",
      "Ese correo ya está autorizado."
    );
  }

  const normalizedAddedBy = normalizeEmail(addedBy);
  console.log("admin-users: writing setDoc", normalized);
  await setDoc(ref, {
    email: normalized,
    addedBy: normalizedAddedBy,
    addedAt: Timestamp.now(), // TODO(diagnostic): serverTimestamp() sentinel suspected to fail rules evaluation; revert after test
  });

  try {
    const entry = await getAllowlistEntry(normalized);
    if (entry) return entry;
  } catch {
    // Fall through to the explicit fallback below.
  }

  return {
    email: normalized,
    addedBy: normalizedAddedBy,
    addedAt: ADDED_AT_FALLBACK,
  };
}

/**
 * Remove an authorized email. The admin cannot remove themselves,
 * and a missing document is a no-op (ALG-L09).
 *
 * @param {unknown} email
 * @param {unknown} actorEmail Email of the signed-in user.
 * @returns {Promise<void>}
 * @throws {AllowlistRepositoryError} VALIDATION or SESSION_EXPIRED.
 */
export async function removeAllowedUser(email, actorEmail) {
  const normalized = normalizeEmail(email);
  if (normalized === "") {
    throw new AllowlistRepositoryError(
      "VALIDATION",
      "El correo no es válido."
    );
  }

  if (!canRemoveAllowedEmail(actorEmail, normalized)) {
    throw new AllowlistRepositoryError(
      "VALIDATION",
      "No puedes eliminar al administrador principal."
    );
  }

  requireSession();

  try {
    await deleteDoc(allowedUserDocRef(normalized));
  } catch (error) {
    const code = error && typeof error.code === "string" ? error.code : "";
    if (code === "not-found" || code === "firestore/not-found") return;
    throw error;
  }
}
