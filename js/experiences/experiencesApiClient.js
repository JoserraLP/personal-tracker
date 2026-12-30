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
// artist lookups return a discriminated result: a real failure (proxy,
// network or parsing) is never reported as an empty list, so the view can
// paint an explicit error state (ALG-E03, REQ-E04, REQ-EFX-01, ALG-EFX-01,
// D-EFX-01).
// =============================================================

import {
  discogsBaseUrl,
  isDiscogsConfigured,
} from "../vinyls/vinylsApiClient.js";

const GEOCODING_SEARCH_URL =
  "https://geocoding-api.open-meteo.com/v1/search";
const REQUEST_TIMEOUT_MS = 8000;
const ARTIST_REQUEST_TIMEOUT_MS = 10000;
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
// Artists (API-E02, ALG-E03, REQ-E04, REQ-EFX-01, ALG-EFX-01)
// -------------------------------------------------------------

/**
 * @typedef {object} ArtistSuggestion
 * @property {string|null} id Discogs id, `null` for manual artists
 * @property {string} name
 * @property {"discogs"|"manual"} source
 * @property {string|null} imageUrl
 */

/**
 * Error codes of the experiences artist search (REQ-EFX-01, ALG-EFX-01).
 *
 * - `NOT_CONFIGURED`: no proxy configured, no request was performed.
 * - `NETWORK`: transport failure, timeout or any unlisted HTTP status.
 * - `HTTP_401`/`HTTP_403`/`HTTP_404`/`HTTP_429`: mapped HTTP statuses.
 * - `PARSE`: the body is not JSON or carries no `results` payload.
 *
 * @typedef {"NOT_CONFIGURED"|"NETWORK"|"HTTP_401"|"HTTP_403"|"HTTP_404"|"HTTP_429"|"PARSE"} ArtistSearchErrorCode
 */

/**
 * Normalized artist of the experiences artist search.
 *
 * @typedef {object} ArtistSearchItem
 * @property {string} id Stable id: Discogs id or slug derived from the name
 * @property {string} name
 * @property {string|null} thumbUrl Small image, `null` when missing
 */

/**
 * Discriminated result of `searchArtists()` (REQ-EFX-01, D-EFX-01).
 *
 * `ok: true` → results (possibly empty: a valid search without hits).
 * `ok: false` → a real failure with a typed cause and an actionable es-ES
 * message.
 *
 * @typedef {{ok: true, artists: ArtistSearchItem[]}|{ok: false, error: ArtistSearchErrorCode, message: string}} ArtistSearchResult
 */

/** Error codes of the experiences artist search (REQ-EFX-01). */
export const ARTIST_SEARCH_ERROR_CODES = Object.freeze({
  NOT_CONFIGURED: "NOT_CONFIGURED",
  NETWORK: "NETWORK",
  HTTP_401: "HTTP_401",
  HTTP_403: "HTTP_403",
  HTTP_404: "HTTP_404",
  HTTP_429: "HTTP_429",
  PARSE: "PARSE",
});

/**
 * Actionable es-ES message for an artist search failure. No URLs and no
 * technical details (NFR-EFX-02).
 * @param {ArtistSearchErrorCode} code
 * @returns {string}
 */
function artistSearchErrorMessage(code) {
  switch (code) {
    case "NOT_CONFIGURED":
      return "La búsqueda de artistas no está disponible porque falta configurar el proxy de Discogs. Puedes escribir el nombre del artista a mano.";
    case "HTTP_401":
      return "No se pudo autenticar con el catálogo de artistas. Inténtalo de nuevo en unos minutos o escribe el artista a mano.";
    case "HTTP_403":
      return "El catálogo de artistas rechazó la consulta por permisos. Inténtalo de nuevo más tarde o escribe el artista a mano.";
    case "HTTP_404":
      return "No se encontró el catálogo de artistas solicitado. Inténtalo de nuevo o escribe el artista a mano.";
    case "HTTP_429":
      return "Se alcanzó el límite de consultas al catálogo de artistas. Espera unos minutos e inténtalo de nuevo.";
    case "PARSE":
      return "La respuesta del catálogo de artistas no es válida. Inténtalo de nuevo o escribe el artista a mano.";
    default:
      return "No se pudo conectar con el catálogo de artistas. Revisa tu conexión e inténtalo de nuevo; también puedes escribir el artista a mano.";
  }
}

/**
 * Maps an HTTP status into an artist search error code. Every status that
 * is not explicitly listed (500, 502, 503…) collapses into `NETWORK`:
 * there is no `HTTP_5XX` code (ALG-EFX-01).
 * @param {number} status
 * @returns {ArtistSearchErrorCode}
 */
function artistSearchHttpErrorCode(status) {
  if (status === 401) return "HTTP_401";
  if (status === 403) return "HTTP_403";
  if (status === 404) return "HTTP_404";
  if (status === 429) return "HTTP_429";
  return "NETWORK";
}

/**
 * Slug used as stable id when the payload has no Discogs id.
 * @param {string} name
 * @returns {string}
 */
function artistSlug(name) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

/**
 * Requests the Discogs payload of the artist search.
 *
 * - 10 s timeout with an AbortController (ALG-EFX-01).
 * - Transport failures and timeouts become `NETWORK`.
 * - 401/403/404/429 keep their own code; any other status becomes
 *   `NETWORK`.
 * - A non-JSON body or a payload without `results` becomes `PARSE`.
 *
 * @param {string} url
 * @returns {Promise<{ok: true, payload: unknown}|{ok: false, error: ArtistSearchErrorCode}>}
 */
async function requestArtistPayload(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    ARTIST_REQUEST_TIMEOUT_MS
  );

  try {
    let response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
    } catch {
      return { ok: false, error: "NETWORK" };
    }

    if (!isOkResponse(response)) {
      return {
        ok: false,
        error: artistSearchHttpErrorCode(Number(response?.status)),
      };
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) return { ok: false, error: "NETWORK" };
      return { ok: false, error: "PARSE" };
    }

    if (!isPlainObject(payload) || !Array.isArray(payload.results)) {
      return { ok: false, error: "PARSE" };
    }

    return { ok: true, payload };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Maps a Discogs payload into artist items: artist records only,
 * deduplicated by id and capped to eight entries (ALG-E03, ALG-EFX-01).
 *
 * The id is the Discogs id or, when missing, a slug derived from the name,
 * so it always stays stable (REQ-EFX-01).
 *
 * @param {unknown} payload
 * @returns {ArtistSearchItem[]}
 */
function normalizeArtistSearchItems(payload) {
  if (!isPlainObject(payload) || !Array.isArray(payload.results)) return [];

  const seenIds = new Set();
  const artists = [];

  for (const raw of payload.results) {
    if (artists.length >= ARTIST_RESULT_LIMIT) break;
    if (!isPlainObject(raw)) continue;
    if (raw.type !== undefined && raw.type !== "artist") continue;

    const name = asStringOrNull(raw.title);
    if (name === null) continue;

    const rawId =
      raw.id === undefined || raw.id === null ? "" : String(raw.id).trim();
    const id = rawId === "" ? artistSlug(name) : rawId;
    if (id === "") continue;
    if (seenIds.has(id)) continue;

    seenIds.add(id);
    artists.push({
      id,
      name,
      thumbUrl:
        asStringOrNull(raw.thumb) ?? asStringOrNull(raw.cover_image) ?? null,
    });
  }

  return artists;
}

/**
 * Artist search over the Discogs proxy of the unified Worker.
 *
 * The result is discriminated and never throws (REQ-EFX-01, D-EFX-01):
 *
 * - `ok: true` → `{ id, name, thumbUrl }` items (possibly empty).
 * - `ok: false` → a typed cause (`NOT_CONFIGURED`, `NETWORK`, `HTTP_401`,
 *   `HTTP_403`, `HTTP_404`, `HTTP_429`, `PARSE`) plus an actionable es-ES
 *   message. A failure is never reported as an empty list.
 *
 * Queries shorter than two characters resolve to `{ ok: true, artists: [] }`
 * without any network call (AC-EFX-03).
 *
 * @param {string} query
 * @returns {Promise<ArtistSearchResult>}
 */
export async function searchArtists(query) {
  try {
    const cleaned = typeof query === "string" ? query.trim() : "";
    if (cleaned.length < MIN_QUERY_LENGTH) {
      return { ok: true, artists: [] };
    }

    if (!isDiscogsConfigured()) {
      return {
        ok: false,
        error: "NOT_CONFIGURED",
        message: artistSearchErrorMessage("NOT_CONFIGURED"),
      };
    }

    const baseUrl = discogsBaseUrl();
    if (typeof baseUrl !== "string" || baseUrl.trim() === "") {
      return {
        ok: false,
        error: "NOT_CONFIGURED",
        message: artistSearchErrorMessage("NOT_CONFIGURED"),
      };
    }

    const url =
      `${baseUrl}/database/search?type=artist&q=${encodeURIComponent(cleaned)}`;

    const outcome = await requestArtistPayload(url);
    if (!outcome.ok) {
      return {
        ok: false,
        error: outcome.error,
        message: artistSearchErrorMessage(outcome.error),
      };
    }

    return { ok: true, artists: normalizeArtistSearchItems(outcome.payload) };
  } catch {
    // D-EFX-01: the contract never throws; an unexpected defect is
    // reported as a generic network failure.
    return {
      ok: false,
      error: "NETWORK",
      message: artistSearchErrorMessage("NETWORK"),
    };
  }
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
