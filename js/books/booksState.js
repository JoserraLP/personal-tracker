// =============================================================
// Estado y lógica pura de la sección Libros.
//
// Módulo ESM puro: no toca el DOM, no hace red y no importa Firebase
// ni nada de `js/movies/*`, `js/series/*` o `js/games/*` (aislamiento
// por categoría). Es la capa que `booksRepository.js`, `booksView.js`
// y los tests comparten sin efectos secundarios.
//
//   - ALG-B01: `computeBooksStats` calcula la barra de estadísticas.
//   - ALG-B02: `filterBooks` y `sortBooks` filtran y ordenan en
//     cliente (nulls al final, colación es-ES).
//   - ALG-B03: `computeProgressPercent`, `setCurrentPage`, `setStatus`
//     e `incrementReread`.
//   - ALG-B04: `parseUserRating` y `parsePageNumber`.
//   - ALG-B10: `findDuplicateBook` deduplica en el orden
//     `isbn13` → `openLibraryKey` → `googleBooksId` →
//     `titleNormalized` + `authorNormalized`.
//   - ALG-B11: `normalizeBookDoc` completa los documentos heredados
//     con sus valores por defecto (solo lectura, nunca escribe).
//   - ALG-CX02: `isPending` (predicado de pendiente por sección) y
//     D-CX02: `pendingFilter` / `togglePendingFilter` (REQ-CX05).
//   - REQ-CSM-1: `mergeCatalogWithLibraryItem` (helper puro que fusiona
//     el catálogo con la biblioteca; books resuelve con el predicado
//     `findDuplicateBook`, tabla R1a).
//   - UI-B11: mapas de estado, formato, propiedad, géneros y orden.
//   - UI-B03: `CATALOG_SUBJECTS` con las temáticas del catálogo.
//
// Los planificadores de ALG-B03 devuelven SOLO los campos que
// cambian (un parche listo para `updateDoc`); el repositorio añade
// `updatedAt: serverTimestamp()`. «Ahora» es el `Timestamp` del
// cliente que pasa el repositorio en el tercer argumento; el valor
// por defecto (`Date.now()`) existe solo para facilitar los tests.
// =============================================================

/** Texto que se muestra cuando una estadística no tiene datos. */
const DASH = "—";

/** Tope de relecturas (DB-B01, AC-B19). */
const MAX_REREAD_COUNT = 999;

/** Límites del modelo de datos (DB-B01). */
const MAX_AUTHORS = 10;
const MAX_GENRES = 10;
const MAX_TAGS = 20;
const MAX_COLLECTIONS = 50;

const STATUS_VALUES = new Set([
  "to_read",
  "reading",
  "read",
  "abandoned",
  "wishlist",
]);

const FORMAT_VALUES = new Set(["physical", "ebook", "audiobook"]);

// -------------------------------------------------------------
// Etiquetas y opciones de UI (UI-B11, UI-B05, UI-B03)
// -------------------------------------------------------------

/**
 * Estado interno de un libro (inglés, DB-B01) → etiqueta visible
 * (UI-B11, AC-B11). Nunca debe mostrarse el valor interno.
 */
export const STATUS_LABELS = Object.freeze({
  to_read: "Pendiente",
  reading: "Leyendo",
  read: "Leído",
  abandoned: "Abandonado",
  wishlist: "Lista de deseos",
});

/**
 * Formato interno → etiqueta visible (UI-B11). La clave `null` se
 * lee como la cadena "null", de modo que `FORMAT_LABELS[null]`
 * funciona igual que `OWNED_LABELS[true]`.
 */
export const FORMAT_LABELS = Object.freeze({
  null: "Sin especificar",
  physical: "Físico",
  ebook: "Digital / Ebook",
  audiobook: "Audiolibro",
});

/**
 * Propiedad → etiqueta visible (UI-B11). En JavaScript las claves
 * booleanas se leen como texto (`OWNED_LABELS[true]` funciona).
 */
export const OWNED_LABELS = Object.freeze({
  true: "Lo tengo",
  false: "No lo tengo",
});

/**
 * Diccionario de géneros de catálogo (materia en inglés) → etiqueta
 * es-ES (UI-B11). Los géneros sin entrada se muestran con su nombre
 * literal.
 */
export const BOOK_GENRE_LABELS_ES = Object.freeze({
  Fiction: "Ficción",
  "Science fiction": "Ciencia ficción",
  Fantasy: "Fantasía",
  "Mystery and detective stories": "Misterio",
  Romance: "Romance",
  History: "Historia",
  Biography: "Biografía",
  "Horror tales": "Terror",
  Poetry: "Poesía",
  Philosophy: "Filosofía",
  "Comics and graphic novels": "Cómics y novelas gráficas",
  "Young adult fiction": "Young adult",
  Science: "Ciencia",
  Cooking: "Cocina",
  Travel: "Viajes",
  Art: "Arte",
  Religion: "Religión",
});

/** Orden por defecto de la biblioteca (UI-B05). */
export const DEFAULT_SORT_KEY = "addedAt";

/**
 * Claves y etiquetas de orden de la biblioteca (UI-B05, ALG-B02). El
 * primer elemento es el orden por defecto. `direction` describe el
 * sentido primario; los nulls siempre quedan al final. Son
 * exactamente 8 claves (AC-B28).
 */
export const SORT_OPTIONS = Object.freeze([
  Object.freeze({
    value: "addedAt",
    label: "Fecha de añadido",
    direction: "desc",
  }),
  Object.freeze({
    value: "finishedAt",
    label: "Fecha de finalizado",
    direction: "desc",
  }),
  Object.freeze({
    value: "progress",
    label: "Progreso (%)",
    direction: "desc",
  }),
  Object.freeze({
    value: "userRating",
    label: "Mi puntuación",
    direction: "desc",
  }),
  Object.freeze({
    value: "externalRating",
    label: "Nota externa",
    direction: "desc",
  }),
  Object.freeze({
    value: "publishYear",
    label: "Año de publicación",
    direction: "desc",
  }),
  Object.freeze({
    value: "author",
    label: "Autor",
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

/**
 * Temáticas populares del catálogo (UI-B03). `query` es la materia
 * que viaja a `browseBooksBySubject` (API-B02: `subject:"{query}"`).
 */
export const CATALOG_SUBJECTS = Object.freeze([
  Object.freeze({
    id: "science-fiction",
    labelEs: "Ciencia ficción",
    query: "science fiction",
  }),
  Object.freeze({ id: "fantasy", labelEs: "Fantasía", query: "fantasy" }),
  Object.freeze({ id: "mystery", labelEs: "Misterio", query: "mystery" }),
  Object.freeze({ id: "romance", labelEs: "Romance", query: "romance" }),
  Object.freeze({ id: "history", labelEs: "Historia", query: "history" }),
  Object.freeze({ id: "biography", labelEs: "Biografía", query: "biography" }),
  Object.freeze({ id: "horror", labelEs: "Terror", query: "horror" }),
  Object.freeze({ id: "poetry", labelEs: "Poesía", query: "poetry" }),
  Object.freeze({
    id: "philosophy",
    labelEs: "Filosofía",
    query: "philosophy",
  }),
  Object.freeze({ id: "comics", labelEs: "Cómics", query: "comics" }),
  Object.freeze({
    id: "young-adult",
    labelEs: "Young adult",
    query: "young adult",
  }),
  Object.freeze({ id: "cooking", labelEs: "Cocina", query: "cooking" }),
  Object.freeze({ id: "travel", labelEs: "Viajes", query: "travel" }),
  Object.freeze({ id: "art", labelEs: "Arte", query: "art" }),
  Object.freeze({ id: "science", labelEs: "Ciencia", query: "science" }),
]);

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

/** Entero no negativo opcional; lo raro cuenta como null. */
function toOptionalNonNegativeInteger(value) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed < 0) return null;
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

/** `totalPages` normalizado: entero ≥ 0 o null. */
function toOptionalTotalPages(value) {
  return toOptionalNonNegativeInteger(value);
}

/** `currentPage` normalizado: entero ≥ 0; lo raro cuenta 0. */
function toCurrentPage(value) {
  const parsed = toOptionalNonNegativeInteger(value);
  return parsed === null ? 0 : parsed;
}

/** Contador defensivo: entero entre 0 y `max`; lo raro cuenta 0. */
function toClampedCount(value, max) {
  const parsed = toOptionalInteger(value);
  if (parsed === null || parsed <= 0) return 0;
  return Math.min(parsed, max);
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
 * y con espacios colapsados (DB-B01, ALG-B02, ALG-B10).
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeBookText(value) {
  return normalizeTitle(String(value ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
}

/** Slug estable de un género (`"Science fiction"` → `"science-fiction"`). */
function slugifyGenre(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** `genreIds` deduplicados y limitados a 10 (D-B08, DB-B01). */
function genreIdsOf(genres) {
  const ids = [];
  for (const genre of genres) {
    const slug = slugifyGenre(genre);
    if (slug === "" || ids.includes(slug)) continue;
    ids.push(slug);
    if (ids.length >= MAX_GENRES) break;
  }
  return ids;
}

/** ISBN canónico: sin guiones ni espacios; "" si no hay texto. */
function normalizeIsbn(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[-\s]/g, "").toUpperCase();
}

/** `openLibraryKey` canónica: sin prefijo `/works/`. */
function normalizeOpenLibraryKey(value) {
  const text = toTrimmedString(value);
  if (text === null) return null;
  const marker = "/works/";
  const index = text.lastIndexOf(marker);
  const key = index >= 0 ? text.slice(index + marker.length) : text;
  const trimmed = key.replace(/^\/+|\/+$/g, "").trim();
  return trimmed === "" ? null : trimmed;
}

/** Estado de libro válido o `to_read` (DB-B01, ALG-B11). */
function normalizeBookStatus(value) {
  if (typeof value !== "string") return "to_read";
  const key = value.trim();
  return STATUS_VALUES.has(key) ? key : "to_read";
}

/** Formato de libro válido o null (DB-B01, ALG-B11). */
function normalizeBookFormat(value) {
  if (typeof value !== "string") return null;
  const key = value.trim();
  return FORMAT_VALUES.has(key) ? key : null;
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
 * Redondeo comercial a 1 decimal y formato español (ALG-B01): 8,35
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
  const title = normalizeTitle(isPlainObject(item) ? item.title : "");
  return title === "" ? null : title;
}

/** Primer autor comparable o null. */
function authorOrNull(item) {
  if (!isPlainObject(item) || !Array.isArray(item.authors)) return null;
  for (const author of item.authors) {
    const text = normalizeTitle(author);
    if (text !== "") return text;
  }
  return null;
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

/**
 * «Ahora» para los planificadores (ALG-B03): fecha local del cliente.
 * El valor por defecto (`Date.now()`) existe para el uso de la vista;
 * los tests inyectan un valor fijo para conservar la pureza.
 */
function resolveNow(now) {
  return now === undefined ? Date.now() : now;
}

// -------------------------------------------------------------
// ALG-B11 — Normalización de documentos heredados (AC-B36, REQ-B17)
// -------------------------------------------------------------

/**
 * @typedef {Object} NormalizedBook
 * @property {string} title
 * @property {string} titleNormalized
 * @property {string} authorNormalized
 * @property {string[]} authors
 * @property {string[]} genres
 * @property {string[]} genreIds
 * @property {string[]} tags
 * @property {string[]} collectionIds
 * @property {string} status
 * @property {boolean} owned
 * @property {boolean} isFavorite
 * @property {string|null} format
 * @property {number} currentPage
 * @property {number|null} totalPages
 * @property {number|null} progressPercent
 * @property {number} rereadCount
 * @property {number|null} userRating
 * @property {number|null} externalRating
 */

/**
 * Copia normalizada de un documento de `books` (ALG-B11, AC-B36).
 *
 * Completa los campos heredados o ausentes con sus valores por
 * defecto para que filtros, orden, estadísticas y render nunca vean
 * `undefined` ni `NaN`: `status:"to_read"`, `owned:false`,
 * `isFavorite:false`, `format:null`, `currentPage:0`, `totalPages:null`,
 * `progressPercent` recalculado, `rereadCount:0`,
 * `collectionIds`/`genres`/`genreIds`/`tags`/`authors` vacíos,
 * `authorNormalized`/`titleNormalized` recalculados, etc. **Solo
 * lectura**: no escribe en Firestore; el backfill real ocurre en la
 * primera escritura del repositorio (DB-B04, REQ-B17).
 *
 * @param {unknown} raw
 * @returns {NormalizedBook}
 */
export function normalizeBookDoc(raw) {
  const doc = isPlainObject(raw) ? raw : {};
  const title = normalizeTitle(doc.title);
  const updatedAt = doc.updatedAt ?? null;
  const authors = toStringArray(doc.authors, MAX_AUTHORS);
  const genres = toStringArray(doc.genres, MAX_GENRES);
  const storedGenreIds = toStringArray(doc.genreIds, MAX_GENRES);
  const genreIds =
    storedGenreIds.length > 0 ? storedGenreIds : genreIdsOf(genres);
  const currentPage = toCurrentPage(doc.currentPage);
  const totalPages = toOptionalTotalPages(doc.totalPages);

  return {
    ...doc,
    title,
    titleNormalized:
      title === ""
        ? typeof doc.titleNormalized === "string"
          ? normalizeBookText(doc.titleNormalized)
          : ""
        : normalizeBookText(title),
    subtitle: toTrimmedString(doc.subtitle),
    authors,
    authorNormalized: authors.length > 0 ? normalizeBookText(authors[0]) : "",
    publishYear: toOptionalIntegerInRange(doc.publishYear, 1000, 9999),
    publisher: toTrimmedString(doc.publisher),
    totalPages,
    language: toTrimmedString(doc.language),
    seriesName: toTrimmedString(doc.seriesName),
    seriesIndex: toOptionalInteger(doc.seriesIndex),
    genres,
    genreIds,
    coverUrl: toTrimmedString(doc.coverUrl),
    description: typeof doc.description === "string" ? doc.description : "",
    externalRating: toOptionalNumberInRange(doc.externalRating, 0, 5),
    ratingsCount: toOptionalNonNegativeInteger(doc.ratingsCount),
    catalogUrl: toTrimmedString(doc.catalogUrl),
    status: normalizeBookStatus(doc.status),
    owned: toBoolean(doc.owned, false),
    format: normalizeBookFormat(doc.format),
    currentPage,
    progressPercent: computeProgressPercent(currentPage, totalPages),
    rereadCount: toClampedCount(doc.rereadCount, MAX_REREAD_COUNT),
    isFavorite: toBoolean(doc.isFavorite, false),
    startedAt: doc.startedAt ?? null,
    finishedAt: doc.finishedAt ?? null,
    userRating: toOptionalNumberInRange(doc.userRating, 0, 10),
    userReview: typeof doc.userReview === "string" ? doc.userReview : null,
    tags: toStringArray(doc.tags, MAX_TAGS),
    hasSpoilers: toBoolean(doc.hasSpoilers, false),
    collectionIds: toStringArray(doc.collectionIds, MAX_COLLECTIONS),
    metadataCachedAt: doc.metadataCachedAt ?? null,
    openLibraryKey: normalizeOpenLibraryKey(doc.openLibraryKey),
    googleBooksId: toTrimmedString(doc.googleBooksId),
    isbn13: toTrimmedString(normalizeIsbn(doc.isbn13)) ?? null,
    isbn10: toTrimmedString(normalizeIsbn(doc.isbn10)) ?? null,
    updatedAt,
    addedAt: doc.addedAt ?? updatedAt,
  };
}

// -------------------------------------------------------------
// ALG-B01 — Estadísticas de la biblioteca (AC-B29, AC-B41)
// -------------------------------------------------------------

/**
 * @typedef {Object} BooksStats
 * @property {number|string} readCount
 * @property {number|string} readingCount
 * @property {number|string} ownedCount
 * @property {number|string} totalPagesRead
 * @property {string} avgUserRating
 * @property {string} avgExternalRating
 */

/**
 * Calcula la barra de estadísticas del snapshot (ALG-B01, AC-B29).
 *
 * - `readCount` / `readingCount`: libros con ese estado.
 * - `ownedCount`: libros con `owned === true`.
 * - `totalPagesRead`: suma de `totalPages` de los leídos (0 si es
 *   null) **más** la `currentPage` de los que están en lectura.
 * - `avgUserRating`: media de `userRating` distinto de null, 1
 *   decimal y formato es-ES («9,0»).
 * - `avgExternalRating`: media de `externalRating` (escala 0–5)
 *   multiplicada por 2 (escala 0–10), 1 decimal.
 *
 * Los documentos se normalizan aquí (ALG-B11), de modo que un doc
 * heredado sin `currentPage`/`externalRating` cuenta 0/`null` y nunca
 * produce `NaN`. Con la biblioteca vacía (o solo con entradas que no
 * son objetos) todas las cifras son «—» (AC-B41).
 *
 * @param {Array<Record<string, unknown>>} books
 * @returns {BooksStats}
 */
export function computeBooksStats(books) {
  const list = Array.isArray(books) ? books.filter(isPlainObject) : [];

  if (list.length === 0) {
    return {
      readCount: DASH,
      readingCount: DASH,
      ownedCount: DASH,
      totalPagesRead: DASH,
      avgUserRating: DASH,
      avgExternalRating: DASH,
    };
  }

  let readCount = 0;
  let readingCount = 0;
  let ownedCount = 0;
  let totalPagesRead = 0;
  let userRatingSum = 0;
  let userRatingCount = 0;
  let externalSum = 0;
  let externalCount = 0;

  for (const raw of list) {
    const book = normalizeBookDoc(raw);

    if (book.status === "read") {
      readCount += 1;
      totalPagesRead += book.totalPages ?? 0;
    } else if (book.status === "reading") {
      readingCount += 1;
      totalPagesRead += book.currentPage;
    }

    if (book.owned) ownedCount += 1;

    if (book.userRating !== null) {
      userRatingSum += book.userRating;
      userRatingCount += 1;
    }

    if (book.externalRating !== null) {
      // Escala 0–5 → 0–10 (D-B09).
      externalSum += book.externalRating * 2;
      externalCount += 1;
    }
  }

  return {
    readCount,
    readingCount,
    ownedCount,
    totalPagesRead,
    avgUserRating:
      userRatingCount > 0
        ? formatOneDecimal(userRatingSum / userRatingCount)
        : DASH,
    avgExternalRating:
      externalCount > 0 ? formatOneDecimal(externalSum / externalCount) : DASH,
  };
}

// -------------------------------------------------------------
// ALG-B02 — Filtros de cliente (AC-B26, AC-B27)
// -------------------------------------------------------------

/**
 * @typedef {Object} BooksLibraryFilters
 * @property {string} [query] Búsqueda en título/subtítulo/autores/saga e ISBN.
 * @property {string} [status] Estado interno, ""/«all» o «favorites».
 * @property {boolean} [favorite] Pseudofiltro de favoritos.
 * @property {string|null} [format] Formato interno (igualdad).
 * @property {boolean|string|null} [owned] Propiedad (igualdad).
 * @property {string} [genre] Slug miembro de `genreIds`.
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
 * Filtra la biblioteca en cliente (ALG-B02, AC-B26, AC-B27). Todos
 * los criterios se combinan con AND:
 *
 * - `query`: búsqueda en `title`+`subtitle`+`authors`+`seriesName` con
 *   NFD y sin marcas, y en `isbn13`/`isbn10` sin guiones ni espacios.
 * - `status`: igualdad; «all»/"" no filtra; «favorites» es el
 *   pseudofiltro `isFavorite === true`.
 * - `format` y `owned`: igualdad.
 * - `genre`: valor (slug) miembro de `genreIds` (D-B08).
 * - `collection`: id miembro de `collectionIds`.
 *
 * @param {Array<Record<string, unknown>>} books
 * @param {BooksLibraryFilters} [filters]
 * @returns {Array<NormalizedBook>}
 */
export function filterBooks(books, filters = {}) {
  const list = Array.isArray(books) ? books : [];
  const input = isPlainObject(filters) ? filters : {};

  const queryText = normalizeBookText(input.query);
  const queryIsbn = normalizeIsbn(
    typeof input.query === "string" ? input.query : ""
  );
  const searchIsbn = /^[0-9X]+$/.test(queryIsbn) && queryIsbn !== "";

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "";
  const statusFilter =
    rawStatus === "" ||
    rawStatus === "all" ||
    rawStatus === "favorites" ||
    rawStatus === "favorite"
      ? null
      : rawStatus;
  const wantsFavorite =
    input.favorite === true ||
    rawStatus === "favorites" ||
    rawStatus === "favorite";

  let formatFilter = null;
  let wantsNullFormat = false;
  if (typeof input.format === "string") {
    const format = input.format.trim();
    if (format !== "" && format !== "all") {
      if (["null", "none", "sin-especificar"].includes(format)) {
        wantsNullFormat = true;
      } else {
        formatFilter = format;
      }
    }
  }

  const ownedFilter = toOwnedFilter(input.owned);

  const genreFilter =
    typeof input.genre === "string" ? input.genre.trim() : "";
  const collectionFilter =
    typeof input.collection === "string" ? input.collection.trim() : "";

  const result = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const book = normalizeBookDoc(raw);

    if (statusFilter !== null && book.status !== statusFilter) continue;
    if (wantsFavorite && !book.isFavorite) continue;

    if (wantsNullFormat && book.format !== null) continue;
    if (formatFilter !== null && book.format !== formatFilter) continue;

    if (ownedFilter !== null && book.owned !== ownedFilter) continue;
    if (genreFilter !== "" && !book.genreIds.includes(genreFilter)) continue;
    if (
      collectionFilter !== "" &&
      !book.collectionIds.includes(collectionFilter)
    ) {
      continue;
    }

    if (queryText !== "" || searchIsbn) {
      const searchTarget = [
        normalizeBookText(book.title),
        normalizeBookText(book.subtitle),
        ...book.authors.map((author) => normalizeBookText(author)),
        normalizeBookText(book.seriesName),
      ].join(" ");

      const textMatch =
        queryText !== "" && searchTarget.includes(queryText);
      const isbnMatch =
        searchIsbn &&
        (normalizeIsbn(book.isbn13) === queryIsbn ||
          normalizeIsbn(book.isbn10) === queryIsbn);

      if (!textMatch && !isbnMatch) continue;
    }

    result.push(book);
  }

  return result;
}

// -------------------------------------------------------------
// ALG-B02 — Orden de cliente (AC-B28)
// -------------------------------------------------------------

/** Valor primario de ordenación para una clave de ALG-B02. */
function sortableValue(book, key) {
  if (!isPlainObject(book)) return null;

  if (key === "addedAt" || key === "finishedAt") {
    return toSortableMillis(book[key]);
  }

  if (key === "author") return authorOrNull(book);

  if (key === "progress") return toSortableNumber(book.progressPercent);

  return toSortableNumber(book[key]);
}

/**
 * Ordena una copia de la biblioteca (ALG-B02, AC-B28).
 *
 * - `addedAt`, `finishedAt`, `progress`, `userRating`,
 *   `externalRating` y `publishYear`: descendente.
 * - `author` y `title`: ascendente con `Intl.Collator("es-ES")`.
 * - Los valores ausentes o null quedan siempre al final, en ambos
 *   sentidos; ningún libro desaparece.
 * - Desempate: título ascendente con colación es-ES.
 *
 * @param {Array<Record<string, unknown>>} books
 * @param {string} [sortKey]
 * @returns {Array<NormalizedBook>}
 */
export function sortBooks(books, sortKey = DEFAULT_SORT_KEY) {
  const list = Array.isArray(books)
    ? books.filter(isPlainObject).map(normalizeBookDoc)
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

    if (key === "author") {
      const result = titleCollator.compare(valueA, valueB);
      return direction === "asc" ? result : -result;
    }

    const ascending = valueA < valueB ? -1 : 1;
    return direction === "asc" ? ascending : -ascending;
  });
}

// -------------------------------------------------------------
// ALG-B03 — Progreso y transiciones (AC-B12..B14, AC-B19, AC-B40)
// -------------------------------------------------------------

/** Mensaje exacto de página que supera el total (ALG-B03, AC-B14). */
export const CURRENT_PAGE_ERROR_MESSAGE =
  "La página actual no puede superar las páginas totales.";

/** Mensaje exacto de página inválida (ALG-B04, AC-B40). */
export const PAGE_NUMBER_ERROR_MESSAGE =
  "Introduce un número de página válido.";

/** Mensaje exacto de nota personal inválida (ALG-B04, AC-B16). */
export const USER_RATING_ERROR_MESSAGE =
  "Introduce una nota entre 0 y 10, en medios puntos.";

/** Error de validación de la página actual, con `code` estable. */
export class CurrentPageError extends Error {
  /**
   * @param {string} [message]
   */
  constructor(message = CURRENT_PAGE_ERROR_MESSAGE) {
    super(message);
    this.name = "CurrentPageError";
    this.code = "PAGE_EXCEEDS_TOTAL";
  }
}

/** Error de validación del número de página, con `code` estable. */
export class PageNumberError extends Error {
  /**
   * @param {string} [message]
   */
  constructor(message = PAGE_NUMBER_ERROR_MESSAGE) {
    super(message);
    this.name = "PageNumberError";
    this.code = "INVALID_PAGE_NUMBER";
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
 * Porcentaje de lectura (ALG-B03, AC-B12, AC-B14).
 *
 * `totalPages == null` o `<= 0` devuelve `null`; si no, redondea
 * `currentPage / totalPages * 100` y lo acota a 0–100. Una
 * `currentPage` ausente cuenta 0.
 *
 * @param {unknown} currentPage
 * @param {unknown} totalPages
 * @returns {number|null}
 */
export function computeProgressPercent(currentPage, totalPages) {
  const total = toOptionalTotalPages(totalPages);
  if (total === null || total <= 0) return null;

  const current = toOptionalNumber(currentPage) ?? 0;
  const percent = Math.round((current / total) * 100);
  return Math.min(Math.max(percent, 0), 100);
}

/**
 * Convierte el valor de un campo de nota a `number | null`
 * (ALG-B04, AC-B16).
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
 * Convierte el valor de un campo de página a `number | null`
 * (ALG-B04, AC-B40).
 *
 * Vacío o `null` devuelve `null` sin error. Solo acepta enteros ≥ 0;
 * lo demás lanza `PageNumberError`. Si `totalPages` es conocido
 * (entero > 0) y la página lo supera, lanza `CurrentPageError` con el
 * mensaje exacto de ALG-B03.
 *
 * @param {unknown} raw
 * @param {unknown} [totalPages]
 * @returns {number|null}
 * @throws {PageNumberError|CurrentPageError}
 */
export function parsePageNumber(raw, totalPages) {
  if (raw === null || raw === undefined) return null;

  let candidate;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    candidate = Number(trimmed);
  } else if (typeof raw === "number") {
    candidate = raw;
  } else {
    throw new PageNumberError();
  }

  if (
    !Number.isFinite(candidate) ||
    !Number.isInteger(candidate) ||
    candidate < 0
  ) {
    throw new PageNumberError();
  }

  const total = toOptionalTotalPages(totalPages);
  if (total !== null && total > 0 && candidate > total) {
    throw new CurrentPageError();
  }

  return candidate;
}

/**
 * Parche de cambio de página (ALG-B03, AC-B12, AC-B40).
 *
 * Acepta `(book, raw)` —la forma preferida, valida contra
 * `book.totalPages`— o `(raw, totalPages)`. Devuelve el parche
 * `{ currentPage, progressPercent }` listo para `updateDoc`; una
 * entrada vacía se guarda como página 0. Si la página no es válida o
 * supera el total, lanza y **no se guarda**.
 *
 * @param {Record<string, unknown>|unknown} bookOrRaw
 * @param {unknown} rawOrTotalPages
 * @returns {{ currentPage: number, progressPercent: number|null }}
 * @throws {PageNumberError|CurrentPageError}
 */
export function setCurrentPage(bookOrRaw, rawOrTotalPages) {
  let raw;
  let totalPages;

  if (isPlainObject(bookOrRaw)) {
    raw = rawOrTotalPages;
    totalPages = bookOrRaw.totalPages;
  } else {
    raw = bookOrRaw;
    totalPages = rawOrTotalPages;
  }

  const parsed = parsePageNumber(raw, totalPages);
  const currentPage = parsed === null ? 0 : parsed;

  return {
    currentPage,
    progressPercent: computeProgressPercent(currentPage, totalPages),
  };
}

/** Estado actual normalizado de un libro. */
function currentStatus(book) {
  return normalizeBookStatus(isPlainObject(book) ? book.status : undefined);
}

/** `startedAt` actual o null. */
function currentStartedAt(book) {
  return isPlainObject(book) ? book.startedAt ?? null : null;
}

/**
 * Parche de una transición manual de estado (ALG-B03, AC-B13).
 *
 * - Hacia `read` desde otro estado: `status="read"`, `currentPage =
 *   totalPages` (solo si se conoce), `progressPercent` recalculado y
 *   `finishedAt = ahora`.
 * - Ya en `read` (**idempotente**): solo se reafirma `status`, sin
 *   tocar `finishedAt`, `currentPage` ni `rereadCount`.
 * - Hacia `reading` desde otro estado con `startedAt == null`:
 *   `startedAt = ahora`.
 * - Salir de `read` a otro estado: solo cambia `status` (historial
 *   intacto).
 *
 * Devuelve únicamente los campos cambiados para que el repositorio
 * los escriba con `updatedAt: serverTimestamp()`.
 *
 * @param {Record<string, unknown>} book
 * @param {"to_read"|"reading"|"read"|"abandoned"|"wishlist"} nextStatus
 * @param {unknown} [now] Timestamp del cliente (`Timestamp.now()`).
 * @returns {Record<string, unknown>}
 * @throws {TypeError} Si el estado no es uno de los cinco válidos.
 */
export function setStatus(book, nextStatus, now) {
  if (
    typeof nextStatus !== "string" ||
    !STATUS_VALUES.has(nextStatus)
  ) {
    throw new TypeError("Estado de libro no válido.");
  }

  const at = resolveNow(now);
  const previous = currentStatus(book);

  if (nextStatus === "read") {
    // Idempotente: elegir «Leído» estando ya en «Leído» no toca
    // finishedAt, currentPage ni rereadCount (AC-B13).
    if (previous === "read") return { status: "read" };

    const totalPages = isPlainObject(book)
      ? toOptionalTotalPages(book.totalPages)
      : null;
    const currentPage =
      totalPages !== null
        ? totalPages
        : isPlainObject(book)
          ? toCurrentPage(book.currentPage)
          : 0;

    return {
      status: "read",
      currentPage,
      progressPercent: computeProgressPercent(currentPage, totalPages),
      finishedAt: at,
    };
  }

  if (
    nextStatus === "reading" &&
    previous !== "reading" &&
    currentStartedAt(book) === null
  ) {
    return { status: "reading", startedAt: at };
  }

  return { status: nextStatus };
}

/**
 * Parche de «+1 relectura» (ALG-B03, AC-B19).
 *
 * Suma una relectura con tope 999 y no toca `startedAt` ni
 * `finishedAt`. En el tope devuelve el mismo 999 (no sube).
 *
 * @param {Record<string, unknown>} book
 * @returns {{ rereadCount: number }}
 */
export function incrementReread(book) {
  const count = toClampedCount(
    isPlainObject(book) ? book.rereadCount : undefined,
    MAX_REREAD_COUNT
  );
  return { rereadCount: Math.min(count + 1, MAX_REREAD_COUNT) };
}

// -------------------------------------------------------------
// ALG-B10 — Deduplicado contra el snapshot cargado (AC-B10)
// -------------------------------------------------------------

/** `titleNormalized` de un doc del snapshot (recalculado si falta). */
function storedTitleNormalized(item) {
  const stored = isPlainObject(item) ? item.titleNormalized : undefined;
  if (typeof stored === "string" && stored.trim() !== "") {
    return normalizeBookText(stored);
  }
  return normalizeBookText(isPlainObject(item) ? item.title : "");
}

/** `authorNormalized` de un doc del snapshot (recalculado si falta). */
function storedAuthorNormalized(item) {
  if (!isPlainObject(item)) return "";
  const stored = item.authorNormalized;
  if (typeof stored === "string" && stored.trim() !== "") {
    return normalizeBookText(stored);
  }
  if (Array.isArray(item.authors)) {
    for (const author of item.authors) {
      const text = normalizeBookText(author);
      if (text !== "") return text;
    }
  }
  return "";
}

/**
 * Busca en el snapshot el documento que corresponde a un candidato
 * (ALG-B10, AC-B10, D-B04).
 *
 * Orden estricto y excluyente: (1) `isbn13`, (2) `openLibraryKey`,
 * (3) `googleBooksId`, (4) `titleNormalized` + `authorNormalized`.
 * Cada criterio solo se compara si el candidato trae un valor no
 * nulo; el primer criterio con coincidencia gana. Sin coincidencia
 * devuelve `null`. No modifica ni el snapshot ni el candidato.
 *
 * @param {Array<Record<string, unknown>>} snapshot
 * @param {Record<string, unknown>} candidate
 * @returns {Record<string, unknown>|null}
 */
export function findDuplicateBook(snapshot, candidate) {
  const list = Array.isArray(snapshot) ? snapshot : [];
  if (!isPlainObject(candidate)) return null;

  const isbn13 = normalizeIsbn(candidate.isbn13);
  if (isbn13 !== "") {
    const match = list.find(
      (item) => isPlainObject(item) && normalizeIsbn(item.isbn13) === isbn13
    );
    if (match !== undefined) return match;
  }

  const openLibraryKey = normalizeOpenLibraryKey(candidate.openLibraryKey);
  if (openLibraryKey !== null) {
    const match = list.find(
      (item) =>
        isPlainObject(item) &&
        normalizeOpenLibraryKey(item.openLibraryKey) === openLibraryKey
    );
    if (match !== undefined) return match;
  }

  const googleBooksId = toTrimmedString(candidate.googleBooksId);
  if (googleBooksId !== null) {
    const match = list.find(
      (item) =>
        isPlainObject(item) &&
        toTrimmedString(item.googleBooksId) === googleBooksId
    );
    if (match !== undefined) return match;
  }

  const titleKey = storedTitleNormalized(candidate);
  const authorKey = storedAuthorNormalized(candidate);
  if (titleKey === "" || authorKey === "") return null;

  const match = list.find(
    (item) =>
      isPlainObject(item) &&
      storedTitleNormalized(item) === titleKey &&
      storedAuthorNormalized(item) === authorKey
  );
  return match === undefined ? null : match;
}

// -------------------------------------------------------------
// REQ-CSM-1 — Fusión del catálogo con la biblioteca (D-CSM-2)
//
// El helper es PURO (C-1): sin I/O, sin Firestore, sin DOM y sin
// estado global. Mismas entradas -> misma salida.
//
// La fuente del índice de books es el predicado `findDuplicateBook`
// (ALG-B10) sobre el snapshot en memoria, envuelto como resolver
// (tabla R1a, D-CSM-4): books NO usa un `Map` con clave `String(...)`,
// porque su clave de catálogo es compuesta (`isbn13` →
// `openLibraryKey` → `googleBooksId` → `title` + `author`).
// -------------------------------------------------------------

/**
 * @typedef {Object} BooksLibraryItem
 * @property {string} docId Id del documento de Firestore.
 * @property {string} status Estado literal de la biblioteca (sin
 *   normalizar, C-7).
 * @property {boolean} isFavorite Marcador de favorito.
 * @property {number|null} rating Valoración personal, verbatim (R1b).
 * @property {number|null} progress Página actual, verbatim; `null`
 *   cuando no está registrada (R1c).
 * @property {string} notes Review de la biblioteca ("" si está vacío).
 * @property {number} addedAt Fecha de alta en epoch ms.
 */

/**
 * @typedef {Object} BooksCatalogMergeResult
 * @property {unknown} catalog Item del catálogo, intacto (C-4).
 * @property {BooksLibraryItem|null} libraryItem Entrada de la
 *   biblioteca o `null` cuando el item no está en la biblioteca.
 * @property {boolean} isTracked `true` <=> `libraryItem !== null`.
 */

/**
 * Identificador externo de un item del catálogo (books): la clave del
 * catálogo (`openLibraryKey` → `googleBooksId` → `isbn13` → `id`).
 *
 * Se devuelve SIEMPRE como cadena: el helper la normaliza otra vez
 * con `String(...)` antes de invocar el resolver (C-2).
 *
 * @param {unknown} item
 * @returns {string}
 */
function catalogExternalId(item) {
  const source = isPlainObject(item) ? item : {};
  for (const key of ["openLibraryKey", "googleBooksId", "isbn13", "id"]) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

/**
 * Id del documento de la biblioteca (`id` → `bookId` → `docId`).
 * @param {unknown} entry
 * @returns {string}
 */
function libraryDocIdOf(entry) {
  const source = isPlainObject(entry) ? entry : {};
  for (const key of ["id", "bookId", "docId"]) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

/**
 * Número verbatim de un campo de la biblioteca: `null` cuando el
 * campo no está registrado. El valor se copia TAL CUAL, sin
 * convertir la escala (C-7, R1b).
 * @param {unknown} value
 * @returns {number|null}
 */
function toVerbatimNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Fecha de alta en epoch ms. Un `Timestamp` de Firestore se convierte
 * a milisegundos; cualquier otro valor cuenta como 0.
 * @param {unknown} value
 * @returns {number}
 */
function toAddedAtMillis(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value !== null && typeof value === "object") {
    const millis = typeof value.toMillis === "function" ? value.toMillis() : null;
    if (typeof millis === "number" && Number.isFinite(millis)) return millis;
  }
  return 0;
}

/**
 * Fusiona los metadatos remotos de un item del catálogo con los datos
 * personales de la biblioteca (REQ-CSM-1, C-1..C-7).
 *
 * - **Puro**: sin I/O, sin Firestore, sin DOM y sin estado global.
 *   Determinista: las mismas entradas devuelven la misma salida (C-1).
 * - **Clave**: el resolver se invoca SIEMPRE con `String(externalId)`
 *   (C-2); nunca se compara un `Number` con un `String`.
 * - **Precedencia**: la biblioteca gana en `docId`, `status`,
 *   `isFavorite`, `rating`, `progress` y `notes` (C-3). El catálogo
 *   solo aporta metadatos remotos.
 * - **Verbatim**: `status`, `rating` y `progress` se copian tal cual,
 *   sin normalizar ni convertir escalas (C-7, R1b). `progress` es la
 *   página actual (`currentPage`) y vale `null` cuando no está
 *   registrada (R1c).
 * - **No mutación**: ni el item del catálogo ni la entrada del índice
 *   se modifican (C-4).
 * - **Ausencia**: si el resolver devuelve `undefined`, `libraryItem`
 *   es `null`, `isTracked` es `false` y el catálogo queda intacto (C-5).
 *
 * @template TCatalog
 * @template TLibraryEntry
 * @param {TCatalog} catalogItem Item crudo del catálogo.
 * @param {(externalId: string) => TLibraryEntry|undefined} resolveLibraryEntry
 *   Resolver sobre el índice en memoria de la biblioteca.
 * @returns {BooksCatalogMergeResult}
 */
export function mergeCatalogWithLibraryItem(catalogItem, resolveLibraryEntry) {
  const catalog = catalogItem;
  const resolver =
    typeof resolveLibraryEntry === "function" ? resolveLibraryEntry : null;
  const entry = resolver
    ? resolver(String(catalogExternalId(catalogItem)))
    : undefined;

  if (entry === null || entry === undefined) {
    return { catalog, libraryItem: null, isTracked: false };
  }

  const source = isPlainObject(entry) ? entry : {};
  return {
    catalog,
    libraryItem: {
      docId: libraryDocIdOf(source),
      status: typeof source.status === "string" ? source.status : "",
      isFavorite: source.isFavorite === true,
      rating: toVerbatimNumber(source.userRating),
      progress: toVerbatimNumber(source.currentPage),
      notes: typeof source.userReview === "string" ? source.userReview : "",
      addedAt: toAddedAtMillis(source.addedAt),
    },
    isTracked: true,
  };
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
export const CATALOG_SECTION = "books";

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
 * @param {string} section Sección del catálogo (`"books"`, ...).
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
// NFR-B01 — Benchmark de rendimiento (solo desarrollo)
//
// Mide `computeBooksStats`, `filterBooks` y `sortBooks` con 500
// documentos sintéticos: 20 repeticiones y p95 ≤ 100 ms por función.
// No amplía la API pública del módulo: se ejecuta a mano con
// `BOOKS_BENCH=1 node js/books/booksState.js` y no tiene efecto alguno
// al importar el módulo desde la vista o desde los tests.
//
// Valores de referencia registrados (29/11/2026, Node v24.14.1 en
// Windows): ver la cabecera del PR de T-B19 (#164). Los valores p95
// por función se anotan allí; el render inicial de `#books-section`
// tras pulsar «Libros» (≤1 s) lo valida QA por separado.
// -------------------------------------------------------------

/** Documentos sintéticos del benchmark (NFR-B01). */
const BENCHMARK_DOCUMENTS = 500;

/** Repeticiones del benchmark (NFR-B01). */
const BENCHMARK_REPETITIONS = 20;

/** Presupuesto de p95 en milisegundos (NFR-B01). */
const BENCHMARK_P95_BUDGET_MS = 100;

/** Géneros de catálogo usados por la biblioteca sintética (UI-B11). */
const BENCHMARK_GENRES = Object.freeze([
  "Fiction",
  "Science fiction",
  "Fantasy",
  "Mystery and detective stories",
  "Romance",
  "History",
]);

/** Estados internos barajados en la biblioteca sintética (DB-B01). */
const BENCHMARK_STATUSES = Object.freeze([
  "to_read",
  "reading",
  "read",
  "abandoned",
  "wishlist",
]);

/** Formatos internos barajados en la biblioteca sintética (DB-B01). */
const BENCHMARK_FORMATS = Object.freeze(["physical", "ebook", "audiobook"]);

/**
 * Generador pseudoaleatorio determinista (LCG): el benchmark da el
 * mismo conjunto de documentos en cada ejecución.
 *
 * @param {number} [seed]
 * @returns {() => number} Número en [0, 1).
 */
function createBenchmarkRandom(seed = 20261129) {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

/**
 * Crea la biblioteca sintética de NFR-B01 con la forma de un libro
 * normalizado (`normalizeBookDoc`).
 *
 * @param {number} [count]
 * @returns {Array<Record<string, unknown>>}
 */
function createBenchmarkBooks(count = BENCHMARK_DOCUMENTS) {
  const random = createBenchmarkRandom();
  const pick = (list) => list[Math.floor(random() * list.length)];
  const baseMillis = 1764547200000; // 2025-12-01T00:00:00Z
  const dayMillis = 86400000;
  const library = [];

  for (let index = 0; index < count; index += 1) {
    const status = pick(BENCHMARK_STATUSES);
    const totalPages =
      random() < 0.15 ? null : 120 + Math.floor(random() * 600);
    const currentPage =
      totalPages === null
        ? Math.floor(random() * 200)
        : Math.floor(random() * (totalPages + 1));

    library.push(
      normalizeBookDoc({
        id: `bench-${String(index).padStart(4, "0")}`,
        title: `Libro ${index} ${pick(["Ámbar", "Ñandú", "Zeta", "Índigo"])}`,
        subtitle: random() < 0.5 ? `Subtítulo ${index}` : null,
        authors: [`Autor ${index % 50}`, pick(["Pérez", "García", "Núñez"])],
        genres: [pick(BENCHMARK_GENRES), pick(BENCHMARK_GENRES)],
        collectionIds:
          random() < 0.5 ? [`col-${1 + Math.floor(random() * 2)}`] : [],
        status,
        owned: random() < 0.7,
        isFavorite: random() < 0.25,
        format: random() < 0.2 ? null : pick(BENCHMARK_FORMATS),
        currentPage,
        totalPages,
        userRating: random() < 0.3 ? null : Math.round(random() * 20) / 2,
        externalRating: random() < 0.2 ? null : Math.round(random() * 50) / 10,
        publishYear: 1950 + Math.floor(random() * 75),
        isbn13:
          random() < 0.5
            ? `978000000${String(index).padStart(4, "0")}`
            : null,
        isbn10:
          random() < 0.3
            ? `00000000${String(index % 100).padStart(2, "0")}`
            : null,
        seriesName: random() < 0.4 ? `Saga ${index % 20}` : null,
        addedAt: baseMillis - index * dayMillis,
        finishedAt:
          status === "read" ? baseMillis - (index * dayMillis) / 2 : null,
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
 * Una pasada completa del pipeline de NFR-B01, cronometrando por
 * separado las tres funciones: estadísticas de la biblioteca completa,
 * filtro combinado (AC-B26, AC-B27) y orden en sus ocho variantes
 * (AC-B28) sobre los 500 documentos.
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
function runBooksBenchmarkPass(library, now) {
  const statsStart = now();
  const stats = computeBooksStats(library);
  const statsMs = now() - statsStart;

  const filterStart = now();

  // AC-B26, AC-B27: estado + formato + propiedad + género + estantería
  // + búsqueda NFD sobre título/subtítulo/autores/saga.
  const combined = filterBooks(library, {
    query: "libro",
    status: "read",
    format: "physical",
    owned: true,
    genre: "fiction",
    collection: "col-1",
  });

  // AC-B26: «Limpiar filtros» devuelve la lista completa.
  const cleared = filterBooks(library, {});

  // AC-B27: búsqueda de saga con normalización NFD.
  const searched = filterBooks(library, { query: "saga 4" });

  const filterMs = now() - filterStart;

  const sortStart = now();
  let sorted = 0;

  // AC-B28: las ocho claves de orden, incluido el desempate por título.
  for (const option of SORT_OPTIONS) {
    sorted += sortBooks(library, option.value).length;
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
 * Ejecuta el benchmark de NFR-B01 y devuelve las muestras en ms por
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
function runBooksBenchmark(repetitions = BENCHMARK_REPETITIONS) {
  const library = createBenchmarkBooks();

  // Sin `performance.now()` no hay resolución sub-milisegundo: usar
  // `Date.now()` falsearía las muestras, así que el benchmark aborta.
  if (
    typeof performance === "undefined" ||
    typeof performance.now !== "function"
  ) {
    throw new Error("El benchmark de NFR-B01 requiere performance.now().");
  }

  const now = () => performance.now();

  // Una pasada de calentamiento (JIT) que no entra en las muestras.
  const warmup = runBooksBenchmarkPass(library, now);

  const samples = { stats: [], filter: [], sort: [] };
  let lastResult = warmup;

  for (let index = 0; index < repetitions; index += 1) {
    lastResult = runBooksBenchmarkPass(library, now);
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
 * Punto de entrada manual del benchmark (NFR-B01). No se exporta: la
 * API pública del módulo no cambia.
 *
 * @returns {void}
 */
function reportBooksBenchmark() {
  const result = runBooksBenchmark();
  const label = result.passed ? "PASS" : "FAIL";
  const round = (value) => Math.round(value * 1000) / 1000;

  console.log(
    `[NFR-B01] ${label} p95 estadísticas=${round(result.p95.stats)} ms, ` +
      `filtros=${round(result.p95.filter)} ms y orden=${round(
        result.p95.sort
      )} ms (≤ ${result.budget} ms por función), ${result.documents} ` +
      `documentos, ${result.repetitions} repeticiones`
  );
  console.log(
    `[NFR-B01-JSON] ${JSON.stringify({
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
// principal (`BOOKS_BENCH=1 node js/books/booksState.js`). La
// comprobación de `process.argv[1]` impide que se dispare al importarlo
// desde `booksView.js`, los tests u otra herramienta.
const benchmarkEntryFile =
  typeof process !== "undefined" &&
  process &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === "string"
    ? process.argv[1]
    : "";

if (
  benchmarkEntryFile.endsWith("booksState.js") &&
  process.env &&
  process.env.BOOKS_BENCH === "1"
) {
  reportBooksBenchmark();
}
