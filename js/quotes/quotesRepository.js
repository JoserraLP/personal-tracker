// =============================================================
// Quotes repository (DB-Q01, AC-DBQ01-1, AC-ALGREPO-Q1,
// AC-REQQ04-1, ALG-Q01, REQ-Q01, REQ-Q02, REQ-Q03, REQ-Q04,
// REQ-Q07).
//
// Module rules:
//   - Every path is built from `auth.currentUser.uid`; the `uid`
//     argument of the delta contract is accepted but never used to
//     build a path. Without a session a QuotesRepositoryError with
//     code SESSION_EXPIRED is thrown (same pattern as
//     wishlistRepository.js).
//   - `users/{uid}/quotes` is owner-only, so all limits and types
//     are validated here before any write (AC-ALGREPO-Q1). A
//     rejected payload performs zero Firestore operations.
//   - `createQuote` writes exactly the DB-Q01 fields: `text`,
//     `sourceType`, `favorite`, `createdAt`, `updatedAt` and only
//     the optional fields with content (`author` "" becomes absent,
//     AC-SECQ2-2).
//   - `updateQuote` rejects any key outside the editable set
//     (`createdAt`, `id`, unknown keys) before writing, and always
//     recalculates `updatedAt` (REQ-Q02).
//   - Updates write the whole DB-Q01 document with `setDoc` so an
//     optional field emptied by the user disappears instead of
//     staying stale (no `deleteField` dependency).
//   - `listQuotes` reads the whole collection and sorts it in
//     memory: `createdAt` desc, `id` asc (ALG-Q01, D-Q06).
//   - Reads are tolerant: `id` comes from `doc.id` and missing or
//     malformed fields never block the list.
//   - Comments and identifiers are English; user-facing messages are
//     Spanish (es-ES).
// =============================================================

import {
  auth,
  db,
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  serverTimestamp,
} from "../firebase.js";

// -------------------------------------------------------------
// Model constants (DB-Q01)
// -------------------------------------------------------------

/** Valid `sourceType` values (DB-Q01). */
export const QUOTE_SOURCE_TYPES = Object.freeze([
  "movie",
  "series",
  "book",
  "person",
  "music",
  "other",
]);

const SOURCE_TYPE_VALUES = new Set(QUOTE_SOURCE_TYPES);

const MAX_QUOTE_ID = 1500;
const MAX_TEXT = 2000;
const MAX_AUTHOR = 200;
const MAX_SOURCE_TITLE = 200;
const MAX_SOURCE_DETAIL = 120;
const MAX_REFLECTION = 2000;

/** QuotePatch keys accepted by `updateQuote` (contract `QuotePatch`). */
export const QUOTE_EDITABLE_FIELDS = Object.freeze([
  "text",
  "author",
  "sourceType",
  "sourceTitle",
  "sourceDetail",
  "reflection",
  "favorite",
]);

const EDITABLE_FIELDS = new Set(QUOTE_EDITABLE_FIELDS);

const MESSAGE_TEXT_REQUIRED = "El texto de la cita es obligatorio.";
const MESSAGE_TEXT_TOO_LONG = `El texto no puede superar los ${MAX_TEXT} caracteres.`;
const MESSAGE_AUTHOR_TOO_LONG = `El autor no puede superar los ${MAX_AUTHOR} caracteres.`;
const MESSAGE_SOURCE_TITLE_TOO_LONG = `El título del origen no puede superar los ${MAX_SOURCE_TITLE} caracteres.`;
const MESSAGE_SOURCE_DETAIL_TOO_LONG = `El detalle del origen no puede superar los ${MAX_SOURCE_DETAIL} caracteres.`;
const MESSAGE_REFLECTION_TOO_LONG = `La reflexión no puede superar los ${MAX_REFLECTION} caracteres.`;
const MESSAGE_SOURCE_TYPE_INVALID = "El origen de la cita no es válido.";
const MESSAGE_FAVORITE_INVALID =
  "El marcador de favorita debe ser verdadero o falso.";
const MESSAGE_QUOTE_ID_INVALID = "El identificador de la cita no es válido.";
const MESSAGE_QUOTE_NOT_FOUND = "La cita ya no existe.";
const MESSAGE_SESSION_EXPIRED =
  "La sesión ha caducado. Vuelve a iniciar sesión.";

// -------------------------------------------------------------
// Repository error
// -------------------------------------------------------------

/** Stable error type for the UI: session, validation and missing docs. */
export class QuotesRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message ready for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "QuotesRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and paths (SEC-Q01)
// -------------------------------------------------------------

/**
 * Returns the authenticated uid. There is no usable `uid` parameter:
 * the only valid source is `auth.currentUser` (SEC-Q01).
 *
 * @param {string} [_uid] Delta signature parity; intentionally unused.
 * @returns {string}
 * @throws {QuotesRepositoryError} SESSION_EXPIRED without a session.
 */
function resolveOwnerUid(_uid) {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new QuotesRepositoryError("SESSION_EXPIRED", MESSAGE_SESSION_EXPIRED);
  }
  return user.uid;
}

/** @param {string} uid */
function quotesCollectionRef(uid) {
  return collection(db, "users", uid, "quotes");
}

/**
 * @param {string} uid
 * @param {string} quoteId
 */
function quoteRef(uid, quoteId) {
  return doc(db, "users", uid, "quotes", quoteId);
}

// -------------------------------------------------------------
// Argument helpers
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value, message) {
  if (!isPlainObject(value)) {
    throw new QuotesRepositoryError("VALIDATION", message);
  }
  return value;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * The delta contract keeps `uid` first, while the project pattern
 * calls repositories without it. Both shapes resolve to the same
 * session owner, so accept either one.
 *
 * @param {unknown} uid
 * @param {unknown} draft
 * @returns {{ uid: unknown, draft: unknown }}
 */
function splitDraftArgs(uid, draft) {
  if (draft === undefined && isPlainObject(uid)) {
    return { uid: undefined, draft: uid };
  }
  return { uid, draft };
}

/**
 * @param {unknown} uid
 * @param {unknown} quoteId
 * @param {unknown} patch
 * @returns {{ uid: unknown, quoteId: unknown, patch: unknown }}
 */
function splitPatchArgs(uid, quoteId, patch) {
  if (patch === undefined && isPlainObject(quoteId)) {
    return { uid: undefined, quoteId: uid, patch: quoteId };
  }
  return { uid, quoteId, patch };
}

/**
 * @param {unknown} uid
 * @param {unknown} quoteId
 * @returns {{ uid: unknown, quoteId: unknown }}
 */
function splitQuoteIdArgs(uid, quoteId) {
  if (quoteId === undefined) {
    return { uid: undefined, quoteId: uid };
  }
  return { uid, quoteId };
}

// -------------------------------------------------------------
// Validation (DB-Q01, AC-ALGREPO-Q1)
// -------------------------------------------------------------

function requireQuoteId(value) {
  if (typeof value !== "string") {
    throw new QuotesRepositoryError("VALIDATION", MESSAGE_QUOTE_ID_INVALID);
  }
  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_QUOTE_ID) {
    throw new QuotesRepositoryError("VALIDATION", MESSAGE_QUOTE_ID_INVALID);
  }
  return id;
}

/** Mandatory text: trimmed 1..max (AC-SECQ2-3). */
function requireText(value, maxLength, requiredMessage, longMessage) {
  if (typeof value !== "string") {
    throw new QuotesRepositoryError("VALIDATION", requiredMessage);
  }
  const text = value.trim();
  if (text === "") {
    throw new QuotesRepositoryError("VALIDATION", requiredMessage);
  }
  if (text.length > maxLength) {
    throw new QuotesRepositoryError("VALIDATION", longMessage);
  }
  return text;
}

/**
 * Optional text: null/undefined/"" become `undefined` so the field is
 * absent from the document; otherwise trimmed and size checked.
 */
function optionalText(value, maxLength, typeMessage, longMessage) {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new QuotesRepositoryError("VALIDATION", typeMessage);
  }
  const text = value.trim();
  if (text === "") return undefined;
  if (text.length > maxLength) {
    throw new QuotesRepositoryError("VALIDATION", longMessage);
  }
  return text;
}

function requireSourceType(value) {
  if (typeof value !== "string") {
    throw new QuotesRepositoryError("VALIDATION", MESSAGE_SOURCE_TYPE_INVALID);
  }
  const sourceType = value.trim();
  if (!SOURCE_TYPE_VALUES.has(sourceType)) {
    throw new QuotesRepositoryError("VALIDATION", MESSAGE_SOURCE_TYPE_INVALID);
  }
  return sourceType;
}

function requireFavorite(value) {
  if (typeof value !== "boolean") {
    throw new QuotesRepositoryError("VALIDATION", MESSAGE_FAVORITE_INVALID);
  }
  return value;
}

// -------------------------------------------------------------
// Timestamps and normalization (DB-Q01)
// -------------------------------------------------------------

/** Tolerant Firestore timestamp read (`Date`, `Timestamp`, sentinel). */
function toDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (value && typeof value.toDate === "function") {
    const date = value.toDate();
    return date instanceof Date ? date : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value);
  }
  if (value && typeof value.toMillis === "function") {
    return new Date(value.toMillis());
  }
  if (typeof value === "string" && value.trim() !== "") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function timeOf(date) {
  return date === null ? Number.NEGATIVE_INFINITY : date.getTime();
}

/** Tolerant stored optional text: keeps the stored content as-is. */
function storedOptionalText(value) {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  return value;
}

function storedSourceType(value) {
  return typeof value === "string" && SOURCE_TYPE_VALUES.has(value)
    ? value
    : "other";
}

/**
 * Tolerant read of one `quotes` document (DB-Q01). Missing or
 * malformed fields never throw; `id` always comes from `doc.id`.
 *
 * @param {string} id
 * @param {Record<string, unknown>} data
 * @returns {{
 *   id: string,
 *   text: string,
 *   author?: string,
 *   sourceType: string,
 *   sourceTitle?: string,
 *   sourceDetail?: string,
 *   reflection?: string,
 *   favorite: boolean,
 *   createdAt: Date|null,
 *   updatedAt: Date|null
 * }}
 */
function normalizeQuote(id, data) {
  const quote = {
    id,
    text: typeof data.text === "string" ? data.text : "",
    sourceType: storedSourceType(data.sourceType),
    favorite: data.favorite === true,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };

  const author = storedOptionalText(data.author);
  if (author !== undefined) quote.author = author;
  const sourceTitle = storedOptionalText(data.sourceTitle);
  if (sourceTitle !== undefined) quote.sourceTitle = sourceTitle;
  const sourceDetail = storedOptionalText(data.sourceDetail);
  if (sourceDetail !== undefined) quote.sourceDetail = sourceDetail;
  const reflection = storedOptionalText(data.reflection);
  if (reflection !== undefined) quote.reflection = reflection;

  return quote;
}

/**
 * ALG-Q01: `createdAt` desc, ties broken by `id` ascending.
 *
 * @param {ReturnType<typeof normalizeQuote>} first
 * @param {ReturnType<typeof normalizeQuote>} second
 */
function compareQuotes(first, second) {
  const delta = timeOf(second.createdAt) - timeOf(first.createdAt);
  if (delta !== 0) return delta;
  if (first.id === second.id) return 0;
  return first.id < second.id ? -1 : 1;
}

// -------------------------------------------------------------
// Payload builders (DB-Q01, AC-DBQ01-1)
// -------------------------------------------------------------

/** Full create payload: exactly the DB-Q01 fields with content. */
function buildCreateData(draft) {
  const data = {
    text: requireText(
      draft.text,
      MAX_TEXT,
      MESSAGE_TEXT_REQUIRED,
      MESSAGE_TEXT_TOO_LONG
    ),
  };

  const author = optionalText(
    draft.author,
    MAX_AUTHOR,
    MESSAGE_AUTHOR_TOO_LONG,
    MESSAGE_AUTHOR_TOO_LONG
  );
  if (author !== undefined) data.author = author;

  data.sourceType = requireSourceType(draft.sourceType);

  const sourceTitle = optionalText(
    draft.sourceTitle,
    MAX_SOURCE_TITLE,
    MESSAGE_SOURCE_TITLE_TOO_LONG,
    MESSAGE_SOURCE_TITLE_TOO_LONG
  );
  if (sourceTitle !== undefined) data.sourceTitle = sourceTitle;

  const sourceDetail = optionalText(
    draft.sourceDetail,
    MAX_SOURCE_DETAIL,
    MESSAGE_SOURCE_DETAIL_TOO_LONG,
    MESSAGE_SOURCE_DETAIL_TOO_LONG
  );
  if (sourceDetail !== undefined) data.sourceDetail = sourceDetail;

  const reflection = optionalText(
    draft.reflection,
    MAX_REFLECTION,
    MESSAGE_REFLECTION_TOO_LONG,
    MESSAGE_REFLECTION_TOO_LONG
  );
  if (reflection !== undefined) data.reflection = reflection;

  data.favorite =
    draft.favorite === null || draft.favorite === undefined
      ? false
      : requireFavorite(draft.favorite);

  data.createdAt = serverTimestamp();
  data.updatedAt = serverTimestamp();
  return data;
}

/**
 * Rejects keys outside the editable set before any Firestore call
 * (contract `QuotePatch`; `createdAt`, `id` and unknown keys).
 *
 * @param {Record<string, unknown>} patch
 */
function assertEditablePatch(patch) {
  const rejected = Object.keys(patch).filter(
    (key) => !EDITABLE_FIELDS.has(key)
  );
  if (rejected.length > 0) {
    throw new QuotesRepositoryError(
      "VALIDATION",
      `Los cambios de la cita contienen campos no editables: ${rejected.join(
        ", "
      )}.`
    );
  }
}

/**
 * Merges the validated patch into the stored document and rebuilds the
 * full DB-Q01 payload for `setDoc`. Untouched fields keep their stored
 * value; `createdAt` is preserved and `updatedAt` is always renewed.
 *
 * @param {Record<string, unknown>} stored
 * @param {Record<string, unknown>} patch
 */
function buildMergedData(stored, patch) {
  const data = {};

  data.text = hasOwn(patch, "text")
    ? requireText(
        patch.text,
        MAX_TEXT,
        MESSAGE_TEXT_REQUIRED,
        MESSAGE_TEXT_TOO_LONG
      )
    : typeof stored.text === "string"
      ? stored.text
      : "";

  const author = hasOwn(patch, "author")
    ? optionalText(
        patch.author,
        MAX_AUTHOR,
        MESSAGE_AUTHOR_TOO_LONG,
        MESSAGE_AUTHOR_TOO_LONG
      )
    : storedOptionalText(stored.author);
  if (author !== undefined) data.author = author;

  data.sourceType = hasOwn(patch, "sourceType")
    ? requireSourceType(patch.sourceType)
    : storedSourceType(stored.sourceType);

  const sourceTitle = hasOwn(patch, "sourceTitle")
    ? optionalText(
        patch.sourceTitle,
        MAX_SOURCE_TITLE,
        MESSAGE_SOURCE_TITLE_TOO_LONG,
        MESSAGE_SOURCE_TITLE_TOO_LONG
      )
    : storedOptionalText(stored.sourceTitle);
  if (sourceTitle !== undefined) data.sourceTitle = sourceTitle;

  const sourceDetail = hasOwn(patch, "sourceDetail")
    ? optionalText(
        patch.sourceDetail,
        MAX_SOURCE_DETAIL,
        MESSAGE_SOURCE_DETAIL_TOO_LONG,
        MESSAGE_SOURCE_DETAIL_TOO_LONG
      )
    : storedOptionalText(stored.sourceDetail);
  if (sourceDetail !== undefined) data.sourceDetail = sourceDetail;

  const reflection = hasOwn(patch, "reflection")
    ? optionalText(
        patch.reflection,
        MAX_REFLECTION,
        MESSAGE_REFLECTION_TOO_LONG,
        MESSAGE_REFLECTION_TOO_LONG
      )
    : storedOptionalText(stored.reflection);
  if (reflection !== undefined) data.reflection = reflection;

  data.favorite = hasOwn(patch, "favorite")
    ? requireFavorite(patch.favorite)
    : stored.favorite === true;

  data.createdAt = stored.createdAt ?? serverTimestamp();
  data.updatedAt = serverTimestamp();
  return data;
}

// -------------------------------------------------------------
// Shared write path
// -------------------------------------------------------------

/**
 * Reads the document, merges the validated patch and writes the whole
 * DB-Q01 payload back.
 *
 * @param {string} uid
 * @param {string} quoteId
 * @param {Record<string, unknown>} patch
 */
async function writeMergedQuote(uid, quoteId, patch) {
  const ref = quoteRef(uid, quoteId);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new QuotesRepositoryError("NOT_FOUND", MESSAGE_QUOTE_NOT_FOUND);
  }

  const merged = buildMergedData(snapshot.data() || {}, patch);
  await setDoc(ref, merged);
  return normalizeQuote(quoteId, merged);
}

// -------------------------------------------------------------
// Reads (REQ-Q04, ALG-Q01)
// -------------------------------------------------------------

/**
 * Lists the user's quotes: `createdAt` descending, ties by `id`
 * ascending (ALG-Q01, AC-REQQ04-1). No server-side pagination (D-Q06).
 *
 * @param {string} [uid] Delta signature parity; the session owner wins.
 * @returns {Promise<Array<ReturnType<typeof normalizeQuote>>>}
 */
export async function listQuotes(uid) {
  const ownerUid = resolveOwnerUid(uid);
  const snapshot = await getDocs(quotesCollectionRef(ownerUid));

  return snapshot.docs
    .map((item) => normalizeQuote(item.id, item.data() || {}))
    .sort(compareQuotes);
}

// -------------------------------------------------------------
// Create (REQ-Q01, AC-ALGREPO-Q1, AC-DBQ01-1)
// -------------------------------------------------------------

/**
 * Creates a quote after validating limits and types in the client. A
 * rejected payload throws with zero Firestore calls (AC-ALGREPO-Q1).
 *
 * @param {string} uid Delta signature parity; the session owner wins.
 * @param {QuoteDraft} [draft]
 * @returns {Promise<ReturnType<typeof normalizeQuote>>}
 */
export async function createQuote(uid, draft) {
  const args = splitDraftArgs(uid, draft);
  const ownerUid = resolveOwnerUid(args.uid);
  const payload = requireObject(
    args.draft,
    "Los datos de la cita no son válidos."
  );

  const data = buildCreateData(payload);
  const created = await addDoc(quotesCollectionRef(ownerUid), data);
  return normalizeQuote(created.id, data);
}

// -------------------------------------------------------------
// Update (REQ-Q02, AC-SECQ3-1)
// -------------------------------------------------------------

/**
 * Updates the editable DB-Q01 fields present in `patch`. Any key
 * outside `QUOTE_EDITABLE_FIELDS` (including `createdAt` and `id`) is
 * rejected before reading or writing, and `updatedAt` is recalculated
 * on every call.
 *
 * @param {string} uid
 * @param {string} quoteId
 * @param {QuotePatch} [patch]
 * @returns {Promise<ReturnType<typeof normalizeQuote>>}
 */
export async function updateQuote(uid, quoteId, patch) {
  const args = splitPatchArgs(uid, quoteId, patch);
  const ownerUid = resolveOwnerUid(args.uid);
  const id = requireQuoteId(args.quoteId);
  const payload = requireObject(
    args.patch,
    "Los cambios de la cita no son válidos."
  );

  assertEditablePatch(payload);
  return writeMergedQuote(ownerUid, id, payload);
}

// -------------------------------------------------------------
// Delete (REQ-Q03)
// -------------------------------------------------------------

/**
 * Deletes a quote. `deleteDoc` is idempotent, so a missing document is
 * not an error.
 *
 * @param {string} uid
 * @param {string} [quoteId]
 * @returns {Promise<void>}
 */
export async function deleteQuote(uid, quoteId) {
  const args = splitQuoteIdArgs(uid, quoteId);
  const ownerUid = resolveOwnerUid(args.uid);
  const id = requireQuoteId(args.quoteId);
  await deleteDoc(quoteRef(ownerUid, id));
}

// -------------------------------------------------------------
// Favorite shortcut (REQ-Q07)
// -------------------------------------------------------------

/**
 * Toggles `favorite` without opening the form: equivalent to
 * `updateQuote` with `{ favorite }`, renewing `updatedAt`.
 *
 * @param {string} uid
 * @param {string|boolean} quoteId
 * @param {boolean} [favorite]
 * @returns {Promise<ReturnType<typeof normalizeQuote>>}
 */
export async function setQuoteFavorite(uid, quoteId, favorite) {
  let ownerArg = uid;
  let idArg = quoteId;
  let favoriteArg = favorite;

  if (favoriteArg === undefined && typeof quoteId === "boolean") {
    ownerArg = undefined;
    idArg = uid;
    favoriteArg = quoteId;
  }

  const ownerUid = resolveOwnerUid(ownerArg);
  const id = requireQuoteId(idArg);
  const value = requireFavorite(favoriteArg);

  return writeMergedQuote(ownerUid, id, { favorite: value });
}

/**
 * @typedef {"movie"|"series"|"book"|"person"|"music"|"other"} QuoteSourceType
 */

/**
 * @typedef {{
 *   text: string,
 *   author?: string,
 *   sourceType: QuoteSourceType,
 *   sourceTitle?: string,
 *   sourceDetail?: string,
 *   reflection?: string,
 *   favorite: boolean
 * }} QuoteDraft
 */

/**
 * @typedef {Partial<QuoteDraft>} QuotePatch
 */
