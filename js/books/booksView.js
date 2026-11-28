// =============================================================
// Books section view (T-B07).
//
// Scope of this task:
//   - UI-B03: catalog panel (instant search + subject chips).
//   - UI-B04: book card, shared by the catalog and the library.
//   - ALG-B05: error mapping and clean Google Books degradation.
//   - ALG-B07: 300 ms debounce, minimum length and ISBN shortcut.
//   - ALG-B12: immediate catalog add with `status:"to_read"`.
//   - REQ-B01..B03: triple integration, catalog and metadata.
//
// Conventions: ESM module, English identifiers and comments, Spanish
// (es-ES) user-facing strings, UTF-8 without BOM. Every listener
// registered here is removed again by `unmountBooks`.
//
// Blocks owned by later tasks of the chain are marked with
// `TODO(T-B0x)`:
//   - T-B08: library filters, sorting and library cards.
//   - T-B09: `<dialog id="book-detail">` (book detail).
//   - T-B10: «Notas y Citas» block inside the detail.
//   - T-B11: shelves (`Mis Estanterías`).
//   - T-B12: manual add enhancements (ISBN lookup, extra validation).
// =============================================================

import {
  browseBooksBySubject,
  isGoogleBooksConfigured,
  searchBooks,
} from "./booksApiClient.js";

import {
  CATALOG_SUBJECTS,
  STATUS_LABELS,
  computeBooksStats,
  findDuplicateBook,
} from "./booksState.js";

import {
  addFromCatalog,
  addManual,
  listBooks,
  subscribeBooks,
} from "./booksRepository.js";

/* ------------------------------------------------------------------ */
/* Constants                                                          */
/* ------------------------------------------------------------------ */

/** Debounce of the instant search (ALG-B07, NFR-B04). */
const CATALOG_DEBOUNCE_MS = 300;

/** Minimum length of a free-text catalog query (ALG-B07). */
const MIN_CATALOG_QUERY = 2;

/** Tabs of the section (UI-B01). */
const TABS = [
  { key: "catalog", tabId: "books-tab-catalog", panelId: "books-panel-catalog" },
  { key: "library", tabId: "books-tab-library", panelId: "books-panel-library" },
  {
    key: "collections",
    tabId: "books-tab-collections",
    panelId: "books-panel-collections",
  },
];

/**
 * Spanish messages for the Open Library error codes (ALG-B05).
 * Google Books errors never reach this map: they are swallowed by the
 * API client because Google is only an enrichment.
 */
const OPEN_LIBRARY_MESSAGES = Object.freeze({
  NETWORK:
    "No se pudo conectar con Open Library. Puedes añadir el libro manualmente.",
  HTTP_429:
    "No se pudo conectar con Open Library. Puedes añadir el libro manualmente.",
  HTTP_404:
    "Libro no encontrado en Open Library. Puedes añadirlo manualmente.",
  PARSE:
    "Respuesta no válida de Open Library. Puedes añadir el libro manualmente.",
  ISBN_NOT_FOUND:
    "No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente.",
});

/** Fallback message for an unknown error of the catalog (ALG-B05). */
const OPEN_LIBRARY_FALLBACK_MESSAGE =
  "No se pudo conectar con Open Library. Puedes añadir el libro manualmente.";

/** Informative notice shown when Google Books is not configured (ALG-B05). */
const GOOGLE_BOOKS_WARNING_MESSAGE =
  "Google Books no está configurado: se usa solo Open Library.";

/** Placeholder shown while the catalog answers. */
const CATALOG_LOADING_MESSAGE = "Buscando libros…";

/**
 * Milliseconds waited for the real-time library snapshot before it is
 * read directly with `listBooks` (D-B04).
 */
const LIBRARY_READY_TIMEOUT_MS = 4000;

/** Placeholder shown while the library answers. */
const LIBRARY_LOADING_MESSAGE = "Cargando tu biblioteca…";

/** Label of the «Añadir» button of a catalog card (UI-B04). */
const ADD_LABEL = "Añadir";

/** Label of the «Añadir» button while the write is in flight. */
const ADDING_LABEL = "Añadiendo…";

/** Label of the «Añadir» button when the book is already in the library. */
const IN_LIBRARY_LABEL = "En biblioteca";

/** Success notice after adding a book from the catalog. */
const ADD_SUCCESS_MESSAGE = "Libro añadido a tu biblioteca.";

/** Error notice after a failed catalog add. */
const ADD_ERROR_MESSAGE = "No se pudo añadir el libro a tu biblioteca.";

/** Error notice when the library cannot be loaded. */
const SECTION_ERROR_MESSAGE = "No se pudo cargar la sección de libros.";

/** Error notice when the manual add has no title (UI-B10). */
const MANUAL_TITLE_ERROR_MESSAGE = "El título es obligatorio.";

/** Success notice after a manual add (UI-B10). */
const MANUAL_SUCCESS_MESSAGE = "Libro añadido a tu biblioteca.";

/** Error notice after a failed manual add (UI-B10). */
const MANUAL_ERROR_MESSAGE = "No se pudo añadir el libro a tu biblioteca.";

/** Value shown when a datum is unknown (AC-B41). */
const EMPTY_VALUE = "—";

/** Title shown when the catalog does not return a title. */
const UNKNOWN_TITLE = "Sin título";

/* ------------------------------------------------------------------ */
/* Module state                                                       */
/* ------------------------------------------------------------------ */

/** @type {Record<string, HTMLElement|null>} Cached section elements. */
const els = {};

/** @type {Array<() => void>} Pending cleanups of `mountBooks`. */
let cleanups = [];

/** @type {Array<Record<string, unknown>>} Library snapshot (ALG-B11). */
let library = [];

/**
 * @type {Array<Record<string, unknown>>} Catalog items added during the
 *   session. They count as "already in the library" before the snapshot
 *   arrives (AC-B38).
 */
let addedItems = [];

/** @type {boolean} `true` when the library snapshot has arrived. */
let libraryLoaded = false;

/**
 * @type {Promise<Array<Record<string, unknown>>|null>|null} Resolves with
 *   the first snapshot of the subscription, or `null` when the view is
 *   unmounted before the snapshot arrives (D-B04).
 */
let libraryReadyPromise = null;

/**
 * @type {((snapshot: Array<Record<string, unknown>>|null) => void)|null}
 *   Resolver of `libraryReadyPromise`.
 */
let libraryReadyResolve = null;

/** @type {string} Key of the visible tab. */
let activeTab = "catalog";

/** @type {number} Guard token of the catalog requests (ALG-B07). */
let searchToken = 0;

/** @type {number} Counter of the rendered cards (unique ids). */
let cardCounter = 0;

/**
 * @type {WeakMap<HTMLElement, Record<string, unknown>>} Catalog item of
 *   every «Añadir» button.
 */
const catalogItems = new WeakMap();

/** @type {((...args: any[]) => void) & { cancel: () => void }|null} */
let debouncedCatalogSearch = null;

/* ------------------------------------------------------------------ */
/* Generic helpers                                                    */
/* ------------------------------------------------------------------ */

/**
 * Reads an element by id.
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
 * Registers a DOM listener and remembers how to remove it.
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 */
function on(target, type, handler) {
  if (!target) return;
  target.addEventListener(type, handler);
  cleanups.push(() => target.removeEventListener(type, handler));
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
 * Resolves after the given milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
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
 * Finds a templated part by its `data-book-role` attribute.
 * @param {HTMLElement|null} root
 * @param {string} role
 * @returns {HTMLElement|null}
 */
function findRole(root, role) {
  if (!root) return null;
  if (root.getAttribute("data-book-role") === role) return root;
  return root.querySelector(`[data-book-role="${role}"]`);
}

/**
 * Reads the value of a form control.
 * @param {HTMLInputElement|HTMLSelectElement|null} control
 * @returns {string}
 */
function controlValue(control) {
  if (!control) return "";
  return String(control.value ?? "");
}

/**
 * Reads a number of a form control, or null when it is empty.
 * @param {HTMLInputElement|null} control
 * @returns {number|null}
 */
function controlNumber(control) {
  const raw = controlValue(control).trim();
  if (raw === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * `true` when the value is a plain object.
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/* ------------------------------------------------------------------ */
/* Formatting                                                         */
/* ------------------------------------------------------------------ */

const esIntegerFormatter = new Intl.NumberFormat("es-ES");
const esDecimalFormatter = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * Formats an integer in Spanish («1.205»).
 * @param {unknown} value
 * @returns {string}
 */
function formatIntegerEs(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return esIntegerFormatter.format(value);
  }
  if (typeof value === "string" && value.trim() !== "") return value;
  return EMPTY_VALUE;
}

/**
 * Formats the external rating in Spanish with one decimal («4,3»).
 * @param {unknown} value
 * @returns {string}
 */
function formatExternalRating(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return EMPTY_VALUE;
  return esDecimalFormatter.format(value);
}

/**
 * Formats the number of external ratings («1.205»).
 * @param {unknown} value
 * @returns {string}
 */
function formatRatingsCount(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return esIntegerFormatter.format(value);
}

/* ------------------------------------------------------------------ */
/* Element cache                                                      */
/* ------------------------------------------------------------------ */

function cacheElements() {
  els.root = byId("books-section");

  els.error = byId("books-error");
  els.gbWarning = byId("books-gb-warning");

  els.statsRead = byId("books-stats-read");
  els.statsReading = byId("books-stats-reading");
  els.statsOwned = byId("books-stats-owned");
  els.statsPages = byId("books-stats-pages");
  els.statsAvgUser = byId("books-stats-avg-user");
  els.statsAvgExternal = byId("books-stats-avg-external");

  els.tabCatalog = byId("books-tab-catalog");
  els.tabLibrary = byId("books-tab-library");
  els.tabCollections = byId("books-tab-collections");
  els.panelCatalog = byId("books-panel-catalog");
  els.panelLibrary = byId("books-panel-library");
  els.panelCollections = byId("books-panel-collections");

  els.catalogSearch = byId("books-catalog-search");
  els.catalogError = byId("books-catalog-error");
  els.catalogResults = byId("books-catalog-results");
  els.catalogGrid = byId("books-catalog-grid");
  els.catalogEmpty = byId("books-catalog-empty");
  els.catalogGenres = byId("books-catalog-genres");

  els.libraryGrid = byId("books-library-grid");
  els.libraryEmpty = byId("books-library-empty");
  els.libraryCount = byId("books-library-count");

  els.manualOpen = byId("books-manual-open");
  els.manualForm = byId("books-manual-form");
  els.manualTitle = byId("books-manual-title");
  els.manualAuthor = byId("books-manual-author");
  els.manualIsbn = byId("books-manual-isbn");
  els.manualPages = byId("books-manual-pages");
  els.manualYear = byId("books-manual-year");
  els.manualStatus = byId("books-manual-status");
  els.manualFormat = byId("books-manual-format");
  els.manualError = byId("books-manual-error");
  els.manualSubmit = byId("books-manual-submit");
  els.isbnError = byId("books-isbn-error");

  // The success notice is created by the view: `index.html` only ships
  // the error nodes (`role="alert"`) and the Google Books notice
  // (`role="status"`), whose text must stay untouched (AC-B01).
  els.status = null;
}

/* ------------------------------------------------------------------ */
/* Notices                                                            */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the `role="status"` node of the section. It has no id:
 * the stable ids of `index.html` are never invented here.
 * @returns {HTMLElement|null}
 */
function ensureStatusNode() {
  if (els.status) return els.status;

  const node = document.createElement("p");
  node.className = "books-message books-message--status";
  node.setAttribute("role", "status");
  node.hidden = true;

  const anchor = els.error;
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
 * Shows a repository error (session, validation) in the section notice.
 * @param {unknown} error
 */
function showRepositoryError(error) {
  const source = isPlainObject(error) ? error : {};
  const message =
    typeof source.message === "string" && source.message.trim() !== ""
      ? source.message
      : SECTION_ERROR_MESSAGE;
  setMessage(els.error, message);
}

/**
 * Stable error code of an API error.
 * @param {unknown} error
 * @returns {string}
 */
function errorCode(error) {
  if (!isPlainObject(error)) return "";
  const code = error.code;
  return typeof code === "string" ? code : "";
}

/**
 * Spanish message of an API error (ALG-B05).
 * @param {unknown} error
 * @returns {string}
 */
function messageForApiError(error) {
  const code = errorCode(error);
  if (code !== "" && OPEN_LIBRARY_MESSAGES[code]) {
    return OPEN_LIBRARY_MESSAGES[code];
  }
  return OPEN_LIBRARY_FALLBACK_MESSAGE;
}

/**
 * Shows an API error in the catalog error line (ALG-B05, AC-B06).
 * @param {unknown} error
 */
function showCatalogError(error) {
  showAlertNotice(messageForApiError(error));
}

/* ------------------------------------------------------------------ */
/* Tabs (UI-B01)                                                      */
/* ------------------------------------------------------------------ */

/**
 * Tab and panel elements of the section.
 * @returns {Array<{ entry: { key: string, tabId: string, panelId: string }, tab: HTMLElement|null, panel: HTMLElement|null }>}
 */
function tabElements() {
  return TABS.map((entry) => ({
    entry,
    tab: byId(entry.tabId),
    panel: byId(entry.panelId),
  }));
}

/**
 * Activates a tab and its panel.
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

  if (key === "library") renderLibrary();
  // TODO(T-B11): render the shelves of «Mis Estanterías».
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

function setupTabs() {
  for (const { key, tabId } of TABS) {
    const tab = byId(tabId);
    if (!tab) continue;
    on(tab, "click", () => activateTab(key));
    on(tab, "keydown", handleTabKeydown);
  }
  activateTab("catalog");
}

/* ------------------------------------------------------------------ */
/* Stats (UI-B02, ALG-B01)                                             */
/* ------------------------------------------------------------------ */

/**
 * Renders the six values of the statistics bar. An empty library shows
 * «—» in every box (AC-B41).
 * @param {Record<string, unknown>} stats
 */
function renderStats(stats) {
  const data = isPlainObject(stats) ? stats : {};
  setText(els.statsRead, String(data.readCount ?? EMPTY_VALUE));
  setText(els.statsReading, String(data.readingCount ?? EMPTY_VALUE));
  setText(els.statsOwned, String(data.ownedCount ?? EMPTY_VALUE));
  setText(els.statsPages, formatIntegerEs(data.totalPagesRead));
  setText(els.statsAvgUser, String(data.avgUserRating ?? EMPTY_VALUE));
  setText(els.statsAvgExternal, String(data.avgExternalRating ?? EMPTY_VALUE));
}

/* ------------------------------------------------------------------ */
/* Book cards (UI-B04)                                                */
/* ------------------------------------------------------------------ */

/**
 * Stable key of a book: the Open Library key, the Google Books id, the
 * document id or the ISBN-13.
 * @param {Record<string, unknown>} item
 * @returns {string}
 */
function cardKey(item) {
  const source = isPlainObject(item) ? item : {};
  const candidates = ["openLibraryKey", "googleBooksId", "id", "isbn13"];
  for (const key of candidates) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "book";
}

/**
 * Gives unique ids to a cloned card and repairs the references to them
 * (`for`, `aria-labelledby`, `aria-controls`).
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
 * `true` when the catalog item is already in the library: the snapshot
 * is checked with `findDuplicateBook` (ALG-B10) and the items added
 * during the session are checked as well (AC-B38).
 * @param {Record<string, unknown>} item
 * @returns {boolean}
 */
function isInLibrary(item) {
  if (findDuplicateBook(library, item) !== null) return true;
  return findDuplicateBook(addedItems, item) !== null;
}

/**
 * Creates a book card for the catalog or the library.
 * @param {Record<string, unknown>} item Catalog item or library document.
 * @param {"catalog"|"library"} mode
 * @returns {HTMLElement|null}
 */
function createBookCard(item, mode) {
  const root = cloneTemplate("book-card-template");
  if (!root) return null;

  const card = findRole(root, "card") || root;
  const source = isPlainObject(item) ? item : {};
  const suffix = `${cardKey(source).replace(/[^A-Za-z0-9_-]+/g, "-")}-${++cardCounter}`;
  uniquifyIds(root, suffix);

  const titleElement = findRole(root, "title");
  const authorElement = findRole(root, "author");
  const yearElement = findRole(root, "year");
  const ratingElement = findRole(root, "rating");
  const coverElement = findRole(root, "cover");
  const statusElement = findRole(root, "status");
  const ownedElement = findRole(root, "owned");
  const progressElement = findRole(root, "progress");
  const progressBar = findRole(root, "progress-bar");
  const progressFill = findRole(root, "progress-fill");
  const progressText = findRole(root, "progress-text");
  const openElement = findRole(root, "open");
  const addElement = findRole(root, "add");
  const favoriteElement = findRole(root, "favorite");
  const favoriteLabel = findRole(root, "favorite-label");
  const pageField = findRole(root, "page-field");
  const pageInput = findRole(root, "page");
  const pageApply = findRole(root, "page-apply");

  const title =
    typeof source.title === "string" && source.title.trim() !== ""
      ? source.title.trim()
      : UNKNOWN_TITLE;
  const authors = Array.isArray(source.authors)
    ? source.authors.filter(
        (author) => typeof author === "string" && author.trim() !== ""
      )
    : [];
  const publishYear =
    typeof source.publishYear === "number" && Number.isFinite(source.publishYear)
      ? String(source.publishYear)
      : EMPTY_VALUE;

  if (titleElement) setText(titleElement, title);
  if (authorElement) setText(authorElement, authors.join(", "));
  if (yearElement) setText(yearElement, publishYear);

  // Cover (API-B07, AC-B05): the placeholder of `css/books.css` is used
  // when there is no cover, and a broken cover never reaches the network
  // twice (D-B06).
  if (coverElement) {
    const cover = typeof source.coverUrl === "string" ? source.coverUrl.trim() : "";
    if (coverElement.tagName === "IMG") {
      if (cover !== "") {
        coverElement.setAttribute("src", cover);
        coverElement.setAttribute("alt", `Portada de ${title}`);
        coverElement.removeAttribute("data-missing");
        on(coverElement, "error", () => {
          coverElement.setAttribute("data-missing", "true");
        });
      } else {
        coverElement.setAttribute("data-missing", "true");
        coverElement.setAttribute("alt", "");
      }
    } else if (cover !== "") {
      coverElement.style.backgroundImage = `url("${cover}")`;
      coverElement.setAttribute("aria-label", `Portada de ${title}`);
    }
  }

  // External rating (UI-B04): «★ 4,3 (1.205)» when there is a rating.
  if (ratingElement) {
    const rating =
      typeof source.externalRating === "number" &&
      Number.isFinite(source.externalRating)
        ? source.externalRating
        : null;
    const count = formatRatingsCount(source.ratingsCount);
    if (rating === null) {
      setText(ratingElement, "");
      setVisible(ratingElement, false);
    } else {
      setText(
        ratingElement,
        count === "" ? `★ ${formatExternalRating(rating)}` : `★ ${formatExternalRating(rating)} (${count})`
      );
      setVisible(ratingElement, true);
    }
  }

  // Status badge in Spanish (UI-B11). In the catalog it only appears
  // when the book is already in the library.
  if (statusElement) {
    const entry = mode === "library" ? source : findDuplicateBook(library, item);
    const statusKey =
      isPlainObject(entry) && typeof entry.status === "string" ? entry.status : "";
    const label = statusKey && STATUS_LABELS[statusKey] ? STATUS_LABELS[statusKey] : "";
    setText(statusElement, label);
    setVisible(statusElement, label !== "");
    if (statusKey) statusElement.setAttribute("data-status", statusKey);
  }

  // «En propiedad» badge (UI-B04).
  if (ownedElement) {
    const owned = source.owned === true;
    setText(ownedElement, owned ? "En propiedad" : "");
    setVisible(ownedElement, owned);
  }

  // Progress bar (AC-B12): hidden when the total pages are unknown.
  if (progressElement) {
    const percent =
      typeof source.progressPercent === "number" &&
      Number.isFinite(source.progressPercent)
        ? Math.min(Math.max(Math.round(source.progressPercent), 0), 100)
        : null;
    setVisible(progressElement, percent !== null);
    if (percent !== null) {
      if (progressBar) progressBar.setAttribute("aria-valuenow", String(percent));
      if (progressFill) progressFill.style.width = `${percent}%`;
      if (progressText) setText(progressText, `${percent} %`);
    }
  }

  if (openElement) {
    on(openElement, "click", () => {
      // TODO(T-B09): opens the `<dialog id="book-detail">` dialog.
      void openBookDetail(item, mode, openElement);
    });
  }

  if (addElement) {
    if (addElement.tagName === "BUTTON") addElement.type = "button";
    const inLibrary = isInLibrary(item);
    addElement.disabled = inLibrary;
    setText(addElement, inLibrary ? IN_LIBRARY_LABEL : ADD_LABEL);
    setVisible(addElement, mode === "catalog");
    if (mode === "catalog") {
      catalogItems.set(addElement, item);
      on(addElement, "click", () => {
        void handleAddToLibrary(addElement);
      });
    }
  }

  if (favoriteElement) {
    if (favoriteElement.tagName === "BUTTON") {
      favoriteElement.type = "button";
      const favorite = source.isFavorite === true;
      favoriteElement.setAttribute("aria-pressed", favorite ? "true" : "false");
      if (favoriteLabel) {
        setText(favoriteLabel, favorite ? "Quitar favorito" : "Favorito");
      }
      setVisible(favoriteElement, mode === "library");
      // TODO(T-B08): toggles `isFavorite` with an immediate write.
    }
  }

  if (pageField) {
    setVisible(pageField, mode === "library");
    if (pageInput) pageInput.value = String(source.currentPage ?? 0);
    // TODO(T-B08): updates `currentPage` with an immediate write.
  }

  if (pageApply) {
    // TODO(T-B08): updates `currentPage` with an immediate write.
  }

  return card;
}

/**
 * Snapshot used to deduplicate a catalog add (D-B04, AC-B38). The
 * real-time subscription is awaited first; if it does not answer, the
 * collection is read once with `listBooks` so the dedup never runs
 * against an empty snapshot.
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
async function ensureLibrarySnapshot() {
  if (libraryLoaded) return library;

  const ready = libraryReadyPromise;
  if (ready) {
    const timeout = delay(LIBRARY_READY_TIMEOUT_MS).then(() => null);
    const snapshot = await Promise.race([ready, timeout]);
    if (Array.isArray(snapshot)) return snapshot;
  }

  const books = await listBooks();
  const snapshot = Array.isArray(books) ? books : [];
  library = snapshot;
  libraryLoaded = true;
  return snapshot;
}

/**
 * Adds a catalog book to the library with `status:"to_read"`
 * (ALG-B12, AC-B38).
 * @param {HTMLElement} button
 */
async function handleAddToLibrary(button) {
  const item = catalogItems.get(button);
  if (!item || !button) return;

  button.disabled = true;
  setText(button, ADDING_LABEL);

  try {
    // The snapshot must be loaded before the add (D-B04, AC-B38): the
    // dedup runs against the complete library, never against an empty
    // one, so a manual document is never duplicated.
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

/**
 * Refreshes the «Añadir» buttons of the visible catalog cards (AC-B38).
 */
function refreshCatalogAddButtons() {
  if (!els.catalogGrid) return;
  const buttons = els.catalogGrid.querySelectorAll('[data-book-role="add"]');
  buttons.forEach((button) => {
    const item = catalogItems.get(button);
    if (!item) return;
    const inLibrary = isInLibrary(item);
    button.disabled = inLibrary;
    setText(button, inLibrary ? IN_LIBRARY_LABEL : ADD_LABEL);
  });
}

/**
 * Opens the detail dialog of a book (UI-B06).
 * TODO(T-B09): the dialog shows the metadata and the tracking block.
 * @param {Record<string, unknown>} item
 * @param {"catalog"|"library"} mode
 * @param {HTMLElement|null} trigger
 * @returns {Promise<void>}
 */
async function openBookDetail(item, mode, trigger) {
  // TODO(T-B09)
}

/* ------------------------------------------------------------------ */
/* Catalog (UI-B03, ALG-B05, ALG-B07)                                  */
/* ------------------------------------------------------------------ */

/**
 * Normalizes an ISBN typed by the user (separators removed).
 * @param {unknown} raw
 * @returns {string}
 */
function normalizeIsbnInput(raw) {
  return String(raw ?? "")
    .replace(/[-\s]/g, "")
    .toUpperCase();
}

/**
 * `true` when the text is a complete ISBN-10 or ISBN-13 (AC-B07).
 * @param {unknown} raw
 * @returns {boolean}
 */
function isCompleteIsbn(raw) {
  const normalized = normalizeIsbnInput(raw);
  return /^\d{9}[\dX]$/.test(normalized) || /^\d{13}$/.test(normalized);
}

/**
 * `true` when the query is worth searching: two characters at least, or
 * a complete ISBN-10/ISBN-13 (ALG-B07).
 * @param {unknown} raw
 * @returns {boolean}
 */
function shouldSearch(raw) {
  const trimmed = String(raw ?? "").trim();
  if (trimmed === "") return false;
  if (isCompleteIsbn(trimmed)) return true;
  return trimmed.length >= MIN_CATALOG_QUERY;
}

/**
 * Renders a placeholder message inside a grid.
 * @param {HTMLElement|null} grid
 * @param {string} text
 */
function renderPlaceholder(grid, text) {
  if (!grid) return;
  clearNode(grid);
  grid.appendChild(createTextElement("p", text, "books-empty"));
  setVisible(grid, true);
}

/**
 * Renders the catalog results inside the grid.
 * @param {Array<Record<string, unknown>>} items
 * @param {string} label Label used in the empty message.
 */
function renderCatalogItems(items, label) {
  if (!els.catalogGrid) return;
  clearNode(els.catalogGrid);

  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    setVisible(els.catalogGrid, false);
    setMessage(els.catalogEmpty, `Sin resultados para «${label}».`);
    return;
  }

  setMessage(els.catalogEmpty, "");
  for (const item of list) {
    const card = createBookCard(item, "catalog");
    if (card) els.catalogGrid.appendChild(card);
  }
  setVisible(els.catalogGrid, true);
}

/**
 * Marks the active subject chip (`aria-pressed`).
 * @param {HTMLElement|null} chip
 */
function setActiveChip(chip) {
  if (!els.root) return;
  const chips = els.root.querySelectorAll('[data-book-role="chip"]');
  chips.forEach((node) => {
    node.setAttribute("aria-pressed", node === chip ? "true" : "false");
  });
}

/**
 * Subject query of a chip. The markup (`data-subject`) wins; the
 * `CATALOG_SUBJECTS` entry of `booksState.js` is the fallback.
 * @param {HTMLElement} chip
 * @returns {string}
 */
function subjectForChip(chip) {
  const fromMarkup = chip.getAttribute("data-subject");
  if (typeof fromMarkup === "string" && fromMarkup.trim() !== "") {
    return fromMarkup.trim();
  }
  const id = chip.getAttribute("data-subject-id") || "";
  const entry = CATALOG_SUBJECTS.find((subject) => subject.id === id);
  return entry ? entry.query : "";
}

/**
 * Runs the instant search of the catalog (token guarded).
 * @param {string} query
 */
async function performCatalogSearch(query) {
  const token = ++searchToken;
  const trimmed = String(query ?? "").trim();

  if (!shouldSearch(trimmed)) {
    setVisible(els.catalogResults, false);
    setVisible(els.catalogGenres, true);
    setMessage(els.catalogError, "");
    setMessage(els.catalogEmpty, "");
    clearNode(els.catalogGrid);
    setActiveChip(null);
    return;
  }

  setMessage(els.catalogError, "");
  // With an active search the subjects are hidden (AC-B03).
  setVisible(els.catalogGenres, false);
  setVisible(els.catalogResults, true);
  setActiveChip(null);
  renderPlaceholder(els.catalogGrid, CATALOG_LOADING_MESSAGE);

  try {
    const items = await searchBooks(trimmed);
    if (token !== searchToken) return;
    renderCatalogItems(items, trimmed);
  } catch (error) {
    if (token !== searchToken) return;
    clearNode(els.catalogGrid);
    setVisible(els.catalogGrid, false);
    setMessage(els.catalogEmpty, "");
    showCatalogError(error);
  }
}

/**
 * Loading placeholder of a subject browse (UI-B03): the theme is named
 * so the user knows what is being searched.
 * @param {string} label
 * @returns {string}
 */
function subjectLoadingMessage(label) {
  const text = String(label ?? "").trim();
  if (text === "") return CATALOG_LOADING_MESSAGE;
  return `Buscando temática «${text}»…`;
}

/**
 * Browses the catalog by subject (API-B02, AC-B03).
 * @param {HTMLElement} chip
 */
async function browseCatalogSubject(chip) {
  const subject = subjectForChip(chip);
  if (subject === "") return;

  const label = (chip.textContent || subject).trim();
  const token = ++searchToken;
  setActiveChip(chip);
  if (els.catalogSearch) els.catalogSearch.value = "";
  setMessage(els.catalogError, "");
  setVisible(els.catalogResults, true);
  renderPlaceholder(els.catalogGrid, subjectLoadingMessage(label));

  try {
    const items = await browseBooksBySubject(subject);
    if (token !== searchToken) return;
    renderCatalogItems(items, label);
  } catch (error) {
    if (token !== searchToken) return;
    clearNode(els.catalogGrid);
    setVisible(els.catalogGrid, false);
    setMessage(els.catalogEmpty, "");
    showCatalogError(error);
  }
}

/**
 * Wires the instant search and the subject chips of the catalog.
 */
function setupCatalog() {
  if (els.catalogSearch) {
    debouncedCatalogSearch = debounce((value) => {
      void performCatalogSearch(value);
    }, CATALOG_DEBOUNCE_MS);

    on(els.catalogSearch, "input", (event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      debouncedCatalogSearch(target ? target.value : "");
    });

    on(els.catalogSearch, "keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (debouncedCatalogSearch && debouncedCatalogSearch.cancel) {
        debouncedCatalogSearch.cancel();
      }
      void performCatalogSearch(controlValue(els.catalogSearch));
    });
  }

  if (els.root) {
    const chips = els.root.querySelectorAll('[data-book-role="chip"]');
    chips.forEach((chip) => {
      on(chip, "click", () => {
        void browseCatalogSubject(chip);
      });
    });
  }

  setVisible(els.catalogResults, false);
  setVisible(els.catalogGenres, true);

  // Google Books is an optional enrichment: without a key there are zero
  // requests to `googleapis.com` and the notice explains it (AC-B01,
  // AC-B42).
  if (isGoogleBooksConfigured()) {
    setMessage(els.gbWarning, "");
  } else {
    setMessage(els.gbWarning, GOOGLE_BOOKS_WARNING_MESSAGE);
  }
}

/* ------------------------------------------------------------------ */
/* Library (UI-B05, T-B08)                                             */
/* ------------------------------------------------------------------ */

/**
 * Renders the library panel.
 * TODO(T-B08): filters, sorting, counter and library cards replace this
 * placeholder.
 */
function renderLibrary() {
  if (!els.libraryGrid) return;
  if (libraryLoaded) {
    clearNode(els.libraryGrid);
    return;
  }
  clearNode(els.libraryGrid);
  renderPlaceholder(els.libraryGrid, LIBRARY_LOADING_MESSAGE);
}

/* ------------------------------------------------------------------ */
/* Manual add (UI-B10, T-B12)                                          */
/* ------------------------------------------------------------------ */

/**
 * Shows or hides the manual add form.
 */
function toggleManualForm() {
  if (!els.manualForm || !els.manualOpen) return;
  const visible = els.manualForm.hidden;
  els.manualForm.hidden = !visible;
  els.manualOpen.setAttribute("aria-expanded", visible ? "true" : "false");
  els.manualOpen.setAttribute("aria-controls", "books-manual-form");
  if (visible && els.manualTitle && typeof els.manualTitle.focus === "function") {
    els.manualTitle.focus();
  }
}

/**
 * Splits the authors of the manual form into an array (UI-B10). The
 * field accepts comma separated names: a single string would be stored
 * as one single author.
 * @param {unknown} raw
 * @returns {string[]}
 */
function splitAuthors(raw) {
  const text = String(raw ?? "").trim();
  if (text === "") return [];

  const authors = [];
  for (const part of text.split(",")) {
    const name = part.trim();
    if (name === "" || authors.includes(name)) continue;
    authors.push(name);
  }
  return authors;
}

/**
 * Adds a book manually, without network (REQ-B01, AC-B08).
 * @returns {Promise<void>}
 */
async function handleManualSubmit() {
  setMessage(els.manualError, "");
  setMessage(els.isbnError, "");

  const title = controlValue(els.manualTitle).trim();
  if (title === "") {
    setMessage(els.manualError, MANUAL_TITLE_ERROR_MESSAGE);
    return;
  }

  // TODO(T-B12): lookup by ISBN with `lookupIsbn` and its
  // «books-isbn-error» notice before the manual add.
  const status = controlValue(els.manualStatus) || "to_read";
  const format = controlValue(els.manualFormat);

  if (els.manualSubmit) els.manualSubmit.disabled = true;
  try {
    await addManual({
      title,
      authors: splitAuthors(controlValue(els.manualAuthor)),
      isbn: controlValue(els.manualIsbn).trim(),
      totalPages: controlNumber(els.manualPages),
      publishYear: controlNumber(els.manualYear),
      status,
      format: format === "" ? null : format,
    });
    if (els.manualForm) els.manualForm.reset();
    showStatusNotice(MANUAL_SUCCESS_MESSAGE);
  } catch (error) {
    const source = isPlainObject(error) ? error : {};
    const message =
      typeof source.message === "string" && source.message.trim() !== ""
        ? source.message
        : MANUAL_ERROR_MESSAGE;
    setMessage(els.manualError, message);
  } finally {
    if (els.manualSubmit) els.manualSubmit.disabled = false;
  }
}

/**
 * Wires the manual add form. It stays operative even when the catalog
 * fails (AC-B06).
 */
function setupManualForm() {
  if (els.manualOpen) {
    els.manualOpen.setAttribute("aria-controls", "books-manual-form");
    els.manualOpen.setAttribute(
      "aria-expanded",
      els.manualForm && els.manualForm.hidden ? "false" : "true"
    );
    on(els.manualOpen, "click", toggleManualForm);
  }

  if (els.manualForm) {
    // The Spanish notices of the section replace the native validation
    // of the browser (`required`).
    els.manualForm.noValidate = true;
    on(els.manualForm, "submit", (event) => {
      event.preventDefault();
      void handleManualSubmit();
    });
  }
}

/* ------------------------------------------------------------------ */
/* Repository subscription                                             */
/* ------------------------------------------------------------------ */

/**
 * Handles the library snapshot: stats, catalog buttons and library.
 * @param {Array<Record<string, unknown>>} snapshot
 */
function handleLibrary(snapshot) {
  library = Array.isArray(snapshot) ? snapshot : [];
  libraryLoaded = true;
  if (libraryReadyResolve) {
    const resolve = libraryReadyResolve;
    libraryReadyResolve = null;
    resolve(library);
  }
  renderStats(computeBooksStats(library));
  refreshCatalogAddButtons();
  renderLibrary();
}

/**
 * Handles a subscription error of the library.
 * @param {unknown} error
 */
function handleLibraryError(error) {
  showRepositoryError(error);
}

/**
 * Subscribes to the library of the user.
 */
function subscribeToLibrary() {
  try {
    const unsubscribe = subscribeBooks(handleLibrary, handleLibraryError);
    if (typeof unsubscribe === "function") cleanups.push(unsubscribe);
  } catch (error) {
    showRepositoryError(error);
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

/**
 * Mounts the books view and wires every internal listener.
 */
export function mountBooks() {
  cacheElements();
  if (!els.root) return;

  cleanups = [];
  library = [];
  addedItems = [];
  libraryLoaded = false;
  libraryReadyPromise = new Promise((resolve) => {
    libraryReadyResolve = resolve;
  });
  activeTab = "catalog";
  searchToken = 0;
  cardCounter = 0;
  els.status = null;

  setupTabs();
  setupCatalog();
  setupManualForm();

  subscribeToLibrary();

  renderStats(computeBooksStats([]));
}

/**
 * Removes every listener and subscription created by `mountBooks`.
 */
export function unmountBooks() {
  if (debouncedCatalogSearch && debouncedCatalogSearch.cancel) {
    debouncedCatalogSearch.cancel();
  }
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    try {
      cleanup();
    } catch (error) {
      // A failing cleanup never blocks the rest.
    }
  }
  clearNode(els.catalogGrid);
  clearNode(els.libraryGrid);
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
  searchToken = 0;
  els.status = null;
}
