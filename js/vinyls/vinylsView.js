// =============================================================
// Vinyls section view (T-V07).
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
//
// Scope of the next tasks of the chain (inert stubs, see the
// `TODO(T-Vxx)` markers):
//   - T-V08 (UI-V05, ALG-V01, ALG-V02): «Mi Colección» with its
//     search, combinable filters, sorting, counter and cards.
//   - T-V09 (UI-V06, ALG-V06, ALG-V12): the detail dialog
//     `<dialog id="vinyl-detail">`.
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

import { isDiscogsConfigured, searchVinyls } from "./vinylsApiClient.js";

import {
  OWNERSHIP_LABELS,
  VINYL_FORMAT_LABELS,
  computeVinylsStats,
  findDuplicateVinyl,
  parseReleaseYear,
  parseRpm,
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
 * @property {string|null} [vinylFormat]
 * @property {string|null} [barcode]
 * @property {string|null} [discogsReleaseId]
 * @property {string|null} [mbid]
 * @property {string|null} [coverUrl]
 * @property {boolean} [isFavorite]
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
 * own, so a re-render never accumulates listeners.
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
  clearNode(container);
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

  // TODO(T-V08): the collection panel paints its cards here.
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
  // collection shows a disabled «En colección» button (AC-V38).
  if (addElement) {
    const inCollection = isInCollection(source);
    addElement.disabled = inCollection;
    setText(addElement, inCollection ? IN_COLLECTION_LABEL : ADD_LABEL);
    catalogItems.set(addElement, source);
    on(
      addElement,
      "click",
      () => {
        void handleAddToCollection(addElement);
      },
      scope
    );
  }

  // Favorite toggle (collection only, AC-V18): implemented by T-V08.
  if (favoriteElement) {
    setVisible(favoriteElement, mode === "collection");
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
  clearCards(els.catalogGrid);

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
    clearCards(els.catalogGrid);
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
    clearCards(els.catalogGrid);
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
  // TODO(T-V08): the collection panel paints its cards here.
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
/* TODO(T-V08) — «Mi Colección» (UI-V05, ALG-V01, ALG-V02)             */
/* ------------------------------------------------------------------ */

/**
 * Paints the panel of «Mi Colección».
 *
 * TODO(T-V08): the search, the combinable filters (state, format,
 * decade and shelf), the seven sort keys, the counter («1 vinilo» /
 * «N vinilos») and the cards of the collection are implemented by
 * the next task of the chain. The stub is inert on purpose.
 * @returns {void}
 */
function renderCollection() {
  // TODO(T-V08): implement the collection panel.
}

/* ------------------------------------------------------------------ */
/* TODO(T-V09) — Detail dialog (UI-V06, ALG-V06, ALG-V12)              */
/* ------------------------------------------------------------------ */

/**
 * Opens the detail dialog of a vinyl.
 *
 * TODO(T-V09): the metadata of the release, the tracking and the
 * inventory fields, the «Guardar» block and the deletion are
 * implemented by the next task of the chain. The stub is inert on
 * purpose.
 * @param {VinylCatalogItem|VinylDocument} item
 * @param {HTMLElement|null} trigger
 * @returns {void}
 */
function openVinylDetail(item, trigger) {
  // TODO(T-V09): implement the detail dialog.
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
  // The guard token is never reset: bumping it invalidates the
  // requests still in flight from a previous mount.
  invalidateCatalogRequests();

  setupTabs();
  setupCatalog();
  setupManualAdd();

  subscribeToLibrary();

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
  invalidateCatalogRequests();
}
