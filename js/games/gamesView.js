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
 *
 * Scope of this task (T-CX-08, REQ-CX02):
 *   - UI-CX02: the «Añadir a biblioteca» button of the detail dialog
 *     (`#game-detail-add`) is created as the first child of
 *     `.game-detail__header`, next to the title. The compact notice
 *     («No está en tu biblioteca») keeps its place in the body.
 *   - UI-CX03: the messages of the detail dialog and the result of the
 *     catalog add are shown in the shared floating toast
 *     (`js/ui/toast.js`) instead of the inline notice of the dialog.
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
  parsePlaytimeHours,
  parseUserRating,
  setStatus as planStatusChange,
  incrementCompletion as planIncrementCompletion,
  decrementCompletion as planDecrementCompletion,
  PLAYTIME_ERROR_MESSAGE,
  USER_RATING_ERROR_MESSAGE,
  STATUS_LABELS,
  DLC_STATUS_LABELS,
  DLC_STATUS_OPTIONS,
  OWNED_LABELS,
  SORT_OPTIONS,
  DEFAULT_SORT_KEY,
  LIBRARY_STATUS_OPTIONS,
  LIBRARY_OWNED_OPTIONS,
  PLATFORM_OPTIONS,
  GENRE_LABELS_ES,
  DEFAULT_LIBRARY_FILTERS,
  // Chip «Pendientes» (UI-CX06, REQ-CX05, D-CX02): el estado vive en
  // `gamesState.js`, que es la única fuente de verdad.
  togglePendingFilter,
  subscribePendingFilter,
  getPendingFilter,
  isPending,
  // Fusión del catálogo con la biblioteca (REQ-CSM-1): helper puro del
  // estado y lectura del identificador externo (RAWG).
  mergeCatalogWithLibraryItem,
  rawgExternalId,
} from './gamesState.js';
import {
  subscribeGames,
  subscribeCollections,
  addFromRawg,
  addManual,
  setFavorite,
  setOwned,
  setPlatform,
  setStore,
  setPlaytime,
  setStatus as setGameStatus,
  incrementCompletion as incrementGameCompletion,
  decrementCompletion as decrementGameCompletion,
  updatePersonal,
  setCollections,
  ensureDetailCached,
  deleteGame,
  syncSteamLibrary,
  syncSteamPlaytime,
  listCollections,
  listDlcs,
  ensureDlcsLoaded,
  importAdditions,
  addDlcManual,
  setDlcOwned,
  setDlcStatus,
  setDlcFavorite,
  updateDlcPersonal,
  deleteDlc,
  createCollection,
  updateCollection,
  deleteCollection,
  STORE_VALUES,
} from './gamesRepository.js';
// Toast flotante compartido con el resto de la aplicación (UI-CX03).
import { showToast, dismissToast } from '../ui/toast.js';
// Helpers compartidos de portada externa (REQ-CX04, ALG-CX03, D-CX03).
import { resolveCoverUrl, validateCoverUrl } from '../ui/urlCover.js';

/* ------------------------------------------------------------------ */
/* Constants                                                          */
/* ------------------------------------------------------------------ */

const CATALOG_DEBOUNCE_MS = 300;
const LIBRARY_DEBOUNCE_MS = 200;
const MIN_CATALOG_QUERY = 2;

/**
 * Milliseconds waited for the in-memory library index before the detail
 * falls back to the catalog (REQ-CSM-2, contrato R2a).
 */
const LIBRARY_READY_TIMEOUT_MS = 4000;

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
/** Etiqueta del botón «Añadir» de las tarjetas del catálogo (REQ-SAS-01). */
const ADD_BUTTON_LABEL = 'Añadir';
/** Etiqueta del botón «Añadir» mientras el guardado está en vuelo (REQ-SAS-01). */
const ADDING_BUTTON_LABEL = 'Añadiendo…';
/**
 * Etiqueta del botón de alta cuando el juego ya está en la biblioteca
 * (REQ-SAS-02, UI-SAS-01).
 */
const IN_LIBRARY_BUTTON_LABEL = 'En biblioteca';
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
/* Detail dialog constants (UI-G06)                                   */
/* ------------------------------------------------------------------ */

/** Título provisional de la ficha mientras llegan los datos. */
const DETAIL_LOADING_TITLE = 'Cargando…';
/**
 * Aviso compacto del catálogo: el juego todavía no está en la biblioteca
 * (D-U07, UI-U03a).
 */
const DETAIL_CATALOG_HINT = 'No está en tu biblioteca';
/** Etiqueta del botón «Añadir a biblioteca» de la ficha (UI-U03b). */
const DETAIL_ADD_BUTTON_LABEL = 'Añadir a biblioteca';
/** Etiqueta del botón «Añadir a biblioteca» mientras guarda (UI-U03b). */
const DETAIL_ADDING_BUTTON_LABEL = 'Añadiendo…';
/** Aviso de error genérico de la ficha. */
const DETAIL_ERROR_MESSAGE = 'No se pudo completar la operación.';
/** Aviso de error al cargar o recargar los metadatos. */
const DETAIL_LOAD_ERROR_MESSAGE =
  'No se pudieron actualizar los datos del juego. Se muestran los datos guardados.';
/** Aviso de error al borrar. */
const DETAIL_DELETE_ERROR_MESSAGE =
  'No se pudo eliminar el juego de tu biblioteca.';
/** Confirmación del borrado (AC-G34). */
const DETAIL_DELETE_CONFIRM_MESSAGE = '¿Eliminar este juego de tu biblioteca?';
/** Confirmación de guardado. */
const DETAIL_SAVED_MESSAGE = 'Cambios guardados.';
/**
 * Clase del placeholder sellado de portada: se aplica al elemento de
 * portada cuando no hay imagen o cuando la imagen no se puede cargar
 * (UI-CX04).
 */
const DETAIL_COVER_EMPTY_CLASS = 'detail-cover--empty';
/** Aviso de que no hay nada que guardar. */
const DETAIL_NOTHING_TO_SAVE_MESSAGE = 'No hay cambios que guardar.';
/** Aviso de cambio de estado. */
const DETAIL_STATUS_UPDATED_MESSAGE = 'Estado actualizado.';
/** Aviso de cambio de colecciones. */
const DETAIL_COLLECTIONS_UPDATED_MESSAGE = 'Colecciones actualizadas.';
/** Aviso de recarga de metadatos. */
const DETAIL_REFRESHED_MESSAGE = 'Datos actualizados.';
/** Texto de «última vez». */
const DETAIL_LAST_PLAYED_PREFIX = 'Última vez: ';
/** Sufijo de la duración media («12 h de media», UI-G06). */
const DETAIL_AVG_PLAYTIME_SUFFIX = ' h de media';
/** Valor vacío en pantalla («—»). */
const DETAIL_EMPTY_VALUE = '—';
/** Etiqueta de la tienda en el selector (valores de `STORE_VALUES`). */
const DETAIL_STOREFRONT_EMPTY_LABEL = 'Sin tienda';
/** Botón que muestra el formulario de alta manual (lo crea la vista). */
const MANUAL_TOGGLE_ID = 'games-manual-toggle';
/** Botón de alta manual del encabezado (UI-G10). */
const MANUAL_OPEN_ID = 'games-manual-open';
/** Etiqueta del botón de alta manual. */
const MANUAL_TOGGLE_LABEL = 'Añadir juego manualmente';
/** Aviso de título vacío en el alta manual. */
const MANUAL_TITLE_ERROR_MESSAGE = 'El título es obligatorio.';
/** Aviso de año inválido en el alta manual. */
const MANUAL_YEAR_ERROR_MESSAGE = 'El año de estreno no es válido.';
/** Aviso de alta manual correcta. */
const MANUAL_SUCCESS_MESSAGE = 'Juego añadido a tu biblioteca.';
/** Aviso de alta manual fallida. */
const MANUAL_ERROR_MESSAGE = 'No se pudo añadir el juego a tu biblioteca.';
/** Año mínimo del alta manual. */
const MANUAL_MIN_YEAR = 1970;
/** Año máximo del alta manual. */
const MANUAL_MAX_YEAR = 2100;

/* ------------------------------------------------------------------ */
/* Steam playtime sync constants (UI-SP01)                             */
/* ------------------------------------------------------------------ */

/** Aviso cuando falta el SteamID64 guardado (UI-SP01, AC-SP9). */
const DETAIL_STEAM_MISSING_ID_MESSAGE =
  'Configura tu SteamID64 en «Mi biblioteca» para sincronizar las horas.';
/** Aviso cuando el juego no está en la biblioteca de Steam (UI-SP01). */
const DETAIL_STEAM_NOT_FOUND_MESSAGE =
  'No se encontró el juego en tu biblioteca de Steam.';
/** Prefijo del aviso de éxito tras sincronizar las horas (UI-SP01, AC-SP8). */
const DETAIL_STEAM_UPDATED_PREFIX = 'Horas actualizadas: ';

/* ------------------------------------------------------------------ */
/* DLC block constants (UI-G07, UI-G08, ALG-G08, D-G04, D-G11)          */
/* ------------------------------------------------------------------ */

/** Error mostrado cuando los DLCs no se pueden cargar (AC-G20). */
const DLC_LOAD_ERROR_MESSAGE =
  'No se pudieron cargar los DLCs. Inténtalo de nuevo.';
/**
 * Empty state after a valid load with zero expansions: RAWG has none
 * registered for this title and the manual DLC add remains available
 * (UI-DR01, AC-DR5).
 */
const DLC_EMPTY_MESSAGE =
  'RAWG no tiene expansiones registradas para este título. Puedes añadirlas con el botón de alta manual de DLC.';
/**
 * Neutral empty state used when RAWG never answered about the
 * expansions of the title (no resolved candidate or no API key): it
 * does not claim that RAWG has none registered (UI-DR01, AC-DR3).
 */
const DLC_EMPTY_NEUTRAL_MESSAGE = 'Este juego no tiene DLCs registrados.';
/**
 * Informative notice shown when `RAWG_API_KEY` is missing: it names the
 * absent key and reminds the manual DLC add instead of the generic
 * network error (UI-DR01, AC-DR4).
 */
const DLC_NO_API_KEY_MESSAGE =
  'Falta la clave RAWG_API_KEY: no se pueden buscar expansiones. Puedes añadir DLCs con «Añadir DLC manualmente».';
/** Estado vacío cuando el filtro activo oculta todos los DLCs (AC-G22). */
const DLC_EMPTY_FILTER_MESSAGE = 'No hay DLCs que coincidan con el filtro.';
/** Error genérico de una acción sobre un DLC. */
const DLC_ACTION_ERROR_MESSAGE = 'No se pudo actualizar el DLC.';
/** Error al eliminar un DLC. */
const DLC_DELETE_ERROR_MESSAGE = 'No se pudo eliminar el DLC.';
/** Confirmación antes de eliminar un DLC. */
const DLC_DELETE_CONFIRM_MESSAGE = '¿Eliminar este DLC?';
/** Error del alta manual cuando falta el título (AC-G23). */
const DLC_TITLE_ERROR_MESSAGE = 'El título del DLC es obligatorio.';
/** Error del alta manual de un DLC (AC-G23). */
const DLC_ADD_ERROR_MESSAGE = 'No se pudo añadir el DLC.';
/** Aviso de alta manual correcta (AC-G23). */
const DLC_ADD_SUCCESS_MESSAGE = 'DLC añadido a la lista.';
/** Aviso de DLC actualizado. */
const DLC_UPDATED_MESSAGE = 'DLC actualizado.';
/** Aviso tras importar las expansiones de RAWG. */
const DLC_IMPORT_SUCCESS_MESSAGE = 'Expansiones importadas.';
/** Etiqueta del botón «Buscar expansiones» mientras se importan (ALG-G08). */
const DLC_BUSY_IMPORT_LABEL = 'Buscando expansiones…';
/** Etiqueta de los botones de escritura mientras guardan (ALG-G08). */
const DLC_BUSY_SAVE_LABEL = 'Guardando…';
/** Modo «importando expansiones» del bloque de DLCs. */
const DLC_BUSY_IMPORT = 'import';
/** Modo «guardando cambios» del bloque de DLCs. */
const DLC_BUSY_SAVE = 'save';

/** Filtro «Todos» de `game-detail-dlcs-filter` (AC-G22). */
const DLC_FILTER_ALL = 'all';
/** Filtro «En propiedad» de `game-detail-dlcs-filter` (AC-G22). */
const DLC_FILTER_OWNED = 'owned';
/** Filtro «Pendientes de comprar» (AC-G22). */
const DLC_FILTER_MISSING = 'missing';

/* ------------------------------------------------------------------ */
/* Module state                                                       */
/* ------------------------------------------------------------------ */

/** @type {Map<string, object>} Rawg id (as text) → library document. */
let tracked = new Map();
/** @type {object[]} Library snapshot. */
let games = [];
/**
 * `true` when the library snapshot has already been received: the
 * in-memory index is then authoritative (REQ-CSM-2, contrato R2a).
 * @type {boolean}
 */
let librarySnapshotReceived = false;
/**
 * Resolvers waiting for the library index to be rebuilt (REQ-CSM-2).
 * @type {Array<(ready: boolean) => void>}
 */
let libraryIndexWaiters = [];
/**
 * Last documents painted in the three catalog sections (REQ-CSM-9): the
 * late snapshot repaints them without any new request.
 * @type {{ popular: object[], topRated: object[], recent: object[] }}
 */
let catalogSectionDocs = { popular: [], topRated: [], recent: [] };
/**
 * Last documents painted in the catalog search grid (REQ-CSM-9).
 * @type {object[]}
 */
let catalogSearchDocs = [];
/**
 * Signature of the library index at the last catalog paint (REQ-CSM-9):
 * the late snapshot only repaints the cards when the index changed.
 * @type {string|null}
 */
let catalogIndexSignature = null;
/** @type {object[]} Collections snapshot. */
let collections = [];
/** @type {object} Library filters (keys of `DEFAULT_LIBRARY_FILTERS`). */
let libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
let activeTab = 'catalog';
let searchToken = 0;
let sectionToken = 0;
let steamBusy = false;
/** @type {boolean} A Steam playtime sync of the open game is in flight. */
let detailSteamBusy = false;
let cardCounter = 0;
/** @type {string|null} Id of the collection being edited (null = create mode). */
let collectionEditingId = null;
/** @type {HTMLElement|null} «Cancelar» button of the collections form. */
let collectionCancelButton = null;

/** @type {Record<string, HTMLElement|null>} */
const els = {};

/** @type {Array<() => void>} */
let cleanups = [];

/** @type {WeakMap<HTMLElement, object>} Catalog summary of each «Añadir» button. */
const catalogSummaries = new WeakMap();

let debouncedCatalogSearch = null;
let debouncedLibrarySearch = null;

/* ------------------------------------------------------------------ */
/* Detail dialog state (UI-G06, D-G13)                                */
/* ------------------------------------------------------------------ */

/**
 * @typedef {Object} DetailPersonal
 * @property {string} userRating Last saved rating, as written.
 * @property {string} userReview Last saved review.
 * @property {string} tags Last saved tags, comma separated.
 * @property {boolean} hasSpoilers Last saved spoiler flag.
 * @property {string} posterUrl Last saved external cover URL, normalized.
 */

/**
 * @typedef {Object} DetailState
 * @property {string} docId Firestore id of the library document (empty when
 *   the game is not in the library).
 * @property {object|null} game Last rendered document.
 * @property {boolean} inLibrary `true` when the document can be written.
 * @property {boolean} busy A write is in progress.
 * @property {boolean} spoilerRevealed The spoilered review is visible.
 * @property {HTMLElement|null} trigger Element that opened the dialog.
 * @property {DetailPersonal} saved Last persisted personal values.
 * @property {object|null} raw Catalog payload of RAWG used to add the game
 *   to the library (only in the catalog context).
 */

/**
 * Creates the initial state of the detail dialog.
 * @returns {DetailState}
 */
function createDetailState() {
  return {
    docId: '',
    game: null,
    inLibrary: false,
    busy: false,
    spoilerRevealed: false,
    trigger: null,
    saved: {
      userRating: '',
      userReview: '',
      tags: '',
      hasSpoilers: false,
      posterUrl: '',
    },
    raw: null,
  };
}

/** @type {DetailState} */
let detail = createDetailState();

/**
 * Aviso compacto del catálogo dentro de la ficha: badge con el texto
 * «No está en tu biblioteca» y botón «Añadir a biblioteca»
 * (UI-U03a, UI-U03b).
 *
 * @type {HTMLElement|null}
 */
let detailHintNode = null;

/**
 * Botón «Añadir a biblioteca» del aviso compacto de la ficha
 * (`#game-detail-add`) (UI-U03b).
 *
 * @type {HTMLElement|null}
 */
let detailAddButton = null;

/**
 * `true` mientras el botón «Añadir a biblioteca» está haciendo el alta:
 * evita altas duplicadas (UI-U03b).
 *
 * @type {boolean}
 */
let detailAddPending = false;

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

  // Chip «Pendientes» de «Mi Biblioteca» (UI-CX06, REQ-CX05, D-CX02).
  // `index.html` no le da un id estable: se localiza por su atributo
  // `data-pending-filter` y es el único chip de la sección de juegos.
  els.libraryPending = document.querySelector('[data-pending-filter="games"]');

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

  els.manualForm = byId('games-manual-form');
  els.manualTitle = byId('games-manual-title');
  els.manualYear = byId('games-manual-year');
  els.manualPlatform = byId('games-manual-platform');
  els.manualStatus = byId('games-manual-status');
  els.manualError = byId('games-manual-error');
  els.manualSubmit = byId('games-manual-submit');

  els.detail = byId('game-detail');
  els.detailTitle = byId('game-detail-title');
  els.detailCover = byId('game-detail-cover');
  els.detailCoverUrl = byId('game-detail-cover-url');
  els.detailCoverPreview = byId('game-detail-cover-preview');
  els.detailBackground = byId('game-detail-background');
  els.detailRelease = byId('game-detail-release');
  els.detailPlatforms = byId('game-detail-platforms');
  els.detailDevelopers = byId('game-detail-developers');
  els.detailPublishers = byId('game-detail-publishers');
  els.detailGenres = byId('game-detail-genres');
  els.detailRawgTags = byId('game-detail-rawg-tags');
  els.detailOverview = byId('game-detail-overview');
  els.detailPlaytimeAvg = byId('game-detail-playtime-avg');
  els.detailMetacritic = byId('game-detail-metacritic');
  els.detailRawgRating = byId('game-detail-rawg-rating');
  els.detailStoreLink = byId('game-detail-store-link');
  els.detailRawgLink = byId('game-detail-rawg-link');

  els.detailStatus = byId('game-detail-status');
  els.detailFavorite = byId('game-detail-favorite');
  els.detailOwned = byId('game-detail-owned');
  els.detailPlatform = byId('game-detail-platform');
  els.detailStorefront = byId('game-detail-storefront');
  els.detailPlaytimeInput = byId('game-detail-playtime-input');
  els.detailSteamSync = byId('game-detail-steam-sync');
  els.detailSteamSyncStatus = byId('game-detail-steam-sync-status');
  els.detailCompletionCount = byId('game-detail-completion-count');
  els.detailCompletionInc = byId('game-detail-completion-inc');
  els.detailCompletionDec = byId('game-detail-completion-dec');
  els.detailStarted = byId('game-detail-started');
  els.detailCompleted = byId('game-detail-completed');
  els.detailLastPlayed = byId('game-detail-last-played');
  els.detailUserRating = byId('game-detail-user-rating');
  els.detailReview = byId('game-detail-review');
  els.detailSpoilers = byId('game-detail-spoilers');
  els.detailSpoilerWarning = byId('game-detail-spoiler-warning');
  els.detailSpoilerReveal = byId('game-detail-spoiler-reveal');
  els.detailTags = byId('game-detail-tags');
  els.detailCollections = byId('game-detail-collections');
  els.detailSave = byId('game-detail-save');
  els.detailRefresh = byId('game-detail-refresh');
  els.detailDelete = byId('game-detail-delete');
  els.detailClose = byId('game-detail-close');
  els.detailDirtyWarning = byId('game-detail-dirty-warning');
  els.detailError = byId('game-detail-error');

  // Bloque de DLCs (UI-G07).
  els.detailDlcs = byId('game-detail-dlcs');
  els.detailDlcsCount = byId('game-detail-dlcs-count');
  els.detailDlcsFilter = byId('game-detail-dlcs-filter');
  els.detailDlcsRefresh = byId('game-detail-dlcs-refresh');
  els.detailDlcsList = byId('game-detail-dlcs-list');
  els.detailDlcsEmpty = byId('game-detail-dlcs-empty');
  els.detailDlcsError = byId('game-detail-dlcs-error');
  els.detailDlcAdd = byId('game-detail-dlc-add');
  els.detailDlcForm = byId('game-detail-dlc-form');
  els.detailDlcTitle = byId('game-detail-dlc-title');
  els.detailDlcRelease = byId('game-detail-dlc-release');
  els.detailDlcNotes = byId('game-detail-dlc-notes');
  els.detailDlcSubmit = byId('game-detail-dlc-submit');
  els.detailDlcError = byId('game-detail-dlc-error');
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
  // Las tarjetas del catálogo se repintan con la fusión si el índice
  // cambió mientras la pestaña no estaba visible (REQ-CSM-9).
  if (key === 'catalog') refreshCatalogCards();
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
 * Resolver del índice de biblioteca para la fusión con el catálogo
 * (REQ-CSM-1, tabla R1a): la clave es SIEMPRE `String(rawgId)`.
 *
 * @param {string} externalId
 * @returns {object|undefined}
 */
function resolveTrackedEntry(externalId) {
  return tracked.get(String(externalId));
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

  // REQ-CSM-3: la fusión con la biblioteca ocurre AL CONSTRUIR el
  // modelo de la tarjeta (una fusión por item, no por repintado) y
  // NUNCA espera al índice: la búsqueda no se bloquea (C-2).
  const merge = mode === 'catalog'
    ? mergeCatalogWithLibraryItem(doc, resolveTrackedEntry)
    : null;
  const libraryItem = merge && merge.libraryItem ? merge.libraryItem : null;
  const trackedCard = Boolean(merge && merge.isTracked);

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
  // La nota personal gana sobre la externa cuando el juego está en la
  // biblioteca (C-3); en «Mi biblioteca» el valor es el de siempre.
  const rating = trackedCard && libraryItem && libraryItem.rating !== null
    ? libraryItem.rating
    : ratingOf(doc);
  const owned = source.owned === true;
  // El progreso de la biblioteca (minutos jugados, la unidad del
  // dominio) se pinta con el formateo de las tarjetas de «Mi
  // biblioteca» (tabla R1c).
  const hours = trackedCard && libraryItem && libraryItem.progress !== null
    ? hoursOf({ playtimeMinutes: libraryItem.progress }, 'library')
    : hoursOf(doc, mode);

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
    // En catálogo el estado es el de la biblioteca (REQ-CSM-3): el
    // catálogo no aporta estados.
    const mergedStatus = libraryItem ? libraryItem.status : '';
    const label = mode === 'library'
      ? statusLabel(source.status)
      : mergedStatus !== ''
        ? statusLabel(mergedStatus)
        : '';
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
      // UI-G06: abre la ficha del juego en el `<dialog>` de la sección.
      void openGameDetail(doc, mode, openElement);
    });
  }

  if (addElement) {
    addElement.id = `game-card-add-${uid}`;
    if (addElement.tagName === 'BUTTON') addElement.type = 'button';
    const catalogId = rawgId !== '' ? rawgId : docId;
    addElement.dataset.rawgId = catalogId;
    // El botón se marca para el refresh a nivel de sección (REQ-SAS-03,
    // D-SAS-07) y conserva su etiqueta original para poder restaurarla
    // (D-SAS-09).
    addElement.setAttribute('data-add-button', '');
    addElement.dataset.addLabel = ADD_BUTTON_LABEL;
    addElement.dataset.busy = 'false';
    const inLibrary = tracked.has(String(catalogId));
    addElement.disabled = false;
    setText(addElement, inLibrary ? IN_LIBRARY_BUTTON_LABEL : ADD_BUTTON_LABEL);
    if (inLibrary) addElement.setAttribute('data-in-library', '');
    setVisible(addElement, mode === 'catalog');
    if (mode === 'catalog') catalogSummaries.set(addElement, doc);
    on(addElement, 'click', () => handleAddToLibrary(addElement));
  }

  if (favoriteElement) {
    favoriteElement.id = `game-card-favorite-${uid}`;
    if (favoriteElement.tagName === 'BUTTON') {
      favoriteElement.type = 'button';
      if (mode === 'library') {
        // «Mi biblioteca»: el botón alterna el favorito (sin cambios).
        const favorite = isFavorite(doc);
        favoriteElement.setAttribute('aria-pressed', favorite ? 'true' : 'false');
        favoriteElement.dataset.gameId = docId;
        if (favoriteLabel) setText(favoriteLabel, favorite ? 'Quitar favorito' : 'Favorito');
        setVisible(favoriteElement, true);
        on(favoriteElement, 'click', () => handleToggleFavorite(favoriteElement));
      } else {
        // Catálogo: marcador de SOLO lectura (REQ-CSM-3). La tarjeta de
        // búsqueda nunca escribe en la biblioteca, así que el botón no
        // es interactivo ni escribe en Firestore.
        const favorite = trackedCard && libraryItem ? libraryItem.isFavorite : false;
        favoriteElement.setAttribute('aria-pressed', favorite ? 'true' : 'false');
        favoriteElement.dataset.gameId = '';
        favoriteElement.disabled = true;
        favoriteElement.setAttribute('aria-label', 'Favorito');
        if (favoriteLabel) setText(favoriteLabel, 'Favorito');
        setVisible(favoriteElement, favorite);
      }
    }
  }

  return card;
}

/**
 * Adds a catalog game to the library (UI-U03b, AC-U07).
 *
 * Shared by the «Añadir» button of the catalog cards and the
 * «Añadir a biblioteca» button of the detail dialog: both use the same
 * repository write (`addFromRawg`) with the default status of the module.
 *
 * The write is the only awaited step: the in-memory truth is committed by
 * the caller right after the promise resolves (REQ-SAS-02, D-SAS-04).
 *
 * @param {object} summary Catalog summary of the game.
 * @param {string} rawgId RAWG id of the game, as text.
 * @returns {Promise<string>} Id of the library document.
 */
async function addCatalogGameToLibrary(summary, rawgId) {
  const numericId = Number(rawgId);
  const docId = await addFromRawg({
    ...summary,
    rawgId: Number.isFinite(numericId) ? numericId : rawgId,
  });
  return docId;
}

/**
 * Tells whether a game is already in the in-memory truth (REQ-SAS-02).
 *
 * The lookup always normalizes the key with `String(...)` (ALG-SAS-01) and
 * fails towards `false`: a defensive lookup never breaks the UI (D-SAS-02).
 *
 * @param {string|number|undefined|null} rawgId
 * @returns {boolean}
 */
function isTrackedGame(rawgId) {
  try {
    if (rawgId === undefined || rawgId === null || rawgId === '') return false;
    return tracked.has(String(rawgId));
  } catch (error) {
    return false;
  }
}

/**
 * Releases the trigger button of an add operation (REQ-SAS-01, D-SAS-02).
 *
 * The button captured before the first `await` is always restored: it is
 * enabled again and shows «En biblioteca» when the in-memory truth already
 * contains the game, or its original label otherwise. It never throws and
 * it never relies on a timer (NFR-SAS-01).
 *
 * @param {HTMLElement|null} button
 * @param {string|number} rawgId
 * @param {string} idleLabel Original label of the button.
 */
function releaseAddButton(button, rawgId, idleLabel) {
  if (!button) return;
  const inLibrary = isTrackedGame(rawgId);
  try {
    button.dataset.busy = 'false';
    button.disabled = false;
    setText(button, inLibrary ? IN_LIBRARY_BUTTON_LABEL : idleLabel);
    if (inLibrary) button.setAttribute('data-in-library', '');
    else button.removeAttribute('data-in-library');
  } catch (error) {
    // D-SAS-02: the release never throws.
  }
}

/**
 * Adds a catalog game to the library (REQ-SAS-01, REQ-SAS-02, ALG-SAS-01).
 *
 * The trigger button and its original label are captured before the first
 * `await` (D-SAS-01) and the `finally` releases them always: success,
 * error or cancellation (NFR-SAS-01, no timers).
 *
 * @param {HTMLElement} button
 */
async function handleAddToLibrary(button) {
  const summary = catalogSummaries.get(button);
  const rawgId = button?.dataset?.rawgId;
  if (!summary || !rawgId) return;

  // D-SAS-01: the button and its original label are captured before the
  // first `await`: the card can be re-rendered while the save is in flight.
  const trigger = button;
  const idleLabel = trigger.dataset.addLabel || ADD_BUTTON_LABEL;

  // A game that is already in the library is never written twice: the
  // button only mirrors the state (AC-SAS-02c).
  if (isTrackedGame(rawgId)) {
    releaseAddButton(trigger, rawgId, idleLabel);
    refreshCatalogAddButtons(els.root);
    return;
  }

  // The pending add marks the button as busy: the section refresh leaves
  // it alone until the `finally` releases it (D-SAS-08, AC-SAS-03e).
  trigger.disabled = true;
  trigger.dataset.busy = 'true';
  setText(trigger, ADDING_BUTTON_LABEL);

  try {
    await addCatalogGameToLibrary(summary, rawgId);
    // REQ-SAS-02 / ALG-SAS-01: atomic and synchronous commit of the
    // in-memory truth. The key is `String(rawgId)` and there is no awaited
    // step in between (D-SAS-04): the `finally` already sees the update.
    tracked.set(String(rawgId), summary);
    // El alta se confirma con el toast flotante compartido (UI-CX03):
    // el aviso inline de la sección deja de usarse para los guardados.
    setMessage(els.catalogError, '');
    showToast({ message: ADD_SUCCESS_MESSAGE, kind: 'success' });
  } catch (error) {
    // The error is reported and the button is released by the `finally`
    // (AC-SAS-01b): «Añadiendo…» never persists.
    showToast({ message: ADD_ERROR_MESSAGE, kind: 'error' });
  } finally {
    // Deterministic release (REQ-SAS-01, D-SAS-02).
    releaseAddButton(trigger, rawgId, idleLabel);
    // Card and detail show the same state in the same tick (UI-SAS-01).
    refreshCatalogAddButtons(els.root);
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
 * Synchronizes the «Añadir» buttons of the section (REQ-SAS-03).
 *
 * The root is resolved by the view (`#games-section`, which contains both
 * the results grid and the detail dialog) and it is passed as an argument:
 * there is no global `document.querySelector` inside (D-SAS-07).
 *
 * Only the state of the buttons is updated: cards and dialog are never
 * re-rendered, so the focus, the scroll and the listeners survive
 * (D-SAS-06, AC-SAS-03d).
 *
 * @param {HTMLElement|null} root Container of the section.
 */
function refreshCatalogAddButtons(root) {
  if (!root) return;
  const buttons = root.querySelectorAll('[data-add-button]');
  buttons.forEach((button) => {
    // D-SAS-08: a button with an add in flight is never released nor
    // relabelled by the refresh (AC-SAS-03e).
    if (button.dataset.busy === 'true') return;
    const rawgId = button.dataset.rawgId || '';
    const inLibrary = isTrackedGame(rawgId);
    button.disabled = false;
    // D-SAS-09: the original label of the button is preserved.
    setText(
      button,
      inLibrary
        ? IN_LIBRARY_BUTTON_LABEL
        : button.dataset.addLabel || ADD_BUTTON_LABEL
    );
    if (inLibrary) button.setAttribute('data-in-library', '');
    else button.removeAttribute('data-in-library');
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
  // La firma del índice queda fijada en el momento del pintado: el
  // snapshot tardío solo repinta cuando los datos personales cambian
  // (REQ-CSM-9).
  if (mode === 'catalog') catalogIndexSignature = libraryIndexSignature();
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

  const keys = ['popular', 'topRated', 'recent'];
  results.forEach((result, index) => {
    const { grid } = sections[index];
    if (result.status === 'fulfilled') {
      const docs = toGameDocs(result.value);
      // Los documentos pintados se guardan para el repintado tardío
      // (REQ-CSM-9): sin ellos no hay nada que volver a pintar.
      catalogSectionDocs[keys[index]] = docs;
      renderGameGrid(grid, docs, 'catalog');
      return;
    }
    const message = rawgMessageFor(result.reason);
    catalogSectionDocs[keys[index]] = [];
    renderPlaceholder(grid, message);
    showRawgNotice(message, 'warning');
  });
  refreshCatalogAddButtons(els.root);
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
    // Sin resultados pintados no hay nada que repintar (REQ-CSM-9).
    catalogSearchDocs = [];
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
      catalogSearchDocs = [];
      return;
    }
    setMessage(els.catalogEmpty, '');
    // Los documentos pintados se guardan para el repintado tardío
    // (REQ-CSM-9): el repintado no hace ninguna petición nueva.
    catalogSearchDocs = docs;
    renderGameGrid(els.catalogGrid, docs, 'catalog');
    refreshCatalogAddButtons(els.root);
  } catch (error) {
    if (token !== searchToken) return;
    clearNode(els.catalogGrid);
    setVisible(els.catalogGrid, false);
    catalogSearchDocs = [];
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
  // Chip «Pendientes» (UI-CX06, REQ-CX05, D-CX02): el filtro se compone
  // con los filtros combinables mediante `isPending` (AND).
  if (getPendingFilter()) {
    filtered = filtered.filter((game) => isPending('games', game));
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
/* Pending filter chip (UI-CX06, REQ-CX05, D-CX02, T-CX-27)            */
/* ------------------------------------------------------------------ */

/**
 * Reflects the state of the «Pendientes» filter of `gamesState.js` in
 * the chip: `aria-pressed` shows whether the filter is active (UI-CX06).
 */
function syncPendingChip() {
  const chip = els.libraryPending;
  if (!chip) return;
  chip.setAttribute('aria-pressed', getPendingFilter() ? 'true' : 'false');
}

/**
 * Wires the «Pendientes» chip of «Mi Biblioteca»: one tap toggles the
 * filter of `gamesState.js` (UI-CX06, REQ-CX05) and every change of
 * that state re-renders the library (D-CX02).
 *
 * The listener and the subscription are disposed by `unmountGames`
 * through `cleanups`.
 */
function setupPendingFilter() {
  const chip = els.libraryPending;
  if (!chip) return;

  on(chip, 'click', () => {
    togglePendingFilter();
  });

  const unsubscribe = subscribePendingFilter(() => {
    syncPendingChip();
    renderLibrary();
  });
  if (typeof unsubscribe === 'function') cleanups.push(unsubscribe);

  syncPendingChip();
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
/* Collections (UI-G04, UI-G09, DB-G03, AC-G19)                        */
/* ------------------------------------------------------------------ */

/** Etiqueta del botón de envío en modo «crear» (UI-G09). */
const COLLECTION_SUBMIT_CREATE_LABEL = 'Crear colección';
/** Etiqueta del botón de envío en modo «editar» (UI-G09). */
const COLLECTION_SUBMIT_EDIT_LABEL = 'Guardar cambios';
/** Título del formulario en modo «crear» (UI-G09). */
const COLLECTION_FORM_CREATE_TITLE = 'Nueva colección';
/** Título del formulario en modo «editar» (UI-G09). */
const COLLECTION_FORM_EDIT_TITLE = 'Editar colección';
/** Etiqueta del botón «Cancelar» del formulario de colecciones. */
const COLLECTION_CANCEL_LABEL = 'Cancelar';
/** Aviso de nombre vacío (UI-G09). */
const COLLECTION_NAME_REQUIRED_MESSAGE = 'El nombre no puede estar vacío.';
/** Aviso de colección creada. */
const COLLECTION_CREATED_MESSAGE = 'Colección creada.';
/** Aviso de colección actualizada. */
const COLLECTION_UPDATED_MESSAGE = 'Colección actualizada.';
/** Aviso de colección eliminada. */
const COLLECTION_DELETED_MESSAGE = 'Colección eliminada.';
/** Aviso de error al guardar la colección. */
const COLLECTION_SAVE_ERROR_MESSAGE = 'No se pudo guardar la colección.';
/** Aviso de error al eliminar la colección. */
const COLLECTION_DELETE_ERROR_MESSAGE = 'No se pudo eliminar la colección.';

/**
 * Creates the message nodes of the collections panel (`index.html` does
 * not ship them).
 */
function ensureCollectionMessageNodes() {
  const form = els.collectionsForm;
  if (!form) return;

  if (!els.collectionsError) {
    const node = document.createElement('p');
    node.id = 'games-collections-error';
    node.className = 'games-message games-message--error';
    node.setAttribute('role', 'alert');
    node.hidden = true;
    form.appendChild(node);
    els.collectionsError = node;
  }

  if (!els.collectionsStatus) {
    const node = document.createElement('p');
    node.id = 'games-collections-status';
    node.className = 'games-message games-message--status';
    node.setAttribute('role', 'status');
    node.hidden = true;
    form.appendChild(node);
    els.collectionsStatus = node;
  }
}

/**
 * Writes a notice in the status line of the collections panel.
 * @param {string} message
 */
function showCollectionStatus(message) {
  setMessage(els.collectionsStatus, message);
}

/**
 * Writes an error in the alert line of the collections panel.
 * @param {string} message
 */
function showCollectionError(message) {
  setMessage(els.collectionsError, message);
  setMessage(els.collectionsStatus, '');
}

/**
 * Spanish message of a repository error (falls back to a generic notice).
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
function collectionErrorMessage(error, fallback) {
  const source = /** @type {Record<string, unknown>} */ (error || {});
  const message = source.message;
  if (typeof message === 'string' && message.trim() !== '') return message;
  return fallback;
}

/**
 * Creates (only once) the «Cancelar» button of the collections form.
 * @returns {HTMLElement|null}
 */
function ensureCollectionCancelButton() {
  const form = els.collectionsForm;
  if (!form) return null;
  if (collectionCancelButton && collectionCancelButton.isConnected) {
    return collectionCancelButton;
  }
  const actions = form.querySelector('.games-field--actions');
  if (!(actions instanceof HTMLElement)) return null;
  const button = document.createElement('button');
  button.id = 'games-collection-cancel';
  button.type = 'button';
  button.className = 'btn btn--secondary';
  button.textContent = COLLECTION_CANCEL_LABEL;
  actions.appendChild(button);
  collectionCancelButton = button;
  return button;
}

/**
 * Switches the collections form between the «create» and «edit» modes
 * (UI-G09).
 * @param {'create'|'edit'} mode
 */
function setCollectionFormMode(mode) {
  const editing = mode === 'edit';
  const form = els.collectionsForm;
  if (form) {
    const title = form.querySelector('.games-panel__subtitle');
    setText(
      title instanceof HTMLElement ? title : null,
      editing ? COLLECTION_FORM_EDIT_TITLE : COLLECTION_FORM_CREATE_TITLE
    );
  }
  setText(
    els.collectionSubmit,
    editing ? COLLECTION_SUBMIT_EDIT_LABEL : COLLECTION_SUBMIT_CREATE_LABEL
  );
  const cancel = ensureCollectionCancelButton();
  if (cancel) cancel.hidden = !editing;
}

/**
 * Returns the collections form to the «create» mode and clears it.
 */
function resetCollectionForm() {
  collectionEditingId = null;
  if (els.collectionsForm && typeof els.collectionsForm.reset === 'function') {
    els.collectionsForm.reset();
  }
  setCollectionFormMode('create');
  showCollectionError('');
  showCollectionStatus('');
}

/**
 * Sends the collections form: it creates a new collection or saves the
 * changes of the one being edited (UI-G09, DB-G03).
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleCollectionsSubmit(event) {
  event.preventDefault();

  const name = controlValue(els.collectionName).trim();
  if (name === '') {
    showCollectionError(COLLECTION_NAME_REQUIRED_MESSAGE);
    if (els.collectionName && typeof els.collectionName.focus === 'function') {
      els.collectionName.focus();
    }
    return;
  }
  const description = controlValue(els.collectionDescription).trim();
  const editingId = collectionEditingId;

  showCollectionError('');
  if (els.collectionSubmit) els.collectionSubmit.disabled = true;
  try {
    if (editingId !== null) {
      await updateCollection(editingId, { name, description });
    } else {
      await createCollection({ name, description });
    }
    resetCollectionForm();
    showCollectionStatus(
      editingId !== null ? COLLECTION_UPDATED_MESSAGE : COLLECTION_CREATED_MESSAGE
    );
  } catch (error) {
    showCollectionError(collectionErrorMessage(error, COLLECTION_SAVE_ERROR_MESSAGE));
  } finally {
    if (els.collectionSubmit) els.collectionSubmit.disabled = false;
  }
}

/**
 * «Renombrar»: loads the collection in the form, in «edit» mode (UI-G09).
 * @param {string} collectionId
 */
function handleCollectionRename(collectionId) {
  const id = String(collectionId ?? '');
  if (id === '') return;
  const collection = collections.find((item) => String(item?.id ?? '') === id);
  if (!collection) return;
  const source = /** @type {Record<string, unknown>} */ (collection);
  const name = String(source.name ?? '');

  collectionEditingId = id;
  if (els.collectionName) els.collectionName.value = name;
  if (els.collectionDescription) {
    els.collectionDescription.value = String(source.description ?? '');
  }
  setCollectionFormMode('edit');
  showCollectionError('');
  showCollectionStatus(`Editando «${name}». Guarda los cambios o cancela.`);
  if (els.collectionName && typeof els.collectionName.focus === 'function') {
    els.collectionName.focus();
  }
}

/**
 * «Cancelar» (or Esc): discards the edition in progress and returns to
 * the «create» mode (UI-G09).
 */
function handleCollectionCancel() {
  resetCollectionForm();
  if (els.collectionName && typeof els.collectionName.focus === 'function') {
    els.collectionName.focus();
  }
}

/**
 * «Eliminar»: deletes the collection after confirming. The games are
 * kept (AC-G19).
 * @param {string} collectionId
 * @returns {Promise<void>}
 */
async function handleCollectionDelete(collectionId) {
  const id = String(collectionId ?? '');
  if (id === '') return;
  const collection = collections.find((item) => String(item?.id ?? '') === id);
  const name = collection ? String(collection.name ?? '') : '';

  const confirmed = window.confirm(
    `¿Eliminar la colección "${name}"? Los juegos no se borran.`
  );
  if (!confirmed) return;

  try {
    await deleteCollection(id);
    if (collectionEditingId === id) resetCollectionForm();
    showCollectionError('');
    showCollectionStatus(COLLECTION_DELETED_MESSAGE);
  } catch (error) {
    showCollectionError(
      collectionErrorMessage(error, COLLECTION_DELETE_ERROR_MESSAGE)
    );
  }
}

/**
 * «Ver juegos»: filters the library by the collection and opens the
 * «Mi biblioteca» tab (UI-G09, AC-G19).
 * @param {string} collectionId
 */
function handleCollectionOpen(collectionId) {
  const id = String(collectionId ?? '');
  if (id === '') return;
  const select = els.libraryCollection;
  if (select) {
    const exists = Array.from(select.options).some((option) => option.value === id);
    if (!exists) {
      const collection = collections.find((item) => String(item?.id ?? '') === id);
      const option = document.createElement('option');
      option.value = id;
      option.textContent = collection ? String(collection.name ?? '') : id;
      select.appendChild(option);
    }
    select.value = id;
  }
  libraryFilters = { ...libraryFilters, collection: id };
  activateTab('library');
}

/**
 * Delegated click handler of the collections list: the list is repainted
 * with every snapshot, so the actions are delegated (UI-G09).
 * @param {Event} event
 */
function handleCollectionsClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const item = target.closest('[data-game-role="collection-item"]');
  if (!(item instanceof HTMLElement)) return;
  const collectionId = item.dataset.collectionId ?? '';

  if (target.closest('[data-game-role="collection-open"]')) {
    handleCollectionOpen(collectionId);
    return;
  }
  if (target.closest('[data-game-role="collection-rename"]')) {
    handleCollectionRename(collectionId);
    return;
  }
  if (target.closest('[data-game-role="collection-delete"]')) {
    void handleCollectionDelete(collectionId);
  }
}

/**
 * Esc cancels the edition in progress (UI-G09).
 * @param {KeyboardEvent} event
 */
function handleCollectionsKeydown(event) {
  if (event.key !== 'Escape') return;
  if (collectionEditingId === null) return;
  event.preventDefault();
  handleCollectionCancel();
}

function setupCollections() {
  ensureCollectionMessageNodes();
  setCollectionFormMode('create');

  if (els.collectionsForm) {
    on(els.collectionsForm, 'submit', (event) => {
      event.preventDefault();
      void handleCollectionsSubmit(event);
    });
    on(els.collectionsForm, 'keydown', handleCollectionsKeydown);
  }
  if (els.collectionsList) {
    on(els.collectionsList, 'click', handleCollectionsClick);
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

  // El id va en el `data-attribute` del elemento: las acciones se
  // delegan en la lista (se repinta con cada snapshot).
  item.dataset.collectionId = String(source.id ?? '');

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
      openElement.disabled = false;
    }
  }
  if (renameElement) {
    renameElement.id = `games-collection-rename-${uid}`;
    renameElement.disabled = false;
    if (renameElement.tagName === 'BUTTON') {
      renameElement.type = 'button';
      renameElement.setAttribute('aria-label', `Renombrar o describir la colección ${name}`);
    }
  }
  if (deleteElement) {
    deleteElement.id = `games-collection-delete-${uid}`;
    deleteElement.disabled = false;
    if (deleteElement.tagName === 'BUTTON') {
      deleteElement.type = 'button';
      deleteElement.setAttribute('aria-label', `Eliminar la colección ${name}`);
    }
  }
  return item;
}

/* ------------------------------------------------------------------ */
/* Detail dialog (UI-G06, ALG-G03, ALG-G06, ALG-G09, D-G13)           */
/* ------------------------------------------------------------------ */

/** Aviso de cambio de favorito. */
const DETAIL_FAVORITE_UPDATED_MESSAGE = 'Favorito actualizado.';
/** Aviso genérico de campo de seguimiento actualizado. */
const DETAIL_UPDATED_MESSAGE = 'Juego actualizado.';
/** Aviso de spoiler. */
const DETAIL_SPOILER_MESSAGE = 'Contiene spoilers';

/** es-ES formatters used by the detail dialog. */
const esDateFormatter = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const esDateTimeFormatter = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const esIntegerFormatter = new Intl.NumberFormat('es-ES');

/**
 * Reads a list of non empty strings from a document field.
 * @param {unknown} value
 * @returns {string[]}
 */
function stringList(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed !== '') result.push(trimmed);
  }
  return result;
}

/**
 * Converts a timestamp (`Timestamp` de Firestore, `Date`, epoch en
 * milisegundos o texto ISO) into a `Date`.
 * @param {unknown} value
 * @returns {Date|null}
 */
function toDate(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'object') {
    const source = /** @type {Record<string, unknown>} */ (value);
    if (typeof source.toDate === 'function') {
      const date = source.toDate();
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
    }
    if (typeof source.toMillis === 'function') {
      const millis = Number(source.toMillis());
      return Number.isFinite(millis) ? new Date(millis) : null;
    }
    if (typeof source.seconds === 'number') {
      return new Date(source.seconds * 1000);
    }
  }
  return null;
}

/**
 * Formats a date in es-ES («12 de mayo de 2024»).
 * @param {unknown} value
 * @returns {string}
 */
function formatEsDate(value) {
  const date = toDate(value);
  return date === null ? '' : esDateFormatter.format(date);
}

/**
 * Formats a date and time in es-ES («12 de mayo de 2024, 20:15»).
 * @param {unknown} value
 * @returns {string}
 */
function formatEsDateTime(value) {
  const date = toDate(value);
  return date === null ? '' : esDateTimeFormatter.format(date);
}

/**
 * Formats a date as the value of an `<input type="date">` («2024-05-12»).
 * @param {unknown} value
 * @returns {string}
 */
function formatDateInputValue(value) {
  const date = toDate(value);
  if (date === null) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Formats a number with the es-ES decimal comma («4,5»).
 * @param {unknown} value
 * @returns {string}
 */
function formatDecimalEs(value) {
  const numeric = toNumber(value);
  if (numeric === null) return '';
  return String(Math.round(numeric * 100) / 100).replace('.', ',');
}

/**
 * Formats an integer with the es-ES thousands separator («12.345»).
 * @param {unknown} value
 * @returns {string}
 */
function formatIntegerEs(value) {
  const numeric = toNumber(value);
  if (numeric === null) return '';
  return esIntegerFormatter.format(Math.round(numeric));
}

/**
 * Tells whether a `<select>` already offers an option.
 * @param {HTMLSelectElement|null} select
 * @param {string} value
 * @returns {boolean}
 */
function hasOptionValue(select, value) {
  if (!select || value === '') return false;
  for (const option of Array.from(select.options)) {
    if (option.value === value) return true;
  }
  return false;
}

/**
 * Splits the tags field into a list of tags (comma separated).
 * @param {unknown} value
 * @returns {string[]}
 */
function parseTagsInput(value) {
  const parts = String(value ?? '')
    .split(',')
    .map((tag) => tag.trim());
  return stringList(parts);
}

/**
 * Parsed personal rating, `null` when it is empty and `NaN` when it is not
 * valid (ALG-G09).
 * @param {unknown} raw
 * @returns {number|null}
 */
function ratingValue(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return null;
  try {
    const value = parseUserRating(text);
    return value === null ? null : value;
  } catch (error) {
    return Number.NaN;
  }
}

/**
 * Sets the target of an external link and hides it when there is no URL
 * (AC-G04).
 * @param {HTMLElement|null} link
 * @param {string} url
 */
function applyDetailLink(link, url) {
  if (!link) return;
  const clean = typeof url === 'string' ? url.trim() : '';
  if (clean === '') {
    link.removeAttribute('href');
    link.hidden = true;
    return;
  }
  link.setAttribute('href', clean);
  link.hidden = false;
}

/**
 * Elementos que llevan el marcador de portada vacía: la vista previa y,
 * cuando existe, su contenedor `.detail-cover` (UI-CX04).
 *
 * @returns {HTMLElement[]}
 */
function gameCoverPreviewContainers() {
  const preview = els.detailCoverPreview;
  if (!preview) return [];
  const containers = [preview];
  const parent = preview.closest ? preview.closest('.detail-cover') : null;
  if (parent instanceof HTMLElement && parent !== preview) containers.push(parent);
  return containers;
}

/**
 * Marca (o no) la vista previa como vacía: el placeholder sellado
 * `.detail-cover--empty` (UI-CX04).
 *
 * @param {boolean} empty
 */
function setGameCoverPreviewEmpty(empty) {
  for (const container of gameCoverPreviewContainers()) {
    if (empty) container.classList.add(DETAIL_COVER_EMPTY_CLASS);
    else container.classList.remove(DETAIL_COVER_EMPTY_CLASS);
  }
}

/**
 * Previsualiza la portada externa escrita en el campo (UI-CX05).
 *
 * El `src` solo se escribe cuando la URL es válida (ALG-CX03-R1..R3): un
 * valor no válido nunca se previsualiza ni llega a la red (ALG-CX03-R4).
 * Sin imagen válida se marca el placeholder `.detail-cover--empty`
 * (UI-CX04).
 *
 * @param {string} value Valor del campo de portada.
 */
function renderGameCoverPreview(value) {
  const preview = els.detailCoverPreview;
  if (!preview) return;

  const validation = validateCoverUrl(value);
  if (!validation.ok) {
    preview.removeAttribute('src');
    preview.setAttribute('alt', '');
    setGameCoverPreviewEmpty(true);
    return;
  }

  setGameCoverPreviewEmpty(false);
  preview.setAttribute('src', validation.url.href);
  preview.setAttribute('alt', 'Vista previa de la portada');
}

/**
 * Lee el campo de la portada externa de la ficha (REQ-CX04).
 *
 * El campo puede no existir todavía: en ese caso la portada guardada no
 * se toca. Un campo vacío significa «sin portada local»: no hay cambio.
 * Una URL no válida se rechaza con su motivo y nunca se persiste
 * (ALG-CX03-R4).
 *
 * @returns {{ ok: true, url: string }|{ ok: false, reason: string }|null}
 *   `null` cuando el campo no existe o está vacío.
 */
function readGameCoverUrl() {
  const input = els.detailCoverUrl;
  if (!input) return null;

  const value = controlValue(input).trim();
  if (value === '') return null;

  const validation = validateCoverUrl(value);
  if (!validation.ok) return { ok: false, reason: validation.reason };
  return { ok: true, url: validation.url.href };
}

/**
 * Pinta la portada de la ficha (UI-CX04, D-CX03).
 *
 * Si la imagen no se puede cargar se marca el placeholder sellado
 * `.detail-cover--empty` (UI-CX04).
 *
 * @param {HTMLElement|null} image Elemento de portada de la ficha.
 * @param {string|null} src URL absoluta de la portada.
 * @param {string} alt Texto alternativo de la imagen.
 */
function setGameCoverImage(image, src, alt) {
  const cover = image || els.detailCover;
  if (!cover) return;

  const url = typeof src === 'string' ? src : '';
  cover.onerror = null;

  if (url === '') {
    cover.removeAttribute('src');
    cover.setAttribute('alt', '');
    cover.classList.add(DETAIL_COVER_EMPTY_CLASS);
    cover.hidden = true;
    return;
  }

  cover.classList.remove(DETAIL_COVER_EMPTY_CLASS);
  cover.setAttribute('src', url);
  cover.setAttribute('alt', alt);
  cover.hidden = false;
  cover.onerror = () => {
    cover.onerror = null;
    cover.removeAttribute('src');
    cover.setAttribute('alt', '');
    cover.classList.add(DETAIL_COVER_EMPTY_CLASS);
    cover.hidden = true;
  };
}

/**
 * Limpia la vista previa de la portada externa: sin imagen y sin el
 * marcador de placeholder (UI-CX04).
 */
function clearGameCoverPreview() {
  const preview = els.detailCoverPreview;
  if (preview) {
    preview.removeAttribute('src');
    preview.setAttribute('alt', '');
  }
  setGameCoverPreviewEmpty(false);
}

/**
 * «input»/«change» del campo de portada externa (UI-CX05).
 *
 * Solo se previsualiza una URL válida (ALG-CX03-R1..R3): un valor no
 * válido nunca llega a la red y se avisa en el toast compartido
 * (ALG-CX03-R4, UI-CX03). Un campo vacío no previsualiza nada.
 */
function handleGameCoverInput() {
  const value = controlValue(els.detailCoverUrl).trim();

  if (value === '') {
    if (els.detailCoverUrl) els.detailCoverUrl.setAttribute('aria-invalid', 'false');
    clearGameCoverPreview();
    updateDirtyWarning();
    return;
  }

  const validation = validateCoverUrl(value);
  if (!validation.ok) {
    if (els.detailCoverUrl) els.detailCoverUrl.setAttribute('aria-invalid', 'true');
    // La vista previa se queda vacía: la URL no válida no se muestra.
    renderGameCoverPreview(value);
    showToast({ message: validation.reason, kind: 'error' });
    updateDirtyWarning();
    return;
  }

  if (els.detailCoverUrl) els.detailCoverUrl.setAttribute('aria-invalid', 'false');
  renderGameCoverPreview(value);
  updateDirtyWarning();
}

/**
 * «error» de la vista previa: la imagen no se pudo cargar, así que se
 * muestra el placeholder sellado `.detail-cover--empty` (UI-CX04).
 */
function handleGameCoverPreviewError() {
  const preview = els.detailCoverPreview;
  if (preview) {
    preview.removeAttribute('src');
    preview.setAttribute('alt', '');
  }
  setGameCoverPreviewEmpty(true);
}

/**
 * Renders the catalog block of the dialog: metadatos de RAWG, nota de
 * Metacritic, nota de RAWG y enlaces (AC-G04).
 *
 * @param {object} game
 */
function renderDetailMeta(game) {
  const data = /** @type {Record<string, unknown>} */ (game ?? {});
  const title =
    typeof data.title === 'string' && data.title !== '' ? data.title : 'Sin título';
  setText(els.detailTitle, title);

  // Portada y fondo.
  // El campo local `posterUrl` (validado) tiene prioridad sobre la imagen
  // de RAWG, que actúa como respaldo (D-CX03, REQ-CX04).
  const localPoster = typeof data.posterUrl === 'string' ? data.posterUrl : '';
  const rawgCover = typeof data.coverUrl === 'string' ? data.coverUrl : '';
  const rawgBackground = typeof data.backgroundUrl === 'string' ? data.backgroundUrl : '';
  const posterPath = typeof data.posterPath === 'string' ? data.posterPath : '';
  // El campo local validado tiene prioridad sobre el respaldo de RAWG
  // (D-CX03). Solo se delega a `resolveCoverUrl` una URL absoluta: las
  // imágenes de RAWG ya son completas y una ruta relativa de TMDB no
  // corresponde a esta sección.
  const fallback = rawgCover.includes('://')
    ? rawgCover
    : (posterPath.includes('://') ? posterPath : '');
  const cover = resolveCoverUrl(localPoster, fallback) ?? '';
  setGameCoverImage(els.detailCover, cover, `Portada de ${title}`);
  const background = rawgBackground !== '' ? rawgBackground : rawgCover;
  if (els.detailBackground) {
    if (background !== '') {
      els.detailBackground.setAttribute('src', background);
      els.detailBackground.hidden = false;
    } else {
      els.detailBackground.removeAttribute('src');
      els.detailBackground.hidden = true;
    }
  }

  // Fecha de lanzamiento (es-ES) con el año como reserva.
  const release = formatEsDate(data.releaseDate);
  const releaseYear = toNumber(data.releaseYear);
  setText(
    els.detailRelease,
    release !== '' ? release : releaseYear === null ? '' : String(releaseYear)
  );

  // Listas de metadatos.
  const platforms = stringList(data.platforms ?? data.platformNames);
  const developers = stringList(data.developers);
  const publishers = stringList(data.publishers);
  const genres = stringList(data.genres ?? data.genreNames);
  const rawgTags = stringList(data.rawgTags);
  setText(els.detailPlatforms, platforms.join(', ') || DETAIL_EMPTY_VALUE);
  setText(els.detailDevelopers, developers.join(', ') || DETAIL_EMPTY_VALUE);
  setText(els.detailPublishers, publishers.join(', ') || DETAIL_EMPTY_VALUE);
  setText(els.detailGenres, genres.join(', ') || DETAIL_EMPTY_VALUE);
  setText(els.detailRawgTags, rawgTags.join(', ') || DETAIL_EMPTY_VALUE);

  // Sinopsis.
  const overview = typeof data.overview === 'string' ? data.overview : '';
  setText(els.detailOverview, overview);
  setVisible(els.detailOverview, overview !== '');

  // Duración media («12 h de media»).
  const average = toNumber(data.avgPlaytimeHours);
  setText(
    els.detailPlaytimeAvg,
    average === null
      ? `${DETAIL_EMPTY_VALUE}${DETAIL_AVG_PLAYTIME_SUFFIX}`
      : `${formatDecimalEs(average)}${DETAIL_AVG_PLAYTIME_SUFFIX}`
  );

  // «Metacritic 87» y «RAWG 4,5 (12.345 valoraciones)»: las notas
  // externas nunca se mezclan con la nota personal (AC-G04).
  const metacritic = toNumber(data.metacritic);
  setText(
    els.detailMetacritic,
    metacritic === null ? DETAIL_EMPTY_VALUE : `Metacritic ${Math.round(metacritic)}`
  );

  const rawgRating = toNumber(data.rawgRating ?? data.rating);
  const rawgCount = toNumber(data.rawgRatingCount ?? data.ratingCount);
  if (rawgRating === null) {
    setText(els.detailRawgRating, DETAIL_EMPTY_VALUE);
  } else if (rawgCount === null) {
    setText(els.detailRawgRating, `RAWG ${formatDecimalEs(rawgRating)}`);
  } else {
    setText(
      els.detailRawgRating,
      `RAWG ${formatDecimalEs(rawgRating)} (${formatIntegerEs(rawgCount)} valoraciones)`
    );
  }

  // Enlaces externos: se ocultan cuando la URL es `null` (AC-G04).
  applyDetailLink(els.detailStoreLink, typeof data.storeUrl === 'string' ? data.storeUrl : '');
  applyDetailLink(els.detailRawgLink, typeof data.rawgUrl === 'string' ? data.rawgUrl : '');
}

/**
 * Paints the favourite button of the dialog (`aria-pressed`).
 * @param {boolean} isFavorite
 */
function setDetailFavorite(isFavorite) {
  const button = els.detailFavorite;
  if (!button) return;
  button.setAttribute('aria-pressed', isFavorite ? 'true' : 'false');
  const label = button.querySelector('[data-game-role="favorite-label"]');
  if (label) {
    setText(label, isFavorite ? 'Quitar favorito' : 'Marcar como favorito');
  }
}

/**
 * Renders the tracking block: estado, favorito, propiedad, plataforma,
 * tienda, horas, partidas y fechas (UI-G06, REQ-G05..G07).
 *
 * @param {object} game
 */
function renderDetailTracking(game) {
  const data = /** @type {Record<string, unknown>} */ (game ?? {});

  // Estado.
  const status = typeof data.status === 'string' ? data.status : 'backlog';
  if (els.detailStatus) {
    els.detailStatus.value = Object.prototype.hasOwnProperty.call(
      STATUS_LABELS,
      status
    )
      ? status
      : 'backlog';
  }

  // Favorito y propiedad.
  setDetailFavorite(data.isFavorite === true);
  if (els.detailOwned) els.detailOwned.checked = data.owned === true;

  // Plataforma principal y tienda.
  if (els.detailPlatform) {
    const platform = typeof data.platform === 'string' ? data.platform : '';
    els.detailPlatform.value = hasOptionValue(els.detailPlatform, platform) ? platform : '';
  }
  if (els.detailStorefront) {
    const store = typeof data.store === 'string' ? data.store : '';
    els.detailStorefront.value = hasOptionValue(els.detailStorefront, store) ? store : '';
  }

  // Horas jugadas con coma decimal («12,5»).
  const minutes = toNumber(data.playtimeMinutes);
  if (els.detailPlaytimeInput) {
    els.detailPlaytimeInput.value =
      minutes === null || minutes <= 0 ? '' : formatDecimalEs(minutes / 60);
  }

  // Partidas completadas («3 partidas»).
  const count = toNumber(data.completionCount);
  const total = count === null ? 0 : Math.max(0, Math.trunc(count));
  setText(
    els.detailCompletionCount,
    `${total} ${total === 1 ? 'partida' : 'partidas'}`
  );

  // Fechas: las gestiona las transiciones de ALG-G03, así que solo se
  // muestran (el repositorio no expone un escritor de fechas).
  if (els.detailStarted) {
    els.detailStarted.value = formatDateInputValue(data.startedAt);
    els.detailStarted.readOnly = true;
    els.detailStarted.setAttribute('aria-readonly', 'true');
  }
  if (els.detailCompleted) {
    els.detailCompleted.value = formatDateInputValue(data.completedAt);
    els.detailCompleted.readOnly = true;
    els.detailCompleted.setAttribute('aria-readonly', 'true');
  }
  setText(
    els.detailLastPlayed,
    `${DETAIL_LAST_PLAYED_PREFIX}${formatEsDateTime(data.lastPlayedAt) || DETAIL_EMPTY_VALUE}`
  );
}

/**
 * Renders one checkbox per user collection (AC-G19).
 * @param {object} game
 */
function renderDetailCollections(game) {
  const container = els.detailCollections;
  if (!container) return;

  clearNode(container);
  const selected = new Set(
    stringList(/** @type {Record<string, unknown>} */ (game ?? {}).collectionIds)
  );

  for (const collection of collections) {
    const id = String(/** @type {Record<string, unknown>} */ (collection ?? {}).id ?? '');
    if (id === '') continue;
    const label = document.createElement('label');
    label.className = 'games-checkbox';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `game-detail-collection-${id}`;
    input.value = id;
    input.checked = selected.has(id);
    input.dataset.collectionId = id;
    label.append(input, document.createTextNode(` ${String(collection?.name ?? '')}`));
    container.appendChild(label);
  }

  if (collections.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'games-hint';
    hint.textContent = 'Aún no tienes colecciones.';
    container.appendChild(hint);
  }

  updateDetailControls();
}

/**
 * Renders the personal block: nota, reseña, spoilers y etiquetas
 * (REQ-G08, D-G13).
 *
 * @param {object} game
 */
function renderDetailPersonal(game) {
  const data = /** @type {Record<string, unknown>} */ (game ?? {});

  const userRating = toNumber(data.userRating);
  const ratingText = userRating === null ? '' : formatDecimalEs(userRating);
  if (els.detailUserRating) {
    els.detailUserRating.value = ratingText;
    els.detailUserRating.setAttribute('aria-invalid', 'false');
  }

  const review = typeof data.userReview === 'string' ? data.userReview : '';
  if (els.detailReview) els.detailReview.value = review;

  const hasSpoilers = data.hasSpoilers === true;
  if (els.detailSpoilers) els.detailSpoilers.checked = hasSpoilers;

  const tags = stringList(data.tags);
  const tagsText = tags.join(', ');
  if (els.detailTags) els.detailTags.value = tagsText;

  // Portada externa (REQ-CX04): el campo se rellena con la URL guardada y
  // se previsualiza. Un valor escrito por la persona usuaria nunca se
  // descarta al repintar la ficha.
  const storedPosterUrl = typeof data.posterUrl === 'string' ? data.posterUrl : '';
  if (els.detailCoverUrl) {
    if (controlValue(els.detailCoverUrl).trim() === '' && storedPosterUrl !== '') {
      els.detailCoverUrl.value = storedPosterUrl;
    }
    renderGameCoverPreview(controlValue(els.detailCoverUrl));
  }

  // Últimos valores guardados: punto de partida del aviso «Cambios sin
  // guardar» (AC-G33).
  detail.saved = {
    userRating: ratingText,
    userReview: review,
    tags: tagsText,
    hasSpoilers,
    posterUrl: storedPosterUrl,
  };
  detail.spoilerRevealed = false;

  renderDetailCollections(data);
  renderSpoilerState();
  updateDirtyWarning();
}

/**
 * Hides the review while it contains spoilers and has not been revealed
 * (AC-G18).
 */
function renderSpoilerState() {
  const hasSpoilers = els.detailSpoilers ? els.detailSpoilers.checked : false;
  const review = els.detailReview ? els.detailReview.value.trim() : '';
  const hidden = hasSpoilers && review !== '' && !detail.spoilerRevealed;

  if (els.detailReview) els.detailReview.hidden = hidden;
  setVisible(els.detailSpoilerWarning, hidden);
  const text = els.detailSpoilerWarning?.querySelector('.game-detail__warning-text');
  if (text) setText(text, DETAIL_SPOILER_MESSAGE);
}

/**
 * Comparable value of the external cover URL: the normalized URL when it
 * is valid and the raw text otherwise. Avoids a false "unsaved changes"
 * warning caused only by the normalization of the URL.
 *
 * @param {unknown} value
 * @returns {string}
 */
function gameCoverComparable(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return '';
  const validation = validateCoverUrl(text);
  return validation.ok ? validation.url.href : text;
}

/**
 * Reads the personal block of the form.
 * @returns {DetailPersonal}
 */
function readDetailPersonal() {
  return {
    userRating: els.detailUserRating ? controlValue(els.detailUserRating).trim() : '',
    userReview: els.detailReview ? els.detailReview.value : '',
    tags: els.detailTags ? controlValue(els.detailTags).trim() : '',
    hasSpoilers: els.detailSpoilers ? els.detailSpoilers.checked : false,
    posterUrl: els.detailCoverUrl ? controlValue(els.detailCoverUrl).trim() : '',
  };
}

/**
 * `true` when the personal block has pending changes (AC-G33).
 * @returns {boolean}
 */
function isDetailDirty() {
  const current = readDetailPersonal();
  const saved = detail.saved;

  if (current.userReview !== saved.userReview) return true;
  if (current.hasSpoilers !== saved.hasSpoilers) return true;
  if (parseTagsInput(current.tags).join('|') !== parseTagsInput(saved.tags).join('|')) {
    return true;
  }
  if (ratingValue(current.userRating) !== ratingValue(saved.userRating)) return true;
  // Portada externa (REQ-CX04): un campo vacío significa «sin cambio», así
  // que no ensucia el aviso de cambios pendientes.
  if (current.posterUrl !== '') {
    return gameCoverComparable(current.posterUrl) !== gameCoverComparable(saved.posterUrl);
  }
  return false;
}

/**
 * Shows or hides the «Cambios sin guardar» warning (AC-G33).
 */
function updateDirtyWarning() {
  const node = els.detailDirtyWarning;
  if (!node) return;
  node.textContent = 'Cambios sin guardar';
  node.hidden = !isDetailDirty();
}

/**
 * Restores the pending edits of the personal block after a reload.
 * @param {DetailPersonal|null} pending
 */
function restoreDetailPersonal(pending) {
  if (!pending) return;
  if (els.detailUserRating) els.detailUserRating.value = pending.userRating;
  if (els.detailReview) els.detailReview.value = pending.userReview;
  if (els.detailTags) els.detailTags.value = pending.tags;
  if (els.detailSpoilers) els.detailSpoilers.checked = pending.hasSpoilers;
  if (els.detailCoverUrl) els.detailCoverUrl.value = pending.posterUrl ?? '';
  renderGameCoverPreview(controlValue(els.detailCoverUrl));
  renderSpoilerState();
  updateDirtyWarning();
}

/**
 * Shows a status message in the shared floating toast (UI-CX03).
 *
 * The dialog does not use an inline notice any more: the message is
 * announced by the live region of `js/ui/toast.js`, which never moves
 * the layout of the view.
 *
 * @param {string} message
 * @param {'success'|'info'} [kind='success'] Visual variant of the toast.
 */
function showDetailStatus(message, kind = 'success') {
  showToast({ message, kind });
}

/**
 * Shows an error: the shared floating toast (UI-CX03) and the
 * `role="alert"` node of the dialog, which keeps the assertive
 * announcement for assistive technologies.
 *
 * @param {string} message
 */
function showDetailError(message) {
  setMessage(els.detailError, message);
  showToast({ message, kind: 'error' });
}

/**
 * Clears the messages of the dialog.
 *
 * Only the error (`role="alert"`) node is emptied: the compact notice
 * of the library (`.game-detail__hint`) keeps its badge (UI-U03a,
 * UI-U03b) and the status is shown by the floating toast (UI-CX03).
 */
function clearDetailMessages() {
  setMessage(els.detailError, '');
}

/**
 * Writes the result of the Steam playtime sync in the status line of the
 * playtime field (UI-SP01, AC-SP8..AC-SP10).
 * @param {string} message
 * @param {'success'|'error'} state
 */
function showSteamSyncStatus(message, state) {
  const node = els.detailSteamSyncStatus;
  if (!node) return;
  node.textContent = typeof message === 'string' ? message : '';
  node.setAttribute('data-state', state === 'error' ? 'error' : 'success');
  node.hidden = false;
}

/**
 * Clears the status line of the Steam playtime sync (UI-SP01).
 */
function clearSteamSyncStatus() {
  const node = els.detailSteamSyncStatus;
  if (!node) return;
  node.textContent = '';
  node.removeAttribute('data-state');
  node.hidden = true;
}

/**
 * Marks the Steam playtime sync of the open game as busy: the button is
 * disabled with `aria-busy` while the request is in flight (AC-SP10).
 * @param {boolean} busy
 */
function setDetailSteamBusy(busy) {
  detailSteamBusy = busy === true;
  updateDetailControls();
}

/**
 * Spanish notice for an error of the dialog.
 * @param {unknown} error
 * @param {string} [fallback]
 * @returns {string}
 */
function detailErrorMessage(error, fallback = DETAIL_ERROR_MESSAGE) {
  const code = errorCode(error);
  if (code !== '' && RAWG_MESSAGES[code]) return RAWG_MESSAGES[code];
  const source = /** @type {Record<string, unknown>} */ (error || {});
  if (typeof source.message === 'string' && source.message.trim() !== '') {
    return source.message;
  }
  return fallback;
}

/**
 * Enables or disables the controls of the dialog.
 */
function updateDetailControls() {
  const editable = detail.inLibrary && !detail.busy;
  const controls = [
    els.detailStatus,
    els.detailFavorite,
    els.detailOwned,
    els.detailPlatform,
    els.detailStorefront,
    els.detailPlaytimeInput,
    els.detailCompletionInc,
    els.detailCompletionDec,
    els.detailUserRating,
    els.detailReview,
    els.detailSpoilers,
    els.detailTags,
    els.detailSave,
    els.detailDelete,
  ];
  for (const control of controls) {
    if (control) control.disabled = !editable;
  }

  const boxes = els.detailCollections?.querySelectorAll('input[type="checkbox"]');
  for (const input of Array.from(boxes ?? [])) {
    if (input instanceof HTMLInputElement) input.disabled = !editable;
  }

  if (els.detailRefresh) {
    els.detailRefresh.disabled = detail.busy || !detail.inLibrary;
  }

  // Botón de sincronización de horas con Steam (UI-SP01): solo está
  // operativo para un juego de la biblioteca y nunca mientras hay una
  // sincronización en vuelo (AC-SP10).
  if (els.detailSteamSync) {
    els.detailSteamSync.disabled =
      detailSteamBusy || detail.busy || !detail.inLibrary;
    if (detailSteamBusy) els.detailSteamSync.setAttribute('aria-busy', 'true');
    else els.detailSteamSync.removeAttribute('aria-busy');
  }

  // Aviso compacto del catálogo (UI-U03a, UI-U03b): el badge y el botón
  // «Añadir a biblioteca» solo se muestran cuando el juego NO está en la
  // biblioteca.
  updateDetailHint(detail.inLibrary);

  updateDlcControls();
}

/**
 * Marks the dialog as busy while a write is in progress.
 * @param {boolean} busy
 */
function setDetailBusy(busy) {
  detail.busy = busy === true;
  updateDetailControls();
}

/**
 * Leaves the dialog empty while the data arrives.
 */
function renderDetailSkeleton() {
  setText(els.detailTitle, DETAIL_LOADING_TITLE);

  if (els.detailCover) {
    setGameCoverImage(els.detailCover, '', '');
  }
  if (els.detailBackground) {
    els.detailBackground.removeAttribute('src');
    els.detailBackground.hidden = true;
  }

  setText(els.detailRelease, '');
  setText(els.detailPlatforms, '');
  setText(els.detailDevelopers, '');
  setText(els.detailPublishers, '');
  setText(els.detailGenres, '');
  setText(els.detailRawgTags, '');
  setText(els.detailOverview, '');
  setVisible(els.detailOverview, false);
  setText(els.detailPlaytimeAvg, `${DETAIL_EMPTY_VALUE}${DETAIL_AVG_PLAYTIME_SUFFIX}`);
  setText(els.detailMetacritic, DETAIL_EMPTY_VALUE);
  setText(els.detailRawgRating, DETAIL_EMPTY_VALUE);
  applyDetailLink(els.detailStoreLink, '');
  applyDetailLink(els.detailRawgLink, '');

  setText(els.detailCompletionCount, '0 partidas');
  if (els.detailPlaytimeInput) els.detailPlaytimeInput.value = '';
  if (els.detailUserRating) {
    els.detailUserRating.value = '';
    els.detailUserRating.setAttribute('aria-invalid', 'false');
  }
  if (els.detailReview) {
    els.detailReview.value = '';
    els.detailReview.hidden = false;
  }
  if (els.detailSpoilers) els.detailSpoilers.checked = false;
  if (els.detailTags) els.detailTags.value = '';
  clearNode(els.detailCollections);
  setVisible(els.detailSpoilerWarning, false);

  detail.saved = {
    userRating: '',
    userReview: '',
    tags: '',
    hasSpoilers: false,
    posterUrl: '',
  };
  detail.spoilerRevealed = false;
  updateDirtyWarning();
  updateDetailControls();
}

/**
 * Resolves the library document id of a card (UI-G06).
 *
 * In the catalog the RAWG id lives in `id` (the summary of the API), so
 * the library is searched by that key; in the library the id is already
 * the Firestore id of the document.
 *
 * The in-memory index (`tracked`) is consulted in EVERY mode: the mode
 * no longer discriminates the lookup (REQ-CSM-2, AC-CSM-3). The search
 * fallback over the snapshot is kept for the case where the index has
 * not been rebuilt yet.
 *
 * @param {object} doc
 * @param {'catalog'|'library'} mode
 * @returns {string}
 */
function resolveDetailDocId(doc, mode) {
  if (mode === 'library') return documentId(doc);
  const candidate = rawgKey(doc) || documentId(doc);
  if (candidate === '') return '';
  // El índice en memoria es la fuente de verdad: la clave es siempre
  // `String(rawgId)` (D-CSM-1).
  const indexed = tracked.get(String(candidate));
  if (indexed) {
    const indexedId = documentId(indexed);
    if (indexedId !== '') return indexedId;
  }
  for (const game of games) {
    if (rawgKey(game) === candidate) {
      const id = documentId(game);
      if (id !== '') return id;
    }
  }
  return '';
}

/**
 * Opens the detail dialog of a game (UI-G06).
 *
 * @param {object} doc
 * @param {'catalog'|'library'} mode
 * @param {HTMLElement|null} [trigger]
 * @returns {Promise<void>}
 */
async function openGameDetail(doc, mode, trigger) {
  const dialog = els.detail;
  if (!dialog) return;

  // REQ-CSM-2: el detalle se resuelve contra el índice de biblioteca y
  // la búsqueda espera (acotada) a que el snapshot llegue. En «Mi
  // biblioteca» el docId viene del propio documento, así que la barrera
  // no se ejecuta: cero cambios y cero peticiones (C-3).
  if (mode !== 'library') {
    await ensureLibraryIndexReady();
  }

  const docId = resolveDetailDocId(doc, mode);
  detail = {
    ...createDetailState(),
    docId,
    inLibrary: docId !== '',
    trigger: trigger ?? null,
    // El payload de RAWG solo se guarda en el contexto del catálogo: es
    // lo que permite el alta desde la ficha (UI-U03b).
    raw: null,
  };

  // El botón «Añadir a biblioteca» de la ficha se sincroniza con la verdad
  // en memoria ANTES del primer pintado del modal (REQ-SAS-03, UI-SAS-01,
  // AC-SAS-03b): su etiqueta «Añadir» / «En biblioteca» no debe depender de
  // un estado cacheado, sino de `tracked`.
  syncDetailAddButton(doc);

  renderDetailSkeleton();
  clearDetailMessages();
  // El aviso de la sincronización con Steam pertenece al juego abierto.
  clearSteamSyncStatus();
  resetDlcBlock();

  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch (error) {
      // Navegador sin soporte de diálogo modal: se abre igualmente.
      dialog.setAttribute('open', '');
    }
  }

  // Foco inicial en el título del diálogo (AC-G35). El encabezado debe
  // ser enfocable aunque el marcado no traiga `tabindex`.
  if (els.detailTitle) {
    if (!els.detailTitle.hasAttribute('tabindex')) {
      els.detailTitle.setAttribute('tabindex', '-1');
    }
    if (typeof els.detailTitle.focus === 'function') {
      els.detailTitle.focus();
    }
  }

  if (docId !== '') {
    await loadDetail(docId, false);
    // Carga perezosa de los DLCs (ALG-G08, AC-G20): el repositorio solo
    // llama a RAWG si la subcolección está vacía y `dlcsSyncedAt` no
    // está escrito, así que reabrir la ficha no cuesta peticiones.
    await loadDlcs();
    // El juego está en la biblioteca: el aviso compacto del catálogo no
    // se muestra (UI-U03a, UI-U03b).
    updateDetailHint(true);
    return;
  }

  // Juego del catálogo sin documento en la biblioteca: metadatos en solo
  // lectura. El payload de RAWG se conserva para el alta desde la ficha
  // (UI-U03b).
  detail.raw = doc;
  renderDetailMeta(doc);
  renderDetailTracking({});
  renderDetailPersonal({});
  updateDetailControls();
  // Aviso compacto «No está en tu biblioteca» con el botón «Añadir a
  // biblioteca» (UI-U03a, UI-U03b).
  updateDetailHint(detail.inLibrary);
}

/**
 * Loads the detail of a library game honouring the 30 day cache
 * (ALG-G06, AC-G31).
 *
 * @param {string} docId
 * @param {boolean} force `true` for «Actualizar datos».
 * @returns {Promise<boolean>}
 */
async function loadDetail(docId, force) {
  setDetailBusy(true);
  const pending = isDetailDirty() ? readDetailPersonal() : null;
  const savedBefore = { ...detail.saved };

  try {
    const result = await ensureDetailCached(docId, { force });
    if (detail.docId !== docId) return false;

    detail.game = result?.game ?? null;
    detail.inLibrary = true;
    renderDetailMeta(detail.game);
    renderDetailTracking(detail.game);
    renderDetailPersonal(detail.game);
    if (pending) {
      detail.saved = savedBefore;
      restoreDetailPersonal(pending);
    }
    updateDetailControls();
    clearDetailMessages();
    return true;
  } catch (error) {
    // Si hay datos guardados se muestran y se avisa en español (ALG-G06).
    const cached = games.find((game) => documentId(game) === docId) ?? null;
    if (cached) {
      detail.game = cached;
      renderDetailMeta(cached);
      renderDetailTracking(cached);
      renderDetailPersonal(cached);
      if (pending) {
        detail.saved = savedBefore;
        restoreDetailPersonal(pending);
      }
      updateDetailControls();
    }
    showDetailError(detailErrorMessage(error, DETAIL_LOAD_ERROR_MESSAGE));
    return false;
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Applies a local patch of the ALG-G03 planner and repaints the tracking
 * block.
 * @param {Record<string, unknown>} patch
 */
function applyDetailPatch(patch) {
  if (!detail.game || !patch) return;
  detail.game = { ...detail.game, ...patch };
  renderDetailTracking(detail.game);
}

/**
 * Changes the status of the game (saved immediately, D-G13, AC-G15).
 * @returns {Promise<void>}
 */
async function handleDetailStatusChange() {
  const docId = detail.docId;
  if (!docId) return;

  const status = controlValue(els.detailStatus);
  if (!Object.prototype.hasOwnProperty.call(STATUS_LABELS, status)) return;

  setDetailBusy(true);
  try {
    await setGameStatus(docId, status);
    applyDetailPatch(planStatusChange(detail.game ?? {}, status, Date.now()));
    showDetailStatus(DETAIL_STATUS_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
    renderDetailTracking(detail.game ?? {});
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Toggles the favourite flag (saved immediately, D-G13, AC-G14).
 * @returns {Promise<void>}
 */
async function handleDetailFavoriteToggle() {
  const docId = detail.docId;
  if (!docId) return;

  const previous = els.detailFavorite?.getAttribute('aria-pressed') === 'true';
  const next = !previous;

  setDetailFavorite(next);
  try {
    await setFavorite(docId, next);
    if (detail.game) detail.game = { ...detail.game, isFavorite: next };
    showDetailStatus(DETAIL_FAVORITE_UPDATED_MESSAGE);
  } catch (error) {
    setDetailFavorite(previous);
    if (detail.game) detail.game = { ...detail.game, isFavorite: previous };
    showDetailError(detailErrorMessage(error, FAVORITE_ERROR_MESSAGE));
  }
}

/**
 * Saves the ownership flag (saved immediately, D-G13, REQ-G06).
 * @returns {Promise<void>}
 */
async function handleDetailOwnedChange() {
  const docId = detail.docId;
  if (!docId) return;

  const owned = els.detailOwned ? els.detailOwned.checked : false;
  setDetailBusy(true);
  try {
    await setOwned(docId, owned);
    if (detail.game) detail.game = { ...detail.game, owned };
    showDetailStatus(DETAIL_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
    renderDetailTracking(detail.game ?? {});
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Saves the main platform (saved immediately, D-G13, REQ-G06).
 * @returns {Promise<void>}
 */
async function handleDetailPlatformChange() {
  const docId = detail.docId;
  if (!docId) return;

  const value = controlValue(els.detailPlatform);
  setDetailBusy(true);
  try {
    await setPlatform(docId, value === '' ? null : value);
    if (detail.game) {
      detail.game = { ...detail.game, platform: value === '' ? null : value };
    }
    showDetailStatus(DETAIL_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
    renderDetailTracking(detail.game ?? {});
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Saves the storefront (saved immediately, D-G13, REQ-G06).
 * @returns {Promise<void>}
 */
async function handleDetailStoreChange() {
  const docId = detail.docId;
  if (!docId) return;

  const value = controlValue(els.detailStorefront);
  setDetailBusy(true);
  try {
    await setStore(docId, value === '' ? null : value);
    if (detail.game) {
      detail.game = { ...detail.game, store: value === '' ? null : value };
    }
    showDetailStatus(DETAIL_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
    renderDetailTracking(detail.game ?? {});
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Saves the playtime in hours (saved immediately, D-G13, AC-G16).
 * @returns {Promise<void>}
 */
async function handleDetailPlaytimeChange() {
  const docId = detail.docId;
  if (!docId) return;

  const raw = controlValue(els.detailPlaytimeInput).trim();
  let minutes;
  try {
    minutes = raw === '' ? 0 : parsePlaytimeHours(raw);
  } catch (error) {
    // AC-G16: no se guarda nada y se avisa con el mensaje de ALG-G03.
    showDetailError(PLAYTIME_ERROR_MESSAGE);
    renderDetailTracking(detail.game ?? {});
    return;
  }

  setDetailBusy(true);
  try {
    await setPlaytime(docId, raw === '' ? 0 : raw);
    if (detail.game) detail.game = { ...detail.game, playtimeMinutes: minutes };
    renderDetailTracking(detail.game);
    showDetailStatus(DETAIL_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error, PLAYTIME_ERROR_MESSAGE));
    renderDetailTracking(detail.game ?? {});
  } finally {
    setDetailBusy(false);
  }
}

/**
 * «Sincronizar horas con Steam»: refreshes the playtime of the open game
 * from `GET /owned` with the SteamID64 kept in `localStorage` (UI-SP01,
 * AC-SP8, AC-SP9, AC-SP10).
 *
 * The id is never asked in the dialog: it is read from `localStorage`
 * (D-G06). Without a stored id no request is performed (AC-SP9) and the
 * status line points to the SteamID64 field of «Mi biblioteca».
 * @returns {Promise<void>}
 */
async function handleDetailSteamSync() {
  // AC-SP10: a second click never duplicates the request in flight.
  if (detailSteamBusy) return;

  const docId = detail.docId;
  const steamId = extractSteamId(readStoredSteamId());
  if (steamId === '') {
    // AC-SP9: no request is performed without a stored SteamID64.
    showSteamSyncStatus(DETAIL_STEAM_MISSING_ID_MESSAGE, 'error');
    return;
  }
  if (!docId) return;

  setDetailSteamBusy(true);
  clearSteamSyncStatus();
  try {
    const result = await syncSteamPlaytime(docId, steamId);
    const source = /** @type {Record<string, unknown>} */ (result || {});
    if (source.updated !== true) {
      // The game is not in the Steam library: nothing is written.
      showSteamSyncStatus(DETAIL_STEAM_NOT_FOUND_MESSAGE, 'error');
      return;
    }

    const playtimeMinutes = toNumber(source.playtimeMinutes) ?? 0;
    if (detail.game) {
      detail.game = { ...detail.game, playtimeMinutes };
    }
    // El diálogo y la biblioteca muestran las horas nuevas sin recargar
    // la página (AC-SP8).
    renderDetailTracking(detail.game ?? {});
    games = games.map((game) =>
      documentId(game) === docId ? { ...game, playtimeMinutes } : game
    );
    renderLibrary();
    showSteamSyncStatus(
      `${DETAIL_STEAM_UPDATED_PREFIX}${formatHours(playtimeMinutes / 60)}.`,
      'success'
    );
  } catch (error) {
    // AC-SP10: the failure is shown in Spanish next to the playtime field.
    showSteamSyncStatus(steamMessageFor(error), 'error');
  } finally {
    setDetailSteamBusy(false);
    // The status only lives while the dialog is open.
    if (!els.detail?.open) clearSteamSyncStatus();
  }
}

/**
 * «+1 partida» (saved immediately, ALG-G03, AC-G15).
 * @returns {Promise<void>}
 */
async function handleDetailCompletionInc() {
  const docId = detail.docId;
  if (!docId) return;

  setDetailBusy(true);
  try {
    await incrementGameCompletion(docId);
    applyDetailPatch(planIncrementCompletion(detail.game ?? {}, Date.now()));
    showDetailStatus(DETAIL_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
  } finally {
    setDetailBusy(false);
  }
}

/**
 * «−1 partida» (saved immediately, ALG-G03, AC-G15).
 * @returns {Promise<void>}
 */
async function handleDetailCompletionDec() {
  const docId = detail.docId;
  if (!docId) return;

  setDetailBusy(true);
  try {
    await decrementGameCompletion(docId);
    applyDetailPatch(planDecrementCompletion(detail.game ?? {}));
    showDetailStatus(DETAIL_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Saves the collections of the game (saved immediately, D-G13, AC-G19).
 * @returns {Promise<void>}
 */
async function handleDetailCollectionsChange() {
  const docId = detail.docId;
  if (!docId) return;

  const ids = [];
  const boxes = els.detailCollections?.querySelectorAll('input[type="checkbox"]');
  for (const input of Array.from(boxes ?? [])) {
    if (input instanceof HTMLInputElement && input.checked) ids.push(input.value);
  }

  setDetailBusy(true);
  try {
    await setCollections(docId, ids);
    if (detail.game) detail.game = { ...detail.game, collectionIds: ids };
    showDetailStatus(DETAIL_COLLECTIONS_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error));
  } finally {
    setDetailBusy(false);
  }
}

/**
 * «Guardar»: persists rating, review, tags and spoilers (D-G13, AC-G17,
 * AC-G18). The rating is validated with `parseUserRating` (ALG-G09).
 * @returns {Promise<void>}
 */
async function handleDetailSave() {
  const docId = detail.docId;
  if (!docId) return;

  const raw = controlValue(els.detailUserRating).trim();
  let userRating = null;
  try {
    userRating = parseUserRating(raw === '' ? null : raw);
  } catch (error) {
    // AC-G17: no se guarda nada y se avisa con el mensaje de ALG-G09.
    if (els.detailUserRating) {
      els.detailUserRating.setAttribute('aria-invalid', 'true');
    }
    showDetailError(USER_RATING_ERROR_MESSAGE);
    return;
  }
  if (els.detailUserRating) {
    els.detailUserRating.setAttribute('aria-invalid', 'false');
  }

  // Portada externa (REQ-CX04, ALG-CX03-R4): una URL no válida no se
  // persiste nunca; el aviso se muestra en el toast compartido.
  const coverUrl = readGameCoverUrl();
  if (coverUrl && coverUrl.ok === false) {
    showToast({ message: coverUrl.reason, kind: 'error' });
    return;
  }

  if (!isDetailDirty()) {
    updateDirtyWarning();
    showDetailStatus(DETAIL_NOTHING_TO_SAVE_MESSAGE);
    return;
  }

  const review = els.detailReview ? els.detailReview.value : '';
  const tags = parseTagsInput(controlValue(els.detailTags));
  const hasSpoilers = els.detailSpoilers ? els.detailSpoilers.checked : false;

  setDetailBusy(true);
  try {
    // La portada externa solo viaja cuando el campo tiene un valor
    // válido: un campo vacío significa «sin cambio» (REQ-CX04).
    const posterUrl = coverUrl && coverUrl.ok ? coverUrl.url : undefined;
    await updatePersonal(docId, {
      userRating,
      userReview: review === '' ? null : review,
      tags,
      hasSpoilers,
      ...(posterUrl ? { posterUrl } : {}),
    });

    detail.saved = {
      userRating: userRating === null ? '' : formatDecimalEs(userRating),
      userReview: review,
      tags: tags.join(', '),
      hasSpoilers,
      posterUrl: posterUrl ?? detail.saved.posterUrl,
    };
    if (detail.game) {
      detail.game = {
        ...detail.game,
        userRating,
        userReview: review === '' ? null : review,
        tags,
        hasSpoilers,
        ...(posterUrl ? { posterUrl } : {}),
      };
    }
    updateDirtyWarning();
    // El estado de spoilers se recalcula con la reseña ya guardada
    // (AC-G18).
    renderSpoilerState();
    showDetailStatus(DETAIL_SAVED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error, USER_RATING_ERROR_MESSAGE));
  } finally {
    setDetailBusy(false);
  }
}

/**
 * «Actualizar datos»: forces a reload of the RAWG metadata (ALG-G06,
 * AC-G31).
 * @returns {Promise<void>}
 */
async function handleDetailRefresh() {
  const docId = detail.docId;
  if (!docId) return;
  const ok = await loadDetail(docId, true);
  if (ok) showDetailStatus(DETAIL_REFRESHED_MESSAGE);
}

/**
 * «Eliminar»: deletes the game after the Spanish confirmation (AC-G34).
 * @returns {Promise<void>}
 */
async function handleDetailDelete() {
  const docId = detail.docId;
  if (!docId) return;

  const confirmed = window.confirm(DETAIL_DELETE_CONFIRM_MESSAGE);
  if (!confirmed) return;

  setDetailBusy(true);
  try {
    await deleteGame(docId);
    closeGameDetail();
  } catch (error) {
    showDetailError(detailErrorMessage(error, DETAIL_DELETE_ERROR_MESSAGE));
  } finally {
    setDetailBusy(false);
  }
}

/**
 * «Mostrar reseña»: reveals a review with spoilers (AC-G18).
 */
function handleDetailSpoilerReveal() {
  detail.spoilerRevealed = true;
  renderSpoilerState();
  if (els.detailReview && typeof els.detailReview.focus === 'function') {
    els.detailReview.focus();
  }
}

/**
 * Any change in the personal block updates the dirty warning and the
 * spoiler state (AC-G18, AC-G33).
 */
function handleDetailPersonalInput() {
  renderSpoilerState();
  updateDirtyWarning();
}

/**
 * Closes the dialog.
 */
function closeGameDetail() {
  const dialog = els.detail;
  if (dialog?.open) dialog.close();
}

/**
 * When the dialog closes: pending changes are discarded and the focus
 * returns to the element that opened it (AC-G33, AC-G35).
 */
function onDetailDialogClose() {
  const trigger = detail.trigger;
  detail = createDetailState();
  resetDlcBlock();
  clearDetailMessages();
  // El aviso compacto se oculta al cerrar la ficha (UI-U03a).
  updateDetailHint(true);
  // El aviso de la sincronización con Steam se limpia al cerrar la ficha.
  clearSteamSyncStatus();
  // El toast flotante se cierra con la ficha (UI-CX03).
  dismissToast();
  if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
    trigger.focus();
  }
}

/**
 * Repaints the tracking block with the latest snapshot (external changes
 * such as a Steam synchronization).
 */
function refreshOpenDetail() {
  if (!detail.inLibrary || detail.docId === '' || detail.busy) return;
  const doc = games.find((game) => documentId(game) === detail.docId);
  if (!doc) return;
  detail.game = { ...(detail.game ?? {}), ...doc };
  // Con el campo de horas enfocado no se repinta: se perdería el texto.
  if (document.activeElement === els.detailPlaytimeInput) return;
  renderDetailTracking(detail.game);
}

/**
 * Creates the message nodes of the dialog (`index.html` does not ship
 * them).
 *
 * Only the error node (`role="alert"`) is created: the status messages
 * are shown by the shared floating toast (UI-CX03).
 */
function ensureDetailMessageNodes() {
  const dialog = els.detail;
  if (!dialog) return;
  const body = dialog.querySelector('.game-detail__body');
  if (!body) return;

  if (!els.detailError) {
    const node = document.createElement('p');
    node.id = 'game-detail-error';
    node.className = 'games-message games-message--error';
    node.setAttribute('role', 'alert');
    node.hidden = true;
    body.insertBefore(node, body.firstChild);
    els.detailError = node;
  }
}

/**
 * Creates the compact notice of the library of the dialog (UI-U03a,
 * UI-U03b, D-U07): a container `game-detail__hint` with `role="status"`
 * that holds the badge «No está en tu biblioteca».
 *
 * The «Añadir a biblioteca» button (`#game-detail-add`) is created here
 * too, but it is mounted in the header of the dialog
 * (`.game-detail__header`), as its first child next to the title
 * (UI-CX02). Without a header the button falls back to the compact
 * notice of the body.
 *
 * `index.html` does not ship the notice: the view creates it once per
 * mount and removes it again on unmount.
 *
 * @returns {HTMLElement|null} The container of the notice.
 */
function ensureDetailHintNode() {
  const dialog = els.detail;
  if (!dialog) return null;
  const body = dialog.querySelector('.game-detail__body');
  if (!body) return null;

  if (
    detailHintNode &&
    detailHintNode.isConnected &&
    detailAddButton &&
    detailAddButton.isConnected
  ) {
    return detailHintNode;
  }

  // A notice left by a previous mount is removed first, so the dialog
  // never shows two of them.
  const stale = body.querySelector('.game-detail__hint');
  if (stale) stale.remove();
  // The button lives in the header: a leftover one is removed too.
  const staleButton = dialog.querySelector('#game-detail-add');
  if (staleButton) staleButton.remove();

  const node = document.createElement('p');
  node.className = 'game-detail__hint';
  node.setAttribute('role', 'status');
  node.hidden = true;

  // Badge sutil con el texto compacto del aviso (UI-U03a).
  const badge = document.createElement('span');
  badge.className = 'game-detail__hint-badge';
  badge.textContent = DETAIL_CATALOG_HINT;
  node.appendChild(badge);

  // Botón de alta: mismo flujo que el «Añadir» de la tarjeta (UI-U03b).
  const button = document.createElement('button');
  button.id = 'game-detail-add';
  button.type = 'button';
  button.textContent = DETAIL_ADD_BUTTON_LABEL;
  // El botón de la ficha participa en el refresh de la sección (REQ-SAS-03,
  // D-SAS-07) y conserva su etiqueta original (D-SAS-09).
  button.setAttribute('data-add-button', '');
  button.dataset.addLabel = DETAIL_ADD_BUTTON_LABEL;
  button.dataset.busy = 'false';
  // El botón se muestra cuando el juego todavía no está en la
  // biblioteca (`updateDetailHint`).
  button.hidden = true;

  // UI-CX02: el botón se cuelga de la cabecera de la ficha, junto al
  // título; el aviso compacto se queda en el cuerpo del diálogo.
  const header = dialog.querySelector('.game-detail__header');
  if (header) {
    header.prepend(button);
  } else {
    node.appendChild(button);
  }

  body.insertBefore(node, body.firstChild);

  detailHintNode = node;
  detailAddButton = button;
  on(button, 'click', () => {
    void handleDetailAdd();
  });
  return node;
}

/**
 * Shows or hides the compact notice of the library (UI-U03a, UI-U03b).
 *
 * The badge and the button are only offered when the game is not in the
 * library yet and the catalog payload is available.
 *
 * @param {boolean} inLibrary
 */
function updateDetailHint(inLibrary) {
  const node = detailHintNode;
  if (!node) return;
  const show = inLibrary !== true && detail.raw !== null;
  setVisible(node, show);

  // El badge y el botón se ocultan por separado: el aviso compacto
  // desaparece por completo cuando el juego ya está en la biblioteca.
  const badge = node.querySelector('.game-detail__hint-badge');
  if (badge) setVisible(badge, show);

  const button = detailAddButton;
  if (!button) return;
  setVisible(button, show);
  button.disabled = detailAddPending;
  if (!detailAddPending) {
    // La etiqueta sale de la verdad en memoria (REQ-SAS-02, UI-SAS-01): el
    // mismo juego muestra el mismo estado en la tarjeta y en la ficha.
    const inMemory = isTrackedGame(button.dataset.rawgId || '');
    setText(button, inMemory ? IN_LIBRARY_BUTTON_LABEL : DETAIL_ADD_BUTTON_LABEL);
    if (inMemory) button.setAttribute('data-in-library', '');
    else button.removeAttribute('data-in-library');
  }
}

/**
 * Synchronizes the «Añadir a biblioteca» button of the dialog with the
 * in-memory truth (REQ-SAS-03, UI-SAS-01, AC-SAS-03b).
 *
 * It runs when the dialog is opened, before its first paint: the button
 * derives from `tracked` and not from a cached state.
 *
 * @param {object} doc Document opened in the dialog.
 */
function syncDetailAddButton(doc) {
  const button = detailAddButton;
  if (!button) return;
  // Mismo identificador que usa el «Añadir» de la tarjeta (UI-U03b).
  const rawgId = rawgKey(doc) !== '' ? rawgKey(doc) : documentId(doc);
  button.dataset.rawgId = rawgId;
  const inLibrary = isTrackedGame(rawgId);
  button.dataset.busy = 'false';
  button.disabled = false;
  setText(
    button,
    inLibrary ? IN_LIBRARY_BUTTON_LABEL : button.dataset.addLabel || DETAIL_ADD_BUTTON_LABEL
  );
  if (inLibrary) button.setAttribute('data-in-library', '');
  else button.removeAttribute('data-in-library');
}

/**
 * «Añadir a biblioteca» of the detail: the catalog game is added to the
 * library with the default status of the module, exactly like the
 * «Añadir» button of the catalog cards (UI-U03b, AC-U07).
 *
 * @returns {Promise<void>}
 */
async function handleDetailAdd() {
  if (detailAddPending) return;
  const button = detailAddButton;
  const raw = detail.raw;
  if (!button || !raw || detail.inLibrary) return;

  // Mismo identificador que usa el «Añadir» de la tarjeta (UI-U03b).
  const rawgId = rawgKey(raw) !== '' ? rawgKey(raw) : documentId(raw);
  if (rawgId === '') return;

  // D-SAS-01: el botón y su etiqueta original se capturan antes del primer
  // `await`.
  const trigger = button;
  const idleLabel = trigger.dataset.addLabel || DETAIL_ADD_BUTTON_LABEL;

  detailAddPending = true;
  trigger.disabled = true;
  // El alta en curso marca el botón como ocupado: el refresh de la sección
  // lo respeta (D-SAS-08, AC-SAS-03e).
  trigger.dataset.busy = 'true';
  setText(trigger, DETAIL_ADDING_BUTTON_LABEL);

  try {
    const docId = await addCatalogGameToLibrary(raw, rawgId);
    // REQ-SAS-02 / ALG-SAS-01: commit atómico y síncrono de la verdad en
    // memoria, con clave `String(rawgId)` y sin ningún `await` intermedio
    // (D-SAS-04).
    tracked.set(String(rawgId), raw);
    // El juego ya está en la biblioteca: el aviso compacto desaparece y
    // el bloque de seguimiento queda operativo.
    detail.inLibrary = true;
    detail.docId = docId;
    detail.raw = null;
    detail.game = {
      ...raw,
      id: docId,
      gameId: docId,
      rawgId: Number(rawgId),
      status: typeof raw.status === 'string' && raw.status !== '' ? raw.status : 'backlog',
    };
    renderDetailTracking(detail.game);
    renderDetailPersonal(detail.game);
    updateDetailControls();
    updateDetailHint(detail.inLibrary);
    showDetailStatus(ADD_SUCCESS_MESSAGE);
  } catch (error) {
    showDetailError(ADD_ERROR_MESSAGE);
  } finally {
    // Liberación determinista (REQ-SAS-01, D-SAS-02): el botón vuelve a su
    // estado tanto en el éxito como en el error.
    detailAddPending = false;
    releaseAddButton(trigger, rawgId, idleLabel);
    refreshCatalogAddButtons(els.root);
  }
}

/**
 * Wires the detail dialog (UI-G06).
 */
function setupGameDetail() {
  ensureDetailMessageNodes();
  ensureDetailHintNode();

  appendMissingOptions(els.detailPlatform, optionEntries(PLATFORM_OPTIONS));
  appendMissingOptions(els.detailStorefront, optionEntries(STORE_VALUES));

  // Bloque de DLCs (UI-G07): filtro, reintento de la importación y alta
  // manual.
  setupDlcBlock();

  if (els.detailClose) {
    on(els.detailClose, 'click', () => closeGameDetail());
  }
  // Portada externa (REQ-CX04, UI-CX05): la vista previa sigue al campo y
  // solo se previsualiza una URL válida (ALG-CX03-R4). Los listeners se
  // cablean una sola vez y se retiran en `unmountGames`.
  if (els.detailCoverUrl) {
    on(els.detailCoverUrl, 'input', handleGameCoverInput);
    on(els.detailCoverUrl, 'change', handleGameCoverInput);
  }
  if (els.detailCoverPreview) {
    on(els.detailCoverPreview, 'error', handleGameCoverPreviewError);
  }
  if (els.detailStatus) {
    on(els.detailStatus, 'change', () => {
      void handleDetailStatusChange();
    });
  }
  if (els.detailFavorite) {
    on(els.detailFavorite, 'click', () => {
      void handleDetailFavoriteToggle();
    });
  }
  if (els.detailOwned) {
    on(els.detailOwned, 'change', () => {
      void handleDetailOwnedChange();
    });
  }
  if (els.detailPlatform) {
    on(els.detailPlatform, 'change', () => {
      void handleDetailPlatformChange();
    });
  }
  if (els.detailStorefront) {
    on(els.detailStorefront, 'change', () => {
      void handleDetailStoreChange();
    });
  }
  if (els.detailPlaytimeInput) {
    on(els.detailPlaytimeInput, 'change', () => {
      void handleDetailPlaytimeChange();
    });
  }
  if (els.detailSteamSync) {
    on(els.detailSteamSync, 'click', () => {
      void handleDetailSteamSync();
    });
  }
  if (els.detailCompletionInc) {
    on(els.detailCompletionInc, 'click', () => {
      void handleDetailCompletionInc();
    });
  }
  if (els.detailCompletionDec) {
    on(els.detailCompletionDec, 'click', () => {
      void handleDetailCompletionDec();
    });
  }
  if (els.detailCollections) {
    on(els.detailCollections, 'change', () => {
      void handleDetailCollectionsChange();
    });
  }
  if (els.detailUserRating) {
    on(els.detailUserRating, 'input', handleDetailPersonalInput);
  }
  if (els.detailReview) {
    on(els.detailReview, 'input', handleDetailPersonalInput);
  }
  if (els.detailTags) {
    on(els.detailTags, 'input', handleDetailPersonalInput);
  }
  if (els.detailSpoilers) {
    on(els.detailSpoilers, 'change', handleDetailPersonalInput);
  }
  if (els.detailSpoilerReveal) {
    on(els.detailSpoilerReveal, 'click', handleDetailSpoilerReveal);
  }
  if (els.detailSave) {
    on(els.detailSave, 'click', () => {
      void handleDetailSave();
    });
  }
  if (els.detailRefresh) {
    on(els.detailRefresh, 'click', () => {
      void handleDetailRefresh();
    });
  }
  if (els.detailDelete) {
    on(els.detailDelete, 'click', () => {
      void handleDetailDelete();
    });
  }
  if (els.detail) {
    on(els.detail, 'close', onDetailDialogClose);
  }
}

/* ------------------------------------------------------------------ */
/* DLC block (UI-G07, UI-G08, ALG-G08, REQ-G09, REQ-G10, D-G04, D-G11)  */
/* ------------------------------------------------------------------ */

/**
 * @typedef {Object} DlcState
 * @property {string} filter Active filter (`all`, `owned`, `missing`).
 * @property {object[]} list Known DLC documents.
 * @property {boolean} busy A DLC write is in progress.
 * @property {string} busyMode Reason of the busy state (`import` or `save`).
 * @property {HTMLElement|null} busyTarget Element that triggered the action.
 * @property {boolean} loading The lazy load is in progress.
 * @property {boolean} loaded The lazy load already finished.
 * @property {boolean} imported The last load actually queried RAWG.
 * @property {string} error Pending error message.
 */

/**
 * Creates the initial state of the DLC block.
 * @returns {DlcState}
 */
function createDlcState() {
  return {
    filter: DLC_FILTER_ALL,
    list: [],
    busy: false,
    busyMode: '',
    busyTarget: null,
    loading: false,
    loaded: false,
    imported: false,
    error: '',
  };
}

/** @type {DlcState} */
let dlcState = createDlcState();

/** @type {Array<() => void>} Listeners of the rendered rows. */
let dlcRowCleanups = [];

/**
 * Removes the listeners of the rendered rows and empties the list.
 */
function clearDlcRows() {
  while (dlcRowCleanups.length > 0) {
    const cleanup = dlcRowCleanups.pop();
    try {
      cleanup();
    } catch (error) {
      // Un listener que falla nunca impide limpiar el resto.
    }
  }
  clearNode(els.detailDlcsList);
}

/**
 * Registers a listener of a DLC row (removed when the list is repainted).
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 */
function onDlcRow(target, type, handler) {
  if (!target) return;
  target.addEventListener(type, handler);
  dlcRowCleanups.push(() => target.removeEventListener(type, handler));
}

/**
 * DLCs that match the active filter (AC-G22).
 * @returns {object[]}
 */
function filteredDlcs() {
  const list = Array.isArray(dlcState.list) ? dlcState.list : [];
  if (dlcState.filter === DLC_FILTER_OWNED) {
    return list.filter((dlc) => dlc?.owned === true);
  }
  if (dlcState.filter === DLC_FILTER_MISSING) {
    return list.filter((dlc) => dlc?.owned !== true);
  }
  return list.slice();
}

/**
 * Counter of the block: «2 de 4 DLCs en propiedad» (AC-G21, D-G11).
 * @returns {string}
 */
function dlcCountText() {
  const list = Array.isArray(dlcState.list) ? dlcState.list : [];
  const owned = list.filter((dlc) => dlc?.owned === true).length;
  return `${owned} de ${list.length} DLCs en propiedad`;
}

/**
 * Cover of the parent game, used when a DLC has no cover of its own
 * (UI-G08, DB-G02).
 * @returns {string}
 */
function parentCoverUrl() {
  const cover = /** @type {Record<string, unknown>} */ (detail.game ?? {}).coverUrl;
  return typeof cover === 'string' ? cover : '';
}

/**
 * Year of a DLC from its release date («2024» or «—»).
 * @param {Record<string, unknown>} source
 * @returns {string}
 */
function dlcYearText(source) {
  const releaseDate = typeof source.releaseDate === 'string' ? source.releaseDate : '';
  if (releaseDate !== '') return releaseDate.slice(0, 4);
  return DETAIL_EMPTY_VALUE;
}

/**
 * Label of the ownership switch: «Lo tengo» / «No lo tengo» (UI-G11).
 * @param {boolean} owned
 * @returns {string}
 */
function dlcOwnedText(owned) {
  return owned === true ? OWNED_LABELS.true : OWNED_LABELS.false;
}

/**
 * Enables or disables the controls of the DLC block.
 */
function updateDlcControls() {
  const editable = detail.inLibrary && !dlcState.busy;
  const controls = [
    els.detailDlcsFilter,
    els.detailDlcsRefresh,
    els.detailDlcAdd,
    els.detailDlcTitle,
    els.detailDlcRelease,
    els.detailDlcNotes,
    els.detailDlcSubmit,
  ];
  for (const control of controls) {
    if (control) control.disabled = !editable;
  }

  const rowControls = els.detailDlcsList?.querySelectorAll(
    'button, input, select, textarea'
  );
  for (const control of Array.from(rowControls ?? [])) {
    if (control instanceof HTMLElement) control.disabled = !editable;
  }

  applyDlcBusyState();
}

/**
 * Writes the label of a button of the block and remembers the original one
 * so it can be restored when the block stops being busy.
 * @param {HTMLElement|null} button
 * @param {string|null} label `null` restores the original label.
 */
function setDlcButtonLabel(button, label) {
  if (!button) return;
  const stored = button.dataset.dlcDefaultLabel ?? '';
  if (stored === '') {
    const current = (button.textContent ?? '').trim();
    if (current !== '') button.dataset.dlcDefaultLabel = current;
  }
  const fallback = button.dataset.dlcDefaultLabel ?? '';
  setText(button, label === null ? fallback : label);
}

/**
 * Paints the busy state of the block: «Buscando expansiones…» while the
 * expansions are imported and «Guardando…» while a write is in progress.
 * The labels and the `aria-busy` attributes are restored when the block
 * stops being busy (completion or error).
 */
function applyDlcBusyState() {
  const busy = dlcState.busy === true;
  const importing = busy && dlcState.busyMode === DLC_BUSY_IMPORT;
  const saving = busy && dlcState.busyMode === DLC_BUSY_SAVE;

  setDlcButtonLabel(
    els.detailDlcsRefresh,
    importing ? DLC_BUSY_IMPORT_LABEL : null
  );
  setDlcButtonLabel(
    els.detailDlcSubmit,
    saving ? DLC_BUSY_SAVE_LABEL : null
  );

  for (const button of [els.detailDlcsRefresh, els.detailDlcSubmit]) {
    if (!button) continue;
    if (busy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  if (els.detailDlcs) {
    if (busy) els.detailDlcs.setAttribute('aria-busy', 'true');
    else els.detailDlcs.removeAttribute('aria-busy');
  }

  const target = dlcState.busyTarget;
  if (target) target.setAttribute('aria-busy', 'true');
}

/**
 * Marks the DLC block as busy while a write is in progress.
 * @param {boolean} busy
 * @param {string} [mode] `DLC_BUSY_IMPORT` (import) or `DLC_BUSY_SAVE` (write).
 * @param {HTMLElement|null} [target] Element that triggered the action.
 */
function setDlcBusy(busy, mode = '', target = null) {
  const previous = dlcState.busyTarget;
  dlcState.busy = busy === true;
  dlcState.busyMode = dlcState.busy ? mode : '';
  dlcState.busyTarget = dlcState.busy ? target : null;
  if (!dlcState.busy && previous && previous !== target) {
    previous.removeAttribute('aria-busy');
  }
  updateDlcControls();
}

/**
 * Empty state text of the block.
 *
 * The «RAWG has no expansions» notice is reserved for a load that
 * actually queried RAWG (`imported === true`): without a real RAWG
 * answer (no resolved candidate or no API key) the block falls back to
 * the neutral notice or to the missing-key notice (UI-DR01, AC-DR3,
 * AC-DR4, AC-DR5).
 * @returns {string}
 */
function dlcEmptyMessage() {
  if (dlcState.imported === true) return DLC_EMPTY_MESSAGE;
  if (!rawgConfigured()) return DLC_NO_API_KEY_MESSAGE;
  return DLC_EMPTY_NEUTRAL_MESSAGE;
}

/**
 * Paints the counter, the list and the empty state of the block
 * (UI-G07, AC-G21, AC-G22).
 */
function renderDlcList() {
  const visible = filteredDlcs();
  const total = Array.isArray(dlcState.list) ? dlcState.list.length : 0;

  clearDlcRows();
  for (const dlc of visible) {
    const row = createDlcRow(dlc);
    if (row && els.detailDlcsList) els.detailDlcsList.appendChild(row);
  }

  setText(els.detailDlcsCount, dlcCountText());
  setText(
    els.detailDlcsEmpty,
    total === 0 ? dlcEmptyMessage() : DLC_EMPTY_FILTER_MESSAGE
  );
  setVisible(
    els.detailDlcsEmpty,
    visible.length === 0 && !dlcState.loading && dlcState.error === ''
  );
  setVisible(els.detailDlcs, detail.inLibrary);
  updateDlcControls();
}

/**
 * Builds the row of a DLC (UI-G08).
 * @param {object} dlc
 * @returns {HTMLElement|null}
 */
function createDlcRow(dlc) {
  const root = cloneTemplate('game-dlc-row-template');
  if (!root) return null;

  const source = /** @type {Record<string, unknown>} */ (dlc ?? {});
  const dlcId =
    typeof source.id === 'string' && source.id !== ''
      ? source.id
      : typeof source.dlcId === 'string'
        ? source.dlcId
        : '';
  if (dlcId === '') return null;

  const row = findRole(root, 'dlc') || root;
  row.dataset.dlcId = dlcId;

  const title = typeof source.title === 'string' && source.title !== '' ? source.title : 'Sin título';
  const owned = source.owned === true;
  const status = typeof source.status === 'string' ? source.status : 'pending';

  // Título y año de lanzamiento.
  const titleElement = findRole(root, 'title');
  if (titleElement) {
    setText(titleElement, title);
    titleElement.id = `dlc-row-title-${dlcId}`;
  }

  const yearElement = findRole(root, 'year');
  if (yearElement) {
    setText(yearElement, dlcYearText(source));
    yearElement.id = `dlc-row-year-${dlcId}`;
  }

  // Miniatura: la del DLC o, si no tiene, la portada del padre (UI-G08).
  const coverElement = findRole(root, 'cover');
  if (coverElement) {
    coverElement.id = `dlc-row-cover-${dlcId}`;
    const cover =
      typeof source.coverUrl === 'string' && source.coverUrl !== ''
        ? source.coverUrl
        : parentCoverUrl();
    if (coverElement.tagName === 'IMG') {
      if (cover !== '') {
        coverElement.setAttribute('src', cover);
        coverElement.setAttribute('alt', `Portada de ${title}`);
      } else {
        coverElement.setAttribute('alt', 'Sin imagen');
      }
    }
  }

  // Interruptor «Lo tengo» / «No lo tengo» (AC-G21).
  const ownedElement = findRole(root, 'owned');
  const ownedText = findRole(root, 'owned-label');
  if (ownedElement) {
    ownedElement.id = `dlc-row-owned-${dlcId}`;
    ownedElement.setAttribute('aria-pressed', owned ? 'true' : 'false');
    ownedElement.setAttribute(
      'aria-label',
      owned ? 'Marcar como no lo tengo' : 'Marcar como Lo tengo'
    );
    setText(ownedText, dlcOwnedText(owned));
    onDlcRow(ownedElement, 'click', () => {
      void handleDlcOwnedToggle(dlcId, ownedElement);
    });
  }

  // Selector de estado (D-G04, AC-G24).
  const statusElement = findRole(root, 'status');
  if (statusElement) {
    statusElement.id = `dlc-row-status-${dlcId}`;
    appendMissingOptions(statusElement, optionEntries(DLC_STATUS_OPTIONS));
    statusElement.value = hasOptionValue(statusElement, status) ? status : 'pending';
    onDlcRow(statusElement, 'change', () => {
      void handleDlcStatusChange(dlcId, statusElement);
    });
  }

  // Favorito (UI-G08).
  const favoriteElement = findRole(root, 'favorite');
  if (favoriteElement) {
    favoriteElement.id = `dlc-row-favorite-${dlcId}`;
    favoriteElement.setAttribute(
      'aria-pressed',
      source.isFavorite === true ? 'true' : 'false'
    );
    onDlcRow(favoriteElement, 'click', () => {
      void handleDlcFavoriteToggle(dlcId, favoriteElement);
    });
  }

  // Nota personal (0-10, medios puntos).
  const ratingElement = findRole(root, 'rating');
  if (ratingElement) {
    ratingElement.id = `dlc-row-rating-${dlcId}`;
    const rating = toNumber(source.userRating);
    ratingElement.value = rating === null ? '' : formatDecimalEs(rating);
    onDlcRow(ratingElement, 'change', () => {
      void handleDlcRatingChange(dlcId, ratingElement);
    });
  }

  // Comentario desplegable: en un DLC manual guarda las notas del alta
  // (D-G04).
  const reviewButton = findRole(root, 'review-btn');
  const reviewBox = findRole(root, 'review');
  const reviewText = findRole(root, 'review-text');
  const reviewSave = findRole(root, 'review-save');
  if (reviewText) {
    reviewText.id = `dlc-row-review-${dlcId}`;
    reviewText.value = typeof source.userReview === 'string' ? source.userReview : '';
    const reviewLabel = reviewBox?.querySelector('label');
    if (reviewLabel) reviewLabel.setAttribute('for', reviewText.id);
  }
  if (reviewButton) {
    reviewButton.id = `dlc-row-review-btn-${dlcId}`;
    onDlcRow(reviewButton, 'click', () => {
      if (!reviewBox) return;
      const open = reviewBox.hidden;
      reviewBox.hidden = !open;
      if (open && reviewText && typeof reviewText.focus === 'function') {
        reviewText.focus();
      }
    });
  }
  if (reviewSave) {
    reviewSave.id = `dlc-row-review-save-${dlcId}`;
    onDlcRow(reviewSave, 'click', () => {
      void handleDlcReviewSave(dlcId, reviewText);
    });
  }

  // Borrado.
  const deleteElement = findRole(root, 'delete');
  if (deleteElement) {
    deleteElement.id = `dlc-row-delete-${dlcId}`;
    onDlcRow(deleteElement, 'click', () => {
      void handleDlcDelete(dlcId);
    });
  }

  // La fecha completa queda como ayuda (tooltip) de la fila.
  const releaseDate = typeof source.releaseDate === 'string' ? source.releaseDate : '';
  if (releaseDate !== '') {
    row.setAttribute('title', `Fecha de lanzamiento: ${formatEsDate(releaseDate)}`);
  }

  return row;
}

/**
 * Applies a local patch to a DLC of the list (the repository has already
 * saved it).
 * @param {string} dlcId
 * @param {Record<string, unknown>} patch
 */
function updateDlcInMemory(dlcId, patch) {
  dlcState.list = dlcState.list.map((dlc) =>
    dlc?.id === dlcId || dlc?.dlcId === dlcId ? { ...dlc, ...patch } : dlc
  );
}

/**
 * Lazy load of the DLCs of the open game (ALG-G08, AC-G20).
 *
 * The repository only calls RAWG when the subcollection is empty and
 * `dlcsSyncedAt` is unset, so reopening the dialog costs zero requests.
 * A failed import leaves the marker unset and `game-detail-dlcs-error`
 * visible, so «Buscar expansiones» can retry it.
 *
 * @param {{ force?: boolean }} [options] `force` reimports the additions.
 * @returns {Promise<void>}
 */
async function loadDlcs(options = {}) {
  const docId = detail.docId;
  if (!docId) return;
  const force = options.force === true;

  dlcState.loading = true;
  setDlcBusy(true, DLC_BUSY_IMPORT);
  try {
    const result = force
      ? await importAdditions(docId)
      : await ensureDlcsLoaded(docId);
    if (detail.docId !== docId) return;
    dlcState.list = Array.isArray(result?.dlcs) ? result.dlcs : [];
    dlcState.loaded = true;
    // UI-DR01: `imported` tells whether RAWG was really queried, so the
    // empty state only claims «RAWG has no expansions» after a real
    // RAWG answer (AC-DR3, AC-DR5).
    dlcState.imported = result?.imported === true;
    dlcState.error = '';
    setMessage(els.detailDlcsError, '');
    if (force) showDetailStatus(DLC_IMPORT_SUCCESS_MESSAGE);
  } catch (error) {
    if (detail.docId !== docId) return;
    // Un fallo no borra los DLCs ya cargados: la lista se conserva y solo
    // se avisa en el bloque, de modo que «Buscar expansiones» reintenta.
    dlcState.loaded = true;
    // UI-DR01: a missing RAWG key (`NO_API_KEY`) shows the informative
    // notice about the manual DLC add, never the generic network error
    // (AC-DR4). Any other failure keeps the preserved load error text.
    const message =
      errorCode(error) === 'NO_API_KEY'
        ? DLC_NO_API_KEY_MESSAGE
        : DLC_LOAD_ERROR_MESSAGE;
    dlcState.error = message;
    setMessage(els.detailDlcsError, message);
  } finally {
    dlcState.loading = false;
    setDlcBusy(false);
    renderDlcList();
  }
}

/**
 * Reloads the DLC list from the repository (after an alta manual or a
 * delete).
 * @param {string} docId
 * @returns {Promise<void>}
 */
async function refreshDlcs(docId) {
  const list = await listDlcs(docId);
  if (detail.docId !== docId) return;
  dlcState.list = Array.isArray(list) ? list : [];
  renderDlcList();
}

/**
 * Toggles the ownership of a DLC (AC-G21).
 * @param {string} dlcId
 * @param {HTMLElement} button
 * @returns {Promise<void>}
 */
async function handleDlcOwnedToggle(dlcId, button) {
  const docId = detail.docId;
  if (!docId || dlcId === '') return;

  const next = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', next ? 'true' : 'false');
  setDlcBusy(true, DLC_BUSY_SAVE, button);
  try {
    await setDlcOwned(docId, dlcId, next);
    if (detail.docId !== docId) return;
    updateDlcInMemory(dlcId, { owned: next });
    renderDlcList();
    showDetailStatus(DLC_UPDATED_MESSAGE);
  } catch (error) {
    button.setAttribute('aria-pressed', next ? 'false' : 'true');
    // El error se muestra en el bloque de DLCs, no en el aviso general.
    setMessage(
      els.detailDlcsError,
      detailErrorMessage(error, DLC_ACTION_ERROR_MESSAGE)
    );
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Changes the status of a DLC (D-G04, AC-G24).
 * @param {string} dlcId
 * @param {HTMLSelectElement} select
 * @returns {Promise<void>}
 */
async function handleDlcStatusChange(dlcId, select) {
  const docId = detail.docId;
  if (!docId || dlcId === '') return;

  const status = controlValue(select);
  if (!Object.prototype.hasOwnProperty.call(DLC_STATUS_LABELS, status)) return;

  setDlcBusy(true, DLC_BUSY_SAVE, select);
  try {
    await setDlcStatus(docId, dlcId, status);
    if (detail.docId !== docId) return;
    updateDlcInMemory(dlcId, { status });
    renderDlcList();
    showDetailStatus(DLC_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error, DLC_ACTION_ERROR_MESSAGE));
    renderDlcList();
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Toggles the favourite flag of a DLC (UI-G08).
 * @param {string} dlcId
 * @param {HTMLElement} button
 * @returns {Promise<void>}
 */
async function handleDlcFavoriteToggle(dlcId, button) {
  const docId = detail.docId;
  if (!docId || dlcId === '') return;

  const next = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', next ? 'true' : 'false');
  setDlcBusy(true, DLC_BUSY_SAVE, button);
  try {
    await setDlcFavorite(docId, dlcId, next);
    if (detail.docId !== docId) return;
    updateDlcInMemory(dlcId, { isFavorite: next });
    renderDlcList();
    showDetailStatus(DLC_UPDATED_MESSAGE);
  } catch (error) {
    button.setAttribute('aria-pressed', next ? 'false' : 'true');
    showDetailError(detailErrorMessage(error, DLC_ACTION_ERROR_MESSAGE));
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Saves the personal rating of a DLC (ALG-G09).
 * @param {string} dlcId
 * @param {HTMLInputElement} input
 * @returns {Promise<void>}
 */
async function handleDlcRatingChange(dlcId, input) {
  const docId = detail.docId;
  if (!docId || dlcId === '') return;

  const raw = controlValue(input).trim();
  let userRating = null;
  try {
    userRating = parseUserRating(raw === '' ? null : raw);
  } catch (error) {
    // ALG-G09: no se guarda nada y se avisa en español.
    showDetailError(detailErrorMessage(error, USER_RATING_ERROR_MESSAGE));
    return;
  }

  setDlcBusy(true, DLC_BUSY_SAVE, input);
  try {
    await updateDlcPersonal(docId, dlcId, { userRating });
    if (detail.docId !== docId) return;
    updateDlcInMemory(dlcId, { userRating });
    renderDlcList();
    showDetailStatus(DLC_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error, USER_RATING_ERROR_MESSAGE));
    renderDlcList();
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Saves the comment of a DLC (in a manual DLC it holds the notes of the
 * alta, D-G04).
 * @param {string} dlcId
 * @param {HTMLTextAreaElement|null} textarea
 * @returns {Promise<void>}
 */
async function handleDlcReviewSave(dlcId, textarea) {
  const docId = detail.docId;
  if (!docId || dlcId === '') return;

  const userReview = textarea ? textarea.value : '';
  setDlcBusy(true, DLC_BUSY_SAVE, textarea);
  try {
    await updateDlcPersonal(docId, dlcId, { userReview });
    if (detail.docId !== docId) return;
    updateDlcInMemory(dlcId, { userReview });
    renderDlcList();
    showDetailStatus(DLC_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error, DLC_ACTION_ERROR_MESSAGE));
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Deletes a DLC after the Spanish confirmation.
 * @param {string} dlcId
 * @returns {Promise<void>}
 */
async function handleDlcDelete(dlcId) {
  const docId = detail.docId;
  if (!docId || dlcId === '') return;

  const confirmed = window.confirm(DLC_DELETE_CONFIRM_MESSAGE);
  if (!confirmed) return;

  setDlcBusy(true, DLC_BUSY_SAVE);
  try {
    await deleteDlc(docId, dlcId);
    if (detail.docId !== docId) return;
    await refreshDlcs(docId);
    showDetailStatus(DLC_UPDATED_MESSAGE);
  } catch (error) {
    showDetailError(detailErrorMessage(error, DLC_DELETE_ERROR_MESSAGE));
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Shows or hides the manual add form of a DLC.
 * @param {boolean} visible
 */
function toggleDlcForm(visible) {
  const form = els.detailDlcForm;
  if (!form) return;
  form.hidden = !visible;
  if (visible) {
    setMessage(els.detailDlcError, '');
    if (els.detailDlcTitle && typeof els.detailDlcTitle.focus === 'function') {
      els.detailDlcTitle.focus();
    }
  }
}

/**
 * Adds a DLC manually: the notes are stored in `userReview` (D-G04,
 * AC-G23).
 * @returns {Promise<void>}
 */
async function handleDlcManualSubmit() {
  const docId = detail.docId;
  if (!docId) return;

  const title = controlValue(els.detailDlcTitle).trim();
  if (title === '') {
    setMessage(els.detailDlcError, DLC_TITLE_ERROR_MESSAGE);
    if (els.detailDlcTitle) els.detailDlcTitle.setAttribute('aria-invalid', 'true');
    return;
  }
  if (els.detailDlcTitle) els.detailDlcTitle.setAttribute('aria-invalid', 'false');

  const releaseDate = controlValue(els.detailDlcRelease).trim();
  const notes = els.detailDlcNotes ? els.detailDlcNotes.value : '';

  setDlcBusy(true, DLC_BUSY_SAVE, els.detailDlcSubmit);
  try {
    await addDlcManual(docId, {
      title,
      releaseDate: releaseDate === '' ? null : releaseDate,
      // Las notas del alta manual se guardan como `userReview` (D-G04).
      notes,
      userReview: notes,
    });
    if (detail.docId !== docId) return;
    if (els.detailDlcForm) els.detailDlcForm.reset();
    setMessage(els.detailDlcError, '');
    toggleDlcForm(false);
    await refreshDlcs(docId);
    showDetailStatus(DLC_ADD_SUCCESS_MESSAGE);
  } catch (error) {
    setMessage(els.detailDlcError, detailErrorMessage(error, DLC_ADD_ERROR_MESSAGE));
  } finally {
    setDlcBusy(false);
  }
}

/**
 * Resets the DLC block (opening another game or closing the dialog).
 */
function resetDlcBlock() {
  clearDlcRows();
  dlcState = createDlcState();
  setText(els.detailDlcsCount, dlcCountText());
  setMessage(els.detailDlcsError, '');
  setMessage(els.detailDlcError, '');
  setVisible(els.detailDlcsEmpty, false);
  if (els.detailDlcForm) {
    els.detailDlcForm.reset();
    els.detailDlcForm.hidden = true;
  }
  if (els.detailDlcsFilter) {
    els.detailDlcsFilter.value = DLC_FILTER_ALL;
  }
  setVisible(els.detailDlcs, detail.inLibrary);
  // Restaura las etiquetas originales y el estado de los controles del
  // bloque (por ejemplo, si el diálogo se cerró durante una importación).
  setDlcButtonLabel(els.detailDlcsRefresh, null);
  setDlcButtonLabel(els.detailDlcSubmit, null);
  updateDlcControls();
}

/**
 * Wires the DLC block (UI-G07).
 */
function setupDlcBlock() {
  if (els.detailDlcsFilter) {
    dlcState.filter = controlValue(els.detailDlcsFilter) || DLC_FILTER_ALL;
    on(els.detailDlcsFilter, 'change', () => {
      dlcState.filter = controlValue(els.detailDlcsFilter) || DLC_FILTER_ALL;
      renderDlcList();
    });
  }
  if (els.detailDlcsRefresh) {
    on(els.detailDlcsRefresh, 'click', () => {
      void loadDlcs({ force: true });
    });
  }
  if (els.detailDlcAdd) {
    on(els.detailDlcAdd, 'click', () => {
      toggleDlcForm(els.detailDlcForm ? els.detailDlcForm.hidden : true);
    });
  }
  if (els.detailDlcForm) {
    on(els.detailDlcForm, 'submit', (event) => {
      event.preventDefault();
      void handleDlcManualSubmit();
    });
  }
}

/* ------------------------------------------------------------------ */
/* Manual add (UI-G10, AC-G08)                                         */
/* ------------------------------------------------------------------ */

/**
 * Writes a message in the notice of the manual form.
 * @param {string} message
 * @param {boolean} isError
 */
function showManualMessage(message, isError) {
  const node = els.manualError;
  if (!node) return;
  node.textContent = message;
  node.classList.toggle('games-message--error', isError);
  node.classList.toggle('games-message--status', !isError);
  node.hidden = message === '';
}

/**
 * Adds a game to the library without touching the network (AC-G08).
 * @returns {Promise<void>}
 */
async function handleManualSubmit() {
  const title = controlValue(els.manualTitle).trim();
  if (title === '') {
    showManualMessage(MANUAL_TITLE_ERROR_MESSAGE, true);
    return;
  }

  const yearRaw = controlValue(els.manualYear).trim();
  let releaseYear = null;
  if (yearRaw !== '') {
    const year = Number(yearRaw);
    if (!Number.isInteger(year) || year < MANUAL_MIN_YEAR || year > MANUAL_MAX_YEAR) {
      showManualMessage(MANUAL_YEAR_ERROR_MESSAGE, true);
      return;
    }
    releaseYear = year;
  }

  const platform = controlValue(els.manualPlatform);
  const status = controlValue(els.manualStatus) || 'backlog';

  if (els.manualSubmit) els.manualSubmit.disabled = true;
  try {
    await addManual({
      title,
      releaseYear,
      platform: platform === '' ? null : platform,
      status,
    });
    showManualMessage(MANUAL_SUCCESS_MESSAGE, false);
    showStatusNotice(MANUAL_SUCCESS_MESSAGE);
    if (els.manualForm) els.manualForm.reset();
  } catch (error) {
    showManualMessage(MANUAL_ERROR_MESSAGE, true);
  } finally {
    if (els.manualSubmit) els.manualSubmit.disabled = false;
  }
}

/**
 * Wires the manual add form. The toggle button is created by the view
 * because `index.html` only ships the form (UI-G10).
 */
function setupManualForm() {
  const form = els.manualForm;
  if (!form) return;

  appendMissingOptions(els.manualPlatform, optionEntries(PLATFORM_OPTIONS));

  let toggle = byId(MANUAL_TOGGLE_ID);
  if (!toggle) {
    toggle = document.createElement('button');
    toggle.id = MANUAL_TOGGLE_ID;
    toggle.type = 'button';
    toggle.className = 'btn btn--secondary';
    toggle.textContent = MANUAL_TOGGLE_LABEL;
    form.parentNode?.insertBefore(toggle, form);
  }

  // `games-manual-open` (UI-G10) y `games-manual-toggle` comparten el
  // mismo gestor: solo hay un formulario de alta manual.
  const toggles = [toggle];
  const manualOpen = byId(MANUAL_OPEN_ID);
  if (manualOpen) toggles.push(manualOpen);

  for (const node of toggles) {
    node.setAttribute('aria-controls', 'games-manual-form');
    node.setAttribute('aria-expanded', form.hidden ? 'false' : 'true');
    on(node, 'click', () => {
      const visible = form.hidden;
      form.hidden = !visible;
      for (const item of toggles) {
        item.setAttribute('aria-expanded', visible ? 'true' : 'false');
      }
      if (visible && els.manualTitle && typeof els.manualTitle.focus === 'function') {
        els.manualTitle.focus();
      }
    });
  }

  on(form, 'submit', (event) => {
    event.preventDefault();
    void handleManualSubmit();
  });
}

/* ------------------------------------------------------------------ */
/* Library index barrier (REQ-CSM-2, contrato R2a)                       */
/* ------------------------------------------------------------------ */

/**
 * Waits for the in-memory library index (`tracked`) to be populated.
 *
 * The barrier lives in the VIEW (never in the pure state): it needs the
 * snapshot callback, and it is the only place allowed to wait (D-CSM-2,
 * D-CSM-5). The search NEVER waits for it: only the detail does
 * (REQ-CSM-3 C-2).
 *
 * @param {number} [timeoutMs]
 * @returns {Promise<boolean>} `true` when the index is populated.
 */
async function ensureLibraryIndexReady(timeoutMs = LIBRARY_READY_TIMEOUT_MS) {
  if (tracked.size > 0) return true;
  // El snapshot ya llegó y la biblioteca está vacía: el índice es
  // autoritativo y esperar no aportaría nada.
  if (librarySnapshotReceived) return false;

  const limit =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : LIBRARY_READY_TIMEOUT_MS;

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      libraryIndexWaiters = libraryIndexWaiters.filter((waiter) => waiter !== finish);
      resolve(ready);
    };
    timer = setTimeout(() => finish(false), limit);
    libraryIndexWaiters.push(finish);
  });
}

/**
 * Releases the waiters of the library index barrier once `tracked` has
 * been rebuilt (REQ-CSM-2, contrato R2a).
 */
function notifyLibraryIndexReady() {
  if (libraryIndexWaiters.length === 0) return;
  const waiters = libraryIndexWaiters;
  libraryIndexWaiters = [];
  const ready = tracked.size > 0;
  for (const waiter of waiters) waiter(ready);
}

/**
 * Signature of the personal data of the library index (REQ-CSM-9): it
 * changes only when a card could look different.
 *
 * @returns {string}
 */
function libraryIndexSignature() {
  const parts = [];
  for (const [key, entry] of tracked) {
    const source = /** @type {Record<string, unknown>} */ (entry || {});
    parts.push(
      [
        key,
        String(source.status ?? ''),
        source.isFavorite === true ? '1' : '0',
        String(source.userRating ?? ''),
        String(source.playtimeMinutes ?? ''),
      ].join('|')
    );
  }
  return parts.sort().join(';');
}

/**
 * Repaints the visible catalog cards with the merge of the library
 * index when the snapshot arrives late (REQ-CSM-9).
 *
 * The documents already painted are reused: NO new request is made. The
 * repaint is skipped when nothing was painted yet or when the personal
 * data of the index did not change (no loops).
 */
function refreshCatalogCards() {
  if (activeTab !== 'catalog') return;
  const hasDocs =
    catalogSearchDocs.length > 0 ||
    catalogSectionDocs.popular.length > 0 ||
    catalogSectionDocs.topRated.length > 0 ||
    catalogSectionDocs.recent.length > 0;
  if (!hasDocs) return;
  const signature = libraryIndexSignature();
  if (signature === catalogIndexSignature) return;

  if (catalogSearchDocs.length > 0 && els.catalogGrid) {
    renderGameGrid(els.catalogGrid, catalogSearchDocs, 'catalog');
  }
  if (catalogSectionDocs.popular.length > 0 && els.catalogPopular) {
    renderGameGrid(els.catalogPopular, catalogSectionDocs.popular, 'catalog');
  }
  if (catalogSectionDocs.topRated.length > 0 && els.catalogTopRated) {
    renderGameGrid(els.catalogTopRated, catalogSectionDocs.topRated, 'catalog');
  }
  if (catalogSectionDocs.recent.length > 0 && els.catalogRecent) {
    renderGameGrid(els.catalogRecent, catalogSectionDocs.recent, 'catalog');
  }
  refreshCatalogAddButtons(els.root);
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
  librarySnapshotReceived = true;
  // La barrera del índice se resuelve con el `tracked` ya reconstruido
  // (REQ-CSM-2, contrato R2a).
  notifyLibraryIndexReady();
  renderStats(computeGamesStats(games));
  rebuildGenreFilter();
  renderCollections(collections);
  if (activeTab === 'library') renderLibrary();
  refreshCatalogAddButtons(els.root);
  // REQ-CSM-9: las tarjetas del catálogo se repintan con la fusión
  // cuando el snapshot llega tarde (sin ninguna petición nueva).
  refreshCatalogCards();
  // La ficha abierta se repinta con los datos del snapshot.
  refreshOpenDetail();
}

/**
 * Handles the collections snapshot.
 * @param {object[]} snapshot
 */
function handleCollections(snapshot) {
  renderCollections(snapshot);
  // La ficha abierta muestra un checkbox por colección (AC-G19).
  if (detail.inLibrary && els.detailCollections) {
    renderDetailCollections(detail.game);
  }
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

  // Un montaje repetido no debe duplicar los listeners: los de la montaje
  // anterior se retiran primero.
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    try {
      cleanup();
    } catch (error) {
      // A failing cleanup never blocks the rest.
    }
  }
  cleanups = [];
  tracked = new Map();
  games = [];
  // Estado de la barrera del índice y del repintado tardío (REQ-CSM-2,
  // REQ-CSM-9).
  librarySnapshotReceived = false;
  libraryIndexWaiters = [];
  catalogSectionDocs = { popular: [], topRated: [], recent: [] };
  catalogSearchDocs = [];
  catalogIndexSignature = null;
  collections = [];
  libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
  activeTab = 'catalog';
  cardCounter = 0;
  collectionEditingId = null;
  collectionCancelButton = null;
  detail = createDetailState();
  detailSteamBusy = false;
  dlcState = createDlcState();

  setupTabs();
  setupLibraryControls();
  setupPendingFilter();
  setupCatalog();
  setupSteam();
  setupCollections();
  setupGameDetail();
  setupManualForm();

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
  clearNode(els.detailCollections);
  // Las filas de DLC son dinámicas: sus listeners se retiran aquí.
  clearDlcRows();
  dlcState = createDlcState();
  detail = createDetailState();
  // Nodos creados por la vista en el formulario de colecciones.
  collectionEditingId = null;
  collectionCancelButton?.remove();
  collectionCancelButton = null;
  els.collectionsError?.remove();
  els.collectionsStatus?.remove();
  els.collectionsError = null;
  els.collectionsStatus = null;
  // Aviso compacto de la biblioteca: la vista lo crea y lo retira (D-U07).
  detailHintNode?.remove();
  detailHintNode = null;
  // El botón de alta vive en la cabecera de la ficha (UI-CX02): se retira
  // también al desmontar la vista.
  detailAddButton?.remove();
  detailAddButton = null;
  detailAddPending = false;
}
