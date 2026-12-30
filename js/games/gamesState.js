// =============================================================
// Estado y lógica pura de la sección Videojuegos.
//
// Módulo ESM puro: no toca el DOM, no hace red y no importa Firebase
// ni nada de `js/movies/*` o `js/series/*` (aislamiento por
// categoría). Es la capa que `gamesRepository.js`, `gamesView.js` y
// los tests comparten sin efectos secundarios.
//
//   - ALG-G01: `computeGamesStats` calcula la barra de estadísticas.
//   - ALG-G02: `filterGames` y `sortGames` filtran y ordenan en
//     cliente (nulls al final, colación es-ES).
//   - ALG-G03: `setStatus`, `incrementCompletion`,
//     `decrementCompletion` y `parsePlaytimeHours`.
//   - ALG-G09: `parseUserRating` valida la nota personal 0–10 con
//     paso 0,5.
//   - ALG-G10: `findDuplicateGame` deduplica en el orden
//     `steamAppId` → `rawgId` → `titleNormalized`.
//   - ALG-G11: `normalizeGameDoc` completa los documentos heredados
//     con sus valores por defecto (solo lectura, nunca escribe).
//   - ALG-CX02: `isPending` (predicado de pendiente por sección) y
//     D-CX02: `pendingFilter` / `togglePendingFilter` (REQ-CX05).
//   - UI-G11: `STATUS_LABELS`, `DLC_STATUS_LABELS`, `OWNED_LABELS`,
//     `GENRE_LABELS_ES`, `PLATFORM_OPTIONS` y `SORT_OPTIONS`.
//   - D-G08: los géneros viajan como texto (nombres RAWG en inglés).
//
// Los planificadores de ALG-G03 devuelven SOLO los campos que
// cambian (un parche listo para `updateDoc`); el repositorio añade
// `updatedAt: serverTimestamp()`. «Ahora» es el `Timestamp` del
// cliente que pasa el repositorio en el tercer argumento; el valor
// por defecto (`Date.now()`) existe solo para facilitar los tests.
// =============================================================

/** Texto que se muestra cuando una estadística no tiene datos. */
const DASH = "—";

/** Tope de partidas/completados (DB-G01). */
const MAX_COMPLETION_COUNT = 1000;

/** Tope de contadores de DLC en el padre (DB-G01, D-G11). */
const MAX_DLC_COUNT = 1000;

/** Tope de minutos jugados: 100 años de juego continuo (ALG-G03). */
const MAX_PLAYTIME_MINUTES = 5256000;

// -------------------------------------------------------------
// Etiquetas y opciones de UI (UI-G11, UI-G05)
// -------------------------------------------------------------

/**
 * Estado interno de un juego (inglés, DB-G01) → etiqueta visible
 * (UI-G11, AC-G09). Nunca debe mostrarse el valor interno.
 */
export const STATUS_LABELS = Object.freeze({
  backlog: "Pendiente",
  playing: "Jugando",
  completed: "Completado",
  dropped: "Abandonado",
  wishlist: "Lista de deseos",
});

/** Estados de un juego en el orden del selector de la ficha (UI-G06). */
export const STATUS_OPTIONS = Object.freeze(
  ["backlog", "playing", "completed", "dropped", "wishlist"].map((value) =>
    Object.freeze({ value, label: STATUS_LABELS[value] })
  )
);

/**
 * Estado interno de un DLC (inglés, DB-G02) → etiqueta visible
 * (UI-G11, AC-G24).
 */
export const DLC_STATUS_LABELS = Object.freeze({
  pending: "Pendiente",
  playing: "Jugando",
  completed: "Completado",
  skipped: "Omitido",
});

/** Estados de un DLC en el orden del selector de la fila (UI-G08). */
export const DLC_STATUS_OPTIONS = Object.freeze(
  ["pending", "playing", "completed", "skipped"].map((value) =>
    Object.freeze({ value, label: DLC_STATUS_LABELS[value] })
  )
);

/**
 * Propiedad → etiqueta visible (UI-G11). En JavaScript las claves
 * booleanas se leen como texto (`OWNED_LABELS[true]` funciona).
 */
export const OWNED_LABELS = Object.freeze({
  true: "Lo tengo",
  false: "No lo tengo",
});

/**
 * Diccionario de géneros RAWG (nombre en inglés) → etiqueta es-ES
 * (UI-G11). Los géneros sin entrada se muestran con su nombre
 * literal (D-G08).
 */
export const GENRE_LABELS_ES = Object.freeze({
  Action: "Acción",
  RPG: "Juego de rol",
  Indie: "Independiente",
  Strategy: "Estrategia",
  Simulation: "Simulación",
  Racing: "Carreras",
  Adventure: "Aventura",
  Shooter: "Disparos",
  Platformer: "Plataformas",
  Puzzle: "Puzle",
  Fighting: "Lucha",
  Sports: "Deportes",
  Casual: "Casual",
  Arcade: "Arcade",
  Family: "Familiar",
  Card: "Cartas",
  "Board Games": "Juegos de mesa",
  "Massively Multiplayer": "Multijugador masivo",
});

/**
 * Plataformas principales admitidas en `platform` (DB-G01, UI-G11).
 * El valor guardado es el mismo que se muestra: son nombres propios.
 */
export const PLATFORM_OPTIONS = Object.freeze(
  ["Steam", "PC", "PS5", "PS4", "Xbox", "Switch", "Steam Deck", "Otro"].map(
    (value) => Object.freeze({ value, label: value })
  )
);

/** Solo los valores de `PLATFORM_OPTIONS`, para comparaciones rápidas. */
export const PLATFORM_VALUES = Object.freeze(
  PLATFORM_OPTIONS.map((option) => option.value)
);

/** Orden por defecto de la biblioteca (UI-G05). */
export const DEFAULT_SORT_KEY = "addedAt";

/**
 * Claves y etiquetas de orden de la biblioteca (UI-G05, ALG-G02). El
 * primer elemento es el orden por defecto. `direction` describe el
 * sentido primario; los nulls siempre quedan al final.
 */
export const SORT_OPTIONS = Object.freeze([
  Object.freeze({
    value: "addedAt",
    label: "Fecha de añadido",
    direction: "desc",
  }),
  Object.freeze({
    value: "lastPlayedAt",
    label: "Último jugado",
    direction: "desc",
  }),
  Object.freeze({
    value: "playtimeMinutes",
    label: "Horas jugadas",
    direction: "desc",
  }),
  Object.freeze({
    value: "userRating",
    label: "Mi puntuación",
    direction: "desc",
  }),
  Object.freeze({
    value: "metacritic",
    label: "Nota Metacritic",
    direction: "desc",
  }),
  Object.freeze({
    value: "releaseYear",
    label: "Año de estreno",
    direction: "desc",
  }),
  Object.freeze({
    value: "title",
    label: "Título (A-Z)",
    direction: "asc",
  }),
]);

const SORT_KEYS = new Set(SORT_OPTIONS.map((option) => option.value));

const SORT_DIRECTIONS = new Map(
  SORT_OPTIONS.map((option) => [option.value, option.direction])
);

/** Opciones del selector de estado de «Mi biblioteca» (UI-G05). */
export const LIBRARY_STATUS_OPTIONS = Object.freeze([
  Object.freeze({ value: "", label: "Todos" }),
  Object.freeze({ value: "playing", label: "Jugando" }),
  Object.freeze({ value: "backlog", label: "Pendientes" }),
  Object.freeze({ value: "completed", label: "Completados" }),
  Object.freeze({ value: "dropped", label: "Abandonados" }),
  Object.freeze({ value: "wishlist", label: "Lista de deseos" }),
  Object.freeze({ value: "favorites", label: "Favoritos" }),
]);

/** Opciones del selector de propiedad (UI-G05). */
export const LIBRARY_OWNED_OPTIONS = Object.freeze([
  Object.freeze({ value: "", label: "Todos" }),
  Object.freeze({ value: "true", label: "En propiedad" }),
  Object.freeze({ value: "false", label: "Sin propiedad" }),
]);

/** Filtros de la biblioteca sin aplicar (UI-G05). */
export const DEFAULT_LIBRARY_FILTERS = Object.freeze({
  query: "",
  status: "",
  platform: "",
  owned: null,
  genre: "",
  collection: "",
  favorite: false,
  sort: DEFAULT_SORT_KEY,
});

// -------------------------------------------------------------
// Helpers de normalización
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Número opcional de un control de formulario (acepta coma decimal). */
function toOptionalNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/** Entero opcional (ids de RAWG/Steam, años). */
function toOptionalInteger(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || !Number.isInteger(parsed)) return null;
  return parsed;
}

/** Entero positivo opcional; el resto cuenta como null. */
function toOptionalPositiveInteger(value) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed <= 0) return null;
  return parsed;
}

/** Número dentro de un rango inclusivo, o null. */
function toOptionalNumberInRange(value, min, max) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

/** Entero dentro de un rango inclusivo, o null. */
function toOptionalIntegerInRange(value, min, max) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

/** Número no negativo opcional (horas de media de RAWG). */
function toOptionalNonNegativeNumber(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

/** Entero no negativo opcional (valoraciones de RAWG). */
function toOptionalNonNegativeInteger(value) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

/** Contador defensivo: entero entre 0 y `max`; lo raro cuenta 0. */
function toClampedCount(value, max) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed <= 0) return 0;
  return Math.min(parsed, max);
}

/** Minutos jugados: entero ≥ 0; lo raro cuenta 0. */
function toPlaytimeMinutes(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed <= 0) return 0;
  return Math.trunc(parsed);
}

/** Booleano defensivo: solo se acepta un booleano real. */
function toBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/** Texto recortado o null (los vacíos no se guardan como cadena). */
function toTrimmedString(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Lista de textos recortados, sin vacíos ni elementos no textuales. */
function toStringArray(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (trimmed !== "") result.push(trimmed);
  }
  return result;
}

/** Título legible: texto recortado (vacío si falta o no es texto). */
function normalizeTitle(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Texto comparable de un título para deduplicar y buscar: NFD, sin
 * marcas diacríticas, en minúsculas es-ES y recortado (DB-G01,
 * ALG-G02, ALG-G10).
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeGameTitle(value) {
  return normalizeTitle(String(value ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
}

/** Estado de juego válido o `backlog` (D-G14, ALG-G11). */
function normalizeGameStatus(value) {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(STATUS_LABELS, value)
    ? value
    : "backlog";
}

/** Número ordenable; valores no numéricos cuentan como null. */
function toSortableNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Convierte timestamps de Firestore (`toMillis`/`toDate`), `Date`,
 * números o cadenas ISO a milisegundos ordenables. Lo no reconocido
 * se considera null.
 */
function toSortableMillis(value) {
  if (value === null || value === undefined) return null;

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string") {
    const millis = Date.parse(value);
    return Number.isFinite(millis) ? millis : null;
  }

  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : null;
  }

  if (isPlainObject(value)) {
    if (typeof value.toMillis === "function") {
      try {
        const millis = value.toMillis();
        return Number.isFinite(millis) ? millis : null;
      } catch {
        return null;
      }
    }
    if (typeof value.toDate === "function") {
      try {
        const millis = value.toDate().getTime();
        return Number.isFinite(millis) ? millis : null;
      } catch {
        return null;
      }
    }
    if (Number.isFinite(value.seconds)) {
      const fraction = Number.isFinite(value.nanoseconds)
        ? value.nanoseconds / 1e6
        : 0;
      return value.seconds * 1000 + fraction;
    }
  }

  return null;
}

const oneDecimalFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * Redondeo comercial a 1 decimal y formato español (ALG-G01): 8,35
 * se muestra como «8,4» y 30 como «30,0». El épsilon evita que el
 * error binario de `8.35 * 10` redondee hacia abajo.
 *
 * @param {number} value
 * @returns {string}
 */
function formatOneDecimal(value) {
  const rounded = Math.floor(value * 10 + 0.5 + 1e-9) / 10;
  return oneDecimalFormatter.format(rounded);
}

const titleCollator = new Intl.Collator("es-ES");

/** Título comparable o null (los vacíos van al final del orden). */
function titleOrNull(item) {
  const title = normalizeTitle(item?.title);
  return title === "" ? null : title;
}

/** Compara títulos con colación es-ES; los vacíos quedan al final. */
function compareTitles(a, b) {
  const titleA = titleOrNull(a);
  const titleB = titleOrNull(b);

  if (titleA === null && titleB === null) return 0;
  if (titleA === null) return 1;
  if (titleB === null) return -1;
  return titleCollator.compare(titleA, titleB);
}

/**
 * Etiqueta española de un estado de juego. Un valor desconocido
 * devuelve el estado por defecto («Pendiente»).
 *
 * @param {unknown} status
 * @returns {string}
 */
export function statusLabel(status) {
  return STATUS_LABELS[normalizeGameStatus(status)];
}

/**
 * Etiqueta española de un estado de DLC o «—» si no se reconoce.
 *
 * @param {unknown} status
 * @returns {string}
 */
export function dlcStatusLabel(status) {
  if (typeof status !== "string") return DASH;
  const key = status.trim();
  return Object.prototype.hasOwnProperty.call(DLC_STATUS_LABELS, key)
    ? DLC_STATUS_LABELS[key]
    : DASH;
}

/**
 * Etiqueta española de la propiedad («Lo tengo» / «No lo tengo»).
 *
 * @param {unknown} owned
 * @returns {string}
 */
export function ownedLabel(owned) {
  return owned === true ? OWNED_LABELS.true : OWNED_LABELS.false;
}

/**
 * Etiqueta española de un género RAWG; sin traducción devuelve el
 * nombre literal y sin género devuelve «—» (UI-G11, D-G08).
 *
 * @param {unknown} genre
 * @returns {string}
 */
export function genreLabelEs(genre) {
  if (typeof genre !== "string") return DASH;
  const name = genre.trim();
  if (name === "") return DASH;
  return Object.prototype.hasOwnProperty.call(GENRE_LABELS_ES, name)
    ? GENRE_LABELS_ES[name]
    : name;
}

// -------------------------------------------------------------
// ALG-G11 — Normalización de documentos heredados (AC-G37, D-G15)
// -------------------------------------------------------------

/**
 * @typedef {Object} NormalizedGame
 * @property {string} title
 * @property {string} titleNormalized
 * @property {"backlog"|"playing"|"completed"|"dropped"|"wishlist"} status
 * @property {boolean} owned
 * @property {boolean} isFavorite
 * @property {number} playtimeMinutes
 * @property {number} completionCount
 * @property {number} dlcCount
 * @property {number} ownedDlcCount
 * @property {string[]} collectionIds
 * @property {string[]} genres
 * @property {string[]} tags
 * @property {string[]} platforms
 * @property {string|null} platform
 * @property {string|null} store
 * @property {number|null} userRating
 * @property {number|null} metacritic
 * @property {number|null} rawgRating
 * @property {number|null} releaseYear
 * @property {unknown} addedAt
 * @property {unknown} updatedAt
 */

/**
 * Copia normalizada de un documento de `games` (ALG-G11, AC-G37).
 *
 * Completa los campos heredados o ausentes con sus valores por
 * defecto para que filtros, orden, estadísticas y render nunca vean
 * `undefined` ni `NaN`: `status:"backlog"`, contadores `0`,
 * `collectionIds`/`genres`/`tags`/`platforms` vacíos,
 * `playtimeMinutes:0`, `titleNormalized` recalculado desde `title`,
 * etc. **Solo lectura**: no escribe en Firestore; el backfill real
 * ocurre en la primera escritura del repositorio (DB-G04, REQ-G17).
 *
 * @param {unknown} raw
 * @returns {NormalizedGame}
 */
export function normalizeGameDoc(raw) {
  const doc = isPlainObject(raw) ? raw : {};
  const title = normalizeTitle(doc.title);
  const updatedAt = doc.updatedAt ?? null;

  return {
    ...doc,
    title,
    titleNormalized:
      title === ""
        ? typeof doc.titleNormalized === "string"
          ? normalizeGameTitle(doc.titleNormalized)
          : ""
        : normalizeGameTitle(title),
    status: normalizeGameStatus(doc.status),
    owned: toBoolean(doc.owned, false),
    isFavorite: toBoolean(doc.isFavorite, false),
    playtimeMinutes: toPlaytimeMinutes(doc.playtimeMinutes),
    completionCount: toClampedCount(doc.completionCount, MAX_COMPLETION_COUNT),
    dlcCount: toClampedCount(doc.dlcCount, MAX_DLC_COUNT),
    ownedDlcCount: toClampedCount(doc.ownedDlcCount, MAX_DLC_COUNT),
    collectionIds: toStringArray(doc.collectionIds),
    genres: toStringArray(doc.genres),
    tags: toStringArray(doc.tags),
    platforms: toStringArray(doc.platforms),
    developers: toStringArray(doc.developers),
    publishers: toStringArray(doc.publishers),
    rawgTags: toStringArray(doc.rawgTags),
    platform: toTrimmedString(doc.platform),
    store: toTrimmedString(doc.store),
    storeUrl: toTrimmedString(doc.storeUrl),
    rawgUrl: toTrimmedString(doc.rawgUrl),
    coverUrl: toTrimmedString(doc.coverUrl),
    backgroundUrl: toTrimmedString(doc.backgroundUrl),
    releaseDate: toTrimmedString(doc.releaseDate),
    overview: typeof doc.overview === "string" ? doc.overview : "",
    source: toTrimmedString(doc.source) ?? "manual",
    rawgId: toOptionalPositiveInteger(doc.rawgId),
    steamAppId: toOptionalPositiveInteger(doc.steamAppId),
    releaseYear: toOptionalIntegerInRange(doc.releaseYear, 1000, 9999),
    metacritic: toOptionalNumberInRange(doc.metacritic, 0, 100),
    rawgRating: toOptionalNumberInRange(doc.rawgRating, 0, 5),
    rawgRatingCount: toOptionalNonNegativeInteger(doc.rawgRatingCount),
    avgPlaytimeHours: toOptionalNonNegativeNumber(doc.avgPlaytimeHours),
    userRating: toOptionalNumberInRange(doc.userRating, 0, 10),
    userReview: typeof doc.userReview === "string" ? doc.userReview : null,
    hasSpoilers: toBoolean(doc.hasSpoilers, false),
    startedAt: doc.startedAt ?? null,
    completedAt: doc.completedAt ?? null,
    lastPlayedAt: doc.lastPlayedAt ?? null,
    detailCachedAt: doc.detailCachedAt ?? null,
    dlcsSyncedAt: doc.dlcsSyncedAt ?? null,
    updatedAt,
    addedAt: doc.addedAt ?? updatedAt,
  };
}

// -------------------------------------------------------------
// ALG-G01 — Estadísticas de la biblioteca (AC-G28, D-G12)
// -------------------------------------------------------------

/**
 * @typedef {Object} GamesStats
 * @property {number|string} completedCount
 * @property {number|string} playingCount
 * @property {number|string} ownedGames
 * @property {number|string} ownedDlcs
 * @property {string} totalHours
 * @property {string} avgUserRating
 * @property {string} avgExternalRating
 */

/**
 * Calcula la barra de estadísticas del snapshot (ALG-G01, AC-G28).
 *
 * - `completedCount` / `playingCount`: juegos con ese estado.
 * - `ownedGames`: juegos con `owned === true`.
 * - `ownedDlcs`: suma de `ownedDlcCount` de los juegos presentes.
 * - `totalHours`: suma de `playtimeMinutes` de **todos** los juegos,
 *   propios o no, a 1 decimal («30,0»).
 * - `avgUserRating`: media de `userRating` distinto de null.
 * - `avgExternalRating`: media de `metacritic/10` o, si falta,
 *   `rawgRating * 2` (ambas escalas normalizadas a 0–10).
 *
 * Los documentos se normalizan aquí (ALG-G11), de modo que un doc
 * heredado sin `playtimeMinutes`/`ownedDlcCount` cuenta 0 y nunca
 * produce `NaN`. Con la biblioteca vacía (o solo con entradas que no
 * son objetos) todas las cifras son «—».
 *
 * @param {Array<Record<string, unknown>>} games
 * @returns {GamesStats}
 */
export function computeGamesStats(games) {
  const list = Array.isArray(games) ? games.filter(isPlainObject) : [];

  if (list.length === 0) {
    return {
      completedCount: DASH,
      playingCount: DASH,
      ownedGames: DASH,
      ownedDlcs: DASH,
      totalHours: DASH,
      avgUserRating: DASH,
      avgExternalRating: DASH,
    };
  }

  let completedCount = 0;
  let playingCount = 0;
  let ownedGames = 0;
  let ownedDlcs = 0;
  let playtimeMinutes = 0;
  let userRatingSum = 0;
  let userRatingCount = 0;
  let externalSum = 0;
  let externalCount = 0;

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const game = normalizeGameDoc(raw);

    if (game.status === "completed") completedCount += 1;
    else if (game.status === "playing") playingCount += 1;

    if (game.owned) ownedGames += 1;
    ownedDlcs += game.ownedDlcCount;
    playtimeMinutes += game.playtimeMinutes;

    if (game.userRating !== null) {
      userRatingSum += game.userRating;
      userRatingCount += 1;
    }

    // Escala 0–10: Metacritic (0–100) ÷ 10 o RAWG (0–5) × 2.
    const externalRating =
      game.metacritic !== null
        ? game.metacritic / 10
        : game.rawgRating !== null
          ? game.rawgRating * 2
          : null;

    if (externalRating !== null) {
      externalSum += externalRating;
      externalCount += 1;
    }
  }

  return {
    completedCount,
    playingCount,
    ownedGames,
    ownedDlcs,
    totalHours: formatOneDecimal(playtimeMinutes / 60),
    avgUserRating:
      userRatingCount > 0 ? formatOneDecimal(userRatingSum / userRatingCount) : DASH,
    avgExternalRating:
      externalCount > 0 ? formatOneDecimal(externalSum / externalCount) : DASH,
  };
}

// -------------------------------------------------------------
// ALG-G02 — Filtros de cliente (AC-G26)
// -------------------------------------------------------------

/**
 * @typedef {Object} GamesLibraryFilters
 * @property {string} [query] Búsqueda sobre `title`.
 * @property {string} [status] Estado interno, ""/«all» o «favorites».
 * @property {boolean} [favorite] Pseudofiltro de favoritos.
 * @property {string|null} [platform] Plataforma principal (igualdad).
 * @property {boolean|string|null} [owned] Propiedad (igualdad).
 * @property {string} [genre] Nombre RAWG miembro de `genres`.
 * @property {string} [collection] Id miembro de `collectionIds`.
 */

/** Valor booleano o null de un filtro de propiedad heterogéneo. */
function toOwnedFilter(value) {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;

  const normalized = value.trim().toLocaleLowerCase("es-ES");
  if (["true", "owned", "en propiedad"].includes(normalized)) return true;
  if (["false", "not-owned", "sin propiedad"].includes(normalized)) return false;
  return null;
}

/**
 * Filtra la biblioteca en cliente (ALG-G02, AC-G26). Todos los
 * criterios se combinan con AND:
 *
 * - `query`: búsqueda en `title` con NFD, sin marcas y en minúsculas.
 * - `status`: igualdad; «all»/"" no filtra; «favorites» es el
 *   pseudofiltro `isFavorite === true`.
 * - `platform` y `owned`: igualdad.
 * - `genre`: el valor es el nombre RAWG en inglés guardado en
 *   `genres` (la UI muestra su traducción, D-G08).
 * - `collection`: miembro de `collectionIds`.
 *
 * @param {Array<Record<string, unknown>>} games
 * @param {GamesLibraryFilters} [filters]
 * @returns {Array<NormalizedGame>}
 */
export function filterGames(games, filters = {}) {
  const list = Array.isArray(games) ? games : [];
  const input = isPlainObject(filters) ? filters : {};

  const query = normalizeGameTitle(input.query);

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "";
  const statusFilter =
    rawStatus === "" || rawStatus === "all" || rawStatus === "favorites"
      ? null
      : rawStatus;
  const wantsFavorite = input.favorite === true || rawStatus === "favorites";

  const rawPlatform =
    typeof input.platform === "string" ? input.platform.trim() : "";
  const platformFilter =
    rawPlatform === "" || rawPlatform === "all" ? null : rawPlatform;

  const ownedFilter = toOwnedFilter(input.owned);

  const genreFilter =
    typeof input.genre === "string" ? input.genre.trim() : "";
  const collectionFilter =
    typeof input.collection === "string" ? input.collection.trim() : "";

  const result = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const game = normalizeGameDoc(raw);

    if (statusFilter !== null && game.status !== statusFilter) continue;
    if (wantsFavorite && !game.isFavorite) continue;
    if (platformFilter !== null && game.platform !== platformFilter) continue;
    if (ownedFilter !== null && game.owned !== ownedFilter) continue;

    if (genreFilter !== "" && !game.genres.includes(genreFilter)) continue;
    if (collectionFilter !== "" && !game.collectionIds.includes(collectionFilter)) {
      continue;
    }

    if (query !== "" && !normalizeGameTitle(game.title).includes(query)) {
      continue;
    }

    result.push(game);
  }

  return result;
}

// -------------------------------------------------------------
// ALG-G02 — Orden de cliente (AC-G27)
// -------------------------------------------------------------

/** Valor primario de ordenación para una clave de ALG-G02. */
function sortableValue(game, key) {
  if (!isPlainObject(game)) return null;

  if (key === "addedAt" || key === "lastPlayedAt") {
    return toSortableMillis(game[key]);
  }

  return toSortableNumber(game[key]);
}

/**
 * Ordena una copia de la biblioteca (ALG-G02, AC-G27).
 *
 * - `addedAt`, `lastPlayedAt`, `playtimeMinutes`, `userRating`,
 *   `metacritic` y `releaseYear`: descendente.
 * - `title`: ascendente con `Intl.Collator("es-ES")`.
 * - Los valores ausentes o null quedan siempre al final, en ambos
 *   sentidos; ningún juego desaparece.
 * - Desempate: título ascendente con colación es-ES.
 *
 * @param {Array<Record<string, unknown>>} games
 * @param {string} [sortKey]
 * @returns {Array<NormalizedGame>}
 */
export function sortGames(games, sortKey = DEFAULT_SORT_KEY) {
  const list = Array.isArray(games)
    ? games.filter(isPlainObject).map(normalizeGameDoc)
    : [];
  const key = SORT_KEYS.has(sortKey) ? sortKey : DEFAULT_SORT_KEY;
  const direction = SORT_DIRECTIONS.get(key) ?? "desc";

  return list.sort((a, b) => {
    if (key === "title") return compareTitles(a, b);

    const valueA = sortableValue(a, key);
    const valueB = sortableValue(b, key);

    // Nulls siempre al final, en ambos sentidos.
    if (valueA === null && valueB === null) return compareTitles(a, b);
    if (valueA === null) return 1;
    if (valueB === null) return -1;

    if (valueA === valueB) return compareTitles(a, b);

    const ascending = valueA < valueB ? -1 : 1;
    return direction === "asc" ? ascending : -ascending;
  });
}

// -------------------------------------------------------------
// ALG-G03 — Transiciones de estado y partidas (AC-G15, AC-G16)
// -------------------------------------------------------------

/** Mensaje exacto de horas jugadas inválidas (ALG-G03, AC-G16). */
export const PLAYTIME_ERROR_MESSAGE =
  "Introduce las horas jugadas, en positivo (admite decimales).";

/** Mensaje exacto de nota personal inválida (ALG-G09, AC-G17). */
export const USER_RATING_ERROR_MESSAGE =
  "Introduce una nota entre 0 y 10, en medios puntos.";

/** Error de validación de horas jugadas, con `code` estable. */
export class PlaytimeError extends Error {
  /**
   * @param {string} [message]
   */
  constructor(message = PLAYTIME_ERROR_MESSAGE) {
    super(message);
    this.name = "PlaytimeError";
    this.code = "INVALID_PLAYTIME";
  }
}

/** Error de validación de la nota personal, con `code` estable. */
export class UserRatingError extends Error {
  /**
   * @param {string} [message]
   */
  constructor(message = USER_RATING_ERROR_MESSAGE) {
    super(message);
    this.name = "UserRatingError";
    this.code = "INVALID_USER_RATING";
  }
}

/**
 * Convierte las horas jugadas a minutos (ALG-G03, AC-G16).
 *
 * Acepta coma o punto decimal: `parsePlaytimeHours("12,5")` → 750.
 * Vacío, negativo o no numérico lanza `PlaytimeError` con el mensaje
 * en español y no se guarda nada. `0` es válido (borra las horas) y
 * el resultado se acota a 5.256.000 minutos (100 años).
 *
 * @param {unknown} raw
 * @returns {number} Minutos enteros ≥ 0 y ≤ 5256000.
 * @throws {PlaytimeError}
 */
export function parsePlaytimeHours(raw) {
  if (raw === null || raw === undefined) throw new PlaytimeError();

  let candidate;

  if (typeof raw === "number") {
    candidate = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") throw new PlaytimeError();
    candidate = Number(trimmed.replace(",", "."));
  } else {
    throw new PlaytimeError();
  }

  if (!Number.isFinite(candidate) || candidate < 0) throw new PlaytimeError();

  return Math.min(Math.round(candidate * 60), MAX_PLAYTIME_MINUTES);
}

/**
 * Convierte el valor de un campo de nota a `number | null`
 * (ALG-G09, AC-G17).
 *
 * Acepta «7,5» y «7.5». Vacío, `null` o `undefined` devuelven `null`.
 * Un valor no numérico, fuera de 0–10 o que no sea múltiplo de 0,5
 * lanza `UserRatingError`; en ese caso no se guarda nada.
 *
 * @param {unknown} raw
 * @returns {number|null}
 * @throws {UserRatingError}
 */
export function parseUserRating(raw) {
  if (raw === null || raw === undefined) return null;

  let candidate;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    candidate = Number(trimmed.replace(",", "."));
  } else if (typeof raw === "number") {
    candidate = raw;
  } else {
    throw new UserRatingError();
  }

  const isValid =
    Number.isFinite(candidate) &&
    candidate >= 0 &&
    candidate <= 10 &&
    Math.abs(candidate * 2 - Math.round(candidate * 2)) < 1e-9;

  if (!isValid) throw new UserRatingError();

  return candidate;
}

/**
 * «Ahora» para los planificadores: el `Timestamp` del cliente que
 * pasa el repositorio o, en tests, cualquier marca temporal.
 *
 * @param {unknown} now
 * @returns {unknown}
 */
function resolveNow(now) {
  return now === undefined ? Date.now() : now;
}

/** Estado actual normalizado de un juego. */
function currentStatus(game) {
  return normalizeGameStatus(isPlainObject(game) ? game.status : undefined);
}

/** Contador actual de partidas normalizado. */
function currentCompletionCount(game) {
  return toClampedCount(
    isPlainObject(game) ? game.completionCount : undefined,
    MAX_COMPLETION_COUNT
  );
}

/** `startedAt` actual o null. */
function currentStartedAt(game) {
  return isPlainObject(game) ? game.startedAt ?? null : null;
}

/**
 * Parche de una transición manual de estado (ALG-G03, AC-G15).
 *
 * - Hacia `completed` desde otro estado: `completedAt = ahora`,
 *   `completionCount + 1` (tope 1000) y `lastPlayedAt = ahora`.
 * - Ya en `completed`: idempotente; solo se reafirma `status`, sin
 *   tocar `completionCount`, `completedAt` ni `lastPlayedAt`.
 * - Hacia `playing` desde `backlog`/`wishlist` sin `startedAt`:
 *   `startedAt = ahora`.
 * - Salir de `completed`: solo cambia `status` (historial intacto).
 *
 * Devuelve únicamente los campos cambiados para que el repositorio
 * los escriba con `updatedAt: serverTimestamp()`. Una misma acción
 * usa `setStatus` **o** `incrementCompletion`, nunca ambas.
 *
 * @param {Record<string, unknown>} game
 * @param {"backlog"|"playing"|"completed"|"dropped"|"wishlist"} nextStatus
 * @param {unknown} [now] Timestamp del cliente (`Timestamp.now()`).
 * @returns {Record<string, unknown>}
 * @throws {TypeError} Si el estado no es uno de los cinco válidos.
 */
export function setStatus(game, nextStatus, now) {
  if (
    typeof nextStatus !== "string" ||
    !Object.prototype.hasOwnProperty.call(STATUS_LABELS, nextStatus)
  ) {
    throw new TypeError("Estado de juego no válido.");
  }

  const at = resolveNow(now);
  const previous = currentStatus(game);

  if (nextStatus === "completed") {
    // Idempotente: elegir «Completado» estando ya en «Completado» no
    // toca contadores ni fechas (AC-G15).
    if (previous === "completed") return { status: "completed" };

    return {
      status: "completed",
      completionCount: Math.min(currentCompletionCount(game) + 1, MAX_COMPLETION_COUNT),
      completedAt: at,
      lastPlayedAt: at,
    };
  }

  if (
    nextStatus === "playing" &&
    (previous === "backlog" || previous === "wishlist") &&
    currentStartedAt(game) === null
  ) {
    return { status: "playing", startedAt: at };
  }

  return { status: nextStatus };
}

/**
 * Parche de «+1 partida» (ALG-G03, AC-G15).
 *
 * Suma una partida (tope 1000), sella `completedAt` y `lastPlayedAt`
 * con «ahora» y pasa a `completed` solo si el estado actual es
 * `playing`, `backlog` o `wishlist`. `dropped` nunca cambia solo y, si
 * ya estaba en `completed`, no se vuelve a sumar por esa vía: el
 * contador sube exactamente una vez por pulsación. En el tope de 1000
 * devuelve un parche vacío (no-op) sin reescribir fechas.
 *
 * @param {Record<string, unknown>} game
 * @param {unknown} [now] Timestamp del cliente (`Timestamp.now()`).
 * @returns {Record<string, unknown>}
 */
export function incrementCompletion(game, now) {
  const at = resolveNow(now);
  const previous = currentStatus(game);
  const count = currentCompletionCount(game);

  // Tope alcanzado: no-op, sin reescribir fechas (ALG-G03).
  if (count >= MAX_COMPLETION_COUNT) return {};

  const patch = {
    completionCount: count + 1,
    completedAt: at,
    lastPlayedAt: at,
  };

  if (
    previous === "playing" ||
    previous === "backlog" ||
    previous === "wishlist"
  ) {
    patch.status = "completed";
  }

  return patch;
}

/**
 * Parche de «−1 partida» (ALG-G03, AC-G15).
 *
 * Resta una partida (mínimo 0). Al llegar a 0, `completedAt` pasa a
 * `null` y el estado pasa a `playing` si hay `startedAt` o a
 * `backlog` si no; nunca queda `completed` con 0 partidas.
 *
 * @param {Record<string, unknown>} game
 * @returns {Record<string, unknown>}
 */
export function decrementCompletion(game) {
  const count = currentCompletionCount(game);
  const startedAt = currentStartedAt(game);
  const recoveryStatus = startedAt === null ? "backlog" : "playing";

  if (count === 0) {
    const patch = { completionCount: 0, completedAt: null };
    // Un doc heredado no puede quedarse en `completed` con 0 partidas.
    if (currentStatus(game) === "completed") patch.status = recoveryStatus;
    return patch;
  }

  const nextCount = count - 1;
  if (nextCount > 0) return { completionCount: nextCount };

  return {
    completionCount: 0,
    completedAt: null,
    status: recoveryStatus,
  };
}

// -------------------------------------------------------------
// ALG-G10 — Deduplicado contra el snapshot cargado (AC-G11)
// -------------------------------------------------------------

/** `titleNormalized` de un doc del snapshot (recalculado si falta). */
function storedTitleNormalized(item) {
  const stored = isPlainObject(item) ? item.titleNormalized : undefined;
  if (typeof stored === "string" && stored.trim() !== "") {
    return normalizeGameTitle(stored);
  }
  return normalizeGameTitle(isPlainObject(item) ? item.title : "");
}

/**
 * Busca en el snapshot el documento que corresponde a un candidato
 * (ALG-G10, AC-G11, D-G05).
 *
 * Orden estricto y excluyente: (1) `steamAppId` si el candidato lo
 * trae, (2) `rawgId` si lo trae, (3) `titleNormalized`. El primer
 * criterio con coincidencia gana; sin coincidencia devuelve `null`.
 * No modifica ni el snapshot ni el candidato.
 *
 * @param {Array<Record<string, unknown>>} snapshot
 * @param {Record<string, unknown>} candidate
 * @returns {Record<string, unknown>|null}
 */
export function findDuplicateGame(snapshot, candidate) {
  const list = Array.isArray(snapshot) ? snapshot : [];
  if (!isPlainObject(candidate)) return null;

  const steamAppId = toOptionalPositiveInteger(candidate.steamAppId);
  if (steamAppId !== null) {
    const match = list.find(
      (item) => toOptionalPositiveInteger(item?.steamAppId) === steamAppId
    );
    if (match !== undefined) return match;
  }

  const rawgId = toOptionalPositiveInteger(candidate.rawgId);
  if (rawgId !== null) {
    const match = list.find(
      (item) => toOptionalPositiveInteger(item?.rawgId) === rawgId
    );
    if (match !== undefined) return match;
  }

  const titleKey = storedTitleNormalized(candidate);
  if (titleKey === "") return null;

  const match = list.find(
    (item) => isPlainObject(item) && storedTitleNormalized(item) === titleKey
  );
  return match === undefined ? null : match;
}

// -------------------------------------------------------------
// REQ-CSM-1 / REQ-CSM-6 — Fusión del catálogo con la biblioteca
//
// Helper PURO: sin I/O, sin Firestore, sin DOM y sin estado global
// (C-1). La clave del índice se normaliza SIEMPRE con
// `String(externalId)` (C-2, D-CSM-1) y los campos personales
// (`status`, `rating`, `progress`) se propagan verbatim: sin
// normalizar el enum ni convertir la escala (C-7, D-CSM-7).
//
// La fuente del índice es el `Map` `tracked` de la vista, con clave
// `String(rawgId)` (tabla R1a); el resolver se inyecta para que este
// módulo siga siendo puro (D-CSM-2, D-CSM-4).
// -------------------------------------------------------------

/**
 * @typedef {Object} GamesLibraryItem
 * @property {string} docId Id del documento de la biblioteca (Firestore).
 * @property {string} status Estado de la biblioteca, verbatim.
 * @property {boolean} isFavorite Marca de favorito de la biblioteca.
 * @property {number|null} rating Nota personal, verbatim (0–10 del dominio).
 * @property {number|null} progress Progreso de la biblioteca, verbatim
 *   (minutos jugados, la unidad propia del dominio; tabla R1c).
 * @property {string} notes Nota personal, verbatim ("" si está vacía).
 * @property {number} addedAt Fecha de alta en epoch ms.
 */

/**
 * @typedef {Object} GamesCatalogMergeResult
 * @property {Record<string, unknown>} catalog Item de catálogo remoto intacto.
 * @property {GamesLibraryItem|null} libraryItem Entrada de la biblioteca o `null`.
 * @property {boolean} isTracked `true` <=> `libraryItem !== null`.
 */

/**
 * Identificador externo (RAWG) de un item de catálogo o de biblioteca.
 *
 * El resumen del catálogo de RAWG trae el id en `id` y el documento de
 * la biblioteca lo guarda en `rawgId`; por eso se busca `rawgId` primero
 * y se cae a `id` (D-CSM-1). El resultado es siempre texto: la clave
 * del índice se compara como `String(...)` (C-2).
 *
 * @param {unknown} item
 * @returns {string}
 */
export function rawgExternalId(item) {
  if (!isPlainObject(item)) return "";
  const source = /** @type {Record<string, unknown>} */ (item);
  const rawgId = source.rawgId;
  if (rawgId !== null && rawgId !== undefined && rawgId !== "") {
    return String(rawgId);
  }
  const id = source.id;
  if (id !== null && id !== undefined && id !== "") return String(id);
  return "";
}

/**
 * Número propagado tal cual: solo pasa un número finito, nunca una
 * cadena (la propagación es verbatim, C-7).
 *
 * @param {unknown} value
 * @returns {number|null}
 */
function toVerbatimNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Epoch ms de una fecha de Firestore: un número se propaga tal cual y
 * un `Timestamp` se convierte con su propio `toMillis()` (sin red).
 *
 * @param {unknown} value
 * @returns {number}
 */
function toEpochMillis(value) {
  const verbatim = toVerbatimNumber(value);
  if (verbatim !== null) return verbatim;
  if (isPlainObject(value)) {
    const source = /** @type {Record<string, unknown>} */ (value);
    if (typeof source.toMillis === "function") {
      try {
        const millis = source.toMillis();
        const numeric = toVerbatimNumber(millis);
        if (numeric !== null) return numeric;
      } catch (error) {
        // Una fecha ilegible cuenta como 0: el helper nunca lanza.
      }
    }
  }
  return 0;
}

/**
 * Proyecta una entrada de la biblioteca al contrato común de fusión.
 *
 * Los campos personales se copian verbatim: `status` tal cual, `rating`
 * es la nota personal (`userRating`) sin convertir de escala y
 * `progress` es el progreso existente del dominio (`playtimeMinutes`,
 * en minutos) o `null` si la entrada no lo registra (tabla R1c).
 *
 * @param {Record<string, unknown>} entry Entrada de la biblioteca.
 * @returns {GamesLibraryItem}
 */
function toGamesLibraryItem(entry) {
  const source = /** @type {Record<string, unknown>} */ (entry);
  const docId = source.id ?? source.gameId;
  return {
    docId: docId === null || docId === undefined ? "" : String(docId),
    status: typeof source.status === "string" ? source.status : "",
    isFavorite: source.isFavorite === true,
    rating: toVerbatimNumber(source.userRating),
    progress: toVerbatimNumber(source.playtimeMinutes),
    notes: typeof source.userReview === "string" ? source.userReview : "",
    addedAt: toEpochMillis(source.addedAt),
  };
}

/**
 * Fusiona un item de catálogo con la entrada de la biblioteca (REQ-CSM-1).
 *
 * El catálogo remoto se devuelve intacto y nunca se muta (C-4); los
 * datos personales ganan en cualquier colisión (C-3) y el resolver se
 * invoca SIEMPRE con `String(externalId)` (C-2). Si el resolver no
 * encuentra la entrada, el resultado es `libraryItem: null` e
 * `isTracked: false` con el catálogo intacto (C-5).
 *
 * @param {Record<string, unknown>} catalogItem Item crudo del catálogo (RAWG).
 * @param {(externalId: string) => Record<string, unknown>|undefined} resolveLibraryEntry
 * @returns {GamesCatalogMergeResult}
 */
export function mergeCatalogWithLibraryItem(catalogItem, resolveLibraryEntry) {
  const catalog = catalogItem;
  const externalId = rawgExternalId(catalogItem);

  let entry;
  try {
    entry = resolveLibraryEntry(String(externalId));
  } catch (error) {
    // Un resolver que falla nunca rompe el render: el item se muestra
    // sin datos personales (C-1, NFR-CSM-2).
    entry = undefined;
  }

  if (!isPlainObject(entry)) {
    return { catalog, libraryItem: null, isTracked: false };
  }

  return { catalog, libraryItem: toGamesLibraryItem(entry), isTracked: true };
}

// -------------------------------------------------------------
// REQ-CX05 / ALG-CX02 / D-CX02 — Filtro «Pendientes» de la sección
//
// El chip «Pendientes» (UI-CX06) alterna un filtro booleano que vive
// en este módulo: es la única fuente de verdad (D-CX02). La vista
// lee el estado al pintar y llama a `togglePendingFilter()` al
// pulsar; nada aquí toca el DOM ni escribe en Firestore.
// -------------------------------------------------------------

/** Sección de catálogo que describe este módulo (ALG-CX02). */
export const CATALOG_SECTION = "games";

/**
 * Estados que cuentan como «pendiente» en cada sección (ALG-CX02,
 * D-CX04). La tabla vive en el módulo para que el predicado tenga
 * siempre la misma firma, sea cual sea la sección que se le pida:
 *
 * - `movies` y `series`: `"watchlist"`.
 * - `games`: `"backlog"`.
 * - `books`: `"to_read"`.
 * - `vinyls`: `"wishlist"` o `"ordered"` (D-CX04; no existe un
 *   estado nuevo `"pending"` en vinilos).
 * - `wishlist`: `"pending"`.
 */
export const PENDING_STATUSES = Object.freeze({
  movies: Object.freeze(["watchlist"]),
  series: Object.freeze(["watchlist"]),
  games: Object.freeze(["backlog"]),
  books: Object.freeze(["to_read"]),
  vinyls: Object.freeze(["wishlist", "ordered"]),
  wishlist: Object.freeze(["pending"]),
});

/**
 * Predicado unificado de pendiente (ALG-CX02, AC-CX06).
 *
 * `true` si el item está pendiente en la sección dada:
 *
 * - `movies` / `series`: `item.status === "watchlist"`.
 * - `games`: `item.status === "backlog"`.
 * - `books`: `item.status === "to_read"`.
 * - `vinyls`: `item.status` es `"wishlist"` o `"ordered"` (D-CX04).
 * - `wishlist`: `item.status === "pending"`.
 *
 * Es una función pura: no muta el item, no toca el DOM y no escribe
 * en Firestore. Una sección desconocida, un item que no es un objeto
 * o un item sin `status` no cuentan como pendiente.
 *
 * @param {string} section Sección del catálogo (`"games"`, ...).
 * @param {Record<string, unknown>|null|undefined} item Item de la sección.
 * @returns {boolean}
 */
export function isPending(section, item) {
  if (!Object.prototype.hasOwnProperty.call(PENDING_STATUSES, section)) {
    return false;
  }

  if (!isPlainObject(item)) return false;

  const status = typeof item.status === "string" ? item.status.trim() : "";
  if (status === "") return false;

  return PENDING_STATUSES[section].includes(status);
}

/**
 * Estado del chip «Pendientes» de la sección (D-CX02). Es la única
 * fuente de verdad: lo exporta el módulo como binding vivo, de modo
 * que quien lo importe siempre lee el valor actual.
 */
export let pendingFilter = false;

/** Suscriptores al cambio del chip «Pendientes» (D-CX02). */
const pendingFilterListeners = new Set();

/**
 * Lee el estado actual del filtro «Pendientes» (D-CX02).
 *
 * @returns {boolean}
 */
export function getPendingFilter() {
  return pendingFilter;
}

/**
 * Fija el estado del filtro «Pendientes» (D-CX02).
 *
 * Solo cambia el estado del módulo y notifica a los suscriptores;
 * no toca el DOM ni escribe en Firestore. Si el valor no cambia, no
 * se notifica a nadie.
 *
 * @param {boolean} value Valor a fijar.
 * @returns {boolean} El valor efectivo del filtro.
 */
export function setPendingFilter(value) {
  const next = value === true;
  if (next === pendingFilter) return pendingFilter;

  pendingFilter = next;

  for (const listener of [...pendingFilterListeners]) {
    try {
      listener(pendingFilter);
    } catch {
      // Un suscriptor con error no deja el filtro a medias.
    }
  }

  return pendingFilter;
}

/**
 * Alterna el filtro «Pendientes» de un solo toque (REQ-CX05,
 * UI-CX06, D-CX02, AC-CX06).
 *
 * @returns {boolean} El nuevo valor del filtro.
 */
export function togglePendingFilter() {
  return setPendingFilter(!pendingFilter);
}

/**
 * Suscribe una función al cambio del filtro «Pendientes» (D-CX02).
 *
 * El callback se invoca con el nuevo valor cada vez que el filtro
 * cambia (no al suscribirse: el valor actual se lee con
 * `getPendingFilter()`). Devuelve la función que cancela la
 * suscripción, para que la vista la llame al desmontarse.
 *
 * @param {(active: boolean) => void} listener Suscriptor del cambio.
 * @returns {() => void} Función para cancelar la suscripción.
 * @throws {TypeError} Si el suscriptor no es una función.
 */
export function subscribePendingFilter(listener) {
  if (typeof listener !== "function") {
    throw new TypeError("El suscriptor del filtro «Pendientes» no es válido.");
  }

  pendingFilterListeners.add(listener);

  return () => {
    pendingFilterListeners.delete(listener);
  };
}

// -------------------------------------------------------------
// NFR-G01 — Benchmark de rendimiento (solo desarrollo)
//
// Mide `computeGamesStats`, `filterGames` y `sortGames` con 500
// documentos sintéticos: 20 repeticiones y p95 ≤ 100 ms por función.
// No amplía la API pública del módulo: se ejecuta a mano con
// `GAMES_BENCH=1 node js/games/gamesState.js` y no tiene efecto alguno
// al importar el módulo desde la vista o desde los tests.
//
// Valores de referencia registrados (28/11/2026, Node v24.14.1 en
// Windows y Chrome headless a 1280×900): ver la cabecera del PR de
// T-G15 (#130). Ambos valores (p95 por función y render inicial de
// `#games-section` tras pulsar «Videojuegos») se anotan allí.
// -------------------------------------------------------------

/** Documentos sintéticos del benchmark (NFR-G01). */
const BENCHMARK_DOCUMENTS = 500;

/** Repeticiones del benchmark (NFR-G01). */
const BENCHMARK_REPETITIONS = 20;

/** Presupuesto de p95 en milisegundos (NFR-G01). */
const BENCHMARK_P95_BUDGET_MS = 100;

/** Géneros RAWG usados por la biblioteca sintética (D-G08). */
const BENCHMARK_GENRES = Object.freeze([
  "Action",
  "RPG",
  "Indie",
  "Strategy",
  "Adventure",
  "Shooter",
]);

/** Estados internos barajados en la biblioteca sintética (DB-G01). */
const BENCHMARK_STATUSES = Object.freeze([
  "backlog",
  "playing",
  "completed",
  "dropped",
  "wishlist",
]);

/**
 * Generador pseudoaleatorio determinista (LCG): el benchmark da el
 * mismo conjunto de documentos en cada ejecución.
 *
 * @param {number} [seed]
 * @returns {() => number} Número en [0, 1).
 */
function createBenchmarkRandom(seed = 20261128) {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

/**
 * Crea la biblioteca sintética de NFR-G01 con la forma de un juego
 * normalizado (`normalizeGameDoc`).
 *
 * @param {number} [count]
 * @returns {Array<Record<string, unknown>>}
 */
function createBenchmarkGames(count = BENCHMARK_DOCUMENTS) {
  const random = createBenchmarkRandom();
  const pick = (list) => list[Math.floor(random() * list.length)];
  const baseMillis = 1764547200000; // 2025-12-01T00:00:00Z
  const dayMillis = 86400000;
  const library = [];

  for (let index = 0; index < count; index += 1) {
    const title = `Juego ${index} ${pick(["Ámbar", "Ñandú", "Zeta", "Índigo"])}`;

    library.push(
      normalizeGameDoc({
        id: `bench-${String(index).padStart(4, "0")}`,
        title,
        status: pick(BENCHMARK_STATUSES),
        owned: random() < 0.7,
        isFavorite: random() < 0.25,
        genres: [pick(BENCHMARK_GENRES), pick(BENCHMARK_GENRES)],
        collectionIds:
          random() < 0.5 ? [`col-${1 + Math.floor(random() * 2)}`] : [],
        platform: pick(PLATFORM_VALUES),
        playtimeMinutes: Math.floor(random() * 6000),
        ownedDlcCount: Math.floor(random() * 5),
        userRating: random() < 0.3 ? null : Math.round(random() * 20) / 2,
        metacritic: random() < 0.2 ? null : Math.floor(random() * 101),
        rawgRating: random() < 0.2 ? null : Math.round(random() * 50) / 10,
        releaseYear: 1990 + Math.floor(random() * 35),
        addedAt: baseMillis - index * dayMillis,
        lastPlayedAt:
          random() < 0.3 ? null : baseMillis - (index * dayMillis) / 2,
      })
    );
  }

  return library;
}

/**
 * Percentil por rango más cercano (nearest-rank), sin interpolación
 * entre muestras. Sin muestras es un error: un p95 = 0 daría un PASS
 * falso.
 *
 * @param {number[]} values
 * @param {number} fraction 0–1.
 * @returns {number}
 * @throws {Error} Si no hay muestras.
 */
function benchmarkPercentile(values, fraction) {
  if (values.length === 0) {
    throw new Error("El benchmark no tiene muestras que medir.");
  }

  const sorted = values.slice().sort((a, b) => a - b);
  const rank = Math.ceil(fraction * sorted.length) - 1;
  const index = Math.min(Math.max(rank, 0), sorted.length - 1);
  return sorted[index];
}

/**
 * Una pasada completa del pipeline de NFR-G01, cronometrando por
 * separado las tres funciones: estadísticas de la biblioteca completa,
 * filtro combinado (AC-G26) y orden en sus siete variantes (AC-G27)
 * sobre los 500 documentos.
 *
 * @param {Array<Record<string, unknown>>} library
 * @param {() => number} now
 * @returns {{
 *   stats: Record<string, unknown>,
 *   statsMs: number,
 *   filterMs: number,
 *   sortMs: number,
 *   filtered: number,
 *   sorted: number
 * }}
 */
function runGamesBenchmarkPass(library, now) {
  const statsStart = now();
  const stats = computeGamesStats(library);
  const statsMs = now() - statsStart;

  const filterStart = now();

  // AC-G26: estado + plataforma + propiedad + género + colección + nota.
  const combined = filterGames(library, {
    status: "completed",
    platform: "Steam",
    owned: true,
    genre: "Action",
    collection: "col-1",
    query: "juego",
  });

  // AC-G26: «Limpiar filtros» devuelve la lista completa.
  const cleared = filterGames(library, {});

  // Búsqueda sobre `title` con normalización NFD.
  const searched = filterGames(library, { query: "juego 4" });

  const filterMs = now() - filterStart;

  const sortStart = now();
  let sorted = 0;

  // AC-G27: las siete claves de orden, incluido el desempate por título.
  for (const option of SORT_OPTIONS) {
    sorted += sortGames(library, option.value).length;
  }

  const sortMs = now() - sortStart;

  return {
    stats,
    statsMs,
    filterMs,
    sortMs,
    filtered: combined.length + cleared.length + searched.length,
    sorted,
  };
}

/**
 * Ejecuta el benchmark de NFR-G01 y devuelve las muestras en ms por
 * función.
 *
 * @param {number} [repetitions]
 * @returns {{
 *   documents: number,
 *   repetitions: number,
 *   samples: {stats: number[], filter: number[], sort: number[]},
 *   p95: {stats: number, filter: number, sort: number},
 *   max: {stats: number, filter: number, sort: number},
 *   median: {stats: number, filter: number, sort: number},
 *   budget: number,
 *   passed: boolean,
 *   filtered: number,
 *   sorted: number
 * }}
 */
function runGamesBenchmark(repetitions = BENCHMARK_REPETITIONS) {
  const library = createBenchmarkGames();

  // Sin `performance.now()` no hay resolución sub-milisegundo: usar
  // `Date.now()` falsearía las muestras, así que el benchmark aborta.
  if (
    typeof performance === "undefined" ||
    typeof performance.now !== "function"
  ) {
    throw new Error("El benchmark de NFR-G01 requiere performance.now().");
  }

  const now = () => performance.now();

  // Una pasada de calentamiento (JIT) que no entra en las muestras.
  const warmup = runGamesBenchmarkPass(library, now);

  const samples = { stats: [], filter: [], sort: [] };
  let lastResult = warmup;

  for (let index = 0; index < repetitions; index += 1) {
    lastResult = runGamesBenchmarkPass(library, now);
    samples.stats.push(lastResult.statsMs);
    samples.filter.push(lastResult.filterMs);
    samples.sort.push(lastResult.sortMs);
  }

  const p95 = {
    stats: benchmarkPercentile(samples.stats, 0.95),
    filter: benchmarkPercentile(samples.filter, 0.95),
    sort: benchmarkPercentile(samples.sort, 0.95),
  };
  const max = {
    stats: benchmarkPercentile(samples.stats, 1),
    filter: benchmarkPercentile(samples.filter, 1),
    sort: benchmarkPercentile(samples.sort, 1),
  };
  const median = {
    stats: benchmarkPercentile(samples.stats, 0.5),
    filter: benchmarkPercentile(samples.filter, 0.5),
    sort: benchmarkPercentile(samples.sort, 0.5),
  };
  const budget = BENCHMARK_P95_BUDGET_MS;
  const complete = samples.stats.length === BENCHMARK_REPETITIONS;

  return {
    documents: library.length,
    repetitions: samples.stats.length,
    samples,
    p95,
    max,
    median,
    budget,
    passed:
      complete &&
      p95.stats <= budget &&
      p95.filter <= budget &&
      p95.sort <= budget,
    filtered: lastResult.filtered,
    sorted: lastResult.sorted,
  };
}

/**
 * Punto de entrada manual del benchmark (NFR-G01). No se exporta: la
 * API pública del módulo no cambia.
 *
 * @returns {void}
 */
function reportGamesBenchmark() {
  const result = runGamesBenchmark();
  const label = result.passed ? "PASS" : "FAIL";
  const round = (value) => Math.round(value * 1000) / 1000;

  console.log(
    `[NFR-G01] ${label} p95 stats=${round(result.p95.stats)} ms, ` +
      `filtros=${round(result.p95.filter)} ms y orden=${round(
        result.p95.sort
      )} ms (≤ ${result.budget} ms por función), ${result.documents} ` +
      `documentos, ${result.repetitions} repeticiones`
  );
  console.log(
    `[NFR-G01-JSON] ${JSON.stringify({
      documents: result.documents,
      repetitions: result.repetitions,
      p95Ms: {
        stats: round(result.p95.stats),
        filter: round(result.p95.filter),
        sort: round(result.p95.sort),
      },
      medianMs: {
        stats: round(result.median.stats),
        filter: round(result.median.filter),
        sort: round(result.median.sort),
      },
      maxMs: {
        stats: round(result.max.stats),
        filter: round(result.max.filter),
        sort: round(result.max.sort),
      },
      budgetMs: result.budget,
      passed: result.passed,
      filteredCount: result.filtered,
      sortedCount: result.sorted,
      samplesMs: {
        stats: result.samples.stats.map(round),
        filter: result.samples.filter.map(round),
        sort: result.samples.sort.map(round),
      },
    })}`
  );
}

// El benchmark solo se ejecuta al lanzar este módulo como script
// principal (`GAMES_BENCH=1 node js/games/gamesState.js`). La
// comprobación de `process.argv[1]` impide que se dispare al importarlo
// desde `gamesView.js`, los tests u otra herramienta.
const benchmarkEntryFile =
  typeof process !== "undefined" &&
  process &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === "string"
    ? process.argv[1]
    : "";

if (
  benchmarkEntryFile.endsWith("gamesState.js") &&
  process.env &&
  process.env.GAMES_BENCH === "1"
) {
  reportGamesBenchmark();
}
