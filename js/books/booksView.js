// =============================================================
// Books section view (T-B07).
//
// Scope of this task:
//   - UI-B03: catalog panel (instant search + subject chips) and the
//     «Reintentar» button of the last catalog action (F-B02).
//   - UI-B04: book card, shared by the catalog and the library.
//   - ALG-B05: error mapping and clean Google Books degradation.
//   - ALG-B07: 300 ms debounce, minimum length and ISBN shortcut.
//   - ALG-B12: immediate catalog add with `status:"to_read"`.
//   - REQ-B01..B03: triple integration, catalog and metadata.
//   - T-B08 (UI-B05, UI-B04, ALG-B01..B04, ALG-B12, REQ-B13):
//     «Mi Biblioteca» with instant search, combinable filters,
//     sorting, counter and library cards with favorite toggle and
//     quick page update.
//   - T-B09 (UI-B06, ALG-B03, ALG-B04, ALG-B06, ALG-B12, REQ-B03,
//     REQ-B05..B09): `<dialog id="book-detail">` with the metadata of
//     the book, the immediate tracking writes, the personal fields
//     («Guardar»), the metadata refresh and the deletion.
//   - T-B10 (UI-B07, UI-B08, ALG-B08, DB-B02, REQ-B10): «Notas y
//     Citas» block inside the detail: lazy notes load, counter, local
//     filter, quick note form and note rows.
//   - T-B11 (UI-B09, DB-B03, ALG-B09, REQ-B02, REQ-B12): «Mis
//     Estanterías»: create, rename, describe, delete and enter to
//     filter the library by a shelf.
//   - T-B12 (UI-B10, ALG-B05, REQ-B01, REQ-B09): «Añadir
//     manualmente»: required title with the Spanish notices of
//     `books-manual-error`, optional ISBN lookup against Open
//     Library (with a clean manual fallback and `books-isbn-error`)
//     and the default status/format (`to_read`/`null`).
//   - T-CX-28 (REQ-CX05, UI-CX06, D-CX02): chip «Pendientes» of
//     «Mi Biblioteca»: one-tap toggle wired to `booksState.js`
//     (`togglePendingFilter` / `subscribePendingFilter`), composed
//     with the combinable filters through `isPending`.
//   - T-SAS-03 (REQ-SAS-01..03, ALG-SAS-01, UI-SAS-01, D-SAS-01..09):
//     busy release determinista del «Añadir» del catálogo, verdad en
//     memoria con claves `String(...)` y refresh de los botones de la
//     sección (grilla de resultados + ficha de detalle).
//
// Conventions: ESM module, English identifiers and comments, Spanish
// (es-ES) user-facing strings, UTF-8 without BOM. Every listener
// registered here is removed again by `unmountBooks`.
// =============================================================

import {
  browseBooksBySubject,
  isGoogleBooksConfigured,
  lookupIsbn,
  openLibraryCoverUrl,
  searchBooks,
} from "./booksApiClient.js";

import {
  BOOK_GENRE_LABELS_ES,
  CATALOG_SECTION,
  CATALOG_SUBJECTS,
  CURRENT_PAGE_ERROR_MESSAGE,
  DEFAULT_SORT_KEY,
  FORMAT_LABELS,
  PAGE_NUMBER_ERROR_MESSAGE,
  SORT_OPTIONS,
  STATUS_LABELS,
  USER_RATING_ERROR_MESSAGE,
  computeBooksStats,
  computeProgressPercent,
  filterBooks,
  findDuplicateBook,
  getPendingFilter,
  isPending,
  mergeCatalogWithLibraryItem,
  parsePageNumber,
  parseUserRating,
  setStatus as planStatusChange,
  sortBooks,
  subscribePendingFilter,
  togglePendingFilter,
} from "./booksState.js";

import {
  NOTE_CONTENT_ERROR_MESSAGE,
  addFromCatalog,
  addManual,
  addNote,
  applyPage,
  createCollection,
  deleteBook,
  deleteCollection,
  deleteNote,
  ensureDetailCached,
  getBook,
  incrementReread,
  listBooks,
  listCollections,
  loadNotes,
  setBookStatus,
  setCollections,
  setFavorite,
  setFormat,
  setOwned,
  subscribeBook,
  subscribeBooks,
  toggleNoteFavorite,
  updateCollection,
  updatePersonal,
} from "./booksRepository.js";

import { showToast } from "../ui/toast.js";
import { resolveCoverUrl, validateCoverUrl } from "../ui/urlCover.js";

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

/** Label of the retry button of a failed catalog load (UI-B03, F-B02). */
const CATALOG_RETRY_LABEL = "Reintentar";

/** Label of the retry button while the catalog request is in flight. */
const CATALOG_RETRYING_LABEL = "Reintentando…";

/** Kind of a catalog action: a free-text search (UI-B03). */
const CATALOG_ACTION_SEARCH = "search";

/** Kind of a catalog action: a subject chip browse (UI-B03). */
const CATALOG_ACTION_SUBJECT = "subject";

/**
 * Milliseconds waited for the real-time library snapshot before it is
 * read directly with `listBooks` (D-B04).
 */
const LIBRARY_READY_TIMEOUT_MS = 4000;

/** Placeholder shown while the library answers. */
const LIBRARY_LOADING_MESSAGE = "Cargando tu biblioteca…";

/** Debounce of the library search (REQ-B13, NFR-B01). */
const LIBRARY_DEBOUNCE_MS = 150;

/** Label of the «Todos» option of the genre and format filters (UI-B05). */
const ALL_FILTERS_LABEL = "Todos";

/** Label of the «Todas» option of the shelf filter (UI-B05). */
const ALL_COLLECTIONS_LABEL = "Todas";

/** Error notice when the library cannot be filtered (ALG-B02). */
const LIBRARY_ERROR_MESSAGE = "No se pudo filtrar la biblioteca.";

/** Error notice after a failed favorite toggle (UI-B04, AC-B18). */
const FAVORITE_ERROR_MESSAGE = "No se pudo actualizar el favorito.";

/** Success notice after a quick page update (AC-B40). */
const PAGE_SUCCESS_MESSAGE = "Página actualizada.";

/** Empty message when the library has no books at all. */
const EMPTY_LIBRARY_MESSAGE = "Todavía no tienes libros en tu biblioteca.";

/** Empty message when the filters exclude every book (AC-B26). */
const NO_MATCHES_MESSAGE = "No hay libros que coincidan con los filtros.";

/* ------------------------------------------------------------------ */
/* Detail dialog (UI-B06, T-B09)                                       */
/* ------------------------------------------------------------------ */

/** Title shown while the detail of a book is loading (UI-B06). */
const DETAIL_LOADING_TITLE = "Cargando…";

/**
 * Compact notice shown when the book of the catalog is not in the
 * library yet (UI-U03a, D-U07). The identifier of the notice is kept:
 * only the text is now the short badge «No está en tu biblioteca».
 */
const DETAIL_NOT_IN_LIBRARY_MESSAGE = "No está en tu biblioteca";

/**
 * Label of the «Añadir a biblioteca» button of the detail
 * (UI-U03b, AC-U07).
 */
const DETAIL_ADD_LABEL = "Añadir a biblioteca";

/** Error notice when the detail of a book cannot be loaded. */
const DETAIL_LOAD_ERROR_MESSAGE = "No se pudo abrir la ficha del libro.";

/** Error notice after a failed immediate write (ALG-B12). */
const DETAIL_WRITE_ERROR_MESSAGE = "No se pudo guardar el cambio.";

/** Error notice when the metadata cannot be refreshed (ALG-B06). */
const DETAIL_REFRESH_ERROR_MESSAGE =
  "No se pudieron actualizar los datos del libro.";

/** Success notice after saving the personal fields (AC-B35). */
const DETAIL_SAVE_SUCCESS_MESSAGE = "Cambios guardados.";

/** Success notice after a quick page update (AC-B40). */
const DETAIL_PAGE_SUCCESS_MESSAGE = "Página actualizada.";

/** Success notice after refreshing the metadata (AC-B32). */
const DETAIL_REFRESH_SUCCESS_MESSAGE = "Datos actualizados.";

/** Notice when a book has no external metadata to refresh (AC-B32). */
const DETAIL_MANUAL_REFRESH_MESSAGE =
  "Este libro se añadió manualmente: no hay datos externos que actualizar.";

/** Success notice after deleting the book (AC-B35). */
const DETAIL_DELETE_SUCCESS_MESSAGE = "Libro eliminado de tu biblioteca.";

/** Notice shown when the pending changes are discarded on close (AC-B35). */
const DETAIL_DISCARD_MESSAGE = "Se han descartado los cambios sin guardar.";

/** Confirmation before deleting a book (AC-B35). */
const DETAIL_DELETE_CONFIRM_MESSAGE =
  "¿Eliminar este libro de tu biblioteca?";

/** Label of the favorite button when the book is not a favorite (AC-B18). */
const DETAIL_FAVORITE_LABEL = "Marcar como favorito";

/** Label of the favorite button when the book is a favorite (AC-B18). */
const DETAIL_UNFAVORITE_LABEL = "Quitar favorito";

/** Empty shelves notice of the detail (ALG-B09). */
const DETAIL_NO_COLLECTIONS_MESSAGE = "Todavía no tienes estanterías.";

/* ------------------------------------------------------------------ */
/* Notes and quotes block (UI-B07, UI-B08, ALG-B08, DB-B02, T-B10)      */
/* ------------------------------------------------------------------ */

/** Filter «Todas» of `book-detail-notes-filter` (UI-B07, AC-B21). */
const NOTES_FILTER_ALL = "all";

/** Filter «Citas favoritas» of `book-detail-notes-filter` (UI-B07, AC-B21). */
const NOTES_FILTER_FAVORITES = "favorites";

/** Error notice when the notes cannot be loaded (UI-B07, AC-B39). */
const NOTES_LOAD_ERROR_MESSAGE =
  "No se pudieron cargar las notas. Inténtalo de nuevo.";

/** Empty notice when the book has no notes at all (UI-B07). */
const NOTES_EMPTY_MESSAGE = "Todavía no hay notas ni citas en este libro.";

/** Empty notice when the filter hides every note (UI-B07, AC-B21). */
const NOTES_FILTER_EMPTY_MESSAGE = "No hay citas favoritas todavía.";

/** Label of the retry button of a failed notes load (UI-B07). */
const NOTES_RETRY_LABEL = "Reintentar";

/** Placeholder of the counter while the notes are loading (UI-B07). */
const NOTES_LOADING_MESSAGE = "Cargando notas…";

/** Error notice after a failed note write (UI-B07, AC-B21). */
const NOTES_WRITE_ERROR_MESSAGE = "No se pudo guardar la nota.";

/** Error notice after a failed favorite toggle of a note (AC-B21). */
const NOTES_FAVORITE_ERROR_MESSAGE =
  "No se pudo actualizar la cita favorita.";

/** Error notice after a failed deletion of a note (AC-B21). */
const NOTES_DELETE_ERROR_MESSAGE = "No se pudo eliminar la nota.";

/** Page label of a note without page (UI-B08, AC-B22). */
const NOTES_NO_PAGE_LABEL = "Sin página";

/** Aria label of the favorite button of a note (UI-B08). */
const NOTE_FAVORITE_LABEL = "Marcar la cita como favorita";

/** Aria label of the favorite button of a favorite note (UI-B08). */
const NOTE_UNFAVORITE_LABEL = "Quitar la cita de las favoritas";

/** Kind of the pending error of the block: a failed load (UI-B07). */
const NOTES_ERROR_LOAD = "load";

/** Kind of the pending error of the block: a failed write (AC-B21). */
const NOTES_ERROR_ACTION = "action";

/* ------------------------------------------------------------------ */
/* Shelves (UI-B09, DB-B03, ALG-B09, T-B11)                            */
/* ------------------------------------------------------------------ */

/** Label of the submit button of the form in «create» mode (UI-B09). */
const COLLECTION_SUBMIT_CREATE_LABEL = "Crear estantería";

/** Label of the submit button of the form in «edit» mode (UI-B09). */
const COLLECTION_SUBMIT_EDIT_LABEL = "Guardar cambios";

/** Title of the form in «create» mode (UI-B09). */
const COLLECTION_FORM_CREATE_TITLE = "Nueva estantería";

/** Title of the form in «edit» mode (UI-B09). */
const COLLECTION_FORM_EDIT_TITLE = "Editar estantería";

/** Label of the «Cancelar» button of the form (UI-B09). */
const COLLECTION_CANCEL_LABEL = "Cancelar";

/** Error notice when the name of the shelf is empty (ALG-B09, REQ-B12). */
const COLLECTION_NAME_REQUIRED_MESSAGE =
  "El nombre de la estantería es obligatorio.";

/** Error notice when a shelf with the same name exists (ALG-B09, AC-B23). */
const COLLECTION_DUPLICATE_NAME_MESSAGE =
  "Ya existe una estantería con ese nombre.";

/** Success notice after creating a shelf. */
const COLLECTION_CREATED_MESSAGE = "Estantería creada.";

/** Success notice after saving the changes of a shelf. */
const COLLECTION_UPDATED_MESSAGE = "Estantería actualizada.";

/** Success notice after deleting a shelf. */
const COLLECTION_DELETED_MESSAGE = "Estantería eliminada.";

/** Notice shown while the shelves are loading. */
const COLLECTIONS_LOADING_MESSAGE = "Cargando estanterías…";

/** Error notice when the shelves cannot be loaded. */
const COLLECTIONS_LOAD_ERROR_MESSAGE =
  "No se pudieron cargar tus estanterías.";

/** Error notice after a failed write of a shelf. */
const COLLECTION_SAVE_ERROR_MESSAGE = "No se pudo guardar la estantería.";

/** Error notice after a failed deletion of a shelf. */
const COLLECTION_DELETE_ERROR_MESSAGE = "No se pudo eliminar la estantería.";

/** Second sentence of the deletion confirmation (AC-B23). */
const COLLECTION_DELETE_CONFIRM_HINT = "Los libros no se borran.";

/** Label of the button that confirms the deletion of a shelf (ALG-B09). */
const COLLECTION_DELETE_CONFIRM_LABEL = "Sí, eliminar";

/** Maximum length of the name of a shelf (DB-B03). */
const COLLECTION_NAME_MAX_LENGTH = 60;

/** Maximum length of the description of a shelf (DB-B03). */
const COLLECTION_DESCRIPTION_MAX_LENGTH = 300;

/** Error notice when the name of the shelf is too long (DB-B03). */
const COLLECTION_NAME_TOO_LONG_MESSAGE =
  "El nombre de la estantería no puede superar los 60 caracteres.";

/** Error notice when the description of the shelf is too long (DB-B03). */
const COLLECTION_DESCRIPTION_TOO_LONG_MESSAGE =
  "La descripción de la estantería no puede superar los 300 caracteres.";

/** Label of the «Añadir» button of a catalog card (UI-B04). */
const ADD_LABEL = "Añadir";

/** Label of the «Añadir» button while the write is in flight. */
const ADDING_LABEL = "Añadiendo…";

/** Label of the «Añadir» button when the book is already in the library. */
const IN_LIBRARY_LABEL = "En biblioteca";

/**
 * Attribute that marks an «Añadir» button of the section (REQ-SAS-03,
 * D-SAS-07). The refresh looks for it inside the root of the view.
 */
const ADD_BUTTON_ATTRIBUTE = "data-add-button";

/**
 * Attribute with the original label of an «Añadir» button (D-SAS-09):
 * the refresh never hardcodes «Añadir» over a contextualized label.
 */
const ADD_LABEL_ATTRIBUTE = "data-add-label";

/**
 * Attribute with the `String` key of the item of an «Añadir» button
 * (ALG-SAS-01, REQ-SAS-02).
 */
const ADD_ITEM_KEY_ATTRIBUTE = "data-item-key";

/**
 * Attribute that marks an «Añadir» button with a write in flight
 * (D-SAS-08): the refresh never releases it.
 */
const ADD_BUSY_ATTRIBUTE = "data-busy";

/** Attribute that marks an «Añadir» button of an item in the library. */
const ADD_IN_LIBRARY_ATTRIBUTE = "data-in-library";

/** Class of an «Añadir» button of an item in the library (D-SAS-06). */
const ADD_IN_LIBRARY_CLASS = "is-in-library";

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

/**
 * Notice of `books-isbn-error` when Open Library does not know the
 * ISBN (UI-B10, ALG-B05).
 */
const MANUAL_ISBN_ERROR_MESSAGE =
  "No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente.";

/** Default status of a manual add (UI-B10, AC-B08). */
const DEFAULT_MANUAL_STATUS = "to_read";

/**
 * Limits of the metadata of the ISBN lookup. They mirror the limits
 * of the repository: an external value that is too long is ignored,
 * never a reason to reject the manual add (AC-B08).
 */
const MANUAL_METADATA_LIMITS = Object.freeze({
  subtitle: 300,
  publisher: 120,
  seriesName: 120,
  language: 40,
  description: 4000,
});

/** Bounds of the year of publication of the metadata (repository). */
const MANUAL_PUBLISH_YEAR_LIMITS = Object.freeze({ min: 1000, max: 9999 });

/** Value shown when a datum is unknown (AC-B41). */
const EMPTY_VALUE = "—";

/**
 * Clase CSS del placeholder sellado de portada (UI-CX04). La estructura
 * `.detail-cover` llega con T-CX-idx-04; mientras tanto, aplicarla es
 * inocuo y deja el fallback preparado.
 */
const DETAIL_COVER_EMPTY_CLASS = "detail-cover--empty";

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

/**
 * @type {number} Guard token of the catalog requests (ALG-B07). It is a
 *   monotonic module-level counter: it is never reset, so a pending
 *   answer of a previous mount can never be mistaken for a fresh one
 *   (F-B02).
 */
let searchToken = 0;

/**
 * @typedef {Object} CatalogAction
 * @property {"search"|"subject"} kind Kind of the action: a free-text
 *   search or a subject chip browse.
 * @property {string} query Query typed by the user or subject of the
 *   chip.
 * @property {string} label Label used in the empty message.
 * @property {HTMLElement|null} chip Chip of the subject browse.
 */

/**
 * @type {CatalogAction|null} Last action of the catalog: the retry
 *   button repeats it (UI-B03, F-B02).
 */
let lastCatalogAction = null;

/** @type {HTMLElement|null} Retry button of a failed catalog load. */
let catalogRetryButton = null;

/** @type {boolean} `true` while the retry of the catalog is in flight. */
let catalogRetryBusy = false;

/** @type {number} Counter of the rendered cards (unique ids). */
let cardCounter = 0;

/**
 * @type {WeakMap<HTMLElement, Record<string, unknown>>} Catalog item of
 *   every «Añadir» button.
 */
const catalogItems = new WeakMap();

/**
 * @type {WeakMap<HTMLElement, Record<string, unknown>>} Catalog item of
 *   every card of the results grid. It allows the repaint of the
 *   visible cards when the library snapshot arrives late (REQ-CSM-9)
 *   without asking the catalog again.
 */
const catalogCards = new WeakMap();

/**
 * @type {string} Signature of the personal data of the library that is
 *   already painted. It avoids repainting the cards when a snapshot
 *   arrives without personal changes (D-CSM-6).
 */
let libraryPersonalSignature = "";

/**
 * @type {number} Monotonic guard of the openings of the detail dialog.
 *   A detail opened (or closed) meanwhile invalidates a pending wait
 *   for the library snapshot (REQ-CSM-2).
 */
let detailOpenToken = 0;

/** @type {((...args: any[]) => void) & { cancel: () => void }|null} */
let debouncedCatalogSearch = null;

/** @type {((...args: any[]) => void) & { cancel: () => void }|null} */
let debouncedLibrarySearch = null;

/**
 * Default values of the library filters (UI-B05). `sort` is not a filter
 * of `filterBooks`: it is the sort key of ALG-B02.
 */
const DEFAULT_LIBRARY_FILTERS = Object.freeze({
  query: "",
  status: "",
  format: "",
  owned: "",
  genre: "",
  collection: "",
  sort: DEFAULT_SORT_KEY,
});

/**
 * @type {Record<string, string>} Filters of «Mi Biblioteca» (UI-B05).
 */
let libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };

/**
 * @type {WeakMap<HTMLElement, Record<string, unknown>>} Library document
 *   of every rendered library card.
 */
const libraryBooks = new WeakMap();

/**
 * @type {WeakMap<HTMLElement, Array<() => void>>} Listeners owned by
 *   every rendered card. They are disposed when the card is replaced by
 *   a new render (ALG-B02).
 */
const cardScopes = new WeakMap();

/**
 * @typedef {Object} BookDetailState
 * @property {string} docId Firestore id of the book ("" when the book is
 *   not in the library).
 * @property {Record<string, unknown>|null} book Last known document.
 * @property {Record<string, unknown>|null} source Item that opened the
 *   dialog. It is kept while the document is not loaded yet, so the
 *   shelves of the book are not lost (UI-B09, AC-B23).
 * @property {string[]|null} collectionSelection Ids of the shelves that
 *   are checked in the dialog. `null` means "follow the stored
 *   document"; an array holds the pending selection of the user, which
 *   a repaint must never discard (UI-B09, AC-B23).
 * @property {boolean} inLibrary The book can be written.
 * @property {HTMLElement|null} trigger Element that opened the dialog.
 * @property {boolean} busy A write is in flight.
 * @property {boolean} dirty There are unsaved personal changes.
 * @property {boolean} spoilerRevealed The review is visible.
 * @property {Array<Record<string, unknown>>} collections Shelves of the user.
 * @property {number} token Guard token of the asynchronous loads.
 * @property {number} collectionsToken Guard token of the loads of the
 *   shelf selector of the dialog.
 */

/**
 * Creates the initial state of the detail dialog (UI-B06).
 * @returns {BookDetailState}
 */
function createDetailState() {
  return {
    docId: "",
    book: null,
    source: null,
    collectionSelection: null,
    inLibrary: false,
    trigger: null,
    busy: false,
    dirty: false,
    spoilerRevealed: false,
    collections: [],
    token: 0,
    collectionsToken: 0,
  };
}

/** @type {BookDetailState} State of the detail dialog (UI-B06). */
let detail = createDetailState();

/** @type {(() => void)|null} Live subscription of the open book. */
let detailUnsubscribe = null;

/**
 * @typedef {Object} NotesState
 * @property {string} bookId Firestore id of the book whose notes are
 *   shown ("" when the block holds no book).
 * @property {Array<Record<string, unknown>>} list Notes of the book.
 * @property {string} filter Active filter (`all` or `favorites`).
 * @property {boolean} loading A load is in progress.
 * @property {boolean} busy A write is in progress.
 * @property {string} error Pending error message of the block.
 * @property {string} errorKind Kind of the pending error (`load` or
 *   `action`); only a failed load offers the retry.
 */

/**
 * Creates the initial state of the notes block (UI-B07).
 * @returns {NotesState}
 */
function createNotesState() {
  return {
    bookId: "",
    list: [],
    filter: NOTES_FILTER_ALL,
    loading: false,
    busy: false,
    error: "",
    errorKind: "",
  };
}

/** @type {NotesState} State of the «Notas y Citas» block (UI-B07). */
let notesState = createNotesState();

/**
 * @type {Map<string, Array<Record<string, unknown>>>} Notes of the books
 *   already loaded in this session. Reopening the same detail reuses
 *   the result instead of querying the subcollection again (AC-B39).
 */
const notesCache = new Map();

/** @type {Array<() => void>} Listeners owned by the rendered rows. */
let noteRowCleanups = [];

/** @type {number} Guard token of the asynchronous notes loads. */
let notesToken = 0;

/**
 * @typedef {Object} CollectionsState
 * @property {Array<Record<string, unknown>>} list Shelves of the user.
 * @property {boolean} loaded `true` when the shelves have been read.
 * @property {boolean} busy A write is in flight.
 * @property {string} editingId Id of the shelf being edited ("" when the
 *   form creates a new one).
 * @property {string} pendingDeleteId Id of the shelf whose deletion is
 *   waiting for the confirmation of the panel ("" when there is no
 *   pending confirmation).
 * @property {number} token Guard token of the asynchronous loads.
 */

/**
 * Creates the initial state of the shelves block (UI-B09).
 * @returns {CollectionsState}
 */
function createCollectionsState() {
  return {
    list: [],
    loaded: false,
    busy: false,
    editingId: "",
    pendingDeleteId: "",
    token: 0,
  };
}

/** @type {CollectionsState} State of «Mis Estanterías» (UI-B09). */
let collectionsState = createCollectionsState();

/** @type {HTMLElement|null} «Cancelar» button of the shelves form. */
let collectionCancelButton = null;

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
 * Removes the cards of a container and disposes the listeners they
 * own, so a re-render never accumulates listeners (ALG-B02).
 * @param {HTMLElement|null} container
 */
function clearCards(container) {
  if (!container) return;
  const cards = container.querySelectorAll('[data-book-role="card"]');
  for (const card of cards) {
    const scope = cardScopes.get(card);
    if (!scope) continue;
    disposeScope(scope);
    cardScopes.delete(card);
  }
  clearNode(container);
}

/**
 * Registers a DOM listener and remembers how to remove it.
 *
 * `scope` is the list of cleanups that owns the listener: the global
 * `cleanups` of the view by default, or the scope of a card, which is
 * disposed when the card is replaced by a new render (ALG-B02).
 *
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
 * Formats the personal rating in Spanish with one decimal («9,0»).
 * @param {unknown} value
 * @returns {string}
 */
function formatUserRating(value) {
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

  els.librarySearch = byId("books-library-search");
  els.libraryStatus = byId("books-library-status");
  els.libraryFormat = byId("books-library-format");
  els.libraryOwned = byId("books-library-owned");
  els.libraryGenre = byId("books-library-genre");
  els.libraryCollection = byId("books-library-collection");
  els.librarySort = byId("books-library-sort");
  els.libraryClear = byId("books-library-clear");
  els.libraryGrid = byId("books-library-grid");
  els.libraryEmpty = byId("books-library-empty");
  els.libraryCount = byId("books-library-count");
  els.libraryError = byId("books-library-error");

  // Chip «Pendientes» de «Mi Biblioteca» (REQ-CX05, UI-CX06, D-CX01).
  // It is located by its attribute: `index.html` does not give it a
  // stable id, and it is the only chip of the books section.
  els.pendingFilter = els.root
    ? els.root.querySelector('[data-pending-filter="books"]')
    : null;

  // Shelves of «Mis Estanterías» (UI-B09).
  els.collectionsForm = byId("books-collections-form");
  els.collectionsName = byId("books-collection-name");
  els.collectionsDescription = byId("books-collection-description");
  els.collectionsSubmit = byId("books-collection-submit");
  els.collectionsList = byId("books-collections-list");
  els.collectionsEmpty = byId("books-collections-empty");

  // The message nodes of the shelves block are created by the view:
  // `index.html` does not ship them and the stable ids are never
  // invented here.
  els.collectionsError = null;
  els.collectionsStatus = null;
  els.collectionsConfirm = null;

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

  // Detail dialog (UI-B06).
  els.detail = byId("book-detail");
  els.detailCover = byId("book-detail-cover");
  // Portada externa por URL (REQ-CX04, UI-CX05): el input y la vista
  // previa llegan con T-CX-idx-02, así que las referencias pueden ser
  // `null` y todo el cableado debe tolerarlo.
  els.detailCoverUrl = byId("book-detail-cover-url");
  els.detailCoverPreview = byId("book-detail-cover-preview");
  els.detailTitle = byId("book-detail-title");
  els.detailSubtitle = byId("book-detail-subtitle");
  els.detailAuthors = byId("book-detail-authors");
  els.detailYear = byId("book-detail-year");
  els.detailPublisher = byId("book-detail-publisher");
  els.detailPages = byId("book-detail-pages");
  els.detailLanguage = byId("book-detail-language");
  els.detailIsbn = byId("book-detail-isbn");
  els.detailSeries = byId("book-detail-series");
  els.detailGenres = byId("book-detail-genres");
  els.detailDescription = byId("book-detail-description");
  els.detailExternalRating = byId("book-detail-external-rating");
  els.detailOlLink = byId("book-detail-ol-link");
  els.detailStatus = byId("book-detail-status");
  els.detailFavorite = byId("book-detail-favorite");
  els.detailOwned = byId("book-detail-owned");
  els.detailFormat = byId("book-detail-format");
  els.detailProgress = byId("book-detail-progress");
  els.detailCurrentPage = byId("book-detail-current-page");
  els.detailTotalPages = byId("book-detail-total-pages");
  els.detailPageApply = byId("book-detail-page-apply");
  els.detailRereadCount = byId("book-detail-reread-count");
  els.detailRereadInc = byId("book-detail-reread-inc");
  els.detailStarted = byId("book-detail-started");
  els.detailFinished = byId("book-detail-finished");
  els.detailUserRating = byId("book-detail-user-rating");
  els.detailReview = byId("book-detail-review");
  els.detailSpoilers = byId("book-detail-spoilers");
  els.detailSpoilerWarning = byId("book-detail-spoiler-warning");
  els.detailSpoilerReveal = byId("book-detail-spoiler-reveal");
  els.detailTags = byId("book-detail-tags");
  els.detailCollections = byId("book-detail-collections");
  els.detailDirtyWarning = byId("book-detail-dirty-warning");
  els.detailSave = byId("book-detail-save");
  els.detailRefresh = byId("book-detail-refresh");
  els.detailDelete = byId("book-detail-delete");
  els.detailClose = byId("book-detail-close");

  // Notes and quotes block (UI-B07).
  els.detailNotes = byId("book-detail-notes");
  els.detailNotesCount = byId("book-detail-notes-count");
  els.detailNotesFilter = byId("book-detail-notes-filter");
  els.detailNotesList = byId("book-detail-notes-list");
  els.detailNotesEmpty = byId("book-detail-notes-empty");
  els.detailNotesFilterEmpty = byId("book-detail-notes-filter-empty");
  els.detailNotesError = byId("book-detail-notes-error");
  els.detailNoteForm = byId("book-detail-note-form");
  els.detailNotePage = byId("book-detail-note-page");
  els.detailNoteChapter = byId("book-detail-note-chapter");
  els.detailNoteQuote = byId("book-detail-note-quote");
  els.detailNoteComment = byId("book-detail-note-comment");
  els.detailNoteSubmit = byId("book-detail-note-submit");
  els.detailNoteError = byId("book-detail-note-error");

  // The error node of the dialog is created by the view: `index.html`
  // does not ship it and the stable ids are never invented here. The
  // notices of the detail live in the floating toast (UI-CX03).
  els.detailError = null;

  // The compact notice of the library is created by the view too
  // (UI-U03a, UI-U03b): `index.html` only ships the id of its button,
  // `#book-detail-add`.
  els.detailHint = null;
  els.detailAdd = null;

  // The retry button of a failed notes load is created by the view
  // (`index.html` does not ship it and its id is never invented here).
  els.detailNotesRetry = null;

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
 * Spanish message of a repository error, with a fallback (T-B08). The
 * message of `BooksRepositoryError` is already written in es-ES.
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
function repositoryMessage(error, fallback) {
  const source = isPlainObject(error) ? error : {};
  const message = source.message;
  if (typeof message === "string" && message.trim() !== "") return message;
  return fallback;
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
 * Shows an API error in the catalog error line (ALG-B05, AC-B06) and
 * offers the retry of the failed action (UI-B03, F-B02). The Spanish
 * message of the error is never changed.
 * @param {unknown} error
 */
function showCatalogError(error) {
  showAlertNotice(messageForApiError(error));
  setCatalogRetryVisible(lastCatalogAction !== null);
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
  if (key === "collections") {
    // The shelves are read the first time the tab is opened; the
    // recounts are refreshed with every library snapshot (REQ-B02).
    if (collectionsState.loaded) renderCollections(collectionsState.list);
    else void loadCollections();
  }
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
 * `String` key of a catalog item: the Open Library key, the Google
 * Books id, the ISBN-13 or the document id (ALG-SAS-01, REQ-SAS-02).
 *
 * The same normalization is used when the item is written in the
 * in-memory truth and when it is read back, so the key of an item is
 * always the same.
 *
 * @param {Record<string, unknown>} item Catalog item.
 * @returns {string} The key, or "" when the item has no identifier.
 */
function catalogItemKey(item) {
  const source = isPlainObject(item) ? item : {};
  for (const key of ["openLibraryKey", "googleBooksId", "isbn13", "id"]) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return "";
}

/**
 * `true` when the item is already in the in-memory truth: the snapshot
 * of the library or the items added during the session (REQ-SAS-02).
 *
 * The lookup of the added items is normalized with `String(...)`
 * (ALG-SAS-01). A failing lookup falls back to `false` (D-SAS-02).
 *
 * @param {Record<string, unknown>|null} item Item of the button.
 * @param {string} key `String` key of the item.
 * @returns {boolean}
 */
function isInLibraryTruth(item, key) {
  try {
    if (key !== "") {
      const added = addedItems.some(
        (entry) => String(entry.id ?? "") === key
      );
      if (added) return true;
    }
    if (item && isInLibrary(item)) return true;
    return false;
  } catch (error) {
    // A defensive lookup never breaks the UI (D-SAS-02).
    return false;
  }
}

/**
 * Marks an «Añadir» button of the section so the refresh can update its
 * state without re-rendering the card or the dialog (REQ-SAS-03,
 * D-SAS-06..09).
 *
 * @param {HTMLElement} button Button of the section.
 * @param {Record<string, unknown>} item Item of the button.
 * @param {string} label Original label of the button (D-SAS-09).
 */
function tagAddButton(button, item, label) {
  button.setAttribute(ADD_BUTTON_ATTRIBUTE, "");
  button.setAttribute(ADD_LABEL_ATTRIBUTE, label);
  button.setAttribute(ADD_ITEM_KEY_ATTRIBUTE, catalogItemKey(item));
  button.setAttribute(ADD_BUSY_ATTRIBUTE, "false");
}

/**
 * Resolver de la entrada de biblioteca de un item del catálogo
 * (tabla R1a, D-CSM-4).
 *
 * Books resuelve por el predicado `findDuplicateBook` (ALG-B10), NO por
 * un `Map` con clave `String(...)`: la clave de un item del catálogo es
 * compuesta (`isbn13` → `openLibraryKey` → `googleBooksId` → `title` +
 * `author`). Por eso el resolver ignora el id externo y responde con
 * la entrada del snapshot; el helper sí lo invoca siempre con
 * `String(externalId)` (C-2).
 *
 * La entrada se resuelve una sola vez y se memoriza, de modo que la
 * fusión y el modelo nunca ejecutan el predicado dos veces por item.
 *
 * @param {Record<string, unknown>} item Catalog item.
 * @param {"catalog"|"library"} mode
 * @returns {(externalId?: string) => Record<string, unknown>|undefined}
 */
function createLibraryEntryResolver(item, mode) {
  if (mode === "library") {
    // La tarjeta de la biblioteca ES el documento de la biblioteca.
    return () => (isPlainObject(item) ? item : undefined);
  }
  let entry;
  let resolved = false;
  return () => {
    if (!resolved) {
      const found = findDuplicateBook(library, item);
      entry = found === null || found === undefined ? undefined : found;
      resolved = true;
    }
    return entry;
  };
}

/**
 * @typedef {Object} BookCardModel
 * @property {string} status Clave del estado ("" si no hay estado).
 * @property {boolean} isFavorite Marcador de favorito.
 * @property {boolean} showFavorite Si se muestra el botón de favorito.
 * @property {boolean} favoriteReadOnly `true` cuando el botón de
 *   favorito es solo un marcador (catálogo): no escribe nunca.
 * @property {string} favoriteLabel Texto del botón de favorito.
 * @property {string} ratingText Texto de la valoración ("" si no hay).
 * @property {boolean} showRating Si se muestra la valoración.
 * @property {number|null} progressPercent Porcentaje de lectura.
 */

/**
 * Modelo de una tarjeta: el item del catálogo fusionado con su entrada
 * de la biblioteca (REQ-CSM-1, REQ-CSM-3).
 *
 * La fusión ocurre UNA vez por item, al construir el modelo, nunca en
 * el repintado de una celda (REQ-CSM-3 C-1). La búsqueda nunca espera
 * la barrera: un snapshot vacío significa simplemente «aún no hay datos
 * personales» y la tarjeta se repinta cuando el snapshot llega
 * (REQ-CSM-3 C-2, REQ-CSM-9).
 *
 * @param {Record<string, unknown>} item Catalog item or library document.
 * @param {"catalog"|"library"} mode
 * @returns {BookCardModel}
 */
function buildBookCardModel(item, mode) {
  const catalog = isPlainObject(item) ? item : {};
  const libraryMode = mode === "library";
  const resolver = createLibraryEntryResolver(catalog, mode);
  const merged = mergeCatalogWithLibraryItem(catalog, resolver);
  const entry = resolver();
  const libraryItem = merged.libraryItem;

  // Estado: gana la biblioteca (C-3). En la biblioteca la tarjeta ES el
  // documento, así que el valor es el mismo que antes del cambio.
  const status =
    libraryItem && typeof libraryItem.status === "string" ? libraryItem.status : "";

  // Favorito: gana la biblioteca (C-3). En el catálogo el botón es solo
  // un marcador de LECTURA: nunca escribe (REQ-CSM-3), así que su
  // estado refleja «en la biblioteca y favorito».
  const isFavorite = libraryItem
    ? merged.isTracked && libraryItem.isFavorite === true
    : false;
  const favoriteReadOnly = !libraryMode;

  // Valoración: la personal gana sobre la externa (C-3, R1b). La
  // biblioteca conserva su representación actual (valoración externa).
  const externalRating =
    typeof catalog.externalRating === "number" && Number.isFinite(catalog.externalRating)
      ? catalog.externalRating
      : null;
  const count = formatRatingsCount(catalog.ratingsCount);
  const userRating = libraryItem ? libraryItem.rating : null;
  const showUserRating = !libraryMode && userRating !== null;
  let ratingText = "";
  if (showUserRating) {
    ratingText = `★ ${formatUserRating(userRating)}`;
  } else if (externalRating !== null) {
    ratingText =
      count === ""
        ? `★ ${formatExternalRating(externalRating)}`
        : `★ ${formatExternalRating(externalRating)} (${count})`;
  }

  // Progreso: la página actual de la biblioteca (R1c). La biblioteca
  // conserva su barra actual (porcentaje ya normalizado).
  let progressPercent = null;
  if (libraryMode) {
    progressPercent =
      typeof catalog.progressPercent === "number" && Number.isFinite(catalog.progressPercent)
        ? Math.min(Math.max(Math.round(catalog.progressPercent), 0), 100)
        : null;
  } else if (libraryItem && typeof libraryItem.progress === "number" && libraryItem.progress > 0) {
    const totalPages = entry ? entry.totalPages ?? catalog.totalPages : catalog.totalPages;
    progressPercent = computeProgressPercent(libraryItem.progress, totalPages);
  }

  return {
    status,
    isFavorite,
    // El marcador del catálogo solo aparece si el libro está en la
    // biblioteca y es favorito (REQ-CSM-3); el de la biblioteca conserva
    // su comportamiento actual.
    showFavorite: libraryMode || (merged.isTracked && isFavorite),
    favoriteReadOnly,
    favoriteLabel: favoriteReadOnly
      ? "Favorito"
      : isFavorite
        ? "Quitar favorito"
        : "Favorito",
    ratingText,
    showRating: ratingText !== "",
    progressPercent,
  };
}

/**
 * Pinta los datos personales de una tarjeta (badge de estado, favorito,
 * valoración y progreso) desde el modelo (REQ-CSM-3).
 *
 * El repintado no vuelve a fusionar: solo aplica los valores del
 * modelo, de modo que la fusión sigue siendo una por item
 * (REQ-CSM-3 C-1).
 *
 * @param {HTMLElement|null} card
 * @param {BookCardModel} model
 */
function paintCardPersonalData(card, model) {
  if (!card || !model) return;

  const statusElement = findRole(card, "status");
  if (statusElement) {
    const label = model.status && STATUS_LABELS[model.status] ? STATUS_LABELS[model.status] : "";
    setText(statusElement, label);
    setVisible(statusElement, label !== "");
    if (model.status) {
      statusElement.setAttribute("data-status", model.status);
    } else {
      statusElement.removeAttribute("data-status");
    }
  }

  const ratingElement = findRole(card, "rating");
  if (ratingElement) {
    setText(ratingElement, model.ratingText);
    setVisible(ratingElement, model.showRating);
  }

  const progressElement = findRole(card, "progress");
  if (progressElement) {
    const percent = model.progressPercent;
    setVisible(progressElement, percent !== null);
    if (percent !== null) {
      const progressBar = findRole(card, "progress-bar");
      const progressFill = findRole(card, "progress-fill");
      const progressText = findRole(card, "progress-text");
      if (progressBar) progressBar.setAttribute("aria-valuenow", String(percent));
      if (progressFill) progressFill.style.width = `${percent}%`;
      if (progressText) setText(progressText, `${percent} %`);
    }
  }

  const favoriteElement = findRole(card, "favorite");
  if (favoriteElement && favoriteElement.tagName === "BUTTON") {
    favoriteElement.setAttribute("aria-pressed", model.isFavorite ? "true" : "false");
    const favoriteLabel = findRole(card, "favorite-label");
    if (favoriteLabel) {
      setText(favoriteLabel, model.favoriteLabel);
    }
    // El marcador del catálogo es de solo lectura: nunca escribe
    // (REQ-CSM-3). El de la biblioteca sigue siendo interactivo.
    favoriteElement.disabled = model.favoriteReadOnly;
    setVisible(favoriteElement, model.showFavorite);
  }
}

/**
 * Repinta las tarjetas visibles del catálogo cuando el snapshot de la
 * biblioteca llega después del primer render (REQ-CSM-9, D-CSM-6).
 *
 * No se pide nada al catálogo: solo se aplica la fusión a los items ya
 * pintados (la búsqueda nunca se bloquea, D-CSM-5).
 */
function rerenderCatalogCards() {
  const grid = els.catalogGrid;
  if (!grid) return;
  const cards = grid.querySelectorAll('[data-book-role="card"]');
  if (cards.length === 0) return;
  cards.forEach((card) => {
    const item = catalogCards.get(card);
    if (!item) return;
    paintCardPersonalData(card, buildBookCardModel(item, "catalog"));
  });
}

/**
 * Firma de los datos personales de la biblioteca: si no cambia, las
 * tarjetas visibles ya están pintadas y no hay que repintarlas
 * (D-CSM-6).
 * @param {Array<Record<string, unknown>>} snapshot
 * @returns {string}
 */
function computeLibraryPersonalSignature(snapshot) {
  const list = Array.isArray(snapshot) ? snapshot.filter(isPlainObject) : [];
  return list
    .map((book) => {
      const id = bookIdOf(book);
      return [
        id,
        typeof book.status === "string" ? book.status : "",
        book.isFavorite === true ? "1" : "0",
        book.userRating === null || book.userRating === undefined ? "" : String(book.userRating),
        book.currentPage === null || book.currentPage === undefined ? "" : String(book.currentPage),
      ].join("|");
    })
    .join(";");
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

  // The listeners of the card belong to its own scope: they are
  // disposed when the card is replaced by a new render (ALG-B02).
  const scope = [];
  cardScopes.set(card, scope);

  const titleElement = findRole(root, "title");
  const authorElement = findRole(root, "author");
  const yearElement = findRole(root, "year");
  const coverElement = findRole(root, "cover");
  const ownedElement = findRole(root, "owned");
  const openElement = findRole(root, "open");
  const addElement = findRole(root, "add");
  const favoriteElement = findRole(root, "favorite");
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
        }, scope);
      } else {
        coverElement.setAttribute("data-missing", "true");
        coverElement.setAttribute("alt", "");
      }
    } else if (cover !== "") {
      coverElement.style.backgroundImage = `url("${cover}")`;
      coverElement.setAttribute("aria-label", `Portada de ${title}`);
    }
  }

  // Model of the card: the item of the catalog merged with its entry of
  // the library (REQ-CSM-1, REQ-CSM-3). The merge happens ONCE per
  // item, when the model is built, never in the repaint of a cell
  // (REQ-CSM-3 C-1). The badge, the favourite marker, the rating and
  // the progress are painted from the model in EVERY mode.
  const model = buildBookCardModel(source, mode);
  paintCardPersonalData(card, model);

  if (mode === "catalog") {
    // The item of every visible card: the repaint of a late snapshot
    // applies the merge to the items already painted (REQ-CSM-9).
    catalogCards.set(card, source);
  }

  // «En propiedad» badge (UI-B04).
  if (ownedElement) {
    const owned = source.owned === true;
    setText(ownedElement, owned ? "En propiedad" : "");
    setVisible(ownedElement, owned);
  }

  if (openElement) {
    on(openElement, "click", () => {
      // The ficha is a modal dialog (UI-B06, AC-B34).
      void openBookDetail(item, mode, openElement);
    }, scope);
  }

  if (addElement) {
    if (addElement.tagName === "BUTTON") addElement.type = "button";
    const inLibrary = isInLibrary(item);
    addElement.disabled = inLibrary;
    setText(addElement, inLibrary ? IN_LIBRARY_LABEL : ADD_LABEL);
    setVisible(addElement, mode === "catalog");
    if (mode === "catalog") {
      catalogItems.set(addElement, item);
      // The button is refreshed by state, never by a re-render of the
      // card (REQ-SAS-03, D-SAS-06..09).
      tagAddButton(addElement, item, ADD_LABEL);
      on(addElement, "click", () => {
        void handleAddToLibrary(addElement);
      }, scope);
    }
  }

  if (favoriteElement) {
    if (favoriteElement.tagName === "BUTTON") {
      favoriteElement.type = "button";
      if (mode === "library") {
        // The favorite toggle writes immediately (UI-B04, ALG-B12).
        libraryBooks.set(card, source);
        on(favoriteElement, "click", () => {
          void handleToggleFavorite(favoriteElement);
        }, scope);
      }
      // In the catalog the favorite is only a read-only marker: no
      // listener and no write from a search card (REQ-CSM-3).
    }
  }

  if (pageField) {
    setVisible(pageField, mode === "library");
    if (pageInput) {
      pageInput.value = String(source.currentPage ?? 0);
      if (pageInput.tagName === "INPUT") {
        pageInput.min = "0";
        pageInput.step = "1";
      }
    }
    if (mode === "library") {
      libraryBooks.set(card, source);
      if (pageInput) {
        on(pageInput, "keydown", (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          void handleApplyPage(card);
        }, scope);
      }
    }
  }

  if (pageApply) {
    if (pageApply.tagName === "BUTTON") pageApply.type = "button";
    setVisible(pageApply, mode === "library");
    if (mode === "library") {
      on(pageApply, "click", () => {
        void handleApplyPage(card, pageApply);
      }, scope);
    }
  }

  return card;
}

/**
 * Firestore id of a library document.
 * @param {Record<string, unknown>} book
 * @returns {string}
 */
function bookIdOf(book) {
  const source = isPlainObject(book) ? book : {};
  for (const key of ["id", "bookId", "docId"]) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

/**
 * Patches a document of the local snapshot so the next render shows the
 * new value without waiting for the subscription (AC-B40).
 * @param {string} bookId
 * @param {Record<string, unknown>} patch
 */
function patchLibraryBook(bookId, patch) {
  if (bookId === "") return;
  const index = library.findIndex((book) => bookIdOf(book) === bookId);
  if (index < 0) return;
  library[index] = { ...library[index], ...patch };
}

/**
 * Patches the document of a card after an immediate write: the card
 * never keeps a stale copy of the book (AC-B40).
 * @param {HTMLElement|null} card
 * @param {Record<string, unknown>} patch
 */
function patchLibraryCard(card, patch) {
  if (!card) return;
  const book = libraryBooks.get(card);
  if (!book) return;
  libraryBooks.set(card, { ...book, ...patch });
  patchLibraryBook(bookIdOf(book), patch);
}

/**
 * Removes a book from the local snapshot so its card disappears at once
 * (AC-B35).
 * @param {string} bookId
 */
function removeLibraryBook(bookId) {
  if (bookId === "") return;
  library = library.filter((book) => bookIdOf(book) !== bookId);
  renderLibrary();
}

/**
 * Toggles the favorite flag of a library card with an immediate write
 * (UI-B04, AC-B18, ALG-B12). The `aria-pressed` attribute only changes
 * when the write succeeds.
 * @param {HTMLElement|null} button
 */
async function handleToggleFavorite(button) {
  const card = button ? button.closest('[data-book-role="card"]') : null;
  const book = card ? libraryBooks.get(card) : null;
  if (!button || !card || !book) return;

  const bookId = bookIdOf(book);
  if (bookId === "") return;

  const next = button.getAttribute("aria-pressed") !== "true";
  button.disabled = true;

  try {
    await setFavorite(bookId, next);
    button.setAttribute("aria-pressed", next ? "true" : "false");
    const label = findRole(card, "favorite-label");
    if (label) setText(label, next ? "Quitar favorito" : "Favorito");
    patchLibraryCard(card, { isFavorite: next });
    setMessage(els.libraryError, "");
  } catch (error) {
    setMessage(els.libraryError, repositoryMessage(error, FAVORITE_ERROR_MESSAGE));
  } finally {
    button.disabled = false;
  }
}

/**
 * Updates the progress bar of a library card (AC-B40).
 * @param {HTMLElement} card
 * @param {number|null} currentPage
 * @param {unknown} totalPages
 */
function updateCardProgress(card, currentPage, totalPages) {
  const percent = computeProgressPercent(currentPage, totalPages);
  const progress = findRole(card, "progress");
  if (!progress) return;
  setVisible(progress, percent !== null);
  if (percent === null) return;

  const bar = findRole(card, "progress-bar");
  const fill = findRole(card, "progress-fill");
  const text = findRole(card, "progress-text");
  if (bar) bar.setAttribute("aria-valuenow", String(percent));
  if (fill) fill.style.width = `${percent}%`;
  if (text) setText(text, `${percent} %`);
}

/**
 * Saves the page typed in a library card with an immediate write and
 * refreshes the progress bar of the card without reloading the page
 * (UI-B04, AC-B40, ALG-B03).
 *
 * The apply button is looked up inside the card, so the Enter key of
 * the page field works even when the button is not the trigger.
 *
 * @param {HTMLElement|null} card
 * @param {HTMLElement|null} [button]
 */
async function handleApplyPage(card, button) {
  const book = card ? libraryBooks.get(card) : null;
  const target = button || (card ? findRole(card, "page-apply") : null);
  if (!card || !book || !target) return;

  const bookId = bookIdOf(book);
  if (bookId === "") return;

  const input = findRole(card, "page");
  const raw = controlValue(input).trim();
  const totalPages = book.totalPages ?? null;

  // The validation is local (ALG-B04): only an invalid or out-of-range
  // page shows an error. An empty field means «no page» (null) and it
  // clears the current page.
  let page;
  try {
    page = parsePageNumber(raw, totalPages);
  } catch (error) {
    setMessage(els.libraryError, repositoryMessage(error, PAGE_NUMBER_ERROR_MESSAGE));
    return;
  }

  const currentPage = page ?? 0;

  target.disabled = true;
  if (input) input.disabled = true;

  try {
    await applyPage(bookId, currentPage);
    const percent = computeProgressPercent(currentPage, totalPages);
    patchLibraryCard(card, { currentPage, progressPercent: percent });
    updateCardProgress(card, currentPage, totalPages);
    setMessage(els.libraryError, "");
    showStatusNotice(PAGE_SUCCESS_MESSAGE);
  } catch (error) {
    setMessage(els.libraryError, repositoryMessage(error, PAGE_NUMBER_ERROR_MESSAGE));
  } finally {
    target.disabled = false;
    if (input) input.disabled = false;
  }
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
 * Writes the item in the in-memory truth of the session.
 *
 * The write is a single synchronous block and the push is idempotent:
 * the same `String` key is never duplicated (D-SAS-04, D-SAS-05,
 * ALG-SAS-01).
 *
 * @param {Record<string, unknown>} item Catalog item.
 */
function commitAddedItem(item) {
  const key = catalogItemKey(item);
  if (key !== "") {
    const exists = addedItems.some((entry) => String(entry.id ?? "") === key);
    if (exists) return;
  }
  addedItems.push({ ...item, id: key });
}

/**
 * Adds a catalog item to the library with the default status
 * `to_read` (ALG-B12, AC-B38).
 *
 * The «Añadir» button of the catalog cards and the «Añadir a
 * biblioteca» button of the detail share this flow (UI-U03b): the
 * snapshot is loaded before the add (D-B04, AC-B38), so the dedup runs
 * against the complete library, never against an empty one, and a
 * manual document is never duplicated.
 *
 * @param {Record<string, unknown>} item Catalog item.
 * @returns {Promise<string>} Id of the document of the library.
 */
async function addCatalogItemToLibrary(item) {
  const snapshot = await ensureLibrarySnapshot();
  const docId = await addFromCatalog(item, snapshot);

  // The truth in memory is updated at once, without an intermediate
  // `await`: the buttons of the section are painted with the new state
  // in the same tick (D-SAS-04, NFR-SAS-02).
  commitAddedItem(item);
  refreshCatalogAddButtons();

  return typeof docId === "string" ? docId : "";
}

/**
 * Releases the «Añadir» button that triggered a write: it is never
 * disabled and its text is «En biblioteca» when the in-memory truth
 * already holds the item, or the original label otherwise (REQ-SAS-01,
 * D-SAS-01, D-SAS-02).
 *
 * The release never throws: a failing lookup falls back to the
 * original label (D-SAS-02).
 *
 * @param {HTMLElement} button Button captured before the write.
 * @param {string} idleText Original label of the button.
 */
function releaseAddButton(button, idleText) {
  try {
    const item = catalogItems.get(button) ?? null;
    const key = button.getAttribute(ADD_ITEM_KEY_ATTRIBUTE) ?? "";
    const inLibrary = isInLibraryTruth(item, key);
    button.disabled = false;
    button.setAttribute(ADD_BUSY_ATTRIBUTE, "false");
    setText(button, inLibrary ? IN_LIBRARY_LABEL : idleText);
  } catch (error) {
    // The button is always usable, even if the lookup failed
    // (D-SAS-02).
    button.disabled = false;
    button.setAttribute(ADD_BUSY_ATTRIBUTE, "false");
    setText(button, idleText);
  }
}

/**
 * Adds a catalog book to the library with `status:"to_read"`
 * (ALG-B12, AC-B38).
 *
 * The write is always wrapped in `try/catch/finally`: the button that
 * triggered it is captured before the first `await` and released in the
 * `finally`, so the UI is never left busy (REQ-SAS-01, D-SAS-01,
 * NFR-SAS-01).
 *
 * @param {HTMLElement} button
 */
async function handleAddToLibrary(button) {
  const item = catalogItems.get(button);
  if (!item || !button) return;

  // The trigger button and its label are captured before the first
  // `await`: the card can be re-rendered meanwhile and the `finally`
  // never re-queries the button (D-SAS-01).
  const trigger = button;
  const idleText = trigger.getAttribute(ADD_LABEL_ATTRIBUTE) ?? ADD_LABEL;

  trigger.disabled = true;
  trigger.setAttribute(ADD_BUSY_ATTRIBUTE, "true");
  setText(trigger, ADDING_LABEL);

  try {
    await addCatalogItemToLibrary(item);
    showStatusNotice(ADD_SUCCESS_MESSAGE);
  } catch (error) {
    showAlertNotice(ADD_ERROR_MESSAGE);
  } finally {
    // The button is always released: success, error or cancellation
    // (REQ-SAS-01, D-SAS-02).
    releaseAddButton(trigger, idleText);
    refreshCatalogAddButtons();
  }
}

/**
 * Refreshes the state of the «Añadir» buttons of the section: the grid
 * of results and the detail dialog (REQ-SAS-03, UI-SAS-01).
 *
 * The root is resolved by the view (never a global query): the refresh
 * only touches the state of the buttons, so the cards and the dialog
 * keep their focus, their scroll and their listeners (D-SAS-06,
 * D-SAS-07, AC-SAS-03d). A button with a write in flight is never
 * released here (D-SAS-08).
 */
function refreshCatalogAddButtons() {
  const root = els.root;
  if (!root) return;
  const buttons = root.querySelectorAll(`[${ADD_BUTTON_ATTRIBUTE}]`);
  buttons.forEach((button) => {
    if (button.getAttribute(ADD_BUSY_ATTRIBUTE) === "true") return;
    const item = catalogItems.get(button) ?? null;
    const key = button.getAttribute(ADD_ITEM_KEY_ATTRIBUTE) ?? "";
    const inLibrary = isInLibraryTruth(item, key);
    button.disabled = false;
    setText(
      button,
      inLibrary
        ? IN_LIBRARY_LABEL
        : (button.getAttribute(ADD_LABEL_ATTRIBUTE) ?? ADD_LABEL)
    );
    if (inLibrary) {
      button.setAttribute(ADD_IN_LIBRARY_ATTRIBUTE, "true");
      button.classList.add(ADD_IN_LIBRARY_CLASS);
    } else {
      button.removeAttribute(ADD_IN_LIBRARY_ATTRIBUTE);
      button.classList.remove(ADD_IN_LIBRARY_CLASS);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Detail dialog (UI-B06, ALG-B03, ALG-B04, ALG-B06, ALG-B12, T-B09)    */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the `role="alert"` node of the dialog. It has no id:
 * the stable ids of `index.html` are never invented here.
 *
 * The notices of the dialog do not live in the DOM: they are shown in
 * the floating toast (UI-CX03, REQ-CX02).
 */
function ensureDetailMessageNodes() {
  const dialog = els.detail;
  if (!dialog) return false;
  const body = dialog.querySelector(".book-detail__body");
  if (!body) return false;

  if (!els.detailError) {
    const node = document.createElement("p");
    node.className = "books-message books-message--error";
    node.setAttribute("role", "alert");
    node.hidden = true;
    body.insertBefore(node, body.firstChild);
    els.detailError = node;
    cleanups.push(() => node.remove());
  }

  return true;
}

/**
 * Creates (once) the compact notice of the library of the dialog
 * (UI-U03a, UI-U03b, D-U07): a container `book-detail__hint` with
 * `role="status"` that holds the badge «No está en tu biblioteca».
 *
 * The button «Añadir a biblioteca» (`#book-detail-add`) does not live
 * here anymore: it was moved to the header of the dialog
 * (`ensureDetailHeaderAddButton`, UI-CX02).
 *
 * `index.html` does not ship the notice: the view creates it once per
 * mount and removes it again on unmount.
 *
 * @returns {HTMLElement|null} The container of the notice.
 */
function ensureDetailHintNode() {
  if (els.detailHint) return els.detailHint;

  const dialog = els.detail;
  if (!dialog) return null;
  const body = dialog.querySelector(".book-detail__body");
  if (!body) return null;

  // A notice left by a previous mount is removed first, so the dialog
  // never shows two of them.
  const stale = dialog.querySelector(".book-detail__hint");
  if (stale) stale.remove();

  const hint = document.createElement("div");
  hint.className = "book-detail__hint";
  hint.setAttribute("role", "status");
  hint.hidden = true;

  const badge = document.createElement("span");
  badge.className = "book-detail__hint-badge";
  badge.textContent = DETAIL_NOT_IN_LIBRARY_MESSAGE;
  hint.appendChild(badge);

  body.insertBefore(hint, body.firstChild);

  els.detailHint = hint;
  cleanups.push(() => hint.remove());
  return hint;
}

/**
 * Creates (once) the button «Añadir a biblioteca» of the dialog: it
 * lives as the first child of `.book-detail__header`, next to the
 * title (UI-CX02, REQ-CX02).
 *
 * The button keeps the id `#book-detail-add` and the class of the
 * previous version, so the handler (`handleDetailAdd`) and the tests
 * are not affected: there is only one click listener and no duplicated
 * logic.
 *
 * @returns {HTMLButtonElement|null} The button of the header.
 */
function ensureDetailHeaderAddButton() {
  if (els.detailAdd) return els.detailAdd;

  const dialog = els.detail;
  if (!dialog) return null;
  const header = dialog.querySelector(".book-detail__header");
  if (!header) return null;

  // A button left by a previous mount is removed first, so the header
  // never shows two of them.
  const stale = header.querySelector("#book-detail-add");
  if (stale) stale.remove();

  const button = document.createElement("button");
  button.id = "book-detail-add";
  button.type = "button";
  button.className = "btn btn--secondary";
  button.textContent = DETAIL_ADD_LABEL;
  button.hidden = true;

  // The button of the dialog is refreshed with the state of the
  // section, like the buttons of the cards (REQ-SAS-03, UI-SAS-01).
  button.setAttribute(ADD_BUTTON_ATTRIBUTE, "");
  button.setAttribute(ADD_LABEL_ATTRIBUTE, DETAIL_ADD_LABEL);
  button.setAttribute(ADD_BUSY_ATTRIBUTE, "false");

  // First child of the header: the button accompanies the title
  // (UI-CX02).
  header.insertBefore(button, header.firstChild);

  els.detailAdd = button;
  cleanups.push(() => button.remove());
  return button;
}

/**
 * Label of the «Añadir a biblioteca» button of the dialog: it follows
 * the in-memory truth, so the dialog and the cards show the same state
 * for the same item (REQ-SAS-03, UI-SAS-01).
 * @returns {string}
 */
function detailAddLabel() {
  const button = els.detailAdd;
  const key = button ? (button.getAttribute(ADD_ITEM_KEY_ATTRIBUTE) ?? "") : "";
  const inLibrary = isInLibraryTruth(detail.source, key);
  return inLibrary ? IN_LIBRARY_LABEL : DETAIL_ADD_LABEL;
}

/**
 * Syncs the «Añadir a biblioteca» button of the dialog with the
 * in-memory truth before the first paint of the modal (REQ-SAS-03,
 * AC-SAS-03b).
 */
function syncModalAddButton() {
  const button = els.detailAdd;
  if (!button) return;
  button.setAttribute(ADD_ITEM_KEY_ATTRIBUTE, catalogItemKey(detail.source));
  button.disabled = false;
  setText(button, detailAddLabel());
}

/**
 * Shows or hides the compact notice of the library (UI-U03a, UI-U03b)
 * and the button «Añadir a biblioteca» of the header (UI-CX02).
 * Both are only offered when the book is not in the library yet.
 * @param {boolean} visible
 */
function setDetailHintVisible(visible) {
  const hint = els.detailHint;
  const button = els.detailAdd;
  if (button) {
    setVisible(button, visible);
    button.disabled = false;
    setText(button, detailAddLabel());
  }
  if (!hint) return;
  setVisible(hint, visible);
}

/**
 * Adds the book of the catalog to the library with the default status
 * `to_read` (UI-U03b, AC-U07).
 *
 * The flow is the one of the «Añadir» button of the catalog cards
 * (`addCatalogItemToLibrary`). The dialog continues as a book of the
 * library: the notice is hidden, the tracking controls are enabled and
 * the document is loaded.
 */
async function handleDetailAdd() {
  const button = els.detailAdd;
  const item = detail.source;
  if (!button || !isPlainObject(item) || detail.busy) return;

  // The token discards the answer of an add whose dialog was closed or
  // replaced meanwhile.
  const token = ++detail.token;

  button.disabled = true;
  setText(button, ADDING_LABEL);

  try {
    const docId = await addCatalogItemToLibrary(item);
    if (detail.token !== token) return;

    detail.docId = docId;
    detail.inLibrary = docId !== "";
    setDetailHintVisible(false);
    showDetailStatus(ADD_SUCCESS_MESSAGE, "success");
    setVisible(els.detailNotes, detail.inLibrary);
    updateDetailControls();

    if (detail.docId === "") return;

    // The notes of the book are now available (ALG-B08, AC-B39).
    void loadNotesForBook(detail.docId);
    subscribeDetail(detail.docId);

    try {
      const book = await getBook(detail.docId);
      if (detail.token !== token) return;
      if (isPlainObject(book)) {
        detail.book = book;
        renderDetailMetadata(book);
        renderDetailTracking(book);
      }
    } catch (error) {
      if (detail.token !== token) return;
      showDetailError(detailErrorMessage(error, DETAIL_LOAD_ERROR_MESSAGE));
    }
  } catch (error) {
    if (detail.token !== token) return;
    showDetailError(ADD_ERROR_MESSAGE);
    button.disabled = false;
    setText(button, DETAIL_ADD_LABEL);
  }
}

/**
 * Shows an error inside the dialog (es-ES) and in the floating toast
 * (UI-CX03, REQ-CX02): the feedback never moves the layout of the
 * page and the error is announced politely.
 * @param {string} message
 */
function showDetailError(message) {
  setMessage(els.detailError, message);
  const text = typeof message === "string" ? message : "";
  if (text === "") return;
  showToast({ message: text, kind: "error" });
}

/**
 * Shows a notice of the dialog in the floating toast (UI-CX03,
 * REQ-CX02): `success` for the confirmations of a write and `info`
 * for the neutral notices.
 * @param {string} message
 * @param {"success"|"info"} [kind="success"]
 */
function showDetailStatus(message, kind = "success") {
  const text = typeof message === "string" ? message : "";
  if (text === "") return;
  showToast({ message: text, kind });
}

/** Clears the error of the dialog. */
function clearDetailError() {
  setMessage(els.detailError, "");
}

/**
 * Spanish message of an error of the dialog (ALG-B06): the API errors
 * use their own message and the repository errors theirs.
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
function detailErrorMessage(error, fallback) {
  const code = errorCode(error);
  if (code !== "" && OPEN_LIBRARY_MESSAGES[code]) return OPEN_LIBRARY_MESSAGES[code];
  return repositoryMessage(error, fallback);
}

/**
 * Label of a genre in Spanish (UI-B11).
 * @param {unknown} value
 * @returns {string}
 */
function genreLabel(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (name === "") return "";
  const label = BOOK_GENRE_LABELS_ES[name];
  return typeof label === "string" ? label : name;
}

/**
 * Cover of the dialog (API-B07, AC-B05): the local `coverUrl` (the
 * external `https:` URL of REQ-CX04) has priority over the cover built
 * by `openLibraryCoverUrl` (D-CX03). A broken cover falls back to the
 * placeholder of the stylesheet (D-B06, UI-CX04).
 * @param {Record<string, unknown>} book
 */
function renderDetailCover(book) {
  const cover = els.detailCover;
  if (!cover) return;
  const source = isPlainObject(book) ? book : {};

  // The local field wins (D-CX03): `resolveCoverUrl` validates it and
  // returns `null` when it is not a valid `https:` URL.
  let url = resolveCoverUrl(source.coverUrl, null) ?? "";
  if (url === "") {
    const isbn = typeof source.isbn13 === "string" ? source.isbn13 : "";
    const fallback = openLibraryCoverUrl(null, isbn);
    url = typeof fallback === "string" ? fallback : "";
  }

  if (url === "") {
    cover.removeAttribute("src");
    cover.setAttribute("alt", "");
    cover.setAttribute("data-missing", "true");
    cover.classList.add(DETAIL_COVER_EMPTY_CLASS);
    setVisible(cover, false);
    return;
  }

  const title = typeof source.title === "string" ? source.title.trim() : "";
  cover.classList.remove(DETAIL_COVER_EMPTY_CLASS);
  cover.setAttribute("src", url);
  cover.setAttribute("alt", title === "" ? "Portada" : `Portada de ${title}`);
  cover.removeAttribute("data-missing");
  setVisible(cover, true);
}

/**
 * Live preview of the external cover URL (UI-CX05, REQ-CX04).
 *
 * The `src` is only written when the value is a valid `https:` URL
 * (ALG-CX03-R1..R3): an invalid value is never previewed and never
 * reaches the network (ALG-CX03-R4). A load error falls back to the
 * sealed placeholder `.detail-cover--empty` (UI-CX04).
 *
 * @param {string} value Value of the cover URL input.
 */
function renderDetailCoverPreview(value) {
  const preview = els.detailCoverPreview;
  if (!preview) return;

  const validation = validateCoverUrl(value);
  if (!validation.ok) {
    preview.removeAttribute("src");
    preview.setAttribute("alt", "");
    preview.classList.add(DETAIL_COVER_EMPTY_CLASS);
    return;
  }

  preview.classList.remove(DETAIL_COVER_EMPTY_CLASS);
  preview.setAttribute("src", validation.url.href);
  preview.setAttribute("alt", "Vista previa de la portada");
}

/**
 * Reads the external cover URL of the dialog (REQ-CX04, UI-CX05).
 *
 * The input arrives with T-CX-idx-02, so it can be missing: without it
 * the book keeps its stored cover.
 *
 * An empty field means "no external cover URL": the cover is simply not
 * part of the patch. A non-empty field is validated strictly: an invalid
 * URL is never persisted (ALG-CX03-R4).
 *
 * @returns {{ ok: true, url: string }|{ ok: false, reason: string }|null}
 *   `null` when the input does not exist or holds no value.
 */
function readDetailCoverUrl() {
  const input = els.detailCoverUrl;
  if (!input) return null;

  const value = controlValue(input).trim();
  if (value === "") return null;

  const validation = validateCoverUrl(value);
  if (!validation.ok) return { ok: false, reason: validation.reason };
  return { ok: true, url: validation.url.href };
}

/**
 * Fills the cover URL input of the dialog with the stored cover and
 * paints its preview (REQ-CX04, UI-CX05).
 *
 * The input is only filled when it is empty: a value typed by the user
 * is never discarded by a repaint of the dialog.
 *
 * @param {Record<string, unknown>} book
 */
function syncDetailCoverInput(book) {
  const input = els.detailCoverUrl;
  if (!input) return;

  const source = isPlainObject(book) ? book : {};
  const stored = typeof source.coverUrl === "string" ? source.coverUrl.trim() : "";

  if (controlValue(input).trim() === "" && stored !== "") {
    input.value = stored;
  }
  renderDetailCoverPreview(controlValue(input));
}

/**
 * Renders the catalog block of the dialog (UI-B06, AC-B04). Every field
 * is tolerant to missing data: the block is hidden instead of showing
 * `null`, `undefined` or a broken dash.
 * @param {Record<string, unknown>} book
 */
function renderDetailMetadata(book) {
  const source = isPlainObject(book) ? book : {};

  const title = typeof source.title === "string" ? source.title.trim() : "";
  setText(els.detailTitle, title === "" ? UNKNOWN_TITLE : title);

  const subtitle = typeof source.subtitle === "string" ? source.subtitle.trim() : "";
  setText(els.detailSubtitle, subtitle);
  setVisible(els.detailSubtitle, subtitle !== "");

  const authors = Array.isArray(source.authors)
    ? source.authors.filter((name) => typeof name === "string" && name.trim() !== "")
    : [];
  setText(els.detailAuthors, authors.join(", "));
  setVisible(els.detailAuthors, authors.length > 0);

  const publishYear =
    typeof source.publishYear === "number" && Number.isFinite(source.publishYear)
      ? String(source.publishYear)
      : "";
  setText(els.detailYear, publishYear);

  const publisher = typeof source.publisher === "string" ? source.publisher.trim() : "";
  setText(els.detailPublisher, publisher);

  const totalPages =
    typeof source.totalPages === "number" &&
    Number.isFinite(source.totalPages) &&
    source.totalPages > 0
      ? formatIntegerEs(source.totalPages)
      : "";
  setText(els.detailPages, totalPages);

  const language = typeof source.language === "string" ? source.language.trim() : "";
  setText(els.detailLanguage, language);

  // «ISBN-13: … · ISBN-10: …» (hidden when there is no ISBN).
  const isbn13 = typeof source.isbn13 === "string" ? source.isbn13.trim() : "";
  const isbn10 = typeof source.isbn10 === "string" ? source.isbn10.trim() : "";
  const isbnParts = [];
  if (isbn13 !== "") isbnParts.push(`ISBN-13: ${isbn13}`);
  if (isbn10 !== "") isbnParts.push(`ISBN-10: ${isbn10}`);
  setText(els.detailIsbn, isbnParts.join(" · "));
  setVisible(els.detailIsbn, isbnParts.length > 0);

  // «Saga {name} · Libro {n}» (hidden when there is no saga).
  const seriesName = typeof source.seriesName === "string" ? source.seriesName.trim() : "";
  const seriesIndex =
    typeof source.seriesIndex === "number" && Number.isFinite(source.seriesIndex)
      ? source.seriesIndex
      : null;
  const seriesParts = [];
  if (seriesName !== "") seriesParts.push(`Saga ${seriesName}`);
  if (seriesIndex !== null) seriesParts.push(`Libro ${seriesIndex}`);
  setText(els.detailSeries, seriesParts.join(" · "));
  setVisible(els.detailSeries, seriesParts.length > 0);

  const genres = Array.isArray(source.genres)
    ? source.genres.map((genre) => genreLabel(genre)).filter((genre) => genre !== "")
    : [];
  setText(els.detailGenres, genres.join(", "));
  setVisible(els.detailGenres, genres.length > 0);

  const description =
    typeof source.description === "string" ? source.description.trim() : "";
  setText(els.detailDescription, description);
  setVisible(els.detailDescription, description !== "");

  // «4,3 (1.205 valoraciones)» or «—» (AC-B04).
  const externalRating =
    typeof source.externalRating === "number" && Number.isFinite(source.externalRating)
      ? source.externalRating
      : null;
  const ratingsCount =
    typeof source.ratingsCount === "number" && Number.isFinite(source.ratingsCount)
      ? source.ratingsCount
      : null;
  let ratingText = EMPTY_VALUE;
  if (externalRating !== null) {
    ratingText =
      ratingsCount !== null && ratingsCount > 0
        ? `${formatExternalRating(externalRating)} (${formatIntegerEs(ratingsCount)} valoraciones)`
        : formatExternalRating(externalRating);
  }
  setText(els.detailExternalRating, ratingText);

  // «Ver en Open Library» (hidden when there is no `catalogUrl`).
  const catalogUrl = typeof source.catalogUrl === "string" ? source.catalogUrl.trim() : "";
  if (els.detailOlLink) {
    if (catalogUrl === "") {
      els.detailOlLink.removeAttribute("href");
      setVisible(els.detailOlLink, false);
    } else {
      els.detailOlLink.setAttribute("href", catalogUrl);
      setVisible(els.detailOlLink, true);
    }
  }

  renderDetailCover(source);
  syncDetailCoverInput(source);
}

/**
 * Date of a timestamp in the format of `<input type="date">`.
 * @param {unknown} value
 * @returns {string}
 */
function dateInputValue(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return toDateInputValue(value);
  if (typeof value === "number" && Number.isFinite(value)) {
    return toDateInputValue(new Date(value));
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? toDateInputValue(new Date(parsed)) : "";
  }
  if (isPlainObject(value)) {
    const millis =
      typeof value.toMillis === "function"
        ? value.toMillis()
        : typeof value.seconds === "number"
          ? value.seconds * 1000
          : Number.NaN;
    return Number.isFinite(millis) ? toDateInputValue(new Date(millis)) : "";
  }
  return "";
}

/**
 * Formats a date as `YYYY-MM-DD` (local time).
 * @param {Date} date
 * @returns {string}
 */
function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Renders the personal fields of the dialog (ALG-B04, AC-B16, AC-B17).
 * They are only repainted when there are no pending changes.
 * @param {Record<string, unknown>} source
 */
function renderDetailPersonal(source) {
  if (detail.dirty) return;

  const rating =
    typeof source.userRating === "number" && Number.isFinite(source.userRating)
      ? source.userRating
      : null;
  if (els.detailUserRating) {
    els.detailUserRating.value = rating === null ? "" : String(rating).replace(".", ",");
  }
  if (els.detailReview) {
    els.detailReview.value = typeof source.userReview === "string" ? source.userReview : "";
  }
  if (els.detailSpoilers) els.detailSpoilers.checked = source.hasSpoilers === true;
  const tags = Array.isArray(source.tags) ? source.tags : [];
  if (els.detailTags) els.detailTags.value = tags.join(", ");
  renderDetailSpoilerState();
}

/**
 * Renders the tracking block of the dialog (UI-B06, REQ-B06..B09).
 * @param {Record<string, unknown>} book
 */
function renderDetailTracking(book) {
  const source = isPlainObject(book) ? book : {};

  const status = typeof source.status === "string" ? source.status : "to_read";
  if (els.detailStatus) els.detailStatus.value = status;

  const favorite = source.isFavorite === true;
  if (els.detailFavorite) {
    els.detailFavorite.setAttribute("aria-pressed", favorite ? "true" : "false");
    const label = els.detailFavorite.querySelector('[data-book-role="favorite-label"]');
    if (label) setText(label, favorite ? DETAIL_UNFAVORITE_LABEL : DETAIL_FAVORITE_LABEL);
  }

  if (els.detailOwned) els.detailOwned.checked = source.owned === true;

  const format = typeof source.format === "string" ? source.format : "";
  if (els.detailFormat) els.detailFormat.value = format;

  const currentPage =
    typeof source.currentPage === "number" && Number.isFinite(source.currentPage)
      ? source.currentPage
      : 0;
  const totalPages =
    typeof source.totalPages === "number" && Number.isFinite(source.totalPages)
      ? source.totalPages
      : null;
  if (els.detailCurrentPage) els.detailCurrentPage.value = String(currentPage);
  if (els.detailTotalPages) {
    // The total pages come from the metadata: they are not editable here.
    els.detailTotalPages.value = totalPages === null ? "" : String(totalPages);
    els.detailTotalPages.readOnly = true;
  }

  // Progress (AC-B12): the bar is hidden when the total pages are unknown.
  const percent = computeProgressPercent(currentPage, totalPages);
  if (els.detailProgress) {
    setVisible(els.detailProgress, percent !== null);
    if (percent !== null) {
      els.detailProgress.setAttribute("aria-valuenow", String(percent));
    }
  }
  const fill = els.detailProgress
    ? els.detailProgress.querySelector('[data-book-role="progress-fill"]')
    : null;
  if (fill) fill.style.width = percent === null ? "0%" : `${percent}%`;
  const progressText = els.detailProgress
    ? els.detailProgress.querySelector('[data-book-role="progress-text"]')
    : null;
  if (progressText) setText(progressText, percent === null ? EMPTY_VALUE : `${percent} %`);

  // Rereads (AC-B19): the counter never goes above 999.
  const rereadCount =
    typeof source.rereadCount === "number" && Number.isFinite(source.rereadCount)
      ? source.rereadCount
      : 0;
  setText(els.detailRereadCount, `${formatIntegerEs(rereadCount)} relecturas`);

  if (els.detailStarted) {
    // The dates come from the transitions of ALG-B03: the repository
    // does not expose a writer for them.
    els.detailStarted.value = dateInputValue(source.startedAt);
    els.detailStarted.readOnly = true;
  }
  if (els.detailFinished) {
    els.detailFinished.value = dateInputValue(source.finishedAt);
    els.detailFinished.readOnly = true;
  }

  renderDetailPersonal(source);
  renderDetailCollections(source);
}

/**
 * Ids of the shelves that are checked in the dialog (UI-B09, AC-B23).
 *
 * The pending selection of the user wins over the stored document: a
 * repaint (a new shelf, a live update of the book) never discards the
 * changes that are not saved yet. When there is no pending selection,
 * the stored document is the source of truth.
 *
 * @param {Record<string, unknown>} source Document (or item) shown.
 * @returns {string[]}
 */
function detailSelectedCollectionIds(source) {
  if (Array.isArray(detail.collectionSelection)) {
    return detail.collectionSelection.slice();
  }
  const stored =
    isPlainObject(source) && Array.isArray(source.collectionIds)
      ? source.collectionIds
      : [];
  return stored
    .map((id) => String(id ?? "").trim())
    .filter((id) => id !== "");
}

/**
 * Renders the shelf checkboxes of the dialog (ALG-B09, DB-B03).
 * @param {Record<string, unknown>} book
 */
function renderDetailCollections(book) {
  const container = els.detailCollections;
  if (!container) return;
  const source = isPlainObject(book) ? book : {};
  const assigned = detailSelectedCollectionIds(source);

  clearNode(container);

  if (detail.collections.length === 0) {
    const note = document.createElement("p");
    note.className = "books-empty";
    note.textContent = DETAIL_NO_COLLECTIONS_MESSAGE;
    container.appendChild(note);
    return;
  }

  for (const collection of detail.collections) {
    if (!isPlainObject(collection)) continue;
    const id = typeof collection.id === "string" ? collection.id.trim() : "";
    if (id === "") continue;
    const name =
      typeof collection.name === "string" && collection.name.trim() !== ""
        ? collection.name.trim()
        : id;

    const label = document.createElement("label");
    label.className = "books-checkbox";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "collectionIds";
    input.value = id;
    input.checked = assigned.includes(id);

    const text = document.createElement("span");
    text.textContent = name;

    label.appendChild(input);
    label.appendChild(text);
    container.appendChild(label);
  }
}

/**
 * Shows the review behind the spoiler warning (AC-B17).
 */
function renderDetailSpoilerState() {
  const hasSpoilers = els.detailSpoilers ? els.detailSpoilers.checked === true : false;
  const revealed = detail.spoilerRevealed;
  setVisible(els.detailSpoilerWarning, hasSpoilers && !revealed);
  if (els.detailReview) els.detailReview.hidden = hasSpoilers && !revealed;
}

/**
 * Enables or disables the controls of the dialog (UI-B06).
 */
function updateDetailControls() {
  const editable = detail.inLibrary && !detail.busy;
  const controls = [
    els.detailStatus,
    els.detailFavorite,
    els.detailOwned,
    els.detailFormat,
    els.detailCurrentPage,
    els.detailPageApply,
    els.detailRereadInc,
    els.detailSave,
    els.detailRefresh,
    els.detailDelete,
  ];
  for (const control of controls) {
    if (control) control.disabled = !editable;
  }
  if (els.detailCollections) {
    const boxes = els.detailCollections.querySelectorAll('input[type="checkbox"]');
    for (const box of boxes) box.disabled = !editable;
  }
  updateNotesControls();
}

/**
 * Marks the dialog as busy while a write is in flight (`aria-busy`).
 * @param {boolean} busy
 */
function setDetailBusy(busy) {
  detail.busy = busy === true;
  const dialog = els.detail;
  if (dialog) {
    if (detail.busy) dialog.setAttribute("aria-busy", "true");
    else dialog.removeAttribute("aria-busy");
  }
  updateDetailControls();
}

/**
 * Marks the personal fields as changed (AC-B35).
 */
function markDetailDirty() {
  detail.dirty = true;
  setVisible(els.detailDirtyWarning, true);
}

/**
 * Hides the warning of pending changes (AC-B35).
 */
function clearDetailDirty() {
  detail.dirty = false;
  setVisible(els.detailDirtyWarning, false);
}

/**
 * Runs an immediate write of the dialog (ALG-B12): the dialog is busy
 * while it lasts and the error is shown in Spanish.
 * @param {() => Promise<unknown>} action
 * @param {string} [successMessage]
 * @returns {Promise<boolean>} `true` when the write succeeded.
 */
async function runDetailWrite(action, successMessage) {
  if (detail.busy) return false;
  setDetailBusy(true);
  try {
    await action();
    clearDetailError();
    if (successMessage) showDetailStatus(successMessage, "success");
    return true;
  } catch (error) {
    showDetailError(detailErrorMessage(error, DETAIL_WRITE_ERROR_MESSAGE));
    return false;
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Saves the document of the dialog in the local snapshot.
 * @param {Record<string, unknown>} patch
 */
function patchDetailBook(patch) {
  if (detail.docId === "") return;
  detail.book = { ...(detail.book ?? {}), ...patch };
  patchLibraryBook(detail.docId, patch);
}

/**
 * Changes the status of the book (immediate write, AC-B13).
 */
async function handleDetailStatusChange() {
  const docId = detail.docId;
  if (docId === "") return;
  const status = controlValue(els.detailStatus);
  if (status === "") return;

  const ok = await runDetailWrite(async () => {
    await setBookStatus(docId, status);
  });
  if (!ok) return;

  // The patch of ALG-B03 is applied locally: the page, the progress and
  // the dates are up to date without waiting for the subscription
  // (AC-B13).
  if (!isPlainObject(detail.book)) return;
  try {
    const patch = planStatusChange(detail.book, status, Date.now());
    patchDetailBook(patch);
    renderDetailTracking(detail.book);
  } catch (error) {
    // The subscription repaints the dialog with the stored document.
  }
}

/**
 * Marks the book as owned (immediate write, AC-B15).
 */
async function handleDetailOwnedChange() {
  const docId = detail.docId;
  if (docId === "") return;
  const owned = els.detailOwned ? els.detailOwned.checked === true : false;

  await runDetailWrite(async () => {
    await setOwned(docId, owned);
  });
}

/**
 * Changes the format of the book (immediate write, AC-B15).
 */
async function handleDetailFormatChange() {
  const docId = detail.docId;
  if (docId === "") return;
  const format = controlValue(els.detailFormat);

  await runDetailWrite(async () => {
    await setFormat(docId, format === "" ? null : format);
  });
}

/**
 * Toggles the favorite flag of the book (immediate write, AC-B18).
 */
async function handleDetailFavoriteToggle() {
  const docId = detail.docId;
  if (docId === "") return;
  const current = els.detailFavorite
    ? els.detailFavorite.getAttribute("aria-pressed") === "true"
    : false;
  const next = !current;

  await runDetailWrite(async () => {
    await setFavorite(docId, next);
  });
}

/**
 * Saves the current page of the book (immediate write, AC-B12, AC-B14).
 */
async function handleDetailPageApply() {
  const docId = detail.docId;
  if (docId === "") return;

  const raw = controlValue(els.detailCurrentPage).trim();
  const totalPages =
    detail.book && typeof detail.book.totalPages === "number"
      ? detail.book.totalPages
      : null;

  // The validation is local (ALG-B04): only an invalid or out-of-range
  // page shows an error. An empty field means «no page» (null) and it
  // clears the current page.
  let page;
  try {
    page = parsePageNumber(raw, totalPages);
  } catch (error) {
    showDetailError(detailErrorMessage(error, CURRENT_PAGE_ERROR_MESSAGE));
    return;
  }

  const currentPage = page ?? 0;

  const ok = await runDetailWrite(async () => {
    await applyPage(docId, currentPage);
  }, DETAIL_PAGE_SUCCESS_MESSAGE);

  if (!ok) return;

  const percent = computeProgressPercent(currentPage, totalPages);
  patchDetailBook({ currentPage, progressPercent: percent });
  if (els.detailCurrentPage) els.detailCurrentPage.value = String(currentPage);
  if (els.detailProgress) {
    setVisible(els.detailProgress, percent !== null);
    if (percent !== null) {
      els.detailProgress.setAttribute("aria-valuenow", String(percent));
    }
  }
  const fill = els.detailProgress
    ? els.detailProgress.querySelector('[data-book-role="progress-fill"]')
    : null;
  if (fill) fill.style.width = percent === null ? "0%" : `${percent}%`;
  const progressText = els.detailProgress
    ? els.detailProgress.querySelector('[data-book-role="progress-text"]')
    : null;
  if (progressText) {
    setText(progressText, percent === null ? EMPTY_VALUE : `${percent} %`);
  }
}

/**
 * Adds one reread to the book (immediate write, AC-B19).
 */
async function handleDetailRereadInc() {
  const docId = detail.docId;
  if (docId === "") return;

  const ok = await runDetailWrite(async () => {
    await incrementReread(docId);
  });
  if (!ok) return;

  const current =
    detail.book && typeof detail.book.rereadCount === "number"
      ? detail.book.rereadCount
      : 0;
  // The cap of 999 lives in the planner of ALG-B03.
  const next = Math.min(current + 1, 999);
  patchDetailBook({ rereadCount: next });
  setText(els.detailRereadCount, `${formatIntegerEs(next)} relecturas`);
}

/**
 * Saves the shelves of the book (immediate write, ALG-B09).
 */
async function handleDetailCollectionsChange() {
  const docId = detail.docId;
  if (docId === "") return;
  const container = els.detailCollections;
  if (!container) return;

  const boxes = container.querySelectorAll('input[type="checkbox"]');
  const ids = [];
  for (const box of boxes) {
    if (box.checked) ids.push(String(box.value));
  }

  // The selection of the user is pending until the write succeeds: a
  // repaint of the selector keeps it (UI-B09, AC-B23).
  detail.collectionSelection = ids.slice();

  const ok = await runDetailWrite(async () => {
    await setCollections(docId, ids);
  });
  if (!ok) return;
  patchDetailBook({ collectionIds: ids });
  // The stored document is in sync again: the selector follows it.
  detail.collectionSelection = null;
}

/**
 * Saves the rating, the review, the tags and the spoiler flag (the only
 * changes that need «Guardar», AC-B35).
 */
async function handleDetailSave() {
  const docId = detail.docId;
  if (docId === "") return;

  // External cover URL (REQ-CX04, UI-CX05, ALG-CX03): the value is
  // validated before anything is written. An invalid URL is never
  // persisted (ALG-CX03-R4) and the reason is shown in the toast.
  const cover = readDetailCoverUrl();
  if (cover !== null && !cover.ok) {
    showToast({ message: cover.reason, kind: "error" });
    return;
  }

  let rating = null;
  try {
    rating = parseUserRating(controlValue(els.detailUserRating));
  } catch (error) {
    showDetailError(detailErrorMessage(error, USER_RATING_ERROR_MESSAGE));
    return;
  }

  const review = els.detailReview ? String(els.detailReview.value ?? "") : "";
  const tags = els.detailTags ? String(els.detailTags.value ?? "") : "";
  const spoilers = els.detailSpoilers ? els.detailSpoilers.checked === true : false;

  /** @type {Record<string, unknown>} */
  const patch = {
    userRating: rating,
    userReview: review,
    tags,
    hasSpoilers: spoilers,
  };

  // The cover URL only travels when the input exists (it arrives with
  // T-CX-idx-02) and holds a valid value.
  if (cover !== null) {
    patch.coverUrl = cover.url;
  }

  const ok = await runDetailWrite(async () => {
    await updatePersonal(docId, patch);
  }, DETAIL_SAVE_SUCCESS_MESSAGE);

  if (!ok) return;

  clearDetailDirty();
  detail.spoilerRevealed = false;
  patchDetailBook(patch);
  if (cover !== null) renderDetailCover(detail.book ?? {});
  renderDetailSpoilerState();
}

/**
 * Refreshes the metadata of the book (ALG-B06, AC-B32): «Actualizar
 * datos» forces exactly one request and updates `metadataCachedAt`.
 */
async function handleDetailRefresh() {
  const docId = detail.docId;
  if (docId === "") return;
  if (detail.busy) return;

  // A manual book has no external source: there is nothing to refresh
  // and the success notice would lie (AC-B32, ALG-B06).
  const source = isPlainObject(detail.book) ? detail.book : {};
  const hasExternalSource =
    (typeof source.openLibraryKey === "string" && source.openLibraryKey.trim() !== "") ||
    (typeof source.googleBooksId === "string" && source.googleBooksId.trim() !== "");
  if (source.source === "manual" || !hasExternalSource) {
    clearDetailError();
    showDetailStatus(DETAIL_MANUAL_REFRESH_MESSAGE, "info");
    return;
  }

  setDetailBusy(true);
  try {
    const result = await ensureDetailCached(docId, { force: true });
    if (!result || !isPlainObject(result.book)) {
      // Nothing came back: the success notice would lie (AC-B32).
      showDetailError(DETAIL_REFRESH_ERROR_MESSAGE);
      return;
    }
    detail.book = result.book;
    renderDetailMetadata(result.book);
    renderDetailTracking(result.book);
    clearDetailError();
    showDetailStatus(DETAIL_REFRESH_SUCCESS_MESSAGE, "success");
  } catch (error) {
    showDetailError(detailErrorMessage(error, DETAIL_REFRESH_ERROR_MESSAGE));
  } finally {
    setDetailBusy(false);
  }
}

/**
 * Deletes the book after the es-ES confirmation (AC-B35).
 */
async function handleDetailDelete() {
  const docId = detail.docId;
  if (docId === "") return;

  const confirmed = window.confirm(DETAIL_DELETE_CONFIRM_MESSAGE);
  if (!confirmed) return;

  const ok = await runDetailWrite(async () => {
    await deleteBook(docId);
  });
  if (!ok) return;

  // The focus goes back to the trigger before the card disappears
  // (AC-B34): once the card is removed the trigger is not connected.
  const trigger = detail.trigger;
  if (trigger && typeof trigger.focus === "function") trigger.focus();

  // The card disappears from the library at once (the subscription
  // updates the list too).
  removeLibraryBook(docId);
  // The notes of the book are deleted with it (NFR-B06): the cache of
  // the session must not keep them (AC-B39).
  notesCache.delete(docId);
  showDetailStatus(DETAIL_DELETE_SUCCESS_MESSAGE, "success");
  closeBookDetail();
}

/**
 * Marks the personal fields as changed (AC-B35).
 */
function handleDetailPersonalInput() {
  markDetailDirty();
  renderDetailSpoilerState();
}

/**
 * Reveals the review hidden behind the spoiler warning (AC-B17).
 */
function handleDetailSpoilerReveal() {
  detail.spoilerRevealed = true;
  renderDetailSpoilerState();
  if (els.detailReview && typeof els.detailReview.focus === "function") {
    els.detailReview.focus();
  }
}

/**
 * Loads the shelves of the user for the dialog (ALG-B09).
 * @returns {Promise<void>}
 */
async function loadDetailCollections() {
  // The token discards the answers of the loads that have been
  // superseded: a stale read never paints the selector (T-B11).
  const token = ++detail.collectionsToken;

  try {
    const collections = await listCollections();
    if (token !== detail.collectionsToken) return;
    detail.collections = Array.isArray(collections) ? collections : [];
  } catch (error) {
    if (token !== detail.collectionsToken) return;
    detail.collections = [];
  }
  // The selector is repainted even when the book is not loaded yet: a
  // shelf created while the dialog is open shows up at once (T-B11).
  // The document of the dialog (or the item that opened it) is the
  // source of the checked shelves: the repaint never resets a pending
  // multi-assignment of the user (UI-B09, AC-B23).
  renderDetailCollections(detail.book ?? detail.source ?? {});
}

/**
 * Subscribes to the book of the dialog so the external changes are
 * reflected (ALG-B12).
 * @param {string} docId
 */
function subscribeDetail(docId) {
  if (detailUnsubscribe) {
    detailUnsubscribe();
    detailUnsubscribe = null;
  }
  try {
    detailUnsubscribe = subscribeBook(
      docId,
      (book) => {
        if (!isPlainObject(book)) return;
        detail.book = book;
        renderDetailMetadata(book);
        renderDetailTracking(book);
      },
      (error) => {
        showDetailError(detailErrorMessage(error, DETAIL_LOAD_ERROR_MESSAGE));
      }
    );
  } catch (error) {
    showDetailError(detailErrorMessage(error, DETAIL_LOAD_ERROR_MESSAGE));
  }
}

/**
 * Moves the initial focus to the title of the dialog (AC-B34).
 */
function focusDetailTitle() {
  const title = els.detailTitle;
  if (!title) return;
  if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1");
  if (typeof title.focus === "function") title.focus();
}

/**
 * Awaits the snapshot of the library with the existing barrier
 * (`ensureLibrarySnapshot`, bounded by `LIBRARY_READY_TIMEOUT_MS`).
 *
 * A failure never reaches the user: the detail falls back to the
 * catalog without any visible error (REQ-CSM-2 C-2, NFR-CSM-2).
 * @returns {Promise<Array<Record<string, unknown>>|null>}
 */
async function awaitLibrarySnapshot() {
  try {
    const snapshot = await ensureLibrarySnapshot();
    return Array.isArray(snapshot) ? snapshot : null;
  } catch (error) {
    // The barrier failed: the catalog detail is shown instead (the
    // failure is never visible for the user).
    return null;
  }
}

/**
 * Opens the detail dialog of a book (UI-B06, AC-B04, AC-B34).
 * @param {Record<string, unknown>} item
 * @param {"catalog"|"library"} mode
 * @param {HTMLElement|null} trigger
 * @returns {Promise<void>}
 */
async function openBookDetail(item, mode, trigger) {
  const dialog = els.detail;
  if (!dialog) return;

  const source = isPlainObject(item) ? item : {};
  const libraryMode = mode === "library";
  // Monotonic guard of the opening: a detail opened (or closed) while
  // the barrier waits invalidates the pending wait (REQ-CSM-2).
  const openToken = ++detailOpenToken;

  // Library entry of the item (tabla R1a): in the library the card IS
  // the document; in the catalog it is the duplicate of the snapshot.
  const resolver = createLibraryEntryResolver(source, mode);
  const merged = mergeCatalogWithLibraryItem(source, resolver);
  let docId = merged.libraryItem ? merged.libraryItem.docId : "";

  detail = {
    ...createDetailState(),
    docId,
    inLibrary: docId !== "",
    trigger: trigger ?? null,
    // The item is kept while the document is not loaded: the shelves of
    // the book are not lost in the first paint (UI-B09, AC-B23).
    source,
  };

  ensureDetailMessageNodes();
  ensureDetailHintNode();
  ensureDetailHeaderAddButton();
  // The button of the dialog is synced with the in-memory truth
  // before the first paint of the modal (REQ-SAS-03, AC-SAS-03b).
  syncModalAddButton();
  clearDetailError();
  clearDetailDirty();

  // The notes block starts empty and is loaded lazily (ALG-B08, AC-B39).
  resetNotesBlock();

  // The card already holds the metadata: the dialog paints at once.
  setText(els.detailTitle, DETAIL_LOADING_TITLE);
  renderDetailMetadata(source);
  renderDetailTracking(source);
  renderDetailCollections(source);
  updateDetailControls();

  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch (error) {
      // Browser without modal dialog support: it opens anyway.
      dialog.setAttribute("open", "");
    }
  }

  // The initial focus goes to the title (AC-B34).
  focusDetailTitle();

  // The compact notice is only offered when the book is not in the
  // library yet (UI-U03a, UI-U03b): the button adds it with the
  // default status of the module.
  setDetailHintVisible(docId === "");

  if (!libraryMode && docId === "") {
    // The barrier of the library index (R2a): the snapshot may still be
    // in flight when the detail is opened from the search. The wait is
    // bounded by `LIBRARY_READY_TIMEOUT_MS` and, on timeout or when
    // the book is not in the library, the detail falls back to the
    // catalog without any visible error (REQ-CSM-2 C-2). The library
    // mode never waits: same docId, same data, zero new requests.
    const snapshot = await awaitLibrarySnapshot();
    if (openToken !== detailOpenToken) return;
    if (snapshot) {
      const entry = findDuplicateBook(snapshot, source);
      const resolvedId = bookIdOf(entry ?? {});
      if (resolvedId !== "") {
        // The book is in the library: the personal data replaces the
        // raw data of the catalog (REQ-CSM-2, AC-CSM-4).
        docId = resolvedId;
        detail.docId = docId;
        detail.inLibrary = true;
        setDetailHintVisible(false);
        renderDetailMetadata(entry);
        renderDetailTracking(entry);
        updateDetailControls();
        syncModalAddButton();
      }
    }
  }

  if (docId === "") {
    await loadDetailCollections();
    return;
  }

  const token = ++detail.token;

  // The notes are loaded lazily: the subcollection is only queried when
  // the detail of a book opens (ALG-B08, AC-B39).
  void loadNotesForBook(docId);

  // The live subscription keeps the dialog up to date (ALG-B12).
  subscribeDetail(docId);

  try {
    const book = await getBook(docId);
    if (detail.token !== token) return;
    if (isPlainObject(book)) {
      detail.book = book;
      renderDetailMetadata(book);
      renderDetailTracking(book);
    }
  } catch (error) {
    if (detail.token !== token) return;
    showDetailError(detailErrorMessage(error, DETAIL_LOAD_ERROR_MESSAGE));
  }

  await loadDetailCollections();
  if (detail.token !== token) return;

  // The metadata cache decides if the network is used (ALG-B06): a
  // complete or fresh document never triggers a request (AC-B32).
  try {
    const result = await ensureDetailCached(docId);
    if (detail.token !== token) return;
    if (result && isPlainObject(result.book)) {
      detail.book = result.book;
      renderDetailMetadata(result.book);
    }
  } catch (error) {
    if (detail.token !== token) return;
    // A 404 or a network error keeps the data of the document and shows
    // the Spanish notice (ALG-B06, AC-B04).
    showDetailError(detailErrorMessage(error, DETAIL_REFRESH_ERROR_MESSAGE));
  }
}

/**
 * Closes the dialog.
 */
function closeBookDetail() {
  const dialog = els.detail;
  if (dialog && dialog.open) dialog.close();
}

/**
 * When the dialog closes: the pending changes are discarded and the
 * focus returns to the element that opened it (AC-B34, AC-B35).
 */
function onDetailClosed() {
  // A pending wait for the library snapshot is invalidated: the dialog
  // is closed and no personal data can be painted (REQ-CSM-2).
  detailOpenToken += 1;
  if (detailUnsubscribe) {
    detailUnsubscribe();
    detailUnsubscribe = null;
  }
  const trigger = detail.trigger;
  const wasDirty = detail.dirty;
  detail = createDetailState();
  clearDetailError();
  clearDetailDirty();
  // The compact notice only belongs to a book that is not in the
  // library yet (UI-U03a).
  setDetailHintVisible(false);
  // The notes of the closed book are released; the cache of the session
  // survives so reopening the same book issues no query (AC-B39).
  resetNotesBlock();
  if (wasDirty) showDetailStatus(DETAIL_DISCARD_MESSAGE, "info");
  if (trigger && trigger.isConnected && typeof trigger.focus === "function") {
    trigger.focus();
  }
}

/**
 * Wires the dialog of the book (UI-B06). Every listener is removed by
 * `unmountBooks`.
 */
function setupDetailDialog() {
  ensureDetailMessageNodes();
  ensureDetailHintNode();
  ensureDetailHeaderAddButton();

  // The button of the header adds the book with the default status of
  // the module (UI-CX02, UI-U03b, AC-U07).
  if (els.detailAdd) {
    on(els.detailAdd, "click", () => {
      void handleDetailAdd();
    });
  }

  if (els.detail) {
    on(els.detail, "close", onDetailClosed);
  }
  if (els.detailClose) {
    on(els.detailClose, "click", () => closeBookDetail());
  }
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
  if (els.detailOwned) {
    on(els.detailOwned, "change", () => {
      void handleDetailOwnedChange();
    });
  }
  if (els.detailFormat) {
    on(els.detailFormat, "change", () => {
      void handleDetailFormatChange();
    });
  }
  if (els.detailPageApply) {
    on(els.detailPageApply, "click", () => {
      void handleDetailPageApply();
    });
  }
  if (els.detailRereadInc) {
    on(els.detailRereadInc, "click", () => {
      void handleDetailRereadInc();
    });
  }
  if (els.detailCollections) {
    on(els.detailCollections, "change", () => {
      void handleDetailCollectionsChange();
    });
  }
  if (els.detailUserRating) {
    on(els.detailUserRating, "input", handleDetailPersonalInput);
  }
  if (els.detailReview) {
    on(els.detailReview, "input", handleDetailPersonalInput);
  }
  if (els.detailTags) {
    on(els.detailTags, "input", handleDetailPersonalInput);
  }
  if (els.detailSpoilers) {
    on(els.detailSpoilers, "change", handleDetailPersonalInput);
  }
  if (els.detailSpoilerReveal) {
    on(els.detailSpoilerReveal, "click", handleDetailSpoilerReveal);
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
  if (els.detailDelete) {
    on(els.detailDelete, "click", () => {
      void handleDetailDelete();
    });
  }
  if (els.detailCover) {
    on(els.detailCover, "error", () => {
      const cover = els.detailCover;
      if (!cover) return;
      cover.removeAttribute("src");
      cover.setAttribute("data-missing", "true");
      cover.setAttribute("alt", "");
      cover.classList.add(DETAIL_COVER_EMPTY_CLASS);
      setVisible(cover, false);
    });
  }
  // The external cover URL (REQ-CX04, UI-CX05): the preview follows
  // the input and never shows an invalid URL (ALG-CX03-R4).
  if (els.detailCoverUrl) {
    on(els.detailCoverUrl, "input", () => {
      renderDetailCoverPreview(controlValue(els.detailCoverUrl));
    });
  }
  if (els.detailCoverPreview) {
    on(els.detailCoverPreview, "error", () => {
      const preview = els.detailCoverPreview;
      if (!preview) return;
      preview.removeAttribute("src");
      preview.classList.add(DETAIL_COVER_EMPTY_CLASS);
    });
  }

  setupNotesBlock();
}

/* ------------------------------------------------------------------ */
/* Notes and quotes (UI-B07, UI-B08, ALG-B08, DB-B02, T-B10)           */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the retry button of a failed notes load. It has no id:
 * the stable ids of `index.html` are never invented here.
 *
 * A button left by a previous mount is removed first, so the block
 * never shows two retry buttons.
 *
 * @returns {HTMLElement|null}
 */
function ensureNotesRetryButton() {
  if (els.detailNotesRetry) return els.detailNotesRetry;

  const anchor = els.detailNotesError;
  if (!anchor || !anchor.parentNode) return null;

  const section = els.detailNotes;
  const stale = section
    ? section.querySelector('[data-book-role="notes-retry"]')
    : null;
  if (stale) stale.remove();

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--secondary";
  button.setAttribute("data-book-role", "notes-retry");
  button.textContent = NOTES_RETRY_LABEL;
  button.hidden = true;

  anchor.parentNode.insertBefore(button, anchor.nextSibling);
  els.detailNotesRetry = button;
  cleanups.push(() => button.remove());
  return button;
}

/**
 * Removes the listeners of the rendered rows and empties the list.
 */
function clearNoteRows() {
  while (noteRowCleanups.length > 0) {
    const cleanup = noteRowCleanups.pop();
    try {
      cleanup();
    } catch (error) {
      // A failing cleanup never blocks the rest.
    }
  }
  clearNode(els.detailNotesList);
}

/**
 * Registers a listener of a note row (removed when the list is
 * repainted).
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 */
function onNoteRow(target, type, handler) {
  if (!target) return;
  target.addEventListener(type, handler);
  noteRowCleanups.push(() => target.removeEventListener(type, handler));
}

/**
 * Notes that match the active filter (ALG-B08): the filter of the UI is
 * local and never queries Firestore.
 * @returns {Array<Record<string, unknown>>}
 */
function filteredNotes() {
  const list = Array.isArray(notesState.list) ? notesState.list : [];
  if (notesState.filter === NOTES_FILTER_FAVORITES) {
    return list.filter((note) => isPlainObject(note) && note.isFavorite === true);
  }
  return list.slice();
}

/**
 * Counter of the block: «5 notas» / «1 nota» (UI-B07).
 * @param {number} count
 * @returns {string}
 */
function notesCountText(count) {
  const total = typeof count === "number" && Number.isFinite(count) ? count : 0;
  return `${formatIntegerEs(total)} ${total === 1 ? "nota" : "notas"}`;
}

/**
 * Page label of a note: «p. 42» or «Sin página» (UI-B08, AC-B22).
 * @param {unknown} value
 * @returns {string}
 */
function notePageLabel(value) {
  const page =
    typeof value === "number" && Number.isFinite(value) && value >= 1
      ? Math.trunc(value)
      : null;
  if (page === null) return NOTES_NO_PAGE_LABEL;
  return `p. ${formatIntegerEs(page)}`;
}

/**
 * Firestore id of a note.
 * @param {Record<string, unknown>} note
 * @returns {string}
 */
function noteIdOf(note) {
  const source = isPlainObject(note) ? note : {};
  for (const key of ["id", "noteId"]) {
    const value = source[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

/**
 * Builds the row of a note or quote (UI-B08).
 * @param {Record<string, unknown>} note
 * @returns {HTMLElement|null}
 */
function createNoteRow(note) {
  const root = cloneTemplate("book-note-row-template");
  if (!root) return null;

  const source = isPlainObject(note) ? note : {};
  const noteId = noteIdOf(source);
  if (noteId === "") return null;

  const row = findRole(root, "note") || root;
  // Every instance gets its own ids (`note-row-favorite-<noteId>`).
  uniquifyIds(root, noteId.replace(/[^A-Za-z0-9_-]+/g, "-"));

  const pageElement = findRole(root, "page");
  const chapterElement = findRole(root, "chapter");
  const quoteElement = findRole(root, "quote");
  const commentElement = findRole(root, "comment");
  const favoriteElement = findRole(root, "favorite");
  const deleteElement = findRole(root, "delete");

  const chapter = typeof source.chapter === "string" ? source.chapter.trim() : "";
  const quote = typeof source.quote === "string" ? source.quote.trim() : "";
  const comment = typeof source.comment === "string" ? source.comment.trim() : "";
  const favorite = source.isFavorite === true;

  if (pageElement) setText(pageElement, notePageLabel(source.pageNumber));
  if (chapterElement) {
    setText(chapterElement, chapter);
    setVisible(chapterElement, chapter !== "");
  }
  if (quoteElement) {
    setText(quoteElement, quote);
    setVisible(quoteElement, quote !== "");
  }
  if (commentElement) {
    setText(commentElement, comment);
    setVisible(commentElement, comment !== "");
  }

  if (favoriteElement) {
    favoriteElement.setAttribute("aria-pressed", favorite ? "true" : "false");
    favoriteElement.setAttribute(
      "aria-label",
      favorite ? NOTE_UNFAVORITE_LABEL : NOTE_FAVORITE_LABEL
    );
    onNoteRow(favoriteElement, "click", () => {
      void handleNoteFavoriteToggle(noteId, favoriteElement);
    });
  }

  if (deleteElement) {
    onNoteRow(deleteElement, "click", () => {
      void handleNoteDelete(noteId, deleteElement);
    });
  }

  return row;
}

/**
 * Remembers a pending error of the block (UI-B07).
 * @param {string} message
 * @param {string} kind `NOTES_ERROR_LOAD` or `NOTES_ERROR_ACTION`.
 */
function setNotesError(message, kind) {
  const text = typeof message === "string" ? message.trim() : "";
  notesState.error = text;
  notesState.errorKind = text === "" ? "" : kind;
}

/**
 * Enables or disables the controls of the notes block (UI-B07).
 */
function updateNotesControls() {
  const editable = detail.inLibrary && !notesState.busy;
  const controls = [
    els.detailNotesFilter,
    els.detailNotePage,
    els.detailNoteChapter,
    els.detailNoteQuote,
    els.detailNoteComment,
    els.detailNoteSubmit,
  ];
  for (const control of controls) {
    if (control) control.disabled = !editable;
  }
}

/**
 * Paints the counter, the list and the states of the block
 * (UI-B07, UI-B08, AC-B21).
 */
function renderNotesList() {
  const visible = filteredNotes();
  const total = Array.isArray(notesState.list) ? notesState.list.length : 0;

  clearNoteRows();
  for (const note of visible) {
    const row = createNoteRow(note);
    if (row && els.detailNotesList) els.detailNotesList.appendChild(row);
  }

  setText(
    els.detailNotesCount,
    notesState.loading ? NOTES_LOADING_MESSAGE : notesCountText(total)
  );

  const hasError = notesState.error !== "";
  setMessage(els.detailNotesError, notesState.error);
  if (els.detailNotesRetry) {
    setVisible(els.detailNotesRetry, hasError && notesState.errorKind === NOTES_ERROR_LOAD);
  }

  const empty = !hasError && !notesState.loading && visible.length === 0;
  setText(els.detailNotesEmpty, NOTES_EMPTY_MESSAGE);
  setText(els.detailNotesFilterEmpty, NOTES_FILTER_EMPTY_MESSAGE);
  setVisible(
    els.detailNotesEmpty,
    empty && notesState.filter !== NOTES_FILTER_FAVORITES
  );
  setVisible(
    els.detailNotesFilterEmpty,
    empty && notesState.filter === NOTES_FILTER_FAVORITES
  );

  setVisible(els.detailNotes, detail.inLibrary);
  updateNotesControls();
}

/**
 * Replaces a note of the cache of the session (AC-B39).
 * @param {string} noteId
 * @param {Record<string, unknown>} patch
 */
function patchCachedNote(noteId, patch) {
  if (noteId === "") return;
  const cached = notesCache.get(notesState.bookId);
  if (!Array.isArray(cached)) return;
  const next = cached.map((note) =>
    noteIdOf(note) === noteId ? { ...note, ...patch } : note
  );
  notesCache.set(notesState.bookId, next);
  notesState.list = next;
}

/**
 * Removes a note of the cache of the session (AC-B21).
 * @param {string} noteId
 */
function removeCachedNote(noteId) {
  if (noteId === "") return;
  const cached = notesCache.get(notesState.bookId);
  if (!Array.isArray(cached)) return;
  const next = cached.filter((note) => noteIdOf(note) !== noteId);
  notesCache.set(notesState.bookId, next);
  notesState.list = next;
}

/**
 * Adds a note to the cache of the session (AC-B20).
 *
 * The cache is only written when the notes of the book were already
 * loaded: a note saved after a failed load never replaces the unknown
 * state of the subcollection, so reopening the book queries it again
 * (AC-B39).
 *
 * @param {Record<string, unknown>} note
 */
function addCachedNote(note) {
  const bookId = notesState.bookId;
  if (bookId === "") return;
  const cached = notesCache.get(bookId);
  const next = Array.isArray(cached) ? cached.slice() : [];
  next.push(note);
  if (Array.isArray(cached)) {
    notesCache.set(bookId, next);
  }
  notesState.list = next;
}

/**
 * Loads the notes of a book lazily (ALG-B08, AC-B39).
 *
 * The subcollection is only queried when the detail dialog opens: the
 * rendering of the library never issues a notes query. The result of
 * the session is reused when the same book is opened again.
 *
 * @param {string} bookId
 * @param {{ force?: boolean }} [options] `force` ignores the cache.
 * @returns {Promise<void>}
 */
async function loadNotesForBook(bookId, options = {}) {
  if (bookId === "") return;
  const force = options.force === true;

  const cached = notesCache.get(bookId);
  if (!force && Array.isArray(cached)) {
    notesState.bookId = bookId;
    notesState.list = cached;
    notesState.loading = false;
    setNotesError("", NOTES_ERROR_LOAD);
    renderNotesList();
    return;
  }

  const token = ++notesToken;
  notesState.bookId = bookId;
  notesState.loading = true;
  setNotesError("", NOTES_ERROR_LOAD);
  renderNotesList();

  try {
    const notes = await loadNotes(bookId);
    if (token !== notesToken || detail.docId !== bookId) return;
    const list = Array.isArray(notes) ? notes : [];
    notesCache.set(bookId, list);
    notesState.list = list;
    notesState.loading = false;
    setNotesError("", NOTES_ERROR_LOAD);
  } catch (error) {
    if (token !== notesToken || detail.docId !== bookId) return;
    notesState.loading = false;
    setNotesError(NOTES_LOAD_ERROR_MESSAGE, NOTES_ERROR_LOAD);
  }
  renderNotesList();
}

/**
 * Empties the note form.
 */
function resetNoteForm() {
  if (els.detailNoteForm && typeof els.detailNoteForm.reset === "function") {
    els.detailNoteForm.reset();
  }
  setMessage(els.detailNoteError, "");
}

/**
 * Resets the block «Notas y Citas» (UI-B07). The cache of the session
 * survives: the notes are only queried again when they change.
 */
function resetNotesBlock() {
  notesToken += 1;
  notesState = createNotesState();
  clearNoteRows();
  setMessage(els.detailNotesError, "");
  setMessage(els.detailNoteError, "");
  setText(els.detailNotesCount, notesCountText(0));
  setVisible(els.detailNotesEmpty, false);
  setVisible(els.detailNotesFilterEmpty, false);
  if (els.detailNotesRetry) setVisible(els.detailNotesRetry, false);
  if (els.detailNotesFilter) els.detailNotesFilter.value = NOTES_FILTER_ALL;
  resetNoteForm();
  setVisible(els.detailNotes, detail.inLibrary);
}

/**
 * Validates and saves a note (ALG-B08, AC-B20, AC-B22).
 *
 * The quote and the comment cannot be both empty and an empty page
 * means «no page» (`null`), so a note without page is never blocked.
 */
async function handleNoteSubmit() {
  const bookId = detail.docId;
  if (bookId === "") return;

  setMessage(els.detailNoteError, "");

  const quote = controlValue(els.detailNoteQuote).trim();
  const comment = controlValue(els.detailNoteComment).trim();

  // The quote and the comment cannot be both empty (ALG-B08, AC-B20).
  if (quote === "" && comment === "") {
    setMessage(els.detailNoteError, NOTE_CONTENT_ERROR_MESSAGE);
    return;
  }

  const totalPages =
    detail.book &&
    typeof detail.book.totalPages === "number" &&
    Number.isFinite(detail.book.totalPages)
      ? detail.book.totalPages
      : null;

  // The validation of the page is local (ALG-B04): an empty field means
  // «no page» (`null`) and an invalid page is never saved.
  const rawPage = controlValue(els.detailNotePage).trim();
  let pageNumber = null;
  if (rawPage !== "") {
    try {
      pageNumber = parsePageNumber(rawPage, totalPages);
    } catch (error) {
      setMessage(
        els.detailNoteError,
        repositoryMessage(error, PAGE_NUMBER_ERROR_MESSAGE)
      );
      return;
    }
    if (pageNumber === null || pageNumber < 1) {
      setMessage(els.detailNoteError, PAGE_NUMBER_ERROR_MESSAGE);
      return;
    }
  }

  const chapter = controlValue(els.detailNoteChapter).trim();

  // The state object is captured: a close or a switch of book replaces
  // it, and the busy flag of the new state must not be touched.
  const state = notesState;

  state.busy = true;
  updateNotesControls();

  try {
    const noteId = await addNote(bookId, {
      pageNumber,
      chapter,
      quote,
      comment,
      totalPages,
    });

    // The dialog can be closed or point to another book while the note
    // is saved: the note never reaches the list or the cache of a
    // different book (ALG-B08, AC-B39).
    if (detail.docId !== bookId || notesState.bookId !== bookId) {
      // The write reached the server: the cache of the session is
      // dropped so reopening the book queries it again (AC-B39).
      notesCache.delete(bookId);
      return;
    }

    addCachedNote({
      id: noteId,
      noteId,
      pageNumber,
      chapter,
      quote,
      comment,
      isFavorite: false,
      createdAt: null,
    });
    resetNoteForm();
    setNotesError("", NOTES_ERROR_ACTION);
    renderNotesList();
  } catch (error) {
    if (detail.docId !== bookId || notesState.bookId !== bookId) return;
    setMessage(
      els.detailNoteError,
      repositoryMessage(error, NOTES_WRITE_ERROR_MESSAGE)
    );
  } finally {
    // Only the state that started the write releases the busy flag.
    if (notesState === state) {
      state.busy = false;
      updateNotesControls();
    }
  }
}

/**
 * Toggles the favorite flag of a note with an immediate write, outside
 * the «Guardar» block of the detail (ALG-B08, ALG-B12, AC-B21).
 * @param {string} noteId
 * @param {HTMLElement|null} button
 */
async function handleNoteFavoriteToggle(noteId, button) {
  const bookId = detail.docId;
  if (bookId === "" || noteId === "" || !button) return;

  const next = button.getAttribute("aria-pressed") !== "true";
  button.disabled = true;

  try {
    const result = await toggleNoteFavorite(bookId, noteId, next);
    // The dialog can be closed or point to another book while the write
    // is in flight: nothing is painted in the wrong book (AC-B21).
    if (detail.docId !== bookId || notesState.bookId !== bookId) {
      // The write reached the server: the cache of the session is
      // dropped so reopening the book queries it again (AC-B39).
      notesCache.delete(bookId);
      return;
    }
    const applied =
      isPlainObject(result) && typeof result.isFavorite === "boolean"
        ? result.isFavorite
        : next;
    patchCachedNote(noteId, { isFavorite: applied });
    setNotesError("", NOTES_ERROR_ACTION);
  } catch (error) {
    if (detail.docId !== bookId || notesState.bookId !== bookId) return;
    setNotesError(
      repositoryMessage(error, NOTES_FAVORITE_ERROR_MESSAGE),
      NOTES_ERROR_ACTION
    );
  } finally {
    button.disabled = false;
  }
  renderNotesList();
}

/**
 * Deletes a note with an immediate write and removes the row at once
 * (ALG-B08, ALG-B12, AC-B21).
 * @param {string} noteId
 * @param {HTMLElement|null} button
 */
async function handleNoteDelete(noteId, button) {
  const bookId = detail.docId;
  if (bookId === "" || noteId === "") return;

  if (button) button.disabled = true;

  try {
    await deleteNote(bookId, noteId);
    // The dialog can be closed or point to another book while the write
    // is in flight: nothing is painted in the wrong book (AC-B21).
    if (detail.docId !== bookId || notesState.bookId !== bookId) {
      // The write reached the server: the cache of the session is
      // dropped so reopening the book queries it again (AC-B39).
      notesCache.delete(bookId);
      return;
    }
    removeCachedNote(noteId);
    setNotesError("", NOTES_ERROR_ACTION);
  } catch (error) {
    if (detail.docId !== bookId || notesState.bookId !== bookId) return;
    setNotesError(
      repositoryMessage(error, NOTES_DELETE_ERROR_MESSAGE),
      NOTES_ERROR_ACTION
    );
  } finally {
    if (button) button.disabled = false;
  }
  renderNotesList();
}

/**
 * Changes the filter of the block: «Todas» / «Citas favoritas»
 * (UI-B07, AC-B21). The filter is local and never queries Firestore.
 */
function handleNotesFilterChange() {
  const value = controlValue(els.detailNotesFilter);
  notesState.filter =
    value === NOTES_FILTER_FAVORITES ? NOTES_FILTER_FAVORITES : NOTES_FILTER_ALL;
  renderNotesList();
}

/**
 * Wires the block «Notas y Citas» (UI-B07). Every listener is removed by
 * `unmountBooks`.
 */
function setupNotesBlock() {
  ensureNotesRetryButton();

  if (els.detailNoteForm) {
    // The Spanish notices replace the native validation of the browser.
    els.detailNoteForm.noValidate = true;
    on(els.detailNoteForm, "submit", (event) => {
      event.preventDefault();
      void handleNoteSubmit();
    });
  }

  if (els.detailNotesFilter) {
    on(els.detailNotesFilter, "change", handleNotesFilterChange);
  }

  if (els.detailNotesRetry) {
    on(els.detailNotesRetry, "click", () => {
      void loadNotesForBook(detail.docId, { force: true });
    });
  }
}

/* ------------------------------------------------------------------ */
/* Catalog (UI-B03, ALG-B05, ALG-B07)                                  */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the «Reintentar» button of a failed catalog load. It
 * has no id: the stable ids of `index.html` are never invented here.
 *
 * A button left by a previous mount is removed first, so the catalog
 * never shows two retry buttons.
 *
 * @returns {HTMLElement|null}
 */
function ensureCatalogRetryButton() {
  if (catalogRetryButton) return catalogRetryButton;

  const anchor = els.catalogError;
  if (!anchor || !anchor.parentNode) return null;

  const stale = anchor.parentNode.querySelector(
    '[data-book-role="catalog-retry"]'
  );
  if (stale) stale.remove();

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--secondary";
  button.setAttribute("data-book-role", "catalog-retry");
  button.setAttribute("aria-describedby", "books-catalog-error");
  button.textContent = CATALOG_RETRY_LABEL;
  button.hidden = true;

  anchor.parentNode.insertBefore(button, anchor.nextSibling);
  catalogRetryButton = button;
  cleanups.push(() => button.remove());
  return button;
}

/**
 * Shows or hides the retry button of the catalog. The button only
 * lives in the error state (UI-B03, F-B02).
 * @param {boolean} visible
 */
function setCatalogRetryVisible(visible) {
  if (!catalogRetryButton) return;
  setVisible(catalogRetryButton, visible);
}

/**
 * Busy state of the retry button: it is disabled and marked as busy
 * while the request is in flight (UI-B03, F-B02).
 * @param {boolean} busy
 */
function setCatalogRetryBusy(busy) {
  catalogRetryBusy = busy;
  if (!catalogRetryButton) return;

  catalogRetryButton.disabled = busy;
  if (busy) {
    catalogRetryButton.setAttribute("aria-busy", "true");
    setText(catalogRetryButton, CATALOG_RETRYING_LABEL);
    return;
  }
  catalogRetryButton.removeAttribute("aria-busy");
  setText(catalogRetryButton, CATALOG_RETRY_LABEL);
}

/**
 * Repeats the last action of the catalog: the browse of the active
 * subject chip or the last text search (UI-B03, F-B02).
 *
 * The action goes through the usual guards (debounce and token), so a
 * stale answer never paints the catalog.
 */
async function handleCatalogRetry() {
  if (catalogRetryBusy) return;

  const action = lastCatalogAction;
  if (!action) return;

  // The button of this attempt is captured: a retry that resolves
  // after an unmount + remount must not mutate the button of the new
  // mount (F-B02).
  const button = catalogRetryButton;

  setCatalogRetryBusy(true);
  try {
    if (action.kind === CATALOG_ACTION_SUBJECT && action.chip) {
      await browseCatalogSubject(action.chip);
    } else {
      await performCatalogSearch(action.query);
    }
  } finally {
    if (catalogRetryButton === button) {
      setCatalogRetryBusy(false);
    }
  }
}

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
  clearCards(grid);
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
  clearCards(els.catalogGrid);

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
 * Invalidates the catalog requests still in flight: the guard token is
 * bumped (never reset) so their answers are stale and never paint over
 * a newer mount (ALG-B07, F-B02).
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
  const trimmed = String(query ?? "").trim();

  if (!shouldSearch(trimmed)) {
    // The catalog goes back to its initial state: there is nothing to
    // retry anymore (UI-B03, F-B02).
    lastCatalogAction = null;
    setVisible(els.catalogResults, false);
    setVisible(els.catalogGenres, true);
    setMessage(els.catalogError, "");
    setMessage(els.catalogEmpty, "");
    setCatalogRetryVisible(false);
    clearCards(els.catalogGrid);
    setActiveChip(null);
    return;
  }

  lastCatalogAction = {
    kind: CATALOG_ACTION_SEARCH,
    query: trimmed,
    label: trimmed,
    chip: null,
  };
  setMessage(els.catalogError, "");
  setCatalogRetryVisible(false);
  // With an active search the subjects are hidden (AC-B03).
  setVisible(els.catalogGenres, false);
  setVisible(els.catalogResults, true);
  setActiveChip(null);
  renderPlaceholder(els.catalogGrid, CATALOG_LOADING_MESSAGE);

  try {
    const items = await searchBooks(trimmed);
    if (token !== searchToken) return;
    renderCatalogItems(items, trimmed);
    setCatalogRetryVisible(false);
  } catch (error) {
    if (token !== searchToken) return;
    clearCards(els.catalogGrid);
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
  lastCatalogAction = {
    kind: CATALOG_ACTION_SUBJECT,
    query: subject,
    label,
    chip,
  };
  setActiveChip(chip);
  if (els.catalogSearch) els.catalogSearch.value = "";
  setMessage(els.catalogError, "");
  setCatalogRetryVisible(false);
  setVisible(els.catalogResults, true);
  renderPlaceholder(els.catalogGrid, subjectLoadingMessage(label));

  try {
    const items = await browseBooksBySubject(subject);
    if (token !== searchToken) return;
    renderCatalogItems(items, label);
    setCatalogRetryVisible(false);
  } catch (error) {
    if (token !== searchToken) return;
    clearCards(els.catalogGrid);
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

  // «Reintentar» repeats the last action of the catalog (UI-B03,
  // F-B02). The button is created by the view: `index.html` does not
  // ship it and its id is never invented here.
  ensureCatalogRetryButton();
  if (catalogRetryButton) {
    on(catalogRetryButton, "click", () => {
      void handleCatalogRetry();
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
/* Library (UI-B05, ALG-B02, T-B08)                                     */
/* ------------------------------------------------------------------ */

/**
 * Slug of a genre name (`"Science fiction"` → `"science-fiction"`). The
 * slug is the value of the genre filter and the id stored in `genreIds`
 * (D-B08).
 * @param {unknown} value
 * @returns {string}
 */
function genreSlug(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Options of the format filter: «Todos» + `FORMAT_LABELS` (UI-B05).
 * @returns {Array<{ value: string, label: string }>}
 */
function formatFilterOptions() {
  const entries = [{ value: "", label: ALL_FILTERS_LABEL }];
  for (const [key, label] of Object.entries(FORMAT_LABELS)) {
    entries.push({ value: key, label });
  }
  return entries;
}

/**
 * Appends the options that a `<select>` does not have yet. The static
 * options of `index.html` are never removed.
 * @param {HTMLSelectElement|null} select
 * @param {Array<{ value: string, label: string }>} entries
 */
function appendMissingOptions(select, entries) {
  if (!select || !select.options) return;
  const existing = new Set(
    Array.from(select.options).map((option) => option.value)
  );
  for (const entry of entries) {
    if (existing.has(entry.value)) continue;
    const option = document.createElement("option");
    option.value = entry.value;
    option.textContent = entry.label;
    select.appendChild(option);
    existing.add(entry.value);
  }
}

/**
 * Rebuilds the sort selector with the eight keys of `SORT_OPTIONS`
 * (UI-B05, AC-B28). The default is `DEFAULT_SORT_KEY` («Fecha de
 * añadido»).
 */
function buildSortOptions() {
  const select = els.librarySort;
  if (!select) return;
  const previous = controlValue(select);
  clearNode(select);
  for (const option of SORT_OPTIONS) {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    select.appendChild(node);
  }
  const values = SORT_OPTIONS.map((option) => option.value);
  select.value = values.includes(previous)
    ? previous
    : String(DEFAULT_SORT_KEY);
}

/**
 * Rebuilds the genre filter with the genres present in the library. The
 * value of every option is the slug of `genreIds`; the label is the
 * translation of `BOOK_GENRE_LABELS_ES` or, when there is no entry, the
 * literal name of the genre (D-B08).
 */
function rebuildGenreFilter() {
  const select = els.libraryGenre;
  if (!select) return;
  const previous = controlValue(select);
  const labels = new Map();

  for (const book of library) {
    const names = Array.isArray(book.genres) ? book.genres : [];
    for (const name of names) {
      if (typeof name !== "string" || name.trim() === "") continue;
      const slug = genreSlug(name);
      if (slug === "" || labels.has(slug)) continue;
      const translated = BOOK_GENRE_LABELS_ES[name.trim()];
      labels.set(
        slug,
        typeof translated === "string" ? translated : name.trim()
      );
    }

    const ids = Array.isArray(book.genreIds) ? book.genreIds : [];
    for (const id of ids) {
      if (typeof id !== "string" || id.trim() === "") continue;
      const slug = id.trim();
      if (labels.has(slug)) continue;
      const translated = BOOK_GENRE_LABELS_ES[slug];
      labels.set(slug, typeof translated === "string" ? translated : slug);
    }
  }

  clearNode(select);
  const all = document.createElement("option");
  all.value = "";
  all.textContent = ALL_FILTERS_LABEL;
  select.appendChild(all);

  const slugs = Array.from(labels.keys()).sort((a, b) =>
    a.localeCompare(b, "es-ES")
  );
  for (const slug of slugs) {
    const option = document.createElement("option");
    option.value = slug;
    option.textContent = labels.get(slug);
    select.appendChild(option);
  }

  const values = Array.from(select.options).map((option) => option.value);
  select.value = values.includes(previous) ? previous : "";
  libraryFilters = { ...libraryFilters, genre: controlValue(select) };
}

/**
 * Rebuilds the shelf filter with the shelves of the user (UI-B05, DB-B03).
 * @param {Array<Record<string, unknown>>} collections
 */
function rebuildCollectionFilter(collections) {
  const select = els.libraryCollection;
  if (!select) return;
  const previous = controlValue(select);

  clearNode(select);
  const all = document.createElement("option");
  all.value = "";
  all.textContent = ALL_COLLECTIONS_LABEL;
  select.appendChild(all);

  for (const collection of collections) {
    if (!isPlainObject(collection)) continue;
    const id = typeof collection.id === "string" ? collection.id.trim() : "";
    if (id === "") continue;
    const name =
      typeof collection.name === "string" && collection.name.trim() !== ""
        ? collection.name.trim()
        : id;
    const option = document.createElement("option");
    option.value = id;
    option.textContent = name;
    select.appendChild(option);
  }

  const values = Array.from(select.options).map((option) => option.value);
  select.value = values.includes(previous) ? previous : "";
  libraryFilters = { ...libraryFilters, collection: controlValue(select) };
}

/**
 * Loads the shelves of the user and rebuilds the shelf filter. A failure
 * only removes the shelf filter: the library keeps working.
 *
 * @param {Array<Record<string, unknown>>|null} [list] Already loaded
 *   shelves: they are reused instead of querying them again (T-B11).
 * @returns {Promise<void>}
 */
async function refreshCollectionOptions(list = null) {
  try {
    const collections = Array.isArray(list) ? list : await listCollections();
    rebuildCollectionFilter(Array.isArray(collections) ? collections : []);
  } catch (error) {
    rebuildCollectionFilter([]);
  }
}

/**
 * Filters of «Mi Biblioteca», ready for `filterBooks` (ALG-B02). The
 * status «favorites» is the `isFavorite` pseudo-filter.
 * @returns {Record<string, unknown>}
 */
function currentLibraryFilters() {
  const status = libraryFilters.status;
  return {
    query: libraryFilters.query,
    status,
    favorite: status === "favorites",
    format: libraryFilters.format,
    owned: libraryFilters.owned,
    genre: libraryFilters.genre,
    collection: libraryFilters.collection,
  };
}

/**
 * Restores the library controls to their default values («Limpiar
 * filtros», AC-B26).
 */
function resetLibraryControls() {
  if (els.librarySearch) els.librarySearch.value = "";
  const selects = [
    els.libraryStatus,
    els.libraryFormat,
    els.libraryOwned,
    els.libraryGenre,
    els.libraryCollection,
  ];
  for (const select of selects) {
    if (select) select.value = "";
  }
  if (els.librarySort) els.librarySort.value = String(DEFAULT_SORT_KEY);
}

/**
 * Wires the search, the combinable filters, the sort selector and the
 * «Limpiar filtros» button of «Mi Biblioteca» (UI-B05, REQ-B13).
 */
function setupLibraryControls() {
  buildSortOptions();
  appendMissingOptions(els.libraryFormat, formatFilterOptions());

  libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
  libraryFilters.sort = controlValue(els.librarySort) || String(DEFAULT_SORT_KEY);

  debouncedLibrarySearch = debounce((value) => {
    libraryFilters = { ...libraryFilters, query: String(value ?? "") };
    renderLibrary();
  }, LIBRARY_DEBOUNCE_MS);

  if (els.librarySearch) {
    on(els.librarySearch, "input", (event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      if (debouncedLibrarySearch) {
        debouncedLibrarySearch(target ? target.value : "");
      }
    });

    on(els.librarySearch, "keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (debouncedLibrarySearch && debouncedLibrarySearch.cancel) {
        debouncedLibrarySearch.cancel();
      }
      libraryFilters = {
        ...libraryFilters,
        query: controlValue(els.librarySearch),
      };
      renderLibrary();
    });
  }

  const bindings = [
    [els.libraryStatus, "status"],
    [els.libraryFormat, "format"],
    [els.libraryOwned, "owned"],
    [els.libraryGenre, "genre"],
    [els.libraryCollection, "collection"],
  ];
  for (const [select, key] of bindings) {
    if (!select) continue;
    on(select, "change", () => {
      libraryFilters = { ...libraryFilters, [key]: controlValue(select) };
      renderLibrary();
    });
  }

  if (els.librarySort) {
    on(els.librarySort, "change", () => {
      libraryFilters = {
        ...libraryFilters,
        sort: controlValue(els.librarySort) || String(DEFAULT_SORT_KEY),
      };
      renderLibrary();
    });
  }

  if (els.libraryClear) {
    on(els.libraryClear, "click", () => {
      resetLibraryControls();
      libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
      // «Limpiar filtros» desactiva también el chip «Pendientes»
      // (UI-CX06, AC-B26): solo se alterna cuando está activo.
      if (getPendingFilter()) togglePendingFilter();
      renderLibrary();
    });
  }

  void refreshCollectionOptions();
  renderLibrary();
}

/**
 * Renders the filtered and sorted library (UI-B05, ALG-B02, REQ-B13).
 *
 * The filters are combined with AND by `filterBooks` (AC-B26) and the
 * eight sort keys are applied by `sortBooks` (AC-B28). The counter shows
 * «1 libro» / «N libros» (AC-B27).
 */
function renderLibrary() {
  if (!els.libraryGrid) return;

  if (!libraryLoaded) {
    clearCards(els.libraryGrid);
    renderPlaceholder(els.libraryGrid, LIBRARY_LOADING_MESSAGE);
    setText(els.libraryCount, LIBRARY_LOADING_MESSAGE);
    setMessage(els.libraryEmpty, "");
    return;
  }

  setMessage(els.libraryError, "");

  let filtered = [];
  try {
    filtered = filterBooks(library, currentLibraryFilters()) || [];
  } catch (error) {
    filtered = [];
    setMessage(els.libraryError, repositoryMessage(error, LIBRARY_ERROR_MESSAGE));
  }

  // Chip «Pendientes» (UI-CX06, REQ-CX05, D-CX02): el filtro se compone
  // con los filtros combinables mediante `isPending` (AND).
  if (getPendingFilter()) {
    filtered = filtered.filter((book) => isPending(CATALOG_SECTION, book));
  }

  const sortKey = libraryFilters.sort || String(DEFAULT_SORT_KEY);
  let sorted = filtered;
  try {
    sorted = sortBooks(filtered, sortKey) || filtered;
  } catch (error) {
    sorted = filtered;
  }

  const count = sorted.length;
  setText(
    els.libraryCount,
    `${formatIntegerEs(count)} ${count === 1 ? "libro" : "libros"}`
  );

  clearCards(els.libraryGrid);
  for (const book of sorted) {
    const card = createBookCard(book, "library");
    if (card) els.libraryGrid.appendChild(card);
  }
  setVisible(els.libraryGrid, count > 0);

  setMessage(
    els.libraryEmpty,
    library.length === 0 ? EMPTY_LIBRARY_MESSAGE : NO_MATCHES_MESSAGE
  );
  setVisible(els.libraryEmpty, count === 0);
}

/* ------------------------------------------------------------------ */
/* Pending filter chip (UI-CX06, REQ-CX05, D-CX02, T-CX-28)            */
/* ------------------------------------------------------------------ */

/**
 * Reflects the state of the «Pendientes» filter of `booksState.js` in
 * the chip: `aria-pressed` shows whether the filter is active (UI-CX06).
 */
function syncPendingChip() {
  const chip = els.pendingFilter;
  if (!chip) return;
  chip.setAttribute("aria-pressed", getPendingFilter() ? "true" : "false");
}

/**
 * Wires the «Pendientes» chip of «Mi Biblioteca»: one tap toggles the
 * filter of `booksState.js` (UI-CX06, REQ-CX05) and every change of
 * that state re-renders the library (D-CX02).
 *
 * The subscription is disposed by `unmountBooks`.
 */
function setupPendingFilter() {
  const chip = els.pendingFilter;
  if (!chip) return;

  on(chip, "click", () => {
    togglePendingFilter();
  });

  const unsubscribe = subscribePendingFilter(() => {
    syncPendingChip();
    renderLibrary();
  });
  if (typeof unsubscribe === "function") cleanups.push(unsubscribe);

  syncPendingChip();
}

/* ------------------------------------------------------------------ */
/* Shelves (UI-B09, DB-B03, ALG-B09, REQ-B02, REQ-B12, T-B11)          */
/* ------------------------------------------------------------------ */

/**
 * Creates (once) the message nodes of the shelves block. `index.html`
 * does not ship them, so they have no stable id: they are found by
 * their `data-book-role` attribute.
 */
function ensureCollectionMessageNodes() {
  const panel = els.panelCollections;
  if (!panel) return;

  if (!els.collectionsError) {
    const node = document.createElement("p");
    node.className = "books-message books-message--error";
    node.setAttribute("role", "alert");
    node.setAttribute("data-book-role", "collections-error");
    node.hidden = true;

    const form = els.collectionsForm;
    if (form && form.parentNode) form.parentNode.insertBefore(node, form.nextSibling);
    else panel.appendChild(node);

    els.collectionsError = node;
    cleanups.push(() => node.remove());
  }

  if (!els.collectionsStatus) {
    const node = document.createElement("p");
    node.className = "books-message books-message--status";
    node.setAttribute("role", "status");
    node.setAttribute("data-book-role", "collections-status");
    node.hidden = true;

    const anchor = els.collectionsError;
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(node, anchor.nextSibling);
    } else {
      panel.appendChild(node);
    }

    els.collectionsStatus = node;
    cleanups.push(() => node.remove());
  }

  // The confirmation of the deletion lives in the panel: the native
  // `window.confirm` blocks the view and it cannot be reached with the
  // keyboard (ALG-B09, AC-B23).
  if (!els.collectionsConfirm) {
    const node = document.createElement("div");
    node.className = "books-message";
    node.setAttribute("role", "group");
    node.setAttribute("aria-labelledby", "books-collections-delete-confirm-text");
    node.setAttribute("data-book-role", "collections-delete-confirm");
    node.hidden = true;

    const text = document.createElement("p");
    text.id = "books-collections-delete-confirm-text";
    text.setAttribute("data-book-role", "collections-delete-confirm-text");
    node.appendChild(text);

    const actions = document.createElement("div");
    actions.className = "books-field--actions";

    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = "btn btn--danger";
    accept.setAttribute("data-book-role", "collections-delete-confirm-accept");
    accept.textContent = COLLECTION_DELETE_CONFIRM_LABEL;

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn--secondary";
    cancel.setAttribute("data-book-role", "collections-delete-confirm-cancel");
    cancel.textContent = COLLECTION_CANCEL_LABEL;

    actions.appendChild(accept);
    actions.appendChild(cancel);
    node.appendChild(actions);

    const list = els.collectionsList;
    if (list && list.parentNode) {
      list.parentNode.insertBefore(node, list.nextSibling);
    } else {
      panel.appendChild(node);
    }

    on(accept, "click", () => {
      void handleCollectionDeleteConfirm();
    });
    on(cancel, "click", handleCollectionDeleteCancel);

    els.collectionsConfirm = node;
    cleanups.push(() => node.remove());
  }
}

/**
 * Writes an informative notice in the `role="status"` node of the block.
 * @param {string} message
 */
function showCollectionStatus(message) {
  setMessage(els.collectionsStatus, message);
}

/**
 * Writes an error in the `role="alert"` node of the block.
 * @param {string} message
 */
function showCollectionError(message) {
  setMessage(els.collectionsError, message);
  setMessage(els.collectionsStatus, "");
}

/**
 * Creates (only once) the «Cancelar» button of the shelves form.
 * @returns {HTMLElement|null}
 */
function ensureCollectionCancelButton() {
  if (collectionCancelButton && collectionCancelButton.isConnected) {
    return collectionCancelButton;
  }

  const form = els.collectionsForm;
  if (!form) return null;

  const actions = form.querySelector(".books-field--actions");
  if (!(actions instanceof HTMLElement)) return null;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--secondary";
  button.setAttribute("data-book-role", "collections-cancel");
  button.textContent = COLLECTION_CANCEL_LABEL;
  button.hidden = true;
  actions.appendChild(button);

  on(button, "click", () => {
    handleCollectionCancel();
  });

  collectionCancelButton = button;
  cleanups.push(() => {
    button.remove();
    if (collectionCancelButton === button) collectionCancelButton = null;
  });
  return button;
}

/**
 * Switches the shelves form between the «create» and the «edit» modes
 * (UI-B09).
 * @param {"create"|"edit"} mode
 */
function setCollectionFormMode(mode) {
  const editing = mode === "edit";
  const form = els.collectionsForm;
  if (form) {
    const title = form.querySelector(".books-panel__subtitle");
    setText(
      title instanceof HTMLElement ? title : null,
      editing ? COLLECTION_FORM_EDIT_TITLE : COLLECTION_FORM_CREATE_TITLE
    );
  }
  setText(
    els.collectionsSubmit,
    editing ? COLLECTION_SUBMIT_EDIT_LABEL : COLLECTION_SUBMIT_CREATE_LABEL
  );
  const cancel = ensureCollectionCancelButton();
  if (cancel) cancel.hidden = !editing;
}

/**
 * Returns the shelves form to the «create» mode and empties it.
 */
function resetCollectionForm() {
  collectionsState.editingId = "";
  if (els.collectionsForm && typeof els.collectionsForm.reset === "function") {
    els.collectionsForm.reset();
  }
  setCollectionFormMode("create");
  showCollectionError("");
}

/**
 * Number of characters of a text. The limits of DB-B03 count
 * characters, not bytes: a text with accents or «ñ» counts as it is
 * written.
 * @param {unknown} value
 * @returns {number}
 */
function characterCount(value) {
  return Array.from(String(value ?? "")).length;
}

/**
 * Normalized key of a shelf name: the comparison ignores the case and
 * the repeated blanks, exactly like the repository (ALG-B09).
 * @param {unknown} value
 * @returns {string}
 */
function collectionNameKey(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("es-ES");
}

/**
 * Finds the shelf whose name matches the given one.
 * @param {string} name
 * @param {string} [ignoreId] Id of the shelf that is being edited.
 * @returns {Record<string, unknown>|null}
 */
function findCollectionByName(name, ignoreId = "") {
  const key = collectionNameKey(name);
  if (key === "") return null;

  for (const collection of collectionsState.list) {
    if (!isPlainObject(collection)) continue;
    const id = typeof collection.id === "string" ? collection.id : "";
    if (ignoreId !== "" && id === ignoreId) continue;
    if (collectionNameKey(collection.name) === key) return collection;
  }
  return null;
}

/**
 * Sends the shelves form: it creates a new shelf or saves the changes
 * of the one being edited (UI-B09, DB-B03, ALG-B09).
 *
 * An empty or duplicated name never reaches the repository: no write is
 * done and the Spanish notice explains why (ALG-B09, REQ-B12, AC-B23).
 *
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleCollectionsSubmit(event) {
  if (event) event.preventDefault();

  // A second pulse while a write is in flight never reaches the
  // repository: one action is exactly one write (ALG-B09).
  if (collectionsState.busy) return;

  showCollectionError("");

  const name = controlValue(els.collectionsName).trim();
  if (name === "") {
    showCollectionError(COLLECTION_NAME_REQUIRED_MESSAGE);
    if (els.collectionsName && typeof els.collectionsName.focus === "function") {
      els.collectionsName.focus();
    }
    return;
  }

  // The limits of DB-B03 are checked here: the `maxlength` of the input
  // is only a help, it never reaches the repository.
  if (characterCount(name) > COLLECTION_NAME_MAX_LENGTH) {
    showCollectionError(COLLECTION_NAME_TOO_LONG_MESSAGE);
    if (els.collectionsName && typeof els.collectionsName.focus === "function") {
      els.collectionsName.focus();
    }
    return;
  }

  const editingId = collectionsState.editingId;
  if (findCollectionByName(name, editingId) !== null) {
    showCollectionError(COLLECTION_DUPLICATE_NAME_MESSAGE);
    if (els.collectionsName && typeof els.collectionsName.focus === "function") {
      els.collectionsName.focus();
    }
    return;
  }

  const description = controlValue(els.collectionsDescription).trim();
  if (characterCount(description) > COLLECTION_DESCRIPTION_MAX_LENGTH) {
    showCollectionError(COLLECTION_DESCRIPTION_TOO_LONG_MESSAGE);
    if (
      els.collectionsDescription &&
      typeof els.collectionsDescription.focus === "function"
    ) {
      els.collectionsDescription.focus();
    }
    return;
  }

  if (els.collectionsSubmit) els.collectionsSubmit.disabled = true;
  collectionsState.busy = true;
  try {
    if (editingId !== "") {
      await updateCollection(editingId, { name, description });
    } else {
      await createCollection({ name, description });
    }
    resetCollectionForm();
    showCollectionStatus(
      editingId !== "" ? COLLECTION_UPDATED_MESSAGE : COLLECTION_CREATED_MESSAGE
    );
    await refreshCollections();
  } catch (error) {
    // The repository rejects the duplicated names with a Spanish message
    // (ALG-B09): it is shown as it is.
    showCollectionError(
      repositoryMessage(error, COLLECTION_SAVE_ERROR_MESSAGE)
    );
  } finally {
    collectionsState.busy = false;
    if (els.collectionsSubmit) els.collectionsSubmit.disabled = false;
  }
}

/**
 * «Renombrar»: loads the shelf in the form, in «edit» mode (UI-B09).
 * @param {string} collectionId
 */
function handleCollectionRename(collectionId) {
  const id = String(collectionId ?? "");
  if (id === "") return;

  const collection = collectionsState.list.find(
    (item) => isPlainObject(item) && String(item.id ?? "") === id
  );
  if (!collection) return;

  const source = /** @type {Record<string, unknown>} */ (collection);
  const name = typeof source.name === "string" ? source.name : "";

  collectionsState.editingId = id;
  if (els.collectionsName) els.collectionsName.value = name;
  if (els.collectionsDescription) {
    els.collectionsDescription.value =
      typeof source.description === "string" ? source.description : "";
  }
  setCollectionFormMode("edit");
  showCollectionError("");
  showCollectionStatus(`Editando «${name}». Guarda los cambios o cancela.`);
  if (els.collectionsName && typeof els.collectionsName.focus === "function") {
    els.collectionsName.focus();
  }
}

/**
 * «Cancelar» (or Esc): discards the edition in progress and returns the
 * form to the «create» mode (UI-B09).
 */
function handleCollectionCancel() {
  resetCollectionForm();
  showCollectionStatus("");
  if (els.collectionsName && typeof els.collectionsName.focus === "function") {
    els.collectionsName.focus();
  }
}

/**
 * Paints the confirmation of the deletion inside the panel (ALG-B09).
 * The confirmation is a part of the view: it never blocks the browser
 * with `window.confirm`.
 */
function renderCollectionDeleteConfirm() {
  const node = els.collectionsConfirm;
  if (!node) return;

  const id = collectionsState.pendingDeleteId;
  if (id === "") {
    setVisible(node, false);
    return;
  }

  const collection = collectionsState.list.find(
    (item) => isPlainObject(item) && String(item.id ?? "") === id
  );
  const name = collection
    ? String(/** @type {Record<string, unknown>} */ (collection).name ?? "")
    : "";

  const text = node.querySelector(
    '[data-book-role="collections-delete-confirm-text"]'
  );
  setText(
    text instanceof HTMLElement ? text : null,
    `¿Eliminar la estantería «${name}»? ${COLLECTION_DELETE_CONFIRM_HINT}`
  );
  setVisible(node, true);
}

/**
 * «Eliminar»: asks for the confirmation in the panel. The write only
 * happens when the user confirms it (ALG-B09, AC-B23).
 * @param {string} collectionId
 */
function handleCollectionDelete(collectionId) {
  const id = String(collectionId ?? "");
  if (id === "") return;

  // A second pulse while a write is in flight never reaches the
  // repository: one action is exactly one write (ALG-B09).
  if (collectionsState.busy) return;

  collectionsState.pendingDeleteId = id;
  renderCollectionDeleteConfirm();

  const accept = els.collectionsConfirm
    ? els.collectionsConfirm.querySelector(
        '[data-book-role="collections-delete-confirm-accept"]'
      )
    : null;
  if (accept instanceof HTMLElement && typeof accept.focus === "function") {
    accept.focus();
  }
}

/**
 * «Sí, eliminar»: deletes the shelf. The books are kept: the repository
 * only removes the id from their `collectionIds` (ALG-B09, AC-B23).
 * @returns {Promise<void>}
 */
async function handleCollectionDeleteConfirm() {
  const id = collectionsState.pendingDeleteId;
  if (id === "") return;

  // A second pulse while a write is in flight never reaches the
  // repository: one action is exactly one write (ALG-B09).
  if (collectionsState.busy) return;

  collectionsState.pendingDeleteId = "";
  renderCollectionDeleteConfirm();

  if (els.collectionsSubmit) els.collectionsSubmit.disabled = true;
  collectionsState.busy = true;
  try {
    await deleteCollection(id);
    if (collectionsState.editingId === id) resetCollectionForm();
    showCollectionError("");
    showCollectionStatus(COLLECTION_DELETED_MESSAGE);
    await refreshCollections();
  } catch (error) {
    showCollectionError(
      repositoryMessage(error, COLLECTION_DELETE_ERROR_MESSAGE)
    );
  } finally {
    collectionsState.busy = false;
    if (els.collectionsSubmit) els.collectionsSubmit.disabled = false;
  }
}

/**
 * «Cancelar» of the confirmation: the shelf is kept and the focus goes
 * back to the action that opened the confirmation (UI-B09).
 */
function handleCollectionDeleteCancel() {
  const id = collectionsState.pendingDeleteId;
  if (id === "") return;
  collectionsState.pendingDeleteId = "";
  renderCollectionDeleteConfirm();
  focusCollectionAction(id, "collection-delete");
}

/**
 * Moves the focus to an action of a shelf of the list (UI-B09).
 * @param {string} collectionId Id of the shelf.
 * @param {string} role Role of the action (`collection-delete`, …).
 */
function focusCollectionAction(collectionId, role) {
  const list = els.collectionsList;
  const id = String(collectionId ?? "");
  if (!list || id === "") return;

  const items = list.querySelectorAll('[data-book-role="collection-item"]');
  for (const item of items) {
    if (!(item instanceof HTMLElement)) continue;
    if (item.dataset.collectionId !== id) continue;
    const action = item.querySelector(`[data-book-role="${role}"]`);
    if (action instanceof HTMLElement && typeof action.focus === "function") {
      action.focus();
    }
    return;
  }
}

/**
 * «Ver libros»: filters «Mi Biblioteca» by the shelf and opens its tab
 * (UI-B09, REQ-B02, AC-B23).
 * @param {string} collectionId
 */
function handleCollectionOpen(collectionId) {
  const id = String(collectionId ?? "");
  if (id === "") return;

  const select = els.libraryCollection;
  if (select) {
    const exists = Array.from(select.options).some(
      (option) => option.value === id
    );
    if (!exists) {
      const collection = collectionsState.list.find(
        (item) => isPlainObject(item) && String(item.id ?? "") === id
      );
      const option = document.createElement("option");
      option.value = id;
      option.textContent = collection
        ? String(/** @type {Record<string, unknown>} */ (collection).name ?? "")
        : id;
      select.appendChild(option);
    }
    select.value = id;
  }

  libraryFilters = { ...libraryFilters, collection: id };
  activateTab("library");
}

/**
 * Delegated click handler of the shelves list: the list is repainted
 * with every load, so the actions are delegated (UI-B09).
 * @param {Event} event
 */
function handleCollectionsClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const item = target.closest('[data-book-role="collection-item"]');
  if (!(item instanceof HTMLElement)) return;
  const collectionId = item.dataset.collectionId ?? "";

  if (target.closest('[data-book-role="collection-open"]')) {
    handleCollectionOpen(collectionId);
    return;
  }
  if (target.closest('[data-book-role="collection-rename"]')) {
    handleCollectionRename(collectionId);
    return;
  }
  if (target.closest('[data-book-role="collection-delete"]')) {
    handleCollectionDelete(collectionId);
  }
}

/**
 * Esc cancels the edition in progress or the pending confirmation of a
 * deletion. The listener lives in the panel: the key reaches it from
 * the form and from the buttons of the list (UI-B09).
 * @param {KeyboardEvent} event
 */
function handleCollectionsKeydown(event) {
  if (event.key !== "Escape") return;

  // The pending confirmation of a deletion comes first: it is the last
  // action of the user.
  if (collectionsState.pendingDeleteId !== "") {
    event.preventDefault();
    handleCollectionDeleteCancel();
    return;
  }

  if (collectionsState.editingId === "") return;
  event.preventDefault();
  handleCollectionCancel();
}

/**
 * Number of books of the library that belong to a shelf (REQ-B02).
 * @param {string} collectionId
 * @returns {number}
 */
function collectionBookCount(collectionId) {
  const id = String(collectionId ?? "");
  if (id === "") return 0;

  let count = 0;
  for (const book of library) {
    if (!isPlainObject(book)) continue;
    const ids = Array.isArray(book.collectionIds) ? book.collectionIds : [];
    if (ids.includes(id)) count += 1;
  }
  return count;
}

/**
 * Creates the item of a shelf with its name, its count («N libros»,
 * REQ-B02) and its actions (UI-B09).
 * @param {Record<string, unknown>} collection
 * @returns {HTMLElement|null}
 */
function createCollectionItem(collection) {
  const root = cloneTemplate("book-collection-item-template");
  if (!root) return null;

  const item = findRole(root, "collection-item") || root;
  const nameElement = findRole(root, "collection-name");
  const countElement = findRole(root, "collection-count");
  const descriptionElement = findRole(root, "collection-description");
  const openElement = findRole(root, "collection-open");
  const renameElement = findRole(root, "collection-rename");
  const deleteElement = findRole(root, "collection-delete");

  const source = isPlainObject(collection) ? collection : {};
  const id = typeof source.id === "string" ? source.id.trim() : "";
  const name =
    typeof source.name === "string" && source.name.trim() !== ""
      ? source.name.trim()
      : id;
  const description =
    typeof source.description === "string" ? source.description.trim() : "";
  const count = collectionBookCount(id);

  // Every instance gets its own ids (`books-collection-open-<id>`).
  uniquifyIds(root, `${id.replace(/[^A-Za-z0-9_-]+/g, "-") || "shelf"}-${++cardCounter}`);

  // The id of the shelf travels in the dataset: the actions are
  // delegated in the list (it is repainted with every load).
  item.dataset.collectionId = id;

  setText(nameElement, name);
  setText(countElement, `${formatIntegerEs(count)} ${count === 1 ? "libro" : "libros"}`);
  setText(descriptionElement, description);
  setVisible(descriptionElement, description !== "");

  if (openElement instanceof HTMLElement) {
    openElement.setAttribute("aria-label", `Ver los libros de «${name}»`);
  }
  if (renameElement instanceof HTMLElement) {
    renameElement.setAttribute("aria-label", `Renombrar «${name}»`);
  }
  if (deleteElement instanceof HTMLElement) {
    deleteElement.setAttribute("aria-label", `Eliminar «${name}»`);
  }

  return item;
}

/**
 * Paints the list of shelves and the empty state (UI-B09).
 * @param {Array<Record<string, unknown>>} list
 */
function renderCollections(list) {
  collectionsState.list = Array.isArray(list) ? list : [];

  const container = els.collectionsList;
  if (container) {
    clearNode(container);
    for (const collection of collectionsState.list) {
      const item = createCollectionItem(collection);
      if (item) container.appendChild(item);
    }
    setVisible(container, collectionsState.list.length > 0);
  }

  setVisible(els.collectionsEmpty, collectionsState.list.length === 0);
}

/**
 * Paints the placeholder of the list while the shelves are loading.
 */
function renderCollectionsLoading() {
  const container = els.collectionsList;
  if (container) {
    clearNode(container);
    const item = document.createElement("li");
    item.className = "books-empty";
    item.textContent = COLLECTIONS_LOADING_MESSAGE;
    container.appendChild(item);
    setVisible(container, true);
  }
  setVisible(els.collectionsEmpty, false);
}

/**
 * Loads the shelves of the user. The token discards the answers of the
 * loads that have been superseded (T-B11).
 * @returns {Promise<void>}
 */
async function loadCollections() {
  const token = ++collectionsState.token;

  // The placeholder only replaces an empty list: the painted shelves
  // are never wiped while a reload is in flight (T-B11).
  if (collectionsState.list.length === 0) renderCollectionsLoading();

  try {
    const list = await listCollections();
    if (token !== collectionsState.token) return;
    collectionsState.loaded = true;
    renderCollections(list);
  } catch (error) {
    if (token !== collectionsState.token) return;

    if (collectionsState.list.length > 0) {
      // A failed reload keeps the shelves that are already painted and
      // the notice of the last successful action: the list is never
      // emptied by an error (T-B11).
      renderCollections(collectionsState.list);
      return;
    }

    // Without any painted shelf only the error explains why the list
    // is empty (UI-B09).
    collectionsState.loaded = false;
    clearNode(els.collectionsList);
    setVisible(els.collectionsList, false);
    setVisible(els.collectionsEmpty, false);
    showCollectionError(
      repositoryMessage(error, COLLECTIONS_LOAD_ERROR_MESSAGE)
    );
  }
}

/**
 * Reloads the shelves and refreshes every view that depends on them:
 * the filter of «Mi Biblioteca» and the selector of the dialog.
 * @returns {Promise<void>}
 */
async function refreshCollections() {
  await loadCollections();
  await refreshCollectionOptions(collectionsState.list);
  // The selector of the dialog is only repainted when the dialog is
  // open: a closed dialog does not need the extra read (T-B11).
  if (els.detail && els.detail.open === true) {
    await loadDetailCollections();
  }
}

/**
 * Wires the form, the list and the actions of «Mis Estanterías»
 * (UI-B09).
 */
function setupCollections() {
  ensureCollectionMessageNodes();
  setCollectionFormMode("create");

  if (els.collectionsForm) {
    // The Spanish notices of the view replace the native validation of
    // the browser (`required`).
    els.collectionsForm.noValidate = true;
    on(els.collectionsForm, "submit", (event) => {
      void handleCollectionsSubmit(event);
    });
  }
  if (els.collectionsList) {
    on(els.collectionsList, "click", handleCollectionsClick);
  }
  if (els.panelCollections) {
    // Esc is listened in the panel: it cancels the edition and the
    // pending confirmation of a deletion even when the focus is on a
    // button of the list (UI-B09).
    on(els.panelCollections, "keydown", handleCollectionsKeydown);
  }
}

/* ------------------------------------------------------------------ */
/* Manual add (UI-B10, ALG-B05, T-B12)                                  */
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
 * Reads a text of the metadata of the ISBN lookup.
 * @param {Record<string, unknown>} metadata
 * @param {string} key
 * @returns {string}
 */
function metadataText(metadata, key) {
  const value = metadata[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Reads a bounded text of the metadata of the ISBN lookup: a value
 * longer than the limit of the repository is ignored, so the external
 * metadata never rejects the manual add (AC-B08).
 * @param {Record<string, unknown>} metadata
 * @param {string} key
 * @param {number} maxLength
 * @returns {string}
 */
function boundedMetadataText(metadata, key, maxLength) {
  const text = metadataText(metadata, key);
  if (text === "" || text.length > maxLength) return "";
  return text;
}

/**
 * Authors of the metadata of the ISBN lookup (UI-B10).
 * @param {Record<string, unknown>} metadata
 * @returns {string[]}
 */
function metadataAuthors(metadata) {
  const list = Array.isArray(metadata.authors) ? metadata.authors : [];
  const authors = [];
  for (const entry of list) {
    const name = typeof entry === "string" ? entry.trim() : "";
    if (name === "" || authors.includes(name)) continue;
    authors.push(name);
  }
  return authors;
}

/**
 * Genres of the metadata of the ISBN lookup (UI-B10).
 * @param {Record<string, unknown>} metadata
 * @returns {string[]}
 */
function metadataGenres(metadata) {
  const list = Array.isArray(metadata.genres) ? metadata.genres : [];
  const genres = [];
  for (const entry of list) {
    const name = typeof entry === "string" ? entry.trim() : "";
    if (name === "" || genres.includes(name)) continue;
    genres.push(name);
  }
  return genres;
}

/**
 * Spanish message of a failed ISBN lookup (UI-B10, ALG-B05).
 * @param {unknown} error
 * @returns {string}
 */
function manualIsbnMessage(error) {
  const code = errorCode(error);
  if (code === "ISBN_NOT_FOUND") return MANUAL_ISBN_ERROR_MESSAGE;
  return messageForApiError(error);
}

/**
 * `true` when the normalized ISBN has a length that the repository
 * accepts (ISBN-10 or ISBN-13). A malformed ISBN is dropped by the
 * fallback: the manual add stays operative (ALG-B05).
 * @param {string} isbn
 * @returns {boolean}
 */
function isStorableIsbn(isbn) {
  const normalized = normalizeIsbnInput(isbn);
  return normalized.length === 10 || normalized.length === 13;
}

/**
 * Looks the typed ISBN up in Open Library (ALG-B05, REQ-B01). The
 * lookup only runs when an ISBN is typed: a manual add without ISBN
 * never touches the network (AC-B08). A failed lookup shows the
 * Spanish notice of `books-isbn-error` and resolves with `null`: the
 * manual add continues with the typed data (clean fallback).
 * @param {string} isbn
 * @returns {Promise<Record<string, unknown>|null>}
 */
async function resolveManualIsbn(isbn) {
  const normalized = normalizeIsbnInput(isbn);
  if (normalized === "") return null;

  try {
    const item = await lookupIsbn(normalized);
    if (isPlainObject(item)) return item;
    // The lookup answered with an unexpected payload: the notice of
    // `books-isbn-error` is shown anyway (ALG-B05).
    setMessage(els.isbnError, MANUAL_ISBN_ERROR_MESSAGE);
    return null;
  } catch (error) {
    setMessage(els.isbnError, manualIsbnMessage(error));
    return null;
  }
}

/**
 * Builds the payload of the manual add (UI-B10, AC-B08, AC-B37). The
 * typed values always win: the metadata of the ISBN lookup only fills
 * the optional fields that the user left empty. The typed ISBN is
 * stored normalized, without separators (AC-B07).
 * @param {Record<string, unknown>} typed
 * @param {Record<string, unknown>} metadata
 * @returns {Record<string, unknown>}
 */
function buildManualPayload(typed, metadata) {
  /** @type {Record<string, unknown>} */
  const payload = {
    title: typed.title,
    authors:
      Array.isArray(typed.authors) && typed.authors.length > 0
        ? typed.authors
        : metadataAuthors(metadata),
    isbn: normalizeIsbnInput(typed.isbn),
    totalPages: typed.totalPages,
    publishYear: typed.publishYear,
    status: typed.status,
    format: typed.format,
  };

  if (payload.totalPages === null || payload.totalPages === undefined) {
    const pages = metadata.totalPages;
    if (typeof pages === "number" && Number.isInteger(pages) && pages > 0) {
      payload.totalPages = pages;
    }
  }

  if (payload.publishYear === null || payload.publishYear === undefined) {
    const year = metadata.publishYear;
    if (
      typeof year === "number" &&
      Number.isInteger(year) &&
      year >= MANUAL_PUBLISH_YEAR_LIMITS.min &&
      year <= MANUAL_PUBLISH_YEAR_LIMITS.max
    ) {
      payload.publishYear = year;
    }
  }

  const subtitle = boundedMetadataText(
    metadata,
    "subtitle",
    MANUAL_METADATA_LIMITS.subtitle
  );
  if (subtitle !== "") payload.subtitle = subtitle;

  const publisher = boundedMetadataText(
    metadata,
    "publisher",
    MANUAL_METADATA_LIMITS.publisher
  );
  if (publisher !== "") payload.publisher = publisher;

  const seriesName = boundedMetadataText(
    metadata,
    "seriesName",
    MANUAL_METADATA_LIMITS.seriesName
  );
  if (seriesName !== "") payload.seriesName = seriesName;

  const language = boundedMetadataText(
    metadata,
    "language",
    MANUAL_METADATA_LIMITS.language
  );
  if (language !== "") payload.language = language;

  const description = boundedMetadataText(
    metadata,
    "description",
    MANUAL_METADATA_LIMITS.description
  );
  if (description !== "") payload.description = description;

  const genres = metadataGenres(metadata);
  if (genres.length > 0) payload.genres = genres;

  return payload;
}

/**
 * Adds a book manually (REQ-B01, AC-B08, AC-B37). The title is
 * required and the ISBN is optional: when it is typed, it is looked up
 * in Open Library and a failed lookup falls back to a clean manual add
 * (ALG-B05).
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

  const format = controlValue(els.manualFormat);
  const typed = {
    title,
    authors: splitAuthors(controlValue(els.manualAuthor)),
    isbn: controlValue(els.manualIsbn).trim(),
    totalPages: controlNumber(els.manualPages),
    publishYear: controlNumber(els.manualYear),
    status: controlValue(els.manualStatus) || DEFAULT_MANUAL_STATUS,
    format: format === "" ? null : format,
  };

  if (els.manualSubmit) els.manualSubmit.disabled = true;
  try {
    // The ISBN is only looked up when the user typed one: an add
    // without ISBN never touches the network (AC-B08).
    const metadata = await resolveManualIsbn(typed.isbn);
    if (metadata === null) {
      // The lookup failed: the manual add continues with the typed
      // data and a malformed ISBN is dropped (ALG-B05).
      typed.isbn = isStorableIsbn(typed.isbn) ? typed.isbn : "";
    }
    await addManual(buildManualPayload(typed, metadata ?? {}));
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
  rebuildGenreFilter();
  renderLibrary();
  // The count of every shelf («N libros», REQ-B02) depends on the
  // library: it is repainted with every snapshot (T-B11).
  if (collectionsState.loaded) renderCollections(collectionsState.list);

  // The snapshot may arrive after the first render of the results: the
  // visible cards are repainted with the personal data of the library
  // (REQ-CSM-9). The signature avoids a repaint when nothing personal
  // changed (D-CSM-6) and no search request is ever issued.
  const signature = computeLibraryPersonalSignature(library);
  if (signature !== libraryPersonalSignature) {
    libraryPersonalSignature = signature;
    rerenderCatalogCards();
  }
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
  libraryPersonalSignature = "";
  // A pending wait of a previous mount is invalidated (REQ-CSM-2).
  detailOpenToken += 1;
  libraryReadyPromise = new Promise((resolve) => {
    libraryReadyResolve = resolve;
  });
  activeTab = "catalog";
  // The guard token is never reset: bumping it invalidates the
  // requests still in flight from a previous mount (F-B02).
  invalidateCatalogRequests();
  cardCounter = 0;
  lastCatalogAction = null;
  catalogRetryButton = null;
  catalogRetryBusy = false;
  els.status = null;
  els.detailNotesRetry = null;
  notesState = createNotesState();
  notesToken = 0;
  noteRowCleanups = [];
  collectionsState = createCollectionsState();
  collectionCancelButton = null;
  libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
  debouncedLibrarySearch = null;

  setupTabs();
  setupCatalog();
  setupLibraryControls();
  setupPendingFilter();
  setupCollections();
  setupManualForm();
  setupDetailDialog();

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
  if (debouncedLibrarySearch && debouncedLibrarySearch.cancel) {
    debouncedLibrarySearch.cancel();
  }
  if (detailUnsubscribe) {
    detailUnsubscribe();
    detailUnsubscribe = null;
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
  clearCards(els.libraryGrid);
  clearNoteRows();
  notesState = createNotesState();
  notesToken = 0;
  collectionsState = createCollectionsState();
  collectionCancelButton = null;
  clearNode(els.collectionsList);
  library = [];
  addedItems = [];
  libraryLoaded = false;
  libraryPersonalSignature = "";
  // A pending wait of the unmounted view is invalidated (REQ-CSM-2).
  detailOpenToken += 1;
  if (libraryReadyResolve) {
    const resolve = libraryReadyResolve;
    libraryReadyResolve = null;
    resolve(null);
  }
  libraryReadyPromise = null;
  activeTab = "catalog";
  invalidateCatalogRequests();
  lastCatalogAction = null;
  catalogRetryButton = null;
  catalogRetryBusy = false;
  els.status = null;
  els.detailNotesRetry = null;
  libraryFilters = { ...DEFAULT_LIBRARY_FILTERS };
  debouncedLibrarySearch = null;
}
