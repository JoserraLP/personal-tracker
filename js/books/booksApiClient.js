// =============================================================
// Unified API client for books: Open Library (keyless, always active)
// plus optional Google Books enrichment.
//
// Contracts: BooksApiError, OpenLibrarySearchResult,
// OpenLibraryWorkDetail, OpenLibraryEditionDetail, GoogleBooksVolume
// and BookCatalogItem (see openspec/changes/books/specs-delta.md,
// API-B01..B09, ALG-B05, ALG-B07, NFR-B04).
//
// Open Library is the source of truth. Google Books is optional
// enrichment: its failures are swallowed and never break Open Library
// results. No request reaches googleapis.com without a key.
// =============================================================

import { GOOGLE_BOOKS_API_KEY } from "../config.js";

const OPEN_LIBRARY_BASE_URL = "https://openlibrary.org";
const OPEN_LIBRARY_COVERS_BASE_URL = "https://covers.openlibrary.org";
const OPEN_LIBRARY_WORKS_BASE_URL = "https://openlibrary.org/works";
const GOOGLE_BOOKS_BASE_URL = "https://www.googleapis.com/books/v1";

// API-B01/API-B02: exact `fields` list shared by searches and subjects.
const OPEN_LIBRARY_SEARCH_FIELDS = [
  "key",
  "title",
  "subtitle",
  "author_name",
  "first_publish_year",
  "publisher",
  "number_of_pages_median",
  "isbn",
  "cover_i",
  "subject",
  "series",
  "edition_key",
  "ratings_average",
  "ratings_count",
].join(",");

const REQUEST_TIMEOUT_MS = 10000;
// NFR-B04: a connection reset gets up to two extra attempts with a small
// backoff. Only connection resets are retried: HTTP 4xx responses, PARSE,
// NO_API_KEY, ISBN_NOT_FOUND and per-attempt timeouts keep one attempt.
const RETRY_DELAYS_MS = [400, 800];
const CONNECTION_RESET_PATTERN =
  /ECONNRESET|ERR_CONNECTION_RESET|connection reset/iu;
const LIST_LIMIT = 20;
const MIN_QUERY_LENGTH = 2;
const MAX_CACHE_ENTRIES = 50;
const MAX_AUTHORS = 10;
const MAX_GENRES = 10;
const MAX_DESCRIPTION_LENGTH = 4000;

const ISBN10_PATTERN = /^\d{9}[\dX]$/u;
const ISBN13_PATTERN = /^\d{13}$/u;
const YEAR_PATTERN = /\b(\d{4})\b/u;
const ISBN_SEPARATORS_PATTERN = /[-\s]/gu;

// Open Library exposes MARC 3-letter language codes; the data model
// stores the short ISO 639-1 code where a known mapping exists.
const LANGUAGE_CODES = new Map([
  ["eng", "en"],
  ["spa", "es"],
  ["fre", "fr"],
  ["fra", "fr"],
  ["ger", "de"],
  ["deu", "de"],
  ["ita", "it"],
  ["por", "pt"],
  ["rus", "ru"],
  ["jpn", "ja"],
  ["chi", "zh"],
  ["zho", "zh"],
  ["ara", "ar"],
  ["dut", "nl"],
  ["nld", "nl"],
  ["swe", "sv"],
  ["pol", "pl"],
  ["tur", "tr"],
  ["kor", "ko"],
  ["lat", "la"],
  ["gre", "el"],
  ["ell", "el"],
  ["heb", "he"],
  ["hin", "hi"],
  ["cat", "ca"],
  ["eus", "eu"],
  ["baq", "eu"],
  ["glg", "gl"],
]);

// -------------------------------------------------------------
// Single client error (ALG-B05)
// -------------------------------------------------------------

/**
 * Error of the books client. `code` belongs to the BooksErrorCode
 * contract.
 */
export class BooksApiError extends Error {
  /**
   * @param {"NO_API_KEY"|"NETWORK"|"HTTP_404"|"HTTP_429"|"PARSE"|"ISBN_NOT_FOUND"} code
   * @param {string} message
   * @param {ErrorOptions} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "BooksApiError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Configuration predicates (API-B09, ALG-B05)
// -------------------------------------------------------------

function getGoogleBooksApiKey() {
  return typeof GOOGLE_BOOKS_API_KEY === "string"
    ? GOOGLE_BOOKS_API_KEY.trim()
    : "";
}

/** Open Library never needs a key (API-B09). */
export function isOpenLibraryConfigured() {
  return true;
}

/** `true` only if GOOGLE_BOOKS_API_KEY has content after trimming. */
export function isGoogleBooksConfigured() {
  return getGoogleBooksApiKey() !== "";
}

/**
 * Without a Google Books key no request is performed: NO_API_KEY is
 * thrown before touching `fetch` (ALG-B05, AC-B01, AC-B42).
 */
function assertGoogleBooksConfigured() {
  const apiKey = getGoogleBooksApiKey();
  if (apiKey === "") {
    throw new BooksApiError(
      "NO_API_KEY",
      "Google Books no está configurado: se usa solo Open Library."
    );
  }
  return apiKey;
}

// -------------------------------------------------------------
// Generic helpers
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asStringOrNull(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

function toFiniteNumberOrNull(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toPositiveIntegerOrNull(value) {
  const parsed = toFiniteNumberOrNull(value);
  if (parsed === null || parsed <= 0) return null;
  return Math.trunc(parsed);
}

function toNonNegativeIntegerOrNull(value) {
  const parsed = toFiniteNumberOrNull(value);
  if (parsed === null || parsed < 0) return null;
  return Math.trunc(parsed);
}

function toYearOrNull(value) {
  const numeric = toFiniteNumberOrNull(value);
  if (numeric !== null && numeric > 0) return Math.trunc(numeric);

  if (typeof value === "string") {
    const match = value.match(YEAR_PATTERN);
    if (match !== null) {
      const year = Number(match[1]);
      return Number.isInteger(year) && year > 0 ? year : null;
    }
  }
  return null;
}

function firstString(value) {
  for (const item of asArray(value)) {
    const text = asStringOrNull(item);
    if (text !== null) return text;
  }
  return null;
}

function uniqueStrings(values, limit) {
  const result = [];
  for (const value of values) {
    if (result.length >= limit) break;
    if (result.includes(value)) continue;
    result.push(value);
  }
  return result;
}

function normalizeStringArray(value, limit) {
  const values = [];
  for (const item of asArray(value)) {
    const text = asStringOrNull(item);
    if (text !== null) values.push(text);
  }
  return uniqueStrings(values, limit);
}

function slugifyGenre(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

function genreIdsOf(genres) {
  const ids = [];
  for (const genre of genres) {
    const slug = slugifyGenre(genre);
    if (slug !== "" && !ids.includes(slug)) ids.push(slug);
  }
  return ids.slice(0, MAX_GENRES);
}

function normalizeForMatch(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function normalizeIsbn(value) {
  if (typeof value !== "string") return "";
  return value.replace(ISBN_SEPARATORS_PATTERN, "").toUpperCase();
}

function isIsbn10(value) {
  return ISBN10_PATTERN.test(value);
}

function isIsbn13(value) {
  return ISBN13_PATTERN.test(value);
}

function isIsbn(value) {
  return isIsbn10(value) || isIsbn13(value);
}

function pickIsbn(values, length) {
  for (const value of asArray(values)) {
    if (typeof value !== "string") continue;
    const normalized = normalizeIsbn(value);
    if (length === 10 && isIsbn10(normalized)) return normalized;
    if (length === 13 && isIsbn13(normalized)) return normalized;
  }
  return null;
}

function pickIndustryIdentifier(identifiers, type) {
  for (const item of asArray(identifiers)) {
    if (!isPlainObject(item)) continue;
    if (item.type !== type) continue;
    const value = normalizeIsbn(item.identifier);
    if (type === "ISBN_13" && isIsbn13(value)) return value;
    if (type === "ISBN_10" && isIsbn10(value)) return value;
  }
  return null;
}

function parseSeriesIndex(value) {
  const raw = asArray(value)[0];
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const match = raw.match(/\d+(?:[.,]\d+)?/u);
    if (match === null) return null;
    const parsed = Number(match[0].replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeExternalRating(value) {
  const parsed = toFiniteNumberOrNull(value);
  if (parsed === null || parsed < 0) return null;
  return Math.min(parsed, 5);
}

function normalizeWorkKey(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parts = trimmed.split("/").filter((part) => part !== "");
  if (parts.length === 0) return null;
  return parts[parts.length - 1].replace(/\.json$/iu, "");
}

function normalizeEditionKey(value) {
  return normalizeWorkKey(value);
}

function catalogUrlForWorkKey(workKey) {
  return workKey === null ? null : `${OPEN_LIBRARY_WORKS_BASE_URL}/${workKey}`;
}

// -------------------------------------------------------------
// Covers and predicates (API-B07, API-B08, API-B09)
// -------------------------------------------------------------

/**
 * Open Library cover URL. Resolution order: cover id, then ISBN,
 * otherwise null. `?default=false` makes a missing cover return 404
 * so the view can paint its local placeholder (AC-B05, D-B06).
 */
export function openLibraryCoverUrl(coverId, isbn) {
  const normalizedCoverId = toPositiveIntegerOrNull(coverId);
  if (normalizedCoverId !== null) {
    return `${OPEN_LIBRARY_COVERS_BASE_URL}/b/id/${normalizedCoverId}-L.jpg?default=false`;
  }

  const normalizedIsbn = normalizeIsbn(isbn);
  if (normalizedIsbn !== "") {
    return `${OPEN_LIBRARY_COVERS_BASE_URL}/b/isbn/${normalizedIsbn}-L.jpg?default=false`;
  }

  return null;
}

// -------------------------------------------------------------
// Request building and transport
// -------------------------------------------------------------

function encodeValue(value) {
  return encodeURIComponent(String(value));
}

function buildOpenLibrarySearchUrl(query, extraParams = []) {
  const params = new URLSearchParams();
  params.set("q", query);
  for (const [key, value] of extraParams) {
    params.set(key, String(value));
  }
  params.set("limit", String(LIST_LIMIT));
  params.set("fields", OPEN_LIBRARY_SEARCH_FIELDS);
  return `${OPEN_LIBRARY_BASE_URL}/search.json?${params.toString()}`;
}

function buildGoogleBooksUrl(path, params, apiKey) {
  const search = new URLSearchParams();
  for (const [key, value] of params) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  if (apiKey !== "") search.set("key", apiKey);
  return `${GOOGLE_BOOKS_BASE_URL}${path}?${search.toString()}`;
}

function httpErrorCode(status, { notFound = false } = {}) {
  if (status === 429) return "HTTP_429";
  if (status === 404 && notFound) return "HTTP_404";
  // 401/403 or any other status is a connection-level failure for this
  // contract (BooksErrorCode has no HTTP_401).
  return "NETWORK";
}

function httpErrorMessage(code) {
  switch (code) {
    case "HTTP_429":
      return "Se ha superado el límite de peticiones (429).";
    case "HTTP_404":
      return "Recurso no encontrado (404).";
    default:
      return "No se pudo conectar con el servicio.";
  }
}

/** `true` for ECONNRESET / ERR_CONNECTION_RESET style transport failures. */
function isConnectionResetError(error) {
  if (error === null || typeof error !== "object") return false;

  for (const candidate of [error, error.cause]) {
    if (candidate === null || typeof candidate !== "object") continue;
    if (
      candidate.code === "ECONNRESET" ||
      candidate.code === "ERR_CONNECTION_RESET"
    ) {
      return true;
    }
    if (
      typeof candidate.message === "string" &&
      CONNECTION_RESET_PATTERN.test(candidate.message)
    ) {
      return true;
    }
  }
  return false;
}

function delayMs(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Single network access point (one attempt).
 *
 * - 10 s timeout with AbortController (covers body reading too).
 * - Transport/timeout failures become NETWORK.
 * - 429 maps to HTTP_429; 404 maps to HTTP_404 only when `notFound`.
 * - A non-JSON or unreadable body becomes PARSE.
 */
async function requestJsonOnce(url, { notFound = false } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      const code = httpErrorCode(Number(response.status), { notFound });
      throw new BooksApiError(code, httpErrorMessage(code));
    }

    try {
      return await response.json();
    } catch (error) {
      // An abort while reading the body is a timeout, not invalid JSON.
      if (controller.signal.aborted) {
        throw new BooksApiError("NETWORK", httpErrorMessage("NETWORK"), {
          cause: error,
        });
      }
      // NFR-B04: a reset mid-body is a transport failure, not bad JSON, so
      // it stays NETWORK and the retry wrapper can retry it.
      if (isConnectionResetError(error)) {
        throw new BooksApiError("NETWORK", httpErrorMessage("NETWORK"), {
          cause: error,
        });
      }
      throw new BooksApiError(
        "PARSE",
        "Respuesta no válida del servicio.",
        { cause: error }
      );
    }
  } catch (error) {
    if (error instanceof BooksApiError) throw error;
    throw new BooksApiError("NETWORK", httpErrorMessage("NETWORK"), {
      cause: error,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Catalog GET with retries (NFR-B04).
 *
 * Only NETWORK failures caused by a connection reset are retried, up to
 * two extra attempts (400 ms, then 800 ms) unless `retries` lowers that
 * budget (best-effort Google enrichment passes 0 so a broken Google
 * response never delays Open Library results). Each attempt keeps its own
 * 10 s AbortController timeout. HTTP 4xx, PARSE, NO_API_KEY and
 * ISBN_NOT_FOUND are never retried, and error codes/messages stay
 * identical because the last BooksApiError is rethrown untouched.
 */
async function requestJson(
  url,
  { notFound = false, retries = RETRY_DELAYS_MS.length } = {}
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestJsonOnce(url, { notFound });
    } catch (error) {
      const canRetry =
        error instanceof BooksApiError &&
        error.code === "NETWORK" &&
        isConnectionResetError(error.cause) &&
        attempt < retries;
      if (!canRetry) throw error;
      await delayMs(RETRY_DELAYS_MS[attempt]);
    }
  }
}

// -------------------------------------------------------------
// Session cache for catalog searches (ALG-B07, NFR-B04)
// -------------------------------------------------------------

/** @type {Map<string, object[]>} */
const catalogCache = new Map();

function readCache(key) {
  return catalogCache.get(key);
}

function writeCache(key, value) {
  if (catalogCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = catalogCache.keys().next().value;
    if (oldestKey !== undefined) catalogCache.delete(oldestKey);
  }
  catalogCache.set(key, value);
}

/** Clears the session catalog cache (API-B09). */
export function clearBooksCache() {
  catalogCache.clear();
}

// -------------------------------------------------------------
// Open Library normalization
// -------------------------------------------------------------

function normalizeOpenLibrarySearchRecord(raw) {
  const openLibraryKey = normalizeWorkKey(raw.key);
  const isbn10 = pickIsbn(raw.isbn, 10);
  const isbn13 = pickIsbn(raw.isbn, 13);
  const coverId = toPositiveIntegerOrNull(raw.cover_i);
  const genres = normalizeStringArray(raw.subject, MAX_GENRES);

  return {
    openLibraryKey,
    googleBooksId: null,
    isbn10,
    isbn13,
    title: asStringOrNull(raw.title) ?? "",
    subtitle: asStringOrNull(raw.subtitle),
    authors: normalizeStringArray(raw.author_name, MAX_AUTHORS),
    publishYear: toYearOrNull(raw.first_publish_year),
    publisher: firstString(raw.publisher),
    totalPages: toPositiveIntegerOrNull(raw.number_of_pages_median),
    language: null,
    seriesName: firstString(raw.series),
    seriesIndex: null,
    genres,
    genreIds: genreIdsOf(genres),
    coverId,
    coverUrl: openLibraryCoverUrl(coverId, isbn13 ?? isbn10),
    description: "",
    externalRating: normalizeExternalRating(raw.ratings_average),
    ratingsCount: toNonNegativeIntegerOrNull(raw.ratings_count),
    catalogUrl: catalogUrlForWorkKey(openLibraryKey),
    source: "openlibrary",
    // Internal only (API-B04 is invoked when this key exists).
    editionKey: normalizeEditionKey(firstString(raw.edition_key)),
  };
}

function toCatalogItem(record) {
  const { editionKey: _editionKey, ...item } = record;
  return item;
}

function normalizeOpenLibrarySearchPayload(payload) {
  if (!isPlainObject(payload) || !Array.isArray(payload.docs)) {
    throw new BooksApiError(
      "PARSE",
      "Respuesta no válida de Open Library."
    );
  }

  return payload.docs
    .filter((doc) => isPlainObject(doc))
    .map(normalizeOpenLibrarySearchRecord);
}

async function fetchOpenLibrarySearchRecords(url) {
  const cached = readCache(url);
  if (cached !== undefined) return cached;

  const payload = await requestJson(url);
  const records = normalizeOpenLibrarySearchPayload(payload);
  writeCache(url, records);
  return records;
}

function extractDescription(value) {
  let text = "";

  if (typeof value === "string") {
    text = value;
  } else if (isPlainObject(value) && typeof value.value === "string") {
    text = value.value;
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string" && item.trim() !== "") {
        text = item;
        break;
      }
      if (isPlainObject(item) && typeof item.value === "string") {
        text = item.value;
        break;
      }
    }
  }

  return text.trim().slice(0, MAX_DESCRIPTION_LENGTH);
}

function normalizeWorkAuthors(value) {
  const authors = [];
  for (const item of asArray(value)) {
    if (!isPlainObject(item)) continue;

    const author = isPlainObject(item.author) ? item.author : item;
    const name = asStringOrNull(author.name);
    const key = normalizeWorkKey(author.key);
    const resolved = name ?? key;

    if (resolved !== null && !authors.includes(resolved)) {
      authors.push(resolved);
    }
    if (authors.length >= MAX_AUTHORS) break;
  }
  return authors;
}

function normalizeWorkDetail(payload, fallbackKey) {
  if (!isPlainObject(payload)) {
    throw new BooksApiError(
      "PARSE",
      "Respuesta no válida de Open Library."
    );
  }

  const genres = normalizeStringArray(payload.subjects, MAX_GENRES);
  const coverId = toPositiveIntegerOrNull(asArray(payload.covers)[0]);

  return {
    key: normalizeWorkKey(payload.key) ?? fallbackKey,
    title: asStringOrNull(payload.title) ?? "",
    subtitle: asStringOrNull(payload.subtitle),
    description: extractDescription(payload.description),
    authors: normalizeWorkAuthors(payload.authors),
    publishYear:
      toYearOrNull(payload.first_publish_year) ??
      toYearOrNull(payload.first_publish_date),
    genres,
    genreIds: genreIdsOf(genres),
    coverId,
    coverUrl: openLibraryCoverUrl(coverId, null),
  };
}

function normalizeLanguage(value) {
  const first = asArray(value)[0];
  const rawKey = isPlainObject(first) ? first.key : first;
  const key = asStringOrNull(rawKey);
  if (key === null) return null;

  const code = key.split("/").filter((part) => part !== "").pop();
  if (code === undefined) return null;

  const normalized = code.toLowerCase();
  if (normalized.length === 2) return normalized;
  return LANGUAGE_CODES.get(normalized) ?? normalized;
}

function normalizeEditionDetail(payload, fallbackKey) {
  if (!isPlainObject(payload)) {
    throw new BooksApiError(
      "PARSE",
      "Respuesta no válida de Open Library."
    );
  }

  const isbnCandidates = [
    ...asArray(payload.isbn_10),
    ...asArray(payload.isbn_13),
    ...asArray(payload.isbn),
  ];

  return {
    editionKey: normalizeEditionKey(payload.key) ?? fallbackKey,
    publisher: firstString(payload.publishers),
    totalPages: toPositiveIntegerOrNull(payload.number_of_pages),
    publishYear: toYearOrNull(payload.publish_date),
    isbn10: pickIsbn(isbnCandidates, 10),
    isbn13: pickIsbn(isbnCandidates, 13),
    language: normalizeLanguage(payload.languages),
    seriesName: firstString(payload.series),
    seriesIndex: parseSeriesIndex(
      payload.series_position ?? payload.series_index
    ),
  };
}

// -------------------------------------------------------------
// Google Books normalization
// -------------------------------------------------------------

function normalizeGoogleCoverUrl(value) {
  const url = asStringOrNull(value);
  if (url === null) return null;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("http://")) return `https://${url.slice(7)}`;
  if (url.startsWith("https://")) return url;
  return null;
}

function normalizeGoogleVolume(raw) {
  if (
    !isPlainObject(raw) ||
    typeof raw.id !== "string" ||
    raw.id.trim() === ""
  ) {
    throw new BooksApiError(
      "PARSE",
      "Respuesta no válida de Google Books."
    );
  }

  const info = isPlainObject(raw.volumeInfo) ? raw.volumeInfo : {};
  const seriesInfo = isPlainObject(info.seriesInfo) ? info.seriesInfo : {};
  const genres = normalizeStringArray(info.categories, MAX_GENRES);

  return {
    googleBooksId: raw.id.trim(),
    title: asStringOrNull(info.title) ?? "",
    subtitle: asStringOrNull(info.subtitle),
    authors: normalizeStringArray(info.authors, MAX_AUTHORS),
    publisher: asStringOrNull(info.publisher),
    publishYear: toYearOrNull(info.publishedDate),
    totalPages: toPositiveIntegerOrNull(info.pageCount),
    isbn13: pickIndustryIdentifier(info.industryIdentifiers, "ISBN_13"),
    isbn10: pickIndustryIdentifier(info.industryIdentifiers, "ISBN_10"),
    language: asStringOrNull(info.language),
    genres,
    genreIds: genreIdsOf(genres),
    seriesName: asStringOrNull(seriesInfo.seriesTitle),
    seriesIndex: parseSeriesIndex(
      seriesInfo.seriesBookNumber ?? seriesInfo.bookDisplayNumber
    ),
    coverUrl: normalizeGoogleCoverUrl(
      info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail
    ),
    description: extractDescription(info.description),
    externalRating: normalizeExternalRating(info.averageRating),
    ratingsCount: toNonNegativeIntegerOrNull(info.ratingsCount),
    source: "googlebooks",
  };
}

function googleVolumeToCatalogItem(volume) {
  return {
    openLibraryKey: null,
    googleBooksId: volume.googleBooksId,
    isbn10: volume.isbn10,
    isbn13: volume.isbn13,
    title: volume.title,
    subtitle: volume.subtitle,
    authors: volume.authors,
    publishYear: volume.publishYear,
    publisher: volume.publisher,
    totalPages: volume.totalPages,
    language: volume.language,
    seriesName: volume.seriesName,
    seriesIndex: volume.seriesIndex,
    genres: volume.genres,
    genreIds: volume.genreIds,
    coverUrl: volume.coverUrl,
    description: volume.description,
    externalRating: volume.externalRating,
    ratingsCount: volume.ratingsCount,
    catalogUrl: null,
    source: "googlebooks",
  };
}

function normalizeGoogleListPayload(payload) {
  if (!isPlainObject(payload)) {
    throw new BooksApiError(
      "PARSE",
      "Respuesta no válida de Google Books."
    );
  }

  const volumes = [];
  for (const raw of asArray(payload.items)) {
    try {
      volumes.push(normalizeGoogleVolume(raw));
    } catch (error) {
      // A malformed volume is skipped; the list stays usable.
      if (!(error instanceof BooksApiError)) throw error;
    }
  }
  return volumes;
}

async function fetchGoogleVolumes(query, apiKey) {
  const url = buildGoogleBooksUrl(
    "/volumes",
    [
      ["q", query],
      ["maxResults", String(LIST_LIMIT)],
      ["country", "US"],
    ],
    apiKey
  );

  const cached = readCache(url);
  if (cached !== undefined) return cached;

  // Best-effort enrichment: a reset here must not add backoff delay.
  const payload = await requestJson(url, { retries: 0 });
  const volumes = normalizeGoogleListPayload(payload);
  writeCache(url, volumes);
  return volumes;
}

// -------------------------------------------------------------
// Merging Open Library and Google Books (ALG-B05)
// -------------------------------------------------------------

function matchesCatalogItem(openLibraryItem, googleItem) {
  if (
    openLibraryItem.isbn13 !== null &&
    googleItem.isbn13 !== null &&
    openLibraryItem.isbn13 === googleItem.isbn13
  ) {
    return true;
  }

  const title = normalizeForMatch(openLibraryItem.title);
  const googleTitle = normalizeForMatch(googleItem.title);
  if (title === "" || googleTitle === "" || title !== googleTitle) {
    return false;
  }

  const author = normalizeForMatch(openLibraryItem.authors[0] ?? "");
  const googleAuthor = normalizeForMatch(googleItem.authors[0] ?? "");
  return author !== "" && googleAuthor !== "" && author === googleAuthor;
}

function mergeCatalogItemWithGoogle(item, googleItem) {
  return {
    ...item,
    externalRating: item.externalRating ?? googleItem.externalRating,
    ratingsCount: item.ratingsCount ?? googleItem.ratingsCount,
    totalPages: item.totalPages ?? googleItem.totalPages,
    coverUrl: item.coverUrl ?? googleItem.coverUrl,
  };
}

function mergeCatalogLists(openLibraryItems, googleItems) {
  const merged = openLibraryItems.map((item) => ({ ...item }));

  for (const googleItem of googleItems) {
    const match = merged.find((item) => matchesCatalogItem(item, googleItem));
    if (match === undefined) {
      merged.push(googleItem);
    } else {
      Object.assign(match, mergeCatalogItemWithGoogle(match, googleItem));
    }
  }

  return merged;
}

function applyWorkDetail(item, detail) {
  return {
    ...item,
    title: detail.title !== "" ? detail.title : item.title,
    subtitle: detail.subtitle ?? item.subtitle,
    authors: detail.authors.length > 0 ? detail.authors : item.authors,
    publishYear: detail.publishYear ?? item.publishYear,
    genres: detail.genres.length > 0 ? detail.genres : item.genres,
    genreIds:
      detail.genres.length > 0 ? detail.genreIds : item.genreIds,
    coverUrl: detail.coverUrl ?? item.coverUrl,
    description:
      detail.description !== "" ? detail.description : item.description,
  };
}

function applyEditionDetail(item, edition) {
  const isbn13 = edition.isbn13 ?? item.isbn13;
  const isbn10 = edition.isbn10 ?? item.isbn10;

  return {
    ...item,
    publisher: edition.publisher ?? item.publisher,
    totalPages: edition.totalPages ?? item.totalPages,
    publishYear: edition.publishYear ?? item.publishYear,
    isbn13,
    isbn10,
    language: edition.language ?? item.language,
    seriesName: edition.seriesName ?? item.seriesName,
    seriesIndex: edition.seriesIndex ?? item.seriesIndex,
    coverUrl: item.coverUrl ?? openLibraryCoverUrl(null, isbn13 ?? isbn10),
  };
}

async function enrichWithGoogleByIsbn(item, isbn) {
  if (!isGoogleBooksConfigured()) return item;

  try {
    const volumes = await fetchGoogleVolumes(
      `isbn:${isbn}`,
      getGoogleBooksApiKey()
    );
    const match =
      volumes.find((volume) => volume.isbn13 === isbn || volume.isbn10 === isbn) ??
      volumes[0];
    return match === undefined
      ? item
      : mergeCatalogItemWithGoogle(item, googleVolumeToCatalogItem(match));
  } catch (error) {
    // Google Books is enrichment: its failures never break the lookup.
    if (!(error instanceof BooksApiError)) throw error;
    return item;
  }
}

// -------------------------------------------------------------
// Public Open Library API (API-B01..B04)
// -------------------------------------------------------------

/**
 * Catalog search (API-B01) plus optional Google Books enrichment
 * (API-B05). A query shorter than 2 characters performs no request.
 * If the query is an ISBN (10/13 digits after normalizing separators)
 * it is searched as `isbn:{isbn}` (AC-B07).
 */
export async function searchBooks(query) {
  const normalizedQuery =
    typeof query === "string" ? query.trim() : "";
  if (normalizedQuery.length < MIN_QUERY_LENGTH) return [];

  const normalizedIsbn = normalizeIsbn(normalizedQuery);
  const openLibraryQuery = isIsbn(normalizedIsbn)
    ? `isbn:${normalizedIsbn}`
    : normalizedQuery;

  const records = await fetchOpenLibrarySearchRecords(
    buildOpenLibrarySearchUrl(openLibraryQuery)
  );
  const openLibraryItems = records.map(toCatalogItem);

  // AC-B01/AC-B42: without a key zero requests reach googleapis.com.
  if (!isGoogleBooksConfigured()) return openLibraryItems;

  try {
    const volumes = await fetchGoogleVolumes(
      openLibraryQuery,
      getGoogleBooksApiKey()
    );
    const googleItems = volumes.map(googleVolumeToCatalogItem);
    return mergeCatalogLists(openLibraryItems, googleItems);
  } catch (error) {
    // ALG-B05: Google failures are swallowed, Open Library wins.
    if (!(error instanceof BooksApiError)) throw error;
    return openLibraryItems;
  }
}

/**
 * Subject browsing (API-B02): `q=subject:"{subject}"`, `sort=editions`,
 * `limit=20` and the same `fields` list as `searchBooks`.
 */
export async function browseBooksBySubject(subject) {
  const normalizedSubject =
    typeof subject === "string" ? subject.trim() : "";
  if (normalizedSubject === "") return [];

  const escapedSubject = normalizedSubject.replace(/"/g, '\\"');
  const records = await fetchOpenLibrarySearchRecords(
    buildOpenLibrarySearchUrl(`subject:"${escapedSubject}"`, [
      ["sort", "editions"],
    ])
  );
  return records.map(toCatalogItem);
}

/**
 * ISBN lookup (API-B01 `q=isbn:…` plus API-B03/API-B04). Separators
 * are removed and 10/13-digit values are accepted. Zero results (or an
 * invalid ISBN) yield ISBN_NOT_FOUND (AC-B07).
 */
export async function lookupIsbn(isbn) {
  const normalizedIsbn = normalizeIsbn(isbn);
  if (!isIsbn(normalizedIsbn)) {
    throw new BooksApiError(
      "ISBN_NOT_FOUND",
      "No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente."
    );
  }

  const records = await fetchOpenLibrarySearchRecords(
    buildOpenLibrarySearchUrl(`isbn:${normalizedIsbn}`)
  );
  if (records.length === 0) {
    throw new BooksApiError(
      "ISBN_NOT_FOUND",
      "No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente."
    );
  }

  const record = records[0];
  let item = toCatalogItem(record);

  if (item.openLibraryKey !== null) {
    try {
      const detail = await fetchOpenLibraryWorkDetail(item.openLibraryKey);
      item = applyWorkDetail(item, detail);
    } catch (error) {
      // A missing work detail keeps the search payload (tolerant lookup).
      if (
        !(error instanceof BooksApiError) ||
        error.code !== "HTTP_404"
      ) {
        throw error;
      }
    }
  }

  if (record.editionKey !== null) {
    const edition = await fetchOpenLibraryEdition(record.editionKey);
    if (edition !== null) item = applyEditionDetail(item, edition);
  }

  return enrichWithGoogleByIsbn(item, normalizedIsbn);
}

/**
 * Open Library work detail (API-B03). `workId` accepts `/works/OL…W`
 * or a bare key; a 404 maps to HTTP_404.
 */
export async function fetchOpenLibraryWorkDetail(workId) {
  const normalizedId = normalizeWorkKey(workId);
  if (normalizedId === null) {
    throw new BooksApiError(
      "PARSE",
      "Identificador de obra no válido."
    );
  }

  const url = `${OPEN_LIBRARY_BASE_URL}/works/${encodeValue(normalizedId)}.json`;
  const payload = await requestJson(url, { notFound: true });
  return normalizeWorkDetail(payload, normalizedId);
}

/**
 * Open Library edition detail (API-B04). A 404 resolves to `null` so
 * the detail dialog can keep the partial payload from the search
 * (AC-B04).
 */
export async function fetchOpenLibraryEdition(editionKey) {
  const normalizedKey = normalizeEditionKey(editionKey);
  if (normalizedKey === null) {
    throw new BooksApiError(
      "PARSE",
      "Identificador de edición no válido."
    );
  }

  const url = `${OPEN_LIBRARY_BASE_URL}/books/${encodeValue(normalizedKey)}.json`;

  try {
    const payload = await requestJson(url, { notFound: true });
    return normalizeEditionDetail(payload, normalizedKey);
  } catch (error) {
    if (error instanceof BooksApiError && error.code === "HTTP_404") {
      return null;
    }
    throw error;
  }
}

// -------------------------------------------------------------
// Public Google Books API (API-B05, API-B06)
// -------------------------------------------------------------

/**
 * Google Books volume detail (API-B06). Without a key it throws
 * NO_API_KEY before any request; a 404 maps to HTTP_404.
 */
export async function fetchGoogleBooksVolume(volumeId) {
  const apiKey = assertGoogleBooksConfigured();
  const normalizedId =
    typeof volumeId === "string" ? volumeId.trim() : "";
  if (normalizedId === "") {
    throw new BooksApiError(
      "PARSE",
      "Identificador de volumen no válido."
    );
  }

  const url = buildGoogleBooksUrl(
    `/volumes/${encodeValue(normalizedId)}`,
    [],
    apiKey
  );
  const payload = await requestJson(url, { notFound: true });
  return normalizeGoogleVolume(payload);
}
