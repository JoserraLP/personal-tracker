// =============================================================
// Unified API client for vinyls: Discogs (optional) + MusicBrainz
// (always available) + Cover Art Archive.
//
// Contracts: VinylsApiError, VinylCatalogItem, VinylReleaseDetail and
// TracklistEntry (see openspec/changes/vinyls/specs-delta.md,
// API-V01..V07, ALG-V03, ALG-V05, ALG-V07, ALG-V13, NFR-V04).
//
// Single network entry point of the "vinyls" change. Discogs is only
// queried when PROXY_URL has content, and every Discogs request goes
// through the unified Worker at {PROXY_URL}/discogs/... which injects the
// token server-side; the browser never sends an Authorization header and
// never calls api.discogs.com directly. Without a proxy URL the catalog
// falls back to MusicBrainz. MusicBrainz and Cover Art Archive stay direct;
// MusicBrainz requests go through a serialized queue with >= 1000 ms between
// launches and its own User-Agent header (AC-V07). No request imports a CDN URL.
// =============================================================

import { APP_VERSION, PROXY_URL } from "../config.js";

const MUSICBRAINZ_BASE_URL = "https://musicbrainz.org/ws/2";
const COVER_ART_ARCHIVE_BASE_URL = "https://coverartarchive.org";
const DISCOGS_RELEASE_BASE_URL = "https://www.discogs.com/release";
const MUSICBRAINZ_RELEASE_BASE_URL = "https://musicbrainz.org/release";

const USER_AGENT = `PersonalTracker/${APP_VERSION}`;

const REQUEST_TIMEOUT_MS = 10000;
const MUSICBRAINZ_MIN_INTERVAL_MS = 1000;
const MAX_CACHE_ENTRIES = 50;
const LIST_LIMIT = 20;
const MAX_GENRES = 10;
const MAX_TRACKS = 100;
const COVER_SIZE = 500;
const JPEG_QUALITY = 0.8;
const MAX_COVER_BYTES = 900 * 1024;
const MIN_QUERY_LENGTH = 2;
const MIN_BARCODE_DIGITS = 8;
const MAX_BARCODE_DIGITS = 14;

const BARCODE_SEPARATORS_PATTERN = /[-\s]/gu;
const DIGITS_ONLY_PATTERN = /^\d+$/u;
// Catalog number heuristic (ALG-V03): letters + optional separator +
// digits + optional suffix, e.g. "PCS 7018" or "KLP-045".
const CATALOG_NUMBER_PATTERN =
  /^[A-Za-z]{1,10}(?:[ .-]?\d{1,6})(?:[ .-]?[A-Za-z0-9]{1,6})?$/u;
const YEAR_PATTERN = /\b(\d{4})\b/u;

// -------------------------------------------------------------
// Single client error (ALG-V05)
// -------------------------------------------------------------

/**
 * Error of the vinyls client. `code` belongs to the VinylsErrorCode
 * contract.
 */
export class VinylsApiError extends Error {
  /**
   * @param {"NO_TOKEN"|"NETWORK"|"HTTP_401"|"HTTP_404"|"HTTP_429"|"PARSE"} code
   * @param {string} message
   * @param {ErrorOptions} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "VinylsApiError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Configuration predicates (API-V06, ALG-V03, AC-V01)
// -------------------------------------------------------------

function getProxyUrl() {
  return typeof PROXY_URL === "string" ? PROXY_URL.trim() : "";
}

/**
 * Base URL for Discogs requests served by the unified Worker, or "" when
 * PROXY_URL is empty/whitespace (API-PX11).
 */
export function discogsBaseUrl() {
  const proxyUrl = getProxyUrl();
  return proxyUrl === "" ? "" : `${proxyUrl}/discogs`;
}

/** `true` only if PROXY_URL has content after trimming (API-PX11). */
export function isDiscogsConfigured() {
  return getProxyUrl() !== "";
}

/** MusicBrainz never needs a key. */
export function isMusicBrainzConfigured() {
  return true;
}

/**
 * Without a proxy URL no request is performed: NO_TOKEN is thrown before
 * touching `fetch` (AC-V01).
 */
function assertDiscogsConfigured() {
  if (!isDiscogsConfigured()) {
    throw new VinylsApiError(
      "NO_TOKEN",
      "Discogs no está configurado: se usa MusicBrainz."
    );
  }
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

function firstString(value) {
  for (const item of asArray(value)) {
    const text = asStringOrNull(item);
    if (text !== null) return text;
  }
  return null;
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

function toYearOrNull(value) {
  const numeric = toFiniteNumberOrNull(value);
  if (numeric !== null && numeric > 0) return Math.trunc(numeric);

  const text = asStringOrNull(value);
  if (text === null) return null;
  const match = text.match(YEAR_PATTERN);
  if (match === null) return null;
  const year = Number(match[1]);
  return Number.isInteger(year) && year > 0 ? year : null;
}

function uniqueStrings(values, limit) {
  const result = [];
  for (const value of values) {
    if (result.length >= limit) break;
    if (value === "" || result.includes(value)) continue;
    result.push(value);
  }
  return result;
}

function normalizeStringArray(value, limit = MAX_GENRES) {
  const values = [];
  for (const item of asArray(value)) {
    const text = asStringOrNull(item);
    if (text !== null) values.push(text);
  }
  return uniqueStrings(values, limit);
}

function normalizeBarcode(value) {
  const text = asStringOrNull(value);
  if (text === null) return null;
  const cleaned = text.replace(BARCODE_SEPARATORS_PATTERN, "");
  return cleaned === "" ? null : cleaned;
}

function delayMs(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// -------------------------------------------------------------
// Format, RPM and duration normalization
// -------------------------------------------------------------

function splitFormatTokens(value) {
  const tokens = [];
  for (const item of asArray(value)) {
    const text = asStringOrNull(item);
    if (text === null) continue;
    for (const part of text.split(",")) {
      const token = part.trim().toLowerCase();
      if (token !== "") tokens.push(token);
    }
  }
  return tokens;
}

function isTwelveInchToken(token) {
  return /^12(?:\s*(?:"|''|in|inch|inches))?(?:\s+vinyl)?$/u.test(token);
}

function isSevenInchToken(token) {
  return /^7(?:\s*(?:"|''|in|inch|inches))?(?:\s+vinyl)?$/u.test(token);
}

/** Normalizes any Discogs/MusicBrainz format to a DB-V01 value. */
function normalizeVinylFormat(value) {
  const tokens = splitFormatTokens(value);
  if (tokens.length === 0) return null;

  if (
    tokens.some(
      (token) =>
        token === "2xlp" || /^2\s*x\s*(?:lp|vinyl)$/u.test(token)
    )
  ) {
    return "2xLP";
  }
  if (tokens.some(isTwelveInchToken)) return '12"';
  if (tokens.some(isSevenInchToken)) return '7"';
  if (tokens.some((token) => token === "lp")) return "LP";
  if (tokens.some((token) => token === "ep")) return "EP";
  return null;
}

function extractRpm(value) {
  const text = splitFormatTokens(value).join(" ");
  if (text === "") return null;
  const match =
    text.match(/\b(33|45|78)\s*rpm\b/u) ?? text.match(/\b(33|45|78)\b/u);
  return match === null ? null : Number(match[1]);
}

function formatDurationMs(value) {
  const numeric = toFiniteNumberOrNull(value);
  if (numeric === null || numeric <= 0) return null;
  const totalSeconds = Math.round(numeric / 1000);
  if (totalSeconds <= 0) return null;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

// -------------------------------------------------------------
// Transport (timeout 10 s, error mapping)
// -------------------------------------------------------------

function httpErrorCode(status) {
  if (status === 401 || status === 403) return "HTTP_401";
  if (status === 404) return "HTTP_404";
  if (status === 429) return "HTTP_429";
  return "NETWORK";
}

function errorMessage(code) {
  switch (code) {
    case "NO_TOKEN":
      return "Discogs no está configurado: se usa MusicBrainz.";
    case "HTTP_401":
      return "No se pudo autenticar con Discogs.";
    case "HTTP_404":
      return "Lanzamiento no encontrado. Puedes añadirlo manualmente.";
    case "HTTP_429":
      return "No se pudo conectar con el catálogo. Puedes añadir el disco manualmente.";
    case "PARSE":
      return "Respuesta no válida del catálogo. Puedes añadir el disco manualmente.";
    default:
      return "No se pudo conectar con el catálogo. Puedes añadir el disco manualmente.";
  }
}

function discogsHeaders() {
  // No Authorization header in the browser: the Worker injects the token.
  return {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
  };
}

function musicBrainzHeaders() {
  return {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
  };
}

/**
 * Single network access point.
 *
 * - 10 s timeout with AbortController (covers body reading too).
 * - Transport/timeout failures become NETWORK.
 * - 401/403 -> HTTP_401, 404 -> HTTP_404, 429 -> HTTP_429.
 * - A non-JSON or unreadable body becomes PARSE.
 */
async function requestJson(url, headers) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      const code = httpErrorCode(Number(response.status));
      throw new VinylsApiError(code, errorMessage(code));
    }

    try {
      return await response.json();
    } catch (error) {
      if (controller.signal.aborted) {
        throw new VinylsApiError("NETWORK", errorMessage("NETWORK"), {
          cause: error,
        });
      }
      throw new VinylsApiError("PARSE", errorMessage("PARSE"), {
        cause: error,
      });
    }
  } catch (error) {
    if (error instanceof VinylsApiError) throw error;
    throw new VinylsApiError("NETWORK", errorMessage("NETWORK"), {
      cause: error,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

// -------------------------------------------------------------
// MusicBrainz serialized queue (AC-V07, NFR-V04)
// -------------------------------------------------------------

let musicBrainzQueueTail = Promise.resolve();
let musicBrainzLastLaunchAt = 0;

function enqueueMusicBrainz(task) {
  const run = musicBrainzQueueTail.then(async () => {
    const elapsed = Date.now() - musicBrainzLastLaunchAt;
    const wait = MUSICBRAINZ_MIN_INTERVAL_MS - elapsed;
    if (wait > 0) await delayMs(wait);
    musicBrainzLastLaunchAt = Date.now();
    return task();
  });

  // The tail must keep flowing after a rejected request.
  musicBrainzQueueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// -------------------------------------------------------------
// Session cache for catalog searches (ALG-V07, NFR-V04)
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

function cloneCatalogItems(items) {
  return items.map((item) => ({ ...item, genres: [...item.genres] }));
}

/** Clears the session catalog cache (API-V06). */
export function clearVinylsCache() {
  catalogCache.clear();
}

// -------------------------------------------------------------
// Query routing (ALG-V03, AC-V03)
// -------------------------------------------------------------

/**
 * @returns {{ field: "barcode"|"catno"|"q", value: string }}
 */
function routeQuery(query) {
  const cleaned = query.trim();
  const compact = cleaned.replace(BARCODE_SEPARATORS_PATTERN, "");

  if (
    DIGITS_ONLY_PATTERN.test(compact) &&
    compact.length >= MIN_BARCODE_DIGITS &&
    compact.length <= MAX_BARCODE_DIGITS
  ) {
    return { field: "barcode", value: compact };
  }

  if (CATALOG_NUMBER_PATTERN.test(cleaned)) {
    return { field: "catno", value: cleaned };
  }

  return { field: "q", value: cleaned };
}

function buildDiscogsSearchUrl(routing) {
  const value = encodeURIComponent(routing.value);
  return (
    `${discogsBaseUrl()}/database/search` +
    `?type=release&per_page=${LIST_LIMIT}&page=1&${routing.field}=${value}`
  );
}

function buildMusicBrainzSearchUrl(routing) {
  const value = encodeURIComponent(routing.value);
  const query =
    routing.field === "q" ? value : `${routing.field}:${value}`;
  return (
    `${MUSICBRAINZ_BASE_URL}/release` +
    `?query=${query}&fmt=json&limit=${LIST_LIMIT}`
  );
}

// -------------------------------------------------------------
// Cover Art Archive URL (API-V05)
// -------------------------------------------------------------

/** Builds the CAA front-500 URL; `null` when there is no mbid. */
export function coverArtArchiveUrl(mbid) {
  const id = asStringOrNull(mbid);
  if (id === null) return null;
  return `${COVER_ART_ARCHIVE_BASE_URL}/release/${encodeURIComponent(id)}/front-500`;
}

// -------------------------------------------------------------
// Discogs normalization (API-V01, API-V02)
// -------------------------------------------------------------

function splitDiscogsTitle(rawTitle) {
  const title = asStringOrNull(rawTitle) ?? "";
  const separator = title.lastIndexOf(" - ");
  if (separator <= 0) return { artist: "", title };

  const artist = title.slice(0, separator).trim();
  const name = title.slice(separator + 3).trim();
  if (artist === "" || name === "") return { artist: "", title };
  return { artist, title: name };
}

function discogsCatalogUrl(releaseId) {
  return releaseId === null
    ? null
    : `${DISCOGS_RELEASE_BASE_URL}/${encodeURIComponent(releaseId)}`;
}

function normalizeDiscogsSearchRecord(raw) {
  if (!isPlainObject(raw)) return null;

  const releaseId =
    raw.id === undefined || raw.id === null
      ? null
      : asStringOrNull(String(raw.id));
  if (releaseId === null) return null;

  const titleParts = splitDiscogsTitle(raw.title);
  const genres = uniqueStrings(
    [
      ...normalizeStringArray(raw.genre),
      ...normalizeStringArray(raw.style),
    ],
    MAX_GENRES
  );

  return {
    source: "discogs",
    discogsReleaseId: releaseId,
    mbid: null,
    artist: titleParts.artist,
    title: titleParts.title,
    releaseYear: toYearOrNull(raw.year),
    label: firstString(raw.label),
    catalogNumber: asStringOrNull(raw.catno),
    vinylFormat: normalizeVinylFormat(raw.format),
    country: asStringOrNull(raw.country),
    genres,
    coverUrl: asStringOrNull(raw.cover_image),
    barcode: normalizeBarcode(asArray(raw.barcode)[0]),
    catalogUrl: discogsCatalogUrl(releaseId),
  };
}

function normalizeDiscogsSearchPayload(payload) {
  if (!isPlainObject(payload) || !Array.isArray(payload.results)) {
    throw new VinylsApiError("PARSE", errorMessage("PARSE"));
  }

  const items = [];
  for (const raw of payload.results) {
    const item = normalizeDiscogsSearchRecord(raw);
    if (item !== null) items.push(item);
  }
  return items;
}

function discogsDetailBarcode(payload) {
  for (const item of asArray(payload.identifiers)) {
    if (!isPlainObject(item)) continue;
    const type = asStringOrNull(item.type);
    if (type !== null && type.toLowerCase() === "barcode") {
      const barcode = normalizeBarcode(item.value);
      if (barcode !== null) return barcode;
    }
  }
  return normalizeBarcode(asArray(payload.barcode)[0]);
}

function normalizeDiscogsTracklist(payload) {
  const tracks = [];
  for (const raw of asArray(payload.tracklist)) {
    if (tracks.length >= MAX_TRACKS) break;
    if (!isPlainObject(raw)) continue;
    const title = asStringOrNull(raw.title);
    if (title === null) continue;
    tracks.push({
      position: asStringOrNull(raw.position),
      title,
      duration: asStringOrNull(raw.duration),
      isFavoriteTrack: false,
    });
  }
  return tracks;
}

function normalizeDiscogsDetail(payload, releaseId) {
  if (!isPlainObject(payload)) {
    throw new VinylsApiError("PARSE", errorMessage("PARSE"));
  }

  const artist = isPlainObject(asArray(payload.artists)[0])
    ? asStringOrNull(asArray(payload.artists)[0].name)
    : null;
  const labelInfo = asArray(payload.labels)[0];
  const label = isPlainObject(labelInfo) ? labelInfo : {};
  const format = asArray(payload.formats)[0];
  const formatInfo = isPlainObject(format) ? format : {};
  const image = asArray(payload.images)[0];
  const imageInfo = isPlainObject(image) ? image : {};

  const genres = uniqueStrings(
    [
      ...normalizeStringArray(payload.genres),
      ...normalizeStringArray(payload.styles),
    ],
    MAX_GENRES
  );

  return {
    artist: artist ?? "",
    title: asStringOrNull(payload.title) ?? "",
    releaseYear: toYearOrNull(payload.year),
    label: asStringOrNull(label.name),
    catalogNumber: asStringOrNull(label.catno),
    barcode: discogsDetailBarcode(payload),
    vinylFormat: normalizeVinylFormat([
      formatInfo.name,
      ...asArray(formatInfo.descriptions),
    ]),
    rpm: extractRpm(formatInfo.descriptions),
    country: asStringOrNull(payload.country),
    genres,
    tracklist: normalizeDiscogsTracklist(payload),
    coverUrl: asStringOrNull(imageInfo.uri),
    catalogUrl: discogsCatalogUrl(releaseId),
    source: "discogs",
  };
}

// -------------------------------------------------------------
// MusicBrainz normalization (API-V03, API-V04)
// -------------------------------------------------------------

function musicBrainzCatalogUrl(mbid) {
  return mbid === null
    ? null
    : `${MUSICBRAINZ_RELEASE_BASE_URL}/${encodeURIComponent(mbid)}`;
}

function musicBrainzArtist(artistCredit) {
  for (const item of asArray(artistCredit)) {
    if (!isPlainObject(item)) continue;
    const name =
      asStringOrNull(item.name) ??
      (isPlainObject(item.artist) ? asStringOrNull(item.artist.name) : null);
    if (name !== null) return name;
  }
  return null;
}

function musicBrainzLabelInfo(labels) {
  const first = asArray(labels)[0];
  if (!isPlainObject(first)) return { label: null, catalogNumber: null };
  const label = isPlainObject(first.label)
    ? asStringOrNull(first.label.name)
    : null;
  return {
    label,
    catalogNumber: asStringOrNull(first.catno),
  };
}

function normalizeMusicBrainzSearchRecord(raw) {
  if (!isPlainObject(raw)) return null;

  const mbid = asStringOrNull(raw.id);
  if (mbid === null) return null;

  const labelInfo = musicBrainzLabelInfo(raw["label-info"]);
  const firstMedium = asArray(raw.media)[0];
  const medium = isPlainObject(firstMedium) ? firstMedium : {};

  return {
    source: "musicbrainz",
    discogsReleaseId: null,
    mbid,
    artist: musicBrainzArtist(raw["artist-credit"]) ?? "",
    title: asStringOrNull(raw.title) ?? "",
    releaseYear: toYearOrNull(raw.date),
    label: labelInfo.label,
    catalogNumber: labelInfo.catalogNumber,
    vinylFormat: normalizeVinylFormat(medium.format),
    country: asStringOrNull(raw.country),
    genres: [],
    coverUrl: coverArtArchiveUrl(mbid),
    barcode: normalizeBarcode(raw.barcode),
    catalogUrl: musicBrainzCatalogUrl(mbid),
  };
}

function normalizeMusicBrainzSearchPayload(payload) {
  if (!isPlainObject(payload) || !Array.isArray(payload.releases)) {
    throw new VinylsApiError("PARSE", errorMessage("PARSE"));
  }

  const items = [];
  for (const raw of payload.releases) {
    const item = normalizeMusicBrainzSearchRecord(raw);
    if (item !== null) items.push(item);
  }
  return items;
}

function normalizeMusicBrainzTracklist(payload) {
  const tracks = [];

  for (const rawMedium of asArray(payload.media)) {
    if (tracks.length >= MAX_TRACKS) break;
    if (!isPlainObject(rawMedium)) continue;

    for (const rawTrack of asArray(rawMedium.tracks)) {
      if (tracks.length >= MAX_TRACKS) break;
      if (!isPlainObject(rawTrack)) continue;

      const recording = isPlainObject(rawTrack.recording)
        ? rawTrack.recording
        : {};
      const title =
        asStringOrNull(rawTrack.title) ?? asStringOrNull(recording.title);
      if (title === null) continue;

      tracks.push({
        position:
          asStringOrNull(rawTrack.position) ??
          asStringOrNull(rawTrack.number),
        title,
        duration: formatDurationMs(rawTrack.length ?? recording.length),
        isFavoriteTrack: false,
      });
    }
  }

  return tracks;
}

function normalizeMusicBrainzDetail(payload, mbid) {
  if (!isPlainObject(payload)) {
    throw new VinylsApiError("PARSE", errorMessage("PARSE"));
  }

  const labelInfo = musicBrainzLabelInfo(payload["label-info"]);
  const formats = asArray(payload.media)
    .map((medium) => (isPlainObject(medium) ? medium.format : null))
    .filter((format) => format !== null && format !== undefined);

  return {
    artist: musicBrainzArtist(payload["artist-credit"]) ?? "",
    title: asStringOrNull(payload.title) ?? "",
    releaseYear: toYearOrNull(payload.date),
    label: labelInfo.label,
    catalogNumber: labelInfo.catalogNumber,
    barcode: normalizeBarcode(payload.barcode),
    vinylFormat: normalizeVinylFormat(formats),
    rpm: extractRpm(formats),
    country: asStringOrNull(payload.country),
    genres: uniqueStrings(normalizeStringArray(payload.genres), MAX_GENRES),
    tracklist: normalizeMusicBrainzTracklist(payload),
    coverUrl: coverArtArchiveUrl(mbid),
    catalogUrl: musicBrainzCatalogUrl(mbid),
    source: "musicbrainz",
  };
}

// -------------------------------------------------------------
// Search (API-V01 -> API-V03, ALG-V03, AC-V06)
// -------------------------------------------------------------

async function searchDiscogs(routing) {
  const url = buildDiscogsSearchUrl(routing);
  const cached = readCache(url);
  if (cached !== undefined) return cloneCatalogItems(cached);

  const payload = await requestJson(url, discogsHeaders());
  const items = normalizeDiscogsSearchPayload(payload);
  writeCache(url, items);
  return cloneCatalogItems(items);
}

async function searchMusicBrainz(routing) {
  const url = buildMusicBrainzSearchUrl(routing);
  const cached = readCache(url);
  if (cached !== undefined) return cloneCatalogItems(cached);

  const payload = await enqueueMusicBrainz(() =>
    requestJson(url, musicBrainzHeaders())
  );
  const items = normalizeMusicBrainzSearchPayload(payload);
  writeCache(url, items);
  return cloneCatalogItems(items);
}

/**
 * Catalog search. Routes barcode (8-14 digits) / catno / free text and
 * falls back silently from Discogs to MusicBrainz (ALG-V03, AC-V06).
 * Without a proxy URL Discogs is never touched (AC-V01).
 */
export async function searchVinyls(query) {
  const cleaned = typeof query === "string" ? query.trim() : "";
  if (cleaned.length < MIN_QUERY_LENGTH) return [];

  const routing = routeQuery(cleaned);

  if (isDiscogsConfigured()) {
    try {
      return await searchDiscogs(routing);
    } catch (error) {
      // ALG-V03: any Discogs error is swallowed and retried on MusicBrainz.
      if (!(error instanceof VinylsApiError)) throw error;
    }
  }

  return searchMusicBrainz(routing);
}

// -------------------------------------------------------------
// Release details (API-V02, API-V04)
// -------------------------------------------------------------

/**
 * Discogs release detail. Without a proxy URL it throws NO_TOKEN before
 * any request; a 404 resolves to `null` (tolerant partial payload).
 */
export async function fetchDiscogsRelease(releaseId) {
  assertDiscogsConfigured();

  const id = asStringOrNull(releaseId);
  if (id === null) {
    throw new VinylsApiError(
      "PARSE",
      "Identificador de lanzamiento no válido."
    );
  }

  const url = `${discogsBaseUrl()}/releases/${encodeURIComponent(id)}`;

  try {
    const payload = await requestJson(url, discogsHeaders());
    return normalizeDiscogsDetail(payload, id);
  } catch (error) {
    if (error instanceof VinylsApiError && error.code === "HTTP_404") {
      return null;
    }
    throw error;
  }
}

/**
 * MusicBrainz release detail. A 404 resolves to `null` (tolerant partial
 * payload). Requests go through the serialized queue (AC-V07).
 */
export async function fetchMusicBrainzRelease(mbid) {
  const id = asStringOrNull(mbid);
  if (id === null) {
    throw new VinylsApiError(
      "PARSE",
      "Identificador de MusicBrainz no válido."
    );
  }

  const url =
    `${MUSICBRAINZ_BASE_URL}/release/${encodeURIComponent(id)}` +
    `?inc=recordings+artist-credits+labels+media&fmt=json`;

  try {
    const payload = await enqueueMusicBrainz(() =>
      requestJson(url, musicBrainzHeaders())
    );
    return normalizeMusicBrainzDetail(payload, id);
  } catch (error) {
    if (error instanceof VinylsApiError && error.code === "HTTP_404") {
      return null;
    }
    throw error;
  }
}

// -------------------------------------------------------------
// Local cover resize (API-V07, ALG-V13, AC-V42)
// -------------------------------------------------------------

function isImageFile(file) {
  if (file === null || typeof file !== "object") return false;

  if (
    typeof file.type === "string" &&
    file.type.toLowerCase().startsWith("image/")
  ) {
    return true;
  }

  if (typeof file.name === "string") {
    return /\.(?:jpe?g|png|gif|webp|bmp|avif|heic|heif)$/iu.test(file.name);
  }
  return false;
}

function withAbort(promise, signal) {
  if (signal.aborted) {
    return Promise.reject(new Error("Aborted"));
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(new Error("Aborted"));
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);

    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      }
    );
  });
}

function bytesToBase64(bytes) {
  if (typeof btoa === "function") {
    let binary = "";
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) {
      const chunk = bytes.subarray(index, index + chunkSize);
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  throw new Error("No base64 encoder available");
}

async function readAsDataUrl(blob, signal) {
  if (typeof FileReader === "function") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      let settled = false;

      const onAbort = () => {
        try {
          reader.abort();
        } catch {
          // Ignore abort failures.
        }
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(new Error("Aborted"));
      };

      signal.addEventListener("abort", onAbort, { once: true });

      reader.onload = () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("No data URL"));
        }
      };
      reader.onerror = () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(reader.error ?? new Error("Read error"));
      };

      reader.readAsDataURL(blob);
      if (signal.aborted) onAbort();
    });
  }

  if (typeof blob.arrayBuffer === "function") {
    const buffer = await withAbort(blob.arrayBuffer(), signal);
    const type =
      typeof blob.type === "string" && blob.type !== ""
        ? blob.type
        : "image/jpeg";
    return `data:${type};base64,${bytesToBase64(new Uint8Array(buffer))}`;
  }

  throw new Error("Cannot read file");
}

function loadImageElement(dataUrl, signal) {
  if (typeof Image !== "function") {
    return Promise.reject(new Error("Image is not available"));
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;

    const cleanup = () => {
      signal.removeEventListener("abort", onAbort);
      image.onload = null;
      image.onerror = null;
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Aborted"));
    };

    signal.addEventListener("abort", onAbort, { once: true });

    image.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Image load error"));
    };

    try {
      image.src = dataUrl;
    } catch (error) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(error);
      }
    }
    if (signal.aborted) onAbort();
  });
}

async function decodeImage(file, signal) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await withAbort(createImageBitmap(file), signal);
      if (bitmap !== null && typeof bitmap === "object") return bitmap;
    } catch (error) {
      if (signal.aborted) throw error;
      // Fall through to the FileReader + Image path.
    }
  }

  const dataUrl = await readAsDataUrl(file, signal);
  return loadImageElement(dataUrl, signal);
}

async function renderJpegDataUrl(image, signal) {
  if (signal.aborted) throw new Error("Aborted");

  const width = toFiniteNumberOrNull(image.width) ?? COVER_SIZE;
  const height = toFiniteNumberOrNull(image.height) ?? COVER_SIZE;
  const side = Math.min(width, height) || COVER_SIZE;
  const sourceX = Math.max(0, (width - side) / 2);
  const sourceY = Math.max(0, (height - side) / 2);

  if (
    typeof document !== "undefined" &&
    typeof document.createElement === "function"
  ) {
    const canvas = document.createElement("canvas");
    if (canvas === null || typeof canvas.getContext !== "function") return null;
    canvas.width = COVER_SIZE;
    canvas.height = COVER_SIZE;

    const context = canvas.getContext("2d");
    if (context === null || typeof context.drawImage !== "function") {
      return null;
    }
    if (typeof context.imageSmoothingEnabled === "boolean") {
      context.imageSmoothingEnabled = true;
    }

    context.drawImage(
      image,
      sourceX,
      sourceY,
      side,
      side,
      0,
      0,
      COVER_SIZE,
      COVER_SIZE
    );

    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    return typeof dataUrl === "string" && dataUrl.startsWith("data:image/jpeg")
      ? dataUrl
      : null;
  }

  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(COVER_SIZE, COVER_SIZE);
    const context = canvas.getContext("2d");
    if (context === null || typeof context.drawImage !== "function") {
      return null;
    }

    context.drawImage(
      image,
      sourceX,
      sourceY,
      side,
      side,
      0,
      0,
      COVER_SIZE,
      COVER_SIZE
    );

    const blob = await canvas.convertToBlob({
      type: "image/jpeg",
      quality: JPEG_QUALITY,
    });
    const dataUrl = await readAsDataUrl(blob, signal);
    return dataUrl.startsWith("data:image/jpeg") ? dataUrl : null;
  }

  return null;
}

function dataUrlByteSize(dataUrl) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) return Number.POSITIVE_INFINITY;

  const metadata = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);

  if (!/;base64/iu.test(metadata)) return payload.length;

  const padding = payload.endsWith("==")
    ? 2
    : payload.endsWith("=")
      ? 1
      : 0;
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

/**
 * Resizes a local image to 500x500 JPEG (quality 0.8) and returns its
 * Data URL when it weighs at most 900 KB. Returns `null` for non-image
 * files, resize failures or oversized results (API-V07, AC-V42).
 */
export async function attachCoverDataUrl(file) {
  if (!isImageFile(file)) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );
  let image = null;

  try {
    image = await decodeImage(file, controller.signal);
    if (controller.signal.aborted) return null;

    const dataUrl = await renderJpegDataUrl(image, controller.signal);
    if (typeof dataUrl !== "string" || controller.signal.aborted) {
      return null;
    }
    if (dataUrlByteSize(dataUrl) > MAX_COVER_BYTES) return null;
    return dataUrl;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    if (image !== null && typeof image.close === "function") {
      try {
        image.close();
      } catch {
        // Ignore bitmap close failures.
      }
    }
  }
}
