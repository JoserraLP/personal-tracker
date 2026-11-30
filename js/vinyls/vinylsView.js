// =============================================================
// Vinyls section view (T-V07, T-V08).
//
// Scope of this task:
//   - UI-V02: statistics bar of the section (`vinyls-stats`), always
//     visible above the tabs, with the `es-ES` formatting of ALG-V01.
//   - UI-V03: «Explorar catálogo»: instant search (300 ms debounce,
//     minimum of two characters and barcode shortcut), results grid,
//     empty and error states in Spanish and the manual add entry
//     point (always operative, even without network).
//   - UI-V04: vinyl card shared by the catalog and the collection,
//     with the cover placeholder and the `onerror` fallback, the
//     immediate add and the disabled «En colección» button.
//   - ALG-V03: routing of the query and the silent fallback from
//     Discogs to MusicBrainz (the routing itself lives in the API
//     client; the view only reports the Spanish messages).
//   - ALG-V05: Spanish error messages and the informative notice
//     shown when Discogs is not configured (`role="status"`).
//   - ALG-V07: 300 ms debounce and the barcode shortcut of the
//     instant search.
//   - REQ-V01..V03: double catalog integration, catalog and complete
//     metadata.
//   - T-V08 (UI-V05, ALG-V01, ALG-V02, REQ-V14, REQ-V15): «Mi
//     Colección» with its instant search (artist, title, label,
//     catalog number, barcode without dashes and the titles of the
//     tracklist), the combinable filters (status with «favorites»,
//     format, decade and shelf), the «Limpiar filtros» button, the
//     seven sort keys (default «Fecha de añadido»), the counter
//     («1 vinilo» / «N vinilos») and the cards of the collection
//     with their favorite toggle (`aria-pressed`).
//   - T-V09 (UI-V06, ALG-V04, ALG-V06, ALG-V12, REQ-V06..V08,
//     REQ-V10): the detail dialog `<dialog id="vinyl-detail">` with
//     the metadata of the release (tolerant to a 404), the tracking
//     and the inventory block, the immediate writes (state, favorite,
//     Goldmine conditions and shelves), the «Guardar» block (date,
//     price, currency, estimated value, rating, review and tags),
//     the «Actualizar datos» cache, the «Editar» and the «Eliminar»
//     entries and the «Cambios sin guardar» warning.
//
// Scope of the next tasks of the chain (inert stubs, see the
// `TODO(T-Vxx)` markers):
//   - T-V10 (UI-V07, UI-V08, ALG-V08): the «Notas del Vinilo» block.
//   - T-V11 (UI-V09, ALG-V13): the tracklist of the detail.
//   - T-V12 (UI-V10, UI-V11, ALG-V09, ALG-V13): «Mis Estanterías» and
//     the full editor `<dialog id="vinyl-edit">` (the manual add of
//     T-V07 only writes the basic metadata).
//
// Conventions: ESM module, English identifiers and comments, Spanish
// (es-ES) user-facing strings, UTF-8 without BOM. Every listener
// registered here is removed again by `unmountVinyls`.
// =============================================================

import {
  isDiscogsConfigured,
  searchVinyls,
} from "./vinylsApiClient.js";

import {
  CONDITION_LABELS,
  DECADE_OPTIONS,
  OWNERSHIP_LABELS,
  SORT_OPTIONS,
  VINYL_FORMAT_LABELS,
  computeVinylsStats,
  filterVinyls,
  findDuplicateVinyl,
  parsePrice,
  parseReleaseYear,
  parseRpm,
  parseUserRating,
  sortVinyls,
} from "./vinylsState.js";

import * as vinylsRepository from "./vinylsRepository.js";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/**
 * @typedef {Object} VinylCatalogItem
 * @property {string} source
 * @property {string|null} discogsReleaseId
 * @property {string|null} mbid
 * @property {string} artist
 * @property {string} title
 * @property {number|null} releaseYear
 * @property {string|null} label
 * @property {string|null} catalogNumber
 * @property {string|null} vinylFormat
 * @property {string|null} country
 * @property {string[]} genres
 * @property {string|null} coverUrl
 * @property {string|null} barcode
 * @property {string|null} catalogUrl
 */

/**
 * @typedef {Object} VinylDocument
 * @property {string} [id]
 * @property {string} [artist]
 * @property {string} [title]
 * @property {string|null} [ownershipStatus]
 * @property {number|null} [purchasePrice]
 * @property {number|null} [estimatedValue]
 * @property {number|null} [userRating]
 * @property {number|null} [releaseYear]
 * @property {string|null} [decadeId]
 * @property {string|null} [label]
 * @property {string|null} [catalogNumber]
 * @property {string|null} [vinylFormat]
 * @property {string|null} [barcode]
 * @property {string|null} [discogsReleaseId]
 * @property {string|null} [mbid]
 * @property {string|null} [coverUrl]
 * @property {boolean} [isFavorite]
 * @property {string[]} [collectionIds]
 * @property {Array<{title?: string}>} [tracklist]
 * @property {unknown} [addedAt]
 */

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Debounce of the instant search of the catalog (ALG-V07, NFR-V04). */
const CATALOG_DEBOUNCE_MS = 300;

/** Minimum length of a free-text catalog query (ALG-V07). */
const MIN_CATALOG_QUERY = 2;

/** Minimum number of digits of a barcode (ALG-V03). */
const BARCODE_MIN_DIGITS = 8;

/** Maximum number of digits of a barcode (ALG-V03). */
const BARCODE_MAX_DIGITS = 14;

/** Debounce of the instant search of the collection (UI-V05). */
const COLLECTION_DEBOUNCE_MS = 300;

/** Default sort key of «Mi Colección» (UI-V05, ALG-V02, AC-V28). */
const DEFAULT_SORT_KEY = "addedAt";

/** Value of the filters that do not restrict the result (UI-V05). */
const ALL_FILTERS_VALUE = "all";

/** Label of the option that disables a filter (UI-V05). */
const ALL_FILTERS_LABEL = "Todas";

/**
 * Options of the status filter (UI-V05): «Todos», the four states of
 * possession and the «favorites» pseudo-filter of ALG-V02.
 */
const STATUS_FILTER_OPTIONS = Object.freeze([
  Object.freeze({ value: ALL_FILTERS_VALUE, label: "Todos" }),
  Object.freeze({ value: "owned", label: OWNERSHIP_LABELS.owned }),
  Object.freeze({ value: "wishlist", label: OWNERSHIP_LABELS.wishlist }),
  Object.freeze({ value: "ordered", label: OWNERSHIP_LABELS.ordered }),
  Object.freeze({ value: "sold", label: OWNERSHIP_LABELS.sold }),
  Object.freeze({ value: "favorites", label: "Favoritos" }),
]);

/**
 * Label of the favorite button of a card that is not a favorite. */
const FAVORITE_LABEL = "Favorito";

/** Label of the favorite button of a card that is a favorite. */
const UNFAVORITE_LABEL = "Quitar favorito";

/** Error shown when the favorite of a card cannot be persisted. */
const FAVORITE_ERROR_MESSAGE =
  "No se pudo actualizar el favorito del vinilo.";

/** Notice shown after a vinyl becomes a favorite. */
const FAVORITE_ADDED_MESSAGE = "Vinilo marcado como favorito.";

/** Notice shown after a vinyl stops being a favorite. */
const FAVORITE_REMOVED_MESSAGE = "Favorito del vinilo eliminado.";

/**
 * Default filters of «Mi Colección» (UI-V05). «all» disables a filter
 * and `addedAt` is the default order of ALG-V02.
 */
const DEFAULT_COLLECTION_FILTERS = Object.freeze({
  query: "",
  status: ALL_FILTERS_VALUE,
  vinylFormat: ALL_FILTERS_VALUE,
  decadeId: ALL_FILTERS_VALUE,
  collection: ALL_FILTERS_VALUE,
  sort: DEFAULT_SORT_KEY,
});

/** Tabs of the section (UI-V01). */
const TABS = Object.freeze([
  {
    key: "catalog",
    tabId: "vinyls-tab-catalog",
    panelId: "vinyls-panel-catalog",
  },
  {
    key: "collection",
    tabId: "vinyls-tab-collection",
    panelId: "vinyls-panel-collection",
  },
  {
    key: "collections",
    tabId: "vinyls-tab-collections",
    panelId: "vinyls-panel-collections",
  },
]);

/** Value shown when there is nothing to show (AC-V41). */
const EMPTY_VALUE = "—";

/** Placeholder shown while the catalog answers. */
const CATALOG_LOADING_MESSAGE = "Buscando vinilos…";

/**
 * Spanish messages of the catalog errors (ALG-V05). Discogs errors
 * never reach this map: they are swallowed by the API client because
 * Discogs is only an optional enrichment.
 */
const CATALOG_ERROR_MESSAGES = Object.freeze({
  NETWORK:
    "No se pudo conectar con el catálogo. Puedes añadir el disco manualmente.",
  HTTP_429:
    "No se pudo conectar con el catálogo. Puedes añadir el disco manualmente.",
  HTTP_404: "Lanzamiento no encontrado. Puedes añadirlo manualmente.",
  PARSE:
    "Respuesta no válida del catálogo. Puedes añadir el disco manualmente.",
});

/** Fallback message for an unknown error of the catalog (ALG-V05). */
const CATALOG_FALLBACK_MESSAGE =
  "No se pudo conectar con el catálogo. Puedes añadir el disco manualmente.";

/** Informative notice shown when Discogs is not configured (ALG-V05). */
const DISCOGS_WARNING_MESSAGE =
  "Discogs no está configurado: se usa MusicBrainz.";

/** Label of the add button of a catalog card (UI-V04). */
const ADD_LABEL = "Añadir";

/** Label of the add button while the write is in flight. */
const ADDING_LABEL = "Añadiendo…";

/** Label of the add button of a release already in the collection (AC-V38). */
const IN_COLLECTION_LABEL = "En colección";

/** Notice shown after a successful add (ALG-V12, AC-V38). */
const ADD_SUCCESS_MESSAGE = "Vinilo añadido a tu colección.";

/** Notice shown when the add fails (AC-V38). */
const ADD_ERROR_MESSAGE = "No se pudo añadir el vinilo a tu colección.";

/** Notice shown when the collection cannot be read (SEC-V03). */
const SECTION_ERROR_MESSAGE =
  "No se pudo cargar tu colección de vinilos. Inténtalo de nuevo.";

/** Error of the manual add when the artist is missing (AC-V37). */
const MANUAL_ARTIST_ERROR_MESSAGE = "Escribe el artista del vinilo.";

/** Error of the manual add when the title is missing (AC-V37). */
const MANUAL_TITLE_ERROR_MESSAGE = "Escribe el título del vinilo.";

/** Error of the manual add when the write fails (AC-V08). */
const MANUAL_ERROR_MESSAGE = "No se pudo guardar el vinilo.";

/** Notice shown after a successful manual add (AC-V08). */
const MANUAL_SUCCESS_MESSAGE = "Vinilo guardado en tu colección.";

/** Notice shown when the repository is not available yet (T-V06). */
const REPOSITORY_UNAVAILABLE_MESSAGE =
  "El guardado de vinilos no está disponible todavía.";

/** Money formatted the `es-ES` way (ALG-V01, AC-V33). */
const currencyFormatter = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

/* ------------------------------------------------------------------ */
/* Detail dialog (UI-V06, T-V09)                                        */
/* ------------------------------------------------------------------ */

/** Title shown while the data of the detail is loaded (AC-V04). */
const DETAIL_LOADING_TITLE = "Cargando…";

/** Label of the link to the Discogs catalog (UI-V06). */
const DETAIL_CATALOG_LINK_DISCOGS = "Ver en Discogs";

/** Label of the link to the MusicBrainz catalog (UI-V06). */
const DETAIL_CATALOG_LINK_MUSICBRAINZ = "Ver en MusicBrainz";

/** Label of the favorite button of the detail (AC-V18). */
const DETAIL_FAVORITE_LABEL = "Marcar como favorito";

/** Label of the favorite button when the vinyl is already a favorite. */
const DETAIL_UNFAVORITE_LABEL = "Quitar favorito";

/** Confirmation of the deletion of a vinyl (UI-V06). */
const DETAIL_DELETE_CONFIRM_MESSAGE =
  "¿Eliminar este vinilo de tu colección?";

/** Confirmation asked when the detail is closed with pending changes. */
const DETAIL_DISCARD_CONFIRM_MESSAGE = "¿Cerrar sin guardar los cambios?";

/** Notice of the pending changes of «Guardar» (AC-V35, UI-V06). */
const DETAIL_DIRTY_MESSAGE = "Cambios sin guardar";

/** Notice shown after the «Guardar» block is written (AC-V15). */
const DETAIL_SAVE_SUCCESS_MESSAGE = "Cambios guardados.";

/** Notice shown after the catalog data is reloaded (AC-V32). */
const DETAIL_REFRESH_SUCCESS_MESSAGE = "Datos actualizados.";

/** Notice shown when the reload brings no new data (AC-V32). */
const DETAIL_REFRESH_EMPTY_MESSAGE =
  "No hay datos nuevos para este vinilo.";

/** Notice shown after a vinyl is deleted (UI-V06). */
const DETAIL_DELETE_SUCCESS_MESSAGE = "Vinilo eliminado de tu colección.";

/** Notice shown when the pending changes are discarded (AC-V35). */
const DETAIL_DISCARD_MESSAGE = "Se han descartado los cambios sin guardar.";

/** Error shown when a write of the detail fails (ALG-V12). */
const DETAIL_WRITE_ERROR_MESSAGE = "No se pudo guardar el vinilo.";

/** Error shown when the document of the detail cannot be read (AC-V04). */
const DETAIL_LOAD_ERROR_MESSAGE =
  "No se pudieron cargar los datos del vinilo.";

/** Error shown when the reload of the metadata fails (ALG-V06). */
const DETAIL_REFRESH_ERROR_MESSAGE =
  "No se pudieron actualizar los datos del vinilo.";

/** Notice shown when the vinyl is not in the collection yet. */
const DETAIL_NOT_IN_COLLECTION_MESSAGE =
  "Este vinilo todavía no está en tu colección.";

/** Notice shown when the user has no shelves yet (DB-V03). */
const DETAIL_NO_COLLECTIONS_MESSAGE = "Todavía no tienes estanterías.";

/**
 * Exact message of an invalid price (ALG-V04, AC-V12). It is the same
 * text thrown by `parsePrice`, so the notice of the browser (a
 * `number` input with a text it cannot read) and the one of the
 * parser never differ.
 */
const DETAIL_PRICE_ERROR_MESSAGE =
  "Introduce un precio válido, mayor o igual a 0.";

/**
 * Exact message of an invalid rating (ALG-V04, AC-V16). It is the same
 * text thrown by `parseUserRating`.
 */
const DETAIL_RATING_ERROR_MESSAGE =
  "Introduce una nota entre 0 y 10, en medios puntos.";

/**
 * Options of the Goldmine scale (UI-V12, AC-V13): «Sin especificar»
 * (`""`) plus M, NM, VG+, VG, G+, G, F and P with their Spanish
 * labels.
 */
const CONDITION_OPTIONS = Object.freeze(
  Object.keys(CONDITION_LABELS).map((key) =>
    Object.freeze({ value: key, label: CONDITION_LABELS[key] })
  )
);

/* ------------------------------------------------------------------ */
/* Repository contract (T-V06, written in parallel)                    */
/* ------------------------------------------------------------------ */

/**
 * Resolves a function of `vinylsRepository.js` by its candidate
 * names. The repository is written in parallel (T-V06), so the view
 * resolves the documented contract instead of failing to load when a
 * name still differs.
 *
 * @param {string[]} names
 * @returns {((...args: any[]) => any)|null}
 */
function resolveRepositoryFunction(names) {
  for (const name of names) {
    const candidate = vinylsRepository[name];
    if (typeof candidate === "function") return candidate;
  }
  return null;
}

/** Immediate add of a catalog release (ALG-V12, AC-V09, AC-V38). */
const addFromCatalog = resolveRepositoryFunction(["addFromCatalog"]);

/** Manual add without network (ALG-V12, AC-V08). */
const addManual = resolveRepositoryFunction(["addManual"]);

/** Real-time snapshot of the collection (ALG-V02, AC-V39). */
const subscribeVinyls = resolveRepositoryFunction([
  "subscribeVinyls",
  "subscribeVinylCollection",
  "subscribeLibrary",
]);

/** One-shot read of the collection (used when there is no subscription). */
const listVinyls = resolveRepositoryFunction([
  "listVinyls",
  "listVinylCollection",
  "fetchVinyls",
  "fetchLibrarySnapshot",
]);

/** Immediate favorite write of a card of the collection (ALG-V12). */
const setFavorite = resolveRepositoryFunction(["setFavorite"]);

/** Immediate ownership write with the AC-V11 `acquiredAt` rule. */
const setOwnershipStatus = resolveRepositoryFunction(["setOwnershipStatus"]);

/** Immediate Goldmine write of the media (AC-V15). */
const setConditionMedia = resolveRepositoryFunction([
  "setConditionMedia",
  "setCondition",
]);

/** Immediate Goldmine write of the sleeve (AC-V15). */
const setConditionSleeve = resolveRepositoryFunction([
  "setConditionSleeve",
  "setCondition",
]);

/** Write of the «Guardar» block (ALG-V12, AC-V15, AC-V17). */
const updatePersonal = resolveRepositoryFunction([
  "updatePersonal",
  "savePersonal",
]);

/** Assignment of the complete set of shelves of a vinyl (DB-V01). */
const setCollections = resolveRepositoryFunction([
  "setCollections",
  "setVinylCollections",
]);

/** Immediate shelf toggle of a vinyl (ALG-V09, AC-V23). */
const toggleVinylCollection = resolveRepositoryFunction([
  "toggleVinylCollection",
]);

/** Detail cache of the metadata (ALG-V06, AC-V32). */
const ensureDetailCached = resolveRepositoryFunction(["ensureDetailCached"]);

/** One-shot read of a vinyl of the collection. */
const getVinyl = resolveRepositoryFunction(["getVinyl"]);

/** Deletion of a vinyl with the cascade of its notes (NFR-V06). */
const deleteVinyl = resolveRepositoryFunction(["deleteVinyl"]);

/** Full editor write of a vinyl (UI-V11). */
const updateVinyl = resolveRepositoryFunction(["updateVinyl"]);

/** Real-time subscription to the shelves (DB-V03, UI-V05). */
const subscribeCollections = resolveRepositoryFunction([
  "subscribeCollections",
]);

/** One-shot read of the shelves (used when there is no subscription). */
const listCollections = resolveRepositoryFunction([
  "listCollections",
  "fetchCollections",
]);

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

/** @type {Record<string, HTMLElement|null>} */
let els = {};

/** @type {Array<() => void>} */
let cleanups = [];

/** @type {Map<HTMLElement, Array<() => void>>} */
let cardScopes = new Map();

/** @type {Map<HTMLElement, VinylCatalogItem>} */
let catalogItems = new Map();

/** @type {VinylDocument[]} */
let library = [];

/** @type {VinylCatalogItem[]} */
let addedItems = [];

/** @type {boolean} */
let libraryLoaded = false;

/** @type {(() => void)|null} */
let libraryReadyResolve = null;

/** @type {Promise<VinylDocument[]|null>|null} */
let libraryReadyPromise = null;

/** Guard token of the catalog requests (never reset). */
let searchToken = 0;

/** Counter of the cloned cards (unique ids). */
let cardCounter = 0;

/** Key of the active tab. */
let activeTab = "catalog";

/** @type {((value: string) => void) & { cancel: () => void }|null} */
let debouncedCatalogSearch = null;

/**
 * Debounced search of the barcode shortcut (ALG-V07): it shares the
 * debounce of the free text, so a fast typing never fires a request
 * per digit.
 * @type {((value: string) => void) & { cancel: () => void }|null}
 */
let debouncedBarcodeSearch = null;

/**
 * Debounced instant search of «Mi Colección» (UI-V05, ALG-V01): the
 * same 300 ms of the catalog, so a fast typing never repaints the
 * grid on every keystroke.
 * @type {((value: string) => void) & { cancel: () => void }|null}
 */
let debouncedCollectionSearch = null;

/**
 * Filters and order of «Mi Colección» (UI-V05, ALG-V01, ALG-V02).
 * @type {{query: string, status: string, vinylFormat: string, decadeId: string, collection: string, sort: string}}
 */
let collectionFilters = { ...DEFAULT_COLLECTION_FILTERS };

/**
 * Shelves of the user (DB-V03): they fill the shelf filter of
 * «Mi Colección» (UI-V05).
 * @type {Array<{id?: string, collectionId?: string, name?: string}>}
 */
let shelves = [];

/** Guard token of the collection requests (never reset). */
let collectionToken = 0;

/** Guard token of the shelves requests (never reset). */
let shelvesToken = 0;

/**
 * State of the detail dialog (UI-V06, T-V09).
 * @returns {{
 *   docId: string,
 *   vinyl: Record<string, unknown>|null,
 *   source: Record<string, unknown>|null,
 *   trigger: HTMLElement|null,
 *   dirty: boolean,
 *   baseline: string,
 *   busy: boolean
 * }}
 */
function createDetailState() {
  return {
    docId: "",
    vinyl: null,
    source: null,
    trigger: null,
    dirty: false,
    baseline: "",
    busy: false,
  };
}

/** @type {ReturnType<typeof createDetailState>} */
let detail = createDetailState();

/** Guard token of the detail loads (never reset). */
let detailLoadToken = 0;

/**
 * Id of the vinyl edited in the `#vinyl-edit` dialog (UI-V11). It is
 * empty when the dialog creates a new vinyl (T-V07).
 */
let editingVinylId = "";

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

/**
 * @param {string} id
 * @returns {HTMLElement|null}
 */
function byId(id) {
  return document.getElementById(id);
}

/**
 * Writes a message in a node and hides it when the text is empty.
 * @param {HTMLElement|null} node
 * @param {string} message
 */
function setMessage(node, message) {
  if (!node) return;
  const text = typeof message === "string" ? message : "";
  node.textContent = text;
  node.hidden = text === "";
}

/**
 * Shows or hides a node with its `hidden` attribute.
 * @param {HTMLElement|null} node
 * @param {boolean} visible
 */
function setVisible(node, visible) {
  if (!node) return;
  node.hidden = !visible;
}

/**
 * Writes a text without touching the visibility of the node.
 * @param {HTMLElement|null} node
 * @param {string} text
 */
function setText(node, text) {
  if (!node) return;
  node.textContent = typeof text === "string" ? text : "";
}

/**
 * Empties a container.
 * @param {Node|null} container
 */
function clearNode(container) {
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);
}

/**
 * Removes the cards of a container and disposes the listeners they
 * own, so a re-render never accumulates listeners. The registry of the
 * «Añadir» buttons is only pruned for the removed cards, so clearing
 * the grid of the collection never touches the buttons of the
 * catalog (T-V08).
 * @param {HTMLElement|null} container
 */
function clearCards(container) {
  if (!container) return;
  const cards = container.querySelectorAll('[data-vinyl-role="card"]');
  for (const card of cards) {
    const scope = cardScopes.get(card);
    if (scope) disposeScope(scope);
    cardScopes.delete(card);
  }
  for (const button of catalogItems.keys()) {
    if (button && container.contains(button)) catalogItems.delete(button);
  }
  clearNode(container);
}

/**
 * Removes the cards of the catalog and empties the registry of its
 * «Añadir» buttons.
 */
function clearCatalogCards() {
  clearCards(els.catalogGrid);
  catalogItems.clear();
}

/**
 * Registers a DOM listener and remembers how to remove it.
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 * @param {Array<() => void>} [scope]
 */
function on(target, type, handler, scope = cleanups) {
  if (!target) return;
  target.addEventListener(type, handler);
  scope.push(() => target.removeEventListener(type, handler));
}

/**
 * Runs and empties a list of cleanups. A failing cleanup never blocks
 * the rest.
 * @param {Array<() => void>|null} scope
 */
function disposeScope(scope) {
  if (!scope) return;
  while (scope.length > 0) {
    const cleanup = scope.pop();
    try {
      cleanup();
    } catch (error) {
      // A failing cleanup never blocks the rest.
    }
  }
}

/**
 * Debounce helper with a `cancel` method.
 * @param {(...args: any[]) => void} fn
 * @param {number} wait
 * @returns {((...args: any[]) => void) & { cancel: () => void }}
 */
function debounce(fn, wait) {
  let timer = null;
  const debounced = (...args) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, wait);
  };
  debounced.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return debounced;
}

/**
 * Creates an element with a text content.
 * @param {string} tag
 * @param {string} text
 * @param {string} [className]
 * @returns {HTMLElement}
 */
function createTextElement(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

/**
 * Clones the root element of a `<template>`.
 * @param {string} id
 * @returns {HTMLElement|null}
 */
function cloneTemplate(id) {
  const template = byId(id);
  if (!template || !template.content) return null;
  const root = template.content.firstElementChild;
  return root ? root.cloneNode(true) : null;
}

/**
 * Finds a templated part by its `data-vinyl-role` attribute.
 * @param {HTMLElement|null} root
 * @param {string} role
 * @returns {HTMLElement|null}
 */
function findRole(root, role) {
  if (!root) return null;
  if (root.getAttribute("data-vinyl-role") === role) return root;
  return root.querySelector(`[data-vinyl-role="${role}"]`);
}

/**
 * Reads the value of a form control.
 * @param {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} control
 * @returns {string}
 */
function controlValue(control) {
  if (!control) return "";
  return String(control.value ?? "");
}

/**
 * `true` when the value is a plain object.
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Trimmed string of a field, or "" when it is missing.
 * @param {unknown} value
 * @returns {string}
 */
function trimmedText(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Splits a comma separated list into its trimmed, non-empty parts.
 * @param {string} raw
 * @returns {string[]}
 */
function splitList(raw) {
  return String(raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/**
 * Formats an amount of money the `es-ES` way (AC-V33).
 * @param {number} value
 * @returns {string}
 */
function formatCurrency(value) {
  if (!Number.isFinite(value)) return EMPTY_VALUE;
  return currencyFormatter.format(value);
}

/* ------------------------------------------------------------------ */
/* Element cache                                                       */
/* ------------------------------------------------------------------ */

function cacheElements() {
  els = {};

  els.root = byId("vinyls-section");

  // Statistics bar (UI-V02).
  els.stats = byId("vinyls-stats");
  els.statsOwned = byId("vinyls-stats-owned");
  els.statsWishlist = byId("vinyls-stats-wishlist");
  els.statsInvested = byId("vinyls-stats-invested");
  els.statsAvgPrice = byId("vinyls-stats-avg-price");
  els.statsMax = byId("vinyls-stats-max");
  els.statsTracks = byId("vinyls-stats-tracks");
  els.statsAvgRating = byId("vinyls-stats-avg-rating");

  // Tabs (UI-V01).
  els.tabCatalog = byId("vinyls-tab-catalog");
  els.tabCollection = byId("vinyls-tab-collection");
  els.tabCollections = byId("vinyls-tab-collections");
  els.panelCatalog = byId("vinyls-panel-catalog");
  els.panelCollection = byId("vinyls-panel-collection");
  els.panelCollections = byId("vinyls-panel-collections");

  // Catalog (UI-V03).
  els.catalogSearch = byId("vinyls-catalog-search");
  els.catalogResults = byId("vinyls-catalog-results");
  els.catalogGrid = byId("vinyls-catalog-grid");
  els.catalogEmpty = byId("vinyls-catalog-empty");
  els.catalogError = byId("vinyls-catalog-error");
  els.mbWarning = byId("vinyls-mb-warning");
  els.manualOpen = byId("vinyls-manual-open");

  // Collection (UI-V05, T-V08).
  els.collectionSearch = byId("vinyls-collection-search");
  els.collectionStatus = byId("vinyls-collection-status");
  els.collectionFormat = byId("vinyls-collection-format");
  els.collectionDecade = byId("vinyls-collection-decade");
  els.collectionCollection = byId("vinyls-collection-collection");
  els.collectionSort = byId("vinyls-collection-sort");
  els.collectionClear = byId("vinyls-collection-clear");
  els.collectionCount = byId("vinyls-collection-count");
  els.collectionGrid = byId("vinyls-collection-grid");
  els.collectionEmpty = byId("vinyls-collection-empty");
  els.collectionError = byId("vinyls-collection-error");

  // Shelves (UI-V10, T-V12).
  els.collectionsForm = byId("vinyls-collections-form");
  els.collectionsList = byId("vinyls-collections-list");
  els.collectionsEmpty = byId("vinyls-collections-empty");

  // Detail dialog (UI-V06, T-V09): catalog metadata.
  els.detailDialog = byId("vinyl-detail");
  els.detailCover = byId("vinyl-detail-cover");
  els.detailArtist = byId("vinyl-detail-artist");
  els.detailTitle = byId("vinyl-detail-title");
  els.detailYear = byId("vinyl-detail-year");
  els.detailLabel = byId("vinyl-detail-label");
  els.detailFormat = byId("vinyl-detail-format");
  els.detailCountry = byId("vinyl-detail-country");
  els.detailBarcode = byId("vinyl-detail-barcode");
  els.detailGenres = byId("vinyl-detail-genres");
  els.detailCatalogLink = byId("vinyl-detail-catalog-link");

  // Detail dialog (UI-V06, T-V09): tracking and inventory.
  els.detailStatus = byId("vinyl-detail-status");
  els.detailFavorite = byId("vinyl-detail-favorite");
  els.detailConditionMedia = byId("vinyl-detail-condition-media");
  els.detailConditionSleeve = byId("vinyl-detail-condition-sleeve");
  els.detailAcquired = byId("vinyl-detail-acquired");
  els.detailPrice = byId("vinyl-detail-price");
  els.detailCurrency = byId("vinyl-detail-currency");
  els.detailEstimated = byId("vinyl-detail-estimated");
  els.detailUserRating = byId("vinyl-detail-user-rating");
  els.detailReview = byId("vinyl-detail-review");
  els.detailTags = byId("vinyl-detail-tags");
  els.detailCollections = byId("vinyl-detail-collections");
  els.detailSave = byId("vinyl-detail-save");
  els.detailRefresh = byId("vinyl-detail-refresh");
  els.detailEdit = byId("vinyl-detail-edit");
  els.detailDelete = byId("vinyl-detail-delete");
  els.detailClose = byId("vinyl-detail-close");
  els.detailDirtyWarning = byId("vinyl-detail-dirty-warning");

  // The messages of the detail are created by the view (the stable ids
  // of `index.html` are never invented here).
  els.detailError = null;
  els.detailNotice = null;

  // Editor (UI-V11): the manual add of T-V07 writes the basic
  // metadata; the tracklist and the cover file belong to T-V12.
  els.editDialog = byId("vinyl-edit");
  els.editForm = byId("vinyl-edit-form");
  els.editArtist = byId("vinyl-edit-artist");
  els.editTitle = byId("vinyl-edit-title");
  els.editYear = byId("vinyl-edit-year");
  els.editLabel = byId("vinyl-edit-label");
  els.editCatno = byId("vinyl-edit-catno");
  els.editBarcode = byId("vinyl-edit-barcode");
  els.editFormat = byId("vinyl-edit-format");
  els.editRpm = byId("vinyl-edit-rpm");
  els.editCountry = byId("vinyl-edit-country");
  els.editGenres = byId("vinyl-edit-genres");
  els.editCoverUrl = byId("vinyl-edit-cover-url");
  els.editSubmit = byId("vinyl-edit-submit");
  els.editCancel = byId("vinyl-edit-cancel");
  els.editError = byId("vinyl-edit-error");

  // The success notice is created by the view: `index.html` only
  // ships the error nodes (`role="alert"`) and the MusicBrainz notice
  // (`role="status"`), whose text must stay untouched (AC-V01).
  els.status = null;
}

/* ------------------------------------------------------------------ */
/* Notices                                                             */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the `role="status"` node of the section. It has no
 * id: the stable ids of `index.html` are never invented here.
 * @returns {HTMLElement|null}
 */
function ensureStatusNode() {
  if (els.status) return els.status;

  const node = document.createElement("p");
  node.className = "vinyls-message vinyls-message--status";
  node.setAttribute("role", "status");
  node.hidden = true;

  const anchor = els.tabCatalog && els.tabCatalog.parentNode;
  if (anchor && anchor.parentNode) {
    anchor.parentNode.insertBefore(node, anchor.nextSibling);
  } else if (els.root) {
    els.root.insertBefore(node, els.root.firstChild);
  } else {
    return null;
  }

  els.status = node;
  cleanups.push(() => node.remove());
  return node;
}

/**
 * Shows an informative message in the `role="status"` node.
 * @param {string} message
 */
function showStatusNotice(message) {
  setMessage(ensureStatusNode(), message);
}

/**
 * Shows an error in the `role="alert"` node of the catalog.
 * @param {string} message
 */
function showAlertNotice(message) {
  setMessage(els.catalogError, message);
}

/**
 * Code of an API error, or "" when it is unknown.
 * @param {unknown} error
 * @returns {string}
 */
function errorCode(error) {
  if (!isPlainObject(error)) return "";
  const code = error.code;
  return typeof code === "string" ? code : "";
}

/**
 * Spanish message of a catalog error (ALG-V05).
 * @param {unknown} error
 * @returns {string}
 */
function catalogErrorMessage(error) {
  const code = errorCode(error);
  if (code !== "" && Object.hasOwn(CATALOG_ERROR_MESSAGES, code)) {
    return CATALOG_ERROR_MESSAGES[code];
  }
  return CATALOG_FALLBACK_MESSAGE;
}

/**
 * Shows a catalog error in Spanish; the manual add stays operative.
 * @param {unknown} error
 */
function showCatalogError(error) {
  showAlertNotice(catalogErrorMessage(error));
}

/**
 * Shows an error of the collection (session expired, permissions).
 * @param {unknown} error
 */
function showRepositoryError(error) {
  const source = isPlainObject(error) ? error : {};
  const message =
    typeof source.message === "string" && source.message.trim() !== ""
      ? source.message
      : SECTION_ERROR_MESSAGE;
  setMessage(els.collectionError, message);
}

/* ------------------------------------------------------------------ */
/* Tabs (UI-V01)                                                       */
/* ------------------------------------------------------------------ */

/**
 * @returns {Array<{entry: {key: string, tabId: string, panelId: string}, tab: HTMLElement|null, panel: HTMLElement|null}>}
 */
function tabElements() {
  return TABS.map((entry) => ({
    entry,
    tab: byId(entry.tabId),
    panel: byId(entry.panelId),
  }));
}

/**
 * Activates a tab and its panel (`aria-selected` + roving tabindex).
 * @param {string} key
 */
function activateTab(key) {
  activeTab = key;
  for (const { entry, tab, panel } of tabElements()) {
    const selected = entry.key === key;
    if (tab) {
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    }
    setVisible(panel, selected);
  }

  // The collection panel paints its own cards (T-V08).
  if (key === "collection") renderCollection();
}

function setupTabs() {
  for (const { key, tabId } of TABS) {
    const tab = byId(tabId);
    if (!tab) continue;
    on(tab, "click", () => activateTab(key));
    on(tab, "keydown", handleTabKeydown);
  }
  activateTab("catalog");
}

/**
 * Arrow-key navigation between tabs (WAI-ARIA tabs pattern).
 * @param {KeyboardEvent} event
 */
function handleTabKeydown(event) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const elements = tabElements().filter(({ tab }) => tab !== null);
  if (elements.length === 0) return;
  const current = elements.findIndex(({ entry }) => entry.key === activeTab);
  event.preventDefault();
  let next = current;
  if (event.key === "ArrowRight") next = (current + 1) % elements.length;
  else if (event.key === "ArrowLeft") {
    next = (current - 1 + elements.length) % elements.length;
  } else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = elements.length - 1;
  const target = elements[next];
  if (!target) return;
  activateTab(target.entry.key);
  if (target.tab && typeof target.tab.focus === "function") target.tab.focus();
}

/* ------------------------------------------------------------------ */
/* Statistics bar (UI-V02, ALG-V01)                                    */
/* ------------------------------------------------------------------ */

/**
 * Renders the seven values of the statistics bar. The strings come
 * already formatted from `computeVinylsStats` (`es-ES`, AC-V33) and
 * an empty collection shows «—» in every box (AC-V41).
 * @param {Record<string, unknown>} stats
 */
function renderStats(stats) {
  const data = isPlainObject(stats) ? stats : {};
  setText(els.statsOwned, String(data.ownedCount ?? EMPTY_VALUE));
  setText(els.statsWishlist, String(data.wishlistCount ?? EMPTY_VALUE));
  setText(els.statsInvested, String(data.totalInvested ?? EMPTY_VALUE));
  setText(els.statsAvgPrice, String(data.avgPurchasePrice ?? EMPTY_VALUE));
  setText(els.statsMax, String(data.mostExpensive ?? EMPTY_VALUE));
  setText(els.statsTracks, String(data.totalTracks ?? EMPTY_VALUE));
  setText(els.statsAvgRating, String(data.avgUserRating ?? EMPTY_VALUE));
}

/* ------------------------------------------------------------------ */
/* Vinyl cards (UI-V04)                                                */
/* ------------------------------------------------------------------ */

/**
 * Stable key of a vinyl: the Discogs id, the MusicBrainz id, the
 * barcode or the document id.
 * @param {VinylCatalogItem|VinylDocument} item
 * @returns {string}
 */
function cardKey(item) {
  const source = isPlainObject(item) ? item : {};
  const candidates = ["discogsReleaseId", "mbid", "barcode", "id"];
  for (const key of candidates) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "vinyl";
}

/**
 * Gives unique ids to a cloned card and repairs the references to
 * them (`for`, `aria-labelledby`, `aria-controls`).
 * @param {HTMLElement} root
 * @param {string} suffix
 */
function uniquifyIds(root, suffix) {
  const mapping = new Map();
  root.querySelectorAll("[id]").forEach((element) => {
    const oldId = element.id;
    const newId = `${oldId}-${suffix}`;
    mapping.set(oldId, newId);
    element.id = newId;
  });

  root.querySelectorAll("[for]").forEach((element) => {
    const target = mapping.get(element.getAttribute("for") || "");
    if (target) element.setAttribute("for", target);
  });

  root.querySelectorAll("[aria-labelledby], [aria-controls]").forEach(
    (element) => {
      for (const attribute of ["aria-labelledby", "aria-controls"]) {
        const value = element.getAttribute(attribute);
        if (!value) continue;
        const next = value
          .split(/\s+/)
          .map((token) => mapping.get(token) ?? token)
          .join(" ");
        element.setAttribute(attribute, next);
      }
    }
  );
}

/**
 * `true` when the release is already in the collection: the snapshot
 * is checked with `findDuplicateVinyl` (ALG-V10) and the releases
 * added during the session are checked as well (AC-V38).
 * @param {VinylCatalogItem|VinylDocument} item
 * @returns {boolean}
 */
function isInCollection(item) {
  if (findDuplicateVinyl(library, item) !== null) return true;
  return findDuplicateVinyl(addedItems, item) !== null;
}

/**
 * Label of the format badge (UI-V12).
 * @param {string|null} format
 * @returns {string}
 */
function formatLabel(format) {
  const key = format ?? null;
  const label = VINYL_FORMAT_LABELS[key];
  return typeof label === "string" ? label : EMPTY_VALUE;
}

/**
 * Label of the ownership badge (UI-V12).
 * @param {string|null} status
 * @returns {string}
 */
function ownershipLabel(status) {
  if (typeof status !== "string" || status === "") return EMPTY_VALUE;
  const label = OWNERSHIP_LABELS[status];
  return typeof label === "string" ? label : EMPTY_VALUE;
}

/**
 * Node that shows the label of the favorite button: the template
 * nests it inside the button, so the button is only the fallback.
 * @param {HTMLElement|null} button
 * @returns {HTMLElement|null}
 */
function favoriteLabelElement(button) {
  if (!button) return null;
  const byRole = findRole(button, "favorite-label");
  if (byRole) return byRole;
  const byClass = button.querySelector(".favorite-label");
  return byClass || button;
}

/**
 * Writes the favorite state of a card: the `aria-pressed` of the
 * button and its label (AC-V18).
 * @param {HTMLElement|null} button
 * @param {boolean} isFavorite
 */
function applyFavoriteState(button, isFavorite) {
  if (!button) return;
  button.setAttribute("aria-pressed", isFavorite ? "true" : "false");
  setText(
    favoriteLabelElement(button),
    isFavorite ? UNFAVORITE_LABEL : FAVORITE_LABEL
  );
}

/**
 * Toggles the favorite of a card of the collection (AC-V18,
 * ALG-V12). The write is immediate; a failure shows the Spanish
 * error and keeps the previous state of the button.
 * @param {VinylDocument} item
 * @param {HTMLElement} button
 * @returns {Promise<void>}
 */
async function handleFavoriteToggle(item, button) {
  if (!setFavorite) {
    setMessage(els.collectionError, REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }

  const source = isPlainObject(item) ? item : {};
  const id = trimmedText(source.id);
  const next = source.isFavorite !== true;

  button.disabled = true;
  try {
    await setFavorite(id === "" ? source : id, next);
    source.isFavorite = next;
    // The local snapshot is updated too, so a re-render keeps the
    // new state when there is no real-time subscription.
    if (id !== "") {
      for (const entry of library) {
        if (trimmedText(entry.id) === id) entry.isFavorite = next;
      }
    }
    applyFavoriteState(button, next);
    showStatusNotice(next ? FAVORITE_ADDED_MESSAGE : FAVORITE_REMOVED_MESSAGE);
  } catch (error) {
    setMessage(els.collectionError, FAVORITE_ERROR_MESSAGE);
  } finally {
    button.disabled = false;
  }
}

/**
 * Creates a vinyl card for the catalog or the collection.
 * @param {VinylCatalogItem|VinylDocument} item
 * @param {"catalog"|"collection"} mode
 * @returns {HTMLElement|null}
 */
function createVinylCard(item, mode) {
  const root = cloneTemplate("vinyl-card-template");
  if (!root) return null;

  const card = findRole(root, "card") || root;
  const source = isPlainObject(item) ? item : {};
  const suffix = `${cardKey(source).replace(/[^A-Za-z0-9_-]+/g, "-")}-${++cardCounter}`;
  uniquifyIds(root, suffix);

  // The listeners of the card belong to its own scope: they are
  // disposed when the card is replaced by a new render.
  const scope = [];
  cardScopes.set(card, scope);

  const artistElement = findRole(root, "artist");
  const titleElement = findRole(root, "title");
  const yearElement = findRole(root, "year");
  const coverElement = findRole(root, "cover");
  const statusElement = findRole(root, "status");
  const formatElement = findRole(root, "format");
  const priceElement = findRole(root, "price");
  const openElement = findRole(root, "open");
  const addElement = findRole(root, "add");
  const favoriteElement = findRole(root, "favorite");

  const title = trimmedText(source.title) || EMPTY_VALUE;
  const artist = trimmedText(source.artist);
  const releaseYear =
    typeof source.releaseYear === "number" && Number.isFinite(source.releaseYear)
      ? String(source.releaseYear)
      : EMPTY_VALUE;

  if (artistElement) setText(artistElement, artist);
  if (titleElement) setText(titleElement, title);
  if (yearElement) setText(yearElement, releaseYear);

  // Cover (API-V05, D-V06, AC-V05): the placeholder of
  // `css/vinyls.css` is shown when there is no cover and a broken
  // cover never shows a broken icon.
  if (coverElement && coverElement.tagName === "IMG") {
    const cover = trimmedText(source.coverUrl);
    if (cover !== "") {
      coverElement.setAttribute("src", cover);
      coverElement.setAttribute("alt", `Portada de ${title}`);
      coverElement.removeAttribute("data-missing");
      on(
        coverElement,
        "error",
        () => coverElement.setAttribute("data-missing", "true"),
        scope
      );
    } else {
      coverElement.removeAttribute("src");
      coverElement.setAttribute("alt", "");
      coverElement.setAttribute("data-missing", "true");
    }
  }

  // Badges (UI-V04, UI-V12): the state and the price only exist in
  // the collection; the format is metadata of the release.
  if (statusElement) {
    const label = ownershipLabel(source.ownershipStatus);
    setText(statusElement, label);
    setVisible(statusElement, mode === "collection" && label !== EMPTY_VALUE);
  }
  if (formatElement) {
    const label = formatLabel(source.vinylFormat ?? null);
    setText(formatElement, label);
    setVisible(formatElement, label !== EMPTY_VALUE);
  }
  if (priceElement) {
    const amount =
      typeof source.purchasePrice === "number" &&
      Number.isFinite(source.purchasePrice)
        ? source.purchasePrice
        : typeof source.estimatedValue === "number" &&
          Number.isFinite(source.estimatedValue)
          ? source.estimatedValue
          : null;
    setText(priceElement, amount === null ? "" : formatCurrency(amount));
    setVisible(priceElement, mode === "collection" && amount !== null);
  }

  // Add button (catalog only): the release that is already in the
  // collection shows a disabled «En colección» button (AC-V38). The
  // registry of the buttons belongs to the catalog, so the cards of
  // the collection never write on it (T-V08).
  if (addElement) {
    const inCollection = isInCollection(source);
    addElement.disabled = inCollection;
    setText(addElement, inCollection ? IN_COLLECTION_LABEL : ADD_LABEL);
    if (mode === "catalog") catalogItems.set(addElement, source);
    on(
      addElement,
      "click",
      () => {
        void handleAddToCollection(addElement);
      },
      scope
    );
  }

  // Favorite toggle (collection only, AC-V18): the button is a
  // toggle with `aria-pressed` and its label announces the next
  // action («Favorito» / «Quitar favorito»).
  if (favoriteElement) {
    const isFavorite = source.isFavorite === true;
    setVisible(favoriteElement, mode === "collection");
    applyFavoriteState(favoriteElement, isFavorite);
    if (mode === "collection") {
      on(
        favoriteElement,
        "click",
        () => {
          void handleFavoriteToggle(source, favoriteElement);
        },
        scope
      );
    }
  }

  // Opening the detail dialog is implemented by T-V09.
  if (openElement) {
    on(
      openElement,
      "click",
      () => {
        openVinylDetail(source, openElement);
      },
      scope
    );
  }

  return card;
}

/**
 * Refreshes the «Añadir» buttons of the visible catalog cards
 * (AC-V38).
 */
function refreshCatalogAddButtons() {
  if (!els.catalogGrid) return;
  const buttons = els.catalogGrid.querySelectorAll('[data-vinyl-role="add"]');
  buttons.forEach((button) => {
    const item = catalogItems.get(button);
    if (!item) return;
    const inCollection = isInCollection(item);
    button.disabled = inCollection;
    setText(button, inCollection ? IN_COLLECTION_LABEL : ADD_LABEL);
  });
}

/**
 * Adds a catalog release to the collection with the defaults of
 * AC-V09 (`ownershipStatus:"owned"`, `acquiredAt` today, `currency:
 * "EUR"`, …). The defaults belong to the repository (ALG-V12); the
 * view only triggers the write and reflects the result (AC-V38).
 * @param {HTMLElement} button
 */
async function handleAddToCollection(button) {
  const item = catalogItems.get(button);
  if (!item || !button) return;

  if (!addFromCatalog) {
    showAlertNotice(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }

  button.disabled = true;
  setText(button, ADDING_LABEL);

  try {
    // The snapshot must be loaded before the add (D-V04, AC-V38):
    // the dedup runs against the complete collection, never against
    // an empty one.
    const snapshot = await ensureLibrarySnapshot();
    await addFromCatalog(item, snapshot);
    addedItems.push(item);
    showStatusNotice(ADD_SUCCESS_MESSAGE);
    refreshCatalogAddButtons();
  } catch (error) {
    showAlertNotice(ADD_ERROR_MESSAGE);
    button.disabled = false;
    setText(button, ADD_LABEL);
  }
}

/* ------------------------------------------------------------------ */
/* Catalog (UI-V03, ALG-V03, ALG-V05, ALG-V07)                         */
/* ------------------------------------------------------------------ */

/**
 * Digits of a possible barcode (spaces and dashes removed).
 * @param {unknown} raw
 * @returns {string}
 */
function barcodeDigits(raw) {
  return String(raw ?? "").replace(/[\s-]/g, "");
}

/**
 * `true` when the text is a barcode of 8 to 14 digits (ALG-V03).
 * @param {unknown} raw
 * @returns {boolean}
 */
function isBarcodeQuery(raw) {
  const digits = barcodeDigits(raw);
  if (digits.length < BARCODE_MIN_DIGITS) return false;
  if (digits.length > BARCODE_MAX_DIGITS) return false;
  return /^\d+$/.test(digits);
}

/**
 * `true` when the query is worth searching: two characters at least,
 * or a barcode of 8 to 14 digits (ALG-V07).
 * @param {unknown} raw
 * @returns {boolean}
 */
function shouldSearch(raw) {
  const trimmed = trimmedText(raw);
  if (trimmed === "") return false;
  if (isBarcodeQuery(trimmed)) return true;
  return trimmed.length >= MIN_CATALOG_QUERY;
}

/**
 * Renders a placeholder message inside a grid.
 * @param {HTMLElement|null} grid
 * @param {string} text
 */
function renderPlaceholder(grid, text) {
  if (!grid) return;
  clearCards(grid);
  grid.appendChild(createTextElement("p", text, "vinyls-empty"));
  setVisible(grid, true);
}

/**
 * Renders the catalog results inside the grid.
 * @param {VinylCatalogItem[]} items
 * @param {string} label Label used in the empty message.
 */
function renderCatalogItems(items, label) {
  if (!els.catalogGrid) return;
  clearCatalogCards();

  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    setVisible(els.catalogGrid, false);
    setMessage(els.catalogEmpty, `Sin resultados para «${label}».`);
    return;
  }

  setMessage(els.catalogEmpty, "");
  for (const item of list) {
    const card = createVinylCard(item, "catalog");
    if (card) els.catalogGrid.appendChild(card);
  }
  setVisible(els.catalogGrid, true);
  refreshCatalogAddButtons();
}

/**
 * Invalidates the catalog requests still in flight: the guard token
 * is bumped (never reset) so their answers are stale and never paint
 * over a newer search (ALG-V07).
 */
function invalidateCatalogRequests() {
  searchToken += 1;
}

/**
 * Runs the instant search of the catalog (token guarded).
 * @param {string} query
 */
async function performCatalogSearch(query) {
  const token = ++searchToken;
  const trimmed = trimmedText(query);

  if (!shouldSearch(trimmed)) {
    // The catalog goes back to its initial state.
    setVisible(els.catalogResults, false);
    setMessage(els.catalogError, "");
    setMessage(els.catalogEmpty, "");
    clearCatalogCards();
    return;
  }

  setMessage(els.catalogError, "");
  setVisible(els.catalogResults, true);
  renderPlaceholder(els.catalogGrid, CATALOG_LOADING_MESSAGE);

  try {
    const items = await searchVinyls(trimmed);
    if (token !== searchToken) return;
    renderCatalogItems(items, trimmed);
  } catch (error) {
    if (token !== searchToken) return;
    clearCatalogCards();
    setVisible(els.catalogGrid, false);
    setMessage(els.catalogEmpty, "");
    showCatalogError(error);
  }
}

/**
 * Wires the instant search and the manual add entry point of the
 * catalog.
 */
function setupCatalog() {
  if (els.catalogSearch) {
    debouncedCatalogSearch = debounce((value) => {
      void performCatalogSearch(value);
    }, CATALOG_DEBOUNCE_MS);

    debouncedBarcodeSearch = debounce((value) => {
      void performCatalogSearch(value);
    }, CATALOG_DEBOUNCE_MS);

    on(els.catalogSearch, "input", (event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      const value = controlValue(target);
      if (isBarcodeQuery(value)) {
        // A barcode of 8 to 14 digits searches as soon as it reaches
        // its length (ALG-V07), but the request is debounced as well:
        // a fast typing never spams the MusicBrainz queue with one
        // request per digit.
        debouncedCatalogSearch.cancel();
        debouncedBarcodeSearch(value);
        return;
      }
      debouncedBarcodeSearch.cancel();
      debouncedCatalogSearch(value);
    });

    on(els.catalogSearch, "keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      debouncedCatalogSearch.cancel();
      debouncedBarcodeSearch.cancel();
      void performCatalogSearch(controlValue(els.catalogSearch));
    });
  }

  // Discogs is an optional enrichment: without a token there are zero
  // requests to `api.discogs.com` and the notice explains it (AC-V01).
  if (isDiscogsConfigured()) {
    setMessage(els.mbWarning, "");
  } else {
    setMessage(els.mbWarning, DISCOGS_WARNING_MESSAGE);
  }

  setVisible(els.catalogResults, false);
  setMessage(els.catalogError, "");
  setMessage(els.catalogEmpty, "");
}

/* ------------------------------------------------------------------ */
/* Manual add (UI-V11, AC-V08)                                         */
/* ------------------------------------------------------------------ */

/**
 * Empties the editor of the manual add.
 */
function resetManualForm() {
  if (els.editForm && typeof els.editForm.reset === "function") {
    els.editForm.reset();
  }
  setMessage(els.editError, "");
}

/**
 * Opens the editor for a manual add (AC-V08). The editor is always
 * operative, even without network.
 */
function openManualEditor() {
  resetManualForm();
  if (!els.editDialog) return;
  if (typeof els.editDialog.showModal === "function") {
    if (!els.editDialog.open) els.editDialog.showModal();
  }
  if (els.editArtist && typeof els.editArtist.focus === "function") {
    els.editArtist.focus();
  }
}

/**
 * Closes the editor of the manual add.
 */
function closeManualEditor() {
  // The edition of a vinyl opened from the detail ends here.
  editingVinylId = "";
  if (!els.editDialog) return;
  if (typeof els.editDialog.close === "function" && els.editDialog.open) {
    els.editDialog.close();
  }
}

/**
 * Builds the payload of the manual add (ALG-V12, DB-V01).
 * @returns {{artist: string, title: string, releaseYear: number|null, label: string|null, catalogNumber: string|null, barcode: string|null, vinylFormat: string|null, rpm: number|null, country: string|null, genres: string[], coverUrl: string|null}}
 */
function buildManualPayload() {
  return {
    artist: trimmedText(controlValue(els.editArtist)),
    title: trimmedText(controlValue(els.editTitle)),
    releaseYear: parseReleaseYear(controlValue(els.editYear)),
    label: trimmedText(controlValue(els.editLabel)) || null,
    catalogNumber: trimmedText(controlValue(els.editCatno)) || null,
    barcode: trimmedText(controlValue(els.editBarcode)) || null,
    vinylFormat: controlValue(els.editFormat) || null,
    rpm: parseRpm(controlValue(els.editRpm)),
    country: trimmedText(controlValue(els.editCountry)) || null,
    genres: splitList(controlValue(els.editGenres)),
    coverUrl: trimmedText(controlValue(els.editCoverUrl)) || null,
  };
}

/**
 * Saves the manual add: no network request, auto id and
 * `source:"manual"` (the repository owns the write, ALG-V12).
 */
async function handleManualSubmit() {
  // The editor writes a new vinyl or saves the edition of the one
  // opened from the detail (T-V09).
  if (editingVinylId !== "") {
    await handleEditSubmit();
    return;
  }

  if (!addManual) {
    setMessage(els.editError, REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }

  const artist = trimmedText(controlValue(els.editArtist));
  const title = trimmedText(controlValue(els.editTitle));

  if (artist === "") {
    setMessage(els.editError, MANUAL_ARTIST_ERROR_MESSAGE);
    if (els.editArtist && typeof els.editArtist.focus === "function") {
      els.editArtist.focus();
    }
    return;
  }
  if (title === "") {
    setMessage(els.editError, MANUAL_TITLE_ERROR_MESSAGE);
    if (els.editTitle && typeof els.editTitle.focus === "function") {
      els.editTitle.focus();
    }
    return;
  }

  let payload;
  try {
    payload = buildManualPayload();
  } catch (error) {
    // ALG-V04: the exact Spanish message of the invalid year or rpm.
    const message =
      isPlainObject(error) && typeof error.message === "string"
        ? error.message
        : MANUAL_ERROR_MESSAGE;
    setMessage(els.editError, message);
    return;
  }

  setMessage(els.editError, "");

  try {
    await addManual(payload);
    closeManualEditor();
    resetManualForm();
    showStatusNotice(MANUAL_SUCCESS_MESSAGE);
  } catch (error) {
    const message =
      isPlainObject(error) && typeof error.message === "string"
        ? error.message
        : MANUAL_ERROR_MESSAGE;
    setMessage(els.editError, message);
  }
}

/**
 * Wires the manual add entry point and the editor of T-V07.
 */
function setupManualAdd() {
  if (els.manualOpen) {
    on(els.manualOpen, "click", () => openManualEditor());
  }
  if (els.editForm) {
    on(els.editForm, "submit", (event) => {
      event.preventDefault();
      void handleManualSubmit();
    });
  }
  if (els.editCancel) {
    on(els.editCancel, "click", () => closeManualEditor());
  }
}

/* ------------------------------------------------------------------ */
/* Collection snapshot (ALG-V01, ALG-V02, AC-V39)                       */
/* ------------------------------------------------------------------ */

/**
 * Stores the snapshot of the collection and repaints the statistics.
 * @param {VinylDocument[]} snapshot
 */
function handleLibrary(snapshot) {
  library = Array.isArray(snapshot) ? snapshot : [];
  libraryLoaded = true;
  if (libraryReadyResolve) {
    const resolve = libraryReadyResolve;
    libraryReadyResolve = null;
    resolve(library);
  }
  renderStats(computeVinylsStats(library));
  refreshCatalogAddButtons();
  // The collection panel paints its own cards (T-V08).
  renderCollection();
}

/**
 * Handles a subscription error of the collection.
 * @param {unknown} error
 */
function handleLibraryError(error) {
  showRepositoryError(error);
}

/**
 * Milliseconds waited for the real-time snapshot of the collection
 * before it is read directly with `listVinyls` (D-V04).
 */
const LIBRARY_READY_TIMEOUT_MS = 4000;

/**
 * Reads the collection once. It is used before an add (the dedup
 * needs the complete snapshot, D-V04) and when there is no real-time
 * subscription.
 * @returns {Promise<VinylDocument[]>}
 */
async function ensureLibrarySnapshot() {
  if (libraryLoaded) return library;

  if (listVinyls) {
    try {
      const snapshot = await listVinyls();
      handleLibrary(snapshot);
      return library;
    } catch (error) {
      showRepositoryError(error);
    }
  }

  if (subscribeVinyls && libraryReadyPromise) {
    // The real-time snapshot is waited for a short while: a broken
    // subscription never blocks the add.
    await Promise.race([
      libraryReadyPromise,
      new Promise((resolve) => {
        setTimeout(resolve, LIBRARY_READY_TIMEOUT_MS);
      }),
    ]);
  }

  return library;
}

/**
 * Subscribes to the collection of the user. The notes are never read
 * here (AC-V39): they are loaded lazily by the detail dialog.
 */
function subscribeToLibrary() {
  if (subscribeVinyls) {
    try {
      // The signature of the subscription is resolved by its arity:
      // `(onData, onError)` or `(filters, onData, onError)`.
      const unsubscribe =
        subscribeVinyls.length >= 3
          ? subscribeVinyls({}, handleLibrary, handleLibraryError)
          : subscribeVinyls(handleLibrary, handleLibraryError);
      if (typeof unsubscribe === "function") cleanups.push(unsubscribe);
      return;
    } catch (error) {
      showRepositoryError(error);
      return;
    }
  }

  // Without a real-time subscription the snapshot is read once.
  void ensureLibrarySnapshot();
}

/* ------------------------------------------------------------------ */
/* Collection panel (UI-V05, ALG-V01, ALG-V02)                            */
/* ------------------------------------------------------------------ */

/** Empty state of «Mi Colección» while the snapshot is not loaded. */
const COLLECTION_LOADING_MESSAGE = "Cargando tu colección…";

/** Empty state of «Mi Colección» when the collection has no vinyls. */
const COLLECTION_NO_ITEMS_MESSAGE =
  "Tu colección está vacía. Explora el catálogo o añade un disco manualmente.";

/** Empty state of «Mi Colección» when no vinyl matches the filters. */
const COLLECTION_NO_RESULTS_MESSAGE =
  "No hay vinilos que coincidan con los filtros.";

/** Error shown when the shelves cannot be read (DB-V03). */
const SHELVES_ERROR_MESSAGE = "No se pudieron cargar tus estanterías.";

/**
 * Options of the format filter (UI-V05): «Todos», the internal format of
 * the release and «Sin especificar», derived from `VINYL_FORMAT_LABELS`
 * so that the list cannot drift from the labels map (UI-V12).
 */
const FORMAT_FILTER_OPTIONS = Object.freeze([
  Object.freeze({ value: ALL_FILTERS_VALUE, label: "Todos" }),
  ...Object.keys(VINYL_FORMAT_LABELS).map((key) =>
    Object.freeze({ value: key, label: VINYL_FORMAT_LABELS[key] })
  ),
]);

/**
 * Options of the decade filter (UI-V05, D-V08): the decades of
 * `DECADE_OPTIONS` plus the option that disables the filter.
 */
const DECADE_FILTER_OPTIONS = Object.freeze([
  Object.freeze({ value: ALL_FILTERS_VALUE, label: ALL_FILTERS_LABEL }),
  ...DECADE_OPTIONS.map((option) =>
    Object.freeze({ value: option.value, label: option.label })
  ),
]);

/**
 * Counter of the collection («1 vinilo» / «N vinilos»).
 * @param {number} count
 * @returns {string}
 */
function formatVinylCount(count) {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 1 ? "1 vinilo" : `${total} vinilos`;
}

/**
 * Fills a select with its options and keeps the current value when
 * it is still available.
 * @param {HTMLSelectElement|null} select
 * @param {Array<{value: string, label: string}>} options
 * @param {string} selected
 */
function fillSelect(select, options, selected) {
  if (!select) return;
  const list = Array.isArray(options) ? options : [];
  clearNode(select);
  for (const option of list) {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    select.appendChild(node);
  }
  const values = list.map((option) => option.value);
  select.value = values.includes(selected) ? selected : (values[0] ?? "");
}

/**
 * Options of the shelf filter (UI-V05, DB-V03): the shelves of the
 * user plus the option that disables the filter.
 * @returns {Array<{value: string, label: string}>}
 */
function shelfFilterOptions() {
  const options = [{ value: ALL_FILTERS_VALUE, label: ALL_FILTERS_LABEL }];
  for (const shelf of shelves) {
    const source = isPlainObject(shelf) ? shelf : {};
    const id = trimmedText(source.id) || trimmedText(source.collectionId);
    if (id === "") continue;
    options.push({ value: id, label: trimmedText(source.name) || id });
  }
  return options;
}

/**
 * Paints the panel of «Mi Colección»: the filtered and sorted cards,
 * the counter («1 vinilo» / «N vinilos») and the empty state
 * (UI-V05, ALG-V01, ALG-V02).
 * @returns {void}
 */
function renderCollection() {
  if (!els.collectionGrid) return;

  const filters = collectionFilters;
  const filtered = filterVinyls(library, {
    query: filters.query,
    status: filters.status,
    vinylFormat: filters.vinylFormat,
    decadeId: filters.decadeId,
    collection: filters.collection,
  });
  const sorted = sortVinyls(filtered, filters.sort);

  setText(els.collectionCount, formatVinylCount(sorted.length));
  setMessage(els.collectionError, "");

  if (sorted.length === 0) {
    clearCards(els.collectionGrid);
    setVisible(els.collectionGrid, false);
    if (!libraryLoaded) {
      setMessage(els.collectionEmpty, COLLECTION_LOADING_MESSAGE);
    } else if (library.length === 0) {
      setMessage(els.collectionEmpty, COLLECTION_NO_ITEMS_MESSAGE);
    } else {
      setMessage(els.collectionEmpty, COLLECTION_NO_RESULTS_MESSAGE);
    }
    return;
  }

  setMessage(els.collectionEmpty, "");
  clearCards(els.collectionGrid);
  for (const item of sorted) {
    const card = createVinylCard(item, "collection");
    if (card) els.collectionGrid.appendChild(card);
  }
  setVisible(els.collectionGrid, true);
}

/**
 * Reads the collection and paints it. The guard token is bumped, so
 * a stale answer never paints over a newer render (UI-V05).
 * @returns {Promise<void>}
 */
async function loadCollection() {
  const token = ++collectionToken;
  try {
    await ensureLibrarySnapshot();
    if (token !== collectionToken) return;
    renderCollection();
  } catch (error) {
    if (token !== collectionToken) return;
    showRepositoryError(error);
    setVisible(els.collectionGrid, false);
    setMessage(els.collectionEmpty, "");
  }
}

/**
 * Stores the shelves of the user and refills the shelf filter.
 * @param {Array<{id?: string, collectionId?: string, name?: string}>} collections
 */
function handleShelves(collections) {
  shelves = Array.isArray(collections) ? collections : [];
  fillSelect(
    els.collectionCollection,
    shelfFilterOptions(),
    collectionFilters.collection
  );
  renderCollection();
}

/**
 * Shows the error of the shelves in Spanish (DB-V03).
 * @param {unknown} error
 */
function handleShelvesError(error) {
  setMessage(els.collectionError, SHELVES_ERROR_MESSAGE);
}

/**
 * Reads the shelves once (used when there is no subscription).
 * @returns {Promise<void>}
 */
async function loadShelves() {
  const token = ++shelvesToken;
  if (!listCollections) return;
  try {
    const collections = await listCollections();
    if (token !== shelvesToken) return;
    handleShelves(collections);
  } catch (error) {
    if (token !== shelvesToken) return;
    handleShelvesError(error);
  }
}

/**
 * Subscribes to the shelves of the user (DB-V03, UI-V05).
 */
function subscribeToShelves() {
  if (subscribeCollections) {
    try {
      const unsubscribe = subscribeCollections(handleShelves, handleShelvesError);
      if (typeof unsubscribe === "function") cleanups.push(unsubscribe);
      return;
    } catch (error) {
      handleShelvesError(error);
      return;
    }
  }

  // Without a real-time subscription the shelves are read once.
  void loadShelves();
}

/**
 * Resets every filter and the order of «Mi Colección» to their
 * default values (UI-V05).
 */
function clearCollectionFilters() {
  collectionFilters = { ...DEFAULT_COLLECTION_FILTERS };
  if (debouncedCollectionSearch) debouncedCollectionSearch.cancel();
  if (els.collectionSearch) els.collectionSearch.value = "";
  fillSelect(els.collectionStatus, STATUS_FILTER_OPTIONS, collectionFilters.status);
  fillSelect(els.collectionFormat, FORMAT_FILTER_OPTIONS, collectionFilters.vinylFormat);
  fillSelect(els.collectionDecade, DECADE_FILTER_OPTIONS, collectionFilters.decadeId);
  fillSelect(
    els.collectionCollection,
    shelfFilterOptions(),
    collectionFilters.collection
  );
  fillSelect(els.collectionSort, SORT_OPTIONS, collectionFilters.sort);
  renderCollection();
}

/**
 * Wires the controls of «Mi Colección»: the instant search (300 ms
 * debounce), the combinable filters (state, format, decade and
 * shelf), the «Limpiar filtros» button and the seven sort keys
 * (UI-V05, ALG-V02).
 */
function setupCollectionControls() {
  // Instant search (UI-V05, ALG-V07): 300 ms of debounce, so a fast
  // typing never repaints the grid on every keystroke.
  debouncedCollectionSearch = debounce((value) => {
    collectionFilters.query = trimmedText(value);
    renderCollection();
  }, COLLECTION_DEBOUNCE_MS);

  if (els.collectionSearch) {
    on(els.collectionSearch, "input", (event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      debouncedCollectionSearch(controlValue(target));
    });
  }

  // Status filter: «Todos», the four states and «Favoritos».
  fillSelect(els.collectionStatus, STATUS_FILTER_OPTIONS, collectionFilters.status);
  on(els.collectionStatus, "change", () => {
    collectionFilters.status = controlValue(els.collectionStatus);
    renderCollection();
  });

  // Format filter.
  fillSelect(els.collectionFormat, FORMAT_FILTER_OPTIONS, collectionFilters.vinylFormat);
  on(els.collectionFormat, "change", () => {
    collectionFilters.vinylFormat = controlValue(els.collectionFormat);
    renderCollection();
  });

  // Decade filter.
  fillSelect(els.collectionDecade, DECADE_FILTER_OPTIONS, collectionFilters.decadeId);
  on(els.collectionDecade, "change", () => {
    collectionFilters.decadeId = controlValue(els.collectionDecade);
    renderCollection();
  });

  // Shelf filter (DB-V03): the shelves of the user.
  fillSelect(
    els.collectionCollection,
    shelfFilterOptions(),
    collectionFilters.collection
  );
  on(els.collectionCollection, "change", () => {
    collectionFilters.collection = controlValue(els.collectionCollection);
    renderCollection();
  });

  // Sort keys (ALG-V02): «Fecha de añadido» is the default.
  fillSelect(els.collectionSort, SORT_OPTIONS, collectionFilters.sort);
  on(els.collectionSort, "change", () => {
    collectionFilters.sort = controlValue(els.collectionSort);
    renderCollection();
  });

  // «Limpiar filtros» (UI-V05).
  on(els.collectionClear, "click", () => {
    clearCollectionFilters();
  });

  setMessage(els.collectionError, "");
  setMessage(els.collectionEmpty, "");

  subscribeToShelves();
}

/* ------------------------------------------------------------------ */
/* Detail dialog (UI-V06, ALG-V04, ALG-V06, ALG-V12, T-V09)              */
/* ------------------------------------------------------------------ */

/**
 * Element that opened the detail dialog: the focus returns to it when
 * the dialog closes (UI-V13, AC-V34).
 * @type {HTMLElement|null}
 */
let detailTrigger = null;

/**
 * Formats a number with the Spanish decimal comma («7,5»).
 * @param {number|null} value
 * @returns {string}
 */
function formatDecimalEs(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return String(value).replace(".", ",");
}

/**
 * Local date of today in the `YYYY-MM-DD` format (AC-V11).
 * @returns {string}
 */
function todayLocalDate() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Label of a map of labels ("" when the key does not exist).
 * @param {Record<string, string>} map
 * @param {string} key
 * @returns {string}
 */
function labelOf(map, key) {
  if (!isPlainObject(map) || typeof key !== "string" || key === "") return "";
  if (!Object.prototype.hasOwnProperty.call(map, key)) return "";
  const label = map[key];
  return typeof label === "string" ? label : "";
}

/**
 * Writes the value of a control. The value of a select is only kept
 * when its option exists.
 * @param {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} control
 * @param {string} value
 * @returns {void}
 */
function setControlValue(control, value) {
  if (!control) return;
  const text = typeof value === "string" ? value : "";
  if (control.tagName === "SELECT") {
    const options = Array.from(control.options || []);
    const exists = options.some((option) => option.value === text);
    control.value = exists ? text : "";
    return;
  }
  control.value = text;
}

/**
 * Label of the revolutions of the release (UI-V06).
 * @param {unknown} rpm
 * @returns {string}
 */
function rpmLabel(rpm) {
  if (rpm === 33) return "33⅓ rpm";
  if (rpm === 45) return "45 rpm";
  if (rpm === 78) return "78 rpm";
  return "";
}

/**
 * Creates (once) the error and the notice nodes of the detail dialog.
 * The stable ids of `index.html` are never invented here: the nodes
 * are found by their `data-vinyl-role`.
 * @returns {void}
 */
function ensureDetailMessageNodes() {
  if (!els.detailDialog) return;

  let error = els.detailDialog.querySelector(
    '[data-vinyl-role="detail-error"]'
  );
  let notice = els.detailDialog.querySelector(
    '[data-vinyl-role="detail-notice"]'
  );

  const host =
    els.detailDialog.querySelector(".vinyl-detail__body") || els.detailDialog;

  if (!error) {
    error = document.createElement("p");
    error.className = "vinyls-message vinyls-message--error";
    error.setAttribute("role", "alert");
    error.setAttribute("data-vinyl-role", "detail-error");
    error.hidden = true;
    host.insertBefore(error, host.firstChild);
  }
  if (!notice) {
    notice = document.createElement("p");
    notice.className = "vinyls-message vinyls-message--status";
    notice.setAttribute("role", "status");
    notice.setAttribute("data-vinyl-role", "detail-notice");
    notice.hidden = true;
    host.insertBefore(notice, error.nextSibling);
  }

  els.detailError = error;
  els.detailNotice = notice;
}

/**
 * Writes the error of the detail (`role="alert"`).
 * @param {string} message
 * @returns {void}
 */
function showDetailError(message) {
  ensureDetailMessageNodes();
  setMessage(els.detailError, message);
}

/**
 * Writes the notice of the detail (`role="status"`).
 * @param {string} message
 * @returns {void}
 */
function showDetailNotice(message) {
  ensureDetailMessageNodes();
  setMessage(els.detailNotice, message);
}

/**
 * Paints the skeleton of the detail while its data is loaded (AC-V04).
 * @returns {void}
 */
function renderDetailSkeleton() {
  setText(els.detailTitle, DETAIL_LOADING_TITLE);
  setText(els.detailArtist, "");
  setText(els.detailYear, "");
  setVisible(els.detailCover, false);
  setText(els.detailLabel, "");
  setVisible(els.detailLabel, false);
  setText(els.detailFormat, "");
  setVisible(els.detailFormat, false);
  setText(els.detailCountry, "");
  setVisible(els.detailCountry, false);
  setText(els.detailBarcode, "");
  setVisible(els.detailBarcode, false);
  setText(els.detailGenres, "");
  setVisible(els.detailGenres, false);
  setVisible(els.detailCatalogLink, false);
}

/**
 * Paints the error state of the detail (AC-V04): the data of the
 * release are not available and the user is told in Spanish.
 * @returns {void}
 */
function renderDetailErrorState() {
  renderDetailSkeleton();
  setText(els.detailTitle, EMPTY_VALUE);
  showDetailError(DETAIL_LOAD_ERROR_MESSAGE);
}

/**
 * Paints the catalog metadata of the detail (UI-V06, AC-V04). A missing
 * value never paints `null`, `undefined` nor a broken placeholder.
 * @param {Record<string, unknown>} vinyl
 * @returns {void}
 */
function renderDetailMetadata(vinyl) {
  const source = isPlainObject(vinyl) ? vinyl : {};

  const title = trimmedText(source.title);
  const artist = trimmedText(source.artist);
  const releaseYear =
    typeof source.releaseYear === "number" && Number.isFinite(source.releaseYear)
      ? String(source.releaseYear)
      : "";

  setText(els.detailTitle, title === "" ? EMPTY_VALUE : title);
  setText(els.detailArtist, artist);
  setText(els.detailYear, releaseYear);

  // Cover (AC-V05): the CSS placeholder replaces the missing one and a
  // broken cover never shows a broken icon.
  const cover = trimmedText(source.coverDataUrl) || trimmedText(source.coverUrl);
  if (els.detailCover) {
    if (cover !== "") {
      els.detailCover.setAttribute("src", cover);
      els.detailCover.setAttribute(
        "alt",
        title === "" ? "Portada del vinilo" : `Portada de ${title}`
      );
      els.detailCover.removeAttribute("data-missing");
    } else {
      els.detailCover.removeAttribute("src");
      els.detailCover.setAttribute("alt", "");
      els.detailCover.setAttribute("data-missing", "true");
    }
    setVisible(els.detailCover, cover !== "");
  }

  // «Sello: … · Cat. nº: …» is hidden when both are `null` (UI-V06).
  const label = trimmedText(source.label);
  const catalogNumber = trimmedText(source.catalogNumber);
  const labelParts = [];
  if (label !== "") labelParts.push(`Sello: ${label}`);
  if (catalogNumber !== "") labelParts.push(`Cat. nº: ${catalogNumber}`);
  setText(els.detailLabel, labelParts.join(" · "));
  setVisible(els.detailLabel, labelParts.length > 0);

  // «LP · 33⅓ rpm» is hidden when there is no format (UI-V06).
  const formatValue =
    typeof source.vinylFormat === "string" ? source.vinylFormat : "";
  const formatParts = [];
  const formatText = labelOf(VINYL_FORMAT_LABELS, formatValue);
  if (formatText !== "") formatParts.push(formatText);
  const rpmText = rpmLabel(source.rpm);
  if (rpmText !== "") formatParts.push(rpmText);
  setText(els.detailFormat, formatParts.join(" · "));
  setVisible(els.detailFormat, formatParts.length > 0);

  const country = trimmedText(source.country);
  setText(els.detailCountry, country);
  setVisible(els.detailCountry, country !== "");

  const barcode = trimmedText(source.barcode);
  setText(els.detailBarcode, barcode === "" ? "" : `Código de barras: ${barcode}`);
  setVisible(els.detailBarcode, barcode !== "");

  const genres = Array.isArray(source.genres)
    ? source.genres.filter(
        (genre) => typeof genre === "string" && genre.trim() !== ""
      )
    : [];
  setText(els.detailGenres, genres.join(", "));
  setVisible(els.detailGenres, genres.length > 0);

  // The catalog link only exists with a `catalogUrl` (AC-V04).
  const catalogUrl = trimmedText(source.catalogUrl);
  if (els.detailCatalogLink) {
    if (catalogUrl === "") {
      els.detailCatalogLink.removeAttribute("href");
      setVisible(els.detailCatalogLink, false);
    } else {
      els.detailCatalogLink.setAttribute("href", catalogUrl);
      els.detailCatalogLink.setAttribute("target", "_blank");
      els.detailCatalogLink.setAttribute("rel", "noopener noreferrer");
      const isDiscogs = trimmedText(source.discogsReleaseId) !== "";
      setText(
        els.detailCatalogLink,
        isDiscogs
          ? DETAIL_CATALOG_LINK_DISCOGS
          : DETAIL_CATALOG_LINK_MUSICBRAINZ
      );
      setVisible(els.detailCatalogLink, true);
    }
  }
}

/**
 * Paints the checkboxes of the shelves of the detail (UI-V06, DB-V03).
 * @param {Record<string, unknown>} vinyl
 * @returns {void}
 */
function renderDetailCollections(vinyl) {
  const container = els.detailCollections;
  if (!container) return;

  clearNode(container);

  const source = isPlainObject(vinyl) ? vinyl : {};
  const assigned = Array.isArray(source.collectionIds)
    ? source.collectionIds.filter((id) => typeof id === "string")
    : [];

  if (shelves.length === 0) {
    container.appendChild(
      createTextElement("p", DETAIL_NO_COLLECTIONS_MESSAGE, "vinyls-empty")
    );
    return;
  }

  for (const shelf of shelves) {
    const item = isPlainObject(shelf) ? shelf : {};
    const id = trimmedText(item.id) || trimmedText(item.collectionId);
    if (id === "") continue;

    const wrapper = document.createElement("label");
    wrapper.className = "vinyls-field";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = id;
    input.checked = assigned.includes(id);
    input.id = `vinyl-detail-collection-${id.replace(/[^A-Za-z0-9_-]+/g, "-")}`;
    input.setAttribute("data-vinyl-role", "detail-collection");

    wrapper.appendChild(input);
    wrapper.appendChild(createTextElement("span", trimmedText(item.name) || id));
    container.appendChild(wrapper);
  }
}

/**
 * Writes the favorite state of the button of the detail (AC-V18).
 * @param {boolean} isFavorite
 * @returns {void}
 */
function applyDetailFavorite(isFavorite) {
  if (!els.detailFavorite) return;
  els.detailFavorite.setAttribute("aria-pressed", isFavorite ? "true" : "false");
  setText(
    favoriteLabelElement(els.detailFavorite),
    isFavorite ? DETAIL_UNFAVORITE_LABEL : DETAIL_FAVORITE_LABEL
  );
}

/**
 * Paints the tracking and the inventory block (UI-V06, AC-V13).
 * @param {Record<string, unknown>} vinyl
 * @returns {void}
 */
function renderDetailTracking(vinyl) {
  const source = isPlainObject(vinyl) ? vinyl : {};

  const status =
    typeof source.ownershipStatus === "string" ? source.ownershipStatus : "owned";
  setControlValue(
    els.detailStatus,
    labelOf(OWNERSHIP_LABELS, status) !== "" ? status : "owned"
  );

  applyDetailFavorite(source.isFavorite === true);

  setControlValue(
    els.detailConditionMedia,
    labelOf(CONDITION_LABELS, source.conditionMedia ?? "") !== ""
      ? String(source.conditionMedia)
      : ""
  );
  setControlValue(
    els.detailConditionSleeve,
    labelOf(CONDITION_LABELS, source.conditionSleeve ?? "") !== ""
      ? String(source.conditionSleeve)
      : ""
  );

  setControlValue(
    els.detailAcquired,
    typeof source.acquiredAt === "string" ? source.acquiredAt : ""
  );
  setControlValue(
    els.detailPrice,
    formatDecimalEs(
      typeof source.purchasePrice === "number" ? source.purchasePrice : null
    )
  );
  setControlValue(
    els.detailCurrency,
    typeof source.currency === "string" && source.currency !== ""
      ? source.currency
      : "EUR"
  );
  setControlValue(
    els.detailEstimated,
    formatDecimalEs(
      typeof source.estimatedValue === "number" ? source.estimatedValue : null
    )
  );
  setControlValue(
    els.detailUserRating,
    formatDecimalEs(typeof source.userRating === "number" ? source.userRating : null)
  );
  setControlValue(
    els.detailReview,
    typeof source.userReview === "string" ? source.userReview : ""
  );
  setControlValue(
    els.detailTags,
    Array.isArray(source.tags)
      ? source.tags.filter((tag) => typeof tag === "string").join(", ")
      : ""
  );

  renderDetailCollections(source);

  captureDetailBaseline();
  clearDetailDirty();
}

/**
 * Serializes the fields of the «Guardar» block (ALG-V12, AC-V35).
 * @returns {string}
 */
function detailBaselineSnapshot() {
  return JSON.stringify({
    acquiredAt: controlValue(els.detailAcquired),
    purchasePrice: controlValue(els.detailPrice),
    currency: controlValue(els.detailCurrency),
    estimatedValue: controlValue(els.detailEstimated),
    userRating: controlValue(els.detailUserRating),
    userReview: controlValue(els.detailReview),
    tags: controlValue(els.detailTags),
  });
}

/**
 * Stores the current values of the «Guardar» block as the baseline.
 * @returns {void}
 */
function captureDetailBaseline() {
  detail.baseline = detailBaselineSnapshot();
}

/**
 * Updates one field of the baseline: the repository already wrote it,
 * so it is not a pending change.
 * @param {string} key
 * @param {string} value
 * @returns {void}
 */
function updateDetailBaselineField(key, value) {
  let state = {};
  try {
    const parsed = JSON.parse(detail.baseline || "{}");
    if (isPlainObject(parsed)) state = parsed;
  } catch (error) {
    state = {};
  }
  state[key] = value;
  detail.baseline = JSON.stringify(state);
}

/**
 * Marks the pending changes of the «Guardar» block (AC-V15, AC-V35).
 * @returns {void}
 */
function markDetailDirty() {
  if (detail.baseline === "") return;
  const dirty = detailBaselineSnapshot() !== detail.baseline;
  detail.dirty = dirty;
  setText(els.detailDirtyWarning, DETAIL_DIRTY_MESSAGE);
  setVisible(els.detailDirtyWarning, dirty);
}

/**
 * Clears the pending changes of the «Guardar» block (AC-V35).
 * @returns {void}
 */
function clearDetailDirty() {
  detail.dirty = false;
  setText(els.detailDirtyWarning, DETAIL_DIRTY_MESSAGE);
  setVisible(els.detailDirtyWarning, false);
}

/**
 * Enables or disables the tracking and the inventory block.
 * @param {boolean} enabled
 * @returns {void}
 */
function setDetailTrackingEnabled(enabled) {
  const controls = [
    els.detailStatus,
    els.detailFavorite,
    els.detailConditionMedia,
    els.detailConditionSleeve,
    els.detailAcquired,
    els.detailPrice,
    els.detailCurrency,
    els.detailEstimated,
    els.detailUserRating,
    els.detailReview,
    els.detailTags,
    els.detailSave,
    els.detailRefresh,
    els.detailEdit,
    els.detailDelete,
  ];
  for (const control of controls) {
    if (control) control.disabled = !enabled;
  }
  if (els.detailCollections) {
    const inputs = els.detailCollections.querySelectorAll(
      'input[type="checkbox"]'
    );
    for (const input of inputs) input.disabled = !enabled;
  }
}

/**
 * Asks the user for a confirmation. When the browser has no
 * `window.confirm` the action follows the given fallback.
 * @param {string} message
 * @param {boolean} fallback
 * @returns {boolean}
 */
function confirmAction(message, fallback) {
  try {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      return window.confirm(message) === true;
    }
  } catch (error) {
    return fallback;
  }
  return fallback;
}

/**
 * Opens the modal dialog of the detail (UI-V06).
 * @returns {void}
 */
function openDetailDialog() {
  if (!els.detailDialog) return;
  if (typeof els.detailDialog.showModal === "function") {
    if (!els.detailDialog.open) els.detailDialog.showModal();
  }
}

/**
 * Returns the focus to the element that opened the detail (UI-V13).
 * @returns {void}
 */
function restoreDetailFocus() {
  const trigger = detailTrigger;
  detailTrigger = null;
  if (!trigger || typeof trigger.focus !== "function") return;
  if (trigger.isConnected === false) return;
  trigger.focus();
}

/**
 * Gives the focus to the first control of the detail (UI-V13, AC-V34).
 * @returns {void}
 */
function focusDetail() {
  const status = els.detailStatus;
  if (status && status.disabled !== true && typeof status.focus === "function") {
    status.focus();
    return;
  }
  const title = els.detailTitle;
  if (title && typeof title.focus === "function") title.focus();
}

/**
 * Closes the dialog of the detail (UI-V06).
 * @returns {void}
 */
function closeDetailDialog() {
  detail = createDetailState();
  detailLoadToken += 1;
  if (
    els.detailDialog &&
    typeof els.detailDialog.close === "function" &&
    els.detailDialog.open
  ) {
    els.detailDialog.close();
  }
  restoreDetailFocus();
}

/**
 * Handles a close attempt of the detail (AC-V35): with pending changes
 * the warning is shown and the data is kept until the user confirms.
 * @returns {void}
 */
function requestCloseDetail() {
  if (detail.dirty) {
    setText(els.detailDirtyWarning, DETAIL_DIRTY_MESSAGE);
    setVisible(els.detailDirtyWarning, true);
    if (!confirmAction(DETAIL_DISCARD_CONFIRM_MESSAGE, false)) return;
    showDetailNotice(DETAIL_DISCARD_MESSAGE);
  }
  closeDetailDialog();
}

/**
 * Opens the detail dialog of a vinyl and loads its data (UI-V06,
 * ALG-V06). The skeleton is painted first and a failure shows the
 * Spanish error state, so a missing release never breaks the dialog.
 * @param {string} vinylId
 * @param {Record<string, unknown>|null} source
 * @param {HTMLElement|null} trigger
 * @returns {Promise<void>}
 */
async function openDetail(vinylId, source, trigger) {
  const token = ++detailLoadToken;
  const id = trimmedText(vinylId);

  detail = createDetailState();
  detail.docId = id;
  detail.source = isPlainObject(source) ? source : null;
  detail.trigger = trigger || null;
  detailTrigger = trigger || null;

  ensureDetailMessageNodes();
  showDetailError("");
  showDetailNotice("");
  renderDetailSkeleton();
  setDetailTrackingEnabled(false);
  openDetailDialog();

  if (id === "") {
    // A release of the catalog that is not in the collection yet: only
    // the metadata of the release is shown.
    renderDetailMetadata(detail.source || {});
    renderDetailTracking({});
    setDetailTrackingEnabled(false);
    showDetailNotice(DETAIL_NOT_IN_COLLECTION_MESSAGE);
    focusDetail();
    return;
  }

  let result = null;
  try {
    if (ensureDetailCached) {
      result = await ensureDetailCached(id);
    } else if (getVinyl) {
      const vinyl = await getVinyl(id);
      result = vinyl ? { vinyl, fromCache: true, refreshed: false } : null;
    }
  } catch (error) {
    result = null;
  }

  if (token !== detailLoadToken) return;

  const vinyl = result && isPlainObject(result.vinyl) ? result.vinyl : null;
  if (!vinyl) {
    renderDetailErrorState();
    focusDetail();
    return;
  }

  detail.vinyl = vinyl;
  renderDetailMetadata(vinyl);
  renderDetailTracking(vinyl);
  setDetailTrackingEnabled(true);

  if (result && typeof result.notice === "string" && result.notice !== "") {
    showDetailNotice(result.notice);
  }

  focusDetail();
}

/**
 * Opens the detail dialog of a vinyl (UI-V06).
 * @param {VinylCatalogItem|VinylDocument} item
 * @param {HTMLElement|null} trigger
 * @returns {void}
 */
function openVinylDetail(item, trigger) {
  const source = isPlainObject(item) ? item : {};
  void openDetail(trimmedText(source.id), source, trigger || null);
}

/**
 * Writes the ownership status of the detail (ALG-V12, AC-V11, AC-V15).
 * The repository owns the idempotent `acquiredAt` rule.
 * @returns {Promise<void>}
 */
async function handleDetailStatusChange() {
  if (!setOwnershipStatus) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }
  const id = detail.docId;
  if (id === "") return;

  const status = controlValue(els.detailStatus);
  if (status === "") return;

  try {
    await setOwnershipStatus(id, status);
    if (detail.vinyl) detail.vinyl.ownershipStatus = status;
    // A vinyl that enters the collection is acquired today (AC-V11):
    // the repository already stored it, so it is not a pending change.
    if (status === "owned" && controlValue(els.detailAcquired) === "") {
      const today = todayLocalDate();
      setControlValue(els.detailAcquired, today);
      if (detail.vinyl) detail.vinyl.acquiredAt = today;
      updateDetailBaselineField("acquiredAt", today);
    }
    showDetailError("");
  } catch (error) {
    showDetailError(DETAIL_WRITE_ERROR_MESSAGE);
  }
}

/**
 * Writes the favorite of the detail (AC-V18): the write is immediate.
 * @returns {Promise<void>}
 */
async function handleDetailFavoriteToggle() {
  if (!setFavorite) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }
  const id = detail.docId;
  if (id === "") return;

  const next = !(detail.vinyl && detail.vinyl.isFavorite === true);
  try {
    await setFavorite(id, next);
    if (detail.vinyl) detail.vinyl.isFavorite = next;
    applyDetailFavorite(next);
    showDetailError("");
  } catch (error) {
    showDetailError(DETAIL_WRITE_ERROR_MESSAGE);
  }
}

/**
 * Writes a Goldmine condition of the detail (AC-V13, AC-V15): the
 * write is immediate.
 * @param {"media"|"sleeve"} kind
 * @returns {Promise<void>}
 */
async function handleDetailConditionChange(kind) {
  const id = detail.docId;
  if (id === "") return;

  const writer = kind === "sleeve" ? setConditionSleeve : setConditionMedia;
  if (!writer) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }

  const control =
    kind === "sleeve" ? els.detailConditionSleeve : els.detailConditionMedia;
  const value = controlValue(control);

  // The generic writer needs the kind of the condition (ALG-V12).
  const generic = vinylsRepository.setCondition;
  const isGeneric = typeof generic === "function" && writer === generic;

  try {
    if (isGeneric) {
      await generic(id, kind === "sleeve" ? "sleeve" : "media", value);
    } else {
      await writer(id, value);
    }
    if (detail.vinyl) {
      if (kind === "sleeve") detail.vinyl.conditionSleeve = value;
      else detail.vinyl.conditionMedia = value;
    }
    showDetailError("");
  } catch (error) {
    showDetailError(DETAIL_WRITE_ERROR_MESSAGE);
  }
}

/**
 * Writes the shelf of a vinyl of the detail (ALG-V09, AC-V23): the
 * write is immediate.
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleDetailCollectionChange(event) {
  if (!toggleVinylCollection) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }
  const id = detail.docId;
  if (id === "") return;

  const target = event && event.target ? event.target : null;
  if (!target || target.type !== "checkbox") return;

  const collectionId = trimmedText(target.value);
  if (collectionId === "") return;

  target.disabled = true;
  try {
    await toggleVinylCollection(id, collectionId);
    if (detail.vinyl) {
      const current = Array.isArray(detail.vinyl.collectionIds)
        ? detail.vinyl.collectionIds.filter((item) => typeof item === "string")
        : [];
      detail.vinyl.collectionIds = target.checked
        ? [...new Set([...current, collectionId])]
        : current.filter((item) => item !== collectionId);
    }
    showDetailError("");
  } catch (error) {
    target.checked = !target.checked;
    showDetailError(DETAIL_WRITE_ERROR_MESSAGE);
  } finally {
    target.disabled = false;
  }
}

/**
 * Saves the «Guardar» block of the detail (ALG-V12, AC-V12, AC-V16,
 * AC-V17). The price and the rating are parsed with the pure parsers
 * of ALG-V04 and an invalid value never reaches Firestore.
 * @returns {Promise<void>}
 */
async function handleDetailSave() {
  if (!updatePersonal) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }
  const id = detail.docId;
  if (id === "") return;

  let purchasePrice = null;
  let estimatedValue = null;
  try {
    purchasePrice = parsePrice(controlValue(els.detailPrice));
    estimatedValue = parsePrice(controlValue(els.detailEstimated));
  } catch (error) {
    showDetailError(DETAIL_PRICE_ERROR_MESSAGE);
    return;
  }

  let userRating = null;
  try {
    userRating = parseUserRating(controlValue(els.detailUserRating));
  } catch (error) {
    showDetailError(DETAIL_RATING_ERROR_MESSAGE);
    return;
  }

  const fields = {
    acquiredAt: controlValue(els.detailAcquired) || null,
    purchasePrice,
    currency: controlValue(els.detailCurrency) || "EUR",
    estimatedValue,
    userRating,
    userReview: trimmedText(controlValue(els.detailReview)) || null,
    tags: splitList(controlValue(els.detailTags)),
  };

  try {
    await updatePersonal(id, fields);
    if (detail.vinyl) {
      detail.vinyl.acquiredAt = fields.acquiredAt;
      detail.vinyl.purchasePrice = fields.purchasePrice;
      detail.vinyl.currency = fields.currency;
      detail.vinyl.estimatedValue = fields.estimatedValue;
      detail.vinyl.userRating = fields.userRating;
      detail.vinyl.userReview = fields.userReview;
      detail.vinyl.tags = fields.tags;
    }
    captureDetailBaseline();
    clearDetailDirty();
    showDetailError("");
    showDetailNotice(DETAIL_SAVE_SUCCESS_MESSAGE);
  } catch (error) {
    showDetailError(DETAIL_WRITE_ERROR_MESSAGE);
  }
}

/**
 * Forces the reload of the metadata of the detail (ALG-V06, AC-V32).
 * The pending changes of the «Guardar» block are never lost.
 * @returns {Promise<void>}
 */
async function handleDetailRefresh() {
  if (!ensureDetailCached) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }
  const id = detail.docId;
  if (id === "") return;

  try {
    const result = await ensureDetailCached(id, { force: true });
    const vinyl = result && isPlainObject(result.vinyl) ? result.vinyl : null;
    if (!vinyl) {
      showDetailError(DETAIL_REFRESH_ERROR_MESSAGE);
      return;
    }
    detail.vinyl = vinyl;
    renderDetailMetadata(vinyl);
    if (typeof result.notice === "string" && result.notice !== "") {
      showDetailNotice(result.notice);
    } else if (result.refreshed === true) {
      showDetailNotice(DETAIL_REFRESH_SUCCESS_MESSAGE);
    } else {
      showDetailNotice(DETAIL_REFRESH_EMPTY_MESSAGE);
    }
    showDetailError("");
  } catch (error) {
    showDetailError(DETAIL_REFRESH_ERROR_MESSAGE);
  }
}

/**
 * Fills the editor with the metadata of the vinyl (UI-V11).
 * @param {Record<string, unknown>} vinyl
 * @returns {void}
 */
function fillEditorFields(vinyl) {
  const source = isPlainObject(vinyl) ? vinyl : {};
  setControlValue(els.editArtist, trimmedText(source.artist));
  setControlValue(els.editTitle, trimmedText(source.title));
  setControlValue(
    els.editYear,
    typeof source.releaseYear === "number" && Number.isFinite(source.releaseYear)
      ? String(source.releaseYear)
      : ""
  );
  setControlValue(els.editLabel, trimmedText(source.label));
  setControlValue(els.editCatno, trimmedText(source.catalogNumber));
  setControlValue(els.editBarcode, trimmedText(source.barcode));
  setControlValue(
    els.editFormat,
    typeof source.vinylFormat === "string" ? source.vinylFormat : ""
  );
  setControlValue(
    els.editRpm,
    typeof source.rpm === "number" && Number.isFinite(source.rpm)
      ? String(source.rpm)
      : ""
  );
  setControlValue(els.editCountry, trimmedText(source.country));
  setControlValue(
    els.editGenres,
    Array.isArray(source.genres)
      ? source.genres.filter((genre) => typeof genre === "string").join(", ")
      : ""
  );
  setControlValue(els.editCoverUrl, trimmedText(source.coverUrl));
}

/**
 * Opens the editor with the metadata of the vinyl of the detail
 * (UI-V11). The save of the editor calls `updateVinyl`.
 * @returns {void}
 */
function handleDetailEdit() {
  const id = detail.docId;
  if (id === "") return;
  editingVinylId = id;
  openManualEditor();
  fillEditorFields(detail.vinyl || {});
}

/**
 * Saves the edition of a vinyl opened from the detail (UI-V11).
 * @returns {Promise<void>}
 */
async function handleEditSubmit() {
  if (!updateVinyl) {
    setMessage(els.editError, REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }

  const id = editingVinylId;
  const artist = trimmedText(controlValue(els.editArtist));
  const title = trimmedText(controlValue(els.editTitle));

  if (artist === "") {
    setMessage(els.editError, MANUAL_ARTIST_ERROR_MESSAGE);
    if (els.editArtist && typeof els.editArtist.focus === "function") {
      els.editArtist.focus();
    }
    return;
  }
  if (title === "") {
    setMessage(els.editError, MANUAL_TITLE_ERROR_MESSAGE);
    if (els.editTitle && typeof els.editTitle.focus === "function") {
      els.editTitle.focus();
    }
    return;
  }

  let payload;
  try {
    payload = buildManualPayload();
  } catch (error) {
    const message =
      isPlainObject(error) && typeof error.message === "string"
        ? error.message
        : MANUAL_ERROR_MESSAGE;
    setMessage(els.editError, message);
    return;
  }

  setMessage(els.editError, "");

  try {
    await updateVinyl(id, payload);
    closeManualEditor();
    resetManualForm();
    showStatusNotice(MANUAL_SUCCESS_MESSAGE);
    await refreshDetailMetadata(id);
  } catch (error) {
    const message =
      isPlainObject(error) && typeof error.message === "string"
        ? error.message
        : MANUAL_ERROR_MESSAGE;
    setMessage(els.editError, message);
  }
}

/**
 * Reads the vinyl again and repaints its metadata in the detail.
 * @param {string} vinylId
 * @returns {Promise<void>}
 */
async function refreshDetailMetadata(vinylId) {
  if (!getVinyl || vinylId === "" || detail.docId !== vinylId) return;
  try {
    const vinyl = await getVinyl(vinylId);
    if (!vinyl || detail.docId !== vinylId) return;
    detail.vinyl = vinyl;
    renderDetailMetadata(vinyl);
  } catch (error) {
    // The metadata is read again the next time the dialog opens.
  }
}

/**
 * Deletes the vinyl of the detail (UI-V06) after the confirmation.
 * @returns {Promise<void>}
 */
async function handleDetailDelete() {
  if (!deleteVinyl) {
    showDetailError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }
  const id = detail.docId;
  if (id === "") return;

  if (!confirmAction(DETAIL_DELETE_CONFIRM_MESSAGE, false)) return;

  try {
    await deleteVinyl(id);
    closeDetailDialog();
    showStatusNotice(DETAIL_DELETE_SUCCESS_MESSAGE);
  } catch (error) {
    showDetailError(DETAIL_WRITE_ERROR_MESSAGE);
  }
}

/**
 * Wires the listeners of the detail dialog (UI-V06, UI-V13). Every
 * listener is registered once per mount and removed by `unmountVinyls`.
 * @returns {void}
 */
function setupDetail() {
  ensureDetailMessageNodes();

  // The Goldmine options of the block (AC-V13): «Sin especificar» is
  // always the first one.
  const conditionOptions = CONDITION_OPTIONS.slice().sort((a, b) => {
    if (a.value === "") return -1;
    if (b.value === "") return 1;
    return 0;
  });
  fillSelect(els.detailConditionMedia, conditionOptions, "");
  fillSelect(els.detailConditionSleeve, conditionOptions, "");

  if (els.detailStatus) {
    on(els.detailStatus, "change", () => {
      void handleDetailStatusChange();
    });
  }
  if (els.detailFavorite) {
    on(els.detailFavorite, "click", () => {
      void handleDetailFavoriteToggle();
    });
  }
  if (els.detailConditionMedia) {
    on(els.detailConditionMedia, "change", () => {
      void handleDetailConditionChange("media");
    });
  }
  if (els.detailConditionSleeve) {
    on(els.detailConditionSleeve, "change", () => {
      void handleDetailConditionChange("sleeve");
    });
  }
  if (els.detailCollections) {
    on(els.detailCollections, "change", (event) => {
      void handleDetailCollectionChange(event);
    });
  }

  // The fields of the «Guardar» block mark the pending changes
  // (AC-V15, AC-V35).
  const pendingControls = [
    els.detailAcquired,
    els.detailPrice,
    els.detailCurrency,
    els.detailEstimated,
    els.detailUserRating,
    els.detailReview,
    els.detailTags,
  ];
  for (const control of pendingControls) {
    if (!control) continue;
    on(control, "input", () => markDetailDirty());
    on(control, "change", () => markDetailDirty());
  }

  if (els.detailSave) {
    on(els.detailSave, "click", () => {
      void handleDetailSave();
    });
  }
  if (els.detailRefresh) {
    on(els.detailRefresh, "click", () => {
      void handleDetailRefresh();
    });
  }
  if (els.detailEdit) {
    on(els.detailEdit, "click", () => handleDetailEdit());
  }
  if (els.detailDelete) {
    on(els.detailDelete, "click", () => {
      void handleDetailDelete();
    });
  }
  if (els.detailClose) {
    on(els.detailClose, "click", () => requestCloseDetail());
  }
  if (els.detailDialog) {
    // ESC closes the dialog and the focus returns to the trigger
    // (AC-V34).
    on(els.detailDialog, "cancel", (event) => {
      event.preventDefault();
      requestCloseDetail();
    });
    on(els.detailDialog, "close", () => restoreDetailFocus());
  }
  if (els.detailCover) {
    on(els.detailCover, "error", () => {
      els.detailCover.setAttribute("data-missing", "true");
    });
  }
}

/* ------------------------------------------------------------------ */
/* TODO(T-V10) — Notes (UI-V07, UI-V08, ALG-V08)                       */
/* ------------------------------------------------------------------ */

/**
 * Loads and paints the notes of a vinyl.
 *
 * TODO(T-V10): the lazy load, the counter, the category filter, the
 * note form and the note rows are implemented by the next task of
 * the chain. The stub is inert on purpose.
 * @param {string} vinylId
 * @returns {void}
 */
function renderNotes(vinylId) {
  // TODO(T-V10): implement the notes block.
}

/* ------------------------------------------------------------------ */
/* TODO(T-V11) — Tracklist (UI-V09, ALG-V13)                           */
/* ------------------------------------------------------------------ */

/**
 * Paints the tracklist of the detail dialog.
 *
 * TODO(T-V11): the counter, the rows (position, title and duration)
 * and the favorite star are implemented by the next task of the
 * chain. The stub is inert on purpose.
 * @param {VinylDocument} vinyl
 * @returns {void}
 */
function renderTracklist(vinyl) {
  // TODO(T-V11): implement the tracklist block.
}

/* ------------------------------------------------------------------ */
/* TODO(T-V12) — Shelves and editor (UI-V10, UI-V11, ALG-V09)           */
/* ------------------------------------------------------------------ */

/**
 * Paints the list of the shelves.
 *
 * TODO(T-V12): the creation, the rename, the description, the
 * deletion and the count of vinyls of every shelf are implemented by
 * the last task of the chain. The stub is inert on purpose.
 * @returns {void}
 */
function renderCollections() {
  // TODO(T-V12): implement the shelves panel.
}

/**
 * Paints the editable tracklist of the editor.
 *
 * TODO(T-V12): the rows of the editor, the «Añadir canciones» button
 * and the pasted list are implemented by the last task of the chain.
 * The stub is inert on purpose.
 * @returns {void}
 */
function renderEditableTracks() {
  // TODO(T-V12): implement the tracklist editor.
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Mounts the vinyls view and wires every internal listener.
 * @returns {void}
 */
export function mountVinyls() {
  cacheElements();
  if (!els.root) return;

  cleanups = [];
  cardScopes = new Map();
  catalogItems = new Map();
  library = [];
  addedItems = [];
  libraryLoaded = false;
  libraryReadyResolve = null;
  libraryReadyPromise = new Promise((resolve) => {
    libraryReadyResolve = resolve;
  });
  activeTab = "catalog";
  cardCounter = 0;
  debouncedCatalogSearch = null;
  debouncedBarcodeSearch = null;
  debouncedCollectionSearch = null;
  collectionFilters = { ...DEFAULT_COLLECTION_FILTERS };
  shelves = [];
  // The guard tokens are never reset: bumping them invalidates the
  // requests still in flight from a previous mount.
  invalidateCatalogRequests();
  collectionToken += 1;
  shelvesToken += 1;

  setupTabs();
  setupCatalog();
  setupManualAdd();
  setupCollectionControls();
  setupDetail();

  subscribeToLibrary();
  void loadCollection();

  renderStats(computeVinylsStats([]));
}

/**
 * Removes every listener and subscription created by `mountVinyls`.
 * @returns {void}
 */
export function unmountVinyls() {
  if (debouncedCatalogSearch && debouncedCatalogSearch.cancel) {
    debouncedCatalogSearch.cancel();
  }
  if (debouncedBarcodeSearch && debouncedBarcodeSearch.cancel) {
    debouncedBarcodeSearch.cancel();
  }
  if (debouncedCollectionSearch && debouncedCollectionSearch.cancel) {
    debouncedCollectionSearch.cancel();
  }
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    try {
      cleanup();
    } catch (error) {
      // A failing cleanup never blocks the rest.
    }
  }
  clearCards(els.catalogGrid);
  clearCards(els.collectionGrid);
  cardScopes = new Map();
  catalogItems = new Map();
  library = [];
  addedItems = [];
  libraryLoaded = false;
  if (libraryReadyResolve) {
    const resolve = libraryReadyResolve;
    libraryReadyResolve = null;
    resolve(null);
  }
  libraryReadyPromise = null;
  activeTab = "catalog";
  cardCounter = 0;
  debouncedCatalogSearch = null;
  debouncedBarcodeSearch = null;
  debouncedCollectionSearch = null;
  collectionFilters = { ...DEFAULT_COLLECTION_FILTERS };
  shelves = [];
  // The detail dialog is closed and its pending load is invalidated,
  // so the answers still in flight never paint over the next mount.
  if (
    els.detailDialog &&
    typeof els.detailDialog.close === "function" &&
    els.detailDialog.open
  ) {
    els.detailDialog.close();
  }
  detail = createDetailState();
  detailTrigger = null;
  detailLoadToken += 1;
  // The guard tokens are bumped, so the answers still in flight never
  // paint over the next mount.
  collectionToken += 1;
  shelvesToken += 1;
  invalidateCatalogRequests();
}
