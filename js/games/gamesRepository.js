// =============================================================
// Games repository (DB-G01..DB-G04, SEC-G03, ALG-G04, ALG-G06,
// ALG-G08, ALG-G11, ALG-DR01, DB-DR01, NFR-G06, REQ-G04, REQ-G07,
// REQ-G09, REQ-G17, D-G15).
//
// Module rules:
//   - Every path is built from `auth.currentUser.uid`; no public
//     function takes a `uid` parameter (SEC-G03). Without a session a
//     GamesRepositoryError with code SESSION_EXPIRED is thrown.
//   - `users/{uid}/games`, `users/{uid}/games/{id}/dlcs` and
//     `users/{uid}/game_collections` are owner-only, so all format
//     validation lives here (SEC-G01/SEC-G03).
//   - The only network entry points are `addFromRawg`,
//     `ensureDetailCached`, `syncSteamLibrary` and the DLC import
//     helpers, all delegated to `gamesApiClient.js`. `addManual`
//     never touches the network (AC-G08).
//   - DLC actions recalculate `dlcCount` and `ownedDlcCount` from the
//     known set of documents in the same `writeBatch` as the DLC
//     change (DB-G04, NFR-G06). `dlcsSyncedAt` is written only after a
//     successful RAWG additions import (ALG-G08, AC-G20).
//   - Legacy documents are backfilled on their first write with the
//     defaults of ALG-G11 (DB-G04, REQ-G17, AC-G37).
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
  onSnapshot,
  query,
  where,
  serverTimestamp,
  arrayRemove,
  runTransaction,
  Timestamp,
  writeBatch,
} from "../firebase.js";

import {
  fetchOwnedSteamGames,
  fetchRawgAdditions,
  fetchRawgGameDetail,
  isRawgConfigured,
  searchRawgGames,
  steamHeaderUrl,
  steamStoreUrl,
  validateSteamId,
} from "./gamesApiClient.js";

import {
  decrementCompletion as planDecrementCompletion,
  findDuplicateGame,
  incrementCompletion as planIncrementCompletion,
  normalizeGameDoc,
  normalizeGameTitle,
  parsePlaytimeHours,
  parseUserRating,
  setStatus as planStatusChange,
} from "./gamesState.js";

// -------------------------------------------------------------
// Model constants (DB-G01, DB-G02, ALG-G06, ALG-G08)
// -------------------------------------------------------------

/** Valid internal game statuses; UI translates them (UI-G11). */
export const GAME_STATUSES = Object.freeze([
  "backlog",
  "playing",
  "completed",
  "dropped",
  "wishlist",
]);

/** Valid internal DLC statuses; UI translates them (UI-G11). */
export const DLC_STATUSES = Object.freeze([
  "pending",
  "playing",
  "completed",
  "skipped",
]);

/** Main platform dictionary (DB-G01, UI-G11). */
export const PLATFORM_VALUES = Object.freeze([
  "Steam",
  "PC",
  "PS5",
  "PS4",
  "Xbox",
  "Switch",
  "Steam Deck",
  "Otro",
]);

/** Storefront dictionary (DB-G01). */
export const STORE_VALUES = Object.freeze([
  "Steam",
  "Epic Games",
  "GOG",
  "PS Store",
  "Xbox / Microsoft Store",
  "Nintendo eShop",
  "Itch.io",
  "Humble",
  "Otro",
]);

/** Detail cache lifetime: 30 days (ALG-G06, AC-G31). */
export const DETAIL_CACHE_MS = 30 * 24 * 60 * 60 * 1000;

/** Playtime upper bound: 100 years of continuous play (ALG-G03). */
export const MAX_PLAYTIME_MINUTES = 5256000;

/** Completion and DLC counter upper bounds (DB-G01). */
export const MAX_COMPLETION_COUNT = 1000;
export const MAX_DLC_COUNT = 1000;

/** Firestore batch limits required by the spec (DB-G04, NFR-G06). */
const DLC_BATCH_SIZE = 399;
const DELETE_BATCH_SIZE = 399;
const STEAM_BATCH_SIZE = 400;

const MAX_ID_LENGTH = 1500;
const MAX_TITLE = 200;
const MAX_OVERVIEW = 2000;
const MAX_REVIEW = 2000;
const MAX_URL = 1000;
/** Portada externa opcional (REQ-CX04, D-CX03): solo enlaces `https://`. */
const MAX_COVER_URL_LENGTH = 1000;
const HTTPS_PREFIX = "https://";
const MAX_PLATFORMS = 20;
const MAX_PLATFORM_NAME = 80;
const MAX_GENRES = 10;
const MAX_GENRE_NAME = 50;
const MAX_PEOPLE = 10;
const MAX_PEOPLE_NAME = 100;
const MAX_RAWG_TAGS = 20;
const MAX_RAWG_TAG = 50;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 30;
const MAX_COLLECTION_IDS = 50;
const MAX_COLLECTION_NAME = 60;
const MAX_COLLECTION_DESCRIPTION = 300;
const MIN_RELEASE_YEAR = 1000;
const MAX_RELEASE_YEAR = 9999;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const COLLATOR = new Intl.Collator("es-ES");

/** Fields completed from `normalizeGameDoc` on the first write (ALG-G11). */
const BACKFILL_FIELDS = Object.freeze([
  "status",
  "owned",
  "isFavorite",
  "playtimeMinutes",
  "completionCount",
  "dlcCount",
  "ownedDlcCount",
  "collectionIds",
  "genres",
  "tags",
  "platforms",
  "platform",
  "store",
  "storeUrl",
  "rawgUrl",
  "coverUrl",
  "backgroundUrl",
  "releaseDate",
  "releaseYear",
  "overview",
  "developers",
  "publishers",
  "rawgTags",
  "avgPlaytimeHours",
  "metacritic",
  "rawgRating",
  "rawgRatingCount",
  "rawgId",
  "steamAppId",
  "userRating",
  "userReview",
  "hasSpoilers",
]);

/** Metadata fields that a RAWG upsert may refresh (never personal ones). */
const RAWG_METADATA_FIELDS = Object.freeze([
  "title",
  "titleNormalized",
  "coverUrl",
  "backgroundUrl",
  "releaseDate",
  "releaseYear",
  "platforms",
  "developers",
  "publishers",
  "genres",
  "rawgTags",
  "overview",
  "avgPlaytimeHours",
  "metacritic",
  "rawgRating",
  "rawgRatingCount",
  "storeUrl",
  "rawgUrl",
  "rawgId",
]);

/**
 * Fields only present on a RAWG detail response. A catalog summary must
 * not wipe them when the same game is added again (DB-G04, AC-G11).
 */
const RAWG_DETAIL_ONLY_FIELDS = Object.freeze([
  "backgroundUrl",
  "developers",
  "publishers",
  "rawgTags",
  "overview",
  "avgPlaytimeHours",
  "storeUrl",
  "rawgUrl",
]);

// -------------------------------------------------------------
// Repository error
// -------------------------------------------------------------

/**
 * Stable error type for the UI: session, validation and missing docs.
 */
export class GamesRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message ready for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "GamesRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and paths (SEC-G03)
// -------------------------------------------------------------

/**
 * Returns the authenticated uid. There is no `uid` parameter: the only
 * valid source is `auth.currentUser` (SEC-G03).
 *
 * @returns {string}
 * @throws {GamesRepositoryError} SESSION_EXPIRED when there is no session.
 */
function requireSession() {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new GamesRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return user.uid;
}

/** @param {string} uid */
function gamesCollectionRef(uid) {
  return collection(db, "users", uid, "games");
}

/**
 * @param {string} uid
 * @param {string} gameId
 */
function gameRef(uid, gameId) {
  return doc(db, "users", uid, "games", gameId);
}

/**
 * @param {string} uid
 * @param {string} gameId
 */
function dlcsCollectionRef(uid, gameId) {
  return collection(db, "users", uid, "games", gameId, "dlcs");
}

/**
 * @param {string} uid
 * @param {string} gameId
 * @param {string} dlcId
 */
function dlcRef(uid, gameId, dlcId) {
  return doc(db, "users", uid, "games", gameId, "dlcs", dlcId);
}

/** @param {string} uid */
function collectionsCollectionRef(uid) {
  return collection(db, "users", uid, "game_collections");
}

/**
 * @param {string} uid
 * @param {string} collectionId
 */
function collectionRef(uid, collectionId) {
  return doc(db, "users", uid, "game_collections", collectionId);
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
    throw new GamesRepositoryError("VALIDATION", message);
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

function cleanUrlOrNull(value) {
  return cleanTextOrNull(value, MAX_URL);
}

/**
 * Portada externa opcional (REQ-CX04, D-CX03).
 *
 * - Solo se admite `https://` (nunca `http:`, `javascript:` ni `data:`).
 * - `null`, `undefined` o cadena vacía borran el campo.
 * - Cualquier otro valor no válido se rechaza sin escribir y deja
 *   intacta la portada de RAWG/Steam (`coverUrl`).
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizePosterUrl(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "La URL de portada no es válida. Debe ser un enlace https://."
    );
  }

  const text = value.trim();
  if (text === "") return null;

  const schemeNormalized = text.replace(/^https:\/\//i, HTTPS_PREFIX);
  if (
    !schemeNormalized.startsWith(HTTPS_PREFIX) ||
    schemeNormalized.length === HTTPS_PREFIX.length ||
    schemeNormalized.length > MAX_COVER_URL_LENGTH
  ) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "La URL de portada no es válida. Debe ser un enlace https://."
    );
  }
  return schemeNormalized;
}

/**
 * Portada externa ya guardada (REQ-CX04, D-CX03).
 *
 * Camino de lectura: solo rehidrata la portada escrita con
 * `normalizePosterUrl`. Cualquier otro valor se trata como ausente,
 * sin romper la biblioteca.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function readStoredPosterUrl(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text.startsWith(HTTPS_PREFIX) || text.length > MAX_COVER_URL_LENGTH) {
    return null;
  }
  return text;
}

function normalizeOptionalText(value, maxLength, message) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new GamesRepositoryError("VALIDATION", message);
  }

  const text = value.trim();
  if (text === "") return null;
  if (text.length > maxLength) {
    throw new GamesRepositoryError("VALIDATION", message);
  }
  return text;
}

function normalizeOptionalInteger(value, min, max, message) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;

  const parsed =
    typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new GamesRepositoryError("VALIDATION", message);
  }
  return parsed;
}

function toPositiveInteger(value) {
  const parsed =
    typeof value === "number" ? value : Number(String(value ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeStoredRating(value) {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 10
    ? value
    : null;
}

function normalizeReleaseDate(value) {
  if (typeof value !== "string") return null;
  const date = value.trim();
  return DATE_PATTERN.test(date) ? date : null;
}

function releaseYearFrom(releaseDate) {
  if (releaseDate === null) return null;
  const year = Number(releaseDate.slice(0, 4));
  return Number.isInteger(year) &&
    year >= MIN_RELEASE_YEAR &&
    year <= MAX_RELEASE_YEAR
    ? year
    : null;
}

function normalizeStringList(value, maxItems, maxChars) {
  if (!Array.isArray(value)) return [];

  const result = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (text === "") continue;
    const clipped = text.slice(0, maxChars);
    if (!result.includes(clipped)) result.push(clipped);
    if (result.length >= maxItems) break;
  }
  return result;
}

function normalizeTags(value) {
  if (!Array.isArray(value)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Las etiquetas no son válidas."
    );
  }

  const tags = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new GamesRepositoryError(
        "VALIDATION",
        "Las etiquetas no son válidas."
      );
    }

    const tag = item.trim();
    if (tag === "") continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new GamesRepositoryError(
        "VALIDATION",
        `Cada etiqueta puede tener como máximo ${MAX_TAG_LENGTH} caracteres.`
      );
    }
    if (!tags.includes(tag)) tags.push(tag);
  }

  if (tags.length > MAX_TAGS) {
    throw new GamesRepositoryError(
      "VALIDATION",
      `No se pueden guardar más de ${MAX_TAGS} etiquetas.`
    );
  }
  return tags;
}

function normalizeCollectionIds(value) {
  if (!Array.isArray(value)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Las colecciones no son válidas."
    );
  }

  const ids = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new GamesRepositoryError(
        "VALIDATION",
        "Las colecciones no son válidas."
      );
    }

    const id = item.trim();
    if (id === "") continue;
    if (!ids.includes(id)) ids.push(id);
  }

  if (ids.length > MAX_COLLECTION_IDS) {
    throw new GamesRepositoryError(
      "VALIDATION",
      `No se pueden asignar más de ${MAX_COLLECTION_IDS} colecciones.`
    );
  }
  return ids;
}

function normalizeBoolean(value, message) {
  if (typeof value !== "boolean") {
    throw new GamesRepositoryError("VALIDATION", message);
  }
  return value;
}

function requireTitle(value, message = "El título del juego es obligatorio.") {
  if (typeof value !== "string" || value.trim() === "") {
    throw new GamesRepositoryError("VALIDATION", message);
  }

  const title = value.trim();
  if (title.length > MAX_TITLE) {
    throw new GamesRepositoryError(
      "VALIDATION",
      `El título no puede superar los ${MAX_TITLE} caracteres.`
    );
  }
  return title;
}

function isValidGameStatus(value) {
  return GAME_STATUSES.includes(value);
}

function normalizeGameStatus(value) {
  if (!isValidGameStatus(value)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El estado del juego no es válido."
    );
  }
  return value;
}

function isValidDlcStatus(value) {
  return DLC_STATUSES.includes(value);
}

function normalizeDlcStatus(value) {
  if (!isValidDlcStatus(value)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El estado del DLC no es válido."
    );
  }
  return value;
}

function normalizePlatform(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "La plataforma no es válida."
    );
  }
  const platform = value.trim();
  if (platform === "") return null;
  if (!PLATFORM_VALUES.includes(platform)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "La plataforma no es válida."
    );
  }
  return platform;
}

function normalizeStore(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new GamesRepositoryError("VALIDATION", "La tienda no es válida.");
  }
  const store = value.trim();
  if (store === "") return null;
  if (!STORE_VALUES.includes(store)) {
    throw new GamesRepositoryError("VALIDATION", "La tienda no es válida.");
  }
  return store;
}

function requireGameId(value) {
  let candidate = value;
  if (typeof value === "number") {
    const parsed = toPositiveInteger(value);
    if (parsed === null) {
      throw new GamesRepositoryError(
        "VALIDATION",
        "El identificador del juego no es válido."
      );
    }
    candidate = String(parsed);
  }

  if (typeof candidate !== "string") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador del juego no es válido."
    );
  }

  const id = candidate.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador del juego no es válido."
    );
  }
  return id;
}

function resolveGameId(gameOrId) {
  if (isPlainObject(gameOrId)) {
    const id = gameOrId.id ?? gameOrId.gameId;
    return requireGameId(id);
  }
  return requireGameId(gameOrId);
}

function requireDlcId(value) {
  let candidate = value;
  if (typeof value === "number") {
    const parsed = toPositiveInteger(value);
    if (parsed === null) {
      throw new GamesRepositoryError(
        "VALIDATION",
        "El identificador del DLC no es válido."
      );
    }
    candidate = String(parsed);
  }

  if (typeof candidate !== "string") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador del DLC no es válido."
    );
  }

  const id = candidate.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador del DLC no es válido."
    );
  }
  return id;
}

function requireCollectionId(value) {
  if (typeof value !== "string") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador de la colección no es válido."
    );
  }

  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ID_LENGTH) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador de la colección no es válido."
    );
  }
  return id;
}

function normalizeCollectionName(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El nombre de la colección es obligatorio."
    );
  }

  const name = value.trim();
  if (name.length > MAX_COLLECTION_NAME) {
    throw new GamesRepositoryError(
      "VALIDATION",
      `El nombre no puede superar los ${MAX_COLLECTION_NAME} caracteres.`
    );
  }
  return name;
}

function normalizeCollectionDescription(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "La descripción de la colección no es válida."
    );
  }

  const description = value.trim();
  if (description === "") return null;
  if (description.length > MAX_COLLECTION_DESCRIPTION) {
    throw new GamesRepositoryError(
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

function isDetailCacheFresh(detailCachedAt) {
  const millis = timestampToMillis(detailCachedAt);
  if (millis === null) return false;
  return Date.now() - millis < DETAIL_CACHE_MS;
}

function millisToTimestamp(millis) {
  if (
    Timestamp &&
    typeof Timestamp.fromMillis === "function"
  ) {
    return Timestamp.fromMillis(millis);
  }
  return new Date(millis);
}

/** Steam values are epoch seconds; guard against already-millisecond input. */
function steamMillis(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const text = value.trim();
    const parsed = Number(text);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed > 1e12 ? parsed : parsed * 1000;
    }
    // ISO or `YYYY-MM-DD` strings (e.g. "2024-05-01") from the proxy.
    const millis = Date.parse(text);
    return Number.isFinite(millis) ? millis : null;
  }
  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : null;
  }
  return null;
}

/**
 * Generates a Firestore-style document id for manual DLCs. It avoids
 * `doc(collectionRef)` so the same code path is easy to exercise with
 * an in-memory double while still producing a unique id.
 *
 * @returns {string}
 */
function generateAutoId() {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";

  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const bytes = new Uint8Array(20);
    globalThis.crypto.getRandomValues(bytes);
    for (const byte of bytes) id += alphabet[byte % alphabet.length];
    return id;
  }

  for (let index = 0; index < 20; index += 1) {
    id += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return id;
}

/**
 * Completes missing legacy fields with the ALG-G11 defaults so the
 * first write persists them (DB-G04, REQ-G17, AC-G37).
 *
 * @param {unknown} data
 * @returns {Record<string, unknown>}
 */
function buildBackfillPatch(data) {
  if (!isPlainObject(data)) return {};

  const normalized = normalizeGameDoc(data);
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
 * batch so a parent update/delete can stay inside the same commit
 * (DB-G04, NFR-G06).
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

function normalizeGame(id, data) {
  return {
    ...normalizeGameDoc(data),
    id,
    gameId: id,
    posterUrl: readStoredPosterUrl(data.posterUrl),
  };
}

function normalizeDlc(id, data) {
  return {
    id,
    dlcId: id,
    title: typeof data.title === "string" ? data.title : "",
    releaseDate: normalizeReleaseDate(data.releaseDate),
    coverUrl: cleanUrlOrNull(data.coverUrl),
    steamAppId: toPositiveInteger(data.steamAppId),
    rawgId: toPositiveInteger(data.rawgId),
    owned: data.owned === true,
    status: isValidDlcStatus(data.status) ? data.status : "pending",
    isFavorite: data.isFavorite === true,
    userRating: normalizeStoredRating(data.userRating),
    userReview:
      typeof data.userReview === "string"
        ? data.userReview.slice(0, MAX_REVIEW)
        : "",
    addedAt: data.addedAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

function normalizeCollection(id, data) {
  return {
    id,
    name: typeof data.name === "string" ? data.name : "",
    description:
      typeof data.description === "string" ? data.description : null,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

function sortDlcs(list) {
  return list.sort((a, b) => {
    if (a.releaseDate === null && b.releaseDate === null) {
      return COLLATOR.compare(a.title, b.title);
    }
    if (a.releaseDate === null) return 1;
    if (b.releaseDate === null) return -1;
    if (a.releaseDate !== b.releaseDate) {
      return a.releaseDate < b.releaseDate ? -1 : 1;
    }
    return COLLATOR.compare(a.title, b.title);
  });
}

// -------------------------------------------------------------
// RAWG document builders (DB-G01, DB-G04, AC-G07)
// -------------------------------------------------------------

function hasDetailFields(source) {
  return (
    hasOwn(source, "backgroundUrl") ||
    hasOwn(source, "developers") ||
    hasOwn(source, "publishers") ||
    hasOwn(source, "rawgTags") ||
    hasOwn(source, "overview") ||
    hasOwn(source, "avgPlaytimeHours") ||
    hasOwn(source, "storeUrl") ||
    hasOwn(source, "rawgUrl")
  );
}

/**
 * Normalizes the camelCase contract returned by `gamesApiClient.js`.
 * Accepts a couple of defensive aliases so an upstream rename cannot
 * break manual tests.
 *
 * @param {Record<string, unknown>} source
 * @param {{ requireTitle: boolean }} options
 */
function buildRawgMetadata(source, options) {
  const rawgId = toPositiveInteger(source.id ?? source.rawgId);
  if (rawgId === null) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador de RAWG no es válido."
    );
  }

  const title = cleanText(source.title ?? source.name, MAX_TITLE);
  if (options.requireTitle && title === "") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El juego de RAWG no tiene título."
    );
  }

  const releaseDate = normalizeReleaseDate(
    source.releaseDate ?? source.released
  );
  const releaseYear =
    normalizeOptionalInteger(
      source.releaseYear,
      MIN_RELEASE_YEAR,
      MAX_RELEASE_YEAR,
      "El año de estreno no es válido."
    ) ?? releaseYearFrom(releaseDate);

  const coverUrl = cleanUrlOrNull(
    source.coverUrl ?? source.backgroundImage
  );
  const backgroundUrl =
    cleanUrlOrNull(source.backgroundUrl) ?? coverUrl;

  const metadata = {
    rawgId,
    title,
    coverUrl,
    backgroundUrl,
    releaseDate,
    releaseYear,
    platforms: normalizeStringList(
      source.platformNames ?? source.platforms,
      MAX_PLATFORMS,
      MAX_PLATFORM_NAME
    ),
    developers: normalizeStringList(
      source.developers,
      MAX_PEOPLE,
      MAX_PEOPLE_NAME
    ),
    publishers: normalizeStringList(
      source.publishers,
      MAX_PEOPLE,
      MAX_PEOPLE_NAME
    ),
    genres: normalizeStringList(
      source.genreNames ?? source.genres,
      MAX_GENRES,
      MAX_GENRE_NAME
    ),
    rawgTags: normalizeStringList(
      source.rawgTags,
      MAX_RAWG_TAGS,
      MAX_RAWG_TAG
    ),
    overview: cleanText(source.overview ?? source.descriptionRaw, MAX_OVERVIEW),
    avgPlaytimeHours: normalizeOptionalNumber(
      source.avgPlaytimeHours ?? source.playtime,
      0,
      null,
      "La duración media no es válida."
    ),
    metacritic: normalizeOptionalNumber(
      source.metacritic,
      0,
      100,
      "La nota de Metacritic no es válida."
    ),
    rawgRating: normalizeOptionalNumber(
      source.rating,
      0,
      5,
      "La nota de RAWG no es válida."
    ),
    rawgRatingCount: normalizeOptionalInteger(
      source.ratingCount ?? source.ratingsCount,
      0,
      Number.MAX_SAFE_INTEGER,
      "El número de valoraciones de RAWG no es válido."
    ),
    storeUrl: cleanUrlOrNull(source.storeUrl),
    rawgUrl: cleanUrlOrNull(source.rawgUrl),
  };

  if (title !== "") metadata.titleNormalized = normalizeGameTitle(title);

  return metadata;
}

function normalizeOptionalNumber(value, min, max, message) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;

  const parsed =
    typeof value === "number" ? value : Number(String(value).trim());
  if (
    !Number.isFinite(parsed) ||
    parsed < min ||
    (max !== null && parsed > max)
  ) {
    throw new GamesRepositoryError("VALIDATION", message);
  }
  return parsed;
}

/**
 * New document for a RAWG catalog add (DB-G01, AC-G07).
 *
 * @param {Record<string, unknown>} source
 */
function buildRawgGameDoc(source) {
  const metadata = buildRawgMetadata(source, { requireTitle: true });
  const hasDetail = hasDetailFields(source);

  return {
    source: "rawg",
    steamAppId: null,
    ...metadata,
    platform: null,
    store: null,
    dlcCount: 0,
    ownedDlcCount: 0,
    dlcsSyncedAt: null,
    status: "backlog",
    owned: false,
    playtimeMinutes: 0,
    completionCount: 0,
    startedAt: null,
    completedAt: null,
    lastPlayedAt: null,
    isFavorite: false,
    userRating: null,
    userReview: null,
    tags: [],
    hasSpoilers: false,
    collectionIds: [],
    detailCachedAt: hasDetail ? serverTimestamp() : null,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Metadata-only patch for an existing RAWG doc. Personal fields are
 * never included (DB-G04, AC-G07, AC-G11).
 *
 * @param {Record<string, unknown>} source
 */
function buildRawgMetadataPatch(source) {
  const metadata = buildRawgMetadata(source, { requireTitle: false });
  const hasDetail = hasDetailFields(source);
  const patch = {};

  for (const field of RAWG_METADATA_FIELDS) {
    if (!hasDetail && RAWG_DETAIL_ONLY_FIELDS.includes(field)) continue;
    if (!hasOwn(metadata, field)) continue;
    const value = metadata[field];
    if (field === "title" && value === "") continue;
    if (field === "titleNormalized" && value === "") continue;
    patch[field] = value;
  }

  if (hasDetail) {
    patch.detailCachedAt = serverTimestamp();
  }

  return patch;
}

/** Detail-only metadata patch for `ensureDetailCached` (ALG-G06). */
function buildDetailPatch(detail) {
  const patch = buildRawgMetadataPatch(detail);
  patch.detailCachedAt = serverTimestamp();
  return patch;
}

// -------------------------------------------------------------
// Manual document builders (DB-G01, DB-G02, AC-G08, AC-G23)
// -------------------------------------------------------------

function buildManualGameDoc(input) {
  const title = requireTitle(input.title);
  const releaseDate = normalizeReleaseDate(input.releaseDate);
  const releaseYear =
    normalizeOptionalInteger(
      input.year ?? input.releaseYear,
      MIN_RELEASE_YEAR,
      MAX_RELEASE_YEAR,
      "El año de estreno no es válido."
    ) ?? releaseYearFrom(releaseDate);

  const status =
    hasOwn(input, "status") &&
    input.status !== null &&
    input.status !== undefined &&
    input.status !== ""
      ? normalizeGameStatus(input.status)
      : "backlog";

  const platform = normalizePlatform(input.platform);
  const store = normalizeStore(input.store);
  const platforms = hasOwn(input, "platforms")
    ? normalizeStringList(input.platforms, MAX_PLATFORMS, MAX_PLATFORM_NAME)
    : platform === null
      ? []
      : [platform];

  const owned = hasOwn(input, "owned")
    ? normalizeBoolean(input.owned, "El valor de propiedad no es válido.")
    : false;

  let userRating = null;
  if (hasOwn(input, "userRating")) {
    try {
      userRating = parseUserRating(input.userRating);
    } catch (error) {
      throw new GamesRepositoryError(
        "VALIDATION",
        "Introduce una nota entre 0 y 10, en medios puntos.",
        { cause: error }
      );
    }
  }

  return {
    source: "manual",
    rawgId: null,
    steamAppId: null,
    title,
    titleNormalized: normalizeGameTitle(title),
    coverUrl: null,
    backgroundUrl: null,
    releaseDate,
    releaseYear,
    platforms,
    platform,
    developers: normalizeStringList(
      input.developers,
      MAX_PEOPLE,
      MAX_PEOPLE_NAME
    ),
    publishers: normalizeStringList(
      input.publishers,
      MAX_PEOPLE,
      MAX_PEOPLE_NAME
    ),
    genres: normalizeStringList(input.genres, MAX_GENRES, MAX_GENRE_NAME),
    rawgTags: [],
    overview:
      normalizeOptionalText(
        input.overview,
        MAX_OVERVIEW,
        `La sinopsis no puede superar los ${MAX_OVERVIEW} caracteres.`
      ) ?? "",
    avgPlaytimeHours: null,
    metacritic: null,
    rawgRating: null,
    rawgRatingCount: null,
    storeUrl: null,
    rawgUrl: null,
    store,
    dlcCount: 0,
    ownedDlcCount: 0,
    dlcsSyncedAt: null,
    status,
    owned,
    playtimeMinutes: normalizeOptionalInteger(
      input.playtimeMinutes,
      0,
      MAX_PLAYTIME_MINUTES,
      "Las horas jugadas no son válidas."
    ) ?? 0,
    completionCount: 0,
    startedAt: null,
    completedAt: null,
    lastPlayedAt: null,
    isFavorite: false,
    userRating,
    userReview: normalizeOptionalText(
      input.userReview,
      MAX_REVIEW,
      `La reseña no puede superar los ${MAX_REVIEW} caracteres.`
    ),
    tags: hasOwn(input, "tags") ? normalizeTags(input.tags) : [],
    hasSpoilers:
      hasOwn(input, "hasSpoilers") &&
      normalizeBoolean(
        input.hasSpoilers,
        "El aviso de spoilers no es válido."
      ),
    collectionIds: hasOwn(input, "collectionIds")
      ? normalizeCollectionIds(input.collectionIds)
      : [],
    detailCachedAt: null,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildManualDlcDoc(input) {
  const title = requireTitle(
    input.title,
    "El título del DLC es obligatorio."
  );

  let userRating = null;
  if (hasOwn(input, "userRating")) {
    try {
      userRating = parseUserRating(input.userRating);
    } catch (error) {
      throw new GamesRepositoryError(
        "VALIDATION",
        "Introduce una nota entre 0 y 10, en medios puntos.",
        { cause: error }
      );
    }
  }

  const reviewSource = hasOwn(input, "userReview")
    ? input.userReview
    : input.notes;

  return {
    title,
    releaseDate: normalizeReleaseDate(input.releaseDate),
    coverUrl: null,
    steamAppId: null,
    rawgId: null,
    owned: false,
    status: "pending",
    isFavorite: false,
    userRating,
    userReview:
      normalizeOptionalText(
        reviewSource,
        MAX_REVIEW,
        `El comentario no puede superar los ${MAX_REVIEW} caracteres.`
      ) ?? "",
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildAdditionDlcDoc(addition) {
  const rawgId = toPositiveInteger(addition.id);
  if (rawgId === null) return null;

  return {
    title:
      cleanText(addition.title ?? addition.name, MAX_TITLE) || "DLC",
    releaseDate: normalizeReleaseDate(addition.releaseDate),
    coverUrl: cleanUrlOrNull(addition.coverUrl),
    steamAppId: null,
    rawgId,
    owned: false,
    status: "pending",
    isFavorite: false,
    userRating: null,
    userReview: "",
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

// -------------------------------------------------------------
// Steam library sync (ALG-G04, DB-G04, AC-G10, AC-G11)
// -------------------------------------------------------------

function snapshotItemId(item) {
  if (!isPlainObject(item)) return null;
  const id = item.id ?? item.gameId;
  return typeof id === "string" && id.trim() !== "" ? id.trim() : null;
}

function buildSteamGameDoc(ownedGame) {
  const steamAppId = toPositiveInteger(ownedGame.steamAppId);
  if (steamAppId === null) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador de Steam no es válido."
    );
  }

  const title = cleanText(ownedGame.name ?? ownedGame.title, MAX_TITLE);
  const lastPlayedMillis = steamMillis(ownedGame.lastPlayedAt);

  return {
    source: "steam",
    rawgId: null,
    steamAppId,
    title,
    titleNormalized: normalizeGameTitle(title),
    coverUrl: steamHeaderUrl(steamAppId),
    backgroundUrl: null,
    releaseDate: null,
    releaseYear: null,
    platforms: [],
    platform: "Steam",
    developers: [],
    publishers: [],
    genres: [],
    rawgTags: [],
    overview: "",
    avgPlaytimeHours: null,
    metacritic: null,
    rawgRating: null,
    rawgRatingCount: null,
    storeUrl: steamStoreUrl(steamAppId),
    rawgUrl: null,
    store: "Steam",
    dlcCount: 0,
    ownedDlcCount: 0,
    dlcsSyncedAt: null,
    status: "backlog",
    owned: true,
    playtimeMinutes: normalizeOptionalInteger(
      ownedGame.playtimeMinutes,
      0,
      MAX_PLAYTIME_MINUTES,
      "Las horas jugadas no son válidas."
    ) ?? 0,
    completionCount: 0,
    startedAt: null,
    completedAt: null,
    lastPlayedAt:
      lastPlayedMillis === null
        ? null
        : millisToTimestamp(lastPlayedMillis),
    isFavorite: false,
    userRating: null,
    userReview: null,
    tags: [],
    hasSpoilers: false,
    collectionIds: [],
    detailCachedAt: null,
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildSteamMergePatch(match, ownedGame, steamAppId) {
  const current = normalizeGameDoc(match);
  const patch = buildBackfillPatch(match);

  const nextPlaytime = Math.max(
    current.playtimeMinutes,
    normalizeOptionalInteger(
      ownedGame.playtimeMinutes,
      0,
      MAX_PLAYTIME_MINUTES,
      "Las horas jugadas no son válidas."
    ) ?? 0
  );

  patch.owned = true;
  patch.steamAppId = steamAppId;
  patch.playtimeMinutes = nextPlaytime;

  if (typeof current.platform !== "string" || current.platform.trim() === "") {
    patch.platform = "Steam";
  }
  if (typeof current.store !== "string" || current.store.trim() === "") {
    patch.store = "Steam";
  }

  const currentMillis = timestampToMillis(current.lastPlayedAt);
  const incomingMillis = steamMillis(ownedGame.lastPlayedAt);

  if (
    incomingMillis !== null &&
    (currentMillis === null || incomingMillis > currentMillis)
  ) {
    patch.lastPlayedAt = millisToTimestamp(incomingMillis);
  }

  patch.updatedAt = serverTimestamp();
  return patch;
}

/**
 * Locates the owned Steam entry that corresponds to a stored game
 * (ALG-SP01, AC-SP4): `steamAppId` first, then `titleNormalized`.
 * An empty or missing title never produces a title match.
 *
 * @param {Record<string, unknown>} game Stored game data.
 * @param {Array<Record<string, unknown>>} ownedGames `/owned` entries.
 * @returns {Record<string, unknown>|null}
 */
function findOwnedSteamMatch(game, ownedGames) {
  const entries = Array.isArray(ownedGames) ? ownedGames : [];
  if (!isPlainObject(game)) return null;

  const steamAppId = toPositiveInteger(game.steamAppId);
  if (steamAppId !== null) {
    const byAppId = entries.find(
      (entry) =>
        isPlainObject(entry) &&
        toPositiveInteger(entry.steamAppId) === steamAppId
    );
    if (byAppId !== undefined) return byAppId;
  }

  const ownTitle =
    typeof game.titleNormalized === "string" &&
    game.titleNormalized.trim() !== ""
      ? game.titleNormalized
      : game.title;
  const titleKey = normalizeGameTitle(ownTitle);
  if (titleKey === "") return null;

  const byTitle = entries.find(
    (entry) =>
      isPlainObject(entry) &&
      normalizeGameTitle(entry.name ?? entry.title ?? "") === titleKey
  );
  return byTitle === undefined ? null : byTitle;
}

// -------------------------------------------------------------
// Queries (DB-G05, ALG-G02, D-G10)
// -------------------------------------------------------------

/**
 * @typedef {Object} GameFilters
 * @property {"backlog"|"playing"|"completed"|"dropped"|"wishlist"|"favorites"|"all"|""} [status]
 * @property {boolean} [favorite]
 * @property {string} [genre]
 * @property {string} [genreId]
 * @property {string} [collection]
 * @property {string} [collectionId]
 */

function buildGamesQuery(uid, filters) {
  const input = filters ?? {};
  if (!isPlainObject(input)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Los filtros de la biblioteca no son válidos."
    );
  }

  if (
    input.favorite !== undefined &&
    input.favorite !== null &&
    typeof input.favorite !== "boolean"
  ) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El filtro de favoritos no es válido."
    );
  }

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "";
  const wantsFavorite =
    input.favorite === true || rawStatus === "favorites";
  const wantsStatus =
    rawStatus !== "" && rawStatus !== "all" && rawStatus !== "favorites";

  if (wantsStatus && wantsFavorite) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "No se pueden combinar el filtro de estado y el de favoritos."
    );
  }

  const constraints = [];

  if (wantsStatus) {
    constraints.push(where("status", "==", normalizeGameStatus(rawStatus)));
  } else if (wantsFavorite) {
    constraints.push(where("isFavorite", "==", true));
  }

  const genre = input.genre ?? input.genreId;
  if (genre !== undefined && genre !== null && genre !== "") {
    if (typeof genre !== "string" || genre.trim() === "") {
      throw new GamesRepositoryError(
        "VALIDATION",
        "El filtro de género no es válido."
      );
    }
    constraints.push(where("genres", "array-contains", genre.trim()));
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

  return query(gamesCollectionRef(uid), ...constraints);
}

function defaultSnapshotError(error) {
  console.error("No se pudo cargar la biblioteca de videojuegos.", error);
}

// -------------------------------------------------------------
// Reads
// -------------------------------------------------------------

/**
 * Reads a game from the library. Never calls RAWG (REQ-G04).
 *
 * @param {string} gameId
 * @returns {Promise<ReturnType<typeof normalizeGame>|null>}
 */
export async function getGame(gameId) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const snapshot = await getDoc(gameRef(uid, id));
  return snapshot.exists()
    ? normalizeGame(id, snapshot.data() || {})
    : null;
}

/**
 * Lists the library applying only server filters (DB-G05).
 *
 * @param {GameFilters} [filters]
 * @returns {Promise<Array<ReturnType<typeof normalizeGame>>>}
 */
export async function listGames(filters = {}) {
  const uid = requireSession();
  const snapshot = await getDocs(buildGamesQuery(uid, filters));
  return snapshot.docs.map((item) =>
    normalizeGame(item.id, item.data() || {})
  );
}

/**
 * Real-time subscription. Accepts `subscribeGames(filters, onData, onError)`
 * or `subscribeGames(onData, onError)`.
 *
 * @param {GameFilters|((games: Array<ReturnType<typeof normalizeGame>>) => void)} filters
 * @param {Function} [onData]
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeGames(filters = {}, onData, onError) {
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
    throw new GamesRepositoryError(
      "VALIDATION",
      "Falta el callback de la biblioteca."
    );
  }
  if (activeOnError !== undefined && typeof activeOnError !== "function") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    buildGamesQuery(uid, activeFilters),
    (snapshot) => {
      activeOnData(
        snapshot.docs.map((item) =>
          normalizeGame(item.id, item.data() || {})
        )
      );
    },
    activeOnError || defaultSnapshotError
  );
}

/**
 * Subscription to a single game; emits `null` when deleted.
 *
 * @param {string} gameId
 * @param {(game: ReturnType<typeof normalizeGame>|null) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeGame(gameId, onData, onError) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  if (typeof onData !== "function") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Falta el callback del juego."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    gameRef(uid, id),
    (snapshot) => {
      onData(
        snapshot.exists()
          ? normalizeGame(id, snapshot.data() || {})
          : null
      );
    },
    onError || defaultSnapshotError
  );
}

// -------------------------------------------------------------
// Adds (DB-G04, AC-G07, AC-G08)
// -------------------------------------------------------------

/**
 * RAWG catalog upsert by `String(rawgId)`. If the document already
 * exists its personal fields are preserved; only metadata is refreshed
 * and missing legacy fields are backfilled (DB-G04, AC-G07, AC-G11).
 *
 * @param {Record<string, unknown>} rawgGame Summary or detail from gamesApiClient.
 * @returns {Promise<string>} Document id.
 */
export async function addFromRawg(rawgGame) {
  const uid = requireSession();
  const source = requireObject(
    rawgGame,
    "Los datos del juego de RAWG no son válidos."
  );
  const rawgId = toPositiveInteger(source.id ?? source.rawgId);
  if (rawgId === null) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El identificador de RAWG no es válido."
    );
  }

  const ref = gameRef(uid, String(rawgId));

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      transaction.set(ref, buildRawgGameDoc(source));
      return ref.id;
    }

    const data = snapshot.data() || {};
    const patch = {
      ...buildBackfillPatch(data),
      ...buildRawgMetadataPatch(source),
      updatedAt: serverTimestamp(),
    };
    transaction.update(ref, patch);
    return ref.id;
  });
}

/**
 * Manual add with an auto id and zero network calls (DB-G04, AC-G08).
 *
 * @param {{
 *   title: string,
 *   year?: number|null,
 *   releaseYear?: number|null,
 *   releaseDate?: string|null,
 *   platform?: string|null,
 *   store?: string|null,
 *   status?: string|null,
 *   owned?: boolean,
 *   overview?: string|null,
 *   genres?: string[],
 *   tags?: string[],
 *   collectionIds?: string[],
 *   userRating?: number|string|null,
 *   userReview?: string|null,
 *   hasSpoilers?: boolean,
 *   playtimeMinutes?: number|null
 * }} input
 * @returns {Promise<string>} Created document id.
 */
export async function addManual(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos del juego manual no son válidos."
  );
  const data = buildManualGameDoc(payload);
  const ref = await addDoc(gamesCollectionRef(uid), data);
  return ref.id;
}

// -------------------------------------------------------------
// Game mutations (ALG-G03, DB-G04, D-G13)
// -------------------------------------------------------------

/**
 * Runs an atomic mutation on a game and persists the ALG-G11 backfill
 * in the same write (DB-G04, AC-G37).
 *
 * @param {string} gameId
 * @param {(data: Record<string, unknown>) => Record<string, unknown>|null} mutate
 * @returns {Promise<string>}
 */
async function transactGame(gameId, mutate) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const ref = gameRef(uid, id);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      throw new GamesRepositoryError(
        "NOT_FOUND",
        "El juego ya no existe en tu biblioteca."
      );
    }

    const data = snapshot.data() || {};
    const changes = mutate(data) ?? {};
    const backfill = buildBackfillPatch(data);

    // A true no-op (e.g. «+1 partida» at the 1000 cap) must not rewrite
    // the document, unless the ALG-G11 backfill still has work to do.
    if (Object.keys(changes).length === 0 && Object.keys(backfill).length === 0) {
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
 * Status change using the pure ALG-G03 planner (AC-G15).
 *
 * @param {string} gameId
 * @param {"backlog"|"playing"|"completed"|"dropped"|"wishlist"} status
 * @returns {Promise<string>}
 */
export async function setStatus(gameId, status) {
  const nextStatus = normalizeGameStatus(status);

  return transactGame(gameId, (data) =>
    planStatusChange(data, nextStatus, Timestamp.now())
  );
}

/**
 * «+1 partida» using the pure ALG-G03 planner (AC-G15).
 *
 * @param {string} gameId
 * @returns {Promise<string>}
 */
export async function incrementCompletion(gameId) {
  return transactGame(gameId, (data) =>
    planIncrementCompletion(data, Timestamp.now())
  );
}

/**
 * «−1 partida» using the pure ALG-G03 planner (AC-G15).
 *
 * @param {string} gameId
 * @returns {Promise<string>}
 */
export async function decrementCompletion(gameId) {
  return transactGame(gameId, (data) => planDecrementCompletion(data));
}

/**
 * Immediate favorite toggle (D-G13).
 *
 * @param {string} gameId
 * @param {boolean} isFavorite
 * @returns {Promise<string>}
 */
export async function setFavorite(gameId, isFavorite) {
  const favorite = normalizeBoolean(
    isFavorite,
    "El valor de favorito no es válido."
  );
  return transactGame(gameId, () => ({ isFavorite: favorite }));
}

/**
 * Immediate ownership toggle (D-G13, REQ-G06).
 *
 * @param {string} gameId
 * @param {boolean} owned
 * @returns {Promise<string>}
 */
export async function setOwned(gameId, owned) {
  const value = normalizeBoolean(
    owned,
    "El valor de propiedad no es válido."
  );
  return transactGame(gameId, () => ({ owned: value }));
}

/**
 * Sets or clears the main platform (DB-G01, REQ-G06).
 *
 * @param {string} gameId
 * @param {string|null} platform
 * @returns {Promise<string>}
 */
export async function setPlatform(gameId, platform) {
  const value = normalizePlatform(platform);
  return transactGame(gameId, () => ({ platform: value }));
}

/**
 * Sets or clears the storefront (DB-G01, REQ-G06).
 *
 * @param {string} gameId
 * @param {string|null} store
 * @returns {Promise<string>}
 */
export async function setStore(gameId, store) {
  const value = normalizeStore(store);
  return transactGame(gameId, () => ({ store: value }));
}

/**
 * Editable playtime in hours (ALG-G03, AC-G16). Accepts comma decimals.
 *
 * @param {string} gameId
 * @param {number|string} hours
 * @returns {Promise<string>}
 */
export async function setPlaytime(gameId, hours) {
  let minutes;
  try {
    minutes = parsePlaytimeHours(hours);
  } catch (error) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Introduce las horas jugadas, en positivo (admite decimales).",
      { cause: error }
    );
  }

  return transactGame(gameId, () => ({ playtimeMinutes: minutes }));
}

/**
 * Saves the personal block behind the «Guardar» button (D-G13):
 * rating, review, tags and spoilers. Accepts, optionally, the external
 * cover `posterUrl` (REQ-CX04, D-CX03).
 *
 * @param {string} gameId
 * @param {{ userRating?: number|string|null, userReview?: string|null, tags?: string[], hasSpoilers?: boolean, posterUrl?: string|null }} fields
 * @returns {Promise<string>}
 */
export async function updatePersonal(gameId, fields) {
  const input = requireObject(fields, "No hay cambios que guardar.");
  const patch = {};

  if (hasOwn(input, "userRating")) {
    try {
      patch.userRating = parseUserRating(input.userRating);
    } catch (error) {
      throw new GamesRepositoryError(
        "VALIDATION",
        "Introduce una nota entre 0 y 10, en medios puntos.",
        { cause: error }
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
  // Portada externa opcional (REQ-CX04, D-CX03): solo si la clave existe,
  // para no sobrescribir la guardada desde formularios que no la envían.
  if (hasOwn(input, "posterUrl")) {
    patch.posterUrl = normalizePosterUrl(input.posterUrl);
  }

  if (Object.keys(patch).length === 0) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  return transactGame(gameId, () => patch);
}

/**
 * Assigns the complete set of collections of a game (DB-G01, AC-G19).
 *
 * @param {string} gameId
 * @param {string[]} collectionIds
 * @returns {Promise<string>}
 */
export async function setCollections(gameId, collectionIds) {
  const ids = normalizeCollectionIds(collectionIds);
  return transactGame(gameId, () => ({ collectionIds: ids }));
}

/**
 * Detail cache (ALG-G06, AC-G31).
 *
 * - Fresh `detailCachedAt` (<30 days) means no network.
 * - `force:true` («Actualizar datos») refreshes exactly once.
 * - Manual games (`source:"manual"` or `rawgId:null`) never use network.
 * - A failed refresh propagates the client error without writing.
 *
 * @param {string} gameId
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ game: ReturnType<typeof normalizeGame>, fromCache: boolean, refreshed: boolean }>}
 */
export async function ensureDetailCached(gameId, options = {}) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const force = Boolean(options && options.force === true);

  const ref = gameRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El juego ya no existe en tu biblioteca."
    );
  }

  const data = snapshot.data() || {};
  const game = normalizeGame(id, data);

  if (game.source === "manual" || game.rawgId === null) {
    return { game, fromCache: false, refreshed: false };
  }

  if (!force && isDetailCacheFresh(game.detailCachedAt)) {
    return { game, fromCache: true, refreshed: false };
  }

  const detail = await fetchRawgGameDetail(game.rawgId);
  const patch = buildDetailPatch(detail);

  await updateDoc(ref, {
    ...buildBackfillPatch(data),
    ...patch,
    updatedAt: serverTimestamp(),
  });

  const detailCachedAt = Timestamp.now();

  return {
    game: normalizeGame(id, { ...data, ...patch, detailCachedAt }),
    fromCache: false,
    refreshed: true,
  };
}

/**
 * Deletes a game and cascades its `dlcs` in batches of at most 400
 * operations per commit (DB-G04, AC-G34).
 *
 * @param {string} gameId
 * @returns {Promise<string>}
 */
export async function deleteGame(gameId) {
  const uid = requireSession();
  const id = requireGameId(gameId);

  const dlcs = await getDocs(dlcsCollectionRef(uid, id));
  const operations = dlcs.docs.map((item) => ({
    type: "delete",
    ref: item.ref,
  }));

  await commitOperations(operations, DELETE_BATCH_SIZE, [
    { type: "delete", ref: gameRef(uid, id) },
  ]);

  return id;
}

// -------------------------------------------------------------
// Steam sync (ALG-G04, DB-G04, AC-G10, AC-G11)
// -------------------------------------------------------------

/**
 * Imports the owned Steam library, deduplicating against the loaded
 * snapshot and merging playtime/last-played with `max`. Writes at most
 * 400 operations per batch.
 *
 * @param {string} steamId SteamID64.
 * @param {Array<Record<string, unknown>>} [snapshot] Loaded library.
 * @returns {Promise<{ created: number, updated: number, duplicates: number, failed: number }>}
 */
export async function syncSteamLibrary(steamId, snapshot = []) {
  const uid = requireSession();

  if (!Array.isArray(snapshot)) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "La biblioteca no está cargada."
    );
  }

  const validSteamId = validateSteamId(steamId);
  const owned = await fetchOwnedSteamGames(validSteamId);
  const items = Array.isArray(owned?.games) ? owned.games : [];

  const operations = [];
  const processedIds = new Set();
  let created = 0;
  let updated = 0;
  let duplicates = 0;
  let failed = 0;

  for (const item of items) {
    if (!isPlainObject(item)) {
      failed += 1;
      continue;
    }

    const steamAppId = toPositiveInteger(item.steamAppId);
    if (steamAppId === null) {
      failed += 1;
      continue;
    }

    const candidate = {
      steamAppId,
      rawgId: toPositiveInteger(item.rawgId),
      title: item.name ?? item.title ?? "",
      titleNormalized: normalizeGameTitle(item.name ?? item.title ?? ""),
    };
    const newId = `steam-${steamAppId}`;

    const match =
      findDuplicateGame(snapshot, candidate) ??
      snapshot.find((entry) => snapshotItemId(entry) === newId) ??
      null;

    if (match !== null) {
      const targetId = snapshotItemId(match);
      if (targetId === null) {
        failed += 1;
        continue;
      }
      if (processedIds.has(targetId)) {
        duplicates += 1;
        continue;
      }
      processedIds.add(targetId);

      operations.push({
        type: "update",
        ref: gameRef(uid, targetId),
        patch: buildSteamMergePatch(match, item, steamAppId),
      });
      updated += 1;
      continue;
    }

    if (processedIds.has(newId)) {
      duplicates += 1;
      continue;
    }
    processedIds.add(newId);

    operations.push({
      type: "set",
      ref: gameRef(uid, newId),
      data: buildSteamGameDoc(item),
    });
    created += 1;
  }

  await commitOperations(operations, STEAM_BATCH_SIZE);

  return { created, updated, duplicates, failed };
}

/**
 * Refreshes the Steam playtime of a single game (ALG-SP01, AC-SP4..AC-SP6).
 *
 * Flow: validate the ids, fetch the owned library, load the stored game,
 * locate its owned entry by `steamAppId` or normalized title and merge it
 * with `buildSteamMergePatch` inside the game transaction. A game without a
 * match is left untouched, and personal fields (`status`, `userRating`,
 * `userReview`, `isFavorite`, `collectionIds`) are always preserved.
 *
 * @param {string} gameId Stored game document id.
 * @param {string} steamId SteamID64.
 * @returns {Promise<{ updated: boolean, playtimeMinutes?: number }>}
 */
export async function syncSteamPlaytime(gameId, steamId) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const validSteamId = validateSteamId(steamId);

  const owned = await fetchOwnedSteamGames(validSteamId);
  const items = Array.isArray(owned?.games) ? owned.games : [];

  const snapshot = await getDoc(gameRef(uid, id));
  if (!snapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El juego ya no existe en tu biblioteca."
    );
  }

  // Fast discard before opening the transaction: a stored game without an
  // owned entry has nothing to merge, so it stays untouched and unwritten.
  const data = snapshot.data() || {};
  const match = findOwnedSteamMatch(data, items);
  if (match === null) return { updated: false };
  if (toPositiveInteger(match.steamAppId) === null) return { updated: false };

  let playtimeMinutes;

  // The patch is built inside the mutate callback (DB-G04) so the merge-max
  // reads the document as it is at write time. Building it from the snapshot
  // read above would let a concurrent write be overwritten by a stale value.
  await transactGame(id, (freshData) => {
    const freshMatch = findOwnedSteamMatch(freshData, items);
    // Identity changed under us: no patch, so nothing is overwritten. Only a
    // pending ALG-G11 backfill may still be persisted by transactGame.
    if (freshMatch === null) return null;

    const freshAppId = toPositiveInteger(freshMatch.steamAppId);
    if (freshAppId === null) return null;

    const patch = buildSteamMergePatch(freshData, freshMatch, freshAppId);
    playtimeMinutes = patch.playtimeMinutes;
    return patch;
  });

  if (playtimeMinutes === undefined) return { updated: false };

  return { updated: true, playtimeMinutes };
}

// -------------------------------------------------------------
// DLC reads (DB-G02)
// -------------------------------------------------------------

/**
 * Lists the DLC documents of a game.
 *
 * @param {string} gameId
 * @returns {Promise<Array<ReturnType<typeof normalizeDlc>>>}
 */
export async function listDlcs(gameId) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const snapshot = await getDocs(dlcsCollectionRef(uid, id));

  return sortDlcs(
    snapshot.docs.map((item) => normalizeDlc(item.id, item.data() || {}))
  );
}

/**
 * Real-time subscription to the DLCs of a game.
 *
 * @param {string} gameId
 * @param {(dlcs: Array<ReturnType<typeof normalizeDlc>>) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeDlcs(gameId, onData, onError) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  if (typeof onData !== "function") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Falta el callback de DLCs."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "El callback de error no es válido."
    );
  }

  return onSnapshot(
    dlcsCollectionRef(uid, id),
    (snapshot) => {
      onData(
        sortDlcs(
          snapshot.docs.map((item) =>
            normalizeDlc(item.id, item.data() || {})
          )
        )
      );
    },
    onError || defaultSnapshotError
  );
}

// -------------------------------------------------------------
// DLC import (ALG-G08, AC-G20, NFR-G06)
// -------------------------------------------------------------

function collectOwnedDlcCount(entries) {
  let owned = 0;
  for (const entry of entries) {
    const data = entry.data ?? entry;
    if (data.owned === true) owned += 1;
  }
  return owned;
}

/**
 * Resolves the RAWG id of a game by title (ALG-DR01, API-DR01). The
 * best candidate is the first result whose normalized title equals the
 * normalized query; otherwise a single unambiguous result is used.
 * Returns `null` when the search yields no usable candidate.
 *
 * @param {string} title
 * @returns {Promise<{ rawgId: number, rawgUrl: string|null }|null>}
 */
async function resolveRawgCandidateByTitle(title) {
  const page = await searchRawgGames(title);
  const results = Array.isArray(page?.results) ? page.results : [];

  const titleKey = normalizeGameTitle(title);
  const exact = results.find(
    (item) =>
      isPlainObject(item) &&
      normalizeGameTitle(item.name ?? item.title ?? "") === titleKey
  );
  const candidate =
    exact ??
    (results.length === 1 && isPlainObject(results[0]) ? results[0] : null);
  if (candidate === null) return null;

  const rawgId = toPositiveInteger(candidate.id);
  if (rawgId === null) return null;

  return { rawgId, rawgUrl: cleanUrlOrNull(candidate.rawgUrl) };
}

/**
 * Imports RAWG additions. With `force:false` it only runs when the
 * subcollection is empty, `dlcsSyncedAt` is unset, RAWG is configured
 * and a usable `rawgId` exists or can be resolved. `dlcsSyncedAt` is
 * written only after a successful response (even an empty one), so a
 * failure leaves the marker unset and allows a retry (ALG-G08, AC-G20).
 *
 * A game with a missing or invalid `rawgId` resolves it by title first
 * (ALG-DR01): the best RAWG match is imported as usual and the resolved
 * `rawgId`/`rawgUrl` are persisted with the parent patch, next to the
 * counters and the ALG-G11 backfill, never touching personal fields
 * (DB-DR01). Without a candidate, or if the search fails, nothing is
 * written at all and the next attempt retries the resolution.
 *
 * @param {string|Record<string, unknown>} gameOrId
 * @param {{ force: boolean }} options
 */
async function importGameAdditions(gameOrId, options) {
  const uid = requireSession();
  const id = resolveGameId(gameOrId);
  const parentRef = gameRef(uid, id);

  const [parentSnapshot, dlcsSnapshot] = await Promise.all([
    getDoc(parentRef),
    getDocs(dlcsCollectionRef(uid, id)),
  ]);

  if (!parentSnapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El juego ya no existe en tu biblioteca."
    );
  }

  const parentData = parentSnapshot.data() || {};
  const existing = dlcsSnapshot.docs.map((item) => ({
    id: item.id,
    ref: item.ref,
    data: item.data() || {},
  }));

  if (!options.force) {
    const marker = parentData.dlcsSyncedAt;
    if (existing.length > 0 || (marker !== null && marker !== undefined)) {
      return {
        dlcs: sortDlcs(
          existing.map((entry) => normalizeDlc(entry.id, entry.data))
        ),
        imported: false,
        added: 0,
      };
    }
  }

  const rawgId = toPositiveInteger(parentData.rawgId);
  const rawgConfigured = isRawgConfigured();

  // ALG-DR01: a game without a valid `rawgId` resolves it by title
  // before touching the additions endpoint. The search needs RAWG
  // configured and a non-empty stored title; otherwise the flow is the
  // previous no-op.
  let effectiveRawgId = rawgId;
  let resolvedPatch = {};

  if (rawgId === null) {
    const title =
      typeof parentData.title === "string" ? parentData.title.trim() : "";

    if (!rawgConfigured || title === "") {
      return {
        dlcs: sortDlcs(
          existing.map((entry) => normalizeDlc(entry.id, entry.data))
        ),
        imported: false,
        added: 0,
      };
    }

    // The search runs before any write: a failure propagates and
    // neither the DLCs nor the parent doc are touched (ALG-DR01).
    const candidate = await resolveRawgCandidateByTitle(title);

    // No candidate means zero writes (no DLCs, no `rawgId` and no
    // `dlcsSyncedAt`), so the next attempt retries the resolution.
    if (candidate === null) {
      return {
        dlcs: sortDlcs(
          existing.map((entry) => normalizeDlc(entry.id, entry.data))
        ),
        imported: false,
        added: 0,
      };
    }

    // The stored `rawgId` is only missing or invalid on this path, so
    // the resolved values never overwrite an existing id (DB-DR01).
    // `rawgUrl` is only written when the candidate provides one.
    effectiveRawgId = candidate.rawgId;
    resolvedPatch = { rawgId: candidate.rawgId };
    if (candidate.rawgUrl !== null) {
      resolvedPatch.rawgUrl = candidate.rawgUrl;
    }
  } else if (!rawgConfigured) {
    return {
      dlcs: sortDlcs(
        existing.map((entry) => normalizeDlc(entry.id, entry.data))
      ),
      imported: false,
      added: 0,
    };
  }

  // The network call happens before any write: a failure propagates
  // and neither the docs nor `dlcsSyncedAt` are touched (AC-G20).
  const additions = await fetchRawgAdditions(effectiveRawgId);
  const results = Array.isArray(additions?.results)
    ? additions.results
    : [];

  const knownIds = new Set(existing.map((entry) => entry.id));
  const knownRawgIds = new Set(
    existing
      .map((entry) => toPositiveInteger(entry.data.rawgId))
      .filter((value) => value !== null)
  );

  const newEntries = [];
  for (const addition of results) {
    const doc = buildAdditionDlcDoc(addition);
    if (doc === null) continue;

    const docId = String(doc.rawgId);
    if (knownIds.has(docId) || knownRawgIds.has(doc.rawgId)) continue;

    knownIds.add(docId);
    knownRawgIds.add(doc.rawgId);
    newEntries.push({
      id: docId,
      ref: dlcRef(uid, id, docId),
      data: doc,
    });
  }

  const allEntries = [...existing, ...newEntries];
  const dlcCount = Math.min(allEntries.length, MAX_DLC_COUNT);
  const ownedDlcCount = Math.min(
    collectOwnedDlcCount(allEntries),
    MAX_DLC_COUNT
  );

  const operations = newEntries.map((entry) => ({
    type: "set",
    ref: entry.ref,
    data: entry.data,
  }));

  const parentPatch = {
    ...buildBackfillPatch(parentData),
    ...resolvedPatch,
    dlcCount,
    ownedDlcCount,
    dlcsSyncedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await commitOperations(operations, DLC_BATCH_SIZE, [
    { type: "update", ref: parentRef, patch: parentPatch },
  ]);

  return {
    dlcs: sortDlcs(
      allEntries.map((entry) => normalizeDlc(entry.id, entry.data))
    ),
    imported: true,
    added: newEntries.length,
  };
}

/**
 * Lazy DLC load used when the detail dialog opens (ALG-G08).
 *
 * @param {string|Record<string, unknown>} gameOrId
 * @returns {Promise<{ dlcs: Array<ReturnType<typeof normalizeDlc>>, imported: boolean, added: number }>}
 */
export async function ensureDlcsLoaded(gameOrId) {
  return importGameAdditions(gameOrId, { force: false });
}

/**
 * Forces a reimport of RAWG additions for the «Buscar expansiones»
 * retry path. Existing documents are never duplicated (AC-G20).
 *
 * @param {string|Record<string, unknown>} gameOrId
 * @returns {Promise<{ dlcs: Array<ReturnType<typeof normalizeDlc>>, imported: boolean, added: number }>}
 */
export async function importAdditions(gameOrId) {
  return importGameAdditions(gameOrId, { force: true });
}

// -------------------------------------------------------------
// DLC mutations (DB-G02, DB-G04, NFR-G06)
// -------------------------------------------------------------

/**
 * Applies a DLC patch and recalculates the parent counters in the same
 * batch (NFR-G06, AC-G21).
 *
 * @param {string} gameId
 * @param {string} dlcId
 * @param {(data: Record<string, unknown>) => Record<string, unknown>|null} mutate
 * @returns {Promise<{ dlcId: string, dlcCount: number, ownedDlcCount: number }>}
 */
async function runDlcMutation(gameId, dlcId, mutate) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const targetId = requireDlcId(dlcId);
  const parentRef = gameRef(uid, id);

  const [parentSnapshot, dlcsSnapshot] = await Promise.all([
    getDoc(parentRef),
    getDocs(dlcsCollectionRef(uid, id)),
  ]);

  if (!parentSnapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El juego ya no existe en tu biblioteca."
    );
  }

  const target = dlcsSnapshot.docs.find((item) => item.id === targetId);
  if (target === undefined) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El DLC ya no existe."
    );
  }

  const parentData = parentSnapshot.data() || {};
  const targetData = target.data() || {};
  const patch = mutate(targetData);

  if (patch === null) {
    return {
      dlcId: targetId,
      dlcCount: dlcsSnapshot.size,
      ownedDlcCount: collectOwnedDlcCount(
        dlcsSnapshot.docs.map((item) => ({
          data: item.data() || {},
        }))
      ),
    };
  }

  const nextEntries = dlcsSnapshot.docs.map((item) => ({
    id: item.id,
    data:
      item.id === targetId
        ? { ...(item.data() || {}), ...patch }
        : item.data() || {},
  }));

  const dlcCount = Math.min(nextEntries.length, MAX_DLC_COUNT);
  const ownedDlcCount = Math.min(
    collectOwnedDlcCount(nextEntries),
    MAX_DLC_COUNT
  );

  await commitOperations(
    [
      {
        type: "update",
        ref: target.ref,
        patch: { ...patch, updatedAt: serverTimestamp() },
      },
    ],
    DLC_BATCH_SIZE,
    [
      {
        type: "update",
        ref: parentRef,
        patch: {
          ...buildBackfillPatch(parentData),
          dlcCount,
          ownedDlcCount,
          updatedAt: serverTimestamp(),
        },
      },
    ]
  );

  return { dlcId: targetId, dlcCount, ownedDlcCount };
}

/**
 * Adds a manual DLC in the same batch as the parent counter update
 * (DB-G02, DB-G04, AC-G23).
 *
 * @param {string} gameId
 * @param {{ title: string, releaseDate?: string|null, notes?: string|null, userReview?: string|null, userRating?: number|string|null }} input
 * @returns {Promise<string>} Created DLC id.
 */
export async function addDlcManual(gameId, input) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const payload = requireObject(
    input,
    "Los datos del DLC no son válidos."
  );
  const data = buildManualDlcDoc(payload);
  const parentRef = gameRef(uid, id);

  const [parentSnapshot, dlcsSnapshot] = await Promise.all([
    getDoc(parentRef),
    getDocs(dlcsCollectionRef(uid, id)),
  ]);

  if (!parentSnapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El juego ya no existe en tu biblioteca."
    );
  }

  const parentData = parentSnapshot.data() || {};
  const dlcId = generateAutoId();
  const newRef = dlcRef(uid, id, dlcId);

  const ownedDlcCount = Math.min(
    collectOwnedDlcCount(dlcsSnapshot.docs.map((item) => ({
      data: item.data() || {},
    }))) + (data.owned === true ? 1 : 0),
    MAX_DLC_COUNT
  );

  await commitOperations(
    [{ type: "set", ref: newRef, data }],
    DLC_BATCH_SIZE,
    [
      {
        type: "update",
        ref: parentRef,
        patch: {
          ...buildBackfillPatch(parentData),
          dlcCount: Math.min(dlcsSnapshot.size + 1, MAX_DLC_COUNT),
          ownedDlcCount,
          updatedAt: serverTimestamp(),
        },
      },
    ]
  );

  return dlcId;
}

/**
 * Toggles the DLC «Lo tengo» switch (AC-G21).
 *
 * @param {string} gameId
 * @param {string} dlcId
 * @param {boolean} owned
 */
export async function setDlcOwned(gameId, dlcId, owned) {
  const value = normalizeBoolean(
    owned,
    "El valor de propiedad no es válido."
  );
  return runDlcMutation(gameId, dlcId, () => ({ owned: value }));
}

/**
 * Changes the DLC status (AC-G24).
 *
 * @param {string} gameId
 * @param {string} dlcId
 * @param {"pending"|"playing"|"completed"|"skipped"} status
 */
export async function setDlcStatus(gameId, dlcId, status) {
  const value = normalizeDlcStatus(status);
  return runDlcMutation(gameId, dlcId, () => ({ status: value }));
}

/**
 * Toggles DLC favorite.
 *
 * @param {string} gameId
 * @param {string} dlcId
 * @param {boolean} isFavorite
 */
export async function setDlcFavorite(gameId, dlcId, isFavorite) {
  const value = normalizeBoolean(
    isFavorite,
    "El valor de favorito no es válido."
  );
  return runDlcMutation(gameId, dlcId, () => ({ isFavorite: value }));
}

/**
 * Saves DLC rating and/or review (D-G13, AC-G23).
 *
 * @param {string} gameId
 * @param {string} dlcId
 * @param {{ userRating?: number|string|null, userReview?: string|null }} fields
 */
export async function updateDlcPersonal(gameId, dlcId, fields) {
  const input = requireObject(fields, "No hay cambios que guardar.");
  const patch = {};

  if (hasOwn(input, "userRating")) {
    try {
      patch.userRating = parseUserRating(input.userRating);
    } catch (error) {
      throw new GamesRepositoryError(
        "VALIDATION",
        "Introduce una nota entre 0 y 10, en medios puntos.",
        { cause: error }
      );
    }
  }
  if (hasOwn(input, "userReview")) {
    patch.userReview =
      normalizeOptionalText(
        input.userReview,
        MAX_REVIEW,
        `El comentario no puede superar los ${MAX_REVIEW} caracteres.`
      ) ?? "";
  }

  if (Object.keys(patch).length === 0) {
    throw new GamesRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  return runDlcMutation(gameId, dlcId, () => patch);
}

/**
 * Deletes a DLC and recalculates the parent counters in the same batch.
 *
 * @param {string} gameId
 * @param {string} dlcId
 * @returns {Promise<string>}
 */
export async function deleteDlc(gameId, dlcId) {
  const uid = requireSession();
  const id = requireGameId(gameId);
  const targetId = requireDlcId(dlcId);
  const parentRef = gameRef(uid, id);

  const [parentSnapshot, dlcsSnapshot] = await Promise.all([
    getDoc(parentRef),
    getDocs(dlcsCollectionRef(uid, id)),
  ]);

  if (!parentSnapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El juego ya no existe en tu biblioteca."
    );
  }

  const target = dlcsSnapshot.docs.find((item) => item.id === targetId);
  if (target === undefined) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "El DLC ya no existe."
    );
  }

  const remaining = dlcsSnapshot.docs
    .filter((item) => item.id !== targetId)
    .map((item) => ({ data: item.data() || {} }));

  const parentData = parentSnapshot.data() || {};
  const dlcCount = Math.min(remaining.length, MAX_DLC_COUNT);
  const ownedDlcCount = Math.min(
    collectOwnedDlcCount(remaining),
    MAX_DLC_COUNT
  );

  await commitOperations(
    [{ type: "delete", ref: target.ref }],
    DLC_BATCH_SIZE,
    [
      {
        type: "update",
        ref: parentRef,
        patch: {
          ...buildBackfillPatch(parentData),
          dlcCount,
          ownedDlcCount,
          updatedAt: serverTimestamp(),
        },
      },
    ]
  );

  return targetId;
}

// -------------------------------------------------------------
// Collections (DB-G03, AC-G19)
// -------------------------------------------------------------

/**
 * Lists the user's collections.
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
 * Real-time subscription to the collections.
 *
 * @param {(collections: Array<ReturnType<typeof normalizeCollection>>) => void} onData
 * @param {(error: unknown) => void} [onError]
 * @returns {() => void}
 */
export function subscribeCollections(onData, onError) {
  const uid = requireSession();
  if (typeof onData !== "function") {
    throw new GamesRepositoryError(
      "VALIDATION",
      "Falta el callback de colecciones."
    );
  }
  if (onError !== undefined && typeof onError !== "function") {
    throw new GamesRepositoryError(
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
      throw new GamesRepositoryError(
        "VALIDATION",
        `Ya existe una colección llamada «${name}».`
      );
    }
  }
}

/**
 * Creates a collection; games reference it via `collectionIds`.
 *
 * @param {{ name: string, description?: string|null }} input
 * @returns {Promise<string>}
 */
export async function createCollection(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos de la colección no son válidos."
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
 * Renames and/or updates a collection description.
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
    "Los datos de la colección no son válidos."
  );

  const ref = collectionRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new GamesRepositoryError(
      "NOT_FOUND",
      "La colección ya no existe."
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
    throw new GamesRepositoryError(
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
 * Deletes a collection and removes its id from the affected games in
 * batches of at most 400 operations (DB-G04, AC-G19).
 *
 * @param {string} collectionId
 * @returns {Promise<number>} Number of updated games.
 */
export async function deleteCollection(collectionId) {
  const uid = requireSession();
  const id = requireCollectionId(collectionId);

  const affected = await getDocs(
    query(
      gamesCollectionRef(uid),
      where("collectionIds", "array-contains", id)
    )
  );

  const remaining = [...affected.docs];
  let firstBatch = true;

  do {
    const batch = writeBatch(db);
    const capacity = firstBatch
      ? DELETE_BATCH_SIZE
      : DLC_BATCH_SIZE;

    if (firstBatch) batch.delete(collectionRef(uid, id));

    const chunk = remaining.splice(0, capacity);
    for (const gameDoc of chunk) {
      batch.update(gameDoc.ref, {
        collectionIds: arrayRemove(id),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    firstBatch = false;
  } while (remaining.length > 0);

  return affected.size;
}
