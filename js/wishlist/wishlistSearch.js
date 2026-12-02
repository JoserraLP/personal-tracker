// =============================================================
// Wishlist catalog adapter — aggregation without own network
// (REQ-W03, ALG-W04, D-W04, D-W06, Q-W01).
//
// This module reuses the catalog searches that already exist in the
// library clients and never performs a request of its own:
//
//   - `searchVinyls(query)` (js/vinyls/vinylsApiClient.js, API-V01)
//   - `searchGames(query, page = DEFAULT_PAGE)` and
//     `searchRawgGames(query, page = 1)`
//     (js/games/gamesApiClient.js, API-G01)
//   - `searchBooks(query)` (js/books/booksApiClient.js, API-B01)
//
// Rules:
//   - No own network: `fetch` is never called here (D-W04).
//   - A query shorter than 2 characters resolves to `[]` without
//     touching any client, so no request reaches the network
//     (ALG-W04).
//   - The three searches run in parallel with `Promise.allSettled`;
//     a rejected library is silently omitted and never breaks the
//     whole search (ALG-W04, AC-W06).
//   - No own cache: every client keeps its own session cache and the
//     300 ms debounce lives in the view (D-W06).
//   - The signature adaptation required by Q-W01 lives only in this
//     file; the library clients are never touched.
//   - Comments and identifiers are English; user-visible labels are
//     Spanish (es-ES).
// =============================================================

import * as vinylsApiClient from "../vinyls/vinylsApiClient.js";
import * as gamesApiClient from "../games/gamesApiClient.js";
import * as booksApiClient from "../books/booksApiClient.js";

// -------------------------------------------------------------
// Constants
// -------------------------------------------------------------

/** Minimum query length accepted by every catalog client. */
const MIN_QUERY_LENGTH = 2;

/**
 * @typedef {"vinyls"|"games"|"books"} WishlistSourceLibrary
 */

/**
 * Catalog suggestion shown by the wishlist search (contract 4.4).
 *
 * @typedef {Object} WishlistCatalogSuggestion
 * @property {WishlistSourceLibrary} library
 * @property {string} externalId Id of the result inside its catalog
 *   (mbid/discogs id, RAWG id, work/edition key).
 * @property {string} title
 * @property {string} subtitle Artist, platform or author.
 * @property {string|null} coverUrl
 * @property {string|null} catalogUrl
 */

/** Libraries searched by the wishlist, in display order (UI-W04). */
export const WISHLIST_LIBRARY_ORDER = Object.freeze([
  "vinyls",
  "games",
  "books",
]);

/** Visible library labels (es-ES) for the grouped results (UI-W04). */
export const WISHLIST_LIBRARY_LABELS = Object.freeze({
  vinyls: "Vinilos",
  games: "Videojuegos",
  books: "Libros",
});

// -------------------------------------------------------------
// Generic helpers
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Trimmed text or "" (never undefined). */
function toTrimmedString(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

/** Trimmed text or null (empty values are null, not ""). */
function toNullableString(value) {
  const text = toTrimmedString(value);
  return text === "" ? null : text;
}

/** Catalog identifier as text: numbers are stringified (RAWG ids). */
function toIdentifier(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return toTrimmedString(value);
}

/** First non-empty text among the candidates ("" when there is none). */
function firstText(...values) {
  for (const value of values) {
    const text = toIdentifier(value);
    if (text !== "") return text;
  }
  return "";
}

/** Joins a list of names ("artista, plataforma o autor"). */
function joinNames(value) {
  if (!Array.isArray(value)) return "";
  const names = [];
  for (const item of value) {
    const text = toTrimmedString(item);
    if (text === "" || names.includes(text)) continue;
    names.push(text);
  }
  return names.join(", ");
}

// -------------------------------------------------------------
// Mapping to WishlistCatalogSuggestion (ALG-W04)
// -------------------------------------------------------------

/**
 * Vinyl catalog items (API-V01) → suggestions. The id is the MusicBrainz
 * id or the Discogs release id; the subtitle is the artist.
 *
 * @param {unknown} items
 * @returns {WishlistCatalogSuggestion[]}
 */
function toVinylSuggestions(items) {
  const list = Array.isArray(items) ? items : [];
  const suggestions = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;

    const title = toTrimmedString(raw.title);
    // A suggestion without a title cannot prefill the item dialog.
    if (title === "") continue;

    suggestions.push({
      library: "vinyls",
      externalId: firstText(raw.mbid, raw.discogsReleaseId),
      title,
      subtitle: toTrimmedString(raw.artist),
      coverUrl: toNullableString(raw.coverUrl),
      catalogUrl: toNullableString(raw.catalogUrl),
    });
  }

  return suggestions;
}

/**
 * Extracts the result list of a games payload. The client answers with a
 * paged result (`{ page, totalPages, results }`); a plain array is also
 * accepted so the adapter tolerates both shapes (Q-W01).
 *
 * @param {unknown} payload
 * @returns {unknown[]}
 */
function extractGameResults(payload) {
  if (Array.isArray(payload)) return payload;
  if (isPlainObject(payload) && Array.isArray(payload.results)) {
    return payload.results;
  }
  return [];
}

/**
 * RAWG summaries (API-G01) → suggestions. The id is the RAWG game id, the
 * subtitle holds the platforms and the catalog link is the RAWG url.
 *
 * @param {unknown} payload
 * @returns {WishlistCatalogSuggestion[]}
 */
function toGameSuggestions(payload) {
  const list = extractGameResults(payload);
  const suggestions = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;

    const title = toTrimmedString(raw.title);
    if (title === "") continue;

    suggestions.push({
      library: "games",
      externalId: toIdentifier(raw.id),
      title,
      subtitle: joinNames(raw.platformNames),
      coverUrl: toNullableString(raw.coverUrl),
      catalogUrl: toNullableString(raw.rawgUrl ?? raw.catalogUrl),
    });
  }

  return suggestions;
}

/**
 * Book catalog items (API-B01) → suggestions. The id is the Open Library
 * work key, the Google Books id or the ISBN; the subtitle holds the
 * authors.
 *
 * @param {unknown} items
 * @returns {WishlistCatalogSuggestion[]}
 */
function toBookSuggestions(items) {
  const list = Array.isArray(items) ? items : [];
  const suggestions = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;

    const title = toTrimmedString(raw.title);
    if (title === "") continue;

    suggestions.push({
      library: "books",
      externalId: firstText(
        raw.openLibraryKey,
        raw.googleBooksId,
        raw.isbn13,
        raw.isbn10
      ),
      title,
      subtitle: joinNames(raw.authors),
      coverUrl: toNullableString(raw.coverUrl),
      catalogUrl: toNullableString(raw.catalogUrl),
    });
  }

  return suggestions;
}

// -------------------------------------------------------------
// Library searches (D-W04, Q-W01)
// -------------------------------------------------------------

/**
 * @param {string} query
 * @returns {Promise<WishlistCatalogSuggestion[]>}
 */
async function searchVinylCatalog(query) {
  const items = await vinylsApiClient.searchVinyls(query);
  return toVinylSuggestions(items);
}

/**
 * The games client exposes two equivalent entry points (`searchGames` and
 * `searchRawgGames`, API-G01/API-DR01). The adapter prefers `searchGames`
 * and falls back to `searchRawgGames`, adapting the signature here only
 * (Q-W01).
 *
 * @param {string} query
 * @returns {Promise<WishlistCatalogSuggestion[]>}
 */
async function searchGamesCatalog(query) {
  const search =
    typeof gamesApiClient.searchGames === "function"
      ? gamesApiClient.searchGames
      : gamesApiClient.searchRawgGames;

  const payload = await search(query);
  return toGameSuggestions(payload);
}

/**
 * @param {string} query
 * @returns {Promise<WishlistCatalogSuggestion[]>}
 */
async function searchBooksCatalog(query) {
  const items = await booksApiClient.searchBooks(query);
  return toBookSuggestions(items);
}

// -------------------------------------------------------------
// Public API (ALG-W04, REQ-W03)
// -------------------------------------------------------------

/**
 * Searches the three library catalogs in parallel and returns the
 * suggestions of every library that answered (ALG-W04, REQ-W03).
 *
 * - A query shorter than 2 characters returns `[]` with zero requests.
 * - The searches run in parallel through `Promise.allSettled`; a
 *   rejected library is omitted silently and never breaks the others
 *   (AC-W06).
 * - The result order is the library order: vinyls, games, books.
 *
 * @param {string} query
 * @returns {Promise<WishlistCatalogSuggestion[]>}
 */
export async function searchWishlistCatalogs(query) {
  const normalized = typeof query === "string" ? query.trim() : "";
  if (normalized.length < MIN_QUERY_LENGTH) return [];

  const settled = await Promise.allSettled([
    searchVinylCatalog(normalized),
    searchGamesCatalog(normalized),
    searchBooksCatalog(normalized),
  ]);

  const suggestions = [];
  for (const entry of settled) {
    if (entry.status !== "fulfilled") continue;
    if (!Array.isArray(entry.value)) continue;
    for (const suggestion of entry.value) suggestions.push(suggestion);
  }

  return suggestions;
}

/**
 * Groups suggestions by library keeping the fixed library order and the
 * Spanish labels of UI-W04. Pure: the input array is never mutated and
 * empty groups are not emitted.
 *
 * @param {WishlistCatalogSuggestion[]} suggestions
 * @returns {Array<{
 *   library: WishlistSourceLibrary,
 *   label: string,
 *   suggestions: WishlistCatalogSuggestion[]
 * }>}
 */
export function groupWishlistCatalogSuggestions(suggestions) {
  const list = Array.isArray(suggestions) ? suggestions : [];
  const groups = new Map(
    WISHLIST_LIBRARY_ORDER.map((library) => [library, []])
  );

  for (const suggestion of list) {
    if (!isPlainObject(suggestion)) continue;
    const library = suggestion.library;
    if (!groups.has(library)) continue;
    groups.get(library).push(suggestion);
  }

  return WISHLIST_LIBRARY_ORDER.map((library) => ({
    library,
    label: WISHLIST_LIBRARY_LABELS[library],
    suggestions: groups.get(library),
  })).filter((group) => group.suggestions.length > 0);
}
