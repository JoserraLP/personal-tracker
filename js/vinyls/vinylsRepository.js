// =============================================================
// Vinyls repository (DB-V01..DB-V04, SEC-V03, ALG-V06, ALG-V08,
// ALG-V09, ALG-V12, ALG-V13, NFR-V06, REQ-V04, REQ-V05, REQ-V19).
//
// Module rules:
//   - Every path is built from `auth.currentUser.uid`; no public
//     function takes a `uid` parameter (SEC-V03). Without a session a
//     VinylsRepositoryError with code SESSION_EXPIRED is thrown.
//   - `users/{uid}/vinyls`, `users/{uid}/vinyls/{id}/notes` and
//     `users/{uid}/vinyl_collections` are owner-only, so all format
//     validation lives here (ALG-V04, ALG-V08).
//   - `addFromCatalog` deduplicates against the loaded snapshot with
//     `findDuplicateVinyl` (ALG-V10), refreshes only metadata and keeps
//     the personal fields intact. New catalog ids are `dg-…`/`mb-…`
//     (DB-V04, AC-V09, AC-V10).
//   - `addManual` never touches the network and uses an auto id with
//     `source:"manual"` (ALG-V12, AC-V08).
//   - Ownership status, favorite, Goldmine conditions and shelves are
//     written immediately. Date, price, currency, value, rating, review
//     and tags belong to the Save block (`updatePersonal`) (ALG-V12,
//     AC-V15).
//   - Notes are loaded lazily, one collection query per vinyl (ALG-V08,
//     AC-V39). Pin, delete and track favorite actions are immediate
//     (AC-V19, AC-V21).
//   - Collections never store vinyl ids: vinyls reference them through
//     `collectionIds`, and `deleteCollection` cleans that array in
//     `writeBatch` commits of at most 400 operations (DB-V03, NFR-V06).
//   - Legacy documents are backfilled on their first write with the
//     ALG-V11 defaults (DB-V04, REQ-V19, AC-V36).
//   - `decadeId` is recalculated whenever `releaseYear` changes, never
//     incremented blindly (D-V08, NFR-V06).
//   - The detail cache stores `metadataCachedAt` and forces exactly one
//     refresh when requested (ALG-V06, AC-V32).
//   - Every vinyl write stamps `updatedAt` with `serverTimestamp()`.
//   - Comments and identifiers are English; user-facing messages are
//     Spanish (es-ES).
// =============================================================

import {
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
} from "../firebase.js";

import {
  fetchDiscogsRelease,
  fetchMusicBrainzRelease,
} from "./vinylsApiClient.js";

import {
  computeDecadeId,
  findDuplicateVinyl,
  normalizeVinylDoc,
  parsePrice,
  parseReleaseYear,
  parseRpm,
  parseUserRating,
} from "./vinylsState.js";

// -------------------------------------------------------------
// Model constants (DB-V01..DB-V03, ALG-V06, ALG-V08, ALG-V13)
// -------------------------------------------------------------

/** Valid ownership statuses; the UI translates them (UI-V12). */
export const OWNERSHIP_STATUSES = Object.freeze([
  "owned",
  "wishlist",
  "ordered",
  "sold",
]);

/** Valid vinyl formats; `null` means "Sin especificar" (DB-V01). */
export const VINYL_FORMATS = Object.freeze(["LP", "2xLP", '12"', '7"', "EP"]);

/** Valid Goldmine conditions; "" means "Sin especificar" (DB-V01). */
export const CONDITION_VALUES = Object.freeze([
  "",
  "M",
  "NM",
  "VG+",
  "VG",
  "G+",
  "G",
  "F",
  "P",
]);

/** Valid note categories (DB-V02). */
export const NOTE_CATEGORIES = Object.freeze([
  "pressing",
  "purchase",
  "listening",
]);

/** Valid currencies for the editor (DB-V01). */
export const CURRENCY_VALUES = Object.freeze(["EUR", "USD", "GBP"]);

/** Detail cache lifetime: 30 days (ALG-V06, AC-V32). */
export const DETAIL_CACHE_MS = 30 * 24 * 60 * 60 * 1000;

/** Client validation message for an empty note (AC-V20). */
export const NOTE_CONTENT_ERROR_MESSAGE = "Escribe la nota.";

/**
 * Maximum operations per batch. Firestore admits 500; 400 is the spec
 * ceiling (NFR-V06).
 */
export const MAX_BATCH_OPERATIONS = 400;

/** Delete chunks leave one slot for the parent document (NFR-V06). */
const DELETE_BATCH_SIZE = 399;

const MAX_ID_LENGTH = 1500;
const MAX_ARTIST = 300;
const MAX_TITLE = 300;
const MAX_LABEL = 120;
const MAX_CATALOG_NUMBER = 60;
const MAX_COUNTRY = 60;
const MAX_GENRES = 10;
const MAX_TRACKS = 100;
const MAX_TRACK_POSITION = 20;
const MAX_TRACK_TITLE = 200;
const MAX_TRACK_DURATION = 20;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 30;
const MAX_COLLECTION_IDS = 50;
const MAX_COLLECTION_NAME = 60;
const MAX_COLLECTION_DESCRIPTION = 300;
const MAX_REVIEW = 2000;
const MAX_NOTE_CONTENT = 2000;
const MAX_TRACK_REF = 12;
const MAX_URL = 1500;
const MAX_COVER_DATA_URL = 900 * 1024;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const OWNERSHIP_SET = new Set(OWNERSHIP_STATUSES);
const VINYL_FORMAT_SET = new Set(VINYL_FORMATS);
const CONDITION_SET = new Set(CONDITION_VALUES);
const NOTE_CATEGORY_SET = new Set(NOTE_CATEGORIES);
const CURRENCY_SET = new Set(CURRENCY_VALUES);
const RPM_SET = new Set([33, 45, 78]);

/** Fields completed from `normalizeVinylDoc` on the first write (ALG-V11). */
const BACKFILL_FIELDS = Object.freeze([
  "ownershipStatus",
  "acquiredAt",
  "purchasePrice",
  "estimatedValue",
  "currency",
  "conditionMedia",
  "conditionSleeve",
  "vinylFormat",
  "rpm",
  "releaseYear",
  "decadeId",
  "tracklist",
  "genres",
  "tags",
  "collectionIds",
  "isFavorite",
  "userRating",
  "userReview",
  "artist",
  "artistNormalized",
  "title",
  "titleNormalized",
  "barcode",
  "discogsReleaseId",
  "mbid",
  "label",
  "catalogNumber",
  "country",
  "coverUrl",
  "coverDataUrl",
  "catalogUrl",
  "addedAt",
]);

// -------------------------------------------------------------
// Repository error
// -------------------------------------------------------------

/** Stable error type for the UI: session, validation and missing docs. */
export class VinylsRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message ready for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "VinylsRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and paths (SEC-V03)
// -------------------------------------------------------------

/**
 * Returns the authenticated uid. There is no `uid` parameter: the only
 * valid source is `auth.currentUser` (SEC-V03).
 *
 * @returns {string}
 * @throws {VinylsRepositoryError} SESSION_EXPIRED when there is no session.
 */
function requireSession() {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new VinylsRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return user.uid;
}

/** @param {string} uid */
function vinylsCollectionRef(uid) {
  return collection(db, "users", uid, "vinyls");
}

/**
 * @param {string} uid
 * @param {string} vinylId
 */
function vinylRef(uid, vinylId) {
  return doc(db, "users", uid, "vinyls", vinylId);
}

/**
 * @param {string} uid
 * @param {string} vinylId
 */
function notesCollectionRef(uid, vinylId) {
  return collection(db, "users", uid, "vinyls", vinylId, "notes");
}

/**
 * @param {string} uid
 * @param {string} vinylId
 * @param {string} noteId
 */
function noteRef(uid, vinylId, noteId) {
  return doc(db, "users", uid, "vinyls", vinylId, "notes", noteId);
}

/** @param {string} uid */
function collectionsCollectionRef(uid) {
  return collection(db, "users", uid, "vinyl_collections");
}

/**
 * @param {string} uid
 * @param {string} collectionId
 */
function collectionRef(uid, collectionId) {
  return doc(db, "users", uid, "vinyl_collections", collectionId);
}

// -------------------------------------------------------------
// Generic helpers
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function requireObject(value, message) {
  if (!isPlainObject(value)) {
    throw new VinylsRepositoryError("VALIDATION", message);
  }
  return value;
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function cleanTextOrNull(value, maxLength) {
  const text = cleanText(value, maxLength);
  return text === "" ? null : text;
}

function optionalTextOrThrow(value, maxLength, message) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new VinylsRepositoryError("VALIDATION", message);
  }
  const text = value.trim();
  if (text === "") return null;
  if (text.length > maxLength) {
    throw new VinylsRepositoryError("VALIDATION", message);
  }
  return text;
}

function normalizeComparableText(value) {
  return String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
}

function toFiniteNumberOrNull(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim().replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toIntegerOrNull(value) {
  const parsed = toFiniteNumberOrNull(value);
  return parsed !== null && Number.isInteger(parsed) ? parsed : null;
}

function toIntegerInRange(value, min, max) {
  const parsed = toIntegerOrNull(value);
  return parsed !== null && parsed >= min && parsed <= max ? parsed : null;
}

function toIdStringOrNull(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : text;
}

function normalizeBarcode(value) {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : typeof value === "string"
        ? value
        : null;
  if (text === null) return null;
  const cleaned = text.replace(/[\s-]/g, "").trim();
  return cleaned === "" ? null : cleaned;
}

function normalizeStringList(value, limit) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? value.split(",")
      : [];

  const result = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const text = entry.trim();
    if (text === "" || result.includes(text)) continue;
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

function normalizeTags(value) {
  let raw;
  if (Array.isArray(value)) {
    raw = value;
  } else if (typeof value === "string") {
    raw = value.split(",");
  } else if (value === null || value === undefined) {
    return [];
  } else {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "Las etiquetas no son válidas."
    );
  }

  const tags = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const tag = entry.trim();
    if (tag === "") continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new VinylsRepositoryError(
        "VALIDATION",
        `Cada etiqueta puede tener como máximo ${MAX_TAG_LENGTH} caracteres.`
      );
    }
    if (!tags.includes(tag)) tags.push(tag);
  }

  if (tags.length > MAX_TAGS) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `No se pueden guardar más de ${MAX_TAGS} etiquetas.`
    );
  }
  return tags;
}

function normalizeCollectionIds(value) {
  if (!Array.isArray(value)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "Las estanterías no son válidas."
    );
  }

  const ids = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new VinylsRepositoryError(
        "VALIDATION",
        "Las estanterías no son válidas."
      );
    }
    const id = item.trim();
    if (id === "" || ids.includes(id)) continue;
    ids.push(id);
  }

  if (ids.length > MAX_COLLECTION_IDS) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `No se pueden asignar más de ${MAX_COLLECTION_IDS} estanterías.`
    );
  }
  return ids;
}

function normalizeTracklist(value, { dropEmpty = false } = {}) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La lista de canciones no es válida."
    );
  }
  if (value.length > MAX_TRACKS) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `El tracklist no puede superar las ${MAX_TRACKS} pistas.`
    );
  }

  const result = [];
  for (const entry of value) {
    if (!isPlainObject(entry)) continue;
    const title = cleanText(entry.title, MAX_TRACK_TITLE);
    if (dropEmpty && title === "") continue;
    result.push({
      position: cleanTextOrNull(entry.position, MAX_TRACK_POSITION),
      title,
      duration: cleanTextOrNull(entry.duration, MAX_TRACK_DURATION),
      isFavoriteTrack: entry.isFavoriteTrack === true,
    });
  }
  return result;
}

function trackKey(entry) {
  return `${normalizeComparableText(entry.position)}|${normalizeComparableText(
    entry.title
  )}`;
}

/**
 * Refreshes catalog tracklist metadata while preserving the local
 * `isFavoriteTrack` flag of the tracks already stored (ALG-V12).
 *
 * @param {unknown} existing
 * @param {Array<Record<string, unknown>>} incoming
 * @returns {Array<Record<string, unknown>>}
 */
function mergeTracklistFavorites(existing, incoming) {
  const favorites = new Set();
  for (const entry of normalizeTracklist(existing)) {
    if (entry.isFavoriteTrack) favorites.add(trackKey(entry));
  }

  return incoming.map((entry) => ({
    ...entry,
    isFavoriteTrack:
      favorites.has(trackKey(entry)) || entry.isFavoriteTrack === true,
  }));
}

function sourceForData(data) {
  if (isPlainObject(data) && typeof data.source === "string") {
    const source = data.source.trim().toLocaleLowerCase("en-US");
    if (
      source === "discogs" ||
      source === "musicbrainz" ||
      source === "manual"
    ) {
      return source;
    }
  }
  if (isPlainObject(data) && toIdStringOrNull(data.discogsReleaseId) !== null) {
    return "discogs";
  }
  if (isPlainObject(data) && toIdStringOrNull(data.mbid) !== null) {
    return "musicbrainz";
  }
  return "manual";
}

function resolveCatalogSource(item) {
  const raw =
    typeof item.source === "string"
      ? item.source.trim().toLocaleLowerCase("en-US")
      : "";
  if (raw === "discogs") return "discogs";
  if (raw === "musicbrainz" || raw === "music-brainz") return "musicbrainz";
  if (raw === "manual") return "manual";
  if (toIdStringOrNull(item.discogsReleaseId) !== null) return "discogs";
  if (toIdStringOrNull(item.mbid) !== null) return "musicbrainz";
  return null;
}

function resolveCatalogIds(item, source) {
  const discogsReleaseId =
    toIdStringOrNull(item.discogsReleaseId) ??
    (source === "discogs" ? toIdStringOrNull(item.id) : null);
  const mbid =
    toIdStringOrNull(item.mbid) ??
    (source === "musicbrainz" ? toIdStringOrNull(item.id) : null);
  return { discogsReleaseId, mbid };
}

function catalogDocId(source, ids) {
  if (source === "discogs" && ids.discogsReleaseId !== null) {
    return `dg-${ids.discogsReleaseId}`;
  }
  if (source === "musicbrainz" && ids.mbid !== null) {
    return `mb-${ids.mbid}`;
  }
  return null;
}

function snapshotVinylId(item) {
  if (!isPlainObject(item)) return null;
  for (const key of ["id", "vinylId", "docId"]) {
    const value = item[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return null;
}

function requireVinylId(value) {
  let candidate = value;
  if (isPlainObject(value)) {
    candidate = value.id ?? value.vinylId ?? value.docId;
  }

  if (typeof candidate !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El identificador del vinilo no es válido."
    );
  }

  const id = candidate.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El identificador del vinilo no es válido."
    );
  }
  return id;
}

function resolveVinylId(vinylOrId) {
  return requireVinylId(vinylOrId);
}

function requireNoteId(value) {
  if (typeof value !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El identificador de la nota no es válido."
    );
  }

  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El identificador de la nota no es válido."
    );
  }
  return id;
}

function requireCollectionId(value) {
  if (typeof value !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El identificador de la estantería no es válido."
    );
  }

  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El identificador de la estantería no es válido."
    );
  }
  return id;
}

function normalizeCollectionName(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El nombre de la estantería es obligatorio."
    );
  }

  const name = value.trim();
  if (name.length > MAX_COLLECTION_NAME) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `El nombre no puede superar los ${MAX_COLLECTION_NAME} caracteres.`
    );
  }
  return name;
}

function normalizeCollectionDescription(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La descripción de la estantería no es válida."
    );
  }

  const description = value.trim();
  if (description === "") return null;
  if (description.length > MAX_COLLECTION_DESCRIPTION) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `La descripción no puede superar los ${MAX_COLLECTION_DESCRIPTION} caracteres.`
    );
  }
  return description;
}

function collectionNameKey(value) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("es-ES");
}

function requireOwnershipStatus(value) {
  if (typeof value !== "string" || !OWNERSHIP_SET.has(value.trim())) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El estado del vinilo no es válido."
    );
  }
  return value.trim();
}

function normalizeOwnershipStatusOrDefault(value) {
  if (typeof value !== "string") return "owned";
  const key = value.trim();
  return OWNERSHIP_SET.has(key) ? key : "owned";
}

function requireVinylFormat(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El formato del vinilo no es válido."
    );
  }
  const format = value.trim();
  if (format === "") return null;
  if (!VINYL_FORMAT_SET.has(format)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El formato del vinilo no es válido."
    );
  }
  return format;
}

function catalogVinylFormat(value) {
  if (typeof value !== "string") return null;
  const key = value.trim();
  return VINYL_FORMAT_SET.has(key) ? key : null;
}

function requireCondition(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La condición del vinilo no es válida."
    );
  }
  const condition = value.trim();
  if (!CONDITION_SET.has(condition)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La condición del vinilo no es válida."
    );
  }
  return condition;
}

function normalizeCurrency(value) {
  if (value === null || value === undefined || value === "") return "EUR";
  if (typeof value !== "string") {
    throw new VinylsRepositoryError("VALIDATION", "La moneda no es válida.");
  }
  const currency = value.trim().toLocaleUpperCase("en-US");
  if (!CURRENCY_SET.has(currency)) {
    throw new VinylsRepositoryError("VALIDATION", "La moneda no es válida.");
  }
  return currency;
}

function normalizeNoteCategory(value) {
  if (value === null || value === undefined) return "listening";
  if (typeof value !== "string" || value.trim() === "") return "listening";
  const category = value.trim();
  if (!NOTE_CATEGORY_SET.has(category)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La categoría de la nota no es válida."
    );
  }
  return category;
}

function normalizeAcquiredAt(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La fecha de adquisición no es válida."
    );
  }

  const text = value.trim();
  if (text === "") return null;
  if (!DATE_PATTERN.test(text)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La fecha de adquisición no es válida."
    );
  }

  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La fecha de adquisición no es válida."
    );
  }
  return text;
}

function todayLocalDate(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isEmptyAcquiredAt(value) {
  return value === null || value === undefined || value === "";
}

function timestampToMillis(value) {
  if (value && typeof value.toMillis === "function") {
    const millis = value.toMillis();
    return Number.isFinite(millis) ? millis : null;
  }
  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (isPlainObject(value)) {
    if (Number.isFinite(value.seconds)) {
      const fraction = Number.isFinite(value.nanoseconds)
        ? value.nanoseconds / 1e6
        : 0;
      return value.seconds * 1000 + fraction;
    }
    if (typeof value.toDate === "function") {
      const millis = value.toDate().getTime();
      return Number.isFinite(millis) ? millis : null;
    }
  }
  return null;
}

function isDetailCacheFresh(metadataCachedAt) {
  const millis = timestampToMillis(metadataCachedAt);
  if (millis === null) return false;
  return Date.now() - millis < DETAIL_CACHE_MS;
}

function isMetadataComplete(vinyl) {
  return vinyl.tracklist.length > 0 && vinyl.label !== null;
}

function parserError(parser, value, fallbackMessage) {
  try {
    return parser(value);
  } catch (error) {
    const message =
      error instanceof Error && typeof error.message === "string"
        ? error.message
        : fallbackMessage;
    throw new VinylsRepositoryError("VALIDATION", message, { cause: error });
  }
}

function requireArtist(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El artista es obligatorio."
    );
  }
  const artist = value.trim();
  if (artist.length > MAX_ARTIST) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `El artista no puede superar los ${MAX_ARTIST} caracteres.`
    );
  }
  return artist;
}

function requireTitle(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new VinylsRepositoryError("VALIDATION", "El título es obligatorio.");
  }
  const title = value.trim();
  if (title.length > MAX_TITLE) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `El título no puede superar los ${MAX_TITLE} caracteres.`
    );
  }
  return title;
}

// -------------------------------------------------------------
// Backfill and batch helpers (DB-V04, NFR-V06)
// -------------------------------------------------------------

/**
 * Completes missing legacy fields with the ALG-V11 defaults so the
 * first write persists them (DB-V04, REQ-V19, AC-V36).
 *
 * @param {unknown} data
 * @returns {Record<string, unknown>}
 */
function buildBackfillPatch(data) {
  if (!isPlainObject(data)) return {};

  const normalized = normalizeVinylDoc(data);
  const patch = {};

  for (const field of BACKFILL_FIELDS) {
    if (!hasOwn(data, field)) patch[field] = normalized[field];
  }

  if (
    typeof data.titleNormalized !== "string" ||
    data.titleNormalized.trim() === ""
  ) {
    patch.titleNormalized = normalized.titleNormalized;
  }

  if (
    typeof data.artistNormalized !== "string" ||
    data.artistNormalized.trim() === ""
  ) {
    patch.artistNormalized = normalized.artistNormalized;
  }

  if (!hasOwn(data, "source")) patch.source = sourceForData(data);
  if (!hasOwn(data, "metadataCachedAt")) patch.metadataCachedAt = null;

  return patch;
}

/** @typedef {{ type: "set"|"update"|"delete", ref: unknown, data?: Record<string, unknown>, patch?: Record<string, unknown> }} BatchOperation */

function applyOperation(batch, operation) {
  if (operation.type === "set") {
    batch.set(operation.ref, operation.data);
  } else if (operation.type === "update") {
    batch.update(operation.ref, operation.patch);
  } else {
    batch.delete(operation.ref);
  }
}

/**
 * Commits operations in chunks. `finalOperations` travel in the last
 * batch so a parent update/delete stays inside the same commit
 * (NFR-V06).
 *
 * @param {Array<BatchOperation>} operations
 * @param {number} chunkSize
 * @param {Array<BatchOperation>} [finalOperations]
 */
async function commitOperations(operations, chunkSize, finalOperations = []) {
  const ops = Array.isArray(operations) ? operations : [];
  const finals = Array.isArray(finalOperations) ? finalOperations : [];

  if (ops.length === 0) {
    if (finals.length === 0) return;
    const batch = writeBatch(db);
    for (const operation of finals) applyOperation(batch, operation);
    await batch.commit();
    return;
  }

  let index = 0;
  do {
    const batch = writeBatch(db);
    const chunk = ops.slice(index, index + chunkSize);
    index += chunk.length;

    for (const operation of chunk) applyOperation(batch, operation);

    if (index >= ops.length) {
      for (const operation of finals) applyOperation(batch, operation);
    }

    await batch.commit();
  } while (index < ops.length);
}

// -------------------------------------------------------------
// Document normalization
// -------------------------------------------------------------

function normalizeVinyl(id, data) {
  const normalized = normalizeVinylDoc(data);
  return {
    ...normalized,
    id,
    vinylId: id,
    docId: id,
    source: sourceForData(data),
  };
}

function normalizeNote(id, data) {
  const category =
    typeof data.category === "string" && NOTE_CATEGORY_SET.has(data.category)
      ? data.category
      : "listening";
  const trackRef = cleanTextOrNull(data.trackRef, MAX_TRACK_REF);

  return {
    id,
    noteId: id,
    category,
    trackRef,
    content: typeof data.content === "string" ? data.content : "",
    isPinned: data.isPinned === true,
    createdAt: data.createdAt ?? null,
  };
}

function normalizeCollection(id, data) {
  return {
    id,
    collectionId: id,
    name: typeof data.name === "string" ? data.name : "",
    description:
      typeof data.description === "string" ? data.description : null,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

// -------------------------------------------------------------
// Catalog metadata builders (DB-V01, DB-V04, ALG-V12)
// -------------------------------------------------------------

/**
 * Metadata-only patch: it never contains personal inventory fields
 * (ownership, prices, conditions, favorite, shelves, notes), so an
 * upsert can merge it without overwriting user data (AC-V10).
 *
 * @param {Record<string, unknown>} item
 * @returns {Record<string, unknown>}
 */
function buildCatalogMetadataPatch(item) {
  const patch = {};

  const discogsReleaseId = toIdStringOrNull(item.discogsReleaseId);
  if (discogsReleaseId !== null) patch.discogsReleaseId = discogsReleaseId;

  const mbid = toIdStringOrNull(item.mbid);
  if (mbid !== null) patch.mbid = mbid;

  const barcode = normalizeBarcode(item.barcode);
  if (barcode !== null) patch.barcode = barcode;

  const artist = cleanText(item.artist, MAX_ARTIST);
  if (artist !== "") {
    patch.artist = artist;
    patch.artistNormalized = normalizeComparableText(artist);
  }

  const title = cleanText(item.title, MAX_TITLE);
  if (title !== "") {
    patch.title = title;
    patch.titleNormalized = normalizeComparableText(title);
  }

  const releaseYear = toIntegerInRange(item.releaseYear, 1000, 9999);
  if (releaseYear !== null) {
    patch.releaseYear = releaseYear;
    patch.decadeId = computeDecadeId(releaseYear);
  }

  const label = cleanTextOrNull(item.label, MAX_LABEL);
  if (label !== null) patch.label = label;

  const catalogNumber = cleanTextOrNull(
    item.catalogNumber,
    MAX_CATALOG_NUMBER
  );
  if (catalogNumber !== null) patch.catalogNumber = catalogNumber;

  const vinylFormat = catalogVinylFormat(item.vinylFormat);
  if (vinylFormat !== null) patch.vinylFormat = vinylFormat;

  const rpm = toIntegerOrNull(item.rpm);
  if (rpm !== null && RPM_SET.has(rpm)) patch.rpm = rpm;

  const country = cleanTextOrNull(item.country, MAX_COUNTRY);
  if (country !== null) patch.country = country;

  const genres = normalizeStringList(item.genres, MAX_GENRES);
  if (genres.length > 0) patch.genres = genres;

  if (Array.isArray(item.tracklist) && item.tracklist.length > 0) {
    patch.tracklist = normalizeTracklist(item.tracklist, { dropEmpty: true });
  }

  const coverUrl = cleanTextOrNull(item.coverUrl, MAX_URL);
  if (coverUrl !== null) patch.coverUrl = coverUrl;

  const catalogUrl = cleanTextOrNull(item.catalogUrl, MAX_URL);
  if (catalogUrl !== null) {
    patch.catalogUrl = catalogUrl;
  } else if (discogsReleaseId !== null) {
    patch.catalogUrl = `https://www.discogs.com/release/${discogsReleaseId}`;
  } else if (mbid !== null) {
    patch.catalogUrl = `https://musicbrainz.org/release/${mbid}`;
  }

  return patch;
}

/**
 * Builds a brand new catalog document with the AC-V09 defaults.
 *
 * @param {Record<string, unknown>} item
 * @param {"discogs"|"musicbrainz"} source
 * @returns {Record<string, unknown>}
 */
function buildCatalogVinylDoc(item, source) {
  const metadata = buildCatalogMetadataPatch(item);
  const base = normalizeVinylDoc(metadata);
  const acquiredAt = todayLocalDate();

  return {
    source,
    discogsReleaseId: metadata.discogsReleaseId ?? null,
    mbid: metadata.mbid ?? null,
    barcode: base.barcode,
    artist: base.artist,
    artistNormalized: base.artistNormalized,
    title: base.title,
    titleNormalized: base.titleNormalized,
    releaseYear: base.releaseYear,
    label: base.label,
    catalogNumber: base.catalogNumber,
    vinylFormat: base.vinylFormat,
    rpm: base.rpm,
    country: base.country,
    genres: base.genres,
    tracklist: base.tracklist,
    coverUrl: base.coverUrl,
    coverDataUrl: null,
    ownershipStatus: "owned",
    acquiredAt,
    purchasePrice: null,
    currency: "EUR",
    estimatedValue: null,
    conditionMedia: "",
    conditionSleeve: "",
    decadeId: base.decadeId,
    catalogUrl: base.catalogUrl,
    metadataCachedAt: null,
    isFavorite: false,
    userRating: null,
    userReview: null,
    tags: [],
    collectionIds: [],
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Builds a manual document. Required artist/title are validated and the
 * id is auto-generated by Firestore (ALG-V12, AC-V08, AC-V37).
 *
 * @param {Record<string, unknown>} payload
 * @returns {Record<string, unknown>}
 */
function buildManualVinylDoc(payload) {
  const artist = requireArtist(payload.artist);
  const title = requireTitle(payload.title);

  const releaseYear =
    payload.releaseYear === null || payload.releaseYear === undefined
      ? null
      : parserError(
          parseReleaseYear,
          payload.releaseYear,
          "Introduce un año válido."
        );
  const rpm =
    payload.rpm === null || payload.rpm === undefined
      ? null
      : parserError(
          parseRpm,
          payload.rpm,
          "Introduce unas revoluciones válidas (33, 45 o 78)."
        );
  const vinylFormat = requireVinylFormat(
    payload.vinylFormat ?? payload.format
  );
  const label = optionalTextOrThrow(
    payload.label,
    MAX_LABEL,
    `El sello no puede superar los ${MAX_LABEL} caracteres.`
  );
  const catalogNumber = optionalTextOrThrow(
    payload.catalogNumber ?? payload.catno,
    MAX_CATALOG_NUMBER,
    `El número de catálogo no puede superar los ${MAX_CATALOG_NUMBER} caracteres.`
  );
  const country = optionalTextOrThrow(
    payload.country,
    MAX_COUNTRY,
    `El país no puede superar los ${MAX_COUNTRY} caracteres.`
  );
  const genres = normalizeStringList(payload.genres, MAX_GENRES);
  const tracklist = normalizeTracklist(payload.tracklist, { dropEmpty: true });
  const coverUrl = optionalTextOrThrow(
    payload.coverUrl,
    MAX_URL,
    "La URL de la portada no es válida."
  );
  const coverDataUrl = optionalTextOrThrow(
    payload.coverDataUrl,
    MAX_COVER_DATA_URL,
    "La imagen es demasiado grande. Usa una de menos de 900 KB."
  );
  const catalogUrl = optionalTextOrThrow(
    payload.catalogUrl,
    MAX_URL,
    "La URL del catálogo no es válida."
  );

  const ownershipStatus = normalizeOwnershipStatusOrDefault(
    payload.ownershipStatus ?? payload.status
  );
  const acquiredAt = hasOwn(payload, "acquiredAt")
    ? normalizeAcquiredAt(payload.acquiredAt)
    : ownershipStatus === "owned"
      ? todayLocalDate()
      : null;
  const purchasePrice = hasOwn(payload, "purchasePrice")
    ? parserError(
        parsePrice,
        payload.purchasePrice,
        "Introduce un precio válido, mayor o igual a 0."
      )
    : null;
  const estimatedValue = hasOwn(payload, "estimatedValue")
    ? parserError(
        parsePrice,
        payload.estimatedValue,
        "Introduce un precio válido, mayor o igual a 0."
      )
    : null;
  const currency = normalizeCurrency(payload.currency);
  const conditionMedia = requireCondition(payload.conditionMedia);
  const conditionSleeve = requireCondition(payload.conditionSleeve);
  const userRating = hasOwn(payload, "userRating")
    ? parserError(
        parseUserRating,
        payload.userRating,
        "Introduce una nota entre 0 y 10, en medios puntos."
      )
    : null;
  const userReview = optionalTextOrThrow(
    payload.userReview,
    MAX_REVIEW,
    `La reseña no puede superar los ${MAX_REVIEW} caracteres.`
  );
  const tags = normalizeTags(payload.tags);
  const collectionIds = hasOwn(payload, "collectionIds")
    ? normalizeCollectionIds(payload.collectionIds)
    : [];
  const barcode = normalizeBarcode(payload.barcode);

  const base = normalizeVinylDoc({
    artist,
    title,
    releaseYear,
    label,
    catalogNumber,
    vinylFormat,
    rpm,
    country,
    genres,
    tracklist,
    coverUrl,
  });

  return {
    source: "manual",
    discogsReleaseId: null,
    mbid: null,
    barcode,
    artist: base.artist,
    artistNormalized: base.artistNormalized,
    title: base.title,
    titleNormalized: base.titleNormalized,
    releaseYear: base.releaseYear,
    label,
    catalogNumber,
    vinylFormat,
    rpm,
    country,
    genres,
    tracklist,
    coverUrl,
    coverDataUrl,
    ownershipStatus,
    acquiredAt,
    purchasePrice,
    currency,
    estimatedValue,
    conditionMedia,
    conditionSleeve,
    decadeId: base.decadeId,
    catalogUrl,
    metadataCachedAt: null,
    isFavorite: payload.isFavorite === true,
    userRating,
    userReview,
    tags,
    collectionIds,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

// -------------------------------------------------------------
// Queries (ALG-V02, D-V10)
// -------------------------------------------------------------

/**
 * Only server filters go to Firestore: one equality (`ownershipStatus`
 * or `isFavorite`) plus the optional shelf/decade constraints. With
 * `all` there is no equality and the filters stay in the client.
 *
 * @param {string} uid
 * @param {Record<string, unknown>} filters
 */
function buildVinylsQuery(uid, filters) {
  const input = filters ?? {};
  if (!isPlainObject(input)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "Los filtros de la colección no son válidos."
    );
  }

  if (
    input.favorite !== undefined &&
    input.favorite !== null &&
    typeof input.favorite !== "boolean"
  ) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El filtro de favoritos no es válido."
    );
  }

  const rawStatus = (
    typeof input.status === "string"
      ? input.status
      : typeof input.ownershipStatus === "string"
        ? input.ownershipStatus
        : ""
  ).trim();

  const wantsFavorite =
    input.favorite === true ||
    rawStatus === "favorites" ||
    rawStatus === "favorite";
  const wantsStatus =
    rawStatus !== "" &&
    rawStatus !== "all" &&
    rawStatus !== "favorites" &&
    rawStatus !== "favorite";

  if (wantsStatus && wantsFavorite) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "No se pueden combinar el filtro de estado y el de favoritos."
    );
  }

  const constraints = [];

  if (wantsStatus) {
    constraints.push(
      where("ownershipStatus", "==", requireOwnershipStatus(rawStatus))
    );
  } else if (wantsFavorite) {
    constraints.push(where("isFavorite", "==", true));
  }

  if (wantsStatus || wantsFavorite) {
    const collectionValue = input.collection ?? input.collectionId;
    const collectionId =
      collectionValue === undefined ||
      collectionValue === null ||
      collectionValue === ""
        ? null
        : requireCollectionId(collectionValue);

    if (collectionId !== null) {
      constraints.push(
        where("collectionIds", "array-contains", collectionId)
      );
    } else {
      const decadeValue = input.decadeId ?? input.decade;
      if (
        typeof decadeValue === "string" &&
        decadeValue.trim() !== "" &&
        decadeValue.trim() !== "all" &&
        decadeValue.trim() !== "todas"
      ) {
        constraints.push(where("decadeId", "==", decadeValue.trim()));
      }
    }
  }

  return query(vinylsCollectionRef(uid), ...constraints);
}

function defaultSnapshotError(error) {
  console.error("No se pudo cargar la colección de vinilos.", error);
}

// -------------------------------------------------------------
// Reads and subscriptions
// -------------------------------------------------------------

/**
 * Reads a vinyl from the library. Never calls the network (ALG-V06).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @returns {Promise<ReturnType<typeof normalizeVinyl>|null>}
 */
export async function getVinyl(vinylOrId) {
  const uid = requireSession();
  const id = resolveVinylId(vinylOrId);
  const snapshot = await getDoc(vinylRef(uid, id));
  return snapshot.exists()
    ? normalizeVinyl(id, snapshot.data() || {})
    : null;
}

/**
 * Lists the collection applying only the server filters of ALG-V02.
 *
 * @param {Record<string, unknown>} [filters]
 * @returns {Promise<Array<ReturnType<typeof normalizeVinyl>>>}
 */
export async function listVinyls(filters = {}) {
  const uid = requireSession();
  const snapshot = await getDocs(buildVinylsQuery(uid, filters));
  return snapshot.docs.map((item) =>
    normalizeVinyl(item.id, item.data() || {})
  );
}

/**
 * Real-time subscription. Accepts `subscribeVinyls(filters, onData,
 * onError)` or `subscribeVinyls(onData, onError)`.
 *
 * @param {Record<string, unknown>|((vinyls: Array<ReturnType<typeof normalizeVinyl>>) => void)} filters
 * @param {Function} [onData]
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeVinyls(filters = {}, onData, onError) {
  let activeFilters = filters;
  let activeOnData = onData;
  let activeOnError = onError;

  if (typeof filters === "function") {
    activeOnError = /** @type {any} */ (onData);
    activeOnData = filters;
    activeFilters = {};
  }

  const uid = requireSession();
  if (typeof activeOnData !== "function") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "Falta el callback de la colección."
    );
  }
  if (activeOnError !== undefined && typeof activeOnError !== "function") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    buildVinylsQuery(uid, activeFilters),
    (snapshot) => {
      activeOnData(
        snapshot.docs.map((item) =>
          normalizeVinyl(item.id, item.data() || {})
        )
      );
    },
    activeOnError || defaultSnapshotError
  );
}

/**
 * Subscription to a single vinyl; emits `null` when deleted.
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {(vinyl: ReturnType<typeof normalizeVinyl>|null) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeVinyl(vinylOrId, onData, onError) {
  const uid = requireSession();
  const id = resolveVinylId(vinylOrId);
  if (typeof onData !== "function") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "Falta el callback del vinilo."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    vinylRef(uid, id),
    (snapshot) => {
      onData(
        snapshot.exists()
          ? normalizeVinyl(id, snapshot.data() || {})
          : null
      );
    },
    onError || defaultSnapshotError
  );
}

// -------------------------------------------------------------
// Adds (DB-V04, ALG-V12, AC-V08, AC-V09, AC-V10)
// -------------------------------------------------------------

/**
 * Catalog upsert: deduplicates against the loaded snapshot with
 * `findDuplicateVinyl` (ALG-V10), merges only metadata and returns the
 * existing id (AC-V10). New documents use `dg-…`/`mb-…` ids (DB-V04).
 *
 * @param {Record<string, unknown>} item VinylCatalogItem.
 * @param {Array<Record<string, unknown>>} [snapshot] Loaded collection.
 * @returns {Promise<string>} Document id.
 */
export async function addFromCatalog(item, snapshot = []) {
  const uid = requireSession();
  const source = requireObject(
    item,
    "Los datos del vinilo no son válidos."
  );
  if (!Array.isArray(snapshot)) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La colección no está cargada."
    );
  }

  const catalogSource = resolveCatalogSource(source);
  if (catalogSource === null) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El vinilo no tiene un identificador de catálogo válido."
    );
  }

  const ids = resolveCatalogIds(source, catalogSource);
  const derivedId = catalogDocId(catalogSource, ids);

  const duplicate = findDuplicateVinyl(snapshot, source);
  const targetId =
    (duplicate === null ? null : snapshotVinylId(duplicate)) ?? derivedId;

  if (targetId === null) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El vinilo no tiene un identificador de catálogo válido."
    );
  }

  const ref = vinylRef(uid, targetId);
  const catalogItem = {
    ...source,
    discogsReleaseId: ids.discogsReleaseId,
    mbid: ids.mbid,
  };

  return runTransaction(db, async (transaction) => {
    const current = await transaction.get(ref);
    if (!current.exists()) {
      transaction.set(
        ref,
        buildCatalogVinylDoc(catalogItem, catalogSource)
      );
      return ref.id;
    }

    const data = current.data() || {};
    const metadata = buildCatalogMetadataPatch(catalogItem);

    if (Array.isArray(metadata.tracklist)) {
      metadata.tracklist = mergeTracklistFavorites(
        data.tracklist,
        metadata.tracklist
      );
    }

    transaction.update(ref, {
      ...buildBackfillPatch(data),
      ...metadata,
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  });
}

/**
 * Manual add with an auto id, `source:"manual"` and zero network calls
 * (ALG-V12, AC-V08, AC-V37).
 *
 * @param {Record<string, unknown>} input
 * @returns {Promise<string>} Created document id.
 */
export async function addManual(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos del vinilo manual no son válidos."
  );
  const data = buildManualVinylDoc(payload);
  const ref = await addDoc(vinylsCollectionRef(uid), data);
  return ref.id;
}

// -------------------------------------------------------------
// Vinyl mutations (ALG-V12, ALG-V13, D-V08)
// -------------------------------------------------------------

/**
 * Runs an atomic mutation on a vinyl and persists the ALG-V11 backfill
 * in the same write (DB-V04, AC-V36). `decadeId` is recalculated from
 * the resulting `releaseYear` (D-V08).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {(data: Record<string, unknown>) => Record<string, unknown>|null} mutate
 * @returns {Promise<string>}
 */
async function transactVinyl(vinylOrId, mutate) {
  const uid = requireSession();
  const id = resolveVinylId(vinylOrId);
  const ref = vinylRef(uid, id);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new VinylsRepositoryError(
        "NOT_FOUND",
        "El vinilo ya no existe en tu colección."
      );
    }

    const data = snapshot.data() || {};
    const changes = mutate(data) ?? {};
    const nextReleaseYear = hasOwn(changes, "releaseYear")
      ? changes.releaseYear
      : data.releaseYear;
    const nextDecadeId = computeDecadeId(nextReleaseYear);

    if (nextDecadeId !== data.decadeId) {
      changes.decadeId = nextDecadeId;
    }

    const backfill = buildBackfillPatch(data);

    if (
      Object.keys(changes).length === 0 &&
      Object.keys(backfill).length === 0
    ) {
      return;
    }

    transaction.update(ref, {
      ...backfill,
      ...changes,
      updatedAt: serverTimestamp(),
    });
  });

  return id;
}

/**
 * Ownership change with the AC-V11 `acquiredAt` rule: entering `owned`
 * with an empty date stamps today, repeating it is idempotent, and
 * leaving `owned` preserves the acquisition date and price.
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string} status
 * @returns {Promise<string>}
 */
export async function setOwnershipStatus(vinylOrId, status) {
  const nextStatus = requireOwnershipStatus(status);

  return transactVinyl(vinylOrId, (data) => {
    const currentStatus =
      typeof data.ownershipStatus === "string"
        ? data.ownershipStatus
        : null;

    if (currentStatus === nextStatus) {
      if (nextStatus !== "owned" || !isEmptyAcquiredAt(data.acquiredAt)) {
        return {};
      }
    }

    const patch = { ownershipStatus: nextStatus };
    if (nextStatus === "owned" && isEmptyAcquiredAt(data.acquiredAt)) {
      patch.acquiredAt = todayLocalDate();
    }
    return patch;
  });
}

/**
 * Immediate favorite toggle (AC-V15, AC-V18).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {boolean} isFavorite
 * @returns {Promise<string>}
 */
export async function setFavorite(vinylOrId, isFavorite) {
  if (typeof isFavorite !== "boolean") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El valor de favorito no es válido."
    );
  }
  return transactVinyl(vinylOrId, () => ({ isFavorite }));
}

/**
 * Immediate Goldmine condition write. Accepts
 * `setCondition(vinyl, { conditionMedia, conditionSleeve })`,
 * `setCondition(vinyl, "NM", "VG+")` or the kind form
 * `setCondition(vinyl, "media"|"sleeve", "NM")` (AC-V15).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {Record<string, unknown>|string} mediaOrFields
 * @param {string} [sleeve]
 * @returns {Promise<string>}
 */
export async function setCondition(vinylOrId, mediaOrFields, sleeve) {
  const patch = {};

  if (isPlainObject(mediaOrFields)) {
    const fields = mediaOrFields;
    if (hasOwn(fields, "conditionMedia") || hasOwn(fields, "media")) {
      patch.conditionMedia = requireCondition(
        fields.conditionMedia ?? fields.media
      );
    }
    if (hasOwn(fields, "conditionSleeve") || hasOwn(fields, "sleeve")) {
      patch.conditionSleeve = requireCondition(
        fields.conditionSleeve ?? fields.sleeve
      );
    }
  } else if (typeof mediaOrFields === "string") {
    if (
      (mediaOrFields === "media" || mediaOrFields === "sleeve") &&
      typeof sleeve === "string"
    ) {
      const key =
        mediaOrFields === "media" ? "conditionMedia" : "conditionSleeve";
      patch[key] = requireCondition(sleeve);
    } else if (typeof sleeve === "string") {
      patch.conditionMedia = requireCondition(mediaOrFields);
      patch.conditionSleeve = requireCondition(sleeve);
    } else {
      patch.conditionMedia = requireCondition(mediaOrFields);
    }
  } else {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La condición del vinilo no es válida."
    );
  }

  if (Object.keys(patch).length === 0) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  return transactVinyl(vinylOrId, () => patch);
}

/**
 * Convenience wrapper for the media condition (AC-V15).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string} condition
 * @returns {Promise<string>}
 */
export async function setConditionMedia(vinylOrId, condition) {
  const value = requireCondition(condition);
  return transactVinyl(vinylOrId, () => ({ conditionMedia: value }));
}

/**
 * Convenience wrapper for the sleeve condition (AC-V15).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string} condition
 * @returns {Promise<string>}
 */
export async function setConditionSleeve(vinylOrId, condition) {
  const value = requireCondition(condition);
  return transactVinyl(vinylOrId, () => ({ conditionSleeve: value }));
}

/**
 * Save-style block: acquisition date, price, currency, estimated value,
 * rating, review and tags (ALG-V12, AC-V15, AC-V17).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {{
 *   acquiredAt?: string|null,
 *   purchasePrice?: number|string|null,
 *   currency?: string,
 *   estimatedValue?: number|string|null,
 *   userRating?: number|string|null,
 *   userReview?: string|null,
 *   tags?: string[]|string
 * }} fields
 * @returns {Promise<string>}
 */
export async function updatePersonal(vinylOrId, fields) {
  const input = requireObject(fields, "No hay cambios que guardar.");
  const patch = {};

  if (hasOwn(input, "acquiredAt")) {
    patch.acquiredAt = normalizeAcquiredAt(input.acquiredAt);
  }
  if (hasOwn(input, "purchasePrice")) {
    patch.purchasePrice = parserError(
      parsePrice,
      input.purchasePrice,
      "Introduce un precio válido, mayor o igual a 0."
    );
  }
  if (hasOwn(input, "currency")) {
    patch.currency = normalizeCurrency(input.currency);
  }
  if (hasOwn(input, "estimatedValue")) {
    patch.estimatedValue = parserError(
      parsePrice,
      input.estimatedValue,
      "Introduce un precio válido, mayor o igual a 0."
    );
  }
  if (hasOwn(input, "userRating")) {
    patch.userRating = parserError(
      parseUserRating,
      input.userRating,
      "Introduce una nota entre 0 y 10, en medios puntos."
    );
  }
  if (hasOwn(input, "userReview")) {
    patch.userReview = optionalTextOrThrow(
      input.userReview,
      MAX_REVIEW,
      `La reseña no puede superar los ${MAX_REVIEW} caracteres.`
    );
  }
  if (hasOwn(input, "tags")) {
    patch.tags = normalizeTags(input.tags);
  }

  if (Object.keys(patch).length === 0) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  return transactVinyl(vinylOrId, () => patch);
}

/**
 * Assigns the complete set of shelves of a vinyl (DB-V01, AC-V23).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string[]} collectionIds
 * @returns {Promise<string>}
 */
export async function setCollections(vinylOrId, collectionIds) {
  const ids = normalizeCollectionIds(collectionIds);
  return transactVinyl(vinylOrId, () => ({ collectionIds: ids }));
}

/** Alias kept for the view naming symmetry with the other categories. */
export const setVinylCollections = setCollections;

/**
 * Builds the editor patch from the full vinyl form (UI-V11, T-V12).
 * Only known fields are written; `source` and document ids are
 * immutable (DB-V04).
 *
 * @param {Record<string, unknown>} input
 * @returns {Record<string, unknown>}
 */
function buildEditorPatch(input) {
  const patch = {};

  if (hasOwn(input, "artist")) {
    patch.artist = requireArtist(input.artist);
    patch.artistNormalized = normalizeComparableText(patch.artist);
  }
  if (hasOwn(input, "title")) {
    patch.title = requireTitle(input.title);
    patch.titleNormalized = normalizeComparableText(patch.title);
  }
  if (hasOwn(input, "releaseYear")) {
    patch.releaseYear = parserError(
      parseReleaseYear,
      input.releaseYear,
      "Introduce un año válido."
    );
    patch.decadeId = computeDecadeId(patch.releaseYear);
  }
  if (hasOwn(input, "label")) {
    patch.label = optionalTextOrThrow(
      input.label,
      MAX_LABEL,
      `El sello no puede superar los ${MAX_LABEL} caracteres.`
    );
  }
  if (hasOwn(input, "catalogNumber") || hasOwn(input, "catno")) {
    patch.catalogNumber = optionalTextOrThrow(
      input.catalogNumber ?? input.catno,
      MAX_CATALOG_NUMBER,
      `El número de catálogo no puede superar los ${MAX_CATALOG_NUMBER} caracteres.`
    );
  }
  if (hasOwn(input, "country")) {
    patch.country = optionalTextOrThrow(
      input.country,
      MAX_COUNTRY,
      `El país no puede superar los ${MAX_COUNTRY} caracteres.`
    );
  }
  if (hasOwn(input, "barcode")) {
    patch.barcode = normalizeBarcode(input.barcode);
  }
  if (hasOwn(input, "vinylFormat") || hasOwn(input, "format")) {
    patch.vinylFormat = requireVinylFormat(
      input.vinylFormat ?? input.format
    );
  }
  if (hasOwn(input, "rpm")) {
    patch.rpm = parserError(
      parseRpm,
      input.rpm,
      "Introduce unas revoluciones válidas (33, 45 o 78)."
    );
  }
  if (hasOwn(input, "genres")) {
    patch.genres = normalizeStringList(input.genres, MAX_GENRES);
  }
  if (hasOwn(input, "tracklist")) {
    patch.tracklist = normalizeTracklist(input.tracklist, { dropEmpty: true });
  }
  if (hasOwn(input, "coverUrl")) {
    patch.coverUrl = optionalTextOrThrow(
      input.coverUrl,
      MAX_URL,
      "La URL de la portada no es válida."
    );
  }
  if (hasOwn(input, "coverDataUrl")) {
    patch.coverDataUrl = optionalTextOrThrow(
      input.coverDataUrl,
      MAX_COVER_DATA_URL,
      "La imagen es demasiado grande. Usa una de menos de 900 KB."
    );
  }
  if (hasOwn(input, "catalogUrl")) {
    patch.catalogUrl = optionalTextOrThrow(
      input.catalogUrl,
      MAX_URL,
      "La URL del catálogo no es válida."
    );
  }
  if (hasOwn(input, "acquiredAt")) {
    patch.acquiredAt = normalizeAcquiredAt(input.acquiredAt);
  }
  if (hasOwn(input, "purchasePrice")) {
    patch.purchasePrice = parserError(
      parsePrice,
      input.purchasePrice,
      "Introduce un precio válido, mayor o igual a 0."
    );
  }
  if (hasOwn(input, "currency")) {
    patch.currency = normalizeCurrency(input.currency);
  }
  if (hasOwn(input, "estimatedValue")) {
    patch.estimatedValue = parserError(
      parsePrice,
      input.estimatedValue,
      "Introduce un precio válido, mayor o igual a 0."
    );
  }
  if (hasOwn(input, "conditionMedia")) {
    patch.conditionMedia = requireCondition(input.conditionMedia);
  }
  if (hasOwn(input, "conditionSleeve")) {
    patch.conditionSleeve = requireCondition(input.conditionSleeve);
  }
  if (hasOwn(input, "isFavorite")) {
    if (typeof input.isFavorite !== "boolean") {
      throw new VinylsRepositoryError(
        "VALIDATION",
        "El valor de favorito no es válido."
      );
    }
    patch.isFavorite = input.isFavorite;
  }
  if (hasOwn(input, "userRating")) {
    patch.userRating = parserError(
      parseUserRating,
      input.userRating,
      "Introduce una nota entre 0 y 10, en medios puntos."
    );
  }
  if (hasOwn(input, "userReview")) {
    patch.userReview = optionalTextOrThrow(
      input.userReview,
      MAX_REVIEW,
      `La reseña no puede superar los ${MAX_REVIEW} caracteres.`
    );
  }
  if (hasOwn(input, "tags")) {
    patch.tags = normalizeTags(input.tags);
  }
  if (hasOwn(input, "collectionIds")) {
    patch.collectionIds = normalizeCollectionIds(input.collectionIds);
  }

  return patch;
}

/**
 * Full editor save (UI-V11, T-V12). It keeps the AC-V11 acquisition
 * rule when the form changes the ownership status.
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {Record<string, unknown>} input
 * @returns {Promise<string>}
 */
export async function updateVinyl(vinylOrId, input) {
  const payload = requireObject(input, "No hay cambios que guardar.");
  const basePatch = buildEditorPatch(payload);

  return transactVinyl(vinylOrId, (data) => {
    const patch = { ...basePatch };

    if (hasOwn(payload, "ownershipStatus") || hasOwn(payload, "status")) {
      const nextStatus = requireOwnershipStatus(
        payload.ownershipStatus ?? payload.status
      );
      patch.ownershipStatus = nextStatus;

      if (
        nextStatus === "owned" &&
        !hasOwn(payload, "acquiredAt") &&
        isEmptyAcquiredAt(data.acquiredAt)
      ) {
        patch.acquiredAt = todayLocalDate();
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new VinylsRepositoryError(
        "VALIDATION",
        "No hay cambios que guardar."
      );
    }
    return patch;
  });
}

/**
 * Immediate track favorite toggle (AC-V19). With a boolean third
 * argument it sets that value; otherwise it flips the stored one.
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {number} index
 * @param {boolean} [isFavoriteTrack]
 * @returns {Promise<{ vinylId: string, index: number, isFavoriteTrack: boolean }>}
 */
export async function toggleTrackFavorite(
  vinylOrId,
  index,
  isFavoriteTrack
) {
  if (!Number.isInteger(index) || index < 0) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La pista no es válida."
    );
  }
  if (
    isFavoriteTrack !== undefined &&
    typeof isFavoriteTrack !== "boolean"
  ) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El valor de favorito de la pista no es válido."
    );
  }

  const vinylId = resolveVinylId(vinylOrId);
  let nextValue = false;

  await transactVinyl(vinylId, (data) => {
    const tracklist = normalizeTracklist(data.tracklist);
    if (index >= tracklist.length) {
      throw new VinylsRepositoryError(
        "VALIDATION",
        "La pista no existe."
      );
    }

    const next = tracklist.map((entry, position) => {
      if (position !== index) return entry;
      nextValue =
        typeof isFavoriteTrack === "boolean"
          ? isFavoriteTrack
          : !entry.isFavoriteTrack;
      return { ...entry, isFavoriteTrack: nextValue };
    });

    return { tracklist: next };
  });

  return { vinylId, index, isFavoriteTrack: nextValue };
}

/**
 * Immediate track removal outside the Save block (ALG-V13, AC-V19).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {number} index
 * @returns {Promise<{ vinylId: string, tracklist: Array<Record<string, unknown>> }>}
 */
export async function removeTrack(vinylOrId, index) {
  if (!Number.isInteger(index) || index < 0) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "La pista no es válida."
    );
  }

  const vinylId = resolveVinylId(vinylOrId);
  let nextTracklist = [];

  await transactVinyl(vinylId, (data) => {
    const tracklist = normalizeTracklist(data.tracklist);
    if (index >= tracklist.length) {
      throw new VinylsRepositoryError(
        "VALIDATION",
        "La pista no existe."
      );
    }
    nextTracklist = tracklist.filter((_, position) => position !== index);
    return { tracklist: nextTracklist };
  });

  return { vinylId, tracklist: nextTracklist };
}

// -------------------------------------------------------------
// Detail cache (ALG-V06, AC-V32)
// -------------------------------------------------------------

/**
 * Metadata-only patch for a fetched detail. Track favorites are
 * preserved from the stored document.
 *
 * @param {Record<string, unknown>} detail
 * @param {Record<string, unknown>} existing
 * @returns {Record<string, unknown>}
 */
function buildDetailPatch(detail, existing) {
  const patch = {};

  const artist = cleanText(detail.artist, MAX_ARTIST);
  if (artist !== "") {
    patch.artist = artist;
    patch.artistNormalized = normalizeComparableText(artist);
  }

  const title = cleanText(detail.title, MAX_TITLE);
  if (title !== "") {
    patch.title = title;
    patch.titleNormalized = normalizeComparableText(title);
  }

  const releaseYear = toIntegerInRange(detail.releaseYear, 1000, 9999);
  if (releaseYear !== null) {
    patch.releaseYear = releaseYear;
    patch.decadeId = computeDecadeId(releaseYear);
  }

  const label = cleanTextOrNull(detail.label, MAX_LABEL);
  if (label !== null) patch.label = label;

  const catalogNumber = cleanTextOrNull(
    detail.catalogNumber,
    MAX_CATALOG_NUMBER
  );
  if (catalogNumber !== null) patch.catalogNumber = catalogNumber;

  const barcode = normalizeBarcode(detail.barcode);
  if (barcode !== null) patch.barcode = barcode;

  const vinylFormat = catalogVinylFormat(detail.vinylFormat);
  if (vinylFormat !== null) patch.vinylFormat = vinylFormat;

  const rpm = toIntegerOrNull(detail.rpm);
  if (rpm !== null && RPM_SET.has(rpm)) patch.rpm = rpm;

  const country = cleanTextOrNull(detail.country, MAX_COUNTRY);
  if (country !== null) patch.country = country;

  const genres = normalizeStringList(detail.genres, MAX_GENRES);
  if (genres.length > 0) patch.genres = genres;

  if (Array.isArray(detail.tracklist) && detail.tracklist.length > 0) {
    const incoming = normalizeTracklist(detail.tracklist, { dropEmpty: true });
    patch.tracklist = mergeTracklistFavorites(
      existing.tracklist,
      incoming
    );
  }

  const coverUrl = cleanTextOrNull(detail.coverUrl, MAX_URL);
  if (coverUrl !== null) patch.coverUrl = coverUrl;

  const catalogUrl = cleanTextOrNull(detail.catalogUrl, MAX_URL);
  if (catalogUrl !== null) patch.catalogUrl = catalogUrl;

  return patch;
}

/**
 * Detail cache (ALG-V06, AC-V32):
 *
 * - Manual vinyls never call the network.
 * - Complete metadata or a fresh `metadataCachedAt` means no call.
 * - `force:true` ("Actualizar datos") refreshes exactly once.
 * - A 404 (`null`) keeps the current document untouched.
 * - If the detail request fails, the stored document is returned with
 *   a Spanish notice instead of throwing (ALG-V06).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ vinyl: ReturnType<typeof normalizeVinyl>, fromCache: boolean, refreshed: boolean, notice?: string }>}
 */
export async function ensureDetailCached(vinylOrId, options = {}) {
  const uid = requireSession();
  const id = resolveVinylId(vinylOrId);
  const force = Boolean(options && options.force === true);
  const ref = vinylRef(uid, id);

  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new VinylsRepositoryError(
      "NOT_FOUND",
      "El vinilo ya no existe en tu colección."
    );
  }

  const data = snapshot.data() || {};
  const vinyl = normalizeVinyl(id, data);

  if (vinyl.source === "manual") {
    return { vinyl, fromCache: false, refreshed: false };
  }

  if (
    !force &&
    (isMetadataComplete(vinyl) || isDetailCacheFresh(vinyl.metadataCachedAt))
  ) {
    return { vinyl, fromCache: true, refreshed: false };
  }

  const discogsReleaseId = toIdStringOrNull(data.discogsReleaseId);
  const mbid = toIdStringOrNull(data.mbid);

  let detail = null;
  try {
    if (discogsReleaseId !== null) {
      detail = await fetchDiscogsRelease(discogsReleaseId);
    } else if (mbid !== null) {
      detail = await fetchMusicBrainzRelease(mbid);
    } else {
      return { vinyl, fromCache: false, refreshed: false };
    }
  } catch (error) {
    return {
      vinyl,
      fromCache: true,
      refreshed: false,
      notice:
        "No se pudieron actualizar los datos del vinilo. Se muestran los datos guardados.",
    };
  }

  if (detail === null) {
    return { vinyl, fromCache: false, refreshed: false };
  }

  const patch = buildDetailPatch(detail, data);
  const metadataCachedAt = Timestamp.now();

  await updateDoc(ref, {
    ...buildBackfillPatch(data),
    ...patch,
    metadataCachedAt,
    updatedAt: serverTimestamp(),
  });

  return {
    vinyl: normalizeVinyl(id, { ...data, ...patch, metadataCachedAt }),
    fromCache: false,
    refreshed: true,
  };
}

/**
 * Deletes a vinyl and cascades its `notes` in batches of at most 400
 * operations per commit (NFR-V06). Shelves store no vinyl ids, so the
 * document's `collectionIds` disappears with it.
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @returns {Promise<string>}
 */
export async function deleteVinyl(vinylOrId) {
  const uid = requireSession();
  const id = resolveVinylId(vinylOrId);

  const notes = await getDocs(notesCollectionRef(uid, id));
  const operations = notes.docs.map((item) => ({
    type: "delete",
    ref: item.ref,
  }));

  await commitOperations(operations, DELETE_BATCH_SIZE, [
    { type: "delete", ref: vinylRef(uid, id) },
  ]);

  return id;
}

// -------------------------------------------------------------
// Notes (DB-V02, ALG-V08, AC-V20..AC-V22, AC-V39)
// -------------------------------------------------------------

/**
 * Lazy notes load. Runs a single collection query and is only called
 * when the detail dialog opens (ALG-V08, AC-V39).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @returns {Promise<Array<ReturnType<typeof normalizeNote>>>}
 */
export async function loadNotes(vinylOrId) {
  const uid = requireSession();
  const id = resolveVinylId(vinylOrId);
  const snapshot = await getDocs(notesCollectionRef(uid, id));

  return snapshot.docs.map((item) =>
    normalizeNote(item.id, item.data() || {})
  );
}

/**
 * Adds a note with a non-empty content, `listening` as the default
 * category, an optional `trackRef` and `createdAt=serverTimestamp()`
 * (ALG-V08, AC-V20).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {{
 *   content?: string,
 *   category?: string|null,
 *   trackRef?: string|null
 * }} input
 * @returns {Promise<string>} Created note id.
 */
export async function addNote(vinylOrId, input) {
  const uid = requireSession();
  const vinylId = resolveVinylId(vinylOrId);
  const payload = requireObject(input, "Los datos de la nota no son válidos.");

  const content =
    typeof payload.content === "string" ? payload.content.trim() : "";
  if (content === "") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      NOTE_CONTENT_ERROR_MESSAGE
    );
  }
  if (content.length > MAX_NOTE_CONTENT) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      `La nota no puede superar los ${MAX_NOTE_CONTENT} caracteres.`
    );
  }

  const category = normalizeNoteCategory(payload.category);

  const trackRef =
    payload.trackRef === null || payload.trackRef === undefined
      ? null
      : optionalTextOrThrow(
          payload.trackRef,
          MAX_TRACK_REF,
          `La pista no puede superar los ${MAX_TRACK_REF} caracteres.`
        );

  const ref = await addDoc(notesCollectionRef(uid, vinylId), {
    category,
    trackRef,
    content,
    isPinned: false,
    createdAt: serverTimestamp(),
  });

  return ref.id;
}

/**
 * Immediate note pin toggle outside the Save block (AC-V21). With a
 * boolean third argument it sets that value; otherwise it flips the
 * stored one.
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string} noteId
 * @param {boolean} [isPinned]
 * @returns {Promise<{ noteId: string, isPinned: boolean }>}
 */
export async function toggleNotePin(vinylOrId, noteId, isPinned) {
  const uid = requireSession();
  const vinylId = resolveVinylId(vinylOrId);
  const targetId = requireNoteId(noteId);

  if (isPinned !== undefined && typeof isPinned !== "boolean") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El valor del alfiler no es válido."
    );
  }

  const ref = noteRef(uid, vinylId, targetId);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new VinylsRepositoryError(
        "NOT_FOUND",
        "La nota ya no existe."
      );
    }

    const data = snapshot.data() || {};
    const next =
      typeof isPinned === "boolean" ? isPinned : data.isPinned !== true;

    transaction.update(ref, { isPinned: next });
    return { noteId: targetId, isPinned: next };
  });
}

/**
 * Immediate note deletion (AC-V21).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string} noteId
 * @returns {Promise<string>} Deleted note id.
 */
export async function deleteNote(vinylOrId, noteId) {
  const uid = requireSession();
  const vinylId = resolveVinylId(vinylOrId);
  const targetId = requireNoteId(noteId);

  await deleteDoc(noteRef(uid, vinylId, targetId));
  return targetId;
}

// -------------------------------------------------------------
// Collections (DB-V03, ALG-V09, AC-V23)
// -------------------------------------------------------------

/**
 * Lists the user's shelves.
 *
 * @returns {Promise<Array<ReturnType<typeof normalizeCollection>>>}
 */
export async function listCollections() {
  const uid = requireSession();
  const snapshot = await getDocs(collectionsCollectionRef(uid));
  return snapshot.docs.map((item) =>
    normalizeCollection(item.id, item.data() || {})
  );
}

/**
 * Real-time subscription to the shelves.
 *
 * @param {(collections: Array<ReturnType<typeof normalizeCollection>>) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeCollections(onData, onError) {
  const uid = requireSession();
  if (typeof onData !== "function") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "Falta el callback de las estanterías."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    collectionsCollectionRef(uid),
    (snapshot) => {
      onData(
        snapshot.docs.map((item) =>
          normalizeCollection(item.id, item.data() || {})
        )
      );
    },
    onError || defaultSnapshotError
  );
}

async function assertCollectionNameAvailable(uid, name, ignoreId) {
  const snapshot = await getDocs(collectionsCollectionRef(uid));
  const key = collectionNameKey(name);

  for (const item of snapshot.docs) {
    if (item.id === ignoreId) continue;
    const data = item.data() || {};
    if (
      typeof data.name === "string" &&
      collectionNameKey(data.name) === key
    ) {
      throw new VinylsRepositoryError(
        "VALIDATION",
        `Ya existe una estantería llamada «${name}».`
      );
    }
  }
}

/**
 * Creates a shelf. Duplicate names (case/whitespace insensitive) are
 * rejected before writing (ALG-V09, AC-V23).
 *
 * @param {{ name: string, description?: string|null }} input
 * @returns {Promise<string>} Created collection id.
 */
export async function createCollection(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos de la estantería no son válidos."
  );
  const name = normalizeCollectionName(payload.name);
  const description = normalizeCollectionDescription(payload.description);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(collectionsCollectionRef(uid));
    const key = collectionNameKey(name);

    for (const item of snapshot.docs) {
      const data = item.data() || {};
      if (
        typeof data.name === "string" &&
        collectionNameKey(data.name) === key
      ) {
        throw new VinylsRepositoryError(
          "VALIDATION",
          `Ya existe una estantería llamada «${name}».`
        );
      }
    }

    const ref = doc(collectionsCollectionRef(uid));
    transaction.set(ref, {
      name,
      description,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  });
}

/**
 * Renames and/or updates the description of a shelf.
 *
 * @param {string} collectionId
 * @param {{ name?: string, description?: string|null }} input
 * @returns {Promise<string>}
 */
export async function updateCollection(collectionId, input) {
  const uid = requireSession();
  const id = requireCollectionId(collectionId);
  const payload = requireObject(
    input,
    "Los datos de la estantería no son válidos."
  );

  const ref = collectionRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new VinylsRepositoryError(
      "NOT_FOUND",
      "La estantería ya no existe."
    );
  }

  const patch = {};

  if (hasOwn(payload, "name")) {
    const name = normalizeCollectionName(payload.name);
    await assertCollectionNameAvailable(uid, name, id);
    patch.name = name;
  }
  if (hasOwn(payload, "description")) {
    patch.description = normalizeCollectionDescription(payload.description);
  }

  if (Object.keys(patch).length === 0) {
    throw new VinylsRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  await updateDoc(ref, {
    ...patch,
    updatedAt: serverTimestamp(),
  });
  return id;
}

/**
 * Convenience wrapper for the "Renombrar" action (ALG-V09).
 *
 * @param {string} collectionId
 * @param {string} name
 * @returns {Promise<string>}
 */
export async function renameCollection(collectionId, name) {
  return updateCollection(collectionId, { name });
}

/**
 * Deletes a shelf and removes its id from the affected vinyls in
 * batches of at most 400 operations (ALG-V09, AC-V23, NFR-V06).
 *
 * @param {string} collectionId
 * @returns {Promise<number>} Number of updated vinyls.
 */
export async function deleteCollection(collectionId) {
  const uid = requireSession();
  const id = requireCollectionId(collectionId);

  const affected = await getDocs(
    query(
      vinylsCollectionRef(uid),
      where("collectionIds", "array-contains", id)
    )
  );

  const operations = affected.docs.map((vinylDoc) => ({
    type: "update",
    ref: vinylDoc.ref,
    patch: {
      collectionIds: arrayRemove(id),
      updatedAt: serverTimestamp(),
    },
  }));

  await commitOperations(operations, DELETE_BATCH_SIZE, [
    { type: "delete", ref: collectionRef(uid, id) },
  ]);

  return affected.size;
}

/**
 * Adds or removes a vinyl from a shelf with `arrayUnion`/`arrayRemove`
 * in exactly one write (ALG-V09, AC-V23).
 *
 * @param {string|Record<string, unknown>} vinylOrId
 * @param {string} collectionId
 * @returns {Promise<{ vinylId: string, collectionIds: string[] }>}
 */
export async function toggleVinylCollection(vinylOrId, collectionId) {
  const uid = requireSession();
  const vinylId = resolveVinylId(vinylOrId);
  const targetId = requireCollectionId(collectionId);
  const ref = vinylRef(uid, vinylId);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new VinylsRepositoryError(
        "NOT_FOUND",
        "El vinilo ya no existe en tu colección."
      );
    }

    const data = snapshot.data() || {};
    const current = Array.isArray(data.collectionIds)
      ? data.collectionIds.filter((id) => typeof id === "string")
      : [];
    const isMember = current.includes(targetId);
    const next = isMember
      ? current.filter((id) => id !== targetId)
      : [...current, targetId];

    transaction.update(ref, {
      ...buildBackfillPatch(data),
      collectionIds: isMember
        ? arrayRemove(targetId)
        : arrayUnion(targetId),
      updatedAt: serverTimestamp(),
    });

    return { vinylId, collectionIds: next };
  });
}





