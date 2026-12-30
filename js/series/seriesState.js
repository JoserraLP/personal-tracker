// =============================================================
// Estado y lógica pura de la sección Series.
//
// Módulo ESM puro: no toca el DOM, no hace red y no importa Firebase
// ni nada de `js/movies/*` (aislamiento por categoría). Es la capa que
// `seriesRepository.js` y `seriesView.js` comparten y pueden probar sin
// efectos secundarios.
//
//   - ALG-S01: `computeSeriesStats` calcula la barra de estadísticas.
//   - ALG-S02: `filterSeries` y `sortSeries` filtran y ordenan en cliente
//     (nulls al final, colación es-ES y progreso con `numberOfEpisodes`
//     nulo al final).
//   - ALG-S03: `episodeKey` y `computeCurrentEpisode` calculan la posición
//     del siguiente episodio.
//   - ALG-S04: `parseUserRating` valida la nota personal 0–10 (paso 0,5).
//   - ALG-CX01: `isPlaceholderEpisode`, `filteredEpisodeRows` y
//     `validSeasonNumbers` descartan los episodios placeholder y ocultan
//     las temporadas sin episodios válidos.
//   - ALG-CX02: `isPending` (predicado de pendiente por sección) y
//     D-CX02: `pendingFilter` / `togglePendingFilter` (REQ-CX05).
//   - UI-S12: `STATUS_LABELS` y `TMDB_STATUS_LABELS` traducen los valores
//     internos ingleses a español.
//   - D-S08: `TV_GENRES_ES` es el diccionario estático de géneros de TV.
//
// ALG-S09 (`incRewatch`/`decRewatch`) escribe `Timestamp` y
// `serverTimestamp()` en Firestore, así que vive en `seriesRepository.js`
// para no romper la pureza de este módulo.
// =============================================================

/** Texto que se muestra cuando una estadística no tiene datos. */
const DASH = "—";

/** Minutos por episodio cuando `episodeRuntime` es null/undefined (D-S13). */
const DEFAULT_EPISODE_RUNTIME = 45;

// -------------------------------------------------------------
// Etiquetas y opciones de UI (UI-S12, UI-S05)
// -------------------------------------------------------------

/**
 * Estado interno (inglés, DB-S01) → etiqueta visible (UI-S12, AC-S09).
 * Nunca debe mostrarse el valor interno en la interfaz.
 */
export const STATUS_LABELS = Object.freeze({
  watchlist: "Pendiente",
  watching: "Viendo",
  watched: "Completada",
  dropped: "Abandonada",
});

/** Estados en el orden de los selectores de la ficha (UI-S06). */
export const STATUS_OPTIONS = Object.freeze(
  ["watchlist", "watching", "watched", "dropped"].map((value) =>
    Object.freeze({ value, label: STATUS_LABELS[value] })
  )
);

/**
 * Estado crudo de TMDB → etiqueta visible (UI-S12). Cualquier valor no
 * contemplado (o `null`) se muestra como «—», nunca en inglés.
 */
export const TMDB_STATUS_LABELS = Object.freeze({
  "Returning Series": "En emisión",
  Ended: "Finalizada",
  Canceled: "Cancelada",
  "In Production": "En producción",
});

/**
 * Etiqueta española de un estado de TMDB.
 *
 * @param {unknown} raw
 * @returns {string} Etiqueta conocida o «—».
 */
export function tmdbStatusLabel(raw) {
  if (typeof raw !== "string") return DASH;
  const key = raw.trim();
  return Object.prototype.hasOwnProperty.call(TMDB_STATUS_LABELS, key)
    ? TMDB_STATUS_LABELS[key]
    : DASH;
}

/**
 * Opciones del selector de estado de «Mi biblioteca» (UI-S05).
 * `favorites` es un pseudofiltro (`isFavorite === true`), no un estado.
 */
export const LIBRARY_STATUS_OPTIONS = Object.freeze([
  Object.freeze({ value: "", label: "Todos" }),
  Object.freeze({ value: "watchlist", label: "Pendientes" }),
  Object.freeze({ value: "watching", label: "Viendo" }),
  Object.freeze({ value: "watched", label: "Completadas" }),
  Object.freeze({ value: "dropped", label: "Abandonadas" }),
  Object.freeze({ value: "favorites", label: "Favoritas" }),
]);

/** Orden por defecto de la biblioteca (UI-S05). */
export const DEFAULT_SORT_KEY = "addedAt";

/**
 * Claves y etiquetas de orden (ALG-S02, UI-S05). El primer elemento es
 * el orden por defecto. `direction` describe el sentido primario; los
 * nulls siempre quedan al final.
 */
export const SORT_OPTIONS = Object.freeze([
  Object.freeze({
    value: "addedAt",
    label: "Fecha de añadido",
    direction: "desc",
  }),
  Object.freeze({
    value: "lastWatchedAt",
    label: "Último episodio visto",
    direction: "desc",
  }),
  Object.freeze({
    value: "progress",
    label: "Progreso",
    direction: "desc",
  }),
  Object.freeze({
    value: "userRating",
    label: "Mi puntuación",
    direction: "desc",
  }),
  Object.freeze({
    value: "tmdbRating",
    label: "Puntuación TMDB",
    direction: "desc",
  }),
  Object.freeze({
    value: "firstAirYear",
    label: "Año de estreno",
    direction: "desc",
  }),
  Object.freeze({
    value: "name",
    label: "Título (A-Z)",
    direction: "asc",
  }),
]);

const SORT_KEYS = new Set(SORT_OPTIONS.map((option) => option.value));

const SORT_DIRECTIONS = new Map(
  SORT_OPTIONS.map((option) => [option.value, option.direction])
);

// -------------------------------------------------------------
// Diccionario de géneros de TV (D-S08)
// -------------------------------------------------------------

/**
 * Diccionario estático id de género de TV de TMDB → nombre es-ES
 * (D-S08). Son ids de TV, distintos de los de cine. Se usa tanto en el
 * filtro de la biblioteca como en el alta manual.
 */
export const TV_GENRES_ES = Object.freeze({
  10759: "Acción y aventura",
  16: "Animación",
  35: "Comedia",
  80: "Crimen",
  99: "Documental",
  18: "Drama",
  10751: "Familia",
  10765: "Ciencia ficción y fantasía",
  10764: "Realidad",
  10767: "Programas de entrevistas",
  10768: "Guerra y política",
  37: "Western",
});

/** El mismo diccionario como lista de `{ id, label }` para los selectores. */
export const TV_GENRE_OPTIONS = Object.freeze(
  [
    10759, 16, 35, 80, 99, 18, 10751, 10765, 10764, 10767, 10768, 37,
  ].map((id) => Object.freeze({ id, label: TV_GENRES_ES[id] }))
);

/** Etiqueta española de un género de TV o `null` si no está en el mapa. */
export function genreLabel(genreId) {
  const id = toOptionalInteger(genreId);
  if (id === null) return null;
  return Object.prototype.hasOwnProperty.call(TV_GENRES_ES, id)
    ? TV_GENRES_ES[id]
    : null;
}

// -------------------------------------------------------------
// Filtros por defecto (UI-S05)
// -------------------------------------------------------------

/** Filtros de la biblioteca sin aplicar (UI-S05). */
export const DEFAULT_LIBRARY_FILTERS = Object.freeze({
  query: "",
  status: "",
  favorite: false,
  genreId: null,
  collectionId: "",
  ratingMin: null,
  ratingMax: null,
  sort: DEFAULT_SORT_KEY,
});

// -------------------------------------------------------------
// Helpers de normalización
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Número opcional de un control de formulario. Acepta coma decimal
 * («7,5») además de punto. Vacío o inválido se trata como no fijado.
 *
 * @param {unknown} value
 * @returns {number|null}
 */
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

/**
 * Entero opcional (por ejemplo el id de género de un `<select>`).
 *
 * @param {unknown} value
 * @returns {number|null}
 */
function toOptionalInteger(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed);
    return Number.isInteger(parsed) ? parsed : null;
  }

  return null;
}

/** Contador defensivo: entero no negativo; cualquier otra cosa cuenta 0. */
function toCount(value) {
  const parsed = toSortableNumber(value);
  if (parsed === null || parsed < 0) return 0;
  return Math.trunc(parsed);
}

/**
 * Texto de búsqueda comparable: NFD, sin marcas diacríticas, en
 * minúsculas y sin espacios en los extremos (ALG-S02).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .trim();
}

/**
 * Normalización compartida por los stores para los campos de persona
 * (D-SBC-1b): `String(value ?? "").trim().toLowerCase()`. Tolerante a
 * `null`, `undefined` y valores no textuales; puro dato de comparación
 * (SEC-SBC-2).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizePersonText(value) {
  return String(value ?? "").trim().toLowerCase();
}

/**
 * `true` si el campo de persona contiene la query normalizada como
 * subcadena sin distinguir mayúsculas (ALG-SBC-2, D-SBC-1a/b). Los
 * campos concretos están en código, nunca llegan del usuario
 * (SEC-SBC-2).
 *
 * @param {unknown} personField
 * @param {string} normalizedQuery
 * @returns {boolean}
 */
function matchesPersonField(personField, normalizedQuery) {
  if (normalizedQuery === "") return false;
  return normalizePersonText(personField).includes(normalizedQuery);
}

/** Nombre no vacío o `null` (los nombres vacíos también van al final). */
function normalizeName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name === "" ? null : name;
}

/** Año, nota o contador ordenable; valores no numéricos cuentan como null. */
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
 * números o cadenas ISO a milisegundos ordenables. Lo no reconocido se
 * considera null.
 *
 * @param {unknown} value
 * @returns {number|null}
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

/**
 * Formatea con un decimal y coma decimal española (ALG-S01). Se
 * redondea comercialmente antes de formatear para que 7,75 se muestre
 * como «7,8» y 8 como «8,0» (AC-S26).
 *
 * @param {number} value
 * @returns {string}
 */
const oneDecimalFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatOneDecimal(value) {
  const rounded = Math.round(value * 10) / 10;
  return oneDecimalFormatter.format(rounded);
}

const nameCollator = new Intl.Collator("es-ES");

/** Compara dos nombres con la colación es-ES; los vacíos van al final. */
function compareNames(a, b) {
  const nameA = normalizeName(a?.name);
  const nameB = normalizeName(b?.name);

  if (nameA === null && nameB === null) return 0;
  if (nameA === null) return 1;
  if (nameB === null) return -1;
  return nameCollator.compare(nameA, nameB);
}

// -------------------------------------------------------------
// ALG-S01 — Estadísticas de la biblioteca (AC-S26)
// -------------------------------------------------------------

/**
 * Calcula la barra de estadísticas a partir del snapshot de la
 * biblioteca (ALG-S01, AC-S26).
 *
 * Los recuentos son números; las horas y ambas medias se devuelven ya
 * redondeadas a 1 decimal y formateadas con coma es-ES para pintarlas
 * tal cual. Con la biblioteca vacía todas las cifras son «—».
 *
 * Horas: `watchedEpisodesCount × (episodeRuntime ?? 45) / 60`. El
 * respaldo de 45 min aplica solo si `episodeRuntime` es null o
 * undefined; un 0, un negativo o NaN se usan tal cual (ALG-S01).
 *
 * @param {Array<Record<string, unknown>>} series
 * @returns {{
 *   completedCount: number|string,
 *   watchingCount: number|string,
 *   totalEpisodes: number|string,
 *   favoriteEpisodes: number|string,
 *   totalHours: string,
 *   pendingCount: number|string,
 *   avgUserRating: string,
 *   avgTmdbRating: string
 * }}
 */
export function computeSeriesStats(series) {
  const list = Array.isArray(series) ? series : [];

  if (list.length === 0) {
    return {
      completedCount: DASH,
      watchingCount: DASH,
      totalEpisodes: DASH,
      favoriteEpisodes: DASH,
      totalHours: DASH,
      pendingCount: DASH,
      avgUserRating: DASH,
      avgTmdbRating: DASH,
    };
  }

  let completedCount = 0;
  let watchingCount = 0;
  let pendingCount = 0;
  let totalEpisodes = 0;
  let favoriteEpisodes = 0;
  let runtimeMinutes = 0;
  let userRatingSum = 0;
  let userRatingCount = 0;
  let tmdbRatingSum = 0;
  let tmdbRatingCount = 0;

  for (const item of list) {
    if (!isPlainObject(item)) continue;

    if (item.status === "watched") completedCount += 1;
    else if (item.status === "watching") watchingCount += 1;
    else if (item.status === "watchlist") pendingCount += 1;

    const watchedEpisodes = toCount(item.watchedEpisodesCount);
    totalEpisodes += watchedEpisodes;
    favoriteEpisodes += toCount(item.favoriteEpisodesCount);

    // Regla estricta de ALG-S01: `episodeRuntime ?? 45`. El valor por
    // defecto solo aplica a null/undefined; 0, negativos o NaN se
    // respetan tal cual y no se sustituyen por 45.
    const runtime = item.episodeRuntime ?? DEFAULT_EPISODE_RUNTIME;
    runtimeMinutes += watchedEpisodes * runtime;

    if (typeof item.userRating === "number" && Number.isFinite(item.userRating)) {
      userRatingSum += item.userRating;
      userRatingCount += 1;
    }

    if (typeof item.tmdbRating === "number" && Number.isFinite(item.tmdbRating)) {
      tmdbRatingSum += item.tmdbRating;
      tmdbRatingCount += 1;
    }
  }

  return {
    completedCount,
    watchingCount,
    totalEpisodes,
    favoriteEpisodes,
    totalHours: formatOneDecimal(runtimeMinutes / 60),
    pendingCount,
    avgUserRating:
      userRatingCount > 0
        ? formatOneDecimal(userRatingSum / userRatingCount)
        : DASH,
    avgTmdbRating:
      tmdbRatingCount > 0
        ? formatOneDecimal(tmdbRatingSum / tmdbRatingCount)
        : DASH,
  };
}

// -------------------------------------------------------------
// ALG-S02 — Filtros de cliente (AC-S24)
// -------------------------------------------------------------

/**
 * @typedef {Object} SeriesLibraryFilters
 * @property {string} [query] Búsqueda sobre `name` y `originalName`.
 * @property {string} [status] Estado interno, "" o "favorites".
 * @property {boolean} [favorite] Pseudofiltro equivalente a "favorites".
 * @property {number|string|null} [genreId] Id de género de TV.
 * @property {string} [collectionId] Id de colección.
 * @property {number|string|null} [ratingMin] Extremo inferior 0–10.
 * @property {number|string|null} [ratingMax] Extremo superior 0–10.
 */

/**
 * Filtra en cliente la biblioteca (ALG-S02, AC-S24). Los filtros se
 * combinan con AND. Los extremos del rango de nota son inclusivos; si
 * alguno está fijado, las series con `userRating` nulo se excluyen.
 *
 * @param {Array<Record<string, unknown>>} series
 * @param {SeriesLibraryFilters} [filters]
 * @returns {Array<Record<string, unknown>>}
 */
export function filterSeries(series, filters = {}) {
  const list = Array.isArray(series) ? series : [];
  const input = isPlainObject(filters) ? filters : {};

  const query = normalizeSearchText(input.query);
  const personQuery = normalizePersonText(input.query);

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "";
  const statusFilter =
    rawStatus !== "" && rawStatus !== "favorites" ? rawStatus : null;
  const wantsFavorite = input.favorite === true || rawStatus === "favorites";

  const genreId = toOptionalInteger(input.genreId);
  const collectionId =
    typeof input.collectionId === "string" ? input.collectionId.trim() : "";
  const ratingMin = toOptionalNumber(input.ratingMin);
  const ratingMax = toOptionalNumber(input.ratingMax);
  const hasRatingRange = ratingMin !== null || ratingMax !== null;

  return list.filter((item) => {
    if (!isPlainObject(item)) return false;

    if (statusFilter !== null && item.status !== statusFilter) return false;

    if (wantsFavorite && item.isFavorite !== true) return false;

    if (genreId !== null) {
      const genreIds = Array.isArray(item.genreIds)
        ? item.genreIds.map((id) => toOptionalInteger(id))
        : [];
      if (!genreIds.includes(genreId)) return false;
    }

    if (collectionId !== "") {
      const collectionIds = Array.isArray(item.collectionIds)
        ? item.collectionIds
        : [];
      if (!collectionIds.includes(collectionId)) return false;
    }

    if (hasRatingRange) {
      const rating =
        typeof item.userRating === "number" && Number.isFinite(item.userRating)
          ? item.userRating
          : null;

      if (rating === null) return false;
      if (ratingMin !== null && rating < ratingMin) return false;
      if (ratingMax !== null && rating > ratingMax) return false;
    }

    if (query !== "") {
      const haystack = normalizeSearchText(
        `${item.name ?? ""} ${item.originalName ?? ""}`
      );
      const matchesTitle = haystack.includes(query);
      const matchesCreator = matchesPersonField(item.creator, personQuery);
      const matchesDirector = matchesPersonField(item.director, personQuery);
      if (!matchesTitle && !matchesCreator && !matchesDirector) return false;
    }

    return true;
  });
}

// -------------------------------------------------------------
// ALG-S02 — Orden de cliente (AC-S25)
// -------------------------------------------------------------

/**
 * Razón de progreso `watchedEpisodesCount / numberOfEpisodes`
 * (ALG-S02). Sin `numberOfEpisodes` válido no hay valor ordenable:
 * devuelve `null` y la serie queda al final (AC-S25).
 *
 * @param {Record<string, unknown>} item
 * @returns {number|null}
 */
function progressValue(item) {
  const numberOfEpisodes = toSortableNumber(item.numberOfEpisodes);
  if (
    numberOfEpisodes === null ||
    numberOfEpisodes <= 0 ||
    !Number.isFinite(numberOfEpisodes)
  ) {
    return null;
  }
  return toCount(item.watchedEpisodesCount) / numberOfEpisodes;
}

/** Valor primario de ordenación para una clave de ALG-S02. */
function sortableValue(item, key) {
  if (!isPlainObject(item)) return null;

  if (key === "addedAt" || key === "lastWatchedAt") {
    return toSortableMillis(item[key]);
  }

  if (key === "progress") return progressValue(item);

  return toSortableNumber(item[key]);
}

/**
 * Ordena una copia de la biblioteca (ALG-S02, AC-S25).
 *
 * - `addedAt`, `lastWatchedAt`, `progress`, `userRating`, `tmdbRating` y
 *   `firstAirYear`: descendente.
 * - `name`: ascendente con `Intl.Collator("es-ES")`.
 * - Los valores ausentes o null quedan siempre al final, también en
 *   `progress` cuando `numberOfEpisodes` es nulo.
 * - Desempate: nombre ascendente con colación es-ES.
 *
 * @param {Array<Record<string, unknown>>} series
 * @param {string} [sortKey]
 * @returns {Array<Record<string, unknown>>}
 */
export function sortSeries(series, sortKey = DEFAULT_SORT_KEY) {
  const list = Array.isArray(series) ? series.slice() : [];
  const key = SORT_KEYS.has(sortKey) ? sortKey : DEFAULT_SORT_KEY;
  const direction = SORT_DIRECTIONS.get(key) ?? "desc";

  return list.sort((a, b) => {
    if (key === "name") return compareNames(a, b);

    const valueA = sortableValue(a, key);
    const valueB = sortableValue(b, key);

    // Nulls siempre al final, en ambos sentidos.
    if (valueA === null && valueB === null) return compareNames(a, b);
    if (valueA === null) return 1;
    if (valueB === null) return -1;

    if (valueA === valueB) return compareNames(a, b);

    const ascending = valueA < valueB ? -1 : 1;
    return direction === "asc" ? ascending : -ascending;
  });
}

// -------------------------------------------------------------
// ALG-S03 — Clave de episodio y posición actual (AC-S11, AC-S12)
// -------------------------------------------------------------

/** Temporada/episodio con dos dígitos (los números mayores conservan cifras). */
function pad2(value) {
  return String(value).padStart(2, "0");
}

const EPISODE_KEY_PATTERN = /^S(\d+)E(\d+)$/;

/**
 * Clave estándar de un episodio: `S` + temporada a 2 dígitos + `E` +
 * episodio a 2 dígitos, en mayúsculas (ALG-S03). Es el id del documento
 * `episodes/{episodeKey}`.
 *
 * @param {number|string} season
 * @param {number|string} episode
 * @returns {string}
 * @throws {TypeError} Si temporada o episodio no son enteros ≥ 1.
 */
export function episodeKey(season, episode) {
  const seasonNumber = toOptionalInteger(season);
  const episodeNumber = toOptionalInteger(episode);

  if (seasonNumber === null || seasonNumber < 1) {
    throw new TypeError("Número de temporada no válido.");
  }
  if (episodeNumber === null || episodeNumber < 1) {
    throw new TypeError("Número de episodio no válido.");
  }

  return `S${pad2(seasonNumber)}E${pad2(episodeNumber)}`;
}

/**
 * @typedef {Object} EpisodePosition
 * @property {number} season Temporada del siguiente episodio.
 * @property {number} episode Episodio del siguiente episodio.
 * @property {number} currentSeason Alias de `season` (DB-S01).
 * @property {number} currentEpisode Alias de `episode` (DB-S01).
 */

/**
 * Primera posición `(temporada, episodio)` en orden natural que no está
 * vista (ALG-S03, AC-S11, AC-S12).
 *
 * - Sin episodios vistos devuelve `(1, 1)`.
 * - Si todo está visto devuelve la posición siguiente a la última.
 * - `seasonLengths` es el número de episodios conocidos por temporada
 *   (objeto o `Map` con la temporada como clave). Si una temporada no
 *   aparece, se usa el máximo episodio visto de esa temporada.
 * - Las claves vistas se aceptan como `Set`, array o cualquier iterable,
 *   en formato `S01E01` (también se tolera `S1E1`).
 *
 * @param {Iterable<string>} watchedKeys
 * @param {Record<string|number, number>|Map<number, number>} [seasonLengths]
 * @returns {EpisodePosition}
 */
export function computeCurrentEpisode(watchedKeys, seasonLengths) {
  /** @type {Map<number, Set<number>>} */
  const watchedBySeason = new Map();
  let maxWatchedSeason = 0;

  const iterable =
    watchedKeys !== null &&
    watchedKeys !== undefined &&
    typeof watchedKeys !== "string" &&
    typeof watchedKeys[Symbol.iterator] === "function"
      ? watchedKeys
      : [];

  for (const rawKey of iterable) {
    if (typeof rawKey !== "string") continue;
    const match = EPISODE_KEY_PATTERN.exec(rawKey.trim().toUpperCase());
    if (match === null) continue;

    const season = Number(match[1]);
    const episode = Number(match[2]);
    if (!Number.isInteger(season) || !Number.isInteger(episode)) continue;
    if (season < 1 || episode < 1) continue;

    let episodes = watchedBySeason.get(season);
    if (episodes === undefined) {
      episodes = new Set();
      watchedBySeason.set(season, episodes);
    }
    episodes.add(episode);
    if (season > maxWatchedSeason) maxWatchedSeason = season;
  }

  if (watchedBySeason.size === 0) {
    return { season: 1, episode: 1, currentSeason: 1, currentEpisode: 1 };
  }

  /** Longitud conocida por temporada, normalizada. */
  const knownLengths = new Map();
  const lengthEntries =
    seasonLengths instanceof Map
      ? [...seasonLengths.entries()]
      : isPlainObject(seasonLengths) || Array.isArray(seasonLengths)
        ? Object.entries(seasonLengths)
        : [];

  for (const [rawSeason, rawLength] of lengthEntries) {
    const season = toOptionalInteger(rawSeason);
    const length = toOptionalInteger(rawLength);
    if (season === null || season < 1 || length === null || length < 0) {
      continue;
    }
    knownLengths.set(season, length);
  }

  const maxKnownSeason = knownLengths.size > 0
    ? Math.max(...knownLengths.keys())
    : 0;
  const lastSeason = Math.max(1, maxWatchedSeason, maxKnownSeason);

  /** Longitud efectiva: la de TMDB o el máximo episodio visto. */
  function seasonLength(season) {
    const known = knownLengths.get(season);
    if (known !== undefined) return known;
    const episodes = watchedBySeason.get(season);
    if (episodes === undefined) return 0;
    return Math.max(...episodes);
  }

  for (let season = 1; season <= lastSeason; season += 1) {
    const length = seasonLength(season);
    const episodes = watchedBySeason.get(season);

    for (let episode = 1; episode <= length; episode += 1) {
      if (episodes === undefined || !episodes.has(episode)) {
        return { season, episode, currentSeason: season, currentEpisode: episode };
      }
    }
  }

  // Todo visto: posición siguiente a la última.
  const finalEpisode = seasonLength(lastSeason) + 1;
  return {
    season: lastSeason,
    episode: finalEpisode,
    currentSeason: lastSeason,
    currentEpisode: finalEpisode,
  };
}

// -------------------------------------------------------------
// ALG-S04 — Nota personal 0–10 con paso 0,5 (AC-S15)
// -------------------------------------------------------------

/** Mensaje exacto que la UI muestra al rechazar una nota (ALG-S04). */
export const USER_RATING_ERROR_MESSAGE =
  "Introduce una nota entre 0 y 10, en medios puntos.";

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
 * Convierte el valor de un campo de nota a `number | null` (ALG-S04,
 * AC-S15).
 *
 * Acepta «7,5» y «7.5». Vacío, `null` o `undefined` devuelven `null`.
 * Un valor no numérico, fuera de 0–10 o que no sea múltiplo de 0,5
 * lanza `UserRatingError` con el mensaje en español; en ese caso no se
 * guarda nada.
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

// -------------------------------------------------------------
// Filtros normalizados (UI-S05)
// -------------------------------------------------------------

/**
 * Crea una copia normalizada de los filtros de la biblioteca. Los
 * valores desconocidos vuelven a su valor por defecto.
 *
 * @param {Partial<SeriesLibraryFilters & { sort?: string }>} [overrides]
 * @returns {{
 *   query: string,
 *   status: string,
 *   favorite: boolean,
 *   genreId: number|null,
 *   collectionId: string,
 *   ratingMin: number|null,
 *   ratingMax: number|null,
 *   sort: string
 * }}
 */
export function createLibraryFilters(overrides = {}) {
  const input = isPlainObject(overrides) ? overrides : {};

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "";
  const status = LIBRARY_STATUS_OPTIONS.some(
    (option) => option.value === rawStatus
  )
    ? rawStatus
    : "";

  return {
    query: typeof input.query === "string" ? input.query : "",
    status,
    favorite: input.favorite === true,
    genreId: toOptionalInteger(input.genreId),
    collectionId:
      typeof input.collectionId === "string"
        ? input.collectionId.trim()
        : "",
    ratingMin: toOptionalNumber(input.ratingMin),
    ratingMax: toOptionalNumber(input.ratingMax),
    sort: SORT_KEYS.has(input.sort) ? input.sort : DEFAULT_SORT_KEY,
  };
}

// -------------------------------------------------------------
// ALG-CX01 — Filtrado de episodios placeholder (REQ-CX01, Q-CX01)
//
// Pipeline puro y determinista: no toca el DOM, no hace red, no
// importa Firebase y no muta la entrada. Reglas de descarte:
//
//   - ALG-CX01-R1: `title.trim() === ""`.
//   - ALG-CX01-R2: título normalizado «TBA» o «To Be Announced»
//     (sin distinguir mayúsculas).
//   - ALG-CX01-R3: título que casa con `/^Episodio\s+\d+$/i` sin
//     `airDate` y sin `synopsis`.
//   - ALG-CX01-R4: una temporada con 0 episodios válidos se excluye
//     del resultado y, por tanto, del selector de temporadas.
// -------------------------------------------------------------

/**
 * Fila de episodio normalizada (ALG-CX01).
 *
 * @typedef {Object} EpisodeRow
 * @property {string} [id] Id estable del episodio (opcional).
 * @property {number} season Número de temporada.
 * @property {number} episodeNumber Número de episodio.
 * @property {string} title Título del episodio.
 * @property {string|null} [airDate] Fecha de emisión ISO «yyyy-mm-dd» o `null`.
 * @property {string} [synopsis] Sinopsis breve ("" permitido).
 */

/** Títulos «sin título» reconnoscibles (ALG-CX01-R2). */
const PLACEHOLDER_TITLES = new Set(["tba", "to be announced"]);

/** Título genérico numerado: «Episodio 12» (ALG-CX01-R3). */
const GENERIC_EPISODE_TITLE_PATTERN = /^Episodio\s+\d+$/i;

/**
 * Título comparable: texto recortado, con espacios colapsados y en
 * minúsculas. Un título que no es texto se trata como vacío.
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeEpisodeTitle(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("es-ES");
}

/**
 * Sinopsis comparable: texto recortado ("" si no hay sinopsis).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeEpisodeSynopsis(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

/**
 * `true` si el episodio no tiene fecha de emisión (`null`, `undefined`
 * o texto vacío).
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function hasNoEpisodeAirDate(value) {
  if (value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  return value.trim() === "";
}

/**
 * Número de episodio ordenable; los ausentes quedan al final.
 *
 * @param {Record<string, unknown>} row
 * @returns {number}
 */
function episodeNumberOf(row) {
  const number = toOptionalInteger(row?.episodeNumber);
  return number === null ? Number.MAX_SAFE_INTEGER : number;
}

/**
 * `true` si el episodio es un placeholder y debe descartarse
 * (ALG-CX01-R1..R3).
 *
 * - Título vacío tras recortar (R1).
 * - Título «TBA» o «To Be Announced» sin distinguir mayúsculas (R2).
 * - Título del tipo «Episodio 12» **y** sin fecha de emisión **y** sin
 *   sinopsis (R3). Si tiene fecha o sinopsis, el episodio se conserva.
 *
 * La función es pura: no muta el episodio ni depende del DOM.
 *
 * @param {EpisodeRow} ep
 * @returns {boolean}
 */
export function isPlaceholderEpisode(ep) {
  const rawTitle = typeof ep?.title === "string" ? ep.title.trim() : "";

  // ALG-CX01-R1: título vacío.
  if (rawTitle === "") return true;

  // ALG-CX01-R2: «TBA» / «To Be Announced» (case-insensitive).
  if (PLACEHOLDER_TITLES.has(normalizeEpisodeTitle(rawTitle))) return true;

  // ALG-CX01-R3: «Episodio 12» sin fecha de emisión y sin sinopsis.
  if (
    GENERIC_EPISODE_TITLE_PATTERN.test(rawTitle) &&
    hasNoEpisodeAirDate(ep?.airDate) &&
    normalizeEpisodeSynopsis(ep?.synopsis) === ""
  ) {
    return true;
  }

  return false;
}

/**
 * Agrupa los episodios válidos por temporada (ALG-CX01).
 *
 * - Descarta los placeholders (ALG-CX01-R1..R3).
 * - No muta la entrada: devuelve un `Map` y unos arrays nuevos.
 * - Las temporadas sin episodios válidos no aparecen en el `Map`
 *   (ALG-CX01-R4).
 * - Orden determinista: temporadas ascendentes y, dentro de cada una,
 *   episodios por número ascendente (a igualdad se respeta el orden de
 *   entrada).
 *
 * @param {EpisodeRow[]} rows
 * @returns {Map<number, EpisodeRow[]>}
 */
export function filteredEpisodeRows(rows) {
  const list = Array.isArray(rows) ? rows : [];

  /** @type {Map<number, EpisodeRow[]>} */
  const bySeason = new Map();

  for (const row of list) {
    if (!isPlainObject(row)) continue;
    if (isPlaceholderEpisode(row)) continue;

    const season = toOptionalInteger(row.season);
    if (season === null || season < 0) continue;

    const bucket = bySeason.get(season);
    if (bucket === undefined) bySeason.set(season, [row]);
    else bucket.push(row);
  }

  /** @type {Map<number, EpisodeRow[]>} */
  const result = new Map();

  for (const season of [...bySeason.keys()].sort((a, b) => a - b)) {
    const episodes = (bySeason.get(season) ?? []).slice();
    episodes.sort((a, b) => episodeNumberOf(a) - episodeNumberOf(b));
    result.set(season, episodes);
  }

  return result;
}

/**
 * Números de temporada con al menos un episodio válido, ordenados de
 * forma ascendente (ALG-CX01-R4). Las temporadas con 0 episodios
 * válidos quedan excluidas.
 *
 * @param {EpisodeRow[]} rows
 * @returns {number[]}
 */
export function validSeasonNumbers(rows) {
  return [...filteredEpisodeRows(rows).keys()].sort((a, b) => a - b);
}

// -------------------------------------------------------------
// REQ-CX05 / ALG-CX02 / D-CX02 — Filtro «Pendientes» de la sección
//
// El chip «Pendientes» (UI-CX06) alterna un filtro booleano que vive
// en este módulo: es la única fuente de verdad (D-CX02). La vista
// lee el estado al pintar y llama a `togglePendingFilter()` al
// pulsar; nada aquí toca el DOM ni escribe en Firestore.
//
// En `series` una serie está pendiente cuando su estado es
// `"watchlist"` (ALG-CX02). Este bloque es independiente del pipeline
// de episodios de ALG-CX01: no lo modifica ni lo solapa.
// -------------------------------------------------------------

/** Sección de catálogo que describe este módulo (ALG-CX02). */
export const CATALOG_SECTION = "series";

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
 * @param {string} section Sección del catálogo (`"series"`, ...).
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
// REQ-CSM-1 — Fusión del catálogo con la biblioteca del usuario
//
// Helper puro y compartido por los dominios (contrato C-1..C-7):
//   - No hace I/O, no toca el DOM ni el estado global: la misma
//     entrada produce siempre la misma salida (C-1).
//   - El identificador externo se normaliza SIEMPRE a texto antes
//     de consultar el índice (C-2, D-CSM-1).
//   - Los datos personales de la biblioteca ganan sobre los del
//     catálogo (C-3, D-CSM-3).
//   - El objeto del catálogo se devuelve intacto: nunca se muta
//     (C-4).
//   - `status`, `rating` y `progress` se propagan verbatim, sin
//     normalizar ni convertir de escala (C-7, D-CSM-7).
// -------------------------------------------------------------

/**
 * @typedef {Object} SeriesLibraryItem
 * @property {string} docId Id del documento de Firestore.
 * @property {string|null} status Estado interno de la biblioteca,
 *   propagado verbatim (sin normalizar).
 * @property {boolean} isFavorite Marca de favorita.
 * @property {number|null} rating Nota personal, propagada verbatim.
 * @property {number|null} progress Episodio actual, propagado
 *   verbatim; `null` si la entrada no lo registra (tabla R1c).
 * @property {string} notes Reseña personal; `""` si está vacía.
 * @property {number} addedAt Fecha de alta en epoch ms.
 * @property {number} watchCount Episodios vistos.
 */

/**
 * @typedef {Object} SeriesCatalogMergeResult
 * @property {unknown} catalog Objeto del catálogo remoto intacto.
 * @property {SeriesLibraryItem|null} libraryItem Entrada de la
 *   biblioteca; `null` si el id externo no está en el índice.
 * @property {boolean} isTracked `true` si hay `libraryItem`.
 */

/**
 * Identificador externo (id de TMDB) de un item del catálogo o de la
 * biblioteca. Se normaliza a texto antes de tocar el índice: el
 * número y su forma textual son la misma clave (C-2, D-CSM-1).
 *
 * @param {unknown} item
 * @returns {string|null}
 */
function seriesExternalId(item) {
  if (!isPlainObject(item)) return null;

  const tmdbId = item.tmdbId;
  if (typeof tmdbId === "number" && Number.isFinite(tmdbId)) return tmdbId;
  if (typeof tmdbId === "string" && tmdbId.trim() !== "") {
    const parsed = Number(tmdbId.trim());
    if (Number.isFinite(parsed)) return parsed;
  }

  const id = item.id;
  if (typeof id === "number" && Number.isFinite(id)) return id;
  if (typeof id === "string" && /^\d+$/.test(id.trim())) return Number(id.trim());

  return null;
}

/**
 * Normaliza una entrada de la biblioteca al contrato común de fusión
 * (REQ-CSM-1). Los valores se copian tal cual: no se normalizan ni
 * se convierten de escala (C-7, D-CSM-7).
 *
 * @param {Record<string, unknown>} entry
 * @returns {SeriesLibraryItem}
 */
function toSeriesLibraryItem(entry) {
  const rating =
    typeof entry.rating === "number" && Number.isFinite(entry.rating)
      ? entry.rating
      : typeof entry.userRating === "number" && Number.isFinite(entry.userRating)
        ? entry.userRating
        : null;

  // Tabla R1c: en series el progreso es el episodio actual; `null`
  // si la entrada no lo registra.
  const progress =
    typeof entry.progress === "number" && Number.isFinite(entry.progress)
      ? entry.progress
      : typeof entry.currentEpisode === "number" &&
          Number.isFinite(entry.currentEpisode)
        ? entry.currentEpisode
        : null;

  const notes =
    typeof entry.notes === "string"
      ? entry.notes
      : typeof entry.userReview === "string"
        ? entry.userReview
        : typeof entry.review === "string"
          ? entry.review
          : "";

  const addedAt =
    typeof entry.addedAt === "number" && Number.isFinite(entry.addedAt)
      ? entry.addedAt
      : 0;

  const watchCount =
    typeof entry.watchedEpisodesCount === "number" &&
    Number.isFinite(entry.watchedEpisodesCount)
      ? entry.watchedEpisodesCount
      : typeof entry.watchCount === "number" && Number.isFinite(entry.watchCount)
        ? entry.watchCount
        : 0;

  return {
    docId: typeof entry.id === "string" ? entry.id : "",
    status: typeof entry.status === "string" ? entry.status : null,
    isFavorite: entry.isFavorite === true,
    rating,
    progress,
    notes,
    addedAt,
    watchCount,
  };
}

/**
 * Fusiona los metadatos remotos de TMDB con los datos personales de
 * la biblioteca (REQ-CSM-1, AC-CSM-6).
 *
 * El resolver se invoca SIEMPRE con `String(externalId)`: la clave
 * del índice es textual y comparar `Number` con `String` es la causa
 * del bug que se corrige (C-2, D-CSM-1). El resolver se inyecta, así
 * que el helper no depende de ninguna fuente concreta (D-CSM-4).
 *
 * El resultado nunca muta el `catalogItem` ni la entrada del índice
 * (C-4) y la biblioteca gana en cualquier colisión de campos
 * (C-3): el catálogo solo aporta metadatos remotos.
 *
 * @template {unknown} TCatalog
 * @param {TCatalog} catalogItem Item crudo de la API.
 * @param {(externalId: string) => Record<string, unknown>|undefined} resolveLibraryEntry
 *   Resolvedor puro sobre el índice en memoria.
 * @returns {SeriesCatalogMergeResult}
 */
export function mergeCatalogWithLibraryItem(catalogItem, resolveLibraryEntry) {
  const catalog = catalogItem ?? null;

  const externalId = seriesExternalId(catalog);
  if (externalId === null || typeof resolveLibraryEntry !== "function") {
    return { catalog, libraryItem: null, isTracked: false };
  }

  const entry = resolveLibraryEntry(String(externalId));
  if (!isPlainObject(entry)) {
    // C-5: sin entrada en la biblioteca, el catálogo queda intacto.
    return { catalog, libraryItem: null, isTracked: false };
  }

  return { catalog, libraryItem: toSeriesLibraryItem(entry), isTracked: true };
}

// -------------------------------------------------------------
// NFR-S01 — Benchmark de rendimiento (solo desarrollo)
//
// Mide `computeSeriesStats` + `filterSeries` + `sortSeries` con 500
// documentos sintéticos: 20 repeticiones y p95 ≤ 100 ms. No amplía la
// API pública del módulo: se ejecuta a mano con
// `SERIES_BENCH=1 node js/series/seriesState.js` y no tiene efecto
// alguno al importar el módulo desde la vista o desde los tests.
//
// Valores de referencia registrados (27/11/2026, Node v24.14.1 en
// Windows y Chrome headless a 1280×900): p95 = 1,63 ms con 500
// documentos y 20 repeticiones; render inicial de `#series-section`
// tras pulsar «Series» = 47,2 ms con 500 tarjetas (repositorio
// sustituido por un stub sin red). Ambos valores están anotados en el
// PR de T-S15 (#112).
// -------------------------------------------------------------

/** Documentos sintéticos del benchmark (NFR-S01). */
const BENCHMARK_DOCUMENTS = 500;

/** Repeticiones del benchmark (NFR-S01). */
const BENCHMARK_REPETITIONS = 20;

/** Presupuesto de p95 en milisegundos (NFR-S01). */
const BENCHMARK_P95_BUDGET_MS = 100;

/**
 * Géneros de TV usados por los documentos sintéticos (D-S08): solo
 * ids presentes en `TV_GENRES_ES`.
 */
const BENCHMARK_GENRES = Object.freeze([18, 35, 80, 99, 10765]);

/** Estados internos barajados en la biblioteca sintética (DB-S01). */
const BENCHMARK_STATUSES = Object.freeze([
  "watched",
  "watching",
  "watchlist",
  "dropped",
]);

/**
 * Generador pseudoaleatorio determinista (LCG): el benchmark da el
 * mismo conjunto de documentos en cada ejecución.
 *
 * @param {number} [seed]
 * @returns {() => number} Número en [0, 1).
 */
function createBenchmarkRandom(seed = 20261127) {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

/**
 * Crea la biblioteca sintética de NFR-S01 con la forma de una serie
 * normalizada (`seriesRepository.normalizeSeries`).
 *
 * @param {number} [count]
 * @returns {Array<Record<string, unknown>>}
 */
function createBenchmarkSeries(count = BENCHMARK_DOCUMENTS) {
  const random = createBenchmarkRandom();
  const pick = (list) => list[Math.floor(random() * list.length)];
  const baseMillis = 1764547200000; // 2025-12-01T00:00:00Z
  const dayMillis = 86400000;
  const library = [];

  for (let index = 0; index < count; index += 1) {
    const numberOfEpisodes =
      random() < 0.15 ? null : 8 + Math.floor(random() * 80);
    const watchedEpisodesCount =
      numberOfEpisodes === null
        ? Math.floor(random() * 40)
        : Math.floor(random() * (numberOfEpisodes + 1));

    library.push({
      id: `bench-${String(index).padStart(4, "0")}`,
      name: `Serie ${index} ${pick(["Ámbar", "Ñandú", "Zeta", "Índigo"])}`,
      originalName: `Show ${index}`,
      status: pick(BENCHMARK_STATUSES),
      isFavorite: random() < 0.25,
      genreIds: [
        random() < 0.5 ? 18 : pick(BENCHMARK_GENRES),
        pick(BENCHMARK_GENRES),
      ],
      collectionIds: random() < 0.5 ? [`col-${1 + Math.floor(random() * 2)}`] : [],
      userRating: random() < 0.3 ? null : Math.round(random() * 20) / 2,
      tmdbRating: random() < 0.2 ? null : Math.round(random() * 100) / 10,
      addedAt: baseMillis - index * dayMillis,
      lastWatchedAt: random() < 0.3 ? null : baseMillis - index * dayMillis / 2,
      firstAirYear: 1990 + Math.floor(random() * 35),
      watchedEpisodesCount,
      favoriteEpisodesCount: Math.floor(random() * 10),
      numberOfEpisodes,
      episodeRuntime: random() < 0.3 ? null : 22 + Math.floor(random() * 40),
    });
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
 * Una pasada completa del pipeline de NFR-S01: estadísticas de la
 * biblioteca completa, filtro combinado (AC-S24) y orden por progreso
 * (AC-S25) sobre los 500 documentos.
 *
 * @param {Array<Record<string, unknown>>} library
 * @returns {{stats: Record<string, unknown>, filtered: number, sorted: number}}
 */
function runBenchmarkPipeline(library) {
  const stats = computeSeriesStats(library);

  // AC-S24: estado + género + colección + rango 8–10 (los cuatro a la vez).
  const combined = filterSeries(library, {
    status: "watched",
    genreId: 18,
    collectionId: "col-1",
    ratingMin: 8,
    ratingMax: 10,
  });

  // AC-S24: «Limpiar filtros» devuelve la lista completa.
  const cleared = filterSeries(library, {});

  // Búsqueda sobre `name` + `originalName` (normalización NFD).
  const searched = filterSeries(library, { query: "serie 4" });

  const sorted = sortSeries(library, "progress");

  return {
    stats,
    filtered: combined.length + cleared.length + searched.length,
    sorted: sorted.length,
  };
}

/**
 * Ejecuta el benchmark de NFR-S01 y devuelve las muestras en ms.
 *
 * @param {number} [repetitions]
 * @returns {{
 *   documents: number,
 *   repetitions: number,
 *   samples: number[],
 *   p95: number,
 *   max: number,
 *   median: number,
 *   budget: number,
 *   passed: boolean,
 *   filtered: number,
 *   sortVariants: number
 * }}
 */
function runSeriesBenchmark(repetitions = BENCHMARK_REPETITIONS) {
  const library = createBenchmarkSeries();

  // Sin `performance.now()` no hay resolución sub-milisegundo: usar
  // `Date.now()` falsearía las muestras, así que el benchmark aborta.
  if (
    typeof performance === "undefined" ||
    typeof performance.now !== "function"
  ) {
    throw new Error(
      "El benchmark de NFR-S01 requiere performance.now()."
    );
  }

  const now = () => performance.now();

  // Una pasada de calentamiento (JIT) que no entra en la muestra.
  const warmup = runBenchmarkPipeline(library);

  const samples = [];
  let lastResult = warmup;

  for (let index = 0; index < repetitions; index += 1) {
    const start = now();
    lastResult = runBenchmarkPipeline(library);
    samples.push(now() - start);
  }

  const p95 = benchmarkPercentile(samples, 0.95);
  const budget = BENCHMARK_P95_BUDGET_MS;

  return {
    documents: library.length,
    repetitions: samples.length,
    samples,
    p95,
    max: benchmarkPercentile(samples, 1),
    median: benchmarkPercentile(samples, 0.5),
    budget,
    passed: samples.length === BENCHMARK_REPETITIONS && p95 <= budget,
    filtered: lastResult.filtered,
    sortVariants: SORT_OPTIONS.length,
  };
}

/**
 * Punto de entrada manual del benchmark (NFR-S01). No se exporta: la
 * API pública del módulo no cambia.
 *
 * @returns {void}
 */
function reportSeriesBenchmark() {
  const result = runSeriesBenchmark();
  const label = result.passed ? "PASS" : "FAIL";
  const round = (value) => Math.round(value * 1000) / 1000;

  console.log(
    `[NFR-S01] ${label} p95=${round(result.p95)} ms ` +
      `(≤ ${result.budget} ms), mediana=${round(result.median)} ms, ` +
      `máx=${round(result.max)} ms, ${result.documents} documentos, ` +
      `${result.repetitions} repeticiones`
  );
  console.log(
    `[NFR-S01-JSON] ${JSON.stringify({
      documents: result.documents,
      repetitions: result.repetitions,
      p95Ms: round(result.p95),
      medianMs: round(result.median),
      maxMs: round(result.max),
      budgetMs: result.budget,
      passed: result.passed,
      filteredCount: result.filtered,
      samplesMs: result.samples.map(round),
    })}`
  );
}

// El benchmark solo se ejecuta al lanzar este módulo como script
// principal (`SERIES_BENCH=1 node js/series/seriesState.js`). La
// comprobación de `process.argv[1]` impide que se dispare al importarlo
// desde `seriesView.js`, los tests u otra herramienta.
const benchmarkEntryFile =
  typeof process !== "undefined" &&
  process &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === "string"
    ? process.argv[1]
    : "";

if (
  benchmarkEntryFile.endsWith("seriesState.js") &&
  process.env &&
  process.env.SERIES_BENCH === "1"
) {
  reportSeriesBenchmark();
}
