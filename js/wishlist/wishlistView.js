// =============================================================
// Wishlist section view (T-W08).
//
// Base orchestrator of the «Lista de deseos» section. It owns the
// DOM of `#wishlist-section` (skeleton of T-W03) and orchestrates
// the three pure/persistent modules of the change:
//
//   - `wishlistState.js` (T-W01/T-W07): normalization, combinable
//     filters, the four sort keys and the economic summary
//     (REQ-W06, REQ-W07, ALG-W05).
//   - `wishlistRepository.js` (T-W02/T-W04): the only writer. The
//     view never touches Firestore directly (REQ-W02, SEC-W03).
//   - `wishlistSearch.js` (T-W05): the catalog adapter without own
//     network (REQ-W03, ALG-W04, D-W04).
//
// Scope of this task (T-W08):
//   - UI-W02: the card `<article class="wishlist-card">` with its
//     title, category badge, price, priority badge, status badge,
//     cover (never a broken icon), «Ver» link and actions.
//   - UI-W03: the item dialog (native `<dialog>`) with the required
//     title, the price >= 0, the URL, the category, the priority and
//     the description.
//   - UI-W04: the integrated search with its two modes (own pending
//     items and catalogs grouped by library) and the prefilled add.
//   - UI-W06: the combinable filters, the four sort keys and the
//     summary bar `#wishlist-summary` with `Intl` `es-ES` EUR
//     (REQ-W07, AC-W10, AC-W11).
//   - REQ-W02: create, edit and delete of the items against the
//     repository (AC-W04).
//   - D-W06: 300 ms debounce of the search from the view.
//
// Scope of this task (T-W09), on top of the T-W08 orchestrator:
//   - REQ-W01, D-W02: `#wishlist-manage-categories` opens the
//     category dialog: it lists the categories, adds new ones with
//     the validated slug `^cat_[a-z0-9_]+$` (zero writes when the
//     slug is invalid) and deletes only the custom ones
//     (`isSystem:false`).
//   - REQ-W04, ALG-W02: `#wishlist-import` runs the reverse import
//     of the three libraries with a count summary in Spanish.
//   - REQ-W05, ALG-W03: the action «Comprado» promotes the item
//     idempotently (`targetAlreadyOwned` is a no-op path).
//   - REQ-W08, UI-W05, AC-W12: `#wishlist-print` dumps the pure
//     snapshot (`deriveWishlistPrintSnapshot`) into the print sheet
//     and calls `window.print()`.
//
// Conventions: ESM module without build step (REQ-C1), English
// identifiers and comments, Spanish (es-ES) user-facing strings,
// UTF-8 without BOM. Every listener registered here is removed
// again by `unmountWishlist` (pattern of `js/vinyls/vinylsView.js`).
// =============================================================

import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  computeWishlistStats,
  deriveWishlistPrintSnapshot,
  filterWishlistItems,
  isPending,
  normalizeWishlistItem,
  pendingFilter,
  sortWishlistItems,
  subscribePendingFilter,
  togglePendingFilter,
} from "./wishlistState.js";

import { validateCoverUrl } from "../ui/urlCover.js";

import { showToast } from "../ui/toast.js";

import {
  WISHLIST_LIBRARY_LABELS,
  groupWishlistCatalogSuggestions,
  searchWishlistCatalogs,
} from "./wishlistSearch.js";

import {
  CATEGORY_SLUG_PATTERN,
  OTHER_CATEGORY_ID,
  WISHLIST_SYSTEM_CATEGORIES,
  addWishlistItem,
  deleteWishlistCategory,
  deleteWishlistItem,
  importPendingFromLibraries,
  listWishlistCategories,
  listWishlistItems,
  markWishlistItemPurchased,
  seedWishlistCategories,
  updateWishlistItem,
  upsertWishlistCategory,
} from "./wishlistRepository.js";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/**
 * @typedef {Object} WishlistCategoryView
 * @property {string} id English slug (`cat_*`).
 * @property {string} nameEs Visible name in Spanish.
 * @property {string} color Hex color ("" when there is none).
 * @property {string} icon Emoji ("" when there is none).
 * @property {boolean} isSystem
 */

/**
 * @typedef {Object} WishlistDraft
 * @property {string} title
 * @property {string|null} coverUrl
 * @property {string|null} catalogUrl
 * @property {"vinyls"|"games"|"books"|null} sourceLibrary
 * @property {string|null} sourceId
 */

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Debounce of the search, in milliseconds (D-W06). */
const SEARCH_DEBOUNCE_MS = 300;

/** Minimum length of a catalog query (ALG-W04). */
const MIN_CATALOG_QUERY_LENGTH = 2;

/** Money formatter of the summary and the cards (REQ-W07, D-W05). */
const CURRENCY_FORMATTER = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

/** Date and time formatter of the print sheet (REQ-W08, D-W05). */
const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "long",
  timeStyle: "short",
});

/** Hex color accepted by the category form (ALG-W07, DB-W01). */
const CATEGORY_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Sort keys accepted by `#wishlist-sort` (REQ-W06, ALG-W05). */
const SORT_KEYS = new Set(["addedAt", "price", "priority", "title"]);

/** Default sort key: «Fecha de añadido» (ALG-W05). */
const DEFAULT_SORT_KEY = "addedAt";

/** Accepted values of `#wishlist-filter-status` (REQ-W06). */
const STATUS_FILTER_VALUES = new Set(["all", "pending", "purchased"]);

/** Accepted values of `#wishlist-filter-priority` (REQ-W06, D-W07). */
const PRIORITY_FILTER_VALUES = new Set(["all", "low", "normal", "high"]);

/** Search modes of `#wishlist-search` (UI-W04). */
const SEARCH_MODE_PENDING = "pending";
const SEARCH_MODE_CATALOG = "catalog";

/** Label of the search mode button in the two modes (UI-W04). */
const SEARCH_MODE_LABELS = Object.freeze({
  pending: "Buscar en catálogos",
  catalog: "Buscar en mi lista",
});

/** System category that fits each source library (DB-W01). */
const CATEGORY_ID_BY_LIBRARY = Object.freeze({
  vinyls: "cat_vinyls",
  games: "cat_games",
  books: "cat_books",
});

/** Spanish messages of the section. */
const MESSAGES = Object.freeze({
  loadError: "No se pudo cargar la lista de deseos.",
  saveError: "No se pudo guardar el deseo.",
  deleteError: "No se pudo eliminar el deseo.",
  titleRequired: "El título es obligatorio.",
  priceInvalid: "El precio debe ser un número mayor o igual que 0.",
  urlInvalid: "La URL no es válida.",
  catalogError: "No se pudo buscar en los catálogos.",
  catalogShortQuery: "Escribe al menos 2 caracteres para buscar en los catálogos.",
  catalogEmpty: "No se han encontrado resultados en los catálogos.",
  catalogLoading: "Buscando en los catálogos…",
  emptyCollection:
    "Tu lista de deseos está vacía. Añade un artículo o importa los pendientes de tus bibliotecas.",
  emptyFilter: "No hay deseos que coincidan con los filtros.",
  created: "Deseo añadido a la lista de deseos.",
  saved: "Deseo guardado.",
  deleted: "Deseo eliminado.",
  confirmDelete: "¿Eliminar este deseo de tu lista de deseos?",
  // Categorías (REQ-W01, ALG-W07, AC-W01, AC-W02).
  categoriesEmpty: "Todavía no hay categorías.",
  categoryNameRequired: "El nombre de la categoría es obligatorio.",
  categorySlugInvalid:
    "El identificador debe empezar por «cat_» y usar solo minúsculas, números o guiones bajos.",
  categoryColorInvalid:
    "El color debe ser un código hexadecimal, por ejemplo «#8a7f6a».",
  categorySystemProtected:
    "Ese identificador pertenece a una categoría del sistema.",
  categorySaved: "Categoría guardada.",
  categoryDeleted:
    "Categoría eliminada. Sus deseos se han movido a «Otros».",
  categorySaveError: "No se pudo guardar la categoría.",
  categoryDeleteError: "No se pudo eliminar la categoría.",
  // Importación inversa (REQ-W04, ALG-W02, AC-W07).
  importing: "Importando pendientes…",
  importError: "No se pudieron importar los pendientes de tus bibliotecas.",
  // Promoción (REQ-W05, ALG-W03, AC-W08, AC-W09).
  purchased: "Deseo marcado como comprado.",
  purchasedPromoted:
    "Deseo marcado como comprado y actualizado en tu biblioteca.",
  purchasedAlreadyOwned:
    "Deseo marcado como comprado. El objeto ya estaba en tu biblioteca.",
  alreadyPurchased: "Este deseo ya estaba marcado como comprado.",
  buyError: "No se pudo marcar el deseo como comprado.",
  // Impresión (REQ-W08, UI-W05, AC-W12).
  printTitle: "Lista de deseos",
  printGenerated: "Generado:",
  printSubtotal: "Subtotal:",
  printTotal: "Total:",
  printReady: "Lista de deseos preparada para imprimir.",
  printError: "No se pudo preparar la impresión.",
});

/* ------------------------------------------------------------------ */
/* Module state                                                        */
/* ------------------------------------------------------------------ */

/** @type {Record<string, HTMLElement|null>} */
let els = {};

/** @type {Array<() => void>} */
let cleanups = [];

/** @type {Array<ReturnType<typeof normalizeWishlistItem>>} */
let items = [];

/** @type {WishlistCategoryView[]} */
let categories = [];

/** @type {{ status: string, categoryId: string, priority: string, query: string }} */
let filters = createDefaultFilters();

/** @type {"addedAt"|"price"|"priority"|"title"} */
let sortKey = DEFAULT_SORT_KEY;

/** @type {"pending"|"catalog"} */
let searchMode = SEARCH_MODE_PENDING;

/** @type {Array<{ library: string, label: string, suggestions: object[] }>} */
let catalogGroups = [];

/** @type {Map<HTMLElement, object>} */
let catalogSuggestions = new Map();

/** @type {boolean} */
let catalogLoading = false;

/** Guard token of the catalog searches still in flight. */
let catalogToken = 0;

/**
 * Guard token of the mount: it invalidates the answers that arrive
 * after an unmount, so an in-flight `refreshItems` or paint never
 * mutates a fresh mount (pattern of `catalogToken`).
 */
let viewToken = 0;

/** @type {string|null} Id of the item being edited (null = new item). */
let editingItemId = null;

/** @type {boolean} Guard of the reverse import (REQ-W04). */
let importBusy = false;

/** @type {boolean} Guard of the category deletion (REQ-W01). */
let categoryDeleteBusy = false;

/**
 * @type {string|null} Generation date of the current print session
 * (UI-W05): it is kept until the print state is cleared.
 */
let printGeneratedAt = null;

/** @type {WishlistDraft|null} Prefilled data of a catalog result. */
let pendingDraft = null;

/** @type {null | ((...args: any[]) => void) & { cancel: () => void }} */
let debouncedSearch = null;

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
 * @returns {void}
 */
function setMessage(node, message) {
  if (!node) return;
  const text = typeof message === "string" ? message : "";
  node.textContent = text;
  node.hidden = text === "";
}

/**
 * Writes a text without touching the visibility of the node.
 * @param {HTMLElement|null} node
 * @param {string} text
 * @returns {void}
 */
function setText(node, text) {
  if (!node) return;
  node.textContent = typeof text === "string" ? text : "";
}

/**
 * Empties a container.
 * @param {Node|null} container
 * @returns {void}
 */
function clearNode(container) {
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);
}

/**
 * Registers a DOM listener and remembers how to remove it.
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 * @param {Array<() => void>} [scope]
 * @returns {void}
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
 * @returns {void}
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
 * Reads the value of a form control.
 * @param {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} control
 * @returns {string}
 */
function controlValue(control) {
  if (!control) return "";
  return String(control.value ?? "");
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
 * Creates an `<option>`.
 * @param {string} value
 * @param {string} label
 * @returns {HTMLOptionElement}
 */
function createOption(value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

/**
 * Asks the user for a confirmation. When the browser has no
 * `window.confirm` the action follows the given fallback (pattern of
 * `js/vinyls/vinylsView.js`).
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

/* ------------------------------------------------------------------ */
/* Small format helpers                                                */
/* ------------------------------------------------------------------ */

/**
 * Formats an amount of money the `es-ES` way (REQ-W07, D-W05).
 * @param {number|null|undefined} value
 * @returns {string}
 */
function formatCurrency(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return CURRENCY_FORMATTER.format(value);
}

/**
 * Formats a `YYYY-MM-DD` date as `DD/MM/YYYY` without timezone shifts.
 * @param {unknown} value
 * @returns {string}
 */
function formatDate(value) {
  const text = trimmedText(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return text;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Formats an ISO date-time as `es-ES` (REQ-W08, UI-W05).
 * @param {unknown} value
 * @returns {string}
 */
function formatDateTime(value) {
  const date = new Date(trimmedText(value));
  if (Number.isNaN(date.getTime())) return "";
  return DATE_TIME_FORMATTER.format(date);
}

/**
 * Spanish message of an error, with a fallback when the error does
 * not carry one.
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
function errorMessage(error, fallback) {
  if (error && typeof error.message === "string" && error.message.trim() !== "") {
    return error.message;
  }
  return fallback;
}

/**
 * `true` when the text is an absolute http(s) URL.
 * @param {string} value
 * @returns {boolean}
 */
function isValidUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch (error) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Element cache                                                       */
/* ------------------------------------------------------------------ */

/**
 * Caches every node of the section. The ids are the stable ones of
 * UI-W01 (skeleton of T-W03); none of them is renamed here.
 * @returns {void}
 */
function cacheElements() {
  els = {};

  els.root = byId("wishlist-section");

  // General messages of the section.
  els.error = byId("wishlist-error");
  els.status = byId("wishlist-status");

  // Header actions.
  els.addButton = byId("wishlist-add");
  els.importButton = byId("wishlist-import");
  els.manageCategories = byId("wishlist-manage-categories");
  els.printButton = byId("wishlist-print");

  // Search (UI-W04).
  els.search = byId("wishlist-search");
  els.searchMode = byId("wishlist-search-mode");
  els.catalogResults = byId("wishlist-catalog-results");
  els.catalogList = byId("wishlist-catalog-list");

  // Filters and sort (UI-W06).
  els.filterStatus = byId("wishlist-filter-status");
  els.filterCategory = byId("wishlist-filter-category");
  els.filterPriority = byId("wishlist-filter-priority");
  els.sort = byId("wishlist-sort");

  // Chip «Pendientes» de la sección (D-CX02, UI-CX06): se localiza
  // por su atributo `data-pending-filter`, igual que en el resto de
  // secciones.
  els.pendingChip = els.root
    ? els.root.querySelector('[data-pending-filter="wishlist"]')
    : null;

  // Summary and list (UI-W06, UI-W02).
  els.summary = byId("wishlist-summary");
  els.list = byId("wishlist-list");
  els.empty = byId("wishlist-empty");

  // Header of the section: it carries the generation date of the
  // print sheet (`data-generated`, UI-W05).
  els.header = els.root
    ? els.root.querySelector(".wishlist-section__header")
    : null;

  // Item dialog (UI-W03).
  els.itemDialog = byId("wishlist-item-dialog");
  els.itemForm = byId("wishlist-item-form");
  els.itemDialogTitle = byId("wishlist-item-dialog-title");
  els.itemTitle = byId("wishlist-item-title");
  els.itemPrice = byId("wishlist-item-price");
  els.itemUrl = byId("wishlist-item-url");
  els.itemCategory = byId("wishlist-item-category");
  els.itemPriority = byId("wishlist-item-priority");
  els.itemDescription = byId("wishlist-item-description");
  els.itemCoverUrl = byId("wishlist-item-cover-url");
  els.itemCoverPreview = byId("wishlist-item-cover-preview");
  els.itemError = byId("wishlist-item-error");
  els.itemCancel = byId("wishlist-item-cancel");
  els.itemSubmit = byId("wishlist-item-submit");

  // Category dialog (REQ-W01, ALG-W07, AC-W01, AC-W02).
  els.categoryDialog = byId("wishlist-category-dialog");
  els.categoryForm = byId("wishlist-category-form");
  els.categoryDialogTitle = byId("wishlist-category-dialog-title");
  els.categoryId = byId("wishlist-category-id");
  els.categoryName = byId("wishlist-category-name");
  els.categoryColor = byId("wishlist-category-color");
  els.categoryIcon = byId("wishlist-category-icon");
  els.categoryError = byId("wishlist-category-error");
  els.categoryCancel = byId("wishlist-category-cancel");
  els.categorySubmit = byId("wishlist-category-submit");
  els.categoryList = byId("wishlist-category-list");

  // Print sheet (UI-W05, REQ-W08): it is created on demand, so it
  // starts empty and only exists after the first print.
  els.printOutput = null;
}

/* ------------------------------------------------------------------ */
/* State helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * @returns {{ status: string, categoryId: string, priority: string, query: string }}
 */
function createDefaultFilters() {
  return {
    status: "all",
    categoryId: "all",
    priority: "all",
    query: "",
  };
}

/**
 * Normalizes a category document of the repository.
 * @param {unknown} raw
 * @returns {WishlistCategoryView|null}
 */
function normalizeCategory(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = trimmedText(/** @type {Record<string, unknown>} */ (raw).id);
  if (id === "") return null;
  return {
    id,
    nameEs:
      trimmedText(/** @type {Record<string, unknown>} */ (raw).nameEs) || id,
    color: trimmedText(/** @type {Record<string, unknown>} */ (raw).color),
    icon: trimmedText(/** @type {Record<string, unknown>} */ (raw).icon),
    isSystem: /** @type {Record<string, unknown>} */ (raw).isSystem === true,
  };
}

/**
 * The ten system categories of DB-W01, used as a read-only fallback
 * while the user has no category document yet. The idempotent seed
 * itself belongs to T-W09 (REQ-W01, AC-W01).
 * @returns {WishlistCategoryView[]}
 */
function systemCategoryFallback() {
  return WISHLIST_SYSTEM_CATEGORIES.map((category) => ({
    id: category.id,
    nameEs: category.nameEs,
    color: category.color,
    icon: category.icon,
    isSystem: true,
  }));
}

/**
 * Category of an item, or its id when the category is unknown.
 * @param {string} categoryId
 * @returns {string}
 */
function categoryLabel(categoryId) {
  const id = trimmedText(categoryId);
  const category = categories.find((entry) => entry.id === id);
  return category ? category.nameEs : id;
}

/**
 * Hex color of a category, or "" when it has none.
 * @param {string} categoryId
 * @returns {string}
 */
function categoryColor(categoryId) {
  const id = trimmedText(categoryId);
  const category = categories.find((entry) => entry.id === id);
  return category ? category.color : "";
}

/**
 * Fills a `<select>` with the categories of the user, keeping the
 * current selection when it is still valid.
 * @param {HTMLSelectElement|null} select
 * @param {{ includeAll: boolean }} options
 * @returns {void}
 */
function fillCategorySelect(select, options) {
  if (!select) return;
  const current = controlValue(select);
  clearNode(select);

  if (options.includeAll) {
    select.appendChild(createOption("all", "Todas"));
  }
  for (const category of categories) {
    select.appendChild(createOption(category.id, category.nameEs));
  }

  const values = new Set(
    Array.from(select.options).map((option) => option.value)
  );
  if (values.has(current)) {
    select.value = current;
    return;
  }
  select.value = options.includeAll
    ? "all"
    : categories.length > 0
      ? categories[0].id
      : OTHER_CATEGORY_ID;
}

/**
 * Paints the options of the two category selects (filter and dialog).
 * @returns {void}
 */
function renderCategoryOptions() {
  fillCategorySelect(els.filterCategory, { includeAll: true });
  fillCategorySelect(els.itemCategory, { includeAll: false });
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

/**
 * Loads the categories of the user.
 *
 * The idempotent seed of the ten system categories of DB-W01 runs
 * first (REQ-W01, ALG-W06, AC-W01): the first entry creates the ten
 * rows and a second entry performs zero writes. The seed also carries
 * the legacy rename `cat_juegos` → `cat_games` (D-W02, AC-W03).
 *
 * Without categories the ten system ones are shown as a read-only
 * fallback, so the filters and the dialog are always usable.
 * @returns {Promise<void>}
 */
async function loadCategories() {
  const token = viewToken;
  let seedError = null;
  try {
    await seedWishlistCategories();
  } catch (error) {
    seedError = error;
  }

  try {
    const loaded = await listWishlistCategories();
    const list = Array.isArray(loaded) ? loaded : [];
    const normalized = list
      .map(normalizeCategory)
      .filter((category) => category !== null);
    // A stale answer never paints over a fresh mount.
    if (token !== viewToken) return;
    categories = normalized.length > 0 ? normalized : systemCategoryFallback();
  } catch (error) {
    // A stale answer never paints over a fresh mount.
    if (token !== viewToken) return;
    categories = systemCategoryFallback();
    showError(error, MESSAGES.loadError);
  }

  if (seedError) showError(seedError, MESSAGES.loadError);

  renderCategoryOptions();
  renderCategoryManagerList();
  syncPrintSheet();
}

/**
 * Loads the items of the wishlist.
 * @returns {Promise<void>}
 */
async function loadItems() {
  const token = viewToken;
  try {
    const loaded = await listWishlistItems();
    const list = Array.isArray(loaded) ? loaded : [];
    // A stale answer never paints over a fresh mount.
    if (token !== viewToken) return;
    items = list.map((raw) => normalizeWishlistItem(raw));
  } catch (error) {
    // A stale answer never paints over a fresh mount.
    if (token !== viewToken) return;
    items = [];
    showError(error, MESSAGES.loadError);
  }
  render();
  syncPrintSheet();
}

/**
 * Reads the items again after a write.
 * @returns {Promise<void>}
 */
async function refreshItems() {
  await loadItems();
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

/**
 * Shows an error in the general notice of the section.
 * @param {unknown} error
 * @param {string} fallback
 * @returns {void}
 */
function showError(error, fallback) {
  setMessage(els.error, errorMessage(error, fallback));
}

/**
 * Shows an informative notice in the general notice of the section.
 * @param {string} message
 * @returns {void}
 */
function showStatus(message) {
  setMessage(els.status, message);
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

/**
 * Items that pass the combinable filters (REQ-W06, ALG-W05).
 * @returns {Array<ReturnType<typeof normalizeWishlistItem>>}
 */
function visibleItems() {
  const effective = {
    ...filters,
    // In catalog mode the query belongs to the catalogs, not to the
    // own list (UI-W04).
    query: searchMode === SEARCH_MODE_CATALOG ? "" : filters.query,
  };

  let visible = filterWishlistItems(items, effective);

  // D-CX02: the chip «Pendientes» adds a combinable filter over the
  // pending states of the section (`isPending`).
  if (pendingFilter) {
    visible = visible.filter((item) => isPending("wishlist", item));
  }

  return sortWishlistItems(visible, sortKey);
}

/**
 * Class of the sealed placeholder of a broken cover (UI-CX04).
 */
const DETAIL_COVER_EMPTY_CLASS = "detail-cover--empty";

/**
 * Synchronizes the live preview of the external cover of the item
 * dialog (UI-CX05, D-CX03).
 *
 * - An empty field hides the preview.
 * - A valid `https:` URL is previewed at once with its normalized
 *   form (`url.href`).
 * - An invalid URL is reported with the shared toast and it is never
 *   previewed (ALG-CX03-R4).
 *
 * @returns {void}
 */
function syncItemCoverPreview() {
  const input = els.itemCoverUrl;
  if (!input) return;

  const preview = els.itemCoverPreview;
  const value = typeof input.value === "string" ? input.value.trim() : "";

  if (value === "") {
    if (preview) {
      preview.hidden = true;
      preview.removeAttribute("src");
    }
    return;
  }

  const validation = validateCoverUrl(value);
  if (!validation.ok) {
    showToast({ message: validation.reason, kind: "error" });
    if (preview) {
      preview.hidden = true;
      preview.removeAttribute("src");
    }
    return;
  }

  if (preview) {
    preview.src = validation.url.href;
    preview.hidden = false;
  }
}

/**
 * Paints the summary bar (UI-W06, REQ-W07, AC-W11).
 *
 * The summary is computed over the whole collection (not over the
 * filtered subset) so the pending and the purchased amounts are
 * always both visible.
 * @returns {void}
 */
function renderSummary() {
  if (!els.summary) return;
  const stats = computeWishlistStats(items);
  els.summary.textContent = [
    `${stats.pendingCount} pendientes`,
    `${formatCurrency(stats.pendingValue)} pendientes`,
    `${stats.purchasedCount} comprados`,
    `${formatCurrency(stats.purchasedValue)} en total`,
  ].join(" · ");
}

/**
 * Paints the empty state of the section (UI-W06).
 * @param {number} visibleCount
 * @returns {void}
 */
function renderEmptyState(visibleCount) {
  if (!els.empty) return;
  if (visibleCount > 0) {
    els.empty.hidden = true;
    return;
  }
  els.empty.hidden = false;
  els.empty.textContent =
    items.length === 0 ? MESSAGES.emptyCollection : MESSAGES.emptyFilter;
}

/**
 * Paints the list of cards (UI-W02).
 * @param {Array<ReturnType<typeof normalizeWishlistItem>>} list
 * @returns {void}
 */
function renderCards(list) {
  if (!els.list) return;
  clearNode(els.list);
  for (const item of list) {
    els.list.appendChild(createCard(item));
  }
}

/**
 * Creates the card of an item (UI-W02).
 *
 * The classes are the canonical ones of the contract of
 * `css/wishlist.css`: `wishlist-card`, `wishlist-card-title`,
 * `wishlist-card-price`, `wishlist-card-category`,
 * `wishlist-card-priority`, `wishlist-card-status`,
 * `wishlist-card-link`, `wishlist-card-buy`, `wishlist-card-edit` and
 * `wishlist-card-delete`.
 *
 * The exterior of the card is the minimal one of UI-U01 (REQ-U02):
 * cover, title, short subtitle (the category) and the compact badge
 * row (priority, price and status). The description is not rendered in
 * the card (D-U03): it stays visible and editable in
 * `#wishlist-item-dialog`.
 * @param {ReturnType<typeof normalizeWishlistItem>} item
 * @returns {HTMLElement}
 */
function createCard(item) {
  const card = document.createElement("article");
  card.className = "wishlist-card";
  card.dataset.status = item.status;
  card.dataset.id = item.id;

  // Cover (UI-W02): without a valid cover the placeholder of the
  // stylesheet is shown and never a broken icon.
  const coverWrap = document.createElement("div");
  coverWrap.className = "wishlist-card-cover-wrap";
  const cover = document.createElement("img");
  cover.className = "wishlist-card-cover";
  cover.alt = "";
  cover.loading = "lazy";
  if (item.coverUrl) {
    cover.src = item.coverUrl;
    cover.addEventListener("error", () => {
      cover.removeAttribute("src");
      cover.dataset.missing = "true";
    });
  } else {
    cover.dataset.missing = "true";
  }
  coverWrap.appendChild(cover);
  card.appendChild(coverWrap);

  const body = document.createElement("div");
  body.className = "wishlist-card-body";

  const title = createTextElement("h3", item.title, "wishlist-card-title");
  body.appendChild(title);

  // Short subtitle (UI-U01): the category on a single line. The long
  // description is not part of the card exterior (REQ-U02, D-U03): the
  // node is not rendered at all and the text stays visible and
  // editable in `#wishlist-item-dialog`.
  const categoryText = categoryLabel(item.categoryId);
  if (categoryText) {
    const category = createTextElement(
      "span",
      categoryText,
      "wishlist-card-category wishlist-card-subtitle"
    );
    const color = categoryColor(item.categoryId);
    if (color) category.style.setProperty("--wishlist-category-color", color);
    body.appendChild(category);
  }

  // Compact badge row (UI-U01): priority, compact price and status.
  const meta = document.createElement("div");
  meta.className = "wishlist-card-meta";

  const priority = createTextElement(
    "span",
    PRIORITY_LABELS[item.priority] ?? PRIORITY_LABELS.normal,
    "wishlist-card-priority"
  );
  priority.dataset.priority = item.priority;
  meta.appendChild(priority);

  // Compact price (UI-U01): «20,00 €» in `es-ES`, as a chip of the
  // badge row instead of a long text.
  if (item.price !== null) {
    const price = createTextElement(
      "span",
      formatCurrency(item.price),
      "wishlist-card-price"
    );
    meta.appendChild(price);
  }

  const status = createTextElement(
    "span",
    STATUS_LABELS[item.status] ?? STATUS_LABELS.pending,
    "wishlist-card-status"
  );
  status.dataset.status = item.status;
  meta.appendChild(status);

  if (item.status === "purchased" && item.purchasedAt) {
    meta.appendChild(
      createTextElement(
        "span",
        `Comprado el ${formatDate(item.purchasedAt)}`,
        "wishlist-card-purchased-date"
      )
    );
  }

  body.appendChild(meta);

  const linkUrl = item.url || item.catalogUrl;
  if (linkUrl) {
    const link = createTextElement("a", "Ver", "wishlist-card-link");
    link.href = linkUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    body.appendChild(link);
  }

  card.appendChild(body);

  const actions = document.createElement("div");
  actions.className = "wishlist-card-actions";

  const buy = createTextElement(
    "button",
    "Comprado",
    "btn wishlist-card-buy"
  );
  buy.type = "button";
  buy.dataset.wishlistAction = "buy";
  buy.dataset.id = item.id;
  buy.disabled = item.status === "purchased";
  actions.appendChild(buy);

  const edit = createTextElement("button", "Editar", "btn wishlist-card-edit");
  edit.type = "button";
  edit.dataset.wishlistAction = "edit";
  edit.dataset.id = item.id;
  actions.appendChild(edit);

  const remove = createTextElement(
    "button",
    "Eliminar",
    "btn wishlist-card-delete"
  );
  remove.type = "button";
  remove.dataset.wishlistAction = "delete";
  remove.dataset.id = item.id;
  actions.appendChild(remove);

  card.appendChild(actions);

  return card;
}

/**
 * Paints the list of cards and the empty state of the own list
 * (UI-W02, UI-W06).
 *
 * In catalog mode the pending list is hidden and emptied: the query
 * belongs to the catalogs, so the own list must not be shown next to
 * the catalog results (UI-W04, AC-W05). The list is restored when
 * the search goes back to the pending mode.
 * @returns {void}
 */
function renderPendingList() {
  if (!els.list) return;

  if (searchMode === SEARCH_MODE_CATALOG) {
    els.list.hidden = true;
    clearNode(els.list);
    if (els.empty) els.empty.hidden = true;
    return;
  }

  els.list.hidden = false;
  const visible = visibleItems();
  renderCards(visible);
  renderEmptyState(visible.length);
}

/**
 * Paints the whole section: summary, cards and empty state.
 * @returns {void}
 */
function render() {
  renderSummary();
  renderPendingList();
}

/* ------------------------------------------------------------------ */
/* Catalog results (UI-W04, REQ-W03)                                   */
/* ------------------------------------------------------------------ */

/**
 * Creates the entry of a catalog result with its «Añadir» button.
 * @param {object} suggestion
 * @returns {HTMLElement}
 */
function createCatalogItem(suggestion) {
  const item = document.createElement("article");
  item.className = "wishlist-catalog-item";

  const cover = document.createElement("img");
  cover.className = "wishlist-catalog-item__cover";
  cover.alt = "";
  cover.loading = "lazy";
  if (suggestion.coverUrl) {
    cover.src = suggestion.coverUrl;
    cover.addEventListener("error", () => {
      cover.removeAttribute("src");
      cover.dataset.missing = "true";
    });
  } else {
    cover.dataset.missing = "true";
  }
  item.appendChild(cover);

  const text = document.createElement("div");
  text.className = "wishlist-catalog-item__text";
  text.appendChild(
    createTextElement("p", suggestion.title, "wishlist-catalog-item__title")
  );
  if (suggestion.subtitle) {
    text.appendChild(
      createTextElement(
        "p",
        suggestion.subtitle,
        "wishlist-catalog-item__subtitle"
      )
    );
  }
  item.appendChild(text);

  const add = createTextElement("button", "Añadir", "btn");
  add.type = "button";
  add.dataset.wishlistCatalogAdd = "true";
  catalogSuggestions.set(add, suggestion);
  item.appendChild(add);

  return item;
}

/**
 * Paints the catalog results grouped by library (UI-W04).
 * @returns {void}
 */
function renderCatalogResults() {
  if (!els.catalogList || !els.catalogResults) return;

  clearNode(els.catalogList);
  catalogSuggestions = new Map();

  if (searchMode !== SEARCH_MODE_CATALOG) {
    els.catalogResults.hidden = true;
    return;
  }
  els.catalogResults.hidden = false;

  if (catalogLoading) {
    els.catalogList.appendChild(
      createTextElement(
        "p",
        MESSAGES.catalogLoading,
        "wishlist-message wishlist-message--info"
      )
    );
    return;
  }

  if (catalogGroups.length === 0) {
    els.catalogList.appendChild(
      createTextElement("p", MESSAGES.catalogEmpty, "wishlist-empty")
    );
    return;
  }

  for (const group of catalogGroups) {
    const section = document.createElement("section");
    section.className = "wishlist-catalog-group";

    const heading = createTextElement(
      "h4",
      WISHLIST_LIBRARY_LABELS[group.library] ?? group.label,
      "wishlist-catalog-group__title"
    );
    section.appendChild(heading);

    const groupItems = document.createElement("div");
    groupItems.className = "wishlist-catalog-items";
    for (const suggestion of group.suggestions) {
      groupItems.appendChild(createCatalogItem(suggestion));
    }
    section.appendChild(groupItems);

    els.catalogList.appendChild(section);
  }
}

/**
 * Searches the three catalogs and paints the grouped results
 * (REQ-W03, ALG-W04, AC-W06).
 *
 * A library that rejects is omitted by the adapter; the results of
 * the other ones are shown and the view never breaks.
 * @returns {Promise<void>}
 */
async function runCatalogSearch() {
  const query = trimmedText(controlValue(els.search));
  const token = ++catalogToken;

  if (query.length < MIN_CATALOG_QUERY_LENGTH) {
    catalogLoading = false;
    catalogGroups = [];
    renderCatalogResults();
    showStatus(MESSAGES.catalogShortQuery);
    return;
  }

  catalogLoading = true;
  renderCatalogResults();

  let suggestions = [];
  try {
    suggestions = await searchWishlistCatalogs(query);
  } catch (error) {
    if (token !== catalogToken) return;
    catalogLoading = false;
    catalogGroups = [];
    renderCatalogResults();
    showError(error, MESSAGES.catalogError);
    return;
  }

  // A newer search supersedes this answer.
  if (token !== catalogToken) return;

  catalogLoading = false;
  catalogGroups = groupWishlistCatalogSuggestions(suggestions);
  renderCatalogResults();
}

/**
 * Applies the current query: catalog search in catalog mode and
 * client-side filtering in the pending mode (UI-W04).
 * @returns {void}
 */
function applySearch() {
  if (searchMode === SEARCH_MODE_CATALOG) {
    void runCatalogSearch();
    return;
  }
  render();
}

/**
 * Updates the button that alternates the search mode (UI-W04).
 * @returns {void}
 */
function updateSearchModeButton() {
  if (!els.searchMode) return;
  els.searchMode.textContent = SEARCH_MODE_LABELS[searchMode];
  els.searchMode.setAttribute(
    "aria-pressed",
    searchMode === SEARCH_MODE_CATALOG ? "true" : "false"
  );
}

/**
 * Alternates between the pending mode and the catalog mode.
 * @returns {void}
 */
function toggleSearchMode() {
  if (debouncedSearch) debouncedSearch.cancel();

  searchMode =
    searchMode === SEARCH_MODE_PENDING
      ? SEARCH_MODE_CATALOG
      : SEARCH_MODE_PENDING;

  updateSearchModeButton();

  if (searchMode === SEARCH_MODE_CATALOG) {
    // The pending list is hidden right away (UI-W04, AC-W05): the
    // query belongs to the catalogs, so the own list must not be
    // shown next to the catalog results.
    if (els.list) els.list.hidden = true;
    if (els.empty) els.empty.hidden = true;
    void runCatalogSearch();
    return;
  }

  catalogToken += 1;
  catalogLoading = false;
  catalogGroups = [];
  renderCatalogResults();
  render();
}

/* ------------------------------------------------------------------ */
/* Item dialog (UI-W03)                                                */
/* ------------------------------------------------------------------ */

/**
 * Opens a native `<dialog>`.
 * @param {HTMLDialogElement|null} dialog
 * @returns {void}
 */
function openDialog(dialog) {
  if (!dialog) return;
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") {
    dialog.showModal();
    return;
  }
  dialog.setAttribute("open", "");
}

/**
 * Closes a native `<dialog>`.
 * @param {HTMLDialogElement|null} dialog
 * @returns {void}
 */
function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === "function") {
    if (dialog.open) dialog.close();
    return;
  }
  dialog.removeAttribute("open");
}

/**
 * Draft of a catalog suggestion (UI-W04): title, cover and catalog
 * link are prefilled so the user only has to set the price and the
 * category.
 * @param {object} suggestion
 * @returns {WishlistDraft}
 */
function createDraft(suggestion) {
  return {
    title: trimmedText(suggestion.title),
    coverUrl: trimmedText(suggestion.coverUrl) || null,
    catalogUrl: trimmedText(suggestion.catalogUrl) || null,
    sourceLibrary: trimmedText(suggestion.library) || null,
    sourceId: trimmedText(suggestion.externalId) || null,
  };
}

/**
 * Category that fits the library of a draft (DB-W01).
 * @param {WishlistDraft|null} draft
 * @returns {string}
 */
function draftCategoryId(draft) {
  if (!draft || !draft.sourceLibrary) return OTHER_CATEGORY_ID;
  return CATEGORY_ID_BY_LIBRARY[draft.sourceLibrary] ?? OTHER_CATEGORY_ID;
}

/**
 * Opens the item dialog for a new item or for an existing one
 * (UI-W03).
 * @param {ReturnType<typeof normalizeWishlistItem>|null} item Item to edit.
 * @param {WishlistDraft|null} draft Prefilled data of a catalog result.
 * @returns {void}
 */
function openItemDialog(item, draft) {
  if (!els.itemDialog) return;

  editingItemId = item ? item.id : null;
  pendingDraft = item ? null : draft;

  if (els.itemForm) els.itemForm.noValidate = true;

  setText(
    els.itemDialogTitle,
    item ? "Editar deseo" : "Añadir a la lista de deseos"
  );

  if (els.itemTitle) {
    els.itemTitle.value = item ? item.title : (draft?.title ?? "");
  }
  if (els.itemPrice) {
    els.itemPrice.value = item && item.price !== null ? String(item.price) : "";
  }
  if (els.itemUrl) {
    // A prefilled new item carries the catalog link of the result
    // (UI-W04); an edit keeps the URL of the stored item.
    els.itemUrl.value = item ? item.url ?? "" : draft?.catalogUrl ?? "";
  }
  if (els.itemDescription) {
    els.itemDescription.value = item ? item.description ?? "" : "";
  }

  renderCategoryOptions();
  if (els.itemCategory) {
    const wanted = item ? item.categoryId : draftCategoryId(draft);
    const values = new Set(
      Array.from(els.itemCategory.options).map((option) => option.value)
    );
    els.itemCategory.value = values.has(wanted) ? wanted : els.itemCategory.value;
  }

  if (els.itemPriority) {
    els.itemPriority.value = item ? item.priority : "normal";
  }

  setMessage(els.itemError, "");

  openDialog(els.itemDialog);

  // The focus goes to the title of the dialog (accessible name).
  if (els.itemDialogTitle && typeof els.itemDialogTitle.focus === "function") {
    els.itemDialogTitle.focus();
  }
}

/**
 * Reads and validates the form of the item dialog (UI-W03).
 * @returns {{ payload: Record<string, unknown>, error: string|null }}
 */
function readItemForm() {
  const title = trimmedText(controlValue(els.itemTitle));
  if (title === "") {
    return { payload: {}, error: MESSAGES.titleRequired };
  }

  const priceText = trimmedText(controlValue(els.itemPrice));
  let price = null;
  if (priceText !== "") {
    const parsed = Number(priceText.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { payload: {}, error: MESSAGES.priceInvalid };
    }
    price = parsed;
  }

  const url = trimmedText(controlValue(els.itemUrl));
  if (url !== "" && !isValidUrl(url)) {
    return { payload: {}, error: MESSAGES.urlInvalid };
  }

  const categoryId = controlValue(els.itemCategory) || OTHER_CATEGORY_ID;
  const priority = controlValue(els.itemPriority) || "normal";
  const description = controlValue(els.itemDescription);

  return {
    payload: {
      title,
      price,
      url: url === "" ? null : url,
      categoryId,
      priority,
      description: description === "" ? null : description,
    },
    error: null,
  };
}

/**
 * Saves the item dialog: create or edit against the repository
 * (REQ-W02, AC-W04).
 * @param {Event} [event]
 * @returns {Promise<void>}
 */
async function handleItemSubmit(event) {
  if (event) event.preventDefault();

  const { payload, error } = readItemForm();
  if (error) {
    setMessage(els.itemError, error);
    return;
  }
  setMessage(els.itemError, "");

  // External cover by URL (REQ-CX04, UI-CX05): a non-empty value is
  // validated strictly and an invalid URL is never persisted
  // (ALG-CX03-R4). An empty field keeps the previous behaviour (the
  // cover of the draft is preserved).
  const coverCandidate = (els.itemCoverUrl?.value || "").trim();
  if (coverCandidate !== "") {
    const validation = validateCoverUrl(coverCandidate);
    if (!validation.ok) {
      showToast({ message: validation.reason, kind: "error" });
      return;
    }
    payload.coverUrl = validation.url.href;
  }

  const editing = editingItemId;
  const draft = pendingDraft;

  if (els.itemSubmit) els.itemSubmit.disabled = true;

  try {
    if (editing) {
      await updateWishlistItem(editing, payload);
      closeDialog(els.itemDialog);
      await refreshItems();
      showStatus(MESSAGES.saved);
      return;
    }

    await addWishlistItem({
      ...payload,
      coverUrl: payload.coverUrl ?? draft?.coverUrl ?? null,
      catalogUrl: draft?.catalogUrl ?? null,
      sourceLibrary: draft?.sourceLibrary ?? null,
      sourceId: draft?.sourceId ?? null,
    });
    closeDialog(els.itemDialog);
    await refreshItems();
    showStatus(MESSAGES.created);
  } catch (writeError) {
    setMessage(els.itemError, errorMessage(writeError, MESSAGES.saveError));
  } finally {
    if (els.itemSubmit) els.itemSubmit.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Category dialog (REQ-W01, ALG-W07, D-W02, AC-W01, AC-W02)           */
/* ------------------------------------------------------------------ */

/**
 * Paints the list of categories of the dialog (REQ-W01).
 *
 * Only the custom categories (`isSystem:false`) carry the «Eliminar»
 * action: the ten system rows of DB-W01 are protected (ALG-W07).
 * @returns {void}
 */
function renderCategoryManagerList() {
  if (!els.categoryList) return;
  clearNode(els.categoryList);

  if (categories.length === 0) {
    els.categoryList.appendChild(
      createTextElement("li", MESSAGES.categoriesEmpty, "wishlist-empty")
    );
    return;
  }

  for (const category of categories) {
    const entry = document.createElement("li");
    entry.className = "wishlist-category";
    entry.dataset.id = category.id;
    entry.dataset.system = category.isSystem ? "true" : "false";

    const swatch = document.createElement("span");
    swatch.className = "wishlist-category__swatch";
    if (category.color) {
      swatch.style.setProperty("--wishlist-category-color", category.color);
    }
    entry.appendChild(swatch);

    const label = category.icon
      ? `${category.icon} ${category.nameEs}`
      : category.nameEs;
    entry.appendChild(
      createTextElement("span", label, "wishlist-category__name")
    );

    const actions = document.createElement("span");
    actions.className = "wishlist-category__actions";
    if (!category.isSystem) {
      const remove = createTextElement("button", "Eliminar", "btn btn--danger");
      remove.type = "button";
      remove.dataset.wishlistCategoryAction = "delete";
      remove.dataset.id = category.id;
      remove.setAttribute(
        "aria-label",
        `Eliminar la categoría «${category.nameEs}»`
      );
      actions.appendChild(remove);
    }
    entry.appendChild(actions);

    entry.appendChild(
      createTextElement("span", category.id, "wishlist-category__id")
    );

    els.categoryList.appendChild(entry);
  }
}

/**
 * Opens the category dialog with the list of categories painted
 * (REQ-W01).
 * @returns {void}
 */
function openCategoryDialog() {
  if (!els.categoryDialog) return;
  renderCategoryManagerList();
  setMessage(els.categoryError, "");
  openDialog(els.categoryDialog);
  if (
    els.categoryDialogTitle &&
    typeof els.categoryDialogTitle.focus === "function"
  ) {
    els.categoryDialogTitle.focus();
  }
}

/**
 * Reads and validates the form of the category dialog (REQ-W01,
 * ALG-W07, AC-W02).
 *
 * The validation happens in the view before any repository call, so
 * an invalid slug or an invalid color performs **zero writes**.
 * @returns {{ payload: Record<string, unknown>, error: string|null }}
 */
function readCategoryForm() {
  const id = trimmedText(controlValue(els.categoryId));
  const nameEs = trimmedText(controlValue(els.categoryName));
  const color = trimmedText(controlValue(els.categoryColor));
  const icon = trimmedText(controlValue(els.categoryIcon));

  if (!CATEGORY_SLUG_PATTERN.test(id)) {
    return { payload: {}, error: MESSAGES.categorySlugInvalid };
  }

  if (nameEs === "") {
    return { payload: {}, error: MESSAGES.categoryNameRequired };
  }

  if (color !== "" && !CATEGORY_COLOR_PATTERN.test(color)) {
    return { payload: {}, error: MESSAGES.categoryColorInvalid };
  }

  const payload = { id, nameEs };
  if (color !== "") payload.color = color;
  if (icon !== "") payload.icon = icon;

  return { payload, error: null };
}

/**
 * Empties the form of the category dialog.
 * @returns {void}
 */
function clearCategoryForm() {
  if (els.categoryId) els.categoryId.value = "";
  if (els.categoryName) els.categoryName.value = "";
  if (els.categoryColor) els.categoryColor.value = "";
  if (els.categoryIcon) els.categoryIcon.value = "";
}

/**
 * Saves the category dialog: creates or updates the category against
 * the repository (REQ-W01, ALG-W07, AC-W02).
 * @param {Event} [event]
 * @returns {Promise<void>}
 */
async function handleCategorySubmit(event) {
  if (event) event.preventDefault();

  const { payload, error } = readCategoryForm();
  if (error) {
    setMessage(els.categoryError, error);
    return;
  }
  setMessage(els.categoryError, "");

  if (els.categorySubmit) els.categorySubmit.disabled = true;

  try {
    await upsertWishlistCategory(payload);
    await loadCategories();
    clearCategoryForm();
    showStatus(MESSAGES.categorySaved);
  } catch (writeError) {
    setMessage(
      els.categoryError,
      errorMessage(writeError, MESSAGES.categorySaveError)
    );
  } finally {
    if (els.categorySubmit) els.categorySubmit.disabled = false;
  }
}

/**
 * Deletes a custom category after asking for confirmation (REQ-W01).
 *
 * System categories are never deleted: the repository rejects them
 * and the view refuses them before the call (ALG-W07).
 *
 * The busy guard keeps a double click from launching a second delete
 * (and a second reassignment of its wishes) while the first one is
 * still in flight (pattern of `importBusy`).
 * @param {string} categoryId
 * @param {HTMLElement|null} [button] Button to keep in a busy state.
 * @returns {Promise<void>}
 */
async function handleDeleteCategory(categoryId, button) {
  const id = trimmedText(categoryId);
  if (id === "") return;

  // A second click while the deletion is in flight is ignored.
  if (categoryDeleteBusy) return;
  categoryDeleteBusy = true;

  try {
    const category = categories.find((entry) => entry.id === id);
    if (!category || category.isSystem) {
      setMessage(els.categoryError, MESSAGES.categorySystemProtected);
      return;
    }

    const confirmation = `¿Eliminar la categoría «${category.nameEs}»? Sus deseos se moverán a «Otros».`;
    if (!confirmAction(confirmation, false)) return;

    if (button) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }

    await deleteWishlistCategory(id);
    await loadCategories();
    await refreshItems();
    showStatus(MESSAGES.categoryDeleted);
  } catch (error) {
    setMessage(
      els.categoryError,
      errorMessage(error, MESSAGES.categoryDeleteError)
    );
  } finally {
    categoryDeleteBusy = false;
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

/**
 * Handles the click of the «Eliminar» button of a category
 * (REQ-W01, delegated event).
 * @param {Event} event
 * @returns {void}
 */
function handleCategoryListClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || !els.categoryList) return;

  const button = target.closest("[data-wishlist-category-action]");
  if (!button || !els.categoryList.contains(button)) return;

  if (button.dataset.wishlistCategoryAction !== "delete") return;

  void handleDeleteCategory(button.dataset.id ?? "", button);
}

/* ------------------------------------------------------------------ */
/* Reverse import (REQ-W04, ALG-W02, AC-W07)                           */
/* ------------------------------------------------------------------ */

/**
 * Spanish summary of the reverse import (REQ-W04, ALG-W02).
 * @param {{ created?: number, skipped?: number }} result
 * @returns {string}
 */
function importSummaryMessage(result) {
  const created = Number.isFinite(result?.created) ? Number(result.created) : 0;
  const skipped = Number.isFinite(result?.skipped) ? Number(result.skipped) : 0;

  const added =
    created === 1 ? "1 añadido" : `${created} añadidos`;
  const parts = [added];

  if (skipped > 0) {
    parts.push(
      skipped === 1
        ? "1 ya estaba en la lista"
        : `${skipped} ya estaban en la lista`
    );
  }

  return `Importación completada: ${parts.join(" · ")}.`;
}

/**
 * Imports the pending items of the three libraries (REQ-W04, ALG-W02,
 * AC-W07).
 *
 * The import is idempotent: a second run creates nothing and the
 * count summary says so. The button stays in a busy state while the
 * repository works.
 * @returns {Promise<void>}
 */
async function handleImport() {
  if (importBusy) return;
  importBusy = true;

  // The guard token invalidates the answer of a view that is no longer
  // mounted: the pending import never paints over a fresh mount
  // (pattern of `catalogToken`).
  const token = viewToken;

  const button = els.importButton;
  const label = button ? button.textContent : "";
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = MESSAGES.importing;
  }

  try {
    const result = await importPendingFromLibraries();
    if (token !== viewToken) return;
    await refreshItems();
    if (token !== viewToken) return;
    showStatus(importSummaryMessage(result));
  } catch (error) {
    if (token !== viewToken) return;
    showError(error, MESSAGES.importError);
  } finally {
    importBusy = false;
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.textContent = label;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Print sheet (REQ-W08, UI-W05, AC-W12, ALG-W05)                      */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the container of the print sheet (UI-W05).
 *
 * The sheet is hidden on screen by `css/wishlist.css` and shown by
 * the `@media print` block. It is created on demand so the section
 * never grows extra DOM before the first print.
 * @returns {HTMLElement|null}
 */
function ensurePrintContainer() {
  if (els.printOutput && els.printOutput.isConnected) {
    return els.printOutput;
  }
  if (!els.root) return null;

  const container = document.createElement("div");
  container.id = "wishlist-print-output";
  container.className = "wishlist-print";
  // The sheet duplicates the visible list: it stays out of the
  // accessibility tree and only reaches the paper.
  container.setAttribute("aria-hidden", "true");

  els.root.appendChild(container);
  els.printOutput = container;

  if (els.printButton) {
    els.printButton.setAttribute("aria-controls", container.id);
  }

  return container;
}

/**
 * Paints the print sheet from the pure snapshot (UI-W05, ALG-W05).
 * @param {HTMLElement} container
 * @param {ReturnType<typeof deriveWishlistPrintSnapshot>} snapshot
 * @param {string} [generatedAt] Generation date of the print session.
 * @returns {void}
 */
function renderPrintSheet(container, snapshot, generatedAt) {
  clearNode(container);

  const stamp =
    typeof generatedAt === "string" && generatedAt !== ""
      ? generatedAt
      : snapshot.generatedAt;

  container.appendChild(
    createTextElement("h2", MESSAGES.printTitle, "wishlist-print__title")
  );
  container.appendChild(
    createTextElement(
      "p",
      `${MESSAGES.printGenerated} ${formatDateTime(stamp)}`,
      "wishlist-print__date"
    )
  );

  const sections = document.createElement("div");
  sections.className = "wishlist-print__sections";

  let total = 0;

  for (const section of snapshot.sections) {
    total += Number.isFinite(section.subtotal) ? section.subtotal : 0;

    const block = document.createElement("section");
    block.className = "wishlist-print__section";
    block.dataset.category =
      trimmedText(section.category?.id) || trimmedText(section.category?.nameEs);

    const name = trimmedText(section.category?.nameEs) ||
      trimmedText(section.category?.id);
    block.appendChild(
      createTextElement("h3", name, "wishlist-print__section-title")
    );

    const rows = document.createElement("div");
    rows.className = "wishlist-print__items";
    for (const item of section.items) {
      const row = document.createElement("p");
      row.className = "wishlist-print__item";
      row.appendChild(
        createTextElement("span", item.title, "wishlist-print__item-title")
      );
      row.appendChild(
        createTextElement(
          "span",
          item.price !== null ? formatCurrency(item.price) : "",
          "wishlist-print__item-price"
        )
      );
      rows.appendChild(row);
    }
    block.appendChild(rows);

    block.appendChild(
      createTextElement(
        "p",
        `${MESSAGES.printSubtotal} ${formatCurrency(section.subtotal)}`,
        "wishlist-print__subtotal"
      )
    );

    sections.appendChild(block);
  }

  container.appendChild(sections);

  container.appendChild(
    createTextElement(
      "p",
      `${MESSAGES.printTotal} ${formatCurrency(total)}`,
      "wishlist-print__total"
    )
  );
}

/**
 * Marks the print state: the body carries `has-print` and the header
 * the generation date (UI-W05, AC-W12).
 * @param {string} generatedAt
 * @returns {void}
 */
function markPrintState(generatedAt) {
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.add("has-print");
  }
  if (els.header) {
    els.header.dataset.generated = formatDateTime(generatedAt);
  }
}

/**
 * Removes the print state and the print sheet (UI-W05).
 * @returns {void}
 */
function clearPrintState() {
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.remove("has-print");
  }
  if (els.header) {
    delete els.header.dataset.generated;
  }
  if (els.printOutput && els.printOutput.parentNode) {
    els.printOutput.parentNode.removeChild(els.printOutput);
  }
  els.printOutput = null;
  if (els.printButton) {
    els.printButton.removeAttribute("aria-controls");
  }
  // The print session is over: the next one starts with a new date.
  printGeneratedAt = null;
}

/**
 * Cleans the print state when the print dialog closes (UI-W05).
 *
 * The browser fires `afterprint` once the paper is done, so
 * `body.has-print` and the generated date never outlive the print
 * that produced them. The unmount keeps its own cleanup
 * (`clearPrintState`), so the state is removed in both cases.
 * @returns {void}
 */
function handleAfterPrint() {
  clearPrintState();
}

/**
 * Keeps the print sheet in sync with the data, but only when it
 * already exists: before the first print the section does not grow
 * any extra DOM (UI-W05).
 * @returns {void}
 */
function syncPrintSheet() {
  if (!els.printOutput || !els.printOutput.isConnected) return;
  const snapshot = deriveWishlistPrintSnapshot(items, categories);
  // The generation date belongs to the print session, not to every
  // refresh: the first timestamp of the session is kept until the
  // sheet is cleared (`clearPrintState`), so the paper always shows
  // when the session started.
  if (printGeneratedAt === null) printGeneratedAt = snapshot.generatedAt;
  renderPrintSheet(els.printOutput, snapshot, printGeneratedAt);
  markPrintState(printGeneratedAt);
}

/**
 * Prints the wishlist (REQ-W08, UI-W05, AC-W12).
 *
 * The pure snapshot (`deriveWishlistPrintSnapshot`) is dumped into
 * the print sheet and `window.print()` is invoked over it. The styles
 * hide the navigation, the topbar, the controls and the actions, so
 * the paper only carries the listing grouped by category with its
 * subtotals and the generation date.
 * @returns {void}
 */
function handlePrint() {
  if (!els.root) return;

  const button = els.printButton;
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }

  try {
    const snapshot = deriveWishlistPrintSnapshot(items, categories);
    const container = ensurePrintContainer();
    if (container) {
      // The session keeps its first date, so printing twice does not
      // change the generation date of the sheet (UI-W05).
      if (printGeneratedAt === null) printGeneratedAt = snapshot.generatedAt;
      renderPrintSheet(container, snapshot, printGeneratedAt);
      markPrintState(printGeneratedAt);
    }

    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }

    showStatus(MESSAGES.printReady);
  } catch (error) {
    showError(error, MESSAGES.printError);
  } finally {
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

/* ------------------------------------------------------------------ */
/* Card actions                                                        */
/* ------------------------------------------------------------------ */

/**
 * Deletes an item after asking for confirmation (REQ-W02, AC-W04).
 * @param {string} itemId
 * @returns {Promise<void>}
 */
async function handleDelete(itemId) {
  const id = trimmedText(itemId);
  if (id === "") return;

  if (!confirmAction(MESSAGES.confirmDelete, false)) return;

  try {
    await deleteWishlistItem(id);
    await refreshItems();
    showStatus(MESSAGES.deleted);
  } catch (error) {
    showError(error, MESSAGES.deleteError);
  }
}

/**
 * Marks an item as purchased and promotes its real library object
 * (REQ-W05, ALG-W03, AC-W08, AC-W09).
 *
 * The promotion is idempotent: an item that is already purchased
 * performs zero writes, and a target that is already owned in the
 * library (`targetAlreadyOwned`) is not written either. The writes
 * in the library of origin belong to the repository, never to the
 * view (D-W03).
 * @param {string} itemId
 * @param {HTMLElement|null} [button] Button to keep in a busy state.
 * @returns {Promise<void>}
 */
async function handleBuy(itemId, button) {
  const id = trimmedText(itemId);
  if (id === "") return;

  const item = items.find((entry) => entry.id === id);
  if (!item) return;

  const wasPurchased = item.status === "purchased";

  // The guard token invalidates the answer of a view that is no longer
  // mounted: the promotion never paints over a fresh mount (pattern of
  // `catalogToken`).
  const token = viewToken;

  if (button) button.disabled = true;

  try {
    const result = await markWishlistItemPurchased(id);
    if (token !== viewToken) return;
    await refreshItems();
    if (token !== viewToken) return;

    if (wasPurchased) {
      showStatus(MESSAGES.alreadyPurchased);
      return;
    }
    if (result?.targetAlreadyOwned === true) {
      showStatus(MESSAGES.purchasedAlreadyOwned);
      return;
    }
    if (result?.promoted === true) {
      showStatus(MESSAGES.purchasedPromoted);
      return;
    }
    showStatus(MESSAGES.purchased);
  } catch (error) {
    if (token !== viewToken) return;
    showError(error, MESSAGES.buyError);
  } finally {
    if (button) button.disabled = false;
  }
}

/**
 * Handles the click of a button of a card (delegated event).
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleListClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || !els.list) return;

  const button = target.closest("[data-wishlist-action]");
  if (!button || !els.list.contains(button)) return;

  const action = button.dataset.wishlistAction;
  const itemId = button.dataset.id ?? "";

  if (action === "edit") {
    const item = items.find((entry) => entry.id === itemId);
    if (item) openItemDialog(item, null);
    return;
  }

  if (action === "delete") {
    await handleDelete(itemId);
    return;
  }

  if (action === "buy") {
    await handleBuy(itemId, button);
  }
}

/**
 * Handles the click of the «Añadir» button of a catalog result
 * (UI-W04, AC-W06): the item dialog opens prefilled.
 * @param {Event} event
 * @returns {void}
 */
function handleCatalogClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || !els.catalogList) return;

  const button = target.closest("[data-wishlist-catalog-add]");
  if (!button || !els.catalogList.contains(button)) return;

  const suggestion = catalogSuggestions.get(button);
  if (!suggestion) return;

  openItemDialog(null, createDraft(suggestion));
}

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

/**
 * Wires the search (UI-W04) and its mode button.
 * @returns {void}
 */
function setupSearch() {
  debouncedSearch = debounce(applySearch, SEARCH_DEBOUNCE_MS);

  if (els.search) {
    on(els.search, "input", () => {
      filters.query = controlValue(els.search);
      if (debouncedSearch) debouncedSearch();
    });
  }

  if (els.searchMode) {
    on(els.searchMode, "click", () => toggleSearchMode());
  }

  if (els.catalogList) {
    on(els.catalogList, "click", handleCatalogClick);
  }

  updateSearchModeButton();
}

/**
 * Wires the combinable filters and the sort keys (UI-W06, REQ-W06).
 * @returns {void}
 */
function setupFilters() {
  if (els.filterStatus) {
    on(els.filterStatus, "change", () => {
      const value = controlValue(els.filterStatus);
      filters.status = STATUS_FILTER_VALUES.has(value) ? value : "all";
      render();
    });
  }

  if (els.filterCategory) {
    on(els.filterCategory, "change", () => {
      filters.categoryId = controlValue(els.filterCategory) || "all";
      render();
    });
  }

  if (els.filterPriority) {
    on(els.filterPriority, "change", () => {
      const value = controlValue(els.filterPriority);
      filters.priority = PRIORITY_FILTER_VALUES.has(value) ? value : "all";
      render();
    });
  }

  if (els.sort) {
    on(els.sort, "change", () => {
      const value = controlValue(els.sort);
      sortKey = SORT_KEYS.has(value) ? value : DEFAULT_SORT_KEY;
      render();
    });
  }

  // Chip «Pendientes» (D-CX02, UI-CX06): it toggles the shared
  // `pendingFilter` state and the list is re-rendered on every change.
  if (els.pendingChip) {
    const syncChip = () => {
      if (!els.pendingChip) return;
      els.pendingChip.setAttribute("aria-pressed", String(pendingFilter));
    };

    on(els.pendingChip, "click", () => {
      togglePendingFilter();
    });

    const unsubscribe = subscribePendingFilter(() => {
      syncChip();
      render();
    });

    cleanups.push(unsubscribe);
    syncChip();
  }
}

/**
 * Wires the item dialog (UI-W03).
 * @returns {void}
 */
function setupItemDialog() {
  if (els.itemForm) {
    els.itemForm.noValidate = true;
    on(els.itemForm, "submit", (event) => {
      void handleItemSubmit(event);
    });
  }

  if (els.itemCancel) {
    on(els.itemCancel, "click", () => closeDialog(els.itemDialog));
  }

  if (els.itemDialog) {
    on(els.itemDialog, "close", () => {
      editingItemId = null;
      pendingDraft = null;
    });
  }

  // Live preview of the external cover (UI-CX05, D-CX03).
  if (els.itemCoverUrl) {
    on(els.itemCoverUrl, "input", () => {
      syncItemCoverPreview();
    });
    on(els.itemCoverUrl, "change", () => {
      syncItemCoverPreview();
    });
  }

  if (els.itemCoverPreview) {
    on(els.itemCoverPreview, "error", () => {
      const container = els.itemCoverPreview?.parentElement;
      if (container) container.classList.add(DETAIL_COVER_EMPTY_CLASS);
    });
  }
}

/**
 * Wires the category dialog (REQ-W01, ALG-W07).
 * @returns {void}
 */
function setupCategoryDialog() {
  if (els.categoryForm) {
    els.categoryForm.noValidate = true;
    on(els.categoryForm, "submit", (event) => {
      void handleCategorySubmit(event);
    });
  }

  if (els.categoryCancel) {
    on(els.categoryCancel, "click", () => closeDialog(els.categoryDialog));
  }

  if (els.categoryList) {
    on(els.categoryList, "click", handleCategoryListClick);
  }
}

/**
 * Wires the print button and the end of the print (REQ-W08, UI-W05).
 *
 * The `afterprint` listener removes the print state (`body.has-print`)
 * when the dialog closes, so the state never outlives the print that
 * produced it. It is registered with the `on()` helper, so the unmount
 * removes it again.
 * @returns {void}
 */
function setupPrint() {
  if (els.printButton) {
    on(els.printButton, "click", () => handlePrint());
  }

  if (typeof window !== "undefined") {
    on(window, "afterprint", handleAfterPrint);
  }
}

/**
 * Wires the header actions and the delegated click of the cards.
 * @returns {void}
 */
function setupActions() {
  if (els.addButton) {
    on(els.addButton, "click", () => openItemDialog(null, null));
  }

  if (els.importButton) {
    on(els.importButton, "click", () => {
      void handleImport();
    });
  }

  if (els.manageCategories) {
    on(els.manageCategories, "click", () => openCategoryDialog());
  }

  if (els.list) {
    on(els.list, "click", (event) => {
      void handleListClick(event);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Mounts the wishlist view and wires every internal listener.
 *
 * The shell (`js/app.js`) mounts the view when `#wishlist-section`
 * becomes visible and unmounts it when it is hidden (REQ-W10,
 * AC-W14).
 * @returns {void}
 */
export function mountWishlist() {
  cacheElements();
  if (!els.root) return;

  cleanups = [];
  items = [];
  categories = [];
  filters = createDefaultFilters();
  sortKey = DEFAULT_SORT_KEY;
  searchMode = SEARCH_MODE_PENDING;
  catalogGroups = [];
  catalogSuggestions = new Map();
  catalogLoading = false;
  editingItemId = null;
  pendingDraft = null;
  debouncedSearch = null;
  importBusy = false;
  categoryDeleteBusy = false;
  // A new mount starts a new print session with a new date (UI-W05).
  printGeneratedAt = null;

  // A new mount invalidates the answers of the previous one.
  viewToken += 1;

  setupSearch();
  setupFilters();
  setupItemDialog();
  setupCategoryDialog();
  setupActions();
  setupPrint();

  renderCategoryOptions();
  renderCategoryManagerList();
  renderSummary();
  renderEmptyState(0);

  void loadCategories();
  void loadItems();
}

/**
 * Removes every listener and pending request created by
 * `mountWishlist`.
 * @returns {void}
 */
export function unmountWishlist() {
  if (debouncedSearch && typeof debouncedSearch.cancel === "function") {
    debouncedSearch.cancel();
  }
  debouncedSearch = null;

  disposeScope(cleanups);
  cleanups = [];

  clearNode(els.list);
  // The pending list is restored for the next mount (UI-W04).
  if (els.list) els.list.hidden = false;
  clearNode(els.catalogList);
  catalogSuggestions = new Map();
  catalogGroups = [];
  catalogLoading = false;
  // The cleared catalog panel must not stay visible after unmount (UI-W04).
  if (els.catalogResults) els.catalogResults.hidden = true;

  items = [];
  categories = [];
  filters = createDefaultFilters();
  // A stale query must never reappear on the next mount (UI-W04).
  if (els.search) els.search.value = "";
  sortKey = DEFAULT_SORT_KEY;
  searchMode = SEARCH_MODE_PENDING;

  editingItemId = null;
  pendingDraft = null;
  importBusy = false;

  // The guard token invalidates the answers still in flight.
  catalogToken += 1;
  // The mount token invalidates the pending loads of the unmounted
  // view: they never paint over the next mount.
  viewToken += 1;

  // The print sheet and its state do not outlive the view (UI-W05).
  clearPrintState();

  closeDialog(els.itemDialog);
  closeDialog(els.categoryDialog);
}
