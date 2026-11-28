/**
 * @file Games section view: catalog, library and collections.
 *
 * Covers UI-G01..UI-G05 (tabs, stats, catalog, cards, library), ALG-G01
 * (stats), ALG-G02 (library filters and sort), ALG-G04 (Steam sync),
 * ALG-G05 (RAWG notices), REQ-G12 (library), REQ-G13 (filters and sort),
 * REQ-G14 (Steam sync) and D-G06 (SteamID64 in `localStorage`).
 *
 * Conventions: ESM module, English code and comments, Spanish UI strings,
 * UTF-8 without BOM. Every listener registered here is removed again by
 * `unmountGames`.
 */

import {
  searchGames,
  fetchPopular,
  fetchTopRated,
  fetchRecentReleases,
  isRawgConfigured,
  isSteamConfigured,
  validateSteamId,
  GamesApiError,
} from './gamesApiClient.js';
import {
  computeGamesStats,
  filterGames,
  sortGames,
  normalizeGameDoc,
  statusLabel,
  SORT_OPTIONS,
  DEFAULT_SORT_KEY,
  LIBRARY_STATUS_OPTIONS,
  LIBRARY_OWNED_OPTIONS,
  PLATFORM_OPTIONS,
  GENRE_LABELS_ES,
  DEFAULT_LIBRARY_FILTERS,
} from './gamesState.js';
import {
  subscribeGames,
  subscribeCollections,
  addFromRawg,
  setFavorite,
  syncSteamLibrary,
  listCollections,
} from './gamesRepository.js';

/* ------------------------------------------------------------------ */
/* Constants                                                          */
/* ------------------------------------------------------------------ */

const CATALOG_DEBOUNCE_MS = 300;
const LIBRARY_DEBOUNCE_MS = 200;
const MIN_CATALOG_QUERY = 2;

const TABS = [
  { key: 'catalog', tabId: 'games-tab-catalog', panelId: 'games-panel-catalog' },
  { key: 'library', tabId: 'games-tab-library', panelId: 'games-panel-library' },
  { key: 'collections', tabId: 'games-tab-collections', panelId: 'games-panel-collections' },
];

/** ALG-G05 notice mapping (Spanish, verbatim from the spec). */
const RAWG_MESSAGES = {
  NO_API_KEY: 'Falta la clave de la API de RAWG: exploración desactivada.',
  HTTP_401: 'La clave de RAWG no es válida: revísala en js/config.js.',
  HTTP_404: 'Juego no encontrado en RAWG. Puedes añadirlo manualmente.',
  HTTP_429: 'No se pudo conectar con RAWG. Puedes añadir el juego manualmente.',
  NETWORK: 'No se pudo conectar con RAWG. Puedes añadir el juego manualmente.',
  PARSE: 'Respuesta no válida de RAWG. Puedes añadir el juego manualmente.',
};
const RAWG_FALLBACK_MESSAGE =
  'No se pudo conectar con RAWG. Puedes añadir el juego manualmente.';

const CATALOG_LOADING_MESSAGE = 'Cargando juegos…';
const CATALOG_EMPTY_MESSAGE = 'No hay juegos disponibles.';
const ALL_COLLECTIONS_LABEL = 'Todas';
const ALL_GENRES_LABEL = 'Todos';
const ADD_SUCCESS_MESSAGE = 'Juego añadido a tu biblioteca.';
const ADD_ERROR_MESSAGE = 'No se pudo añadir el juego a tu biblioteca.';
const FAVORITE_ERROR_MESSAGE = 'No se pudo actualizar el favorito.';
const STEAM_INVALID_ID_MESSAGE =
  'Introduce un SteamID64 de 17 dígitos (perfil público de Steam).';
const STEAM_SYNC_ERROR_MESSAGE =
  'No se pudo conectar con Steam. Inténtalo de nuevo más tarde.';
const STEAM_SYNCING_MESSAGE = 'Sincronizando con Steam…';
const SECTION_ERROR_MESSAGE = 'No se pudo cargar la sección de videojuegos.';

/**
 * Avisos de Steam en español (ALG-G05, AC-G13).
 */
const STEAM_MESSAGES = {
  NO_STEAM_CONFIG: 'Falta STEAM_PROXY_URL: sincronización desactivada.',
  NETWORK: STEAM_SYNC_ERROR_MESSAGE,
  STEAM_ID_INVALID: STEAM_INVALID_ID_MESSAGE,
  HTTP_404: 'El proxy de Steam no soporta /owned.',
};

/** Aviso en español cuando la sesión ya no es válida (SEC-G03). */
const STEAM_SESSION_EXPIRED_MESSAGE =
  'La sesión ha caducado. Vuelve a iniciar sesión.';

/** Clave de `localStorage` con el SteamID64 del usuario (D-G06). */
const STEAM_ID_STORAGE_KEY = 'personal-tracker.steamId';

/** Un SteamID64 son exactamente 17 dígitos (D-G06, AC-G12). */
const STEAM_ID_PATTERN = /^\d{17}$/;

/* ------------------------------------------------------------------ */
/* Module state                                                       */
/* ------------------------------------------------------------------ */

/** @type {Map<string, object>} Rawg id (as text) → library document. */
let tracked = new Map();
/** @type {object[]} Library snapshot. */
let games = [];
/** @type {object[]} Collections snapshot. */
let collections = [];
/** @type {object} Library filters (keys of `DEFAULT_LIBRARY_FILTERS`). */
let libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
let activeTab = 'catalog';
let searchToken = 0;
let sectionToken = 0;
let steamBusy = false;
let cardCounter = 0;

/** @type {Record<string, HTMLElement|null>} */
const els = {};

/** @type {Array<() => void>} */
let cleanups = [];

/** @type {WeakMap<HTMLElement, object>} Catalog summary of each «Añadir» button. */
const catalogSummaries = new WeakMap();

let debouncedCatalogSearch = null;
let debouncedLibrarySearch = null;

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
  const text = typeof message === 'string' ? message : '';
  node.textContent = text;
  node.hidden = text === '';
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
  node.textContent = typeof text === 'string' ? text : '';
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
 * Finds a templated part by its `data-game-role` attribute.
 * @param {HTMLElement|null} root
 * @param {string} role
 * @returns {HTMLElement|null}
 */
function findRole(root, role) {
  if (!root) return null;
  if (root.getAttribute('data-game-role') === role) return root;
  return root.querySelector(`[data-game-role="${role}"]`);
}

/**
 * Normalizes option collections coming from the state module.
 * @param {unknown} options
 * @returns {Array<{ value: string, label: string }>}
 */
function optionEntries(options) {
  if (!Array.isArray(options)) return [];
  const entries = [];
  for (const option of options) {
    if (option === null || option === undefined) continue;
    if (typeof option === 'string' || typeof option === 'number') {
      const value = String(option);
      entries.push({ value, label: value });
      continue;
    }
    if (typeof option !== 'object') continue;
    const source = /** @type {Record<string, unknown>} */ (option);
    const rawValue = source.value ?? source.id ?? source.key ?? source.slug ?? '';
    const rawLabel = source.label ?? source.text ?? source.name ?? source.title ?? rawValue;
    entries.push({ value: String(rawValue), label: String(rawLabel) });
  }
  return entries;
}

/**
 * Appends the missing options of a `<select>` (never rebuilds it).
 * @param {HTMLSelectElement|null} select
 * @param {Array<{ value: string, label: string }>} entries
 */
function appendMissingOptions(select, entries) {
  if (!select) return;
  const existing = new Set(Array.from(select.options).map((option) => option.value));
  for (const entry of entries) {
    if (existing.has(entry.value)) continue;
    const option = document.createElement('option');
    option.value = entry.value;
    option.textContent = entry.label;
    select.appendChild(option);
    existing.add(entry.value);
  }
}

/**
 * Fills a `<select>` only when the markup provides no option at all.
 * @param {HTMLSelectElement|null} select
 * @param {Array<{ value: string, label: string }>} entries
 */
function fillSelectIfEmpty(select, entries) {
  if (!select) return;
  if (select.options && select.options.length > 0) return;
  appendMissingOptions(select, entries);
}

/**
 * Reads the value of a form control.
 * @param {HTMLInputElement|HTMLSelectElement|null} control
 * @returns {string}
 */
function controlValue(control) {
  if (!control) return '';
  return String(control.value ?? '');
}

/**
 * Returns the `localStorage` of the browser when it is usable (it can throw
 * in private mode or when it is disabled).
 * @returns {Storage|null}
 */
function browserStorage() {
  try {
    const candidate = globalThis.localStorage;
    return candidate ?? null;
  } catch (error) {
    return null;
  }
}

/**
 * Reads the SteamID64 kept in `localStorage` (D-G06).
 * @returns {string} the clean id, empty when absent or invalid.
 */
function readStoredSteamId() {
  const storage = browserStorage();
  if (!storage) return '';
  try {
    const raw = storage.getItem(STEAM_ID_STORAGE_KEY);
    if (typeof raw !== 'string') return '';
    const cleaned = raw.replace(/\s+/g, '');
    return STEAM_ID_PATTERN.test(cleaned) ? cleaned : '';
  } catch (error) {
    return '';
  }
}

/**
 * Keeps a valid SteamID64 in `localStorage` (D-G06).
 * @param {string} value
 * @returns {boolean} true when the value was stored.
 */
function storeSteamId(value) {
  const cleaned = String(value ?? '').replace(/\s+/g, '');
  if (!STEAM_ID_PATTERN.test(cleaned)) return false;
  const storage = browserStorage();
  if (!storage) return false;
  try {
    storage.setItem(STEAM_ID_STORAGE_KEY, cleaned);
    return true;
  } catch (error) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Formatting                                                         */
/* ------------------------------------------------------------------ */

/**
 * Parses a number that may use the Spanish decimal comma.
 * @param {unknown} value
 * @returns {number|null}
 */
function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === '—') return null;
  // es-ES format: «1.234,5» → 1234.5 and «8,4» → 8.4.
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Formats hours with the es-ES convention: dot thousands, comma decimals
 * and the «h» suffix («1.234,5 h»).
 * @param {number|string|null|undefined} value
 * @returns {string}
 */
function formatHours(value) {
  const numeric = toNumber(value);
  if (numeric === null) return '—';
  const [integer, decimals] = Math.abs(numeric).toFixed(1).split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${grouped},${decimals} h`;
}

/**
 * Formats the playtime of a card as whole hours («123 h», UI-G04).
 * @param {number|string|null|undefined} value
 * @returns {string}
 */
function formatCardHours(value) {
  const numeric = toNumber(value);
  if (numeric === null) return '';
  return `${Math.round(numeric)} h`;
}

/**
 * Formats a rating with one decimal and a comma («8,4»).
 * @param {number|string|null|undefined} value
 * @returns {string}
 */
function formatAverage(value) {
  const numeric = toNumber(value);
  if (numeric === null) return '—';
  return numeric.toFixed(1).replace('.', ',');
}

/**
 * Builds a segment of the sync summary with the plural rule of ALG-G04:
 * 1 uses the exact singular («1 juego importado») and any other amount uses
 * the plural («2 actualizados», «0 duplicados»).
 * @param {number} count
 * @param {string} singular
 * @param {string} plural
 * @returns {string}
 */
function pluralSegment(count, singular, plural) {
  const amount = Number.isFinite(count) ? count : 0;
  return `${amount} ${amount === 1 ? singular : plural}`;
}

/* ------------------------------------------------------------------ */
/* Error handling (ALG-G05)                                           */
/* ------------------------------------------------------------------ */

/**
 * Extracts the stable error code of an API or repository error.
 * @param {unknown} error
 * @returns {string}
 */
function errorCode(error) {
  if (!error) return '';
  // Only the client errors follow the ALG-G05 code contract; repository
  // errors (session, validation) fall back to the generic notice.
  if (!(error instanceof GamesApiError)) return '';
  const source = /** @type {Record<string, unknown>} */ (error);
  const code = source.code;
  if (typeof code !== 'string' || code === '') return '';
  return code.toUpperCase();
}

/**
 * Maps an error to its Spanish notice (ALG-G05).
 * @param {unknown} error
 * @returns {string}
 */
function rawgMessageFor(error) {
  const code = errorCode(error);
  if (code !== '' && RAWG_MESSAGES[code]) return RAWG_MESSAGES[code];
  return RAWG_FALLBACK_MESSAGE;
}

/**
 * Shows a notice in the `role="status"` node of the section
 * (`#games-rawg-warning`) and clears the alert node.
 * @param {string} message
 */
function showStatusNotice(message) {
  setMessage(els.rawgWarning, message);
  setMessage(els.catalogError, '');
}

/**
 * Shows an error in the `role="alert"` node of the catalog
 * (`#games-catalog-error`) and clears the status node.
 * @param {string} message
 */
function showAlertNotice(message) {
  setMessage(els.catalogError, message);
  setMessage(els.rawgWarning, '');
}

/**
 * Shows a RAWG notice in the catalog error line or in the global warning.
 * @param {string} message
 * @param {'catalog'|'warning'} target
 */
function showRawgNotice(message, target) {
  if (target === 'warning') {
    showStatusNotice(message);
    return;
  }
  showAlertNotice(message);
}

/**
 * Shows a repository error (session, validation) in the section notice.
 * @param {unknown} error
 */
function showRepositoryError(error) {
  const source = /** @type {Record<string, unknown>} */ (error || {});
  const message =
    typeof source.message === 'string' && source.message.trim() !== ''
      ? source.message
      : SECTION_ERROR_MESSAGE;
  setMessage(els.error, message);
}

/* ------------------------------------------------------------------ */
/* Element cache                                                      */
/* ------------------------------------------------------------------ */

function cacheElements() {
  els.root = byId('games-section');

  els.error = byId('games-error');
  els.rawgWarning = byId('games-rawg-warning');
  els.steamWarning = byId('games-steam-warning');

  els.statsCompleted = byId('games-stats-completed');
  els.statsPlaying = byId('games-stats-playing');
  els.statsOwned = byId('games-stats-owned');
  els.statsOwnedDlcs = byId('games-stats-owned-dlcs');
  els.statsHours = byId('games-stats-hours');
  els.statsAvgUser = byId('games-stats-avg-user');
  els.statsAvgExternal = byId('games-stats-avg-external');

  els.tabCatalog = byId('games-tab-catalog');
  els.tabLibrary = byId('games-tab-library');
  els.tabCollections = byId('games-tab-collections');
  els.panelCatalog = byId('games-panel-catalog');
  els.panelLibrary = byId('games-panel-library');
  els.panelCollections = byId('games-panel-collections');

  els.catalogSearch = byId('games-catalog-search');
  els.catalogError = byId('games-catalog-error');
  els.catalogResults = byId('games-catalog-results');
  els.catalogGrid = byId('games-catalog-grid');
  els.catalogEmpty = byId('games-catalog-empty');
  els.catalogSections = byId('games-catalog-sections');
  els.catalogPopular = byId('games-catalog-popular');
  els.catalogTopRated = byId('games-catalog-top-rated');
  els.catalogRecent = byId('games-catalog-recent');

  els.librarySearch = byId('games-library-search');
  els.libraryStatus = byId('games-library-status');
  els.libraryPlatform = byId('games-library-platform');
  els.libraryOwned = byId('games-library-owned');
  els.libraryGenre = byId('games-library-genre');
  els.libraryCollection = byId('games-library-collection');
  els.librarySort = byId('games-library-sort');
  els.libraryClear = byId('games-library-clear');
  els.libraryCount = byId('games-library-count');
  els.libraryError = byId('games-library-error');
  els.libraryGrid = byId('games-library-grid');
  els.libraryEmpty = byId('games-library-empty');

  els.steamId = byId('games-steam-id');
  els.steamIdError = byId('games-steam-id-error');
  els.librarySync = byId('games-library-sync');
  els.syncStatus = byId('games-sync-status');

  els.collectionsForm = byId('games-collections-form');
  els.collectionName = byId('games-collection-name');
  els.collectionDescription = byId('games-collection-description');
  els.collectionSubmit = byId('games-collection-submit');
  els.collectionsEmpty = byId('games-collections-empty');
  els.collectionsList = byId('games-collections-list');
}

/* ------------------------------------------------------------------ */
/* Tabs (UI-G01)                                                      */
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
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
    }
    setVisible(panel, selected);
  }
  if (key === 'library') renderLibrary();
}

/**
 * Arrow-key navigation between tabs (WCAG tabs pattern).
 * @param {KeyboardEvent} event
 */
function handleTabKeydown(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const elements = tabElements().filter(({ tab }) => tab !== null);
  if (elements.length === 0) return;
  const current = elements.findIndex(({ entry }) => entry.key === activeTab);
  event.preventDefault();
  let next = current;
  if (event.key === 'ArrowRight') next = (current + 1) % elements.length;
  else if (event.key === 'ArrowLeft') next = (current - 1 + elements.length) % elements.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = elements.length - 1;
  const target = elements[next];
  if (!target) return;
  activateTab(target.entry.key);
  if (target.tab && typeof target.tab.focus === 'function') target.tab.focus();
}

function setupTabs() {
  for (const { key, tabId } of TABS) {
    const tab = byId(tabId);
    if (!tab) continue;
    on(tab, 'click', () => activateTab(key));
    on(tab, 'keydown', handleTabKeydown);
  }
  activateTab('catalog');
}

/* ------------------------------------------------------------------ */
/* Stats (UI-G02, ALG-G01)                                            */
/* ------------------------------------------------------------------ */

/**
 * Renders the seven values of the statistics bar.
 * @param {object} stats
 */
function renderStats(stats) {
  const data = stats || {};
  setText(els.statsCompleted, String(data.completedCount ?? '—'));
  setText(els.statsPlaying, String(data.playingCount ?? '—'));
  setText(els.statsOwned, String(data.ownedGames ?? '—'));
  setText(els.statsOwnedDlcs, String(data.ownedDlcs ?? '—'));
  setText(els.statsHours, formatHours(data.totalHours));
  setText(els.statsAvgUser, formatAverage(data.avgUserRating));
  setText(els.statsAvgExternal, formatAverage(data.avgExternalRating));
}

/* ------------------------------------------------------------------ */
/* Game cards (UI-G04)                                                */
/* ------------------------------------------------------------------ */

/**
 * RAWG id of a document (as text), empty when there is none.
 * @param {object} doc
 * @returns {string}
 */
function rawgKey(doc) {
  if (!doc) return '';
  const source = /** @type {Record<string, unknown>} */ (doc);
  const rawgId = source.rawgId;
  if (rawgId !== null && rawgId !== undefined && rawgId !== '') return String(rawgId);
  return '';
}

/**
 * Library document id (Firestore) of a document.
 * @param {object} doc
 * @returns {string}
 */
function documentId(doc) {
  if (!doc) return '';
  const source = /** @type {Record<string, unknown>} */ (doc);
  const id = source.id ?? source.gameId;
  return id === null || id === undefined ? '' : String(id);
}

/**
 * Reads the favourite flag of a document.
 * @param {object} doc
 * @returns {boolean}
 */
function isFavorite(doc) {
  if (!doc) return false;
  const source = /** @type {Record<string, unknown>} */ (doc);
  return source.isFavorite === true;
}

/**
 * Reads the external rating of a document on the 0–10 scale.
 * @param {object} doc
 * @returns {number|null}
 */
function ratingOf(doc) {
  if (!doc) return null;
  const source = /** @type {Record<string, unknown>} */ (doc);
  const metacritic = toNumber(source.metacritic);
  if (metacritic !== null) return metacritic / 10;
  const rawgRating = toNumber(source.rawgRating ?? source.rating);
  if (rawgRating !== null) return rawgRating * 2;
  return null;
}

/**
 * Reads the playtime of a document in hours.
 * @param {object} doc
 * @param {'catalog'|'library'} mode
 * @returns {number|null}
 */
function hoursOf(doc, mode) {
  if (!doc) return null;
  const source = /** @type {Record<string, unknown>} */ (doc);
  if (mode === 'catalog') {
    const average = toNumber(source.avgPlaytimeHours);
    return average === null ? null : average;
  }
  const minutes = toNumber(source.playtimeMinutes);
  if (minutes === null || minutes <= 0) return null;
  return minutes / 60;
}

/**
 * Creates a game card for the catalog or the library.
 * @param {object} doc
 * @param {'catalog'|'library'} mode
 * @returns {HTMLElement|null}
 */
function createGameCard(doc, mode) {
  const root = cloneTemplate('game-card-template');
  if (!root) return null;
  const card = findRole(root, 'card') || root;
  const source = /** @type {Record<string, unknown>} */ (doc || {});

  const rawgId = rawgKey(doc);
  const docId = documentId(doc);
  const uid = `${docId || rawgId || 'game'}-${++cardCounter}`;
  card.dataset.gameId = docId || rawgId;
  card.dataset.gameMode = mode;

  const titleElement = findRole(root, 'title');
  const coverElement = findRole(root, 'cover');
  const yearElement = findRole(root, 'year');
  const ratingElement = findRole(root, 'rating');
  const statusElement = findRole(root, 'status');
  const ownedElement = findRole(root, 'owned');
  const hoursElement = findRole(root, 'hours');
  const openElement = findRole(root, 'open');
  const addElement = findRole(root, 'add');
  const favoriteElement = findRole(root, 'favorite');
  const favoriteLabel = findRole(root, 'favorite-label');

  const title = typeof source.title === 'string' && source.title !== '' ? source.title : 'Sin título';
  const releaseDate = typeof source.releaseDate === 'string' ? source.releaseDate : '';
  const year = toNumber(source.releaseYear);
  const yearText = year !== null ? String(year) : releaseDate !== '' ? releaseDate.slice(0, 4) : '—';
  const cover = typeof source.coverUrl === 'string' ? source.coverUrl : '';
  const rating = ratingOf(doc);
  const owned = source.owned === true;
  const hours = hoursOf(doc, mode);

  if (titleElement) {
    setText(titleElement, title);
    titleElement.id = `game-card-title-${uid}`;
  }
  if (coverElement) {
    coverElement.id = `game-card-cover-${uid}`;
    if (coverElement.tagName === 'IMG') {
      if (cover !== '') {
        coverElement.setAttribute('src', cover);
        coverElement.setAttribute('alt', `Portada de ${title}`);
      } else {
        coverElement.setAttribute('alt', 'Sin imagen');
      }
    } else if (cover !== '') {
      coverElement.style.backgroundImage = `url("${cover}")`;
      coverElement.setAttribute('aria-label', `Portada de ${title}`);
    }
  }
  if (yearElement) {
    setText(yearElement, yearText);
    yearElement.id = `game-card-year-${uid}`;
  }
  if (ratingElement) {
    setText(ratingElement, rating === null ? '—' : formatAverage(rating));
    ratingElement.id = `game-card-rating-${uid}`;
  }
  if (statusElement) {
    const label = mode === 'library' ? statusLabel(source.status) : '';
    setText(statusElement, label);
    setVisible(statusElement, label !== '');
    statusElement.id = `game-card-status-${uid}`;
  }
  if (ownedElement) {
    setText(ownedElement, owned ? 'En propiedad' : '');
    setVisible(ownedElement, owned);
    ownedElement.id = `game-card-owned-${uid}`;
  }
  if (hoursElement) {
    setText(hoursElement, hours === null ? '' : formatCardHours(hours));
    setVisible(hoursElement, hours !== null);
    hoursElement.id = `game-card-hours-${uid}`;
  }

  if (openElement) {
    openElement.id = `game-card-open-${uid}`;
    openElement.setAttribute('aria-label', `Ver detalles de ${title}`);
    on(openElement, 'click', () => {
      // TODO(T-G09): open the game detail dialog with this game.
    });
  }

  if (addElement) {
    addElement.id = `game-card-add-${uid}`;
    if (addElement.tagName === 'BUTTON') addElement.type = 'button';
    const catalogId = rawgId !== '' ? rawgId : docId;
    addElement.dataset.rawgId = catalogId;
    const inLibrary = tracked.has(String(catalogId));
    addElement.disabled = inLibrary;
    setText(addElement, inLibrary ? 'En biblioteca' : 'Añadir');
    setVisible(addElement, mode === 'catalog');
    if (mode === 'catalog') catalogSummaries.set(addElement, doc);
    on(addElement, 'click', () => handleAddToLibrary(addElement));
  }

  if (favoriteElement) {
    favoriteElement.id = `game-card-favorite-${uid}`;
    if (favoriteElement.tagName === 'BUTTON') {
      favoriteElement.type = 'button';
      const favorite = isFavorite(doc);
      favoriteElement.setAttribute('aria-pressed', favorite ? 'true' : 'false');
      favoriteElement.dataset.gameId = docId;
      if (favoriteLabel) setText(favoriteLabel, favorite ? 'Quitar favorito' : 'Favorito');
      setVisible(favoriteElement, mode === 'library');
      on(favoriteElement, 'click', () => handleToggleFavorite(favoriteElement));
    }
  }

  return card;
}

/**
 * Adds a catalog game to the library.
 * @param {HTMLElement} button
 */
async function handleAddToLibrary(button) {
  const summary = catalogSummaries.get(button);
  const rawgId = button?.dataset?.rawgId;
  if (!summary || !rawgId) return;
  const numericId = Number(rawgId);
  button.disabled = true;
  setText(button, 'Añadiendo…');
  try {
    await addFromRawg({
      ...summary,
      rawgId: Number.isFinite(numericId) ? numericId : rawgId,
    });
    tracked.set(String(rawgId), summary);
    // The success goes to the `role="status"` node, the errors to the
    // `role="alert"` one.
    showStatusNotice(ADD_SUCCESS_MESSAGE);
    refreshCatalogAddButtons();
  } catch (error) {
    showAlertNotice(ADD_ERROR_MESSAGE);
    button.disabled = false;
    setText(button, 'Añadir');
  }
}

/**
 * Toggles the favourite flag of a library game.
 * @param {HTMLElement} button
 */
async function handleToggleFavorite(button) {
  const gameId = button?.dataset?.gameId;
  if (!gameId) return;
  const next = button.getAttribute('aria-pressed') !== 'true';
  button.disabled = true;
  try {
    await setFavorite(gameId, next);
    button.setAttribute('aria-pressed', next ? 'true' : 'false');
    const card = button.closest('[data-game-role="card"]');
    const label = card ? findRole(card, 'favorite-label') : null;
    if (label) setText(label, next ? 'Quitar favorito' : 'Favorito');
  } catch (error) {
    setMessage(els.libraryError, FAVORITE_ERROR_MESSAGE);
  } finally {
    button.disabled = false;
  }
}

/**
 * Refreshes the «Añadir» buttons of the visible catalog cards.
 */
function refreshCatalogAddButtons() {
  if (!els.root) return;
  const buttons = els.root.querySelectorAll('[data-game-role="add"]');
  buttons.forEach((button) => {
    const rawgId = button.dataset.rawgId || '';
    const inLibrary = tracked.has(String(rawgId));
    button.disabled = inLibrary;
    setText(button, inLibrary ? 'En biblioteca' : 'Añadir');
  });
}

/* ------------------------------------------------------------------ */
/* Catalog (UI-G03, ALG-G05)                                          */
/* ------------------------------------------------------------------ */

/**
 * Reads the RAWG configuration flag.
 * @returns {boolean}
 */
function rawgConfigured() {
  const value = isRawgConfigured();
  if (typeof value === 'boolean') return value;
  if (value && typeof value === 'object') {
    const source = /** @type {Record<string, unknown>} */ (value);
    return Boolean(source.configured ?? source.ok ?? source.hasKey);
  }
  return Boolean(value);
}

/**
 * Converts a catalog payload into normalized game documents.
 * @param {unknown} payload
 * @returns {object[]}
 */
function toGameDocs(payload) {
  let list = payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const source = /** @type {Record<string, unknown>} */ (payload);
    list = source.results ?? source.data ?? source.games ?? [];
  }
  if (!Array.isArray(list)) return [];
  const docs = [];
  for (const raw of list) {
    try {
      const doc = normalizeGameDoc(raw);
      if (doc) docs.push(doc);
    } catch (error) {
      // A malformed entry never breaks the whole grid.
    }
  }
  return docs;
}

/**
 * Renders a placeholder message inside a grid.
 * @param {HTMLElement|null} grid
 * @param {string} text
 */
function renderPlaceholder(grid, text) {
  if (!grid) return;
  clearNode(grid);
  grid.appendChild(createTextElement('p', text, 'games-placeholder'));
  setVisible(grid, true);
}

/**
 * Renders a list of cards inside a grid.
 * @param {HTMLElement|null} grid
 * @param {object[]} docs
 * @param {'catalog'|'library'} mode
 */
function renderGameGrid(grid, docs, mode) {
  if (!grid) return;
  clearNode(grid);
  if (!docs.length) {
    grid.appendChild(createTextElement('p', CATALOG_EMPTY_MESSAGE, 'games-placeholder'));
    setVisible(grid, true);
    return;
  }
  for (const doc of docs) {
    const card = createGameCard(doc, mode);
    if (card) grid.appendChild(card);
  }
  setVisible(grid, true);
}

function setupCatalog() {
  if (els.catalogSearch) {
    debouncedCatalogSearch = debounce((value) => {
      performCatalogSearch(value);
    }, CATALOG_DEBOUNCE_MS);
    on(els.catalogSearch, 'input', (event) => {
      debouncedCatalogSearch(event.target?.value ?? '');
    });
    on(els.catalogSearch, 'keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (debouncedCatalogSearch.cancel) debouncedCatalogSearch.cancel();
      performCatalogSearch(controlValue(els.catalogSearch));
    });
  }

  setVisible(els.catalogResults, false);
  if (!rawgConfigured()) {
    setVisible(els.catalogSections, false);
    setVisible(els.catalogResults, false);
    showRawgNotice(RAWG_MESSAGES.NO_API_KEY, 'warning');
    return;
  }
  setVisible(els.catalogSections, true);
  showRawgNotice('', 'warning');
  loadCatalogSections();
}

/**
 * Loads the three catalog sections.
 */
async function loadCatalogSections() {
  const token = ++sectionToken;
  const sections = [
    { grid: els.catalogPopular, loader: fetchPopular },
    { grid: els.catalogTopRated, loader: fetchTopRated },
    { grid: els.catalogRecent, loader: fetchRecentReleases },
  ];
  for (const { grid } of sections) renderPlaceholder(grid, CATALOG_LOADING_MESSAGE);

  const results = await Promise.allSettled(sections.map(({ loader }) => loader()));
  if (token !== sectionToken) return;

  results.forEach((result, index) => {
    const { grid } = sections[index];
    if (result.status === 'fulfilled') {
      renderGameGrid(grid, toGameDocs(result.value), 'catalog');
      return;
    }
    const message = rawgMessageFor(result.reason);
    renderPlaceholder(grid, message);
    showRawgNotice(message, 'warning');
  });
  refreshCatalogAddButtons();
}

/**
 * Runs a remote catalog search (token guarded).
 * @param {string} query
 */
async function performCatalogSearch(query) {
  const token = ++searchToken;
  const trimmed = String(query ?? '').trim();
  if (trimmed.length < MIN_CATALOG_QUERY) {
    setVisible(els.catalogResults, false);
    setVisible(els.catalogSections, true);
    setMessage(els.catalogError, '');
    clearNode(els.catalogGrid);
    return;
  }
  setMessage(els.catalogError, '');
  setVisible(els.catalogResults, true);
  setVisible(els.catalogSections, false);
  renderPlaceholder(els.catalogGrid, CATALOG_LOADING_MESSAGE);

  try {
    const payload = await searchGames(trimmed);
    if (token !== searchToken) return;
    const docs = toGameDocs(payload);
    if (!docs.length) {
      clearNode(els.catalogGrid);
      setVisible(els.catalogGrid, false);
      setMessage(els.catalogEmpty, `Sin resultados para «${trimmed}».`);
      return;
    }
    setMessage(els.catalogEmpty, '');
    renderGameGrid(els.catalogGrid, docs, 'catalog');
    refreshCatalogAddButtons();
  } catch (error) {
    if (token !== searchToken) return;
    clearNode(els.catalogGrid);
    setVisible(els.catalogGrid, false);
    showRawgNotice(rawgMessageFor(error), 'catalog');
  }
}

/* ------------------------------------------------------------------ */
/* Library (UI-G05, REQ-G13, ALG-G02)                                   */
/* ------------------------------------------------------------------ */

/**
 * Fills the selects that the markup leaves empty and keeps the static
 * options untouched.
 */
function setupLibraryControls() {
  fillSelectIfEmpty(els.librarySort, optionEntries(SORT_OPTIONS));
  fillSelectIfEmpty(els.libraryStatus, optionEntries(LIBRARY_STATUS_OPTIONS));
  fillSelectIfEmpty(els.libraryOwned, optionEntries(LIBRARY_OWNED_OPTIONS));
  appendMissingOptions(els.libraryPlatform, optionEntries(PLATFORM_OPTIONS));
  if (els.librarySort && controlValue(els.librarySort) === '') {
    els.librarySort.value = String(DEFAULT_SORT_KEY);
  }
  // The sort key lives in the filters so the render always uses the same
  // source of truth as the visible selector (ALG-G02, AC-G27).
  libraryFilters = {
    ...libraryFilters,
    sort: controlValue(els.librarySort) || String(DEFAULT_SORT_KEY),
  };

  debouncedLibrarySearch = debounce((value) => {
    libraryFilters = { ...libraryFilters, query: value };
    renderLibrary();
  }, LIBRARY_DEBOUNCE_MS);

  if (els.librarySearch) {
    on(els.librarySearch, 'input', (event) => {
      debouncedLibrarySearch(event.target?.value ?? '');
    });
  }

  const bindings = [
    [els.libraryStatus, 'status'],
    [els.libraryPlatform, 'platform'],
    [els.libraryOwned, 'owned'],
    [els.libraryGenre, 'genre'],
    [els.libraryCollection, 'collection'],
  ];
  for (const [select, key] of bindings) {
    if (!select) continue;
    on(select, 'change', () => {
      const value = controlValue(select);
      libraryFilters = { ...libraryFilters, [key]: value };
      if (key === 'status') {
        // «Favoritos» is the `isFavorite` pseudo-filter of ALG-G02; «Todos»
        // (empty value or «all») removes it.
        libraryFilters = {
          ...libraryFilters,
          favorite: value === 'favorites',
        };
      }
      renderLibrary();
    });
  }

  if (els.librarySort) {
    on(els.librarySort, 'change', () => {
      libraryFilters = {
        ...libraryFilters,
        sort: controlValue(els.librarySort) || String(DEFAULT_SORT_KEY),
      };
      renderLibrary();
    });
  }

  if (els.libraryClear) {
    on(els.libraryClear, 'click', () => {
      libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
      resetLibraryControls();
      renderLibrary();
    });
  }
}

/**
 * Restores the library controls to their default values.
 */
function resetLibraryControls() {
  if (els.librarySearch) els.librarySearch.value = '';
  for (const select of [els.libraryStatus, els.libraryPlatform, els.libraryOwned]) {
    if (select) select.value = '';
  }
  if (els.libraryGenre) els.libraryGenre.value = '';
  if (els.libraryCollection) els.libraryCollection.value = '';
  if (els.librarySort) els.librarySort.value = String(DEFAULT_SORT_KEY);
}

/**
 * Rebuilds the genre filter with the genres present in the library.
 */
function rebuildGenreFilter() {
  const select = els.libraryGenre;
  if (!select) return;
  const previous = controlValue(select);
  const genres = new Set();
  for (const game of games) {
    const list = Array.isArray(game.genres) ? game.genres : [];
    for (const genre of list) {
      if (typeof genre === 'string' && genre.trim() !== '') genres.add(genre.trim());
    }
  }
  clearNode(select);
  const all = document.createElement('option');
  all.value = '';
  all.textContent = ALL_GENRES_LABEL;
  select.appendChild(all);
  const sorted = Array.from(genres).sort((a, b) => a.localeCompare(b, 'es-ES'));
  for (const genre of sorted) {
    const option = document.createElement('option');
    option.value = genre;
    const label = GENRE_LABELS_ES[genre];
    option.textContent = typeof label === 'string' ? label : genre;
    select.appendChild(option);
  }
  const values = Array.from(select.options).map((option) => option.value);
  select.value = values.includes(previous) ? previous : '';
  libraryFilters = { ...libraryFilters, genre: controlValue(select) };
}

/**
 * Renders the filtered and sorted library (ALG-G02, AC-G26, AC-G27).
 *
 * The filters are combined with AND by `filterGames` and the seven sort
 * keys are applied by `sortGames` (nulls always last, es-ES collation).
 */
function renderLibrary() {
  const filters = { ...DEFAULT_LIBRARY_FILTERS, ...libraryFilters };
  let filtered = [];
  try {
    filtered = filterGames(games, filters) || [];
  } catch (error) {
    filtered = [];
    setMessage(els.libraryError, SECTION_ERROR_MESSAGE);
  }
  const sortKey =
    String(libraryFilters.sort || controlValue(els.librarySort) || DEFAULT_SORT_KEY);
  let sorted = filtered;
  try {
    sorted = sortGames(filtered, sortKey) || filtered;
  } catch (error) {
    sorted = filtered;
  }

  const count = sorted.length;
  setText(els.libraryCount, `${count} ${count === 1 ? 'juego' : 'juegos'}`);
  const grid = els.libraryGrid;
  if (grid) {
    clearNode(grid);
    for (const doc of sorted) {
      const card = createGameCard(doc, 'library');
      if (card) grid.appendChild(card);
    }
    setVisible(grid, count > 0);
  }
  setVisible(els.libraryEmpty, count === 0);
}

/* ------------------------------------------------------------------ */
/* Steam synchronization (REQ-G14, ALG-G04, D-G06, D-G07)               */
/* ------------------------------------------------------------------ */

/**
 * Validates a SteamID64 and returns the clean value (empty when invalid).
 * The check is local: an invalid id never reaches the network (AC-G12).
 * @param {string} raw
 * @returns {string}
 */
function extractSteamId(raw) {
  const cleaned = String(raw ?? '').replace(/\s+/g, '');
  if (!STEAM_ID_PATTERN.test(cleaned)) return '';
  try {
    const validated = validateSteamId(cleaned);
    return typeof validated === 'string' ? validated.trim() : '';
  } catch (error) {
    return '';
  }
}

/**
 * Reads the Steam proxy configuration flag.
 * @returns {boolean}
 */
function steamConfigured() {
  const value = isSteamConfigured();
  if (typeof value === 'boolean') return value;
  if (value && typeof value === 'object') {
    const source = /** @type {Record<string, unknown>} */ (value);
    return Boolean(source.configured ?? source.ok ?? source.hasKey);
  }
  return Boolean(value);
}

/**
 * Maps a Steam error to its Spanish notice (ALG-G05, AC-G13).
 * @param {unknown} error
 * @returns {string}
 */
function steamMessageFor(error) {
  const code = errorCode(error);
  if (code !== '') {
    return STEAM_MESSAGES[code] ?? STEAM_SYNC_ERROR_MESSAGE;
  }
  // Repository errors never show their raw message: only the known Spanish
  // notices are used (AC-G13).
  const source = /** @type {Record<string, unknown>} */ (error || {});
  const repositoryCode = String(source.code ?? '').toUpperCase();
  if (repositoryCode === 'SESSION_EXPIRED') return STEAM_SESSION_EXPIRED_MESSAGE;
  return STEAM_SYNC_ERROR_MESSAGE;
}

/**
 * Fills the SteamID64 field with the id kept in `localStorage` (D-G06).
 */
function hydrateSteamId() {
  if (!els.steamId) return;
  if (controlValue(els.steamId).trim() !== '') return;
  const stored = extractSteamId(readStoredSteamId());
  if (stored !== '') els.steamId.value = stored;
}

function setupSteam() {
  hydrateSteamId();

  if (els.steamId) {
    on(els.steamId, 'input', () => {
      setMessage(els.steamIdError, '');
      const cleaned = controlValue(els.steamId).replace(/\s+/g, '');
      // Only a valid SteamID64 is persisted (D-G06).
      if (STEAM_ID_PATTERN.test(cleaned)) storeSteamId(cleaned);
    });
  }
  if (els.librarySync) {
    on(els.librarySync, 'click', handleSteamSync);
  }
  if (!steamConfigured()) {
    setMessage(els.steamWarning, STEAM_MESSAGES.NO_STEAM_CONFIG);
  }
}

/**
 * Imports the Steam library of the given SteamID64 (ALG-G04).
 *
 * The id is validated before any request (AC-G12), the summary is written
 * in `#games-sync-status` with the plural rule of ALG-G04 (AC-G10, AC-G36)
 * and the failures are shown in `#games-steam-warning` (AC-G13).
 */
async function handleSteamSync() {
  if (steamBusy) return;
  setMessage(els.steamIdError, '');
  setMessage(els.steamWarning, '');

  const cleanId = extractSteamId(controlValue(els.steamId));
  if (!cleanId) {
    // AC-G12: no request is performed with an invalid SteamID64.
    setMessage(els.steamIdError, STEAM_INVALID_ID_MESSAGE);
    return;
  }
  // D-G06: the id is kept for the next visit to the library.
  storeSteamId(cleanId);

  steamBusy = true;
  if (els.librarySync) els.librarySync.disabled = true;
  setMessage(els.syncStatus, STEAM_SYNCING_MESSAGE);
  try {
    const result = await syncSteamLibrary(cleanId, games);
    const source = /** @type {Record<string, unknown>} */ (result || {});
    const created = Number(source.created ?? 0);
    const updated = Number(source.updated ?? 0);
    const duplicates = Number(source.duplicates ?? 0);
    const failed = Number(source.failed ?? 0);
    const segments = [
      pluralSegment(created, 'juego importado', 'juegos importados'),
      pluralSegment(updated, 'actualizado', 'actualizados'),
      pluralSegment(duplicates, 'duplicado', 'duplicados'),
    ];
    let message = segments.join(' · ');
    if (failed > 0) {
      message += ` · ${pluralSegment(failed, 'error', 'errores')}`;
    }
    setMessage(els.syncStatus, message);
    if (failed > 0) {
      setMessage(
        els.steamWarning,
        pluralSegment(
          failed,
          'juego no se pudo importar de Steam.',
          'juegos no se pudieron importar de Steam.'
        )
      );
    }
  } catch (error) {
    // AC-G13 / AC-G36: with the network down the summary is not shown and
    // the error notice prevails.
    setMessage(els.syncStatus, '');
    setMessage(els.steamWarning, steamMessageFor(error));
  } finally {
    steamBusy = false;
    if (els.librarySync) els.librarySync.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Collections (UI-G04)                                               */
/* ------------------------------------------------------------------ */

function setupCollections() {
  // TODO(T-G11): create, rename and delete collections are handled there.
  // `createCollection({ name, description })` is used by that task, so the
  // submit button stays disabled here.
  if (els.collectionSubmit) {
    els.collectionSubmit.disabled = true;
    if (els.collectionSubmit.tagName === 'BUTTON') els.collectionSubmit.type = 'button';
  }
  if (els.collectionsForm) {
    on(els.collectionsForm, 'submit', (event) => {
      event.preventDefault();
      // TODO(T-G11): create the collection with `createCollection`.
    });
  }
}

/**
 * Rebuilds the library collection filter with the user collections.
 */
function rebuildCollectionFilter() {
  const select = els.libraryCollection;
  if (!select) return;
  const previous = controlValue(select);
  clearNode(select);
  const all = document.createElement('option');
  all.value = '';
  all.textContent = ALL_COLLECTIONS_LABEL;
  select.appendChild(all);
  for (const collection of collections) {
    const option = document.createElement('option');
    option.value = String(collection.id ?? '');
    option.textContent = String(collection.name ?? '');
    select.appendChild(option);
  }
  const values = Array.from(select.options).map((option) => option.value);
  select.value = values.includes(previous) ? previous : '';
  libraryFilters = { ...libraryFilters, collection: controlValue(select) };
}

/**
 * Number of library games of a collection.
 * @param {object} collection
 * @returns {number}
 */
function collectionGameCount(collection) {
  const source = /** @type {Record<string, unknown>} */ (collection || {});
  if (Array.isArray(source.gameIds)) return source.gameIds.length;
  const id = String(source.id ?? '');
  if (id === '') return 0;
  return games.filter((game) => {
    const ids = Array.isArray(game.collectionIds) ? game.collectionIds : [];
    return ids.includes(id);
  }).length;
}

/**
 * Renders the list of collections.
 * @param {object[]} list
 */
function renderCollections(list) {
  collections = Array.isArray(list) ? list : [];
  rebuildCollectionFilter();
  const container = els.collectionsList;
  if (!container) {
    setVisible(els.collectionsEmpty, collections.length === 0);
    return;
  }
  clearNode(container);
  for (const collection of collections) {
    const item = createCollectionItem(collection);
    if (item) container.appendChild(item);
  }
  setVisible(container, collections.length > 0);
  setVisible(els.collectionsEmpty, collections.length === 0);
}

/**
 * Creates a collection list item.
 * @param {object} collection
 * @returns {HTMLElement|null}
 */
function createCollectionItem(collection) {
  const root = cloneTemplate('games-collection-item-template');
  if (!root) return null;
  const item = findRole(root, 'collection-item') || root;
  const nameElement = findRole(root, 'collection-name');
  const countElement = findRole(root, 'collection-count');
  const descriptionElement = findRole(root, 'collection-description');
  const openElement = findRole(root, 'collection-open');
  const renameElement = findRole(root, 'collection-rename');
  const deleteElement = findRole(root, 'collection-delete');

  const source = /** @type {Record<string, unknown>} */ (collection || {});
  const name = String(source.name ?? '');
  const count = collectionGameCount(collection);
  const uid = `${source.id ?? 'collection'}-${++cardCounter}`;

  if (nameElement) {
    setText(nameElement, name);
    nameElement.id = `games-collection-name-${uid}`;
  }
  if (countElement) {
    setText(countElement, `${count} ${count === 1 ? 'juego' : 'juegos'}`);
    countElement.id = `games-collection-count-${uid}`;
  }
  if (descriptionElement) {
    setText(descriptionElement, String(source.description ?? ''));
    descriptionElement.id = `games-collection-description-${uid}`;
  }
  if (openElement) {
    openElement.id = `games-collection-open-${uid}`;
    if (openElement.tagName === 'BUTTON') {
      openElement.type = 'button';
      openElement.setAttribute('aria-label', `Ver los juegos de ${name}`);
      openElement.disabled = true;
      // TODO(T-G11): wire the «Ver juegos» action to filter the library
      // by this collection.
    }
  }
  if (renameElement) {
    renameElement.id = `games-collection-rename-${uid}`;
    renameElement.disabled = true;
    if (renameElement.tagName === 'BUTTON') renameElement.type = 'button';
    // TODO(T-G11): wire the rename action.
  }
  if (deleteElement) {
    deleteElement.id = `games-collection-delete-${uid}`;
    deleteElement.disabled = true;
    if (deleteElement.tagName === 'BUTTON') deleteElement.type = 'button';
    // TODO(T-G11): wire the delete action.
  }
  return item;
}

/* ------------------------------------------------------------------ */
/* Repository subscriptions                                           */
/* ------------------------------------------------------------------ */

/**
 * Handles the library snapshot.
 * @param {object[]} snapshot
 */
function handleGames(snapshot) {
  games = Array.isArray(snapshot) ? snapshot : [];
  tracked = new Map();
  for (const game of games) {
    const key = rawgKey(game);
    if (key !== '') tracked.set(key, game);
  }
  renderStats(computeGamesStats(games));
  rebuildGenreFilter();
  renderCollections(collections);
  if (activeTab === 'library') renderLibrary();
  refreshCatalogAddButtons();
}

/**
 * Handles the collections snapshot.
 * @param {object[]} snapshot
 */
function handleCollections(snapshot) {
  renderCollections(snapshot);
}

function subscribeToGames() {
  try {
    const unsubscribe = subscribeGames({}, handleGames);
    if (typeof unsubscribe === 'function') cleanups.push(unsubscribe);
  } catch (error) {
    showRepositoryError(error);
  }
}

function subscribeToCollections() {
  try {
    const unsubscribe = subscribeCollections(handleCollections);
    if (typeof unsubscribe === 'function') cleanups.push(unsubscribe);
  } catch (error) {
    showRepositoryError(error);
  }
}

/**
 * Loads the collections once (the subscription is the source of truth).
 */
async function loadCollections() {
  try {
    const result = await listCollections();
    if (Array.isArray(result)) renderCollections(result);
  } catch (error) {
    showRepositoryError(error);
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

/**
 * Mounts the games view and wires every internal listener.
 */
export function mountGames() {
  cacheElements();
  if (!els.root) return;

  cleanups = [];
  tracked = new Map();
  games = [];
  collections = [];
  libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
  activeTab = 'catalog';
  cardCounter = 0;

  setupTabs();
  setupLibraryControls();
  setupCatalog();
  setupSteam();
  setupCollections();

  subscribeToGames();
  subscribeToCollections();
  loadCollections();

  renderStats(computeGamesStats([]));
  renderLibrary();
}

/**
 * Removes every listener and subscription created by `mountGames`.
 */
export function unmountGames() {
  if (debouncedCatalogSearch && debouncedCatalogSearch.cancel) debouncedCatalogSearch.cancel();
  if (debouncedLibrarySearch && debouncedLibrarySearch.cancel) debouncedLibrarySearch.cancel();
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
  clearNode(els.collectionsList);
}
