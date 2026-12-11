// =============================================================
// Books repository (DB-B01..DB-B04, SEC-B03, ALG-B06, ALG-B08,
// ALG-B09, ALG-B12, NFR-B06, REQ-B04, REQ-B17).
//
// Module rules:
//   - Every path is built from `auth.currentUser.uid`; no public
//     function takes a `uid` parameter (SEC-B03). Without a session a
//     BooksRepositoryError with code SESSION_EXPIRED is thrown.
//   - `users/{uid}/books`, `users/{uid}/books/{id}/notes` and
//     `users/{uid}/book_collections` are owner-only, so all format
//     validation lives here (SEC-B03, ALG-B04, ALG-B08).
//   - `addFromCatalog` deduplicates against the loaded snapshot with
//     `findDuplicateBook` (ALG-B10) and only refreshes metadata, never
//     the personal fields. New catalog ids are `ol-…`/`gb-…`
//     (DB-B04, AC-B09, AC-B38).
//   - `addManual` never touches the network and uses an auto id with
//     `source:"manual"` (ALG-B12, AC-B08).
//   - Status, favorite, owned, format, page, rereads and shelves are
//     written immediately; rating, review and tags use the Save block
//     via `updatePersonal` (ALG-B12, D-B12).
//   - Notes are loaded lazily, one collection query per book
//     (ALG-B08, AC-B39). Favorite/delete note actions are immediate.
//   - Collections never store book ids: books reference them through
//     `collectionIds`, and `deleteCollection` cleans that array in
//     `writeBatch` commits of at most 400 operations (DB-B03, NFR-B06).
//   - Legacy documents are backfilled on their first write with the
//     ALG-B11 defaults (DB-B04, REQ-B17, AC-B36).
//   - Every write stamps `updatedAt` with `serverTimestamp()`.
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
  fetchGoogleBooksVolume,
  fetchOpenLibraryEdition,
  fetchOpenLibraryWorkDetail,
} from "./booksApiClient.js";

import {
  computeProgressPercent,
  findDuplicateBook,
  incrementReread as planIncrementReread,
  normalizeBookDoc,
  normalizeBookText,
  PAGE_NUMBER_ERROR_MESSAGE,
  parsePageNumber,
  parseUserRating,
  setCurrentPage as planCurrentPage,
  setStatus as planStatusChange,
} from "./booksState.js";

import { validateCoverUrl } from "../ui/urlCover.js";

// -------------------------------------------------------------
// Model constants (DB-B01..DB-B03, ALG-B06, ALG-B08)
// -------------------------------------------------------------

/** Valid internal book statuses; UI translates them (UI-B11). */
export const BOOK_STATUSES = Object.freeze([
  "to_read",
  "reading",
  "read",
  "abandoned",
  "wishlist",
]);

/** Valid internal formats; `null` means "Sin especificar" (DB-B01). */
export const BOOK_FORMATS = Object.freeze(["physical", "ebook", "audiobook"]);

/** Detail cache lifetime: 30 days (ALG-B06, AC-B32). */
export const DETAIL_CACHE_MS = 30 * 24 * 60 * 60 * 1000;

/** Client validation message for an empty quote and comment (AC-B20). */
export const NOTE_CONTENT_ERROR_MESSAGE =
  "Escribe una cita o un comentario.";

/**
 * Maximum operations per batch. Firestore admits 500; 400 is the spec
 * ceiling (NFR-B06).
 */
export const MAX_BATCH_OPERATIONS = 400;

/** Delete chunks leave one slot for the parent document (NFR-B06). */
const DELETE_BATCH_SIZE = 399;

const MAX_ID_LENGTH = 1500;
const MAX_TITLE = 300;
const MAX_SUBTITLE = 300;
const MAX_AUTHORS = 10;
const MAX_GENRES = 10;
const MAX_PUBLISHER = 120;
const MAX_SERIES_NAME = 120;
const MAX_LANGUAGE = 40;
const MAX_DESCRIPTION = 4000;
const MAX_REVIEW = 2000;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 30;
const MAX_COLLECTION_IDS = 50;
const MAX_COLLECTION_NAME = 60;
const MAX_COLLECTION_DESCRIPTION = 300;
const MAX_NOTE_TEXT = 2000;
const MAX_CHAPTER = 120;
const MAX_TOTAL_PAGES = 10000000;
const MIN_PUBLISH_YEAR = 1000;
const MAX_PUBLISH_YEAR = 9999;
const MAX_SERIES_INDEX = 10000;

/** Fields completed from `normalizeBookDoc` on the first write (ALG-B11). */
const BACKFILL_FIELDS = Object.freeze([
  "status",
  "owned",
  "isFavorite",
  "format",
  "currentPage",
  "totalPages",
  "rereadCount",
  "collectionIds",
  "genres",
  "genreIds",
  "tags",
  "authors",
  "authorNormalized",
  "titleNormalized",
  "openLibraryKey",
  "googleBooksId",
  "isbn13",
  "isbn10",
  "subtitle",
  "publishYear",
  "publisher",
  "language",
  "seriesName",
  "seriesIndex",
  "coverUrl",
  "description",
  "externalRating",
  "ratingsCount",
  "catalogUrl",
  "userRating",
  "userReview",
  "hasSpoilers",
]);

// -------------------------------------------------------------
// Repository error
// -------------------------------------------------------------

/**
 * Stable error type for the UI: session, validation and missing docs.
 */
export class BooksRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message ready for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "BooksRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and paths (SEC-B03)
// -------------------------------------------------------------

/**
 * Returns the authenticated uid. There is no `uid` parameter: the only
 * valid source is `auth.currentUser` (SEC-B03).
 *
 * @returns {string}
 * @throws {BooksRepositoryError} SESSION_EXPIRED when there is no session.
 */
function requireSession() {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new BooksRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return user.uid;
}

/** @param {string} uid */
function booksCollectionRef(uid) {
  return collection(db, "users", uid, "books");
}

/**
 * @param {string} uid
 * @param {string} bookId
 */
function bookRef(uid, bookId) {
  return doc(db, "users", uid, "books", bookId);
}

/**
 * @param {string} uid
 * @param {string} bookId
 */
function notesCollectionRef(uid, bookId) {
  return collection(db, "users", uid, "books", bookId, "notes");
}

/**
 * @param {string} uid
 * @param {string} bookId
 * @param {string} noteId
 */
function noteRef(uid, bookId, noteId) {
  return doc(db, "users", uid, "books", bookId, "notes", noteId);
}

/** @param {string} uid */
function collectionsCollectionRef(uid) {
  return collection(db, "users", uid, "book_collections");
}

/**
 * @param {string} uid
 * @param {string} collectionId
 */
function collectionRef(uid, collectionId) {
  return doc(db, "users", uid, "book_collections", collectionId);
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
    throw new BooksRepositoryError("VALIDATION", message);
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

function normalizeOptionalText(value, maxLength, message) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new BooksRepositoryError("VALIDATION", message);
  }

  const text = value.trim();
  if (text === "") return null;
  if (text.length > maxLength) {
    throw new BooksRepositoryError("VALIDATION", message);
  }
  return text;
}

function normalizeOptionalInteger(value, min, max, message) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;

  const parsed =
    typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new BooksRepositoryError("VALIDATION", message);
  }
  return parsed;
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

function normalizeBoolean(value, message) {
  if (typeof value !== "boolean") {
    throw new BooksRepositoryError("VALIDATION", message);
  }
  return value;
}

function normalizeTextArray(value, limit) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? [value]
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
    throw new BooksRepositoryError(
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
      throw new BooksRepositoryError(
        "VALIDATION",
        `Cada etiqueta puede tener como máximo ${MAX_TAG_LENGTH} caracteres.`
      );
    }
    if (!tags.includes(tag)) tags.push(tag);
  }

  if (tags.length > MAX_TAGS) {
    throw new BooksRepositoryError(
      "VALIDATION",
      `No se pueden guardar más de ${MAX_TAGS} etiquetas.`
    );
  }
  return tags;
}

function normalizeCollectionIds(value) {
  if (!Array.isArray(value)) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "Las estanterías no son válidas."
    );
  }

  const ids = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new BooksRepositoryError(
        "VALIDATION",
        "Las estanterías no son válidas."
      );
    }
    const id = item.trim();
    if (id === "" || ids.includes(id)) continue;
    ids.push(id);
  }

  if (ids.length > MAX_COLLECTION_IDS) {
    throw new BooksRepositoryError(
      "VALIDATION",
      `No se pueden asignar más de ${MAX_COLLECTION_IDS} estanterías.`
    );
  }
  return ids;
}

function normalizeIsbnValue(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[-\s]/g, "").toUpperCase();
}

function normalizeOpenLibraryKey(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;

  const marker = "/works/";
  const index = trimmed.lastIndexOf(marker);
  const key = index >= 0 ? trimmed.slice(index + marker.length) : trimmed;
  const cleaned = key
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.json$/iu, "")
    .trim();
  return cleaned === "" ? null : cleaned;
}

function normalizeBookStatus(value) {
  if (typeof value !== "string" || !BOOK_STATUSES.includes(value.trim())) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El estado del libro no es válido."
    );
  }
  return value.trim();
}

function normalizeBookFormat(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El formato del libro no es válido."
    );
  }
  const format = value.trim();
  if (format === "") return null;
  if (!BOOK_FORMATS.includes(format)) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El formato del libro no es válido."
    );
  }
  return format;
}

function requireTitle(value, message = "El título del libro es obligatorio.") {
  if (typeof value !== "string" || value.trim() === "") {
    throw new BooksRepositoryError("VALIDATION", message);
  }

  const title = value.trim();
  if (title.length > MAX_TITLE) {
    throw new BooksRepositoryError(
      "VALIDATION",
      `El título no puede superar los ${MAX_TITLE} caracteres.`
    );
  }
  return title;
}

function requireBookId(value) {
  let candidate = value;
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value <= 0) {
      throw new BooksRepositoryError(
        "VALIDATION",
        "El identificador del libro no es válido."
      );
    }
    candidate = String(value);
  }

  if (typeof candidate !== "string") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El identificador del libro no es válido."
    );
  }

  const id = candidate.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El identificador del libro no es válido."
    );
  }
  return id;
}

function resolveBookId(bookOrId) {
  if (isPlainObject(bookOrId)) {
    const id = bookOrId.id ?? bookOrId.bookId ?? bookOrId.docId;
    return requireBookId(id);
  }
  return requireBookId(bookOrId);
}

function requireNoteId(value) {
  if (typeof value !== "string") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El identificador de la nota no es válido."
    );
  }

  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El identificador de la nota no es válido."
    );
  }
  return id;
}

function requireCollectionId(value) {
  if (typeof value !== "string") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El identificador de la estantería no es válido."
    );
  }

  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El identificador de la estantería no es válido."
    );
  }
  return id;
}

function normalizeCollectionName(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El nombre de la estantería es obligatorio."
    );
  }

  const name = value.trim();
  if (name.length > MAX_COLLECTION_NAME) {
    throw new BooksRepositoryError(
      "VALIDATION",
      `El nombre no puede superar los ${MAX_COLLECTION_NAME} caracteres.`
    );
  }
  return name;
}

function normalizeCollectionDescription(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "La descripción de la estantería no es válida."
    );
  }

  const description = value.trim();
  if (description === "") return null;
  if (description.length > MAX_COLLECTION_DESCRIPTION) {
    throw new BooksRepositoryError(
      "VALIDATION",
      `La descripción no puede superar los ${MAX_COLLECTION_DESCRIPTION} caracteres.`
    );
  }
  return description;
}

function collectionNameKey(value) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("es-ES");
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

function isMetadataComplete(book) {
  return (
    typeof book.description === "string" &&
    book.description.trim() !== "" &&
    book.externalRating !== null
  );
}

function toValidationError(error, fallbackMessage) {
  const message =
    error instanceof Error && typeof error.message === "string"
      ? error.message
      : fallbackMessage;
  return new BooksRepositoryError("VALIDATION", message, { cause: error });
}

// -------------------------------------------------------------
// Catalog identity and document builders (DB-B04, ALG-B12)
// -------------------------------------------------------------

function sourceForCatalogItem(item, docId) {
  const raw =
    typeof item.source === "string"
      ? item.source.trim().toLocaleLowerCase("en-US")
      : "";

  if (raw === "manual") return "manual";
  if (raw === "googlebooks" || raw === "google") return "googlebooks";
  if (raw === "openlibrary" || raw === "open-library") return "openlibrary";
  if (normalizeOpenLibraryKey(item.openLibraryKey ?? item.key) !== null) {
    return "openlibrary";
  }
  if (cleanTextOrNull(item.googleBooksId, MAX_ID_LENGTH) !== null) {
    return "googlebooks";
  }
  if (typeof docId === "string" && docId.startsWith("ol-")) return "openlibrary";
  if (typeof docId === "string" && docId.startsWith("gb-")) return "googlebooks";
  return "manual";
}

function catalogDocId(item) {
  if (!isPlainObject(item)) return null;

  const openLibraryKey = normalizeOpenLibraryKey(
    item.openLibraryKey ?? item.key
  );
  if (openLibraryKey !== null) {
    return `ol-${openLibraryKey.replace(/\//g, "_")}`;
  }

  const googleBooksId = cleanTextOrNull(item.googleBooksId, MAX_ID_LENGTH);
  if (googleBooksId !== null) {
    return `gb-${googleBooksId.replace(/\//g, "_")}`;
  }

  return null;
}

function entryDocId(entry) {
  if (!isPlainObject(entry)) return null;

  for (const key of ["id", "bookId", "docId"]) {
    const value = entry[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }

  return catalogDocId(entry);
}

function buildCatalogMetadataPatch(item) {
  const patch = {};

  const openLibraryKey = normalizeOpenLibraryKey(
    item.openLibraryKey ?? item.key
  );
  if (openLibraryKey !== null) patch.openLibraryKey = openLibraryKey;

  const googleBooksId = cleanTextOrNull(item.googleBooksId, MAX_ID_LENGTH);
  if (googleBooksId !== null) patch.googleBooksId = googleBooksId;

  const isbn13 = normalizeIsbnValue(item.isbn13);
  if (isbn13.length === 13) patch.isbn13 = isbn13;
  const isbn10 = normalizeIsbnValue(item.isbn10);
  if (isbn10.length === 10) patch.isbn10 = isbn10;

  const title = cleanText(item.title, MAX_TITLE);
  if (title !== "") {
    patch.title = title;
    patch.titleNormalized = normalizeBookText(title);
  }

  const subtitle = cleanTextOrNull(item.subtitle, MAX_SUBTITLE);
  if (subtitle !== null) patch.subtitle = subtitle;

  const authors = normalizeTextArray(item.authors, MAX_AUTHORS);
  if (authors.length > 0) {
    patch.authors = authors;
    patch.authorNormalized = normalizeBookText(authors[0]);
  }

  const publishYear = toIntegerOrNull(item.publishYear);
  if (
    publishYear !== null &&
    publishYear >= MIN_PUBLISH_YEAR &&
    publishYear <= MAX_PUBLISH_YEAR
  ) {
    patch.publishYear = publishYear;
  }

  const publisher = cleanTextOrNull(item.publisher, MAX_PUBLISHER);
  if (publisher !== null) patch.publisher = publisher;

  const totalPages = toIntegerOrNull(item.totalPages);
  if (totalPages !== null && totalPages >= 0 && totalPages <= MAX_TOTAL_PAGES) {
    patch.totalPages = totalPages;
  }

  const language = cleanTextOrNull(item.language, MAX_LANGUAGE);
  if (language !== null) patch.language = language;

  const seriesName = cleanTextOrNull(item.seriesName, MAX_SERIES_NAME);
  if (seriesName !== null) patch.seriesName = seriesName;

  const seriesIndex = toFiniteNumberOrNull(item.seriesIndex);
  if (
    seriesIndex !== null &&
    seriesIndex >= 0 &&
    seriesIndex <= MAX_SERIES_INDEX
  ) {
    patch.seriesIndex = seriesIndex;
  }

  const genres = normalizeTextArray(item.genres, MAX_GENRES);
  if (genres.length > 0) {
    patch.genres = genres;
    patch.genreIds = normalizeBookDoc({ genres }).genreIds;
  } else {
    const genreIds = normalizeTextArray(item.genreIds, MAX_GENRES);
    if (genreIds.length > 0) patch.genreIds = genreIds;
  }

  const coverUrl = cleanTextOrNull(item.coverUrl, MAX_ID_LENGTH);
  if (coverUrl !== null) patch.coverUrl = coverUrl;

  const description =
    typeof item.description === "string"
      ? item.description.trim().slice(0, MAX_DESCRIPTION)
      : "";
  if (description !== "") patch.description = description;

  const externalRating = toFiniteNumberOrNull(item.externalRating);
  if (externalRating !== null && externalRating >= 0 && externalRating <= 5) {
    patch.externalRating = externalRating;
  }

  const ratingsCount = toIntegerOrNull(item.ratingsCount);
  if (ratingsCount !== null && ratingsCount >= 0) {
    patch.ratingsCount = ratingsCount;
  }

  const catalogUrl = cleanTextOrNull(item.catalogUrl, MAX_ID_LENGTH);
  if (catalogUrl !== null) {
    patch.catalogUrl = catalogUrl;
  } else if (openLibraryKey !== null) {
    patch.catalogUrl = `https://openlibrary.org/works/${openLibraryKey}`;
  }

  return patch;
}

function buildCatalogBookDoc(item, source, docId) {
  const metadata = buildCatalogMetadataPatch(item);
  const base = normalizeBookDoc(metadata);

  return {
    source: source ?? sourceForCatalogItem(item, docId),
    openLibraryKey: metadata.openLibraryKey ?? null,
    googleBooksId: metadata.googleBooksId ?? null,
    isbn13: metadata.isbn13 ?? null,
    isbn10: metadata.isbn10 ?? null,
    title: base.title,
    titleNormalized: base.titleNormalized,
    subtitle: base.subtitle,
    authors: base.authors,
    authorNormalized: base.authorNormalized,
    publishYear: base.publishYear,
    publisher: base.publisher,
    totalPages: base.totalPages,
    language: base.language,
    seriesName: base.seriesName,
    seriesIndex: base.seriesIndex,
    genres: base.genres,
    genreIds: base.genreIds,
    coverUrl: base.coverUrl,
    description: base.description,
    externalRating: base.externalRating,
    ratingsCount: base.ratingsCount,
    catalogUrl: base.catalogUrl,
    status: "to_read",
    owned: false,
    format: null,
    currentPage: 0,
    progressPercent: computeProgressPercent(0, base.totalPages),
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
  };
}

function resolveIsbnPair(payload) {
  let isbn13 = normalizeIsbnValue(payload.isbn13);
  let isbn10 = normalizeIsbnValue(payload.isbn10);

  if (isbn13 === "" && isbn10 === "") {
    const raw = normalizeIsbnValue(payload.isbn);
    if (raw.length === 13) {
      isbn13 = raw;
    } else if (raw.length === 10) {
      isbn10 = raw;
    } else if (raw !== "") {
      throw new BooksRepositoryError(
        "VALIDATION",
        "El ISBN no es válido."
      );
    }
  }

  return {
    isbn13: isbn13.length === 13 ? isbn13 : null,
    isbn10: isbn10.length === 10 ? isbn10 : null,
  };
}

function buildManualBookDoc(payload) {
  const title = requireTitle(payload.title);
  const { isbn13, isbn10 } = resolveIsbnPair(payload);

  const authors = normalizeTextArray(payload.authors ?? payload.author, MAX_AUTHORS);
  const genres = normalizeTextArray(payload.genres, MAX_GENRES);

  const subtitle = normalizeOptionalText(
    payload.subtitle,
    MAX_SUBTITLE,
    `El subtítulo no puede superar los ${MAX_SUBTITLE} caracteres.`
  );
  const publisher = normalizeOptionalText(
    payload.publisher,
    MAX_PUBLISHER,
    `La editorial no puede superar los ${MAX_PUBLISHER} caracteres.`
  );
  const language = normalizeOptionalText(
    payload.language,
    MAX_LANGUAGE,
    "El idioma no es válido."
  );
  const seriesName = normalizeOptionalText(
    payload.seriesName,
    MAX_SERIES_NAME,
    `La saga no puede superar los ${MAX_SERIES_NAME} caracteres.`
  );
  const description = normalizeOptionalText(
    payload.description,
    MAX_DESCRIPTION,
    `La sinopsis no puede superar los ${MAX_DESCRIPTION} caracteres.`
  );

  const totalPages = normalizeOptionalInteger(
    payload.totalPages ?? payload.pages,
    0,
    MAX_TOTAL_PAGES,
    "El número de páginas no es válido."
  );
  const publishYear = normalizeOptionalInteger(
    payload.publishYear ?? payload.year,
    MIN_PUBLISH_YEAR,
    MAX_PUBLISH_YEAR,
    "El año de publicación no es válido."
  );
  const seriesIndex = normalizeOptionalInteger(
    payload.seriesIndex,
    0,
    MAX_SERIES_INDEX,
    "El número de la saga no es válido."
  );

  const status =
    payload.status === null || payload.status === undefined
      ? "to_read"
      : normalizeBookStatus(payload.status);
  const format =
    payload.format === null || payload.format === undefined
      ? null
      : normalizeBookFormat(payload.format);
  const owned =
    payload.owned === undefined ? false : normalizeBoolean(
      payload.owned,
      "El valor de propiedad no es válido."
    );
  const collectionIds =
    payload.collectionIds === undefined
      ? []
      : normalizeCollectionIds(payload.collectionIds);

  const base = normalizeBookDoc({
    title,
    subtitle,
    authors,
    publishYear,
    publisher,
    totalPages,
    language,
    seriesName,
    seriesIndex,
    genres,
    description: description ?? "",
    isbn13,
    isbn10,
    coverUrl: null,
    catalogUrl: null,
  });

  return {
    source: "manual",
    openLibraryKey: null,
    googleBooksId: null,
    isbn13: base.isbn13,
    isbn10: base.isbn10,
    title: base.title,
    titleNormalized: base.titleNormalized,
    subtitle: base.subtitle,
    authors: base.authors,
    authorNormalized: base.authorNormalized,
    publishYear: base.publishYear,
    publisher: base.publisher,
    totalPages: base.totalPages,
    language: base.language,
    seriesName: base.seriesName,
    seriesIndex: base.seriesIndex,
    genres: base.genres,
    genreIds: base.genreIds,
    coverUrl: null,
    description: base.description,
    externalRating: null,
    ratingsCount: null,
    catalogUrl: null,
    status,
    owned,
    format,
    currentPage: 0,
    progressPercent: computeProgressPercent(0, base.totalPages),
    rereadCount: 0,
    isFavorite: false,
    startedAt: null,
    finishedAt: null,
    userRating: null,
    userReview: null,
    tags: [],
    hasSpoilers: false,
    collectionIds,
    metadataCachedAt: null,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

// -------------------------------------------------------------
// Backfill and batch helpers (DB-B04, NFR-B06)
// -------------------------------------------------------------

/**
 * Completes missing legacy fields with the ALG-B11 defaults so the
 * first write persists them (DB-B04, REQ-B17, AC-B36).
 *
 * @param {unknown} data
 * @returns {Record<string, unknown>}
 */
function buildBackfillPatch(data) {
  if (!isPlainObject(data)) return {};

  const normalized = normalizeBookDoc(data);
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
    typeof data.authorNormalized !== "string" ||
    data.authorNormalized.trim() === ""
  ) {
    patch.authorNormalized = normalized.authorNormalized;
  }

  if (
    !Array.isArray(data.genreIds) ||
    (data.genreIds.length === 0 && normalized.genreIds.length > 0)
  ) {
    patch.genreIds = normalized.genreIds;
  }

  if (
    !hasOwn(data, "progressPercent") ||
    data.progressPercent !== normalized.progressPercent
  ) {
    patch.progressPercent = normalized.progressPercent;
  }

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
 * batch so a parent update/delete stays inside the same commit (NFR-B06).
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

function normalizeBook(id, data) {
  return { ...normalizeBookDoc(data), id, bookId: id, docId: id };
}

function normalizeNote(id, data) {
  const pageNumber = toIntegerOrNull(data.pageNumber);
  return {
    id,
    noteId: id,
    pageNumber:
      pageNumber !== null && pageNumber >= 1 ? pageNumber : null,
    chapter: typeof data.chapter === "string" ? data.chapter : "",
    quote: typeof data.quote === "string" ? data.quote : "",
    comment: typeof data.comment === "string" ? data.comment : "",
    isFavorite: data.isFavorite === true,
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
// Queries (ALG-B02, D-B10)
// -------------------------------------------------------------

/**
 * Only server filters go to Firestore: one equality (`status` or
 * `isFavorite`) plus up to two `array-contains`. With `all` there is
 * no equality and the genre/collection filters stay in the client
 * (ALG-B02, D-B10).
 *
 * @param {string} uid
 * @param {Record<string, unknown>} filters
 */
function buildBooksQuery(uid, filters) {
  const input = filters ?? {};
  if (!isPlainObject(input)) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "Los filtros de la biblioteca no son válidos."
    );
  }

  if (
    input.favorite !== undefined &&
    input.favorite !== null &&
    typeof input.favorite !== "boolean"
  ) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El filtro de favoritos no es válido."
    );
  }

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "";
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
    throw new BooksRepositoryError(
      "VALIDATION",
      "No se pueden combinar el filtro de estado y el de favoritos."
    );
  }

  const constraints = [];

  if (wantsStatus) {
    constraints.push(where("status", "==", normalizeBookStatus(rawStatus)));
  } else if (wantsFavorite) {
    constraints.push(where("isFavorite", "==", true));
  }

  if (wantsStatus || wantsFavorite) {
    const genre = input.genre ?? input.genreId;
    if (genre !== undefined && genre !== null && genre !== "") {
      if (typeof genre !== "string" || genre.trim() === "") {
        throw new BooksRepositoryError(
          "VALIDATION",
          "El filtro de género no es válido."
        );
      }
      constraints.push(where("genreIds", "array-contains", genre.trim()));
    }

    const collectionValue = input.collection ?? input.collectionId;
    if (
      collectionValue !== undefined &&
      collectionValue !== null &&
      collectionValue !== ""
    ) {
      constraints.push(
        where(
          "collectionIds",
          "array-contains",
          requireCollectionId(collectionValue)
        )
      );
    }
  }

  return query(booksCollectionRef(uid), ...constraints);
}

function defaultSnapshotError(error) {
  console.error("No se pudo cargar la biblioteca de libros.", error);
}

// -------------------------------------------------------------
// Reads and subscriptions
// -------------------------------------------------------------

/**
 * Reads a book from the library. Never calls the network (ALG-B06).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @returns {Promise<ReturnType<typeof normalizeBook>|null>}
 */
export async function getBook(bookOrId) {
  const uid = requireSession();
  const id = resolveBookId(bookOrId);
  const snapshot = await getDoc(bookRef(uid, id));
  return snapshot.exists()
    ? normalizeBook(id, snapshot.data() || {})
    : null;
}

/**
 * Lists the library applying only the server filters of ALG-B02.
 *
 * @param {Record<string, unknown>} [filters]
 * @returns {Promise<Array<ReturnType<typeof normalizeBook>>>}
 */
export async function listBooks(filters = {}) {
  const uid = requireSession();
  const snapshot = await getDocs(buildBooksQuery(uid, filters));
  return snapshot.docs.map((item) =>
    normalizeBook(item.id, item.data() || {})
  );
}

/**
 * Real-time subscription. Accepts `subscribeBooks(filters, onData,
 * onError)` or `subscribeBooks(onData, onError)`.
 *
 * @param {Record<string, unknown>|((books: Array<ReturnType<typeof normalizeBook>>) => void)} filters
 * @param {Function} [onData]
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeBooks(filters = {}, onData, onError) {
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
    throw new BooksRepositoryError(
      "VALIDATION",
      "Falta el callback de la biblioteca."
    );
  }
  if (activeOnError !== undefined && typeof activeOnError !== "function") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    buildBooksQuery(uid, activeFilters),
    (snapshot) => {
      activeOnData(
        snapshot.docs.map((item) =>
          normalizeBook(item.id, item.data() || {})
        )
      );
    },
    activeOnError || defaultSnapshotError
  );
}

/**
 * Subscription to a single book; emits `null` when deleted.
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {(book: ReturnType<typeof normalizeBook>|null) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeBook(bookOrId, onData, onError) {
  const uid = requireSession();
  const id = resolveBookId(bookOrId);
  if (typeof onData !== "function") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "Falta el callback del libro."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    bookRef(uid, id),
    (snapshot) => {
      onData(
        snapshot.exists()
          ? normalizeBook(id, snapshot.data() || {})
          : null
      );
    },
    onError || defaultSnapshotError
  );
}

// -------------------------------------------------------------
// Adds (DB-B04, ALG-B12, AC-B08, AC-B09, AC-B38)
// -------------------------------------------------------------

/**
 * Catalog upsert: deduplicates against the loaded snapshot with
 * `findDuplicateBook` (ALG-B10), refreshes metadata without touching
 * the personal fields and returns the existing id (AC-B10, AC-B38).
 *
 * @param {Record<string, unknown>} item BookCatalogItem.
 * @param {Array<Record<string, unknown>>} [snapshot] Loaded library.
 * @returns {Promise<string>} Document id.
 */
export async function addFromCatalog(item, snapshot = []) {
  const uid = requireSession();
  const source = requireObject(
    item,
    "Los datos del libro no son válidos."
  );
  if (!Array.isArray(snapshot)) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "La biblioteca no está cargada."
    );
  }

  const derivedId = catalogDocId(source);
  if (derivedId === null && cleanText(source.title, MAX_TITLE) === "") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El libro no tiene un identificador de catálogo válido."
    );
  }

  const duplicate = findDuplicateBook(snapshot, source);
  const targetId =
    (duplicate === null ? null : entryDocId(duplicate)) ?? derivedId;
  if (targetId === null) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "No se pudo identificar el libro existente."
    );
  }

  const ref = bookRef(uid, targetId);

  return runTransaction(db, async (transaction) => {
    const current = await transaction.get(ref);
    if (!current.exists()) {
      transaction.set(
        ref,
        buildCatalogBookDoc(source, sourceForCatalogItem(source, targetId), targetId)
      );
      return ref.id;
    }

    const data = current.data() || {};
    transaction.update(ref, {
      ...buildBackfillPatch(data),
      ...buildCatalogMetadataPatch(source),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  });
}

/**
 * Manual add with an auto id, `source:"manual"` and zero network calls
 * (ALG-B12, AC-B08, AC-B37).
 *
 * @param {Record<string, unknown>} input
 * @returns {Promise<string>} Created document id.
 */
export async function addManual(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos del libro manual no son válidos."
  );
  const data = buildManualBookDoc(payload);
  const ref = await addDoc(booksCollectionRef(uid), data);
  return ref.id;
}

// -------------------------------------------------------------
// Immediate mutations (ALG-B03, ALG-B12, D-B12)
// -------------------------------------------------------------

/**
 * Runs an atomic mutation on a book and persists the ALG-B11 backfill
 * in the same write (DB-B04, AC-B36).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {(data: Record<string, unknown>) => Record<string, unknown>|null} mutate
 * @returns {Promise<string>}
 */
async function transactBook(bookOrId, mutate) {
  const uid = requireSession();
  const id = resolveBookId(bookOrId);
  const ref = bookRef(uid, id);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new BooksRepositoryError(
        "NOT_FOUND",
        "El libro ya no existe en tu biblioteca."
      );
    }

    const data = snapshot.data() || {};
    const changes = mutate(data) ?? {};
    const backfill = buildBackfillPatch(data);

    // A true no-op (e.g. reading status already set to "read") must not
    // rewrite the document unless the backfill still has work to do.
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
 * Status change with the pure ALG-B03 planner (AC-B13).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {string} status
 * @returns {Promise<string>}
 */
export async function setBookStatus(bookOrId, status) {
  const nextStatus = normalizeBookStatus(status);
  return transactBook(bookOrId, (data) =>
    planStatusChange(data, nextStatus, Timestamp.now())
  );
}

/**
 * Immediate favorite toggle (AC-B18, D-B12).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {boolean} isFavorite
 * @returns {Promise<string>}
 */
export async function setFavorite(bookOrId, isFavorite) {
  const favorite = normalizeBoolean(
    isFavorite,
    "El valor de favorito no es válido."
  );
  return transactBook(bookOrId, () => ({ isFavorite: favorite }));
}

/**
 * Immediate ownership toggle (AC-B15, D-B12).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {boolean} owned
 * @returns {Promise<string>}
 */
export async function setOwned(bookOrId, owned) {
  const value = normalizeBoolean(
    owned,
    "El valor de propiedad no es válido."
  );
  return transactBook(bookOrId, () => ({ owned: value }));
}

/**
 * Immediate format change; `null`/"" maps to "Sin especificar"
 * (AC-B15, D-B13).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {string|null} format
 * @returns {Promise<string>}
 */
export async function setFormat(bookOrId, format) {
  const value = normalizeBookFormat(format);
  return transactBook(bookOrId, () => ({ format: value }));
}

/**
 * Sets the current page with the pure ALG-B03 planner and recalculates
 * `progressPercent` (AC-B12, AC-B40).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {number|string|null} rawPage
 * @returns {Promise<string>}
 */
export async function applyPage(bookOrId, rawPage) {
  return transactBook(bookOrId, (data) => {
    try {
      return planCurrentPage(data, rawPage);
    } catch (error) {
      throw toValidationError(error, PAGE_NUMBER_ERROR_MESSAGE);
    }
  });
}

/**
 * "+1 relectura" with the ALG-B03 planner and the 999 cap (AC-B19).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @returns {Promise<string>}
 */
export async function incrementReread(bookOrId) {
  return transactBook(bookOrId, (data) => planIncrementReread(data));
}

/**
 * Save-style block: rating, review, tags and spoiler flag (ALG-B12,
 * AC-B35). Status/favorite/owned/format/page/rereads are immediate.
 *
 * The external cover URL (`coverUrl`) is also accepted here: it is
 * validated with the shared `validateCoverUrl` (REQ-CX04, ALG-CX03),
 * so only an `https:` URL of 1000 characters or less is persisted.
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {{
 *   userRating?: number|string|null,
 *   userReview?: string|null,
 *   tags?: string[]|string,
 *   hasSpoilers?: boolean,
 *   coverUrl?: string|null
 * }} fields
 * @returns {Promise<string>}
 */
export async function updatePersonal(bookOrId, fields) {
  const input = requireObject(fields, "No hay cambios que guardar.");
  const patch = {};

  if (hasOwn(input, "userRating")) {
    try {
      patch.userRating = parseUserRating(input.userRating);
    } catch (error) {
      throw toValidationError(
        error,
        "Introduce una nota entre 0 y 10, en medios puntos."
      );
    }
  }
  if (hasOwn(input, "userReview")) {
    patch.userReview = normalizeOptionalText(
      input.userReview,
      MAX_REVIEW,
      `La reseña no puede superar los ${MAX_REVIEW} caracteres.`
    );
  }
  if (hasOwn(input, "tags")) {
    patch.tags = normalizeTags(input.tags);
  }
  if (hasOwn(input, "hasSpoilers")) {
    patch.hasSpoilers = normalizeBoolean(
      input.hasSpoilers,
      "El aviso de spoilers no es válido."
    );
  }
  // External cover URL (REQ-CX04, ALG-CX03): only a valid `https:`
  // URL is persisted. `null`/`undefined` leave the stored cover
  // untouched; anything else is rejected.
  if (hasOwn(input, "coverUrl")) {
    if (input.coverUrl !== null && input.coverUrl !== undefined) {
      const validation = validateCoverUrl(input.coverUrl);
      if (!validation.ok) {
        throw new BooksRepositoryError("VALIDATION", validation.reason);
      }
      patch.coverUrl = validation.url.href;
    }
  }

  if (Object.keys(patch).length === 0) {
    throw new BooksRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  return transactBook(bookOrId, () => patch);
}

/**
 * Assigns the complete set of shelves of a book (DB-B01, AC-B23).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {string[]} collectionIds
 * @returns {Promise<string>}
 */
export async function setCollections(bookOrId, collectionIds) {
  const ids = normalizeCollectionIds(collectionIds);
  return transactBook(bookOrId, () => ({ collectionIds: ids }));
}

// -------------------------------------------------------------
// Detail cache (ALG-B06, AC-B32)
// -------------------------------------------------------------

function buildWorkDetailPatch(detail) {
  const patch = {};

  const title = cleanText(detail.title, MAX_TITLE);
  if (title !== "") {
    patch.title = title;
    patch.titleNormalized = normalizeBookText(title);
  }

  const subtitle = cleanTextOrNull(detail.subtitle, MAX_SUBTITLE);
  if (subtitle !== null) patch.subtitle = subtitle;

  const description =
    typeof detail.description === "string"
      ? detail.description.trim().slice(0, MAX_DESCRIPTION)
      : "";
  if (description !== "") patch.description = description;

  const authors = normalizeTextArray(detail.authors, MAX_AUTHORS);
  if (authors.length > 0) {
    patch.authors = authors;
    patch.authorNormalized = normalizeBookText(authors[0]);
  }

  const publishYear = toIntegerOrNull(detail.publishYear);
  if (
    publishYear !== null &&
    publishYear >= MIN_PUBLISH_YEAR &&
    publishYear <= MAX_PUBLISH_YEAR
  ) {
    patch.publishYear = publishYear;
  }

  const genres = normalizeTextArray(detail.genres, MAX_GENRES);
  if (genres.length > 0) {
    patch.genres = genres;
    patch.genreIds = normalizeBookDoc({ genres }).genreIds;
  }

  const coverUrl = cleanTextOrNull(detail.coverUrl, MAX_ID_LENGTH);
  if (coverUrl !== null) patch.coverUrl = coverUrl;

  return patch;
}

function buildEditionDetailPatch(detail) {
  const patch = {};

  const publisher = cleanTextOrNull(detail.publisher, MAX_PUBLISHER);
  if (publisher !== null) patch.publisher = publisher;

  const totalPages = toIntegerOrNull(detail.totalPages);
  if (totalPages !== null && totalPages >= 0 && totalPages <= MAX_TOTAL_PAGES) {
    patch.totalPages = totalPages;
  }

  const publishYear = toIntegerOrNull(detail.publishYear);
  if (
    publishYear !== null &&
    publishYear >= MIN_PUBLISH_YEAR &&
    publishYear <= MAX_PUBLISH_YEAR
  ) {
    patch.publishYear = publishYear;
  }

  const isbn13 = normalizeIsbnValue(detail.isbn13);
  if (isbn13.length === 13) patch.isbn13 = isbn13;
  const isbn10 = normalizeIsbnValue(detail.isbn10);
  if (isbn10.length === 10) patch.isbn10 = isbn10;

  const language = cleanTextOrNull(detail.language, MAX_LANGUAGE);
  if (language !== null) patch.language = language;

  const seriesName = cleanTextOrNull(detail.seriesName, MAX_SERIES_NAME);
  if (seriesName !== null) patch.seriesName = seriesName;

  const seriesIndex = toFiniteNumberOrNull(detail.seriesIndex);
  if (
    seriesIndex !== null &&
    seriesIndex >= 0 &&
    seriesIndex <= MAX_SERIES_INDEX
  ) {
    patch.seriesIndex = seriesIndex;
  }

  return patch;
}

/**
 * Detail cache (ALG-B06, AC-B32):
 *
 * - Manual books never call the network.
 * - A fresh `metadataCachedAt` (<30 days) or complete metadata means no
 *   network on open.
 * - `force:true` ("Actualizar datos") refreshes exactly once.
 * - A failed refresh propagates; the view keeps the document data and
 *   shows its Spanish warning.
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ book: ReturnType<typeof normalizeBook>, fromCache: boolean, refreshed: boolean }>}
 */
export async function ensureDetailCached(bookOrId, options = {}) {
  const uid = requireSession();
  const id = resolveBookId(bookOrId);
  const force = Boolean(options && options.force === true);
  const ref = bookRef(uid, id);

  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new BooksRepositoryError(
      "NOT_FOUND",
      "El libro ya no existe en tu biblioteca."
    );
  }

  const data = snapshot.data() || {};
  const book = normalizeBook(id, data);

  if (book.source === "manual") {
    return { book, fromCache: false, refreshed: false };
  }

  const cacheFresh = isDetailCacheFresh(book.metadataCachedAt);
  if (!force && (cacheFresh || isMetadataComplete(book))) {
    return { book, fromCache: true, refreshed: false };
  }

  if (book.source === "googlebooks") {
    if (book.googleBooksId === null) {
      return { book, fromCache: false, refreshed: false };
    }

    const volume = await fetchGoogleBooksVolume(book.googleBooksId);
    const patch = buildCatalogMetadataPatch(volume);
    patch.metadataCachedAt = Timestamp.now();

    await updateDoc(ref, {
      ...buildBackfillPatch(data),
      ...patch,
      updatedAt: serverTimestamp(),
    });

    return {
      book: normalizeBook(id, { ...data, ...patch }),
      fromCache: false,
      refreshed: true,
    };
  }

  if (book.openLibraryKey === null) {
    return { book, fromCache: false, refreshed: false };
  }

  const work = await fetchOpenLibraryWorkDetail(book.openLibraryKey);
  let patch = buildWorkDetailPatch(work);

  const editionKey =
    typeof data.editionKey === "string" && data.editionKey.trim() !== ""
      ? data.editionKey.trim()
      : null;

  if (editionKey !== null) {
    const edition = await fetchOpenLibraryEdition(editionKey);
    if (edition !== null) {
      patch = { ...patch, ...buildEditionDetailPatch(edition) };
    }
  }

  patch.metadataCachedAt = Timestamp.now();

  await updateDoc(ref, {
    ...buildBackfillPatch(data),
    ...patch,
    updatedAt: serverTimestamp(),
  });

  return {
    book: normalizeBook(id, { ...data, ...patch }),
    fromCache: false,
    refreshed: true,
  };
}

/**
 * Deletes a book and cascades its notes in batches of at most 400
 * operations per commit (NFR-B06). Shelves store no book ids, so the
 * book's `collectionIds` disappears with the document.
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @returns {Promise<string>}
 */
export async function deleteBook(bookOrId) {
  const uid = requireSession();
  const id = resolveBookId(bookOrId);

  const notes = await getDocs(notesCollectionRef(uid, id));
  const operations = notes.docs.map((item) => ({
    type: "delete",
    ref: item.ref,
  }));

  await commitOperations(operations, DELETE_BATCH_SIZE, [
    { type: "delete", ref: bookRef(uid, id) },
  ]);

  return id;
}

// -------------------------------------------------------------
// Notes (DB-B02, ALG-B08, AC-B20..AC-B22, AC-B39)
// -------------------------------------------------------------

/**
 * Lazy notes load. Runs a single collection query and is only called
 * when the detail dialog opens (ALG-B08, AC-B39).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @returns {Promise<Array<ReturnType<typeof normalizeNote>>>}
 */
export async function loadNotes(bookOrId) {
  const uid = requireSession();
  const id = resolveBookId(bookOrId);
  const snapshot = await getDocs(notesCollectionRef(uid, id));

  return snapshot.docs.map((item) =>
    normalizeNote(item.id, item.data() || {})
  );
}

/**
 * Adds a note. Validates that quote or comment is not empty and
 * `pageNumber` with ALG-B04 (AC-B20, AC-B22).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {{
 *   pageNumber?: number|string|null,
 *   chapter?: string|null,
 *   quote?: string|null,
 *   comment?: string|null
 * }} input
 * @returns {Promise<string>} Created note id.
 */
export async function addNote(bookOrId, input) {
  const uid = requireSession();
  const bookId = resolveBookId(bookOrId);
  const payload = requireObject(input, "Los datos de la nota no son válidos.");

  const noteText = (value, label) => {
    if (value === null || value === undefined) return "";
    if (typeof value !== "string") {
      throw new BooksRepositoryError(
        "VALIDATION",
        `${label} no es válida.`
      );
    }
    const text = value.trim();
    if (text.length > MAX_NOTE_TEXT) {
      throw new BooksRepositoryError(
        "VALIDATION",
        `${label} no puede superar los ${MAX_NOTE_TEXT} caracteres.`
      );
    }
    return text;
  };

  const quote = noteText(payload.quote, "La cita");
  const comment = noteText(payload.comment, "El comentario");

  if (quote === "" && comment === "") {
    throw new BooksRepositoryError(
      "VALIDATION",
      NOTE_CONTENT_ERROR_MESSAGE
    );
  }

  let pageNumber = null;
  if (
    hasOwn(payload, "pageNumber") &&
    payload.pageNumber !== null &&
    payload.pageNumber !== undefined &&
    (typeof payload.pageNumber !== "string" ||
      payload.pageNumber.trim() !== "")
  ) {
    let totalPages;
    if (hasOwn(payload, "totalPages")) {
      totalPages = payload.totalPages;
    } else if (isPlainObject(bookOrId) && hasOwn(bookOrId, "totalPages")) {
      totalPages = bookOrId.totalPages;
    } else {
      const bookSnapshot = await getDoc(bookRef(uid, bookId));
      if (!bookSnapshot.exists()) {
        throw new BooksRepositoryError(
          "NOT_FOUND",
          "El libro ya no existe en tu biblioteca."
        );
      }
      totalPages = (bookSnapshot.data() || {}).totalPages;
    }
    try {
      pageNumber = parsePageNumber(payload.pageNumber, totalPages);
    } catch (error) {
      throw toValidationError(error, PAGE_NUMBER_ERROR_MESSAGE);
    }
    if (pageNumber !== null && pageNumber < 1) {
      throw new BooksRepositoryError(
        "VALIDATION",
        PAGE_NUMBER_ERROR_MESSAGE
      );
    }
  }

  const chapter =
    normalizeOptionalText(
      payload.chapter,
      MAX_CHAPTER,
      `El capítulo no puede superar los ${MAX_CHAPTER} caracteres.`
    ) ?? "";

  const ref = await addDoc(notesCollectionRef(uid, bookId), {
    pageNumber,
    chapter,
    quote,
    comment,
    isFavorite: false,
    createdAt: serverTimestamp(),
  });

  return ref.id;
}

/**
 * Immediate note favorite toggle outside the Save block (AC-B21).
 * With a boolean third argument it sets that value; otherwise it flips
 * the stored one.
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {string} noteId
 * @param {boolean} [isFavorite]
 * @returns {Promise<{ noteId: string, isFavorite: boolean }>}
 */
export async function toggleNoteFavorite(bookOrId, noteId, isFavorite) {
  const uid = requireSession();
  const bookId = resolveBookId(bookOrId);
  const targetId = requireNoteId(noteId);

  if (isFavorite !== undefined && typeof isFavorite !== "boolean") {
    throw new BooksRepositoryError(
      "VALIDATION",
      "El valor de favorito no es válido."
    );
  }

  const ref = noteRef(uid, bookId, targetId);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new BooksRepositoryError(
        "NOT_FOUND",
        "La nota ya no existe."
      );
    }

    const data = snapshot.data() || {};
    const next =
      typeof isFavorite === "boolean" ? isFavorite : data.isFavorite !== true;

    transaction.update(ref, { isFavorite: next });
    return { noteId: targetId, isFavorite: next };
  });
}

/**
 * Immediate note deletion (AC-B21).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {string} noteId
 * @returns {Promise<string>} Deleted note id.
 */
export async function deleteNote(bookOrId, noteId) {
  const uid = requireSession();
  const bookId = resolveBookId(bookOrId);
  const targetId = requireNoteId(noteId);

  await deleteDoc(noteRef(uid, bookId, targetId));
  return targetId;
}

// -------------------------------------------------------------
// Collections (DB-B03, ALG-B09, AC-B23)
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
    throw new BooksRepositoryError(
      "VALIDATION",
      "Falta el callback de las estanterías."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new BooksRepositoryError(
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
      throw new BooksRepositoryError(
        "VALIDATION",
        `Ya existe una estantería llamada «${name}».`
      );
    }
  }
}

/**
 * Creates a shelf. Duplicate names (case/whitespace insensitive) are
 * rejected before writing (ALG-B09, AC-B23).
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

  await assertCollectionNameAvailable(uid, name, null);

  const ref = await addDoc(collectionsCollectionRef(uid), {
    name,
    description,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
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
    throw new BooksRepositoryError(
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
    throw new BooksRepositoryError(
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
 * Convenience wrapper for the "Renombrar" action (ALG-B09).
 *
 * @param {string} collectionId
 * @param {string} name
 * @returns {Promise<string>}
 */
export async function renameCollection(collectionId, name) {
  return updateCollection(collectionId, { name });
}

/**
 * Deletes a shelf and removes its id from the affected books in
 * batches of at most 400 operations (ALG-B09, AC-B23, NFR-B06).
 *
 * @param {string} collectionId
 * @returns {Promise<number>} Number of updated books.
 */
export async function deleteCollection(collectionId) {
  const uid = requireSession();
  const id = requireCollectionId(collectionId);

  const affected = await getDocs(
    query(
      booksCollectionRef(uid),
      where("collectionIds", "array-contains", id)
    )
  );

  const remaining = [...affected.docs];

  const operations = remaining.map((bookDoc) => ({
    type: "update",
    ref: bookDoc.ref,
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
 * Adds or removes a book from a shelf with `arrayUnion`/`arrayRemove`
 * in exactly one write (ALG-B09, AC-B23).
 *
 * @param {string|Record<string, unknown>} bookOrId
 * @param {string} collectionId
 * @returns {Promise<{ bookId: string, collectionIds: string[] }>}
 */
export async function toggleBookCollection(bookOrId, collectionId) {
  const uid = requireSession();
  const bookId = resolveBookId(bookOrId);
  const targetId = requireCollectionId(collectionId);
  const ref = bookRef(uid, bookId);

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new BooksRepositoryError(
        "NOT_FOUND",
        "El libro ya no existe en tu biblioteca."
      );
    }

    const data = snapshot.data() || {};
    const current = Array.isArray(data.collectionIds)
      ? data.collectionIds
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

    return { bookId, collectionIds: next };
  });
}
