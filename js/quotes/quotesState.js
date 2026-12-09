// =============================================================
// Estado y lógica pura de la sección Frases.
//
// Módulo ESM puro: no toca el DOM, no hace red, no importa Firebase
// ni nada de otras categorías. Es la capa que `quotesRepository.js`,
// `quotesView.js` y los tests comparten sin efectos secundarios.
//
//   - DB-Q01: `normalizeQuoteDoc` y `normalizeQuoteDraft` completan
//     los documentos con valores por defecto tolerantes (`favorite`
//     booleano, campos opcionales ausentes cuando no llegan,
//     `sourceType` del enum, `createdAt`/`updatedAt` como `Date`).
//   - ALG-Q01: `sortQuotes` ordena por `createdAt` descendente con
//     desempate estable por `id` ascendente.
//   - ALG-Q02: `filterQuotes` aplica el `QuoteFilter` excluyente
//     (`all` / `sourceType` / `favorites`); ningún `kind` puede
//     arrastrar citas de otro origen.
//   - ALG-Q03: `searchQuotes` busca por substring normalizado
//     (lowercase + trim) en `text`, `author` y `sourceTitle`, y compone
//     con cualquier `kind` (eje ortogonal al filtro).
//   - ALG-Q04: `computeQuotesCounts` cuenta sobre la lista completa
//     (pre-filtro) para que las opciones no desaparezcan al filtrar.
//   - REQ-Q05 / REQ-Q06: las 8 opciones de la barra de filtros
//     (`QUOTE_FILTER_OPTIONS`) y el buscador combinable.
//
// El estado (`QuotesState`) es un objeto en memoria con la lista, el
// filtro activo, el texto de búsqueda, la carga, el error y los tres
// identificadores de diálogo (`detailQuoteId`, `editingQuoteId`,
// `pendingDeleteQuoteId`). Los cierres de `#quotes-form` y
// `#quotes-confirm` limpian su identificador (`closeQuotesDialog`,
// `closeQuotesForm`, `closeQuotesConfirm`).
//
// Todos los helpers son puros: reciben datos, devuelven datos nuevos y
// nunca mutan la entrada ni escriben en Firestore.
// =============================================================

/**
 * Origen de la cita: enum cerrado de DB-Q01.
 *
 * @type {ReadonlyArray<"movie"|"series"|"book"|"person"|"music"|"other">}
 */
export const QUOTE_SOURCE_TYPES = Object.freeze([
  "movie",
  "series",
  "book",
  "person",
  "music",
  "other",
]);

/** Conjunto de valores válidos de `sourceType` (DB-Q01). */
const SOURCE_TYPE_SET = new Set(QUOTE_SOURCE_TYPES);

/** Origen por defecto cuando el documento no trae uno válido (DB-Q01). */
const DEFAULT_SOURCE_TYPE = "other";

/**
 * Etiqueta es-ES de cada origen (UI-Q05). El valor interno nunca se
 * muestra al usuario.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const SOURCE_TYPE_LABELS = Object.freeze({
  movie: "Película",
  series: "Serie",
  book: "Libro",
  person: "Persona",
  music: "Música",
  other: "Otro",
});

/**
 * Opciones de la barra de filtros rápidos (REQ-Q05, AC-Q05-1): `Todos`,
 * `Películas`, `Series`, `Libros`, `Personas`, `Música`, `Otros` y
 * `Favoritas` (exactamente 8, en ese orden y con tildes).
 *
 * Cada opción lleva su `id` (clave del contador de ALG-Q04), su
 * `label` visible y su `QuoteFilter` correspondiente.
 *
 * @type {ReadonlyArray<Readonly<{id: string, label: string, filter: object}>>}
 */
export const QUOTE_FILTER_OPTIONS = Object.freeze([
  Object.freeze({
    id: "all",
    label: "Todos",
    filter: Object.freeze({ kind: "all" }),
  }),
  Object.freeze({
    id: "movie",
    label: "Películas",
    filter: Object.freeze({ kind: "sourceType", value: "movie" }),
  }),
  Object.freeze({
    id: "series",
    label: "Series",
    filter: Object.freeze({ kind: "sourceType", value: "series" }),
  }),
  Object.freeze({
    id: "book",
    label: "Libros",
    filter: Object.freeze({ kind: "sourceType", value: "book" }),
  }),
  Object.freeze({
    id: "person",
    label: "Personas",
    filter: Object.freeze({ kind: "sourceType", value: "person" }),
  }),
  Object.freeze({
    id: "music",
    label: "Música",
    filter: Object.freeze({ kind: "sourceType", value: "music" }),
  }),
  Object.freeze({
    id: "other",
    label: "Otros",
    filter: Object.freeze({ kind: "sourceType", value: "other" }),
  }),
  Object.freeze({
    id: "favorites",
    label: "Favoritas",
    filter: Object.freeze({ kind: "favorites" }),
  }),
]);

// -------------------------------------------------------------
// Helpers de normalización
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Texto recortado o null (los vacíos no se guardan como cadena). */
function toTrimmedString(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Booleano defensivo: solo se acepta un booleano real. */
function toBoolean(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

/** Identificador como texto (vacío si no hay). */
function normalizeId(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** Identificador como texto o null (los vacíos son "ausentes"). */
function normalizeIdOrNull(value) {
  const id = normalizeId(value);
  return id === "" ? null : id;
}

/** `sourceType` del enum o `other` (DB-Q01). */
function normalizeSourceType(value) {
  if (typeof value !== "string") return DEFAULT_SOURCE_TYPE;
  const key = value.trim();
  return SOURCE_TYPE_SET.has(key) ? key : DEFAULT_SOURCE_TYPE;
}

/**
 * Convierte un timestamp de Firestore (`toDate`/`toMillis`), un `Date`,
 * un número (milisegundos) o una cadena ISO a `Date`. Lo no
 * reconocible devuelve null (tolerante, nunca lanza).
 *
 * @param {unknown} value
 * @returns {Date|null}
 */
function toDate(value) {
  if (value === null || value === undefined) return null;

  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? new Date(millis) : null;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  if (typeof value === "string") {
    const millis = Date.parse(value);
    if (!Number.isFinite(millis)) return null;
    return new Date(millis);
  }

  if (isPlainObject(value)) {
    if (typeof value.toDate === "function") {
      try {
        return toDate(value.toDate());
      } catch {
        return null;
      }
    }

    if (typeof value.toMillis === "function") {
      try {
        return toDate(value.toMillis());
      } catch {
        return null;
      }
    }

    if (Number.isFinite(value.seconds)) {
      const fraction = Number.isFinite(value.nanoseconds)
        ? value.nanoseconds / 1e6
        : 0;
      return new Date(value.seconds * 1000 + fraction);
    }
  }

  return null;
}

/** Mensaje de error legible o null (los vacíos son "sin error"). */
function normalizeErrorMessage(value) {
  if (typeof value !== "string") return null;
  return value.trim() === "" ? null : value;
}

// -------------------------------------------------------------
// Contrato de datos (DB-Q01)
// -------------------------------------------------------------

/**
 * @typedef {"movie"|"series"|"book"|"person"|"music"|"other"} QuoteSourceType
 *
 * @typedef {Object} Quote
 * @property {string} id Identificador del documento (desempate de ALG-Q01).
 * @property {string} text Texto de la cita.
 * @property {string} [author] Autor (opcional).
 * @property {QuoteSourceType} sourceType Origen de la cita.
 * @property {string} [sourceTitle] Título de la obra (opcional).
 * @property {string} [sourceDetail] Detalle del origen (opcional).
 * @property {string} [reflection] Reflexión personal (opcional).
 * @property {boolean} favorite Marcador de favorita.
 * @property {Date|null} createdAt Fecha de creación.
 * @property {Date|null} updatedAt Fecha de última modificación.
 *
 * @typedef {Object} QuoteDraft
 * @property {string} text
 * @property {string} [author]
 * @property {QuoteSourceType} sourceType
 * @property {string} [sourceTitle]
 * @property {string} [sourceDetail]
 * @property {string} [reflection]
 * @property {boolean} favorite
 *
 * @typedef {Object} QuotePatch
 * @property {string} [text]
 * @property {string} [author]
 * @property {QuoteSourceType} [sourceType]
 * @property {string} [sourceTitle]
 * @property {string} [sourceDetail]
 * @property {string} [reflection]
 * @property {boolean} [favorite]
 *
 * @typedef {{kind: "all"}
 *   | {kind: "sourceType", value: QuoteSourceType}
 *   | {kind: "favorites"}} QuoteFilter
 *
 * @typedef {Object} QuotesState
 * @property {Quote[]} quotes Lista completa en memoria.
 * @property {QuoteFilter} filter Filtro activo (excluyente por `kind`).
 * @property {string} searchText Texto del buscador.
 * @property {boolean} isLoading Indicador de carga.
 * @property {string|null} error Mensaje de error en es-ES.
 * @property {string|null} detailQuoteId Cita abierta en `#quotes-detail`.
 * @property {string|null} editingQuoteId Cita cargada en `#quotes-form`.
 * @property {string|null} pendingDeleteQuoteId Cita pendiente de borrar.
 */

/**
 * Normaliza el filtro activo (ALG-Q02, REQ-Q05).
 *
 * El `QuoteFilter` es excluyente en `kind`: solo hay un valor activo.
 * Un filtro desconocido, ausente o con un `value` fuera del enum se
 * degrada a `{ kind: "all" }` (sin filtro) en lugar de devolver una
 * lista vacía o filtrar por un origen no pedido.
 *
 * @param {unknown} filter
 * @returns {QuoteFilter}
 */
export function normalizeQuoteFilter(filter) {
  if (!isPlainObject(filter)) return { kind: "all" };

  const kind = typeof filter.kind === "string" ? filter.kind.trim() : "";

  if (kind === "all") return { kind: "all" };
  if (kind === "favorites") return { kind: "favorites" };

  if (kind === "sourceType") {
    const value = typeof filter.value === "string" ? filter.value.trim() : "";
    if (SOURCE_TYPE_SET.has(value)) return { kind: "sourceType", value };
    return { kind: "all" };
  }

  return { kind: "all" };
}

/**
 * Normaliza el texto del buscador (ALG-Q03): minúsculas + `trim`.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeSearchText(value) {
  if (typeof value !== "string") return "";
  return value.trim().toLocaleLowerCase("es-ES");
}

/**
 * Copia normalizada de un documento de `quotes` (DB-Q01).
 *
 * Completa los campos ausentes o inválidos para que filtro, orden,
 * búsqueda y render nunca vean `undefined`: `favorite` siempre
 * booleano (`false` por defecto), `sourceType` siempre del enum
 * (`other` por defecto), `id` como texto y `createdAt`/`updatedAt`
 * como `Date` (o null si no son reconocibles). Los campos opcionales
 * (`author`, `sourceTitle`, `sourceDetail`, `reflection`) se omiten
 * cuando no llegan o llegan vacíos, tal y como exige DB-Q01 («""» se
 * normaliza a campo ausente). **Solo lectura**: nunca escribe en
 * Firestore.
 *
 * @param {unknown} raw
 * @returns {Quote}
 */
export function normalizeQuoteDoc(raw) {
  const doc = isPlainObject(raw) ? raw : {};

  /** @type {Quote} */
  const quote = {
    id: normalizeId(doc.id),
    text: typeof doc.text === "string" ? doc.text.trim() : "",
    sourceType: normalizeSourceType(doc.sourceType),
    favorite: toBoolean(doc.favorite, false),
    createdAt: toDate(doc.createdAt),
    updatedAt: toDate(doc.updatedAt),
  };

  const author = toTrimmedString(doc.author);
  if (author !== null) quote.author = author;

  const sourceTitle = toTrimmedString(doc.sourceTitle);
  if (sourceTitle !== null) quote.sourceTitle = sourceTitle;

  const sourceDetail = toTrimmedString(doc.sourceDetail);
  if (sourceDetail !== null) quote.sourceDetail = sourceDetail;

  const reflection = toTrimmedString(doc.reflection);
  if (reflection !== null) quote.reflection = reflection;

  return quote;
}

/**
 * Normaliza una lista de citas (DB-Q01). Las entradas que no son
 * objetos se descartan; la lista original no se muta.
 *
 * @param {unknown} quotes
 * @returns {Quote[]}
 */
export function normalizeQuotes(quotes) {
  if (!Array.isArray(quotes)) return [];

  const result = [];
  for (const raw of quotes) {
    if (!isPlainObject(raw)) continue;
    result.push(normalizeQuoteDoc(raw));
  }
  return result;
}

/**
 * Normaliza un borrador de cita (DB-Q01, `QuoteDraft`).
 *
 * Recorta los textos y convierte los opcionales vacíos en campo
 * ausente; `favorite` queda como booleano y `sourceType` como valor
 * del enum. La validación de límites (1..2000, ≤200, …) y la escritura
 * son responsabilidad del repositorio (`quotesRepository.js`), no de
 * este módulo.
 *
 * @param {unknown} draft
 * @returns {QuoteDraft}
 */
export function normalizeQuoteDraft(draft) {
  const input = isPlainObject(draft) ? draft : {};

  /** @type {QuoteDraft} */
  const normalized = {
    text: typeof input.text === "string" ? input.text.trim() : "",
    sourceType: normalizeSourceType(input.sourceType),
    favorite: toBoolean(input.favorite, false),
  };

  const author = toTrimmedString(input.author);
  if (author !== null) normalized.author = author;

  const sourceTitle = toTrimmedString(input.sourceTitle);
  if (sourceTitle !== null) normalized.sourceTitle = sourceTitle;

  const sourceDetail = toTrimmedString(input.sourceDetail);
  if (sourceDetail !== null) normalized.sourceDetail = sourceDetail;

  const reflection = toTrimmedString(input.reflection);
  if (reflection !== null) normalized.reflection = reflection;

  return normalized;
}

// -------------------------------------------------------------
// ALG-Q01 — Ordenación (REQ-Q04)
// -------------------------------------------------------------

/**
 * Compara dos `createdAt` en sentido descendente. Las citas sin fecha
 * reconocible quedan al final y nunca desaparecen.
 *
 * @param {Date|null} a
 * @param {Date|null} b
 * @returns {number}
 */
function compareCreatedAtDesc(a, b) {
  const left = a instanceof Date ? a.getTime() : null;
  const right = b instanceof Date ? b.getTime() : null;

  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  if (left === right) return 0;

  return left > right ? -1 : 1;
}

/**
 * Compara dos identificadores en sentido ascendente (desempate de
 * ALG-Q01).
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareIdsAsc(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Ordena una copia de la lista por `createdAt` descendente con
 * desempate por `id` ascendente (ALG-Q01, REQ-Q04, AC-ALGQ1-1).
 *
 * La lista recibida no se muta; las citas sin `createdAt` reconocible
 * quedan al final, en orden de `id` ascendente.
 *
 * @param {unknown} quotes
 * @returns {Quote[]}
 */
export function sortQuotes(quotes) {
  return normalizeQuotes(quotes).sort((a, b) => {
    const byDate = compareCreatedAtDesc(a.createdAt, b.createdAt);
    if (byDate !== 0) return byDate;
    return compareIdsAsc(a.id, b.id);
  });
}

// -------------------------------------------------------------
// ALG-Q02 — Filtro por origen (REQ-Q05)
// -------------------------------------------------------------

/**
 * Filtra la lista según el `QuoteFilter` activo (ALG-Q02, REQ-Q05).
 *
 * - `{ kind: "all" }` → sin filtro.
 * - `{ kind: "sourceType", value }` → solo `sourceType === value`.
 * - `{ kind: "favorites" }` → solo `favorite === true`.
 *
 * El filtro es excluyente: ningún `kind` deja pasar citas de otro
 * origen (AC-Q05-2). Un filtro desconocido se trata como `all`.
 *
 * @param {unknown} quotes
 * @param {unknown} filter
 * @returns {Quote[]}
 */
export function filterQuotes(quotes, filter) {
  const list = normalizeQuotes(quotes);
  const normalized = normalizeQuoteFilter(filter);

  if (normalized.kind === "all") return list;

  if (normalized.kind === "favorites") {
    return list.filter((quote) => quote.favorite === true);
  }

  return list.filter((quote) => quote.sourceType === normalized.value);
}

// -------------------------------------------------------------
// ALG-Q03 — Búsqueda por texto (REQ-Q06)
// -------------------------------------------------------------

/**
 * Busca por texto en `text`, `author` y `sourceTitle` (ALG-Q03,
 * REQ-Q06, AC-ALGQ3-1).
 *
 * El texto se normaliza (minúsculas + `trim`) y la coincidencia es un
 * substring case-insensitive sobre cada campo por separado (una
 * coincidencia nunca salta de un campo al siguiente). Un texto vacío
 * no filtra.
 *
 * @param {unknown} quotes
 * @param {unknown} searchText
 * @returns {Quote[]}
 */
export function searchQuotes(quotes, searchText) {
  const list = normalizeQuotes(quotes);
  const query = normalizeSearchText(searchText);

  if (query === "") return list;

  return list.filter((quote) => {
    const fields = [quote.text, quote.author ?? "", quote.sourceTitle ?? ""];
    return fields.some(
      (field) => normalizeSearchText(field).includes(query)
    );
  });
}

/**
 * Pipeline completo de la vista: `orden → filtro (kind) → búsqueda`
 * (ALG-Q01, ALG-Q02, ALG-Q03).
 *
 * La búsqueda es un eje ortogonal al filtro: compone con cualquier
 * `kind`, incluido `favorites` (REQ-Q06).
 *
 * @param {unknown} quotes
 * @param {{filter?: unknown, searchText?: unknown}} [options]
 * @returns {Quote[]}
 */
export function applyQuotesPipeline(quotes, options = {}) {
  const input = isPlainObject(options) ? options : {};

  const ordered = sortQuotes(quotes);
  const filtered = filterQuotes(ordered, input.filter);
  return searchQuotes(filtered, input.searchText);
}

// -------------------------------------------------------------
// ALG-Q04 — Contadores pre-filtro (REQ-Q05, UI-Q08)
// -------------------------------------------------------------

/**
 * Calcula los contadores de la barra de filtros (ALG-Q04,
 * AC-ALGQ4-1).
 *
 * El conteo se hace siempre sobre la lista completa (pre-filtro), de
 * modo que las opciones no desaparecen al filtrar. Las claves son los
 * `id` de `QUOTE_FILTER_OPTIONS`: `all`, los seis `sourceType` y
 * `favorites`.
 *
 * @param {unknown} quotes Lista completa, no la ya filtrada.
 * @returns {Record<string, number>}
 */
export function computeQuotesCounts(quotes) {
  const list = normalizeQuotes(quotes);

  /** @type {Record<string, number>} */
  const counts = { all: list.length, favorites: 0 };
  for (const sourceType of QUOTE_SOURCE_TYPES) counts[sourceType] = 0;

  for (const quote of list) {
    if (quote.favorite === true) counts.favorites += 1;
    if (Object.hasOwn(counts, quote.sourceType)) counts[quote.sourceType] += 1;
  }

  return counts;
}

/**
 * Contador de una opción de filtro sobre la lista completa (ALG-Q04).
 *
 * @param {unknown} quotes Lista completa, no la ya filtrada.
 * @param {unknown} filter
 * @returns {number}
 */
export function countQuotesForFilter(quotes, filter) {
  const counts = computeQuotesCounts(quotes);
  const normalized = normalizeQuoteFilter(filter);

  if (normalized.kind === "all") return counts.all;
  if (normalized.kind === "favorites") return counts.favorites;

  return counts[normalized.value] ?? 0;
}

// -------------------------------------------------------------
// Estado de la sección (QuotesState)
// -------------------------------------------------------------

/**
 * Crea el estado inicial de la sección (contrato `QuotesState`).
 *
 * Los valores por defecto son: lista vacía, filtro `{ kind: "all" }`,
 * búsqueda vacía, sin carga, sin error y los tres identificadores de
 * diálogo a null.
 *
 * @param {{quotes?: unknown, filter?: unknown, searchText?: unknown,
 *   isLoading?: unknown, error?: unknown, detailQuoteId?: unknown,
 *   editingQuoteId?: unknown, pendingDeleteQuoteId?: unknown}} [overrides]
 * @returns {QuotesState}
 */
export function createQuotesState(overrides = {}) {
  const input = isPlainObject(overrides) ? overrides : {};

  return {
    quotes: normalizeQuotes(input.quotes),
    filter: normalizeQuoteFilter(input.filter),
    searchText: typeof input.searchText === "string" ? input.searchText : "",
    isLoading: input.isLoading === true,
    error: normalizeErrorMessage(input.error),
    detailQuoteId: normalizeIdOrNull(input.detailQuoteId),
    editingQuoteId: normalizeIdOrNull(input.editingQuoteId),
    pendingDeleteQuoteId: normalizeIdOrNull(input.pendingDeleteQuoteId),
  };
}

/**
 * Normaliza un estado completo (tolerante: valores ausentes o
 * inválidos caen a su valor por defecto).
 *
 * @param {unknown} state
 * @returns {QuotesState}
 */
export function normalizeQuotesState(state) {
  return createQuotesState(state);
}

/**
 * Aplica un parche a un estado y devuelve un estado nuevo; el estado
 * recibido no se muta.
 *
 * @param {unknown} state
 * @param {Partial<QuotesState>} patch
 * @returns {QuotesState}
 */
function patchQuotesState(state, patch) {
  const current = normalizeQuotesState(state);
  return { ...current, ...patch };
}

/**
 * Sustituye la lista de citas del estado.
 *
 * @param {unknown} state
 * @param {unknown} quotes
 * @returns {QuotesState}
 */
export function setQuotes(state, quotes) {
  return patchQuotesState(state, { quotes: normalizeQuotes(quotes) });
}

/**
 * Cambia el filtro activo (REQ-Q05).
 *
 * @param {unknown} state
 * @param {unknown} filter
 * @returns {QuotesState}
 */
export function setQuotesFilter(state, filter) {
  return patchQuotesState(state, { filter: normalizeQuoteFilter(filter) });
}

/**
 * Cambia el texto del buscador (REQ-Q06).
 *
 * @param {unknown} state
 * @param {unknown} searchText
 * @returns {QuotesState}
 */
export function setQuotesSearchText(state, searchText) {
  return patchQuotesState(state, {
    searchText: typeof searchText === "string" ? searchText : "",
  });
}

/**
 * Cambia el indicador de carga.
 *
 * @param {unknown} state
 * @param {unknown} isLoading
 * @returns {QuotesState}
 */
export function setQuotesLoading(state, isLoading) {
  return patchQuotesState(state, { isLoading: isLoading === true });
}

/**
 * Cambia el mensaje de error (null lo limpia).
 *
 * @param {unknown} state
 * @param {unknown} error
 * @returns {QuotesState}
 */
export function setQuotesError(state, error) {
  return patchQuotesState(state, { error: normalizeErrorMessage(error) });
}

/**
 * Marca la cita abierta en `#quotes-detail`.
 *
 * @param {unknown} state
 * @param {unknown} quoteId
 * @returns {QuotesState}
 */
export function openQuotesDetail(state, quoteId) {
  return patchQuotesState(state, { detailQuoteId: normalizeIdOrNull(quoteId) });
}

/**
 * Carga una cita en `#quotes-form` (null = crear una nueva).
 *
 * @param {unknown} state
 * @param {unknown} quoteId
 * @returns {QuotesState}
 */
export function openQuotesForm(state, quoteId) {
  return patchQuotesState(state, { editingQuoteId: normalizeIdOrNull(quoteId) });
}

/**
 * Deja una cita pendiente de confirmar el borrado en `#quotes-confirm`.
 *
 * @param {unknown} state
 * @param {unknown} quoteId
 * @returns {QuotesState}
 */
export function requestQuoteDelete(state, quoteId) {
  return patchQuotesState(state, {
    pendingDeleteQuoteId: normalizeIdOrNull(quoteId),
  });
}

/**
 * Normaliza el identificador de un `<dialog>` (`"#quotes-form"` o
 * `"quotes-form"`).
 *
 * @param {unknown} dialogId
 * @returns {string}
 */
function normalizeDialogId(dialogId) {
  if (typeof dialogId !== "string") return "";
  const trimmed = dialogId.trim();
  return trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
}

/**
 * Limpia el estado al cerrar un `<dialog>` de la sección
 * (AC-REQQ03-2).
 *
 * - `#quotes-form` → `editingQuoteId` vuelve a null (guardando o
 *   cancelando).
 * - `#quotes-confirm` → `pendingDeleteQuoteId` vuelve a null (con
 *   «Eliminar» o con «Cancelar»).
 * - `#quotes-detail` → `detailQuoteId` vuelve a null.
 *
 * El estado recibido no se muta: se devuelve uno nuevo.
 *
 * @param {unknown} state
 * @param {"#quotes-form"|"#quotes-confirm"|"#quotes-detail"|string} dialogId
 * @returns {QuotesState}
 */
export function closeQuotesDialog(state, dialogId) {
  const current = normalizeQuotesState(state);

  switch (normalizeDialogId(dialogId)) {
    case "quotes-form":
      return { ...current, editingQuoteId: null };
    case "quotes-confirm":
      return { ...current, pendingDeleteQuoteId: null };
    case "quotes-detail":
      return { ...current, detailQuoteId: null };
    default:
      return current;
  }
}

/**
 * Limpia `editingQuoteId` al cerrar `#quotes-form` (AC-REQQ03-2).
 *
 * @param {unknown} state
 * @returns {QuotesState}
 */
export function closeQuotesForm(state) {
  return closeQuotesDialog(state, "#quotes-form");
}

/**
 * Limpia `pendingDeleteQuoteId` al cerrar `#quotes-confirm`
 * (AC-REQQ03-2).
 *
 * @param {unknown} state
 * @returns {QuotesState}
 */
export function closeQuotesConfirm(state) {
  return closeQuotesDialog(state, "#quotes-confirm");
}

/**
 * Limpia `detailQuoteId` al cerrar `#quotes-detail`.
 *
 * @param {unknown} state
 * @returns {QuotesState}
 */
export function closeQuotesDetail(state) {
  return closeQuotesDialog(state, "#quotes-detail");
}

// -------------------------------------------------------------
// Lectura derivada del estado
// -------------------------------------------------------------

/**
 * Lista visible según el estado actual: pipeline `orden → filtro →
 * búsqueda` (ALG-Q01..ALG-Q03).
 *
 * @param {unknown} state
 * @returns {Quote[]}
 */
export function getVisibleQuotes(state) {
  const current = normalizeQuotesState(state);

  return applyQuotesPipeline(current.quotes, {
    filter: current.filter,
    searchText: current.searchText,
  });
}

/**
 * Busca una cita por su identificador.
 *
 * @param {unknown} quotes
 * @param {unknown} quoteId
 * @returns {Quote|null}
 */
export function findQuoteById(quotes, quoteId) {
  const id = normalizeId(quoteId);
  if (id === "") return null;

  const list = normalizeQuotes(quotes);
  return list.find((quote) => quote.id === id) ?? null;
}

/**
 * `true` si hay un filtro o una búsqueda activos (el filtro excluyente
 * cuenta; el buscador es ortogonal).
 *
 * @param {unknown} state
 * @returns {boolean}
 */
export function hasActiveQuotesFilter(state) {
  const current = normalizeQuotesState(state);
  return (
    current.filter.kind !== "all" || current.searchText.trim() !== ""
  );
}
