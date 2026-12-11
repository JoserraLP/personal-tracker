// =============================================================
// Estado y lógica pura de la sección Lista de Deseos.
//
// Módulo ESM puro: no toca el DOM, no hace red y no importa
// Firebase ni nada de otras categorías. Es la capa que
// `wishlistRepository.js`, `wishlistView.js` y los tests comparten
// sin efectos secundarios.
//
//   - ALG-W01: `normalizeWishlistItem` completa los documentos con
//     valores por defecto para que filtros, orden, estadísticas y
//     render nunca vean `undefined` ni `NaN` (solo lectura).
//   - ALG-W05: `filterWishlistItems`, `sortWishlistItems`,
//     `computeWishlistStats` y `deriveWishlistPrintSnapshot` filtran,
//     ordenan, resumen e imprimen en cliente (nulls al final,
//     colación es-ES).
//   - D-W05: el dinero se guarda y formatea en EUR.
//   - D-W07: prioridad `low|normal|high` con orden `high > normal > low`
//     y etiquetas «Baja», «Normal», «Alta».
//   - REQ-CX05, ALG-CX02, D-CX02, D-CX04: filtro directo
//     «Pendientes» (`pendingFilter`, `togglePendingFilter`) y
//     predicado puro `isPending` consciente de sección.
//
// Este módulo da soporte a la cadena de estado (REQ-W11, AC-W05,
// AC-W10, AC-W11, AC-W15); el cierre de esos IDs queda verificado por
// la suite de T-W13 (pendiente de crear), no por este módulo. Casos
// límite cubiertos por este módulo:
//
//   1. Colección vacía: `filterWishlistItems([])` y
//      `sortWishlistItems([])` devuelven `[]`; `computeWishlistStats([])`
//      devuelve ceros (nunca `NaN`); `deriveWishlistPrintSnapshot([])`
//      devuelve `{ generatedAt, sections: [] }`. Ninguna función lanza.
//   2. `price:null` en el orden: los ítems sin precio van siempre al
//      final, tanto en `asc` como en `desc`, sin desaparecer y sin
//      romper el desempate estable por título.
//   3. Prioridad como orden interno: se ordena por rango numérico
//      `high (2) > normal (1) > low (0)`, nunca alfabéticamente, con
//      `desc` por defecto (primero «Alta»).
//   4. Snapshot de impresión sin secciones vacías: solo se emiten
//      categorías con al menos un pendiente y `cat_other` queda al
//      final (y solo si tiene pendientes).
//
// La API exportada es la de T-W01, sin cambios de firma.
// =============================================================

const DEFAULT_CURRENCY = "EUR";
const DEFAULT_CATEGORY_ID = "cat_other";
const DEFAULT_PRIORITY = "normal";
const DEFAULT_STATUS = "pending";

const STATUS_VALUES = new Set(["pending", "purchased"]);
const PRIORITY_VALUES = new Set(["low", "normal", "high"]);
const SOURCE_LIBRARY_VALUES = new Set(["vinyls", "games", "books"]);

/** Claves de orden admitidas (REQ-W06, ALG-W05). */
const SORT_KEYS = new Set(["addedAt", "price", "priority", "title"]);

/** Clave de orden por defecto (REQ-W06). */
const DEFAULT_SORT_KEY = "addedAt";

/**
 * Sentido por defecto de cada clave (ALG-W05): `desc` para
 * `addedAt`/`price`/`priority` y `asc` para `title`.
 */
const DEFAULT_SORT_DIRECTIONS = Object.freeze({
  addedAt: "desc",
  price: "desc",
  priority: "desc",
  title: "asc",
});

/** Rango interno de prioridad (D-W07): `high > normal > low`. */
const PRIORITY_RANK = Object.freeze({
  low: 0,
  normal: 1,
  high: 2,
});

/** Estado interno → etiqueta visible en español (UI-W02). */
export const STATUS_LABELS = Object.freeze({
  pending: "Pendiente",
  purchased: "Comprado",
});

/** Prioridad interna → etiqueta visible en español (D-W07, UI-W02). */
export const PRIORITY_LABELS = Object.freeze({
  low: "Baja",
  normal: "Normal",
  high: "Alta",
});

const titleCollator = new Intl.Collator("es-ES");

// -------------------------------------------------------------
// Helpers de normalización (ALG-W01, DB-W03)
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Título legible: texto recortado (vacío si falta o no es texto). */
function normalizeTitle(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Texto comparable: NFD, sin marcas diacríticas, en minúsculas es-ES
 * y con espacios colapsados (ALG-W01, ALG-W05).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeWishlistText(value) {
  return normalizeTitle(String(value ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
}

/** Texto recortado o null (los vacíos no se guardan como cadena). */
function toTrimmedString(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Texto opcional sin recortar (la descripción conserva su forma). */
function toNullableString(value) {
  return typeof value === "string" ? value : null;
}

/** Número opcional (acepta coma decimal); lo no numérico es null. */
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

/** Precio opcional: número finito >= 0 o null (nunca NaN). */
function toOptionalNonNegativeNumber(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

/** Número ordenable; valores no numéricos cuentan como null. */
function toSortableNumber(value) {
  return toOptionalNumber(value);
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

/** Estado válido o `pending` (ALG-W01). */
function normalizeStatus(value) {
  if (typeof value !== "string") return DEFAULT_STATUS;
  const key = value.trim();
  return STATUS_VALUES.has(key) ? key : DEFAULT_STATUS;
}

/** Prioridad válida o `normal` (ALG-W01, D-W07). */
function normalizePriority(value) {
  if (typeof value !== "string") return DEFAULT_PRIORITY;
  const key = value.trim();
  return PRIORITY_VALUES.has(key) ? key : DEFAULT_PRIORITY;
}

/** Biblioteca de origen válida o null (ALG-W01). */
function normalizeSourceLibrary(value) {
  if (typeof value !== "string") return null;
  const key = value.trim();
  return SOURCE_LIBRARY_VALUES.has(key) ? key : null;
}

/** Categoría válida o `cat_other` (ALG-W01, DB-W01). */
function normalizeCategoryId(value) {
  return toTrimmedString(value) ?? DEFAULT_CATEGORY_ID;
}

/** Identificador como texto no vacío o "" (nunca undefined). */
function normalizeId(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** Importe redondeado a 2 decimales para evitar errores binarios. */
function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// -------------------------------------------------------------
// ALG-W01 — Normalización de documentos (DB-W03)
// -------------------------------------------------------------

/**
 * @typedef {Object} WishlistItem
 * @property {string} id
 * @property {string} title
 * @property {string|null} description
 * @property {string|null} url
 * @property {string|null} coverUrl
 * @property {number|null} price
 * @property {string} currency
 * @property {"low"|"normal"|"high"} priority
 * @property {string} categoryId
 * @property {"pending"|"purchased"} status
 * @property {"vinyls"|"games"|"books"|null} sourceLibrary
 * @property {string|null} sourceId
 * @property {string|null} catalogUrl
 * @property {string|null} purchasedAt
 * @property {string|null} addedAt
 * @property {string|null} updatedAt
 * @property {string} titleNormalized
 */

/**
 * Copia normalizada de un documento de `wishlist_items` (ALG-W01).
 *
 * Completa los campos ausentes o inválidos con sus valores por
 * defecto para que filtros, orden, estadísticas y render nunca vean
 * `undefined` ni `NaN`: `title:""`, `currency:"EUR"`,
 * `priority:"normal"`, `categoryId:"cat_other"`, `status:"pending"`,
 * nulos explícitos y `titleNormalized` recalculado (NFD, sin marcas,
 * minúsculas). **Solo lectura**: no escribe en Firestore.
 *
 * @param {unknown} raw
 * @returns {WishlistItem}
 */
export function normalizeWishlistItem(raw) {
  const doc = isPlainObject(raw) ? raw : {};
  const title = normalizeTitle(doc.title);
  const updatedAt = doc.updatedAt ?? null;
  const addedAt = doc.addedAt ?? updatedAt ?? null;

  return {
    ...doc,
    id: normalizeId(doc.id),
    title,
    description: toNullableString(doc.description),
    url: toTrimmedString(doc.url),
    coverUrl: toTrimmedString(doc.coverUrl),
    price: toOptionalNonNegativeNumber(doc.price),
    currency: toTrimmedString(doc.currency) ?? DEFAULT_CURRENCY,
    priority: normalizePriority(doc.priority),
    categoryId: normalizeCategoryId(doc.categoryId),
    status: normalizeStatus(doc.status),
    sourceLibrary: normalizeSourceLibrary(doc.sourceLibrary),
    sourceId: toTrimmedString(doc.sourceId),
    catalogUrl: toTrimmedString(doc.catalogUrl),
    purchasedAt: doc.purchasedAt ?? null,
    addedAt,
    updatedAt,
    titleNormalized: normalizeWishlistText(title),
  };
}

// -------------------------------------------------------------
// ALG-W05 — Filtros de cliente (REQ-W06, AC-W05)
// -------------------------------------------------------------

/**
 * @typedef {Object} WishlistFilters
 * @property {"all"|"pending"|"purchased"} status
 * @property {string} categoryId
 * @property {"all"|"low"|"normal"|"high"} priority
 * @property {string} query
 */

/**
 * Filtra la lista en cliente (ALG-W05, REQ-W06). Todos los criterios
 * se combinan con AND:
 *
 * - `status`: igualdad; «all» no filtra; ausente equivale a
 *   `pending` (contrato 4.2).
 * - `categoryId`: igualdad; «all»/"" no filtra.
 * - `priority`: igualdad; «all»/"" no filtra.
 * - `query`: búsqueda NFD sin tildes sobre `title` + `description`.
 *
 * Colección vacía o no-array ⇒ `[]` (sin lanzar). Las mayúsculas y
 * tildes de la consulta no son filtros (AC-W05).
 *
 * @param {WishlistItem[]} items
 * @param {WishlistFilters} [filters]
 * @returns {WishlistItem[]}
 */
export function filterWishlistItems(items, filters = {}) {
  const list = Array.isArray(items) ? items : [];
  const input = isPlainObject(filters) ? filters : {};

  const rawStatus = typeof input.status === "string" ? input.status.trim() : "";
  const statusFilter = rawStatus === "" ? DEFAULT_STATUS : rawStatus;

  const categoryFilter =
    typeof input.categoryId === "string" ? input.categoryId.trim() : "";
  const priorityFilter =
    typeof input.priority === "string" ? input.priority.trim() : "";
  const query = normalizeWishlistText(input.query);

  const result = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const item = normalizeWishlistItem(raw);

    if (statusFilter !== "all" && item.status !== statusFilter) continue;
    if (
      categoryFilter !== "" &&
      categoryFilter !== "all" &&
      item.categoryId !== categoryFilter
    ) {
      continue;
    }
    if (
      priorityFilter !== "" &&
      priorityFilter !== "all" &&
      item.priority !== priorityFilter
    ) {
      continue;
    }

    if (query !== "") {
      const searchTarget = `${normalizeWishlistText(
        item.title
      )} ${normalizeWishlistText(item.description)}`;
      if (!searchTarget.includes(query)) continue;
    }

    result.push(item);
  }

  return result;
}

// -------------------------------------------------------------
// ALG-W05 — Orden de cliente (REQ-W06)
// -------------------------------------------------------------

/** Título comparable o null (los vacíos van al final del orden). */
function titleOrNull(item) {
  const title = normalizeTitle(isPlainObject(item) ? item.title : "");
  return title === "" ? null : title;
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

/** Valor primario de ordenación para una clave de ALG-W05. */
function sortableValue(item, key) {
  if (key === "addedAt") return toSortableMillis(item.addedAt);
  if (key === "price") return toSortableNumber(item.price);
  if (key === "priority") return PRIORITY_RANK[item.priority] ?? null;
  return titleOrNull(item);
}

/**
 * Ordena una copia de la lista (ALG-W05, REQ-W06).
 *
 * - `addedAt`, `price` y `priority`: descendente por defecto.
 * - `title`: ascendente por defecto con `Intl.Collator("es-ES")`.
 * - Los valores ausentes o null quedan siempre al final, en ambos
 *   sentidos; ningún ítem desaparece. En `price`, `price:null` va al
 *   final incluso en `asc` (AC-W10).
 * - `priority` usa el rango interno `high > normal > low` (D-W07),
 *   nunca el orden alfabético.
 * - Desempate estable: título ascendente con colación es-ES.
 *
 * Colección vacía o no-array ⇒ `[]`; no muta la lista recibida.
 *
 * @param {WishlistItem[]} items
 * @param {"addedAt"|"price"|"priority"|"title"} [key]
 * @param {"asc"|"desc"} [dir]
 * @returns {WishlistItem[]}
 */
export function sortWishlistItems(items, key = DEFAULT_SORT_KEY, dir) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeWishlistItem)
    : [];
  const sortKey = SORT_KEYS.has(key) ? key : DEFAULT_SORT_KEY;
  const direction =
    dir === "asc" || dir === "desc"
      ? dir
      : DEFAULT_SORT_DIRECTIONS[sortKey];

  return list.sort((a, b) => {
    if (sortKey === "title") {
      const left = titleOrNull(a);
      const right = titleOrNull(b);

      if (left === null && right === null) return 0;
      if (left === null) return 1;
      if (right === null) return -1;

      const comparison = titleCollator.compare(left, right);
      return direction === "asc" ? comparison : -comparison;
    }

    const valueA = sortableValue(a, sortKey);
    const valueB = sortableValue(b, sortKey);

    // Nulls siempre al final, en ambos sentidos.
    if (valueA === null && valueB === null) return compareTitles(a, b);
    if (valueA === null) return 1;
    if (valueB === null) return -1;

    if (valueA === valueB) return compareTitles(a, b);

    const comparison = valueA < valueB ? -1 : 1;
    return direction === "asc" ? comparison : -comparison;
  });
}

// -------------------------------------------------------------
// ALG-W05 — Estadísticas económicas (REQ-W07, D-W05)
// -------------------------------------------------------------

/**
 * @typedef {Object} WishlistStats
 * @property {number} pendingCount
 * @property {number} pendingValue
 * @property {number} purchasedCount
 * @property {number} purchasedValue
 */

/**
 * Calcula el resumen económico del snapshot (ALG-W05, REQ-W07).
 *
 * Cuenta los ítems por `status` y suma `price` solo cuando no es
 * null; un precio ausente suma 0 y nunca produce `NaN`. La vista
 * formatea los importes con `Intl.NumberFormat("es-ES", …EUR)`.
 *
 * Colección vacía ⇒ los cuatro contadores a 0 (AC-W11).
 *
 * @param {WishlistItem[]} items
 * @returns {WishlistStats}
 */
export function computeWishlistStats(items) {
  const list = Array.isArray(items) ? items : [];
  const stats = {
    pendingCount: 0,
    pendingValue: 0,
    purchasedCount: 0,
    purchasedValue: 0,
  };

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const item = normalizeWishlistItem(raw);

    if (item.status === "pending") {
      stats.pendingCount += 1;
      if (item.price !== null) stats.pendingValue += item.price;
    } else if (item.status === "purchased") {
      stats.purchasedCount += 1;
      if (item.price !== null) stats.purchasedValue += item.price;
    }
  }

  stats.pendingValue = roundMoney(stats.pendingValue);
  stats.purchasedValue = roundMoney(stats.purchasedValue);

  return stats;
}

// -------------------------------------------------------------
// ALG-W05 — Snapshot de impresión (REQ-W08, UI-W05)
// -------------------------------------------------------------

/** Categoría de reserva para un `categoryId` sin documento cargado. */
function buildFallbackCategory(id) {
  return Object.freeze({
    id,
    nameEs: id,
    color: "",
    icon: "",
    isSystem: false,
    createdAt: "",
    updatedAt: "",
  });
}

/** Subtotal de una sección: suma de `price` distinto de null. */
function subtotalOf(items) {
  let total = 0;
  for (const item of items) {
    if (item.price !== null) total += item.price;
  }
  return roundMoney(total);
}

/**
 * Deriva el snapshot puro de impresión (ALG-W05, REQ-W08).
 *
 * Agrupa los ítems `pending` por `categoryId`, respeta el orden de
 * `categories`, omite las categorías sin pendientes, coloca
 * `cat_other` al final y calcula el subtotal de cada sección. Las
 * categorías desconocidas se emiten, con nombre de reserva, antes de
 * `cat_other`.
 *
 * No se emiten secciones vacías: una categoría sin pendientes se
 * omite por completo. Colección vacía ⇒ `{ generatedAt, sections: [] }`.
 *
 * @param {WishlistItem[]} items
 * @param {Array<Record<string, unknown>>} categories
 * @returns {{
 *   generatedAt: string,
 *   sections: Array<{
 *     category: Record<string, unknown>,
 *     items: WishlistItem[],
 *     subtotal: number
 *   }>
 * }}
 */
export function deriveWishlistPrintSnapshot(items, categories) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeWishlistItem)
    : [];
  const categoryList = Array.isArray(categories)
    ? categories.filter(isPlainObject)
    : [];

  const categoryById = new Map();
  for (const category of categoryList) {
    const id = toTrimmedString(category.id);
    if (id !== null && !categoryById.has(id)) categoryById.set(id, category);
  }

  const groups = new Map();
  for (const item of list) {
    if (item.status !== "pending") continue;
    if (!groups.has(item.categoryId)) groups.set(item.categoryId, []);
    groups.get(item.categoryId).push(item);
  }

  const sections = [];
  const emitted = new Set();

  const pushSection = (categoryId) => {
    if (emitted.has(categoryId)) return;
    const group = groups.get(categoryId);
    if (!group || group.length === 0) return;

    emitted.add(categoryId);
    sections.push({
      category: categoryById.get(categoryId) ?? buildFallbackCategory(categoryId),
      items: group.slice(),
      subtotal: subtotalOf(group),
    });
  };

  for (const category of categoryList) {
    const id = toTrimmedString(category.id);
    if (id === null || id === DEFAULT_CATEGORY_ID) continue;
    pushSection(id);
  }

  // Categorías desconocidas (sin documento cargado) antes de «Otros».
  const unknownIds = [...groups.keys()]
    .filter((id) => id !== DEFAULT_CATEGORY_ID && !categoryById.has(id))
    .sort();
  for (const id of unknownIds) pushSection(id);

  // «Otros» siempre al final y solo si tiene pendientes.
  pushSection(DEFAULT_CATEGORY_ID);

  return {
    generatedAt: new Date().toISOString(),
    sections,
  };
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
// En `wishlist` los pendientes son los ítems con estado `pending`;
// en `vinyls` son `wishlist` y `ordered` (D-CX04), sin estado nuevo.
//
// No hay DOM, red ni Firestore aquí: solo estado en memoria y
// funciones puras.
// -------------------------------------------------------------

/**
 * Identificador de la sección a la que pertenece este módulo
 * (ALG-CX02). Es el valor del atributo `data-pending-filter` del
 * chip «Pendientes» (D-CX01).
 */
export const SECTION = "wishlist";

/**
 * Estados que cuentan como «pendiente» en cada sección (ALG-CX02).
 *
 * `wishlist` usa su propio estado `pending`; `vinyls` agrupa
 * `wishlist` y `ordered` (D-CX04). La tabla se replica en cada módulo
 * de sección porque no existe un módulo de estado compartido: así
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
 * acepta `status` como alias; en el resto de secciones —incluida
 * `wishlist`— el campo es `status`. Devuelve `null` si el ítem no
 * lleva un estado legible.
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
