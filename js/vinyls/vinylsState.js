// =============================================================
// Estado y lógica pura de la sección Vinilos.
//
// Módulo ESM puro: no toca el DOM, no hace red y no importa Firebase
// ni nada de otras categorías. Es la capa que `vinylsRepository.js`,
// `vinylsView.js` y los tests comparten sin efectos secundarios.
//
//   - ALG-V01: `computeVinylsStats` calcula la barra de estadísticas.
//   - ALG-V02: `filterVinyls` y `sortVinyls` filtran y ordenan en
//     cliente (nulls al final, colación es-ES).
//   - ALG-V04: `parseUserRating`, `parsePrice`, `parseRpm` y
//     `parseReleaseYear` validan los campos numéricos del inventario
//     con mensajes en español.
//   - ALG-V10: `findDuplicateVinyl` deduplica en el orden
//     `barcode` → `discogsReleaseId` → `mbid` →
//     `artistNormalized` + `titleNormalized`.
//   - ALG-V11: `normalizeVinylDoc` completa los documentos heredados
//     con sus valores por defecto (solo lectura, nunca escribe).
//   - ALG-V13: `addTracksFromText` interpreta un tracklist pegado.
//   - `computeDecadeId` deriva el slug de década de `releaseYear`.
//   - UI-V12: mapas de etiquetas y opciones de estado, formato,
//     condición Goldmine, categorías de nota, décadas y orden.
//   - REQ-CX05, ALG-CX02, D-CX02, D-CX04: filtro directo
//     «Pendientes» (`pendingFilter`, `togglePendingFilter`) y
//     predicado puro `isPending` consciente de sección.
//
// Ninguna función de este módulo escribe en Firestore: las
// estadísticas, los filtros y el orden leen documentos ya
// normalizados y devuelven copias nuevas.
// =============================================================

/** Texto que se muestra cuando una estadística no tiene datos. */
const DASH = "—";

/** Tope de pistas del tracklist (DB-V01, ALG-V13). */
const MAX_TRACKS = 100;

/** Límites del modelo de datos (DB-V01, DB-V02). */
const MAX_GENRES = 10;
const MAX_TAGS = 20;
const MAX_COLLECTIONS = 50;

/** Estados de posesión válidos (DB-V01, UI-V12). */
const OWNERSHIP_VALUES = new Set(["owned", "wishlist", "ordered", "sold"]);

/** Formatos de vinilo válidos (DB-V01, UI-V12). */
const VINYL_FORMAT_VALUES = new Set(["LP", "2xLP", '12"', '7"', "EP"]);

/** Condiciones Goldmine válidas (DB-V01, UI-V12). */
const CONDITION_VALUES = new Set([
  "",
  "M",
  "NM",
  "VG+",
  "VG",
  "G+",
  "G",
  "F",
  "P",
]);

/** Revoluciones por minuto admitidas (DB-V01, ALG-V04). */
const RPM_VALUES = new Set([33, 45, 78]);

/** Orden por defecto de «Mi Colección» (UI-V05, ALG-V02). */
const DEFAULT_SORT_KEY = "addedAt";

// -------------------------------------------------------------
// Etiquetas y opciones de UI (UI-V12, UI-V05)
// -------------------------------------------------------------

/**
 * Estado interno de un vinilo (inglés, DB-V01) → etiqueta visible
 * (UI-V12, AC-V14). Nunca debe mostrarse el valor interno.
 */
export const OWNERSHIP_LABELS = Object.freeze({
  owned: "En colección",
  wishlist: "Lista de deseos",
  ordered: "Pedido / En camino",
  sold: "Vendido",
});

/**
 * Formato interno → etiqueta visible (UI-V12). La clave `null` se
 * lee como la cadena "null", de modo que `VINYL_FORMAT_LABELS[null]`
 * funciona igual que `OWNERSHIP_LABELS["owned"]`.
 */
export const VINYL_FORMAT_LABELS = Object.freeze({
  null: "Sin especificar",
  LP: "LP",
  "2xLP": "2×LP",
  '12"': '12" (maxi)',
  '7"': '7" (single)',
  EP: "EP",
});

/**
 * Condición Goldmine (soporte y funda) → etiqueta visible (UI-V12,
 * AC-V13). La cadena vacía significa «Sin especificar».
 */
export const CONDITION_LABELS = Object.freeze({
  "": "Sin especificar",
  M: "Mint (M)",
  NM: "Near Mint (NM)",
  "VG+": "Very Good Plus (VG+)",
  VG: "Very Good (VG)",
  "G+": "Good Plus (G+)",
  G: "Good (G)",
  F: "Fair (F)",
  P: "Poor (P)",
});

/** Categoría interna de una nota → etiqueta visible (UI-V12). */
export const NOTE_CATEGORY_LABELS = Object.freeze({
  pressing: "Sonido / Prensaje",
  purchase: "Compra / Origen",
  listening: "Escucha / General",
});

/**
 * Décadas disponibles en el filtro de «Mi Colección» (UI-V05,
 * D-V08). El valor es el slug guardado en `decadeId`.
 */
export const DECADE_OPTIONS = Object.freeze(
  ["1960s", "1970s", "1980s", "1990s", "2000s", "2010s", "2020s"].map(
    (value) => Object.freeze({ value, label: value })
  )
);

/**
 * Claves y etiquetas de orden de «Mi Colección» (UI-V05, ALG-V02).
 * El primer elemento es el orden por defecto. `direction` describe
 * el sentido primario; los nulls siempre quedan al final. Son
 * exactamente 7 claves (AC-V28).
 */
export const SORT_OPTIONS = Object.freeze([
  Object.freeze({
    value: "addedAt",
    label: "Fecha de añadido",
    direction: "desc",
  }),
  Object.freeze({
    value: "releaseYear",
    label: "Año de lanzamiento",
    direction: "desc",
  }),
  Object.freeze({
    value: "purchasePrice",
    label: "Precio pagado",
    direction: "desc",
  }),
  Object.freeze({
    value: "estimatedValue",
    label: "Valor estimado",
    direction: "desc",
  }),
  Object.freeze({
    value: "userRating",
    label: "Mi puntuación",
    direction: "desc",
  }),
  Object.freeze({
    value: "artist",
    label: "Artista (A-Z)",
    direction: "asc",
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

/** Entero opcional; el resto cuenta como null. */
function toOptionalInteger(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || !Number.isInteger(parsed)) return null;
  return parsed;
}

/** Número no negativo opcional; lo raro cuenta como null. */
function toOptionalNonNegativeNumber(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

/** Número dentro de un rango inclusivo, o null. */
function toOptionalNumberInRange(value, min, max) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

/** Texto recortado o null (los vacíos no se guardan como cadena). */
function toTrimmedString(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Identificador opcional como texto (acepta números heredados). */
function toOptionalIdString(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return toTrimmedString(value);
}

/**
 * Código de barras canónico: sin espacios ni guiones (DB-V01,
 * ALG-V02). Devuelve null si no hay dígitos útiles.
 */
function normalizeBarcode(value) {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : typeof value === "string"
        ? value
        : null;
  if (text === null) return null;
  const cleaned = text.replace(/[\s-]/g, "").trim();
  return cleaned === "" ? null : cleaned;
}

/** Lista de textos recortados, sin vacíos ni duplicados. */
function toStringArray(value, limit = Number.POSITIVE_INFINITY) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (trimmed === "" || result.includes(trimmed)) continue;
    result.push(trimmed);
    if (result.length >= limit) break;
  }
  return result;
}

/** Título legible: texto recortado (vacío si falta o no es texto). */
function normalizeTitle(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Texto comparable: NFD, sin marcas diacríticas, en minúsculas es-ES
 * y con espacios colapsados (DB-V01, ALG-V02, ALG-V10).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeVinylText(value) {
  return normalizeTitle(String(value ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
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
 * Redondeo comercial a 1 decimal y formato español (ALG-V01): 8,35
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

const currencyFormatter = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

/**
 * Importe en EUR con formato es-ES y sin conversión de moneda
 * (ALG-V01, D-V09). Se normaliza el espacio duro del formateador a
 * un espacio ordinario para que los textos coincidan con la UI.
 *
 * @param {number} value
 * @returns {string}
 */
function formatEur(value) {
  return currencyFormatter
    .format(value)
    .replace(/[\u00a0\u202f]/g, " ")
    .trim();
}

const titleCollator = new Intl.Collator("es-ES");

/** Título comparable o null (los vacíos van al final del orden). */
function titleOrNull(item) {
  const title = normalizeTitle(isPlainObject(item) ? item.title : "");
  return title === "" ? null : title;
}

/** Artista comparable o null (los vacíos van al final del orden). */
function artistOrNull(item) {
  const artist = normalizeTitle(isPlainObject(item) ? item.artist : "");
  return artist === "" ? null : artist;
}

/** Compara dos textos opcionales con colación es-ES y nulls al final. */
function compareNullableText(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return titleCollator.compare(a, b);
}

/** Compara títulos con colación es-ES; los vacíos quedan al final. */
function compareTitles(a, b) {
  return compareNullableText(titleOrNull(a), titleOrNull(b));
}

/** Estado de posesión válido o `owned` (DB-V01, ALG-V11). */
function normalizeOwnershipStatus(value) {
  if (typeof value !== "string") return "owned";
  const key = value.trim();
  return OWNERSHIP_VALUES.has(key) ? key : "owned";
}

/** Formato de vinilo válido o null (DB-V01, ALG-V11). */
function normalizeVinylFormat(value) {
  if (typeof value !== "string") return null;
  const key = value.trim();
  return VINYL_FORMAT_VALUES.has(key) ? key : null;
}

/** Condición Goldmine válida o "" (DB-V01, ALG-V11). */
function normalizeCondition(value) {
  if (typeof value !== "string") return "";
  const key = value.trim();
  return CONDITION_VALUES.has(key) ? key : "";
}

/** RPM válidas o null (DB-V01, ALG-V04). */
function normalizeRpm(value) {
  const parsed = toOptionalInteger(value);
  return parsed !== null && RPM_VALUES.has(parsed) ? parsed : null;
}

/** Año de lanzamiento plausible o null (DB-V01, ALG-V04). */
function normalizeReleaseYear(value) {
  return toOptionalIntegerInRange(value, 1000, 9999);
}

/** Entero dentro de un rango inclusivo, o null. */
function toOptionalIntegerInRange(value, min, max) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

/** Booleano defensivo: solo se acepta un booleano real. */
function toBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

// -------------------------------------------------------------
// Década derivada (D-V08)
// -------------------------------------------------------------

/**
 * Slug de década derivado de `releaseYear` (D-V08, ALG-V11).
 *
 * `1973` → `"1970s"`, `2026` → `"2020s"`; un año ausente o no
 * reconocible devuelve `null` (el filtro de décadas lo omite).
 *
 * @param {unknown} releaseYear
 * @returns {string|null}
 */
export function computeDecadeId(releaseYear) {
  const year = toOptionalInteger(releaseYear);
  if (year === null || year < 1000 || year > 9999) return null;
  return `${Math.floor(year / 10) * 10}s`;
}

// -------------------------------------------------------------
// ALG-V11 — Normalización de documentos heredados (AC-V36, REQ-V19)
// -------------------------------------------------------------

/**
 * @typedef {Object} NormalizedTrack
 * @property {string|null} position
 * @property {string} title
 * @property {string|null} duration
 * @property {boolean} isFavoriteTrack
 */

/**
 * @typedef {Object} NormalizedVinyl
 * @property {string} artist
 * @property {string} artistNormalized
 * @property {string} title
 * @property {string} titleNormalized
 * @property {string} ownershipStatus
 * @property {string} currency
 * @property {string} conditionMedia
 * @property {string} conditionSleeve
 * @property {string|null} vinylFormat
 * @property {number|null} rpm
 * @property {number|null} releaseYear
 * @property {string|null} decadeId
 * @property {NormalizedTrack[]} tracklist
 * @property {string[]} genres
 * @property {string[]} tags
 * @property {string[]} collectionIds
 * @property {boolean} isFavorite
 * @property {number|null} purchasePrice
 * @property {number|null} estimatedValue
 * @property {number|null} userRating
 * @property {string|null} userReview
 * @property {string|null} barcode
 * @property {string|null} discogsReleaseId
 * @property {string|null} mbid
 * @property {string|null} label
 * @property {string|null} catalogNumber
 * @property {string|null} country
 * @property {string|null} coverUrl
 * @property {string|null} coverDataUrl
 * @property {string|null} catalogUrl
 * @property {unknown} addedAt
 */

/** Entrada de tracklist normalizada (ALG-V11, ALG-V13). */
function normalizeTrackEntry(entry) {
  const raw = isPlainObject(entry) ? entry : {};
  return {
    ...raw,
    position: toTrimmedString(raw.position),
    title: normalizeTitle(raw.title),
    duration: toTrimmedString(raw.duration),
    isFavoriteTrack: toBoolean(raw.isFavoriteTrack, false),
  };
}

/** Tracklist normalizado, sin entradas inválidas y con tope de 100. */
function normalizeTracklist(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const entry of value) {
    if (!isPlainObject(entry)) continue;
    if (result.length >= MAX_TRACKS) break;
    result.push(normalizeTrackEntry(entry));
  }
  return result;
}

/**
 * Copia normalizada de un documento de `vinyls` (ALG-V11, AC-V36).
 *
 * Completa los campos heredados o ausentes con sus valores por
 * defecto para que filtros, orden, estadísticas y render nunca vean
 * `undefined` ni `NaN`: `ownershipStatus:"owned"`, `currency:"EUR"`,
 * condiciones `""`, `tracklist`/`genres`/`tags`/`collectionIds`
 * vacíos, `decadeId` recalculado, `artistNormalized` y
 * `titleNormalized` recalculados, etc. **Solo lectura**: no escribe
 * en Firestore; el backfill real ocurre en la primera escritura del
 * repositorio (DB-V04, REQ-V19).
 *
 * @param {unknown} raw
 * @returns {NormalizedVinyl}
 */
export function normalizeVinylDoc(raw) {
  const doc = isPlainObject(raw) ? raw : {};
  const artist = normalizeTitle(doc.artist);
  const title = normalizeTitle(doc.title);
  const releaseYear = normalizeReleaseYear(doc.releaseYear);

  return {
    ...doc,
    artist,
    artistNormalized: normalizeVinylText(artist),
    title,
    titleNormalized: normalizeVinylText(title),
    ownershipStatus: normalizeOwnershipStatus(doc.ownershipStatus),
    acquiredAt: doc.acquiredAt ?? null,
    purchasePrice: toOptionalNonNegativeNumber(doc.purchasePrice),
    estimatedValue: toOptionalNonNegativeNumber(doc.estimatedValue),
    currency: toTrimmedString(doc.currency) ?? "EUR",
    conditionMedia: normalizeCondition(doc.conditionMedia),
    conditionSleeve: normalizeCondition(doc.conditionSleeve),
    vinylFormat: normalizeVinylFormat(doc.vinylFormat),
    rpm: normalizeRpm(doc.rpm),
    releaseYear,
    decadeId: computeDecadeId(releaseYear),
    tracklist: normalizeTracklist(doc.tracklist),
    genres: toStringArray(doc.genres, MAX_GENRES),
    tags: toStringArray(doc.tags, MAX_TAGS),
    collectionIds: toStringArray(doc.collectionIds, MAX_COLLECTIONS),
    isFavorite: toBoolean(doc.isFavorite, false),
    userRating: toOptionalNumberInRange(doc.userRating, 0, 10),
    userReview: typeof doc.userReview === "string" ? doc.userReview : null,
    barcode: normalizeBarcode(doc.barcode),
    discogsReleaseId: toOptionalIdString(doc.discogsReleaseId),
    mbid: toOptionalIdString(doc.mbid),
    label: toTrimmedString(doc.label),
    catalogNumber: toTrimmedString(doc.catalogNumber),
    country: toTrimmedString(doc.country),
    coverUrl: toTrimmedString(doc.coverUrl),
    coverDataUrl: toTrimmedString(doc.coverDataUrl),
    catalogUrl: toTrimmedString(doc.catalogUrl),
    addedAt: doc.addedAt ?? doc.updatedAt ?? null,
  };
}

// -------------------------------------------------------------
// ALG-V01 — Estadísticas de la colección (AC-V29, AC-V33, AC-V41)
// -------------------------------------------------------------

/**
 * @typedef {Object} VinylsStats
 * @property {number|string} ownedCount
 * @property {number|string} wishlistCount
 * @property {string} totalInvested
 * @property {string} avgPurchasePrice
 * @property {string} mostExpensive
 * @property {number|string} totalTracks
 * @property {string} avgUserRating
 */

/**
 * Calcula la barra de estadísticas del snapshot (ALG-V01, AC-V29).
 *
 * - `ownedCount` / `wishlistCount`: vinilos con ese estado.
 * - `totalInvested`: suma de `purchasePrice` distinto de null entre
 *   los `owned`, en EUR con formato es-ES («55,50 €»); los `sold`
 *   no cuentan y un precio null suma 0.
 * - `avgPurchasePrice`: media de los precios conocidos de los
 *   `owned`, a 2 decimales («27,75 €»).
 * - `mostExpensive`: `"{título} · {precio}"` del `owned` más caro.
 * - `totalTracks`: suma de `tracklist.length` de los `owned`.
 * - `avgUserRating`: media de `userRating` distinto de null entre
 *   los `owned`, a 1 decimal con redondeo comercial.
 *
 * Los documentos se normalizan aquí (ALG-V11), de modo que un doc
 * heredado sin precios/tracklist cuenta 0/`[]` y nunca produce
 * `NaN`. Una colección sin precios muestra inversión «0,00 €» y el
 * resto de medias «—»; una colección vacía muestra «—» en todo
 * (AC-V41).
 *
 * @param {Array<Record<string, unknown>>} vinyls
 * @returns {VinylsStats}
 */
export function computeVinylsStats(vinyls) {
  const list = Array.isArray(vinyls)
    ? vinyls.filter(isPlainObject).map(normalizeVinylDoc)
    : [];

  if (list.length === 0) {
    return {
      ownedCount: DASH,
      wishlistCount: DASH,
      totalInvested: DASH,
      avgPurchasePrice: DASH,
      mostExpensive: DASH,
      totalTracks: DASH,
      avgUserRating: DASH,
    };
  }

  let ownedCount = 0;
  let wishlistCount = 0;
  let totalInvested = 0;
  let priceSum = 0;
  let priceCount = 0;
  let totalTracks = 0;
  let ratingSum = 0;
  let ratingCount = 0;
  let mostExpensive = null;

  for (const vinyl of list) {
    if (vinyl.ownershipStatus === "wishlist") wishlistCount += 1;
    if (vinyl.ownershipStatus !== "owned") continue;

    ownedCount += 1;
    totalTracks += vinyl.tracklist.length;

    if (vinyl.purchasePrice !== null) {
      totalInvested += vinyl.purchasePrice;
      priceSum += vinyl.purchasePrice;
      priceCount += 1;

      if (
        mostExpensive === null ||
        vinyl.purchasePrice > mostExpensive.purchasePrice
      ) {
        mostExpensive = vinyl;
      }
    }

    if (vinyl.userRating !== null) {
      ratingSum += vinyl.userRating;
      ratingCount += 1;
    }
  }

  return {
    ownedCount,
    wishlistCount,
    totalInvested: formatEur(totalInvested),
    avgPurchasePrice:
      priceCount > 0 ? formatEur(priceSum / priceCount) : DASH,
    mostExpensive:
      mostExpensive !== null
        ? `${mostExpensive.title || DASH} · ${formatEur(
            mostExpensive.purchasePrice
          )}`
        : DASH,
    totalTracks,
    avgUserRating:
      ratingCount > 0 ? formatOneDecimal(ratingSum / ratingCount) : DASH,
  };
}

// -------------------------------------------------------------
// ALG-V02 — Filtros de cliente (AC-V26, AC-V27)
// -------------------------------------------------------------

/**
 * @typedef {Object} VinylsCollectionFilters
 * @property {string} [query] Búsqueda en artista/título/sello/catno/
 *   barcode y canciones del tracklist.
 * @property {string} [status] Estado interno, ""/«all» o «favorites».
 * @property {boolean} [favorite] Pseudofiltro de favoritos.
 * @property {string|null} [vinylFormat] Formato interno (igualdad).
 * @property {string} [decadeId] Slug de década (igualdad).
 * @property {string} [collection] Id miembro de `collectionIds`.
 */

/** Resuelve el filtro de formato, incluido el valor «Sin especificar». */
function resolveFormatFilter(value) {
  if (typeof value !== "string") return { filter: null, wantsNull: false };

  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "all" || trimmed === "todos") {
    return { filter: null, wantsNull: false };
  }
  if (["null", "none", "sin-especificar"].includes(trimmed)) {
    return { filter: null, wantsNull: true };
  }
  return { filter: trimmed, wantsNull: false };
}

/** Texto de filtro normalizado o "" si no hay. */
function toFilterText(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Filtra la colección en cliente (ALG-V02, AC-V26, AC-V27). Todos
 * los criterios se combinan con AND:
 *
 * - `query`: búsqueda en `artist`+`title`+`label`+`catalogNumber` con
 *   NFD y sin marcas, en `barcode` sin guiones/espacios y en los
 *   títulos de `tracklist` (AC-V27).
 * - `status`: igualdad; «all»/"" no filtra; «favorites» es el
 *   pseudofiltro `isFavorite === true`.
 * - `vinylFormat` (o `format`): igualdad; «null» busca el formato
 *   vacío.
 * - `decadeId` (o `decade`): igualdad.
 * - `collection` (o `collectionId`): miembro de `collectionIds`.
 *
 * @param {Array<Record<string, unknown>>} vinyls
 * @param {VinylsCollectionFilters} [filters]
 * @returns {Array<NormalizedVinyl>}
 */
export function filterVinyls(vinyls, filters = {}) {
  const list = Array.isArray(vinyls) ? vinyls : [];
  const input = isPlainObject(filters) ? filters : {};

  const rawQuery = toFilterText(input.query);
  const query = normalizeVinylText(rawQuery);
  const barcodeQuery = normalizeBarcode(rawQuery);

  const rawStatus =
    toFilterText(input.status) || toFilterText(input.ownershipStatus);
  const wantsFavorite =
    input.favorite === true ||
    rawStatus === "favorites" ||
    rawStatus === "favorite" ||
    rawStatus === "favoritos";
  const statusFilter =
    rawStatus === "" ||
    rawStatus === "all" ||
    rawStatus === "favorites" ||
    rawStatus === "favorite" ||
    rawStatus === "favoritos"
      ? null
      : rawStatus;

  const { filter: formatFilter, wantsNull: wantsNullFormat } =
    resolveFormatFilter(input.vinylFormat ?? input.format);

  const decadeFilter = toFilterText(input.decadeId ?? input.decade);
  const collectionFilter = toFilterText(
    input.collection ?? input.collectionId
  );

  const result = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const vinyl = normalizeVinylDoc(raw);

    if (statusFilter !== null && vinyl.ownershipStatus !== statusFilter) {
      continue;
    }
    if (wantsFavorite && !vinyl.isFavorite) continue;

    if (wantsNullFormat && vinyl.vinylFormat !== null) continue;
    if (formatFilter !== null && vinyl.vinylFormat !== formatFilter) continue;

    if (
      decadeFilter !== "" &&
      decadeFilter !== "all" &&
      decadeFilter !== "todas" &&
      vinyl.decadeId !== decadeFilter
    ) {
      continue;
    }

    if (
      collectionFilter !== "" &&
      collectionFilter !== "all" &&
      collectionFilter !== "todas" &&
      !vinyl.collectionIds.includes(collectionFilter)
    ) {
      continue;
    }

    if (query !== "" || barcodeQuery !== null) {
      const searchTarget = [
        normalizeVinylText(vinyl.artist),
        normalizeVinylText(vinyl.title),
        normalizeVinylText(vinyl.label),
        normalizeVinylText(vinyl.catalogNumber),
        vinyl.barcode ?? "",
        ...vinyl.tracklist.map((track) => normalizeVinylText(track.title)),
      ].join(" ");

      const textMatch = query !== "" && searchTarget.includes(query);
      const barcodeMatch =
        barcodeQuery !== null &&
        vinyl.barcode !== null &&
        vinyl.barcode.includes(barcodeQuery);

      if (!textMatch && !barcodeMatch) continue;
    }

    result.push(vinyl);
  }

  return result;
}

// -------------------------------------------------------------
// ALG-V02 — Orden de cliente (AC-V28)
// -------------------------------------------------------------

/** Valor primario de ordenación para una clave de ALG-V02. */
function sortableValue(vinyl, key) {
  if (!isPlainObject(vinyl)) return null;

  if (key === "addedAt") return toSortableMillis(vinyl.addedAt);
  if (key === "artist") return artistOrNull(vinyl);

  return toSortableNumber(vinyl[key]);
}

/**
 * Ordena una copia de la colección (ALG-V02, AC-V28).
 *
 * - `addedAt`, `releaseYear`, `purchasePrice`, `estimatedValue` y
 *   `userRating`: descendente.
 * - `artist` y `title`: ascendente con `Intl.Collator("es-ES")`.
 * - Los valores ausentes o null quedan siempre al final, en ambos
 *   sentidos; ningún vinilo desaparece.
 * - Desempate: título ascendente con colación es-ES.
 *
 * @param {Array<Record<string, unknown>>} vinyls
 * @param {string} [sortKey]
 * @returns {Array<NormalizedVinyl>}
 */
export function sortVinyls(vinyls, sortKey = DEFAULT_SORT_KEY) {
  const list = Array.isArray(vinyls)
    ? vinyls.filter(isPlainObject).map(normalizeVinylDoc)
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

    if (key === "artist") {
      const result = titleCollator.compare(valueA, valueB);
      return direction === "asc" ? result : -result;
    }

    const ascending = valueA < valueB ? -1 : 1;
    return direction === "asc" ? ascending : -ascending;
  });
}

// -------------------------------------------------------------
// ALG-V04 — Validaciones de inventario (AC-V12, AC-V16)
// -------------------------------------------------------------

/** Mensaje exacto de nota personal inválida (ALG-V04, AC-V16). */
const USER_RATING_ERROR_MESSAGE =
  "Introduce una nota entre 0 y 10, en medios puntos.";

/** Mensaje exacto de precio inválido (ALG-V04, AC-V12). */
const PRICE_ERROR_MESSAGE =
  "Introduce un precio válido, mayor o igual a 0.";

/** Error de validación con `code` estable para la vista. */
function validationError(name, code, message) {
  const error = new Error(message);
  error.name = name;
  error.code = code;
  return error;
}

/** ¿El número tiene como máximo dos decimales? */
function hasAtMostTwoDecimals(value) {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-9;
}

/**
 * Convierte el valor de «Mi puntuación» a `number | null`
 * (ALG-V04, AC-V16).
 *
 * Acepta «7,5» y «7.5». Vacío, `null` o `undefined` devuelven `null`.
 * Un valor no numérico, fuera de 0–10 o que no sea múltiplo de 0,5
 * lanza un error con el mensaje exacto; en ese caso no se guarda nada.
 *
 * @param {unknown} raw
 * @returns {number|null}
 * @throws {Error}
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
    throw validationError(
      "UserRatingError",
      "INVALID_USER_RATING",
      USER_RATING_ERROR_MESSAGE
    );
  }

  const isValid =
    Number.isFinite(candidate) &&
    candidate >= 0 &&
    candidate <= 10 &&
    Math.abs(candidate * 2 - Math.round(candidate * 2)) < 1e-9;

  if (!isValid) {
    throw validationError(
      "UserRatingError",
      "INVALID_USER_RATING",
      USER_RATING_ERROR_MESSAGE
    );
  }

  return candidate;
}

/**
 * Convierte el valor de un campo de precio a `number | null`
 * (ALG-V04, AC-V12).
 *
 * Acepta coma o punto decimal y hasta 2 decimales («20,50» → 20.5).
 * Vacío, `null` o `undefined` devuelven `null` sin error. Un valor
 * negativo, no numérico o con más de 2 decimales lanza un error con
 * el mensaje exacto; no se trunca ni se guarda.
 *
 * @param {unknown} raw
 * @returns {number|null}
 * @throws {Error}
 */
export function parsePrice(raw) {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0 || !hasAtMostTwoDecimals(raw)) {
      throw validationError("PriceError", "INVALID_PRICE", PRICE_ERROR_MESSAGE);
    }
    return raw;
  }

  if (typeof raw !== "string") {
    throw validationError("PriceError", "INVALID_PRICE", PRICE_ERROR_MESSAGE);
  }

  const trimmed = raw.trim();
  if (trimmed === "") return null;

  const normalized = trimmed.replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    throw validationError("PriceError", "INVALID_PRICE", PRICE_ERROR_MESSAGE);
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw validationError("PriceError", "INVALID_PRICE", PRICE_ERROR_MESSAGE);
  }

  return parsed;
}

/** Mensaje exacto de revoluciones inválidas (ALG-V04, DB-V01). */
const RPM_ERROR_MESSAGE =
  "Introduce unas revoluciones válidas (33, 45 o 78).";

/** Mensaje exacto de año de lanzamiento inválido (ALG-V04, DB-V01). */
const RELEASE_YEAR_ERROR_MESSAGE = "Introduce un año válido.";

/**
 * Convierte el valor de «Revoluciones» a `33`, `45`, `78` o `null`
 * (ALG-V04, DB-V01).
 *
 * Vacío, `null` o `undefined` devuelven `null` sin error. Cualquier
 * otro valor que no sea exactamente 33, 45 o 78 lanza un error con el
 * mensaje exacto; la función es pura y no escribe en ningún sitio.
 *
 * @param {unknown} raw
 * @returns {number|null}
 * @throws {Error}
 */
export function parseRpm(raw) {
  if (raw === null || raw === undefined) return null;

  let candidate;

  if (typeof raw === "number") {
    candidate = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    candidate = Number(trimmed);
  } else {
    throw validationError("RpmError", "INVALID_RPM", RPM_ERROR_MESSAGE);
  }

  if (!Number.isInteger(candidate) || !RPM_VALUES.has(candidate)) {
    throw validationError("RpmError", "INVALID_RPM", RPM_ERROR_MESSAGE);
  }

  return candidate;
}

/**
 * Convierte el valor de «Año de lanzamiento» a `number | null`
 * (ALG-V04, DB-V01).
 *
 * Vacío, `null` o `undefined` devuelven `null` sin error. Debe ser un
 * entero entre 1900 y el año actual + 1, ambos calculados en el
 * momento de la llamada; en caso contrario lanza un error con el
 * mensaje exacto. La función es pura y no escribe en ningún sitio.
 *
 * @param {unknown} raw
 * @returns {number|null}
 * @throws {Error}
 */
export function parseReleaseYear(raw) {
  if (raw === null || raw === undefined) return null;

  let candidate;

  if (typeof raw === "number") {
    candidate = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    candidate = Number(trimmed);
  } else {
    throw validationError(
      "ReleaseYearError",
      "INVALID_RELEASE_YEAR",
      RELEASE_YEAR_ERROR_MESSAGE
    );
  }

  const maxYear = new Date().getFullYear() + 1;
  const isValid =
    Number.isInteger(candidate) && candidate >= 1900 && candidate <= maxYear;

  if (!isValid) {
    throw validationError(
      "ReleaseYearError",
      "INVALID_RELEASE_YEAR",
      RELEASE_YEAR_ERROR_MESSAGE
    );
  }

  return candidate;
}

// -------------------------------------------------------------
// ALG-V13 — Tracklist pegado (AC-V40, UI-V11)
// -------------------------------------------------------------

/** Clave de deduplicado `position+title` de una pista. */
function trackKey(position, title) {
  return `${normalizeVinylText(position)}|${normalizeVinylText(title)}`;
}

/**
 * Interpreta un listado de canciones pegado (ALG-V13, UI-V11).
 *
 * Una canción por línea. Cada línea `«A1. Title 3:45»` se divide en
 * `position` (prefijo antes de `. ` si casa), `title` (obligatorio:
 * la línea se descarta si queda vacía) y `duration` (último segmento
 * de tiempo si casa). Devuelve la lista sin duplicar las claves
 * `position+title` ya presentes en `existing`.
 *
 * @param {unknown} text
 * @param {Array<Record<string, unknown>>} [existing]
 * @returns {NormalizedTrack[]}
 */
export function addTracksFromText(text, existing = []) {
  if (typeof text !== "string") return [];

  const seen = new Set();
  for (const entry of Array.isArray(existing) ? existing : []) {
    if (!isPlainObject(entry)) continue;
    const title = normalizeTitle(entry.title);
    if (title === "") continue;
    seen.add(trackKey(entry.position, title));
  }

  const result = [];

  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (line === "") continue;

    let position = null;
    const separator = line.indexOf(". ");
    if (separator > 0) {
      const prefix = line.slice(0, separator).trim();
      if (/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(prefix) && prefix.length <= 10) {
        position = prefix;
        line = line.slice(separator + 2).trim();
      }
    }

    let duration = null;
    const durationMatch = line.match(/\s+(\d{1,3}:\d{2})$/);
    if (durationMatch !== null) {
      duration = durationMatch[1];
      line = line.slice(0, durationMatch.index).trim();
    }

    const title = line;
    if (title === "") continue;

    const key = trackKey(position, title);
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({
      position,
      title,
      duration,
      isFavoriteTrack: false,
    });
  }

  return result;
}

// -------------------------------------------------------------
// ALG-V10 — Deduplicado contra el snapshot cargado (AC-V10)
// -------------------------------------------------------------

/** `titleNormalized` de un doc del snapshot (recalculado si falta). */
function storedTitleNormalized(item) {
  const stored = isPlainObject(item) ? item.titleNormalized : undefined;
  if (typeof stored === "string" && stored.trim() !== "") {
    return normalizeVinylText(stored);
  }
  return normalizeVinylText(isPlainObject(item) ? item.title : "");
}

/** `artistNormalized` de un doc del snapshot (recalculado si falta). */
function storedArtistNormalized(item) {
  const stored = isPlainObject(item) ? item.artistNormalized : undefined;
  if (typeof stored === "string" && stored.trim() !== "") {
    return normalizeVinylText(stored);
  }
  return normalizeVinylText(isPlainObject(item) ? item.artist : "");
}

/**
 * Busca en el snapshot el documento que corresponde a un candidato
 * (ALG-V10, AC-V10, D-V04).
 *
 * Orden estricto y excluyente: (1) `barcode`, (2)
 * `discogsReleaseId`, (3) `mbid`, (4) `artistNormalized` +
 * `titleNormalized`. Cada criterio solo se compara si el candidato
 * trae un valor no nulo; el primer criterio con coincidencia gana.
 * Sin coincidencia devuelve `null`. No modifica ni el snapshot ni el
 * candidato.
 *
 * @param {Array<Record<string, unknown>>} snapshot
 * @param {Record<string, unknown>} candidate
 * @returns {Record<string, unknown>|null}
 */
export function findDuplicateVinyl(snapshot, candidate) {
  const list = Array.isArray(snapshot) ? snapshot : [];
  if (!isPlainObject(candidate)) return null;

  const barcode = normalizeBarcode(candidate.barcode);
  if (barcode !== null) {
    const match = list.find(
      (item) => isPlainObject(item) && normalizeBarcode(item.barcode) === barcode
    );
    if (match !== undefined) return match;
  }

  const discogsReleaseId = toOptionalIdString(candidate.discogsReleaseId);
  if (discogsReleaseId !== null) {
    const match = list.find(
      (item) =>
        isPlainObject(item) &&
        toOptionalIdString(item.discogsReleaseId) === discogsReleaseId
    );
    if (match !== undefined) return match;
  }

  const mbid = toOptionalIdString(candidate.mbid);
  if (mbid !== null) {
    const key = mbid.toLocaleLowerCase("en-US");
    const match = list.find(
      (item) =>
        isPlainObject(item) &&
        (toOptionalIdString(item.mbid) ?? "").toLocaleLowerCase("en-US") === key
    );
    if (match !== undefined) return match;
  }

  const titleKey = storedTitleNormalized(candidate);
  const artistKey = storedArtistNormalized(candidate);
  if (titleKey === "" || artistKey === "") return null;

  const match = list.find(
    (item) =>
      isPlainObject(item) &&
      storedTitleNormalized(item) === titleKey &&
      storedArtistNormalized(item) === artistKey
  );
  return match === undefined ? null : match;
}

// -------------------------------------------------------------
// REQ-CSM-1 — Fusión del catálogo con la biblioteca (AC-CSM-5,
// AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-7)
// -------------------------------------------------------------

/**
 * Identificador de catálogo de un vinilo (tabla R1a, fila `vinyls`).
 *
 * DECISIÓN T05 (la fila de `vinyls` estaba marcada como «Parcial»):
 * `vinyls` NO tiene un único `externalId`. El mismo disco llega del
 * catálogo con identificadores distintos según su origen (Discogs,
 * MusicBrainz o el código de barras) y la vinculación con la
 * biblioteca se resuelve por el predicado de deduplicación
 * `findDuplicateVinyl` (ALG-V10), cuyo orden estricto y excluyente
 * es:
 *
 *   1. `barcode`
 *   2. `discogsReleaseId`
 *   3. `mbid` (comparado en minúsculas)
 *   4. `artist` + `title` normalizados
 *
 * Ese mismo orden decide el «identificador de catálogo» que se
 * entrega al resolver: la cadena canónica del primer criterio
 * disponible (el `id` del documento es el último recurso). El
 * predicado `findDuplicateVinyl` sigue siendo el que devuelve la
 * entrada de la biblioteca (D-CSM-4: el resolver se inyecta y
 * `vinyls` resuelve por predicado, no por un `Map` de claves).
 *
 * @param {Record<string, unknown>} catalogItem
 * @returns {string} Identificador canónico ("" cuando no hay ninguno).
 */
export function vinylCatalogIdentifier(catalogItem) {
  const source = isPlainObject(catalogItem) ? catalogItem : {};

  const barcode = normalizeBarcode(source.barcode);
  if (barcode !== null) return barcode;

  const discogsReleaseId = toOptionalIdString(source.discogsReleaseId);
  if (discogsReleaseId !== null) return discogsReleaseId;

  const mbid = toOptionalIdString(source.mbid);
  if (mbid !== null) return mbid.toLocaleLowerCase("en-US");

  const id = toOptionalIdString(source.id);
  if (id !== null) return id;

  const artist = normalizeVinylText(source.artist);
  const title = normalizeVinylText(source.title);
  if (artist === "" || title === "") return "";
  return `${artist}|${title}`;
}

/**
 * Epoch en ms de un sello de tiempo (`addedAt`), o 0.
 * @param {unknown} value
 * @returns {number}
 */
function toEpochMillis(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value !== null && typeof value === "object") {
    const toMillis = /** @type {{ toMillis?: () => unknown }} */ (value).toMillis;
    if (typeof toMillis === "function") {
      try {
        const parsed = toMillis.call(value);
        return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : 0;
      } catch (error) {
        return 0;
      }
    }
  }
  return 0;
}

/**
 * Entrada de la biblioteca con los campos canónicos del contrato
 * (REQ-CSM-1, C-3, C-7, R1b, R1c).
 *
 * - `status` es el estado de posesión de `vinyls` (`ownershipStatus`)
 *   y se propaga VERBATIM: nunca se normaliza ni se inventa.
 * - `rating` es la puntuación del usuario (`userRating`, escala
 *   0-10) y se propaga VERBATIM (tabla R1b).
 * - `progress` es SIEMPRE `null`: `vinyls` no tiene concepto de
 *   progreso (tabla R1c).
 * - `notes` se propaga verbatim ("" cuando no hay).
 *
 * @param {Record<string, unknown>} entry
 * @returns {Record<string, unknown>}
 */
function vinylLibraryItem(entry) {
  const source = isPlainObject(entry) ? entry : {};
  const status =
    toTrimmedString(source.status) ?? toTrimmedString(source.ownershipStatus);
  const rawRating =
    source.rating === undefined || source.rating === null
      ? source.userRating
      : source.rating;
  return {
    ...source,
    docId: toTrimmedString(source.docId) ?? toTrimmedString(source.id) ?? "",
    status: status ?? null,
    isFavorite: source.isFavorite === true,
    rating: toOptionalNumber(rawRating),
    progress: null,
    notes: toTrimmedString(source.notes) ?? "",
    addedAt: toEpochMillis(source.addedAt),
  };
}

/**
 * Fusión pura del catálogo remoto con la entrada de la biblioteca
 * (REQ-CSM-1, AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-7).
 *
 * Contrato común (C-1..C-7):
 *
 * - El catálogo se devuelve INTACTO: nunca se muta (C-4) y la
 *   búsqueda nunca se bloquea esperando la barrera (D-CSM-5).
 * - El resolver se invoca SIEMPRE con el identificador de catálogo
 *   normalizado con `String()` (C-2) y con el item remoto como
 *   segundo argumento, de modo que los dominios que resuelven por
 *   predicado (`vinyls`, D-CSM-4) deduplican sin inventar un `Map`
 *   de claves.
 * - Si el resolver no devuelve una entrada, `libraryItem` es `null`
 *   y `isTracked` es `false` (C-5).
 * - Los campos personales de la biblioteca GANAN sobre los del
 *   catálogo (C-3) y se propagan VERBATIM (C-7).
 * - La función es determinista: mismas entradas -> misma salida
 *   (C-1). No hay I/O, ni Firestore, ni DOM, ni estado global.
 *
 * @param {Record<string, unknown>} catalogItem Item crudo del catálogo.
 * @param {(externalId: string, catalogItem: Record<string, unknown>) => (Record<string, unknown>|undefined|null)} resolveLibraryEntry
 * @returns {{ catalog: Record<string, unknown>, libraryItem: Record<string, unknown>|null, isTracked: boolean }}
 */
export function mergeCatalogWithLibraryItem(catalogItem, resolveLibraryEntry) {
  const catalog = catalogItem;
  let entry = null;
  if (typeof resolveLibraryEntry === "function") {
    const externalId = String(vinylCatalogIdentifier(catalog));
    const resolved = resolveLibraryEntry(externalId, catalog);
    if (isPlainObject(resolved)) entry = resolved;
  }
  const libraryItem = entry === null ? null : vinylLibraryItem(entry);
  return { catalog, libraryItem, isTracked: libraryItem !== null };
}

// -------------------------------------------------------------
// REQ-CX05 — Filtro directo «Pendientes» (ALG-CX02, D-CX02, D-CX04)
//
// El chip «Pendientes» (UI-CX06) se apoya en dos piezas:
//   1. El estado `pendingFilter` + `togglePendingFilter()`, que viven
//      aquí y en ningún otro sitio: es la única fuente de verdad
//      (D-CX02). El DOM no duplica el estado; la vista se suscribe y
//      re-renderiza.
//   2. El predicado puro `isPending(section, item)`, que decide si un
//      ítem está pendiente en la sección dada (ALG-CX02).
//
// En `vinyls` los pendientes son los estados `wishlist` y `ordered`
// (D-CX04): no se introduce un estado nuevo `pending` en vinilos.
//
// No hay DOM, red ni Firestore aquí: solo estado en memoria y
// funciones puras.
// -------------------------------------------------------------

/**
 * Identificador de la sección a la que pertenece este módulo
 * (ALG-CX02). Es el valor del atributo `data-pending-filter` del
 * chip «Pendientes» (D-CX01).
 */
export const SECTION = "vinyls";

/**
 * Estados que cuentan como «pendiente» en cada sección (ALG-CX02).
 *
 * `vinyls` agrupa `wishlist` y `ordered` (D-CX04); `wishlist` usa su
 * propio estado `pending`. La tabla se replica en cada módulo de
 * sección porque no existe un módulo de estado compartido: así
 * cualquier vista puede consultar el predicado sin acoplarse a otras
 * secciones.
 */
const PENDING_STATUSES = Object.freeze({
  movies: Object.freeze(["watchlist"]),
  series: Object.freeze(["watchlist"]),
  games: Object.freeze(["backlog"]),
  books: Object.freeze(["to_read"]),
  vinyls: Object.freeze(["wishlist", "ordered"]),
  wishlist: Object.freeze(["pending"]),
});

/**
 * Estado interno de un ítem en la sección dada (ALG-CX02).
 *
 * En `vinyls` el campo canónico es `ownershipStatus` (DB-V01) y se
 * acepta `status` como alias; en el resto de secciones el campo es
 * `status`. Devuelve `null` si el ítem no lleva un estado legible.
 *
 * @param {string} section
 * @param {unknown} item
 * @returns {string|null}
 */
function readItemStatus(section, item) {
  if (!isPlainObject(item)) return null;

  const raw =
    section === "vinyls"
      ? item.ownershipStatus !== undefined
        ? item.ownershipStatus
        : item.status
      : item.status;

  if (typeof raw !== "string") return null;
  return raw.trim().toLowerCase();
}

/**
 * Predicado unificado de pendiente (ALG-CX02, D-CX04).
 *
 * `true` si el ítem está pendiente en la sección dada:
 *
 * - `movies` / `series`: estado `watchlist`.
 * - `games`: estado `backlog`.
 * - `books`: estado `to_read`.
 * - `vinyls`: estados `wishlist` u `ordered` (D-CX04).
 * - `wishlist`: estado `pending`.
 *
 * Una sección desconocida devuelve `false`. La función es pura: no
 * muta el ítem ni depende del DOM ni de la red.
 *
 * @param {string} section
 * @param {Record<string, unknown>} item
 * @returns {boolean}
 */
export function isPending(section, item) {
  const key = typeof section === "string" ? section.trim().toLowerCase() : "";
  const statuses = PENDING_STATUSES[key];
  if (statuses === undefined) return false;

  const status = readItemStatus(key, item);
  return status !== null && statuses.includes(status);
}

/**
 * Estado del chip «Pendientes» de la sección (D-CX02): única fuente
 * de verdad. Empieza apagado.
 */
export let pendingFilter = false;

/** Suscriptores al cambio de `pendingFilter` (D-CX02). */
const pendingFilterListeners = new Set();

/**
 * Alterna el filtro de pendientes (D-CX02, UI-CX06) y avisa a los
 * suscriptores para que la vista re-renderice el listado.
 *
 * @returns {boolean} El nuevo valor de `pendingFilter`.
 */
export function togglePendingFilter() {
  pendingFilter = !pendingFilter;

  for (const listener of [...pendingFilterListeners]) {
    try {
      listener(pendingFilter);
    } catch {
      // Un suscriptor con errores no debe impedir al resto.
    }
  }

  return pendingFilter;
}

/**
 * Suscribe un callback al cambio del filtro de pendientes (D-CX02).
 *
 * @param {(active: boolean) => void} listener
 * @returns {() => void} Función para cancelar la suscripción.
 */
export function subscribePendingFilter(listener) {
  if (typeof listener !== "function") return () => {};

  pendingFilterListeners.add(listener);

  return () => {
    pendingFilterListeners.delete(listener);
  };
}

// -------------------------------------------------------------
// NFR-V01 — Benchmark de rendimiento (solo desarrollo)
//
// Mide `computeVinylsStats`, `filterVinyls` y `sortVinyls` con 500
// documentos sintéticos: 20 repeticiones y p95 ≤ 100 ms por función.
// No amplía la API pública del módulo: se ejecuta a mano con
// `VINYLS_BENCH=1 node js/vinyls/vinylsState.js` y no tiene efecto
// alguno al importar el módulo desde la vista o desde los tests.
//
// Valores de referencia registrados (30/11/2026, Node v24.14.1 en
// Windows): ver la cabecera del PR de T-V20 (#187). Los valores p95
// por función se anotan allí; el render inicial de `#vinyls-section`
// tras pulsar «Vinilos» (≤1 s) se valida con el arnés de QA.
// -------------------------------------------------------------

/** Documentos sintéticos del benchmark (NFR-V01). */
const BENCHMARK_DOCUMENTS = 500;

/** Repeticiones del benchmark (NFR-V01). */
const BENCHMARK_REPETITIONS = 20;

/** Presupuesto de p95 en milisegundos (NFR-V01). */
const BENCHMARK_P95_BUDGET_MS = 100;

/** Géneros usados por la biblioteca sintética (DB-V01). */
const BENCHMARK_GENRES = Object.freeze([
  "Rock",
  "Jazz",
  "Pop",
  "Soul",
  "Funk",
  "Clásica",
]);

/** Estados de posesión barajados en la biblioteca sintética (DB-V01). */
const BENCHMARK_STATUSES = Object.freeze([
  "owned",
  "owned",
  "wishlist",
  "ordered",
  "sold",
]);

/** Formatos internos barajados en la biblioteca sintética (DB-V01). */
const BENCHMARK_FORMATS = Object.freeze(["LP", "2xLP", '12"', '7"', "EP"]);

/** Sufijos con acentos y eñe para ejercitar la normalización NFD. */
const BENCHMARK_WORDS = Object.freeze(["Ámbar", "Ñandú", "Zeta", "Índigo"]);

/**
 * Generador pseudoaleatorio determinista (LCG): el benchmark da el
 * mismo conjunto de documentos en cada ejecución.
 *
 * @param {number} [seed]
 * @returns {() => number} Número en [0, 1).
 */
function createBenchmarkRandom(seed = 20261130) {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

/**
 * Crea la biblioteca sintética de NFR-V01 con la forma de un vinilo
 * normalizado (`normalizeVinylDoc`).
 *
 * @param {number} [count]
 * @returns {Array<Record<string, unknown>>}
 */
function createBenchmarkVinyls(count = BENCHMARK_DOCUMENTS) {
  const random = createBenchmarkRandom();
  const pick = (list) => list[Math.floor(random() * list.length)];
  const baseMillis = 1764547200000; // 2025-12-01T00:00:00Z
  const dayMillis = 86400000;
  const library = [];

  for (let index = 0; index < count; index += 1) {
    const releaseYear = 1960 + Math.floor(random() * 66);
    const trackCount = 3 + Math.floor(random() * 6);
    const tracklist = [];

    for (let track = 0; track < trackCount; track += 1) {
      tracklist.push({
        position: `${String.fromCharCode(65 + (track % 4))}${
          Math.floor(track / 4) + 1
        }`,
        title: `Canción ${index}-${track} ${pick(BENCHMARK_WORDS)}`,
        duration: `${3 + Math.floor(random() * 3)}:${String(
          Math.floor(random() * 60)
        ).padStart(2, "0")}`,
        isFavoriteTrack: random() < 0.1,
      });
    }

    library.push(
      normalizeVinylDoc({
        id: `bench-${String(index).padStart(4, "0")}`,
        artist: `Artista ${index % 120} ${pick(["Pérez", "García", "Núñez"])}`,
        title: `Vinilo ${index} ${pick(BENCHMARK_WORDS)}`,
        ownershipStatus: pick(BENCHMARK_STATUSES),
        vinylFormat: random() < 0.15 ? null : pick(BENCHMARK_FORMATS),
        releaseYear,
        tracklist,
        genres: [pick(BENCHMARK_GENRES), pick(BENCHMARK_GENRES)],
        tags: random() < 0.4 ? [`etiqueta-${index % 10}`] : [],
        collectionIds:
          random() < 0.5 ? [`col-${1 + Math.floor(random() * 2)}`] : [],
        isFavorite: random() < 0.25,
        purchasePrice:
          random() < 0.25 ? null : Math.round(random() * 8000) / 100,
        estimatedValue:
          random() < 0.25 ? null : Math.round(random() * 12000) / 100,
        userRating: random() < 0.3 ? null : Math.round(random() * 20) / 2,
        label: `Sello ${index % 40}`,
        catalogNumber: `CAT-${String(index).padStart(5, "0")}`,
        barcode:
          random() < 0.5 ? `84${String(index).padStart(11, "0")}` : null,
        addedAt: baseMillis - index * dayMillis,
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
 * Una pasada completa del pipeline de NFR-V01, cronometrando por
 * separado las tres funciones: estadísticas de la colección completa,
 * filtro combinado (AC-V26, AC-V27) y orden en sus siete variantes
 * (AC-V28) sobre los 500 documentos.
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
function runVinylsBenchmarkPass(library, now) {
  const statsStart = now();
  const stats = computeVinylsStats(library);
  const statsMs = now() - statsStart;

  const filterStart = now();

  // AC-V26, AC-V27: estado + formato + década + estantería + búsqueda
  // NFD sobre artista/título/sello/catno/barcode y canciones.
  const combined = filterVinyls(library, {
    query: "vinilo",
    status: "owned",
    vinylFormat: "LP",
    decadeId: "1980s",
    collection: "col-1",
  });

  // AC-V26: «Limpiar filtros» devuelve la lista completa.
  const cleared = filterVinyls(library, {});

  // AC-V27: búsqueda con normalización NFD y marcas diacríticas.
  const searched = filterVinyls(library, { query: "ámbar" });

  const filterMs = now() - filterStart;

  const sortStart = now();
  let sorted = 0;

  // AC-V28: las siete claves de orden, incluido el desempate por título.
  for (const option of SORT_OPTIONS) {
    sorted += sortVinyls(library, option.value).length;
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
 * Ejecuta el benchmark de NFR-V01 y devuelve las muestras en ms por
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
function runVinylsBenchmark(repetitions = BENCHMARK_REPETITIONS) {
  const library = createBenchmarkVinyls();

  // Sin `performance.now()` no hay resolución sub-milisegundo: usar
  // `Date.now()` falsearía las muestras, así que el benchmark aborta.
  if (
    typeof performance === "undefined" ||
    typeof performance.now !== "function"
  ) {
    throw new Error("El benchmark de NFR-V01 requiere performance.now().");
  }

  const now = () => performance.now();

  // Una pasada de calentamiento (JIT) que no entra en las muestras.
  const warmup = runVinylsBenchmarkPass(library, now);

  const samples = { stats: [], filter: [], sort: [] };
  let lastResult = warmup;

  for (let index = 0; index < repetitions; index += 1) {
    lastResult = runVinylsBenchmarkPass(library, now);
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
  const complete = samples.stats.length === repetitions;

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
 * Punto de entrada manual del benchmark (NFR-V01). No se exporta: la
 * API pública del módulo no cambia.
 *
 * @returns {void}
 */
function reportVinylsBenchmark() {
  const result = runVinylsBenchmark();
  const label = result.passed ? "PASS" : "FAIL";
  const round = (value) => Math.round(value * 1000) / 1000;

  console.log(
    `[NFR-V01] ${label} p95 estadísticas=${round(result.p95.stats)} ms, ` +
      `filtros=${round(result.p95.filter)} ms y orden=${round(
        result.p95.sort
      )} ms (≤ ${result.budget} ms por función), ${result.documents} ` +
      `documentos, ${result.repetitions} repeticiones`
  );
  console.log(
    `[NFR-V01-JSON] ${JSON.stringify({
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
// principal (`VINYLS_BENCH=1 node js/vinyls/vinylsState.js`). La
// comprobación de `process.argv[1]` impide que se dispare al importarlo
// desde `vinylsView.js`, los tests u otra herramienta.
const benchmarkEntryFile =
  typeof process !== "undefined" &&
  process &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === "string"
    ? process.argv[1]
    : "";

if (
  benchmarkEntryFile.endsWith("vinylsState.js") &&
  process.env &&
  process.env.VINYLS_BENCH === "1"
) {
  reportVinylsBenchmark();
}
