// =============================================================
// Unified API client for experiences: Open-Meteo Geocoding (keyless,
// public) plus Deezer artist search through the Proxy Worker.
//
// Contracts: CitySuggestion, ArtistSuggestion and ExperiencesApiError
// (API-E01, API-E02, ALG-E02, REQ-E03, REQ-E04) and the Deezer proxy
// artist contract (REQ-PROV-01..03, API-PROV-01, AC-PROV-01-a/b,
// AC-PROV-02-a..d, AC-PROV-03-a).
//
// City lookups raise a typed GEOCODING_UNAVAILABLE error so the view can
// offer the manual fallback (ALG-E02, REQ-E03). Artist lookups return a
// discriminated result (`ok`/`kind`): a real failure is never reported as
// an empty list and is never swallowed silently.
//
// Artist search goes exclusively through the Proxy Worker
// `{PROXY_URL}/deezer/search/artist` (REQ-PROV-01). No direct call to
// Deezer is performed; a direct call to the public Deezer API
// (https://api.deezer.com) is documented only as a future alternative in
// case Deezer enables CORS for browsers (AC-PROV-01-b).
// =============================================================

import { PROXY_URL } from "../config.js";
import { normalizeName } from "./experiencesState.js";

const GEOCODING_SEARCH_URL =
  "https://geocoding-api.open-meteo.com/v1/search";
const DEEZER_ARTIST_SEARCH_PATH = "/deezer/search/artist";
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
// Artists (API-PROV-01, REQ-PROV-01..03, AC-PROV-01..03)
// -------------------------------------------------------------

/**
 * @typedef {object} ArtistSuggestion
 * @property {string|null} id Remote artist id, `null` for manual artists
 * @property {string} name
 * @property {"discogs"|"manual"} source
 * @property {string|null} imageUrl
 */

/**
 * Normalized artist returned by the Deezer artist search (REQ-PROV-02).
 *
 * @typedef {object} NormalizedArtist
 * @property {string} artistId `String(deezer.id)`
 * @property {string} name Original Deezer name
 * @property {string} normalizedName `normalizeName(name)` (ALG-NORM-01)
 * @property {string} [imageUrl] `picture_medium` when present
 * @property {"remote"} source Always `"remote"` in this layer
 */

/**
 * Failure kinds of `searchArtists()` (REQ-PROV-02).
 *
 * @typedef {"not_available"|"rate_limited"|"http_error"|"invalid_payload"|"aborted"} ArtistSearchFailureKind
 */

/**
 * Discriminated result of `searchArtists()` (REQ-PROV-02).
 *
 * `ok: true` only for HTTP 200 with an array `data` payload (possibly an
 * empty `artists` list). `ok: false` carries a typed `kind`, an optional
 * HTTP `status`, `retryAfterMs` for 429 and a non-empty es-ES `message`.
 *
 * @typedef {{ok: true, kind: "success", artists: NormalizedArtist[]}|{ok: false, kind: ArtistSearchFailureKind, status?: number, retryAfterMs?: number, message: string}} ArtistSearchResult
 */

/** Failure kinds of the artist search (REQ-PROV-02). */
export const ARTIST_SEARCH_FAILURE_KINDS = Object.freeze({
  NOT_AVAILABLE: "not_available",
  RATE_LIMITED: "rate_limited",
  HTTP_ERROR: "http_error",
  INVALID_PAYLOAD: "invalid_payload",
  ABORTED: "aborted",
});

/**
 * Actionable es-ES message for an artist search failure (NFR-EFX-02).
 * @param {ArtistSearchFailureKind} kind
 * @param {number} [status]
 * @returns {string}
 */
function artistSearchErrorMessage(kind, status) {
  switch (kind) {
    case "rate_limited":
      return "Se alcanzó el límite de consultas al catálogo de artistas. Espera unos minutos e inténtalo de nuevo o escribe el artista a mano.";
    case "http_error":
      return Number.isFinite(status)
        ? `El catálogo de artistas respondió con un error (${status}). Inténtalo de nuevo más tarde o escribe el artista a mano.`
        : "El catálogo de artistas respondió con un error. Inténtalo de nuevo más tarde o escribe el artista a mano.";
    case "invalid_payload":
      return "La respuesta del catálogo de artistas no es válida. Inténtalo de nuevo o escribe el artista a mano.";
    case "aborted":
      return "La búsqueda de artistas tardó demasiado y se canceló. Inténtalo de nuevo o escribe el artista a mano.";
    default:
      return "No se pudo conectar con el catálogo de artistas. Revisa tu conexión e inténtalo de nuevo; también puedes escribir el artista a mano.";
  }
}

/**
 * Reads a header value from a `Headers` instance or a plain object.
 * @param {unknown} headers
 * @param {string} name
 * @returns {string|null}
 */
function readHeader(headers, name) {
  if (headers === null || headers === undefined) return null;
  if (typeof headers.get === "function") {
    try {
      const value = headers.get(name);
      return typeof value === "string" ? value : null;
    } catch {
      return null;
    }
  }
  if (typeof headers === "object") {
    const wanted = name.toLowerCase();
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === wanted) {
        const value = headers[key];
        return typeof value === "string" ? value : null;
      }
    }
  }
  return null;
}

/**
 * Converts a numeric `Retry-After` header (seconds) into milliseconds.
 * Non-numeric values yield `null` (REQ-PROV-02, AC-PROV-02-b).
 * @param {unknown} response
 * @returns {number|null}
 */
function retryAfterMsFromResponse(response) {
  const headerValue = readHeader(response?.headers, "Retry-After");
  if (headerValue === null) return null;
  const trimmed = headerValue.trim();
  if (!/^\d+(?:\.\d+)?$/u.test(trimmed)) return null;
  const seconds = Number(trimmed);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.round(seconds * 1000);
}

/**
 * Builds a failed artist search result, logging a warning (REQ-PROV-02:
 * no silent swallow).
 * @param {ArtistSearchFailureKind} kind
 * @param {{status?: number, retryAfterMs?: number, detail?: string}} [extra]
 * @returns {{ok: false, kind: ArtistSearchFailureKind, status?: number, retryAfterMs?: number, message: string}}
 */
function artistSearchFailure(kind, extra = {}) {
  const result = { ok: false, kind };
  if (Number.isFinite(extra.status)) result.status = extra.status;
  if (Number.isFinite(extra.retryAfterMs)) {
    result.retryAfterMs = extra.retryAfterMs;
  }
  result.message = artistSearchErrorMessage(kind, result.status);
  const detail = extra.detail ? ` (${extra.detail})` : "";
  console.warn(`[Experiences] Búsqueda de artistas fallida: ${kind}${detail}`);
  return result;
}

/**
 * Normalizes a Deezer artist array payload into `NormalizedArtist[]`.
 * Elements without a valid numeric `id` or a non-empty `name` are
 * discarded (REQ-PROV-02, AC-PROV-02-a).
 * @param {unknown[]} data
 * @returns {NormalizedArtist[]}
 */
function normalizeDeezerArtists(data) {
  const artists = [];

  for (const raw of data) {
    if (!isPlainObject(raw)) continue;

    const rawId = raw.id;
    if (typeof rawId !== "number" || !Number.isFinite(rawId)) continue;

    const name = asStringOrNull(raw.name);
    if (name === null) continue;

    /** @type {NormalizedArtist} */
    const artist = {
      artistId: String(rawId),
      name,
      normalizedName: normalizeName(name),
      source: "remote",
    };

    const imageUrl = asStringOrNull(raw.picture_medium);
    if (imageUrl !== null) artist.imageUrl = imageUrl;

    artists.push(artist);
  }

  return artists;
}

/**
 * Artist search through the Proxy Worker Deezer route:
 * `GET {PROXY_URL}/deezer/search/artist?q={query}&limit={limit}`
 * (REQ-PROV-01, API-PROV-01).
 *
 * - Queries shorter than two characters resolve to
 *   `{ ok: true, kind: "success", artists: [] }` without any network call.
 * - A single HTTP request per call (10 s AbortController timeout); no
 *   automatic retry on 429, `retryAfterMs` is propagated to the caller
 *   (REQ-PROV-03, AC-PROV-03-a).
 * - Never throws: every failure resolves to `ok: false` with a `kind`,
 *   a non-empty message and a `console.warn`.
 *
 * @param {string} query
 * @param {number} [limit]
 * @returns {Promise<ArtistSearchResult>}
 */
export async function searchArtists(query, limit = ARTIST_RESULT_LIMIT) {
  const cleaned = typeof query === "string" ? query.trim() : "";
  if (cleaned.length < MIN_QUERY_LENGTH) {
    return { ok: true, kind: "success", artists: [] };
  }

  const baseUrl = typeof PROXY_URL === "string" ? PROXY_URL.trim() : "";
  if (baseUrl === "") {
    return artistSearchFailure("not_available", {
      detail: "proxy no configurado",
    });
  }

  const parsedLimit = Number(limit);
  const safeLimit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? parsedLimit
      : ARTIST_RESULT_LIMIT;

  const url =
    `${baseUrl.replace(/\/+$/u, "")}${DEEZER_ARTIST_SEARCH_PATH}` +
    `?q=${encodeURIComponent(cleaned)}&limit=${safeLimit}`;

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
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") {
        return artistSearchFailure("aborted", { detail: "tiempo agotado" });
      }
      return artistSearchFailure("not_available", {
        detail: "error de red",
      });
    }

    const status = Number(response?.status);

    if (status === 429) {
      const retryAfterMs = retryAfterMsFromResponse(response);
      return artistSearchFailure("rate_limited", {
        status: 429,
        ...(retryAfterMs === null ? {} : { retryAfterMs }),
        detail: "HTTP 429",
      });
    }

    if (status !== 200) {
      return artistSearchFailure("http_error", {
        status: Number.isFinite(status) ? status : undefined,
        detail: Number.isFinite(status) ? `HTTP ${status}` : "sin estado",
      });
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) {
        return artistSearchFailure("aborted", { detail: "tiempo agotado" });
      }
      return artistSearchFailure("invalid_payload", {
        detail: "cuerpo no JSON",
      });
    }

    if (!isPlainObject(payload) || !Array.isArray(payload.data)) {
      return artistSearchFailure("invalid_payload", {
        detail: "data no es un array",
      });
    }

    return {
      ok: true,
      kind: "success",
      artists: normalizeDeezerArtists(payload.data),
    };
  } catch (error) {
    // The contract never throws: an unexpected defect is reported as a
    // provider failure, logged and never swallowed silently.
    return artistSearchFailure("not_available", {
      detail: error instanceof Error ? error.message : "defecto inesperado",
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Builds a manual artist entry (no remote id).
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
