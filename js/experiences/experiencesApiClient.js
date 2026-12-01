// =============================================================
// Unified API client for experiences: Open-Meteo Geocoding (keyless,
// public) plus Discogs artist search through the existing proxy.
//
// Contracts: CitySuggestion, ArtistSuggestion and ExperiencesApiError
// (see openspec/changes/experiences/specs-delta.md, section 4.4;
// REQ-E03, REQ-E04, API-E01, API-E02, ALG-E02, ALG-E03, D-E07, Q-E01).
//
// This is the only new network layer of the "experiences" change.
// Discogs is never queried directly: every request goes through the
// unified Worker base URL returned by `discogsBaseUrl()`, re-imported
// from js/vinyls/vinylsApiClient.js without modifying that library
// (D-E07, Q-E01). City lookups raise a typed GEOCODING_UNAVAILABLE error
// so the view can offer the manual fallback (ALG-E02, REQ-E03), while
// artist lookups degrade to an empty list so the manual artist entry
// stays available (ALG-E03, REQ-E04).
// =============================================================

import {
  discogsBaseUrl,
  isDiscogsConfigured,
} from "../vinyls/vinylsApiClient.js";

const GEOCODING_SEARCH_URL =
  "https://geocoding-api.open-meteo.com/v1/search";
const REQUEST_TIMEOUT_MS = 8000;
const MIN_QUERY_LENGTH = 2;
const CITY_RESULT_LIMIT = 6;
const ARTIST_RESULT_LIMIT = 8;

// -------------------------------------------------------------
// Typed error (ALG-E02)
// -------------------------------------------------------------

/** Error code raised when the geocoding service cannot be used. */
export const GEOCODING_UNAVAILABLE = "GEOCODING_UNAVAILABLE";

/**
 * Error of the experiences client. `code` belongs to the
 * ExperiencesErrorCode contract.
 */
export class ExperiencesApiError extends Error {
  /**
   * @param {"GEOCODING_UNAVAILABLE"} code
   * @param {string} message
   * @param {ErrorOptions} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "ExperiencesApiError";
    this.code = code;
  }
}

/**
 * `true` when the error means the geocoding service failed, so the view
 * must offer the manual city fallback instead of breaking the form.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isGeocodingUnavailable(error) {
  return (
    error instanceof ExperiencesApiError &&
    error.code === GEOCODING_UNAVAILABLE
  );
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

/**
 * Finite number or `null`. Non-numeric values are discarded (ALG-E02).
 * @param {unknown} value
 * @returns {number|null}
 */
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

/**
 * `true` for a successful HTTP response. Tolerates minimal response
 * mocks that only expose `status`.
 * @param {unknown} response
 * @returns {boolean}
 */
function isOkResponse(response) {
  if (!isPlainObject(response)) return false;
  if (typeof response.ok === "boolean") return response.ok;
  const status = Number(response.status);
  return Number.isFinite(status) && status >= 200 && status < 300;
}

/**
 * Single GET with a JSON body and an 8 s AbortSignal (ALG-E02, ALG-E03).
 * @param {string} url
 * @returns {Promise<unknown>}
 */
async function fetchJson(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!isOkResponse(response)) {
      throw new Error(`Unexpected HTTP status: ${Number(response?.status)}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

// -------------------------------------------------------------
// Cities (API-E01, ALG-E02, REQ-E03)
// -------------------------------------------------------------

/**
 * @typedef {object} CitySuggestion
 * @property {string|number} id
 * @property {string} name
 * @property {string} country
 * @property {string|null} countryCode ISO-2 in UPPERCASE
 * @property {number|null} lat Non-numeric values are discarded (ALG-E02)
 * @property {number|null} lon Non-numeric values are discarded (ALG-E02)
 * @property {string|null} admin1
 */

/**
 * Normalizes one Open-Meteo result into a city suggestion.
 * @param {unknown} raw
 * @returns {CitySuggestion|null}
 */
function normalizeCitySuggestion(raw) {
  if (!isPlainObject(raw)) return null;

  const name = asStringOrNull(raw.name);
  if (name === null) return null;

  const rawId = raw.id;
  const id =
    typeof rawId === "number" && Number.isFinite(rawId)
      ? rawId
      : asStringOrNull(rawId) ?? name;

  const countryCode = asStringOrNull(raw.country_code);

  return {
    id,
    name,
    country: asStringOrNull(raw.country) ?? "",
    countryCode: countryCode === null ? null : countryCode.toUpperCase(),
    lat: toFiniteNumberOrNull(raw.latitude),
    lon: toFiniteNumberOrNull(raw.longitude),
    admin1: asStringOrNull(raw.admin1),
  };
}

/**
 * Maps an Open-Meteo payload into city suggestions. A missing `results`
 * array yields an empty list (ALG-E02).
 * @param {unknown} payload
 * @returns {CitySuggestion[]}
 */
function normalizeCitySuggestions(payload) {
  if (!isPlainObject(payload) || !Array.isArray(payload.results)) return [];

  const suggestions = [];
  for (const raw of payload.results) {
    if (suggestions.length >= CITY_RESULT_LIMIT) break;
    const suggestion = normalizeCitySuggestion(raw);
    if (suggestion !== null) suggestions.push(suggestion);
  }
  return suggestions;
}

/**
 * City search over the keyless Open-Meteo Geocoding API.
 *
 * Queries shorter than two characters resolve to an empty list without
 * any network call. Any rejection, timeout or HTTP error raises the typed
 * GEOCODING_UNAVAILABLE error so the view can show the manual fallback
 * (ALG-E02, API-E01, AC-E04).
 *
 * @param {string} query
 * @returns {Promise<CitySuggestion[]>}
 */
export async function searchCities(query) {
  const cleaned = typeof query === "string" ? query.trim() : "";
  if (cleaned.length < MIN_QUERY_LENGTH) return [];

  const url =
    `${GEOCODING_SEARCH_URL}?name=${encodeURIComponent(cleaned)}` +
    `&count=${CITY_RESULT_LIMIT}&language=es&format=json`;

  let payload;
  try {
    payload = await fetchJson(url);
  } catch (error) {
    throw new ExperiencesApiError(
      GEOCODING_UNAVAILABLE,
      "No se pudo consultar el buscador de ciudades. Puedes introducir la ciudad manualmente.",
      { cause: error }
    );
  }

  return normalizeCitySuggestions(payload);
}

/**
 * Builds the `travelData` payload of a trip from a city suggestion.
 *
 * @param {CitySuggestion} suggestion
 * @param {string|null} [transport] Free text, e.g. "avión", "tren", "coche"
 * @returns {{
 *   city: string, country: string, countryCode: string|null,
 *   lat: number|null, lon: number|null, transport: string|null
 * }}
 */
export function toTravelData(suggestion, transport = null) {
  const source = isPlainObject(suggestion) ? suggestion : {};

  const countryCode = asStringOrNull(source.countryCode);
  const transportValue =
    typeof transport === "string" ? transport.trim() : "";

  return {
    city: asStringOrNull(source.name) ?? "",
    country: asStringOrNull(source.country) ?? "",
    countryCode: countryCode === null ? null : countryCode.toUpperCase(),
    lat: toFiniteNumberOrNull(source.lat),
    lon: toFiniteNumberOrNull(source.lon),
    transport: transportValue === "" ? null : transportValue,
  };
}

// -------------------------------------------------------------
// Artists (API-E02, ALG-E03, REQ-E04)
// -------------------------------------------------------------

/**
 * @typedef {object} ArtistSuggestion
 * @property {string|null} id Discogs id, `null` for manual artists
 * @property {string} name
 * @property {"discogs"|"manual"} source
 * @property {string|null} imageUrl
 */

/**
 * Maps a Discogs payload into artist suggestions: only `type === "artist"`
 * records, deduplicated by id and capped to eight entries (ALG-E03).
 * @param {unknown} payload
 * @returns {ArtistSuggestion[]}
 */
function normalizeArtistSuggestions(payload) {
  if (!isPlainObject(payload) || !Array.isArray(payload.results)) return [];

  const seenIds = new Set();
  const artists = [];

  for (const raw of payload.results) {
    if (artists.length >= ARTIST_RESULT_LIMIT) break;
    if (!isPlainObject(raw)) continue;
    if (raw.type !== "artist") continue;

    const id =
      raw.id === undefined || raw.id === null ? null : String(raw.id);
    if (id === null || id === "") continue;
    if (seenIds.has(id)) continue;

    const name = asStringOrNull(raw.title);
    if (name === null) continue;

    seenIds.add(id);
    artists.push({
      id,
      name,
      source: "discogs",
      imageUrl: asStringOrNull(raw.thumb) ?? asStringOrNull(raw.cover_image),
    });
  }

  return artists;
}

/**
 * Artist search over the Discogs proxy of the unified Worker.
 *
 * Queries shorter than two characters and a missing proxy resolve to an
 * empty list without any network call. Any rejection, timeout or HTTP
 * error also resolves to an empty list so the view can offer the manual
 * artist entry (ALG-E03, API-E02, D-E07, AC-E05).
 *
 * @param {string} query
 * @returns {Promise<ArtistSuggestion[]>}
 */
export async function searchArtists(query) {
  const cleaned = typeof query === "string" ? query.trim() : "";
  if (cleaned.length < MIN_QUERY_LENGTH) return [];
  if (!isDiscogsConfigured()) return [];

  const baseUrl = discogsBaseUrl();
  if (typeof baseUrl !== "string" || baseUrl.trim() === "") return [];

  const url =
    `${baseUrl}/database/search?type=artist&q=${encodeURIComponent(cleaned)}`;

  let payload;
  try {
    payload = await fetchJson(url);
  } catch {
    // ALG-E03: artist search failures never break the form.
    return [];
  }

  return normalizeArtistSuggestions(payload);
}

/**
 * Builds a manual artist entry (no Discogs id).
 *
 * @param {string} name
 * @returns {ArtistSuggestion}
 */
export function buildManualArtist(name) {
  return {
    id: null,
    name: typeof name === "string" ? name.trim() : "",
    source: "manual",
    imageUrl: null,
  };
}
