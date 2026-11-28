// =============================================================
// Unified API client for games: RAWG API v1 + Steam proxy
// (API-G01..G08, API-DR01..DR02, ALG-G05, ALG-G07, NFR-G04, REQ-G01).
//
// Single network entry point of the "games" change. It never imports
// CDN URLs: every image/store URL is built here (REQ-C1).
//
// Contracts: RawgGameSummary, RawgGameDetail, RawgPagedResult,
// SteamOwnedGame, SteamOwnedResponse and GamesApiError (see
// openspec/changes/games/specs-delta.md).
// =============================================================

import { RAWG_API_KEY, STEAM_PROXY_URL } from "../config.js";

const RAWG_BASE_URL = "https://api.rawg.io/api";
const STEAM_HEADER_BASE_URL =
  "https://cdn.akamai.steamstatic.com/steam/apps";
const STEAM_STORE_BASE_URL = "https://store.steampowered.com/app";
const RAWG_GAME_BASE_URL = "https://rawg.io/games";

const REQUEST_TIMEOUT_MS = 10000;
const DEFAULT_PAGE = 1;
const LIST_PAGE_SIZE = 20;
const ADDITIONS_PAGE_SIZE = 50;
const RECENT_RELEASE_WINDOW_DAYS = 365;
const MAX_CACHE_ENTRIES = 50;
const MAX_PLATFORMS = 20;
const MAX_PEOPLE = 10;
const MAX_RAWG_TAGS = 20;
const MAX_OVERVIEW_LENGTH = 2000;
// Mirrors MAX_PLAYTIME_MINUTES of js/games/gamesRepository.js (100,000 hours).
const MAX_PLAYTIME_MINUTES = 5256000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STEAM_ID_PATTERN = /^\d{17}$/;

// -------------------------------------------------------------
// Single client error (ALG-G05)
// -------------------------------------------------------------

/**
 * Error of the games client. `code` belongs to the GamesErrorCode
 * contract.
 */
export class GamesApiError extends Error {
  /**
   * @param {"NO_API_KEY"|"NO_STEAM_CONFIG"|"STEAM_ID_INVALID"|"NETWORK"|"HTTP_401"|"HTTP_404"|"HTTP_429"|"PARSE"} code
   * @param {string} message
   * @param {ErrorOptions} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "GamesApiError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Key / configuration resolution (ALG-G05)
// -------------------------------------------------------------

function getRawgApiKey() {
  return typeof RAWG_API_KEY === "string" ? RAWG_API_KEY.trim() : "";
}

function getSteamProxyUrl() {
  return typeof STEAM_PROXY_URL === "string" ? STEAM_PROXY_URL.trim() : "";
}

/** `true` only if RAWG_API_KEY has content after trimming. */
export function isRawgConfigured() {
  return getRawgApiKey() !== "";
}

/** `true` only if STEAM_PROXY_URL has content after trimming. */
export function isSteamConfigured() {
  return getSteamProxyUrl() !== "";
}

/**
 * Without a RAWG key no request is performed: NO_API_KEY is thrown
 * before touching `fetch` (ALG-G05, AC-G01).
 */
function assertRawgConfigured() {
  const apiKey = getRawgApiKey();
  if (!apiKey) {
    throw new GamesApiError(
      "NO_API_KEY",
      "Falta la clave de la API de RAWG: exploración desactivada."
    );
  }
  return apiKey;
}

function assertSteamConfigured() {
  const proxyUrl = getSteamProxyUrl();
  if (!proxyUrl) {
    throw new GamesApiError(
      "NO_STEAM_CONFIG",
      "Falta STEAM_PROXY_URL: sincronización desactivada."
    );
  }
  return proxyUrl.replace(/\/+$/, "");
}

/**
 * Accepts only a SteamID64 (17 digits) and returns the cleaned value.
 * @throws {GamesApiError} STEAM_ID_INVALID
 */
export function validateSteamId(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!STEAM_ID_PATTERN.test(value)) {
    throw new GamesApiError(
      "STEAM_ID_INVALID",
      "Introduce un SteamID64 de 17 dígitos (perfil público de Steam)."
    );
  }
  return value;
}

// -------------------------------------------------------------
// Request building and transport
// -------------------------------------------------------------

function encodeValue(value) {
  return encodeURIComponent(String(value));
}

/**
 * Every RAWG request carries the fixed `key` parameter (API-G01..G06).
 */
function buildRawgUrl(path, params, apiKey) {
  const query = [["key", apiKey], ...params]
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${key}=${encodeValue(value)}`)
    .join("&");

  return `${RAWG_BASE_URL}${path}?${query}`;
}

function toInteger(value, fallback) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

function normalizePage(page) {
  const parsed = toInteger(page, DEFAULT_PAGE);
  return parsed < 1 ? DEFAULT_PAGE : parsed;
}

function httpErrorCode(status, { notFoundCode = "NETWORK" } = {}) {
  if (status === 401) return "HTTP_401";
  if (status === 429) return "HTTP_429";
  if (status === 404) return notFoundCode;
  return "NETWORK";
}

function httpErrorMessage(code) {
  switch (code) {
    case "HTTP_401":
      return "La clave de RAWG no es válida (401).";
    case "HTTP_429":
      return "RAWG ha limitado las peticiones (429).";
    case "HTTP_404":
      return "Recurso no encontrado (404).";
    default:
      return "No se pudo conectar con el servicio.";
  }
}

/**
 * Single network access point.
 *
 * - 10 s timeout with AbortController (covers body reading too).
 * - Transport/timeout failures become NETWORK.
 * - 401/429/404 map to their code; other non-OK statuses become NETWORK.
 * - A non-JSON or unreadable body becomes PARSE.
 */
async function requestJson(
  url,
  options,
  { notFoundCode = "NETWORK", invalidRequestCode = null } = {}
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      const status = Number(response.status);
      if (status === 400 && invalidRequestCode !== null) {
        throw new GamesApiError(
          invalidRequestCode,
          "Introduce un SteamID64 de 17 dígitos (perfil público de Steam)."
        );
      }
      const code = httpErrorCode(status, { notFoundCode });
      throw new GamesApiError(code, httpErrorMessage(code));
    }

    try {
      return await response.json();
    } catch (error) {
      // An abort while reading the body is a timeout, not invalid JSON.
      if (controller.signal.aborted) {
        throw new GamesApiError("NETWORK", "No se pudo conectar.", {
          cause: error,
        });
      }
      throw new GamesApiError("PARSE", "Respuesta no válida del servicio.", {
        cause: error,
      });
    }
  } catch (error) {
    if (error instanceof GamesApiError) throw error;
    throw new GamesApiError("NETWORK", "No se pudo conectar.", {
      cause: error,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

// -------------------------------------------------------------
// Response normalization to the contracts
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asStringOrNull(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asFiniteNumberOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asDateOrNull(value) {
  return typeof value === "string" && DATE_PATTERN.test(value) ? value : null;
}

function releaseYearOf(releaseDate) {
  return releaseDate === null ? null : Number(releaseDate.slice(0, 4));
}

function asNameArray(value, limit) {
  if (!Array.isArray(value)) return [];
  const names = [];
  for (const item of value) {
    if (!isPlainObject(item)) continue;
    // Platforms arrive as { platform: { name } }; the rest as { name }.
    const owner = isPlainObject(item.platform) ? item.platform : item;
    const name = owner.name;
    if (typeof name !== "string") continue;
    const trimmed = name.trim();
    if (trimmed === "" || names.includes(trimmed)) continue;
    names.push(trimmed);
    if (names.length >= limit) break;
  }
  return names;
}

function normalizeSummary(raw) {
  if (!isPlainObject(raw) || !Number.isFinite(raw.id)) {
    throw new GamesApiError("PARSE", "Respuesta no válida de RAWG.");
  }

  const releaseDate = asDateOrNull(raw.released);

  return {
    id: raw.id,
    title: typeof raw.name === "string" ? raw.name : "",
    coverUrl: asStringOrNull(raw.background_image),
    releaseDate,
    releaseYear: releaseYearOf(releaseDate),
    platformNames: asNameArray(raw.platforms, MAX_PLATFORMS),
    genreNames: asNameArray(raw.genres, MAX_PEOPLE),
    metacritic: asFiniteNumberOrNull(raw.metacritic),
    rating: asFiniteNumberOrNull(raw.rating),
    ratingCount: asFiniteNumberOrNull(raw.ratings_count),
    // API-DR02: additive `rawgUrl` derived from `slug`; null without slug
    // (no URL is ever invented from the game id).
    rawgUrl: pickRawgUrl(raw),
  };
}

function normalizePagedResult(payload, page, pageSize) {
  if (!isPlainObject(payload) || !Array.isArray(payload.results)) {
    throw new GamesApiError("PARSE", "Respuesta no válida de RAWG.");
  }

  const results = payload.results
    .filter((item) => isPlainObject(item) && Number.isFinite(item.id))
    .map(normalizeSummary);

  const count = toInteger(payload.count, results.length);

  return {
    page: Math.max(DEFAULT_PAGE, toInteger(payload.page, page)),
    totalPages: Math.max(0, Math.ceil(count / pageSize)),
    results,
  };
}

function pickOverview(raw) {
  if (typeof raw.description_raw !== "string") return "";
  return raw.description_raw.slice(0, MAX_OVERVIEW_LENGTH);
}

function pickStoreUrl(raw) {
  // API-G05: only the first RAWG store is used as the store link.
  if (!Array.isArray(raw.stores) || !isPlainObject(raw.stores[0])) return null;
  return asStringOrNull(raw.stores[0].url);
}

function pickRawgUrl(raw) {
  const slug = asStringOrNull(raw.slug);
  return slug === null ? null : `${RAWG_GAME_BASE_URL}/${slug}`;
}

function normalizeDetail(raw) {
  const summary = normalizeSummary(raw);

  const backgroundUrl =
    asStringOrNull(raw.background_image_additional) ?? summary.coverUrl;

  return {
    ...summary,
    backgroundUrl,
    developers: asNameArray(raw.developers, MAX_PEOPLE),
    publishers: asNameArray(raw.publishers, MAX_PEOPLE),
    rawgTags: asNameArray(raw.tags, MAX_RAWG_TAGS),
    overview: pickOverview(raw),
    avgPlaytimeHours: asFiniteNumberOrNull(raw.playtime),
    storeUrl: pickStoreUrl(raw),
  };
}

// -------------------------------------------------------------
// Session cache for catalog lists and searches (ALG-G07, NFR-G04)
// -------------------------------------------------------------

/** @type {Map<string, object>} */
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

/** Clears the session catalog cache (tests/debugging only). */
export function clearGamesCache() {
  catalogCache.clear();
}

/**
 * Shared flow for API-G01..G04: key check (no network without key),
 * session cache by URL, single request and normalized paged result.
 */
async function fetchCatalogList(path, params, pageSize = LIST_PAGE_SIZE) {
  const apiKey = assertRawgConfigured();
  const url = buildRawgUrl(path, params, apiKey);

  const cached = readCache(url);
  if (cached !== undefined) return cached;

  const page = toInteger(
    params.find(([key]) => key === "page")?.[1],
    DEFAULT_PAGE
  );

  const payload = await requestJson(url);
  const result = normalizePagedResult(payload, page, pageSize);
  writeCache(url, result);
  return result;
}

function daysAgoIsoDate(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

// -------------------------------------------------------------
// Public RAWG API (API-G01..G06)
// -------------------------------------------------------------

/**
 * Reusable RAWG game search (API-DR01), with the same contract as
 * `searchGames`: `GET /games?search=&page=&page_size=20` plus `key`
 * (API-G01), session catalog cache (ALG-G07) and error mapping
 * (NO_API_KEY, NETWORK, HTTP_401, HTTP_429, PARSE). A query shorter
 * than 2 characters makes no request and returns an empty page, but a
 * missing key still prevails as NO_API_KEY (ALG-G05). Meant to resolve
 * a `rawgId` from a title (ALG-DR01).
 */
export async function searchRawgGames(query, page = DEFAULT_PAGE) {
  const normalizedQuery = typeof query === "string" ? query.trim() : "";

  if (normalizedQuery.length < 2) {
    assertRawgConfigured();
    return { page: normalizePage(page), totalPages: 0, results: [] };
  }

  const params = [
    ["search", normalizedQuery],
    ["page", normalizePage(page)],
    ["page_size", LIST_PAGE_SIZE],
  ];

  return fetchCatalogList("/games", params);
}

/**
 * Game search (API-G01). Delegates to `searchRawgGames` (API-DR01)
 * keeping its signature and observable behavior.
 */
export async function searchGames(query, page = DEFAULT_PAGE) {
  return searchRawgGames(query, page);
}

/** «Populares» list: ordering=-added (API-G02). */
export async function fetchPopular(page = DEFAULT_PAGE) {
  return fetchCatalogList("/games", [
    ["ordering", "-added"],
    ["page", normalizePage(page)],
    ["page_size", LIST_PAGE_SIZE],
  ]);
}

/** «Mejor valoradas» list: ordering=-metacritic (API-G03). */
export async function fetchTopRated(page = DEFAULT_PAGE) {
  return fetchCatalogList("/games", [
    ["ordering", "-metacritic"],
    ["page", normalizePage(page)],
    ["page_size", LIST_PAGE_SIZE],
  ]);
}

/** «Lanzamientos recientes»: last 365 days, ordering=-released (API-G04). */
export async function fetchRecentReleases(page = DEFAULT_PAGE) {
  const dates = `${daysAgoIsoDate(RECENT_RELEASE_WINDOW_DAYS)},${todayIsoDate()}`;

  return fetchCatalogList("/games", [
    ["dates", dates],
    ["ordering", "-released"],
    ["page", normalizePage(page)],
    ["page_size", LIST_PAGE_SIZE],
  ]);
}

/**
 * Validates a RAWG game id. The GamesErrorCode contract has no dedicated
 * invalid-input code, so PARSE is reused on purpose for client-side
 * validation failures (never for network payloads) with a distinct
 * message: bad input is not reported as a parse failure of a response.
 * @throws {GamesApiError} PARSE when `rawgId` is not a positive integer
 */
function normalizeRawgId(rawgId) {
  if (!Number.isInteger(rawgId) || rawgId <= 0) {
    throw new GamesApiError(
      "PARSE",
      "Identificador de juego no válido (se esperaba un entero positivo)."
    );
  }
  return rawgId;
}

/**
 * Full game detail (API-G05). Inherits `rawgUrl` from the summary
 * (API-DR02, no duplicated derivation) and derives `storeUrl` from
 * `stores[0].url` (AC-G04). Not cached here: the repository persists
 * the detail (`detailCachedAt`, ALG-G06).
 */
export async function fetchRawgGameDetail(rawgId) {
  // A missing key prevails over any input validation.
  const apiKey = assertRawgConfigured();
  const id = normalizeRawgId(rawgId);

  const url = buildRawgUrl(`/games/${id}`, [], apiKey);
  const payload = await requestJson(url, {}, { notFoundCode: "HTTP_404" });

  return normalizeDetail(payload);
}

/**
 * Game additions/DLCs (API-G06). A 404 means "no expansions" and
 * resolves to an empty page instead of an error.
 */
export async function fetchRawgAdditions(rawgId) {
  const apiKey = assertRawgConfigured();
  const id = normalizeRawgId(rawgId);

  const url = buildRawgUrl(
    `/games/${id}/additions`,
    [
      ["page", DEFAULT_PAGE],
      ["page_size", ADDITIONS_PAGE_SIZE],
    ],
    apiKey
  );

  try {
    const payload = await requestJson(url, {}, { notFoundCode: "HTTP_404" });
    return normalizePagedResult(payload, DEFAULT_PAGE, ADDITIONS_PAGE_SIZE);
  } catch (error) {
    if (error instanceof GamesApiError && error.code === "HTTP_404") {
      return { page: DEFAULT_PAGE, totalPages: 0, results: [] };
    }
    throw error;
  }
}

// -------------------------------------------------------------
// Steam proxy client (API-G07) with defensible adapter (D-G03)
// -------------------------------------------------------------

function pickField(raw, keys) {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null) return raw[key];
  }
  return null;
}

function toNonNegativeInteger(value) {
  const parsed = toInteger(value, 0);
  return parsed < 0 ? 0 : parsed;
}

/**
 * API-SP01: `playtimeHours` is a decimal hour count (12.5 h -> 750 min).
 * Returns null when the field is absent or not numeric so the caller can
 * fall back to the legacy fields, which are already expressed in minutes.
 */
function toPlaytimeMinutesFromHours(value) {
  let hours = null;
  if (typeof value === "number") {
    hours = value;
  } else if (typeof value === "string" && value.trim() !== "") {
    hours = Number(value);
  }
  if (hours === null || !Number.isFinite(hours)) return null;
  const minutes = Math.round(hours * 60);
  if (minutes < 0) return 0;
  return minutes > MAX_PLAYTIME_MINUTES ? MAX_PLAYTIME_MINUTES : minutes;
}

/**
 * API-SP01: `lastPlayedAt` resolves to an ISO string or null.
 *
 * The proxy may deliver epoch seconds (`rtime_last_played`) or an
 * ISO/date string (`lastPlayedAt`):
 * - numeric epoch seconds → ISO;
 * - numeric milliseconds (> 1e12) → ISO as-is;
 * - a non-empty string accepted by `Date.parse` (ISO or `YYYY-MM-DD`)
 *   → normalized ISO string;
 * - absent, empty, non-numeric, non-date or non-positive → null.
 */
function toIsoDateStringOrNull(value) {
  let millis = null;

  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    millis = value > 1e12 ? value : value * 1000;
  } else if (typeof value === "string" && value.trim() !== "") {
    const parsed = Date.parse(value.trim());
    if (!Number.isFinite(parsed)) return null;
    millis = parsed;
  }

  if (millis === null) return null;

  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeSteamOwnedGame(raw) {
  const appId = toInteger(
    pickField(raw, ["appid", "appId", "steamAppId"]),
    null
  );
  if (appId === null) return null;

  // API-SP01: decimal hours win; legacy minute fields are used as-is
  // (playtime_forever = 90 means 90 minutes, never converted).
  const playtimeFromHours = toPlaytimeMinutesFromHours(raw.playtimeHours);

  return {
    steamAppId: appId,
    name: typeof raw.name === "string" ? raw.name : "",
    playtimeMinutes:
      playtimeFromHours !== null
        ? playtimeFromHours
        : toNonNegativeInteger(
            pickField(raw, ["playtime_forever", "playtimeMinutes"])
          ),
    lastPlayedAt: toIsoDateStringOrNull(
      pickField(raw, ["rtime_last_played", "lastPlayedAt"])
    ),
  };
}

function normalizeSteamOwnedResponse(payload) {
  if (Array.isArray(payload)) {
    const games = payload
      .filter((item) => isPlainObject(item))
      .map(normalizeSteamOwnedGame)
      .filter((game) => game !== null);
    return { games, total: games.length };
  }

  if (!isPlainObject(payload) || !Array.isArray(payload.games)) {
    throw new GamesApiError("PARSE", "Respuesta no válida del proxy de Steam.");
  }

  const games = payload.games
    .filter((item) => isPlainObject(item))
    .map(normalizeSteamOwnedGame)
    .filter((game) => game !== null);

  const result = {
    games,
    total: Math.max(0, toInteger(payload.total, games.length)),
  };

  if (typeof payload.hint === "string" && payload.hint.trim() !== "") {
    result.hint = payload.hint;
  }

  return result;
}

/**
 * Owned Steam games via the proxy `GET /owned` (API-G07). The adapter
 * accepts both the documented and the raw Steam field names (D-G03).
 * No network without STEAM_PROXY_URL or with an invalid SteamID64.
 */
export async function fetchOwnedSteamGames(steamId) {
  // ALG-G04 step 1: an invalid SteamID64 prevails over a missing proxy,
  // so a bad id always yields STEAM_ID_INVALID (AC-G12).
  const validSteamId = validateSteamId(steamId);
  const proxyUrl = assertSteamConfigured();

  const url = `${proxyUrl}/owned?steamid=${encodeValue(validSteamId)}`;

  const payload = await requestJson(
    url,
    {},
    { notFoundCode: "HTTP_404", invalidRequestCode: "STEAM_ID_INVALID" }
  );
  return normalizeSteamOwnedResponse(payload);
}

// -------------------------------------------------------------
// Image and store URL helpers (API-G08)
// -------------------------------------------------------------

function normalizeAppId(appId) {
  const parsed = toInteger(appId, null);
  return parsed !== null && parsed > 0 ? parsed : null;
}

/** Steam header image URL, or null when there is no app id. */
export function steamHeaderUrl(appId) {
  const normalized = normalizeAppId(appId);
  return normalized === null
    ? null
    : `${STEAM_HEADER_BASE_URL}/${normalized}/header.jpg`;
}

/** Steam store URL, or null when there is no app id. */
export function steamStoreUrl(appId) {
  const normalized = normalizeAppId(appId);
  return normalized === null
    ? null
    : `${STEAM_STORE_BASE_URL}/${normalized}/`;
}
