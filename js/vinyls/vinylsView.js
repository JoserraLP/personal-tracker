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
//   - T-V11 (UI-V09, ALG-V13, DB-V01, REQ-V09): the «Tracklist» block of
//     the detail: the counter («N pistas»), the rows (position, title
//     and duration), the star of the favorite (`aria-pressed`) that
//     toggles `isFavoriteTrack` of the entry immediately (AC-V19) and
//     the «Editar canciones» button (the rows of the editor belong to
//     T-V12).
//   - T-V12 (UI-V10, UI-V11, ALG-V09, ALG-V13): «Mis Estanterías» (the
//     creation, the rename, the description, the deletion with its
//     in-panel confirmation, the count «N vinilos» and the click that
//     filters «Mi Colección») and the full editor
//     `<dialog id="vinyl-edit">` (the live cover preview with the
//     ≤900 KB guard, the pasted tracklist and the editable song rows).
//
// Conventions: ESM module, English identifiers and comments, Spanish
// (es-ES) user-facing strings, UTF-8 without BOM. Every listener
// registered here is removed again by `unmountVinyls`.
// =============================================================

import {
  attachCoverDataUrl,
  isDiscogsConfigured,
  searchVinyls,
} from "./vinylsApiClient.js";

import {
  CONDITION_LABELS,
  DECADE_OPTIONS,
  NOTE_CATEGORY_LABELS,
  OWNERSHIP_LABELS,
  SECTION,
  SORT_OPTIONS,
  VINYL_FORMAT_LABELS,
  addTracksFromText,
  computeVinylsStats,
  filterVinyls,
  findDuplicateVinyl,
  isPending,
  mergeCatalogWithLibraryItem,
  parsePrice,
  parseReleaseYear,
  parseRpm,
  parseUserRating,
  pendingFilter,
  sortVinyls,
  subscribePendingFilter,
  togglePendingFilter,
} from "./vinylsState.js";

import * as vinylsRepository from "./vinylsRepository.js";

// Shared state of the experiences (REQ-UI-03, AC-UI-03-c): the artist
// and its vinyls are matched with the same pure function that
// `experiencesView.js` uses, so both views read the same data.
import { matchVinylsByArtistName } from "../experiences/experiencesState.js";

import { showToast } from "../ui/toast.js";

import { validateCoverUrl, resolveCoverUrl } from "../ui/urlCover.js";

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

/**
 * Label of the «Añadir a biblioteca» button of the header of the
 * detail (UI-CX02, REQ-CX02). The text is literal: it is the same
 * label of the other sections.
 */
const DETAIL_ADD_LABEL = "Añadir a biblioteca";

/** Label of the add button while the write is in flight. */
const ADDING_LABEL = "Añadiendo…";

/** Label of the add button of a release already in the collection (AC-V38). */
const IN_COLLECTION_LABEL = "En colección";

/**
 * Star of the favorite marker of the catalog cards (REQ-CSM-3): the
 * marker of the tracked releases shows the state of the favorite.
 */
const FAVORITE_STAR = "★";

/**
 * Scale of the rating of `vinyls` (0-10), shown on the catalog cards
 * of the tracked releases (REQ-CSM-3, tabla R1b).
 */
const RATING_MAX_LABEL = "/10";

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

/* ------------------------------------------------------------------ */
/* Notes block (UI-V07, UI-V08, ALG-V08, T-V10)                         */
/* ------------------------------------------------------------------ */

/** Value of the filter that shows every note (ALG-V08). */
const NOTES_FILTER_ALL = "all";

/** Value of the filter that shows only the pinned notes (ALG-V08). */
const NOTES_FILTER_PINNED = "pinned";

/** Category used when the form does not choose one (ALG-V08). */
const NOTES_DEFAULT_CATEGORY = "listening";

/** Validation message of an empty note (AC-V20). */
const NOTE_CONTENT_ERROR_MESSAGE = "Escribe la nota.";

/** Error shown when the notes cannot be read (UI-V07). */
const NOTES_LOAD_ERROR_MESSAGE =
  "No se pudieron cargar las notas. Inténtalo de nuevo.";

/** Empty state of a vinyl without notes (UI-V07). */
const NOTES_EMPTY_MESSAGE = "Todavía no hay notas en este vinilo.";

/** Empty state of a filter without results (UI-V07). */
const NOTES_FILTER_EMPTY_MESSAGE = "No hay notas fijadas todavía.";

/** Error shown when a note cannot be written (AC-V20, AC-V21). */
const NOTE_WRITE_ERROR_MESSAGE = "No se pudo guardar la nota.";

/** Error shown when a note cannot be deleted (AC-V21). */
const NOTE_DELETE_ERROR_MESSAGE = "No se pudo eliminar la nota.";

/** Error shown when the notes of the repository are not available (T-V06). */
const NOTES_UNAVAILABLE_MESSAGE =
  "Las notas no están disponibles todavía.";

/** Label of the retry button of a failed notes load (UI-V07). */
const NOTES_RETRY_LABEL = "Reintentar";

/* ------------------------------------------------------------------ */
/* Tracklist block (UI-V09, ALG-V13, T-V11)                             */
/* ------------------------------------------------------------------ */

/** Empty state of a vinyl without tracklist (UI-V09). */
const TRACKLIST_EMPTY_MESSAGE =
  "Sin tracklist importado. Edítalo desde el editor.";

/**
 * Empty state of a release of the catalog without tracklist (UI-V09):
 * the copy never mentions the editor, because a release that is not
 * in the collection yet has no editor to open.
 */
const TRACKLIST_EMPTY_CATALOG_MESSAGE = "Sin tracklist importado.";

/** Error shown when the favorite of a track cannot be persisted (AC-V19). */
const TRACKLIST_WRITE_ERROR_MESSAGE =
  "No se pudo actualizar la pista favorita.";

/** Error shown when the repository cannot write the tracklist (T-V06). */
const TRACKLIST_UNAVAILABLE_MESSAGE =
  "Las canciones no están disponibles todavía.";

/** Accessible name of the star of a track that is not a favorite. */
const TRACK_FAVORITE_LABEL = "Marcar la pista como favorita";

/** Accessible name of the star of a track that is already a favorite. */
const TRACK_UNFAVORITE_LABEL = "Quitar la pista de favoritas";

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
/* Shelves (UI-V10, ALG-V09, REQ-V12, T-V12)                            */
/* ------------------------------------------------------------------ */

/** Error shown when the name of a shelf is empty (AC-V23). */
const COLLECTION_NAME_REQUIRED_MESSAGE =
  "El nombre de la estantería es obligatorio.";

/** Error shown when a shelf with the same name already exists (AC-V23). */
const COLLECTION_DUPLICATE_NAME_MESSAGE =
  "Ya existe una estantería con ese nombre.";

/** Notice shown after a shelf is created (AC-V23). */
const COLLECTION_CREATED_MESSAGE = "Estantería creada.";

/** Notice shown after the changes of a shelf are saved (AC-V23). */
const COLLECTION_UPDATED_MESSAGE = "Estantería actualizada.";

/** Notice shown after a shelf is deleted (AC-V23). */
const COLLECTION_DELETED_MESSAGE = "Estantería eliminada.";

/** Error shown when a shelf cannot be written (AC-V23). */
const COLLECTION_SAVE_ERROR_MESSAGE = "No se pudo guardar la estantería.";

/** Error shown when a shelf cannot be deleted (AC-V23). */
const COLLECTION_DELETE_ERROR_MESSAGE = "No se pudo eliminar la estantería.";

/** Error shown when the shelves cannot be read (DB-V03). */
const COLLECTION_LOAD_ERROR_MESSAGE =
  "No se pudieron cargar tus estanterías.";

/** Label of the delete button of a shelf before the confirmation. */
const COLLECTION_DELETE_LABEL = "Eliminar";

/** Label of the delete button of a shelf while it waits the confirmation. */
const COLLECTION_DELETE_CONFIRM_LABEL = "Confirmar";

/** Label of the button that cancels the edition of a shelf. */
const COLLECTION_CANCEL_LABEL = "Cancelar";

/** Title of the form of the shelves in «create» mode (UI-V10). */
const COLLECTION_FORM_CREATE_TITLE = "Nueva estantería";

/** Title of the form of the shelves in «edit» mode (UI-V10). */
const COLLECTION_FORM_EDIT_TITLE = "Editar estantería";

/** Label of the submit button of the shelves in «create» mode (UI-V10). */
const COLLECTION_SUBMIT_CREATE_LABEL = "Crear estantería";

/** Label of the submit button of the shelves in «edit» mode (UI-V10). */
const COLLECTION_SUBMIT_EDIT_LABEL = "Guardar cambios";

/** Notice shown while a shelf is being edited (UI-V10). */
const COLLECTION_EDITING_MESSAGE =
  "Edita el nombre y la descripción de la estantería.";

/** Notice shown while a deletion waits for the confirmation (AC-V23). */
const COLLECTION_DELETE_ASK_MESSAGE =
  "Pulsa «Confirmar» para eliminar la estantería o «Cancelar» para conservarla.";

/* ------------------------------------------------------------------ */
/* Editor (UI-V11, ALG-V13, REQ-V18, T-V12)                             */
/* ------------------------------------------------------------------ */

/** Error shown when the file of the cover is not an image (AC-V40). */
const EDIT_COVER_INVALID_MESSAGE =
  "El archivo elegido no es una imagen. Elige una imagen de la portada.";

/**
 * Error shown when the image of the cover still weighs more than
 * 900 KB after being compressed (AC-V42, D-V15). The text is the one
 * of the spec and the one of the repository.
 */
const EDIT_COVER_TOO_LARGE_MESSAGE =
  "La imagen es demasiado grande. Usa una de menos de 900 KB.";

/** Error shown when the pasted list brings no song (ALG-V13). */
const EDIT_TRACKS_EMPTY_MESSAGE =
  "No hay canciones en el listado pegado. Escribe una canción por línea.";

/** Notice shown after the pasted list adds its songs (ALG-V13). */
const EDIT_TRACKS_ADDED_MESSAGE = "Canciones añadidas al listado.";

/* ------------------------------------------------------------------ */
/* Artist profile (REQ-UI-03, AC-UI-03-a, AC-UI-03-b, AC-UI-03-c)      */
/* ------------------------------------------------------------------ */

/** Accessible title of the dialog of the profile of an artist. */
const ARTIST_PROFILE_TITLE = "Perfil del artista";

/** Label of the close button of the profile. */
const ARTIST_PROFILE_CLOSE_LABEL = "Cerrar";

/** Placeholder shown when the artist has no image (AC-UI-03-b). */
const ARTIST_PROFILE_NO_IMAGE_LABEL = "Sin imagen";

/** Title of the section of the matched vinyls. */
const ARTIST_PROFILE_VINYLS_TITLE = "Vinilos";

/** Title of the section of the related experiences. */
const ARTIST_PROFILE_EXPERIENCES_TITLE = "Experiencias relacionadas";

/** Empty state of an artist without matched vinyls (AC-UI-03-a). */
const ARTIST_PROFILE_EMPTY_VINYLS_MESSAGE = "Sin vinilos emparejados.";

/** Empty state of an artist without related experiences (AC-UI-03-a). */
const ARTIST_PROFILE_EMPTY_EXPERIENCES_MESSAGE = "Sin experiencias relacionadas.";

/** Message shown while the experiences of the profile are read. */
const ARTIST_PROFILE_LOADING_MESSAGE = "Cargando experiencias…";

/** Label of a matched vinyl without title. */
const ARTIST_PROFILE_UNTITLED_VINYL_MESSAGE = "Vinilo sin título";

/** Label of a related experience without title. */
const ARTIST_PROFILE_UNTITLED_EXPERIENCE_MESSAGE = "Experiencia sin título";

/**
 * Accessible name of the artist line of a card (REQ-UI-03): the line
 * opens the profile of the artist.
 */
const ARTIST_PROFILE_TRIGGER_LABEL = "Ver perfil de";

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

/** Lazy read of the notes of a vinyl (ALG-V08, AC-V39). */
const loadNotes = resolveRepositoryFunction(["loadNotes"]);

/** Creation of a note (ALG-V08, AC-V20). */
const addNote = resolveRepositoryFunction(["addNote"]);

/** Immediate pin toggle of a note (ALG-V08, AC-V21). */
const toggleNotePin = resolveRepositoryFunction(["toggleNotePin"]);

/** Immediate deletion of a note (ALG-V08, AC-V21). */
const deleteNote = resolveRepositoryFunction(["deleteNote"]);

/** Immediate favorite toggle of a track (ALG-V13, AC-V19). */
const toggleTrackFavorite = resolveRepositoryFunction(["toggleTrackFavorite"]);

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

/** Creation of a shelf with the duplicate name check (ALG-V09, AC-V23). */
const createCollection = resolveRepositoryFunction(["createCollection"]);

/** Rename and description of a shelf (ALG-V09, AC-V23). */
const updateCollection = resolveRepositoryFunction(["updateCollection"]);

/** Convenience rename of a shelf (ALG-V09, AC-V23). */
const renameCollection = resolveRepositoryFunction(["renameCollection"]);

/** Deletion of a shelf with the cleanup of its vinyls (ALG-V09, AC-V23). */
const deleteCollection = resolveRepositoryFunction(["deleteCollection"]);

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

/**
 * Repintado de los datos personales de las tarjetas visibles del
 * catálogo (REQ-CSM-9): cuando el snapshot de la biblioteca llega
 * tarde, cada tarjeta registrada vuelve a aplicar la fusión, sin
 * ninguna petición de búsqueda nueva (D-CSM-6).
 * @type {Map<HTMLElement, () => void>}
 */
let catalogCardUpdaters = new Map();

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

/**
 * Release of the catalog that the detail shows and that is not in the
 * collection yet: it is the item that the «Añadir a biblioteca»
 * button of the header writes (UI-CX02). It is `null` when the detail
 * shows a vinyl of the collection.
 * @type {VinylCatalogItem|null}
 */
let detailAddItem = null;

/** @type {boolean} */
let detailAddMounted = false;

/** `true` when the view created the button of the header (UI-CX02). */
let detailAddCreated = false;

/** Guard token of the detail loads (never reset). */
let detailLoadToken = 0;

/**
 * State of the notes block of the detail (UI-V07, T-V10).
 * @returns {{
 *   vinylId: string,
 *   notes: Array<Record<string, unknown>>,
 *   filter: string,
 *   loading: boolean,
 *   failed: boolean
 * }}
 */
function createNotesState() {
  return {
    vinylId: "",
    notes: [],
    filter: NOTES_FILTER_ALL,
    loading: false,
    failed: false,
  };
}

/** @type {ReturnType<typeof createNotesState>} */
let notesState = createNotesState();

/** Guard token of the notes requests (never reset). */
let notesToken = 0;

/** Cleanups of the listeners owned by the note rows (UI-V08). */
let notesScope = [];

/** Buttons of the note rows by note id (UI-V08). */
let noteButtons = new Map();

/** Notes with a write in flight (their buttons are disabled). */
let notesBusy = new Set();

/** `true` while the retry of a failed notes load is in flight. */
let notesRetryBusy = false;

/**
 * State of the tracklist block of the detail (UI-V09, T-V11). The
 * tracklist lives embedded in the document of the vinyl (DB-V01,
 * REQ-V09), so it is never read with an extra query.
 * @returns {{
 *   vinylId: string,
 *   tracks: Array<Record<string, unknown>>
 * }}
 */
function createTracklistState() {
  return {
    vinylId: "",
    tracks: [],
  };
}

/** @type {ReturnType<typeof createTracklistState>} */
let tracklistState = createTracklistState();

/** Cleanups of the listeners owned by the track rows (UI-V09). */
let tracklistScope = [];

/** Tracks with a write in flight (their star is disabled). */
let trackBusy = new Set();

/**
 * Id of the vinyl edited in the `#vinyl-edit` dialog (UI-V11). It is
 * empty when the dialog creates a new vinyl (T-V07).
 */
let editingVinylId = "";

/**
 * State of «Mis Estanterías» (UI-V10, T-V12): the shelves of the
 * user, the shelf being edited and the shelf whose deletion waits for
 * its confirmation.
 * @returns {{
 *   list: Array<Record<string, unknown>>,
 *   editingId: string,
 *   pendingDeleteId: string,
 *   busy: boolean
 * }}
 */
function createCollectionsState() {
  return {
    list: [],
    editingId: "",
    pendingDeleteId: "",
    busy: false,
  };
}

/** @type {ReturnType<typeof createCollectionsState>} */
let collectionsState = createCollectionsState();

/**
 * State of the editor `<dialog id="vinyl-edit">` (UI-V11, T-V12): the
 * editable songs and the Data URL of the chosen cover.
 * @returns {{
 *   tracks: Array<Record<string, unknown>>,
 *   coverDataUrl: string|null,
 *   coverPreviewUrl: string
 * }}
 */
function createEditorState() {
  return {
    tracks: [],
    coverDataUrl: null,
    coverPreviewUrl: "",
  };
}

/** @type {ReturnType<typeof createEditorState>} */
let editorState = createEditorState();

/**
 * Token of the editor (UI-V11, T-V12). It invalidates the pending
 * cover reads: when the editor is reset, closed or reused for another
 * vinyl, the answer of the file that is being read is discarded.
 */
let editorToken = 0;

/**
 * `<dialog>` of the profile of an artist (REQ-UI-03, AC-UI-03-c). It
 * is created on the fly and it never lives twice in the DOM: a second
 * open rebuilds its content.
 * @type {HTMLDialogElement|null}
 */
let artistProfileDialog = null;

/**
 * Listeners of the content of the profile of an artist (REQ-UI-03).
 * @type {Array<() => void>}
 */
let artistProfileScope = [];

/**
 * Listeners of the `<dialog>` of the profile of an artist (REQ-UI-03).
 * @type {Array<() => void>}
 */
let artistProfileDialogScope = [];

/**
 * List of the related experiences of the profile of an artist
 * (REQ-UI-03). It is filled when the experiences are read.
 * @type {HTMLElement|null}
 */
let artistProfileExperiencesList = null;

/**
 * Guard token of the profile of an artist (REQ-UI-03). It invalidates
 * the answers that arrive after another profile was opened or after
 * the view was unmounted.
 */
let artistProfileToken = 0;

/**
 * Provider of the data of the profile of an artist (REQ-APP-01).
 *
 * The view never reads the repository of the experiences by itself: the
 * shell injects the provider (`app.js`), which resolves the vinyls and
 * the experiences of the artist. The view only consumes the
 * `experiences` part of that data.
 *
 * @type {null | ((artist: { name?: string }) => Promise<{ vinyls?: Array<Record<string, unknown>>, experiences?: Array<Record<string, unknown>> }>)}
 */
let vinylsArtistProfileExperiencesProvider = null;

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
    catalogCardUpdaters.delete(card);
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

  // Chip «Pendientes» de «Mi Colección» (UI-CX06, REQ-CX05, D-CX01):
  // it is located by its attribute, since `index.html` gives it no
  // stable id, and it is the only chip of the vinyls section.
  els.pendingFilterChip = els.root
    ? els.root.querySelector('[data-pending-filter="vinyls"]')
    : null;

  // Shelves (UI-V10, T-V12).
  els.collectionsForm = byId("vinyls-collections-form");
  els.collectionsName = byId("vinyls-collection-name");
  els.collectionsDescription = byId("vinyls-collection-description");
  els.collectionsSubmit = byId("vinyls-collection-submit");
  els.collectionsList = byId("vinyls-collections-list");
  els.collectionsEmpty = byId("vinyls-collections-empty");

  // The messages of the shelves are created by the view: `index.html`
  // only ships the empty state of the list.
  els.collectionsError = null;
  els.collectionsStatus = null;
  els.collectionsCancel = null;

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

  // Detail dialog (UI-V07, UI-V08, T-V10): the notes block.
  els.detailNotes = byId("vinyl-detail-notes");
  els.detailNotesCount = byId("vinyl-detail-notes-count");
  els.detailNotesFilter = byId("vinyl-detail-notes-category-filter");
  els.detailNotesError = byId("vinyl-detail-notes-error");
  els.detailNotesEmpty = byId("vinyl-detail-notes-empty");
  els.detailNotesFilterEmpty = byId("vinyl-detail-notes-filter-empty");
  els.detailNotesList = byId("vinyl-detail-notes-list");
  els.noteForm = byId("vinyls-note-form");
  els.noteCategory = byId("vinyls-note-category");
  els.noteTrackRef = byId("vinyls-note-trackref");
  els.noteContent = byId("vinyls-note-content");
  els.noteError = byId("vinyls-note-error");
  els.noteSubmit = byId("vinyls-note-submit");
  els.noteTemplate = byId("vinyl-note-row-template");

  // Detail dialog (UI-V09, T-V11): the tracklist block.
  els.detailTracklist = byId("vinyl-detail-tracklist");
  els.detailTracklistCount = byId("vinyl-detail-tracklist-count");
  els.detailTracklistEmpty = byId("vinyl-detail-tracklist-empty");
  els.detailTracklistList = byId("vinyl-detail-tracklist-list");
  els.detailTracklistEdit = byId("vinyl-detail-tracklist-edit");
  els.trackTemplate = byId("vinyl-track-row-template");

  // The retry button of a failed notes load is created by the view
  // (the stable ids of `index.html` are never invented here).
  els.detailNotesRetry = null;

  // The messages of the detail are created by the view (the stable ids
  // of `index.html` are never invented here).
  els.detailError = null;
  els.detailNotice = null;

  // The «Añadir a biblioteca» button of the header (UI-CX02) is
  // created by the view too: it lives in the header of the dialog.
  els.detailAdd = null;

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
  els.editCoverFile = byId("vinyl-edit-cover-file");
  els.editCoverPreview = byId("vinyl-edit-cover-preview");
  els.editCoverError = byId("vinyls-cover-error");
  els.editTracksText = byId("vinyl-edit-tracks-text");
  els.editTracksApply = byId("vinyl-edit-tracks-apply");
  els.editTracksAdd = byId("vinyl-edit-tracks-add");
  els.editTracksList = byId("vinyl-edit-tracks-list");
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

  // The shelves panel paints its own list (T-V12).
  if (key === "collections") renderCollections(collectionsState.list);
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
 * Resolver de la biblioteca para el catálogo (tabla R1a, D-CSM-4):
 * el predicado de deduplicación `findDuplicateVinyl` (ALG-V10)
 * decide la entrada, primero en el snapshot y después en los discos
 * añadidos durante la sesión (AC-V38).
 *
 * El helper puro del estado invoca al resolver como
 * `resolveLibraryEntry(String(externalId), catalogItem)`: el primer
 * argumento es el identificador de catálogo canónico y el segundo es
 * el item remoto, que es lo que necesita el predicado.
 *
 * @param {Record<string, unknown>} candidate
 * @returns {Record<string, unknown>|undefined}
 */
function resolveLibraryEntry(candidate) {
  const inLibrary = findDuplicateVinyl(library, candidate);
  if (inLibrary) return inLibrary;
  const inAdded = findDuplicateVinyl(addedItems, candidate);
  return inAdded === null ? undefined : inAdded;
}

/**
 * `docId` del documento de la biblioteca que corresponde a un item del
 * catálogo (REQ-CSM-2): solo el snapshot persistido tiene id de
 * documento; los discos añadidos durante la sesión todavía no lo
 * tienen.
 *
 * @param {Record<string, unknown>} candidate
 * @returns {string}
 */
function resolveLibraryDocId(candidate) {
  const entry = findDuplicateVinyl(library, candidate);
  if (entry === null) return "";
  return trimmedText(entry.id);
}

/**
 * Datos personales de la biblioteca para un item del catálogo
 * (REQ-CSM-3, AC-CSM-5): la fusión se hace UNA vez por item, al
 * construir el modelo de la tarjeta, y nunca por repintado (C-1).
 *
 * @param {Record<string, unknown>} candidate
 * @returns {{ tracked: boolean, status: string|null, rating: number|null, isFavorite: boolean, docId: string }}
 */
function mergeCatalogPersonalData(candidate) {
  const merged = mergeCatalogWithLibraryItem(candidate, (externalId, item) =>
    resolveLibraryEntry(item)
  );
  const entry = merged.libraryItem;
  if (entry === null) {
    return {
      tracked: false,
      status: null,
      rating: null,
      isFavorite: false,
      docId: "",
    };
  }
  return {
    tracked: merged.isTracked,
    status: typeof entry.status === "string" ? entry.status : null,
    rating: typeof entry.rating === "number" ? entry.rating : null,
    isFavorite: entry.isFavorite === true,
    docId: typeof entry.docId === "string" ? entry.docId : "",
  };
}

/**
 * Elemento del rating de una tarjeta del catálogo (REQ-CSM-3): la
 * plantilla de `index.html` no lo trae, así que la vista lo crea con
 * el estilo de las insignias ya existente.
 *
 * @param {HTMLElement|null} root
 * @param {HTMLElement|null} anchor
 * @returns {HTMLElement|null}
 */
function ensureCatalogRatingElement(root, anchor) {
  if (!root) return null;
  const existing = findRole(root, "rating");
  if (existing) return existing;
  const node = document.createElement("span");
  node.className = "vinyl-card__price vinyl-card__rating";
  node.setAttribute("data-vinyl-role", "rating");
  node.hidden = true;
  const host = anchor && anchor.parentElement ? anchor.parentElement : root;
  host.appendChild(node);
  return node;
}

/**
 * Aplica los datos personales de la biblioteca a una tarjeta del
 * catálogo (REQ-CSM-3, AC-CSM-5): badge de estado, rating y marcador
 * de favorito. El indicador «en tu biblioteca» lo repinta
 * `refreshCatalogAddButtons` (el botón «Añadir»).
 *
 * @param {{ status: HTMLElement|null, rating: HTMLElement|null, favorite: HTMLElement|null }} elements
 * @param {{ tracked: boolean, status: string|null, rating: number|null, isFavorite: boolean, docId: string }} personal
 * @returns {void}
 */
function applyCatalogPersonalData(elements, personal) {
  const statusElement = elements.status;
  if (statusElement) {
    const label = ownershipLabel(personal.status);
    setText(statusElement, label);
    setVisible(statusElement, label !== EMPTY_VALUE);
    if (label !== EMPTY_VALUE) {
      statusElement.setAttribute("data-status", String(personal.status));
    } else {
      statusElement.removeAttribute("data-status");
    }
  }

  const ratingElement = elements.rating;
  if (ratingElement) {
    const rating = personal.rating;
    const text =
      typeof rating === "number" && Number.isFinite(rating)
        ? `${FAVORITE_STAR} ${rating}${RATING_MAX_LABEL}`
        : "";
    setText(ratingElement, text);
    setVisible(ratingElement, text !== "");
  }

  const favoriteElement = elements.favorite;
  if (favoriteElement) {
    // The marker of the favorite is READ-ONLY in the catalog (the
    // accepted decision of REQ-CSM-3): it shows the state of the
    // tracked release and it never writes on Firestore.
    const marker = personal.tracked && personal.isFavorite;
    setVisible(favoriteElement, marker);
    favoriteElement.disabled = true;
    applyFavoriteState(favoriteElement, marker);
  }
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

  // The artist line is born inside the main button of the card. It is
  // moved next to it (same order, same look) so it can be a control
  // of its own: a control inside a button is invalid, and the click
  // would activate the card instead of the profile (REQ-UI-03).
  if (
    artistElement &&
    openElement &&
    artistElement.parentElement === openElement &&
    openElement.parentElement
  ) {
    openElement.parentElement.insertBefore(
      artistElement,
      openElement.nextSibling
    );
  }

  // Personal data of the library for the cards of the catalog
  // (REQ-CSM-3, AC-CSM-5): the merge happens ONCE, when the model of
  // the card is built, and never per repaint (C-1).
  const personal = mode === "catalog" ? mergeCatalogPersonalData(source) : null;
  const ratingElement =
    mode === "catalog" ? ensureCatalogRatingElement(root, statusElement) : null;

  const title = trimmedText(source.title) || EMPTY_VALUE;
  const artist = trimmedText(source.artist);
  const releaseYear =
    typeof source.releaseYear === "number" && Number.isFinite(source.releaseYear)
      ? String(source.releaseYear)
      : EMPTY_VALUE;

  if (artistElement) {
    setText(artistElement, artist);
    // The artist line opens the profile of the artist (REQ-UI-03): it
    // is a button-like element with its accessible name, and its
    // listener belongs to the scope of the card.
    if (artist !== "") {
      setupArtistProfileTrigger(artistElement, artist, source, scope);
    }
  }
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
  // the collection; the format is metadata of the release. In the
  // catalog the badge shows the state of the tracked release
  // (REQ-CSM-3).
  if (statusElement && mode !== "catalog") {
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
    if (mode === "catalog") {
      catalogItems.set(addElement, source);
      // The state of the button is exposed through data attributes: the
      // marker of the add button, its idle label, the release and the
      // busy state (D-SAS-05). The cards of the collection never write
      // on them (T-V08).
      addElement.setAttribute("data-add-button", "");
      addElement.setAttribute("data-add-label", ADD_LABEL);
      addElement.setAttribute("data-item-key", String(cardKey(item)));
      addElement.setAttribute("data-busy", "false");
    }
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
    if (mode === "catalog") {
      // The favorite of the cards of the catalog is a READ-ONLY
      // marker (REQ-CSM-3, decisión aceptada): the button is disabled
      // and it never writes on Firestore from a search card.
      favoriteElement.disabled = true;
    } else {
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
  }

  // The personal data of the library is painted from the first render
  // of the card (REQ-CSM-3, AC-CSM-5).
  if (mode === "catalog" && personal) {
    applyCatalogPersonalData(
      { status: statusElement, rating: ratingElement, favorite: favoriteElement },
      personal
    );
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

  if (mode === "catalog") {
    // The card is registered to be repainted when the snapshot of the
    // library arrives late (REQ-CSM-9): the merge is applied again
    // and no search request is made.
    catalogCardUpdaters.set(card, () => {
      applyCatalogPersonalData(
        {
          status: statusElement,
          rating: ratingElement,
          favorite: favoriteElement,
        },
        mergeCatalogPersonalData(source)
      );
    });
  }

  return card;
}

/**
 * Repaints the visible cards of the catalog when the snapshot of the
 * library arrives late (REQ-CSM-9): the fusion is applied again to
 * the registered cards and NO new search request is made (D-CSM-5,
 * D-CSM-6). The repaint never writes on the library, so it cannot
 * feed itself.
 *
 * @returns {void}
 */
function refreshCatalogCards() {
  if (catalogCardUpdaters.size === 0) return;
  for (const update of Array.from(catalogCardUpdaters.values())) {
    try {
      update();
    } catch (error) {
      // A failed repaint never breaks the subscription.
    }
  }
}

/**
 * Refreshes the «Añadir» buttons of the visible catalog cards
 * (AC-V38, D-SAS-05): the buttons are found by their marker and
 * their state is read from the data attributes, so the refresh never
 * re-renders the grid.
 * @param {HTMLElement} [root] Scope of the search.
 * @returns {void}
 */
function refreshCatalogAddButtons(root = els.root) {
  const scope = root || els.root;
  if (!scope) return;
  const buttons = scope.querySelectorAll("[data-add-button]");
  buttons.forEach((button) => {
    // A button with a write in flight is not touched (AC-SAS-01c).
    if (button.getAttribute("data-busy") === "true") return;
    const item = catalogItems.get(button);
    let inCollection = false;
    try {
      if (item !== undefined) {
        // The cards of the catalog decide with the dedup predicate
        // (ALG-V10): the key of a catalog item is not the id of the
        // document of the library.
        inCollection = isInCollection(item);
      } else {
        const key = String(button.getAttribute("data-item-key") || "");
        const inAdded =
          Array.isArray(addedItems) &&
          addedItems.some((it) => String(it.id) === key);
        const inLibrary =
          Array.isArray(library) && library.some((it) => String(it.id) === key);
        inCollection = key !== "" && (inAdded || inLibrary);
      }
    } catch (error) {
      inCollection = false;
    }
    // The button is always operative again once the write is
    // resolved (AC-SAS-01a): the label carries the state of the
    // release («En colección»).
    button.disabled = false;
    button.textContent = inCollection
      ? IN_COLLECTION_LABEL
      : button.getAttribute("data-add-label") || ADD_LABEL;
    if (inCollection) button.setAttribute("data-in-library", "");
    else button.removeAttribute("data-in-library");
  });
}

/**
 * Adds a catalog release to the collection with the defaults of
 * AC-V09 (`ownershipStatus:"owned"`, `acquiredAt` today, `currency:
 * "EUR"`, …). The defaults belong to the repository (ALG-V12); the
 * view only triggers the write and reflects the result (AC-V38).
 *
 * The same handler serves the «Añadir» button of the catalog cards
 * and the «Añadir a biblioteca» button of the detail (UI-CX02): the
 * release is always resolved from the registry of the buttons.
 *
 * @param {HTMLElement} button
 * @param {Object} [options]
 * @param {string} [options.idleLabel] Label of the button when it is
 *   operative again.
 * @param {string} [options.busyLabel] Label of the button while the
 *   write is in flight.
 * @param {(message: string) => void} [options.onError] Where the
 *   error is written (the dialog uses its own inline error).
 * @param {(docId: string) => void} [options.onSuccess] Called with the
 *   id of the new document after a successful write.
 * @returns {Promise<string>} Id of the document of the collection
 *   ("" when the write failed).
 */
async function handleAddToCollection(button, options = {}) {
  const item = catalogItems.get(button);
  if (!item || !button) return "";

  // The button that triggered the write is captured before the first
  // await: only it is released when the write ends (AC-SAS-01c).
  const trigger = button;
  const idleLabel =
    typeof options.idleLabel === "string"
      ? options.idleLabel
      : trigger.getAttribute("data-add-label") || trigger.textContent || ADD_LABEL;
  const busyLabel =
    typeof options.busyLabel === "string" ? options.busyLabel : ADDING_LABEL;
  const reportError =
    typeof options.onError === "function" ? options.onError : showAlertNotice;

  if (!addFromCatalog) {
    reportError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return "";
  }

  trigger.setAttribute("data-busy", "true");
  trigger.disabled = true;
  trigger.textContent = busyLabel;

  try {
    // The snapshot must be loaded before the add (D-V04, AC-V38):
    // the dedup runs against the complete collection, never against
    // an empty one.
    const snapshot = await ensureLibrarySnapshot();
    const docId = await addFromCatalog(item, snapshot);
    // The release is registered once: the push is idempotent, because
    // the shared handler may have registered it already (D-SAS-05).
    const key = String(cardKey(item));
    if (!addedItems.some((it) => String(it.id) === key)) {
      addedItems.push({ id: key, ...item });
    }
    showStatusNotice(ADD_SUCCESS_MESSAGE);
    refreshCatalogAddButtons(els.root);
    const id = typeof docId === "string" ? docId : "";
    if (typeof options.onSuccess === "function") options.onSuccess(id);
    return id;
  } catch (error) {
    reportError(ADD_ERROR_MESSAGE);
    return "";
  } finally {
    // Only the captured button is released, and it never throws
    // (AC-SAS-01c).
    try {
      trigger.disabled = false;
      trigger.setAttribute("data-busy", "false");
      let inCollection = false;
      try {
        // The dedup predicate decides (ALG-V10): the key of a catalog
        // item is not the id of the document of the library.
        inCollection = isInCollection(item);
      } catch (error) {
        inCollection = false;
      }
      trigger.textContent = inCollection ? IN_COLLECTION_LABEL : idleLabel;
      refreshCatalogAddButtons(els.root);
    } catch (error) {
      // The release of the button must never break the flow.
      void error;
    }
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

  // Discogs is an optional enrichment: without a proxy URL there are
  // zero Discogs requests and the notice explains it (AC-V01).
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
 * Empties the editor of the manual add: the fields, the editable songs
 * and the cover of the previous vinyl are forgotten (UI-V11, T-V12).
 */
function resetManualForm() {
  if (els.editForm && typeof els.editForm.reset === "function") {
    els.editForm.reset();
  }
  setMessage(els.editError, "");
  resetEditorState();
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
  // The token invalidates the cover reads that are still in flight.
  editorToken += 1;
  editingVinylId = "";
  if (!els.editDialog) return;
  if (typeof els.editDialog.close === "function" && els.editDialog.open) {
    els.editDialog.close();
  }
}

/**
 * Builds the payload of the manual add (ALG-V12, DB-V01, UI-V11). The
 * editable songs and the Data URL of the cover are added when they are
 * not empty.
 * @returns {{artist: string, title: string, releaseYear: number|null, label: string|null, catalogNumber: string|null, barcode: string|null, vinylFormat: string|null, rpm: number|null, country: string|null, genres: string[], coverUrl: string|null, coverDataUrl?: string, tracklist?: Array<{position: string|null, title: string, duration: string|null}>}}
 */
function buildManualPayload() {
  // The external cover URL is only persisted when it is a valid
  // `https:` URL (UI-CX05, ALG-CX03-R1..R4): the normalized URL is
  // stored and an invalid value is never written (ALG-CX03-R4).
  const coverUrlValue = trimmedText(controlValue(els.editCoverUrl));
  let coverUrl = null;
  if (coverUrlValue !== "") {
    const validation = validateCoverUrl(coverUrlValue);
    if (validation.ok) coverUrl = validation.url.href;
  }

  const payload = {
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
    coverUrl,
  };

  // The cover file is sent as a Data URL of at most 900 KB (AC-V40,
  // AC-V42, ALG-V13).
  const coverDataUrl = editorState.coverDataUrl;
  if (typeof coverDataUrl === "string" && coverDataUrl !== "") {
    payload.coverDataUrl = coverDataUrl;
  }

  // The editable songs of the editor (UI-V11, ALG-V13).
  const tracks = readEditableTracks();
  if (tracks.length > 0) payload.tracklist = tracks;

  return payload;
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
    await refreshLibrary();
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
  // The visible cards of the catalog are repainted with the personal
  // data of the snapshot that has just arrived (REQ-CSM-9): no new
  // search request is made.
  refreshCatalogCards();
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
  let filtered = filterVinyls(library, {
    query: filters.query,
    status: filters.status,
    vinylFormat: filters.vinylFormat,
    decadeId: filters.decadeId,
    collection: filters.collection,
  });

  // Chip «Pendientes» (UI-CX06, REQ-CX05, D-CX02): the filter is
  // composed with the combinable filters through `isPending` (AND).
  if (pendingFilter) {
    filtered = filtered.filter((item) => isPending(SECTION, item));
  }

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
  // The shelves panel shows the same list (T-V12).
  renderCollections(shelves);
}

/**
 * Shows the error of the shelves in Spanish (DB-V03).
 * @param {unknown} error
 */
function handleShelvesError(error) {
  setMessage(els.collectionError, SHELVES_ERROR_MESSAGE);
  // The panel of «Mis Estanterías» explains the same failure (T-V12).
  setMessage(els.collectionsError, SHELVES_ERROR_MESSAGE);
}

/**
 * Reads the shelves once (used when there is no subscription).
 * @returns {Promise<void>}
 */
async function loadShelves() {
  const token = ++shelvesToken;
  if (!listCollections) {
    renderCollections(collectionsState.list);
    return;
  }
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
 * Reloads the shelves of the user and repaints the panel of
 * «Mis Estanterías» and the shelf filter of «Mi Colección» (T-V12).
 * @returns {Promise<void>}
 */
async function refreshCollections() {
  await loadShelves();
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
 * Reflects the state of the filter in the chip: `aria-pressed` shows
 * whether the filter of pending items is active (UI-CX06, D-CX02).
 * @returns {void}
 */
function syncPendingFilterChip() {
  const chip = els.pendingFilterChip;
  if (!chip) return;
  chip.setAttribute("aria-pressed", pendingFilter ? "true" : "false");
}

/**
 * Wires the «Pendientes» chip of «Mi Colección»: one tap toggles the
 * filter of `vinylsState.js` (UI-CX06, REQ-CX05, D-CX02) and every
 * change of that state repaints the collection.
 *
 * The subscription is disposed by `unmountVinyls`.
 * @returns {void}
 */
function setupPendingFilter() {
  const chip = els.pendingFilterChip;
  if (!chip) return;

  on(chip, "click", () => {
    togglePendingFilter();
  });

  const unsubscribe = subscribePendingFilter(() => {
    syncPendingFilterChip();
    renderCollection();
  });
  if (typeof unsubscribe === "function") cleanups.push(unsubscribe);

  syncPendingFilterChip();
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

  // «Limpiar filtros» (UI-V05). Clearing also deactivates the chip
  // of pending items (UI-CX06, D-CX02), so no filter survives.
  on(els.collectionClear, "click", () => {
    if (pendingFilter) togglePendingFilter();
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
 * The release of the catalog that the detail shows when it is not in
 * the collection yet. Only the releases of the catalog can be added
 * (`addFromCatalog` writes them).
 * @param {Record<string, unknown>|null} source
 * @returns {VinylCatalogItem|null}
 */
function catalogReleaseOf(source) {
  if (!isPlainObject(source)) return null;
  if (trimmedText(source.discogsReleaseId) !== "") return source;
  if (trimmedText(source.mbid) !== "") return source;
  return null;
}

/**
 * Creates (once) the button «Añadir a biblioteca» of the header of
 * the detail (UI-CX02, REQ-CX02): it is the first child of the
 * header, next to the title, and it offers the release of the catalog
 * that the detail shows.
 *
 * The button is only wired once and it is removed again on unmount,
 * so the dialog never shows two of them.
 *
 * @returns {HTMLElement|null}
 */
function ensureDetailAddButton() {
  if (!els.detailDialog) return null;

  const header = els.detailDialog.querySelector(".vinyl-detail__header");

  // The button of a previous mount is reused when it is still there
  // (`index.html` may ship it too): the dialog never shows two.
  let button = els.detailDialog.querySelector("#vinyl-detail-add");
  if (!button) {
    button = document.createElement("button");
    button.id = "vinyl-detail-add";
    button.type = "button";
    button.className = "btn btn--secondary";
    button.textContent = DETAIL_ADD_LABEL;
    detailAddCreated = true;
  }

  // The state of the button is exposed through data attributes: the
  // idle label, the release and the busy state (UI-CX02).
  button.setAttribute("data-add-button", "");
  button.setAttribute("data-add-label", DETAIL_ADD_LABEL);
  button.setAttribute(
    "data-item-key",
    detailAddItem !== null && detailAddItem.id != null ? String(detailAddItem.id) : ""
  );
  button.setAttribute("data-busy", "false");

  // The button is the first child of the header (UI-CX02). When the
  // header is missing, it is still the first child of the dialog.
  const host = header || els.detailDialog;
  if (host.firstChild !== button) {
    host.insertBefore(button, host.firstChild);
  }

  if (!detailAddMounted) {
    detailAddMounted = true;
    on(button, "click", () => {
      void handleDetailAdd();
    });
    cleanups.push(() => {
      if (detailAddCreated && button.parentNode) {
        button.parentNode.removeChild(button);
      }
      if (els.detailAdd === button) els.detailAdd = null;
    });
  }

  els.detailAdd = button;
  return button;
}

/**
 * Shows the state of the button «Añadir a biblioteca»: it is only
 * offered for a release of the catalog that is not in the collection
 * yet (UI-CX02, AC-V38).
 * @returns {void}
 */
function updateDetailAddButton() {
  const button = ensureDetailAddButton();
  if (!button) return;

  const item = detailAddItem;
  // A release that is already in the collection needs no button: it
  // is the same rule of the catalog cards (AC-V38).
  const canAdd = item !== null && !isInCollection(item);
  setVisible(button, canAdd);
  button.disabled = !canAdd;
  setText(button, DETAIL_ADD_LABEL);
}

/**
 * Adds the release of the detail to the collection (UI-CX02): the
 * flow is the one of the «Añadir» button of the catalog cards, so
 * there is a single write path and no duplicated handler.
 *
 * The success is shown with the shared toast (UI-CX03) and the
 * detail is reopened with the document of the collection, so the
 * tracking of the vinyl becomes operative.
 *
 * @returns {Promise<void>}
 */
async function handleDetailAdd() {
  const button = els.detailAdd;
  const item = detailAddItem;
  if (!button || !item) return;
  if (isInCollection(item)) return;

  // The trigger and its idle label are captured before the first
  // await: the state of the button stays deterministic (UI-CX02).
  const trigger = button;
  const idleLabel =
    trigger.getAttribute("data-add-label") || trigger.textContent || DETAIL_ADD_LABEL;
  const key = String(item.id);

  // The button shows the busy state while the write is in flight.
  trigger.setAttribute("data-busy", "true");
  trigger.disabled = true;
  trigger.textContent = ADDING_LABEL;

  // The registry of the «Añadir» buttons is shared: the handler of
  // the catalog cards resolves the release from it.
  catalogItems.set(button, item);

  let succeeded = false;

  try {
    const docId = await handleAddToCollection(button, {
      idleLabel: DETAIL_ADD_LABEL,
      busyLabel: ADDING_LABEL,
      onError: (message) => {
        showDetailError(message);
      },
      onSuccess: (id) => {
        succeeded = true;
        showToast({ message: ADD_SUCCESS_MESSAGE, kind: "success" });
        updateDetailAddButton();
        // The release is a vinyl of the collection now: the detail is
        // reopened with its document, so the tracking is operative.
        if (id !== "" && (ensureDetailCached || getVinyl)) {
          void openDetail(id, detail.source, detail.trigger);
        }
      },
    });

    // The release is in the collection now: the push is idempotent,
    // because the shared handler may have registered it already.
    if (succeeded || (typeof docId === "string" && docId !== "")) {
      if (!addedItems.some((it) => String(it.id) === key)) {
        addedItems.push({ id: key, ...item });
      }
    }
  } catch (error) {
    // The error of the write is shown in the detail of the release.
    showDetailError(
      error instanceof Error && error.message !== "" ? error.message : ADD_ERROR_MESSAGE
    );
  } finally {
    // Only the captured button is released, and it never throws.
    try {
      trigger.disabled = false;
      trigger.setAttribute("data-busy", "false");
      const inCollection = Array.isArray(addedItems)
        ? addedItems.some((it) => String(it.id) === key) === true
        : false;
      trigger.textContent = inCollection ? IN_COLLECTION_LABEL : idleLabel;
      refreshCatalogAddButtons(els.root);
    } catch (error) {
      // The release of the button must never break the detail.
      void error;
    }
  }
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

  // Cover (AC-V05, D-CX03, UI-CX05): the local field (`coverUrl`) is
  // validated as an `https:` URL (ALG-CX03) and it has priority over
  // the cover of the catalog (Discogs/CAA). A broken cover never shows
  // a broken icon: the container is marked as empty (UI-CX04).
  const localCover = resolveCoverUrl(source.coverUrl, null);
  const rawCover = trimmedText(source.coverUrl);
  const catalogCover = /^https?:\/\//i.test(rawCover) ? rawCover : "";
  const cover =
    trimmedText(source.coverDataUrl) || localCover || catalogCover;
  if (els.detailCover) {
    const image = els.detailCover;
    // The container of the cover is the ancestor `.detail-cover` when
    // it exists and the image itself otherwise.
    const container =
      typeof image.closest === "function"
        ? image.closest(".detail-cover") || image
        : image;

    // The sealed placeholder of an empty cover (UI-CX04).
    const setCoverEmpty = (empty) => {
      if (container.classList && typeof container.classList.add === "function") {
        if (empty) container.classList.add("detail-cover--empty");
        else container.classList.remove("detail-cover--empty");
        return;
      }
      const current =
        typeof container.getAttribute === "function"
          ? String(container.getAttribute("class") || "")
          : "";
      const parts = current
        .split(/\s+/)
        .filter((part) => part !== "" && part !== "detail-cover--empty");
      if (empty) parts.push("detail-cover--empty");
      const value = parts.join(" ");
      if (value === current) return;
      if (typeof container.setAttribute === "function") {
        container.setAttribute("class", value);
      }
      if (typeof container.className === "string") {
        container.className = value;
      }
    };

    if (cover !== "") {
      image.setAttribute("src", cover);
      image.setAttribute(
        "alt",
        title === "" ? "Portada del vinilo" : `Portada de ${title}`
      );
      image.removeAttribute("data-missing");
      // A cover that loads again leaves the empty placeholder.
      setCoverEmpty(false);
    } else {
      image.removeAttribute("src");
      image.setAttribute("alt", "");
      image.setAttribute("data-missing", "true");
    }
    setVisible(image, cover !== "");

    // A cover that cannot be loaded marks its container as empty so
    // the placeholder of the stylesheet replaces the broken image
    // (UI-CX04).
    image.onerror = () => {
      image.setAttribute("data-missing", "true");
      setCoverEmpty(true);
    };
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
  // The notes of the closed vinyl are cleared, so the next detail never
  // shows the notes of another vinyl.
  resetNotes();
  // The tracklist of the closed vinyl is cleared too (AC-V19).
  resetTracklist();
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
    showToast({ message: DETAIL_DISCARD_MESSAGE, kind: "info" });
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
  // The button «Añadir a biblioteca» belongs to the releases of the
  // catalog that are not in the collection yet (UI-CX02).
  detailAddItem = null;
  updateDetailAddButton();
  openDetailDialog();

  if (id === "") {
    // A release of the catalog that is not in the collection yet: only
    // the metadata of the release is shown.
    resetNotes();
    resetTracklist();
    // The notes belong to a vinyl of the collection, so the block is
    // hidden in the catalog preview (UI-V07).
    setVisible(els.detailNotes, false);
    setVisible(els.detailTracklist, true);
    renderDetailMetadata(detail.source || {});
    renderDetailTracking({});
    // The tracklist of the release is shown, but its star cannot be
    // written: there is no document yet (UI-V09).
    renderTracklist(detail.source || {});
    setDetailTrackingEnabled(false);
    // The release can be added to the collection from the header of
    // the dialog (UI-CX02).
    detailAddItem = catalogReleaseOf(detail.source);
    updateDetailAddButton();
    showToast({ message: DETAIL_NOT_IN_COLLECTION_MESSAGE, kind: "info" });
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
    resetNotes();
    resetTracklist();
    setVisible(els.detailNotes, false);
    setVisible(els.detailTracklist, false);
    renderDetailErrorState();
    focusDetail();
    return;
  }

  detail.vinyl = vinyl;
  renderDetailMetadata(vinyl);
  renderDetailTracking(vinyl);
  setDetailTrackingEnabled(true);

  // The tracklist comes from the document of the vinyl (DB-V01,
  // REQ-V09): no extra query is needed.
  setVisible(els.detailTracklist, true);
  resetTracklist();
  tracklistState.vinylId = id;
  renderTracklist(vinyl);

  // The notes are loaded lazily: the query only runs when the detail
  // of a vinyl of the collection is opened (ALG-V08, AC-V39).
  setVisible(els.detailNotes, true);
  resetNotesFilter();
  void loadDetailNotes(id);

  if (result && typeof result.notice === "string" && result.notice !== "") {
    showToast({ message: result.notice, kind: "info" });
  }

  focusDetail();
}

/**
 * Opens the detail dialog of a vinyl (UI-V06).
 *
 * From the catalog the release can already be in the collection, so
 * the barrier of the index runs BEFORE the docId is resolved
 * (REQ-CSM-2, R2a). The entry is looked up with the dedup predicate
 * (ALG-V10, tabla R1a) and the modal shows the personal data. When
 * the release is not in the collection, the catalog preview is shown
 * without any visible error (C-2).
 *
 * In «Mi Colección» the docId is already known and the index is
 * already loaded: the barrier is not needed and the path stays
 * exactly as it was (REQ-CSM-10, cero peticiones nuevas).
 *
 * @param {VinylCatalogItem|VinylDocument} item
 * @param {HTMLElement|null} trigger
 * @returns {void}
 */
function openVinylDetail(item, trigger) {
  const source = isPlainObject(item) ? item : {};
  const knownDocId = trimmedText(source.id);
  if (knownDocId !== "") {
    // «Mi Colección»: the docId of the document is already known.
    void openDetail(knownDocId, source, trigger || null);
    return;
  }
  // The catalog: the barrier of the index runs before the docId is
  // resolved (REQ-CSM-2).
  void openVinylDetailFromCatalog(source, trigger || null);
}

/**
 * Runs the barrier of the index and opens the detail of a release of
 * the catalog (REQ-CSM-2, R2a).
 *
 * The barrier is the existing `ensureLibrarySnapshot()`: the
 * collection is read once or the real-time snapshot is waited for,
 * with the cap `LIBRARY_READY_TIMEOUT_MS`. When the cap expires the
 * detail falls back to the catalog, never with a visible error (C-2).
 *
 * @param {Record<string, unknown>} source
 * @param {HTMLElement|null} trigger
 * @returns {Promise<void>}
 */
async function openVinylDetailFromCatalog(source, trigger) {
  try {
    await ensureLibrarySnapshot();
  } catch (error) {
    // The barrier never shows an error: the catalog preview is shown
    // instead (C-2).
  }

  const docId = resolveLibraryDocId(source);
  if (docId !== "") {
    // The release is in the collection: the personal data is shown
    // (the same path as a vinyl of «Mi Colección»).
    void openDetail(docId, source, trigger);
    return;
  }
  // The release is not in the collection: the catalog preview, with no
  // visible error.
  void openDetail("", source, trigger);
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
    showToast({ message: DETAIL_SAVE_SUCCESS_MESSAGE, kind: "success" });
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
      showToast({ message: result.notice, kind: "info" });
    } else if (result.refreshed === true) {
      showToast({ message: DETAIL_REFRESH_SUCCESS_MESSAGE, kind: "success" });
    } else {
      showToast({ message: DETAIL_REFRESH_EMPTY_MESSAGE, kind: "info" });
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

  // The tracklist of the vinyl is painted as editable rows (UI-V11).
  editorState.tracks = normalizeTrackEntries(source.tracklist).map(toEditorTrack);
  renderEditableTracks();

  // The preview of the editor shows the cover of the vinyl (AC-V40).
  // The Data URL is only sent when the user chooses a new file and the
  // external URL is only previewed when it is a valid `https:` URL
  // (UI-CX05, ALG-CX03-R4).
  editorState.coverDataUrl = null;
  const coverUrlValue = trimmedText(source.coverUrl);
  let coverUrlPreview = "";
  if (coverUrlValue !== "") {
    const validation = validateCoverUrl(coverUrlValue);
    if (validation.ok) coverUrlPreview = validation.url.href;
  }
  showCoverPreview(coverUrlPreview || trimmedText(source.coverDataUrl));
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
    await refreshLibrary();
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

  // The button «Añadir a biblioteca» of the header (UI-CX02): it is
  // created once per mount and removed again on unmount.
  ensureDetailAddButton();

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
      // The handler of the render marks the container as empty
      // (`.detail-cover--empty`, UI-CX04).
      if (typeof els.detailCover.onerror === "function") {
        els.detailCover.onerror();
      }
    });
  }

  // The notes block (UI-V07, UI-V08, ALG-V08, AC-V20, AC-V21): the
  // filter is local and the form validates the content before writing.
  // These writes are immediate, so they never mark the pending
  // changes of the «Guardar» block.
  ensureNotesRetryButton();
  if (els.detailNotesRetry) {
    on(els.detailNotesRetry, "click", () => {
      void handleNotesRetry();
    });
  }
  if (els.detailNotesFilter) {
    on(els.detailNotesFilter, "change", () => {
      handleNotesFilterChange();
    });
  }
  if (els.noteForm) {
    // The Spanish notices replace the native validation of the browser.
    els.noteForm.noValidate = true;
    on(els.noteForm, "submit", (event) => {
      event.preventDefault();
      void handleNoteSubmit();
    });
  }
  if (els.noteContent) {
    on(els.noteContent, "input", () => {
      if (
        els.noteError &&
        els.noteError.textContent === NOTE_CONTENT_ERROR_MESSAGE
      ) {
        setNoteError("");
      }
    });
  }

  // The tracklist block (UI-V09, ALG-V13, AC-V19): «Editar canciones»
  // opens the editor of the vinyl (the rows of the editor belong to
  // T-V12) and the star of every row writes immediately.
  if (els.detailTracklistEdit) {
    on(els.detailTracklistEdit, "click", () => handleTracklistEdit());
  }
}

/* ------------------------------------------------------------------ */
/* Notes block (UI-V07, UI-V08, ALG-V08, T-V10)                         */
/* ------------------------------------------------------------------ */

/**
 * Counter of the notes («1 nota» / «N notas»).
 * @param {number} count
 * @returns {string}
 */
function formatNoteCount(count) {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 1 ? "1 nota" : `${total} notas`;
}

/**
 * Category of a note (`listening` when it is unknown).
 * @param {unknown} note
 * @returns {string}
 */
function noteCategory(note) {
  const source = isPlainObject(note) ? note : {};
  const category =
    typeof source.category === "string" ? source.category.trim() : "";
  return category === "" ? NOTES_DEFAULT_CATEGORY : category;
}

/**
 * `true` when the note is pinned (ALG-V08).
 * @param {unknown} note
 * @returns {boolean}
 */
function noteIsPinned(note) {
  const source = isPlainObject(note) ? note : {};
  return source.isPinned === true;
}

/**
 * Id of a note (`id` or `noteId`).
 * @param {unknown} note
 * @returns {string}
 */
function noteIdOf(note) {
  const source = isPlainObject(note) ? note : {};
  return trimmedText(source.id) || trimmedText(source.noteId);
}

/**
 * Milliseconds of the creation of a note (0 when they are unknown).
 * @param {unknown} note
 * @returns {number}
 */
function noteCreatedMillis(note) {
  const source = isPlainObject(note) ? note : {};
  const value = source.createdAt;
  if (isPlainObject(value)) {
    const toMillis = value.toMillis;
    if (typeof toMillis === "function") {
      const millis = toMillis.call(value);
      if (typeof millis === "number" && Number.isFinite(millis)) return millis;
    }
    return 0;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return 0;
}

/**
 * Sorts the notes: the pinned ones go first (ALG-V08) and the rest
 * keep the creation order.
 * @param {Array<Record<string, unknown>>} notes
 * @returns {Array<Record<string, unknown>>}
 */
function sortNotes(notes) {
  const list = Array.isArray(notes) ? notes : [];
  return list.slice().sort((a, b) => {
    const pinned = (noteIsPinned(b) ? 1 : 0) - (noteIsPinned(a) ? 1 : 0);
    if (pinned !== 0) return pinned;
    const created = noteCreatedMillis(a) - noteCreatedMillis(b);
    if (created !== 0) return created;
    return noteIdOf(a).localeCompare(noteIdOf(b), "es-ES");
  });
}

/**
 * Filters the notes in the client (ALG-V08, AC-V21): «Todas» shows
 * every note, «Fijadas» only the pinned ones and the categories only
 * their own. The filter never triggers a new query.
 * @param {Array<Record<string, unknown>>} notes
 * @param {string} filter
 * @returns {Array<Record<string, unknown>>}
 */
function filterNotes(notes, filter) {
  const list = Array.isArray(notes) ? notes : [];
  const value = typeof filter === "string" ? filter : NOTES_FILTER_ALL;
  if (value === NOTES_FILTER_PINNED) {
    return sortNotes(list.filter((note) => noteIsPinned(note)));
  }
  if (value !== NOTES_FILTER_ALL) {
    return sortNotes(list.filter((note) => noteCategory(note) === value));
  }
  return sortNotes(list);
}

/**
 * Disposes the listeners owned by the note rows, so a repaint never
 * accumulates listeners.
 * @returns {void}
 */
function disposeNoteScope() {
  disposeScope(notesScope);
  notesScope = [];
}

/**
 * Creates (once) the retry button of a failed notes load. It has no
 * id: the stable ids of `index.html` are never invented here.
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
    ? section.querySelector('[data-vinyl-role="notes-retry"]')
    : null;
  if (stale) stale.remove();

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--secondary";
  button.setAttribute("data-vinyl-role", "notes-retry");
  button.textContent = NOTES_RETRY_LABEL;
  button.hidden = true;

  anchor.parentNode.insertBefore(button, anchor.nextSibling);
  els.detailNotesRetry = button;
  cleanups.push(() => button.remove());
  return button;
}

/**
 * Busy state of the retry button: it is disabled and marked as busy
 * while the new load is in flight.
 * @param {boolean} busy
 * @returns {void}
 */
function setNoteRetryBusy(busy) {
  notesRetryBusy = busy;
  if (!els.detailNotesRetry) return;
  els.detailNotesRetry.disabled = busy;
  els.detailNotesRetry.setAttribute("aria-busy", busy ? "true" : "false");
}

/**
 * Enables or disables the controls of the notes block (UI-V07): the
 * form and the filter stay disabled while the notes are loaded.
 * @param {boolean} enabled
 * @returns {void}
 */
function setNoteFormEnabled(enabled) {
  const controls = [
    els.noteSubmit,
    els.noteCategory,
    els.noteTrackRef,
    els.noteContent,
    els.detailNotesFilter,
  ];
  for (const control of controls) {
    if (!control) continue;
    control.disabled = !enabled;
  }
}

/**
 * Enables or disables the submit button of the note form while its
 * write is in flight (AC-V21).
 * @param {boolean} enabled
 * @returns {void}
 */
function setNoteSubmitEnabled(enabled) {
  if (!els.noteSubmit) return;
  els.noteSubmit.disabled = !enabled;
  els.noteSubmit.setAttribute("aria-busy", enabled ? "false" : "true");
}

/**
 * Enables or disables the buttons of a note row while its write is in
 * flight (AC-V21).
 * @param {string} noteId
 * @param {boolean} enabled
 * @returns {void}
 */
function setNoteRowEnabled(noteId, enabled) {
  const buttons = noteButtons.get(trimmedText(noteId));
  if (!buttons) return;
  for (const button of buttons) {
    if (!button) continue;
    button.disabled = !enabled;
  }
}

/**
 * Creates the row of a note from the template (UI-V08): the category
 * chip, the «Pista A2» reference, the content and the actions (the
 * pin with `aria-pressed` and the immediate delete).
 * @param {unknown} note
 * @returns {HTMLElement|null}
 */
function createNoteRow(note) {
  const template = els.noteTemplate;
  if (!template || !template.content) return null;
  const root = template.content.firstElementChild;
  if (!root) return null;

  const source = isPlainObject(note) ? note : {};
  const noteId = noteIdOf(note);
  const row = root.cloneNode(true);
  uniquifyIds(row, noteId === "" ? "note" : noteId);

  const category = noteCategory(note);
  const categoryNode = findRole(row, "category");
  if (categoryNode) {
    categoryNode.textContent =
      labelOf(NOTE_CATEGORY_LABELS, category) ||
      NOTE_CATEGORY_LABELS[NOTES_DEFAULT_CATEGORY];
    categoryNode.setAttribute("data-category", category);
  }

  const trackRef = trimmedText(source.trackRef);
  const trackNode = findRole(row, "trackref");
  if (trackNode) {
    trackNode.textContent = trackRef === "" ? "" : `Pista ${trackRef}`;
    setVisible(trackNode, trackRef !== "");
  }

  const contentNode = findRole(row, "content");
  if (contentNode) {
    contentNode.textContent = trimmedText(source.content);
  }

  const pinned = noteIsPinned(note);
  const pinNode = findRole(row, "pin");
  if (pinNode) {
    pinNode.setAttribute("aria-pressed", pinned ? "true" : "false");
    pinNode.textContent = pinned ? "Quitar fijar" : "Fijar";
    pinNode.setAttribute(
      "aria-label",
      pinned ? "Quitar el alfiler de la nota" : "Fijar la nota"
    );
    on(
      pinNode,
      "click",
      () => {
        void handleNotePinToggle(noteId);
      },
      notesScope
    );
  }

  const deleteNode = findRole(row, "delete");
  if (deleteNode) {
    deleteNode.textContent = "Eliminar";
    deleteNode.setAttribute("aria-label", "Eliminar la nota");
    on(
      deleteNode,
      "click",
      () => {
        void handleNoteDelete(noteId);
      },
      notesScope
    );
  }

  const buttons = [];
  if (pinNode) buttons.push(pinNode);
  if (deleteNode) buttons.push(deleteNode);
  noteButtons.set(noteId, buttons);
  // A row with a write in flight keeps its buttons disabled (AC-V21).
  const busy = notesBusy.has(noteId);
  for (const button of buttons) button.disabled = busy;

  return row;
}

/**
 * Paints the notes block of the detail (UI-V07, UI-V08, ALG-V08): the
 * counter, the filtered rows and the empty and error states. The state
 * is always read from `notesState`, so the paint never depends on a
 * vinyl id passed by the caller.
 * @returns {void}
 */
function renderNotes() {
  setText(els.detailNotesCount, formatNoteCount(notesState.notes.length));

  // The listeners of the previous rows are disposed before the new
  // ones are created, so a repaint never accumulates listeners.
  disposeNoteScope();

  const visible = filterNotes(notesState.notes, notesState.filter);
  clearNode(els.detailNotesList);
  noteButtons = new Map();
  for (const note of visible) {
    const row = createNoteRow(note);
    if (row && els.detailNotesList) els.detailNotesList.appendChild(row);
  }

  const failed = notesState.failed;
  const loading = notesState.loading;

  // The Spanish texts of the states are always written, so they never
  // depend on the markup of `index.html` (UI-V07).
  setText(els.detailNotesError, NOTES_LOAD_ERROR_MESSAGE);
  setVisible(els.detailNotesError, failed);

  setText(els.detailNotesEmpty, NOTES_EMPTY_MESSAGE);
  setVisible(
    els.detailNotesEmpty,
    !failed && !loading && notesState.notes.length === 0
  );

  setText(els.detailNotesFilterEmpty, NOTES_FILTER_EMPTY_MESSAGE);
  setVisible(
    els.detailNotesFilterEmpty,
    !failed && !loading && notesState.notes.length > 0 && visible.length === 0
  );

  // The retry only appears when the load failed (UI-V07).
  if (els.detailNotesRetry) setVisible(els.detailNotesRetry, failed);
}

/**
 * Resets the notes block: the detail is closed or another vinyl is
 * opened.
 * @returns {void}
 */
function resetNotes() {
  notesToken += 1;
  notesState = createNotesState();
  notesBusy = new Set();
  notesRetryBusy = false;
  disposeNoteScope();
  noteButtons = new Map();
  clearNode(els.detailNotesList);
  // The form and the filter stay disabled until the notes are loaded.
  setNoteFormEnabled(false);
  setText(els.detailNotesCount, formatNoteCount(0));
  setText(els.detailNotesError, "");
  setVisible(els.detailNotesError, false);
  setText(els.detailNotesEmpty, NOTES_EMPTY_MESSAGE);
  setVisible(els.detailNotesEmpty, false);
  setText(els.detailNotesFilterEmpty, NOTES_FILTER_EMPTY_MESSAGE);
  setVisible(els.detailNotesFilterEmpty, false);
  // The retry of a failed load is hidden with the rest of the block.
  if (els.detailNotesRetry) {
    setVisible(els.detailNotesRetry, false);
    setNoteRetryBusy(false);
  }
}

/**
 * Resets the filter of the notes to «Todas».
 * @returns {void}
 */
function resetNotesFilter() {
  notesState.filter = NOTES_FILTER_ALL;
  setControlValue(els.detailNotesFilter, NOTES_FILTER_ALL);
}

/**
 * Loads the notes of a vinyl lazily (ALG-V08, AC-V39): the query only
 * runs when the detail of a vinyl of the collection is opened, never
 * when the collection is rendered.
 * @param {string} vinylId
 * @returns {Promise<void>}
 */
async function loadDetailNotes(vinylId) {
  const id = trimmedText(vinylId);
  const token = ++notesToken;
  const filter = notesState.filter;
  notesState = createNotesState();
  notesState.filter = filter;
  notesState.vinylId = id;
  notesState.loading = id !== "";
  // The form and the filter stay disabled until the load settles.
  setNoteFormEnabled(id === "");
  renderNotes();

  if (id === "") {
    if (token === notesToken) setNoteFormEnabled(true);
    return;
  }

  if (!loadNotes) {
    if (token !== notesToken) return;
    notesState.loading = false;
    notesState.failed = true;
    renderNotes();
    setNoteFormEnabled(true);
    return;
  }

  let result = null;
  try {
    result = await loadNotes(id);
  } catch (error) {
    if (token !== notesToken) return;
    notesState.loading = false;
    notesState.failed = true;
    renderNotes();
    setNoteFormEnabled(true);
    return;
  }
  if (token !== notesToken) return;

  const notes = Array.isArray(result) ? result : [];
  notesState.notes = notes.filter((item) => isPlainObject(item));
  notesState.loading = false;
  notesState.failed = false;
  renderNotes();
  setNoteFormEnabled(true);
}

/**
 * Applies the filter of the notes (ALG-V08, AC-V21): the filter is
 * local, so it never triggers a new query.
 * @returns {void}
 */
function handleNotesFilterChange() {
  const value = els.detailNotesFilter
    ? controlValue(els.detailNotesFilter)
    : NOTES_FILTER_ALL;
  notesState.filter = value === "" ? NOTES_FILTER_ALL : value;
  renderNotes();
}

/**
 * Repeats the load of the notes after a failure (UI-V07). The retry
 * only runs for the vinyl of the open detail and never overlaps with
 * another retry.
 * @returns {Promise<void>}
 */
async function handleNotesRetry() {
  if (notesRetryBusy) return;

  const vinylId = trimmedText(notesState.vinylId);
  if (vinylId === "") return;

  notesRetryBusy = true;
  setNoteRetryBusy(true);
  try {
    await loadDetailNotes(vinylId);
  } finally {
    notesRetryBusy = false;
    setNoteRetryBusy(false);
  }
}

/**
 * Shows or hides the validation error of the note form
 * (`role="alert"`).
 * @param {string} message
 * @returns {void}
 */
function setNoteError(message) {
  if (!els.noteError) return;
  const text = typeof message === "string" ? message : "";
  if (text !== "") els.noteError.textContent = text;
  els.noteError.hidden = text === "";
}

/**
 * Spanish message of a failed write of a note (ALG-V08). The message is
 * always the fixed one: the raw message of the error is never shown.
 * @returns {string}
 */
function noteErrorMessage() {
  return NOTE_WRITE_ERROR_MESSAGE;
}

/**
 * Category chosen in the note form («Escucha / General» by default).
 * @returns {string}
 */
function noteFormCategory() {
  const value = trimmedText(
    els.noteCategory ? controlValue(els.noteCategory) : ""
  );
  return labelOf(NOTE_CATEGORY_LABELS, value) !== ""
    ? value
    : NOTES_DEFAULT_CATEGORY;
}

/**
 * Empties the note form after a successful save.
 * @returns {void}
 */
function resetNoteForm() {
  setControlValue(els.noteCategory, NOTES_DEFAULT_CATEGORY);
  setControlValue(els.noteTrackRef, "");
  setControlValue(els.noteContent, "");
  setNoteError("");
}

/**
 * Id of a note created by the repository (the id of the document).
 * @param {unknown} result
 * @returns {string}
 */
function createdNoteId(result) {
  if (typeof result === "string") return trimmedText(result);
  if (isPlainObject(result)) {
    return trimmedText(result.id) || trimmedText(result.noteId);
  }
  return "";
}

/**
 * Validates and saves a note (ALG-V08, AC-V20): an empty content
 * shows «Escribe la nota.» and never creates a document.
 * @returns {Promise<void>}
 */
async function handleNoteSubmit() {
  const vinylId = trimmedText(notesState.vinylId) || trimmedText(detail.docId);
  if (vinylId === "") return;

  const content = trimmedText(
    els.noteContent ? controlValue(els.noteContent) : ""
  );
  if (content === "") {
    setNoteError(NOTE_CONTENT_ERROR_MESSAGE);
    return;
  }
  setNoteError("");

  if (!addNote) {
    setNoteError(NOTES_UNAVAILABLE_MESSAGE);
    return;
  }

  const category = noteFormCategory();
  const trackRef = trimmedText(
    els.noteTrackRef ? controlValue(els.noteTrackRef) : ""
  );

  // The submit button is disabled while the write is in flight, so a
  // double click never creates two notes (AC-V20).
  setNoteSubmitEnabled(false);
  let created = null;
  try {
    created = await addNote(vinylId, {
      content,
      category,
      trackRef: trackRef === "" ? null : trackRef,
    });
  } catch (error) {
    setNoteError(noteErrorMessage());
    setNoteSubmitEnabled(true);
    return;
  }

  // The detail may have changed while the write was in flight (the
  // dialog was closed or another vinyl was opened): the answer is
  // discarded and the state of the new vinyl is never touched.
  if (trimmedText(notesState.vinylId) !== vinylId) {
    setNoteSubmitEnabled(true);
    return;
  }

  resetNoteForm();
  setNoteSubmitEnabled(true);

  const noteId = createdNoteId(created);
  if (noteId === "") {
    // The repository did not return the id of the new note: the list
    // is read again (the only load outside the opening of the detail).
    await loadDetailNotes(vinylId);
    return;
  }

  // The new note is added to the list in the client, so the notes of
  // the detail are not read twice (ALG-V08, AC-V39).
  notesState.notes = [
    ...notesState.notes,
    {
      id: noteId,
      noteId,
      category,
      trackRef: trackRef === "" ? null : trackRef,
      content,
      isPinned: false,
      createdAt: Date.now(),
    },
  ];
  renderNotes();
}

/**
 * Toggles the pin of a note (ALG-V08, AC-V21): the write is immediate
 * and it never touches the pending changes of the «Guardar» block.
 * @param {string} noteId
 * @returns {Promise<void>}
 */
async function handleNotePinToggle(noteId) {
  const id = trimmedText(noteId);
  const vinylId = trimmedText(notesState.vinylId);
  if (id === "" || vinylId === "") return;

  if (!toggleNotePin) {
    setNoteError(NOTES_UNAVAILABLE_MESSAGE);
    return;
  }

  let result = null;
  notesBusy.add(id);
  setNoteRowEnabled(id, false);
  try {
    result = await toggleNotePin(vinylId, id);
  } catch (error) {
    // The detail may have changed while the write was in flight: the
    // failure of the old vinyl never paints over the new one (AC-V21).
    const stale = trimmedText(notesState.vinylId) !== vinylId;
    if (!stale) setNoteError(NOTE_WRITE_ERROR_MESSAGE);
    notesBusy.delete(id);
    // A stale row is never re-enabled: its buttons belong to a repaint
    // of another vinyl and could unlock a different in-flight note.
    if (!stale) setNoteRowEnabled(id, true);
    return;
  }

  // The detail may have changed while the write was in flight: the
  // answer belongs to another vinyl and is discarded.
  if (trimmedText(notesState.vinylId) !== vinylId) {
    notesBusy.delete(id);
    return;
  }

  // The repository returns the new state of the alfiler. When it does
  // not, the local value is toggled (AC-V21).
  const current = notesState.notes.find((note) => noteIdOf(note) === id);
  const fallback = current ? !noteIsPinned(current) : false;
  const pinned =
    isPlainObject(result) && typeof result.isPinned === "boolean"
      ? result.isPinned
      : fallback;

  notesState.notes = notesState.notes.map((note) => {
    if (noteIdOf(note) !== id) return note;
    return { ...note, isPinned: pinned };
  });
  notesBusy.delete(id);
  renderNotes();
}

/**
 * Deletes a note (ALG-V08, AC-V21): the write is immediate and the
 * list is repainted without a new query.
 * @param {string} noteId
 * @returns {Promise<void>}
 */
async function handleNoteDelete(noteId) {
  const id = trimmedText(noteId);
  const vinylId = trimmedText(notesState.vinylId);
  if (id === "" || vinylId === "") return;

  if (!deleteNote) {
    setNoteError(NOTES_UNAVAILABLE_MESSAGE);
    return;
  }

  notesBusy.add(id);
  setNoteRowEnabled(id, false);
  try {
    await deleteNote(vinylId, id);
  } catch (error) {
    // The detail may have changed while the write was in flight: the
    // failure of the old vinyl never paints over the new one (AC-V21).
    const stale = trimmedText(notesState.vinylId) !== vinylId;
    if (!stale) setNoteError(NOTE_DELETE_ERROR_MESSAGE);
    notesBusy.delete(id);
    // A stale row is never re-enabled: its buttons belong to a repaint
    // of another vinyl and could unlock a different in-flight note.
    if (!stale) setNoteRowEnabled(id, true);
    return;
  }

  // The detail may have changed while the write was in flight: the
  // list of the new vinyl is never touched.
  if (trimmedText(notesState.vinylId) !== vinylId) {
    notesBusy.delete(id);
    return;
  }

  notesState.notes = notesState.notes.filter((note) => noteIdOf(note) !== id);
  notesBusy.delete(id);
  renderNotes();
}

/* ------------------------------------------------------------------ */
/* Tracklist block (UI-V09, ALG-V13, DB-V01, REQ-V09, T-V11)            */
/* ------------------------------------------------------------------ */

/**
 * Counter of the tracklist («1 pista» / «N pistas», UI-V09).
 * @param {number} count
 * @returns {string}
 */
function formatTrackCount(count) {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return total === 1 ? "1 pista" : `${total} pistas`;
}

/**
 * `true` when the track is a favorite (ALG-V13, AC-V19).
 * @param {unknown} track
 * @returns {boolean}
 */
function trackIsFavorite(track) {
  const source = isPlainObject(track) ? track : {};
  return source.isFavoriteTrack === true;
}

/**
 * Tracklist of a document, normalized (DB-V01, ALG-V13): only the
 * four fields of the model are kept and the invalid entries are
 * discarded.
 * @param {unknown} value
 * @returns {Array<Record<string, unknown>>}
 */
function normalizeTrackEntries(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  for (const entry of value) {
    if (!isPlainObject(entry)) continue;
    result.push({
      position: trimmedText(entry.position),
      title: trimmedText(entry.title),
      duration: trimmedText(entry.duration),
      isFavoriteTrack: entry.isFavoriteTrack === true,
    });
  }
  return result;
}

/**
 * Disposes the listeners owned by the track rows, so a repaint never
 * accumulates listeners.
 * @returns {void}
 */
function disposeTracklistScope() {
  disposeScope(tracklistScope);
  tracklistScope = [];
}

/**
 * Creates the row of a track from the template (UI-V09): the position,
 * the title, the duration and the star of the favorite (`aria-pressed`
 * and `data-favorite`).
 * @param {unknown} track
 * @param {number} index
 * @returns {HTMLElement|null}
 */
function createTrackRow(track, index) {
  const template = els.trackTemplate;
  if (!template || !template.content) return null;
  const root = template.content.firstElementChild;
  if (!root) return null;

  const source = isPlainObject(track) ? track : {};
  const favorite = trackIsFavorite(source);
  const row = root.cloneNode(true);
  // Every instance gets its own ids (p. ej. `track-row-title-0`).
  uniquifyIds(row, String(index));
  // `uniquifyIds` only walks the descendants of the clone, so the row
  // itself keeps the id of the template: it is renamed here to avoid
  // a duplicated `id` in the live DOM.
  row.id = `vinyl-track-row-${index}`;

  const positionNode = findRole(row, "position");
  if (positionNode) positionNode.textContent = trimmedText(source.position);

  const titleNode = findRole(row, "title");
  if (titleNode) {
    titleNode.textContent = trimmedText(source.title);
    titleNode.setAttribute("data-favorite", favorite ? "true" : "false");
  }

  const durationNode = findRole(row, "duration");
  if (durationNode) durationNode.textContent = trimmedText(source.duration);

  const favoriteNode = findRole(row, "favorite");
  if (favoriteNode) {
    favoriteNode.setAttribute("aria-pressed", favorite ? "true" : "false");
    favoriteNode.setAttribute(
      "aria-label",
      favorite ? TRACK_UNFAVORITE_LABEL : TRACK_FAVORITE_LABEL
    );
    // A track with a write in flight keeps its star disabled and marked
    // as busy (AC-V19).
    const busy = trackBusy.has(index);
    // The star is only operative for a vinyl of the collection: the
    // preview of the catalog has no document to write.
    favoriteNode.disabled = busy || tracklistState.vinylId === "";
    favoriteNode.setAttribute("aria-busy", busy ? "true" : "false");
    on(
      favoriteNode,
      "click",
      () => {
        void handleTrackFavoriteToggle(index);
      },
      tracklistScope
    );
  }

  // The row is marked as favorite for the stylesheet (UI-V09).
  row.setAttribute("data-favorite", favorite ? "true" : "false");
  row.setAttribute("data-track-index", String(index));

  return row;
}

/**
 * Paints the tracklist of the detail dialog (UI-V09, ALG-V13): the
 * counter («N pistas»), the rows (position, title and duration) and
 * the star of the favorite. The tracklist comes from the document of
 * the vinyl (DB-V01) and the state is always read from
 * `tracklistState`, so the paint never depends on the vinyl passed by
 * the caller.
 * @param {Record<string, unknown>|null} [vinyl]
 * @returns {void}
 */
function renderTracklist(vinyl) {
  const source = isPlainObject(vinyl) ? vinyl : null;
  if (source) {
    // The tracklist comes from the document (DB-V01, REQ-V09). The id
    // of the vinyl is never read from here: the block only knows the
    // document that `openDetail` opened, so the answers still in
    // flight are always discarded (AC-V19).
    tracklistState.tracks = normalizeTrackEntries(source.tracklist);
  }

  const tracks = tracklistState.tracks;

  // The counter («N pistas»).
  setText(els.detailTracklistCount, formatTrackCount(tracks.length));

  // The listeners of the previous rows are disposed before the new
  // ones are created, so a repaint never accumulates listeners.
  disposeTracklistScope();
  clearNode(els.detailTracklistList);

  for (let index = 0; index < tracks.length; index += 1) {
    const row = createTrackRow(tracks[index], index);
    if (row && els.detailTracklistList) els.detailTracklistList.appendChild(row);
  }

  // Without tracklist the rows are hidden and the Spanish message is
  // shown (UI-V09). A release of the catalog has no editor to open, so
  // its message never mentions it.
  setVisible(els.detailTracklistList, tracks.length > 0);
  setText(
    els.detailTracklistEmpty,
    tracklistState.vinylId === ""
      ? TRACKLIST_EMPTY_CATALOG_MESSAGE
      : TRACKLIST_EMPTY_MESSAGE
  );
  setVisible(els.detailTracklistEmpty, tracks.length === 0);

  // «Editar canciones» only opens a vinyl of the collection.
  setVisible(els.detailTracklistEdit, tracklistState.vinylId !== "");
}

/**
 * Resets the tracklist block: the detail is closed or another vinyl
 * is opened.
 * @returns {void}
 */
function resetTracklist() {
  tracklistState = createTracklistState();
  trackBusy = new Set();
  disposeTracklistScope();
  clearNode(els.detailTracklistList);
  setText(els.detailTracklistCount, formatTrackCount(0));
  setVisible(els.detailTracklistList, false);
  setText(els.detailTracklistEmpty, TRACKLIST_EMPTY_CATALOG_MESSAGE);
  setVisible(els.detailTracklistEmpty, true);
  setVisible(els.detailTracklistEdit, false);
}

/**
 * Replaces the favorite of a track in the state of the block
 * (optimistic UI, ALG-V13).
 * @param {number} index
 * @param {boolean} isFavorite
 * @returns {void}
 */
function setTrackFavorite(index, isFavorite) {
  tracklistState.tracks = tracklistState.tracks.map((entry, position) =>
    position === index ? { ...entry, isFavoriteTrack: isFavorite } : entry
  );
}

/**
 * Toggles the favorite of a track (ALG-V13, AC-V19): the write is
 * immediate (never the «Guardar» block) and the star is painted
 * optimistically. A failure restores the previous value and shows a
 * Spanish message.
 * @param {number} index
 * @returns {Promise<void>}
 */
async function handleTrackFavoriteToggle(index) {
  const position =
    typeof index === "number" && Number.isInteger(index) && index >= 0
      ? index
      : -1;
  if (position < 0) return;

  const vinylId = trimmedText(tracklistState.vinylId);
  if (vinylId === "") return;

  const track = tracklistState.tracks[position];
  if (!isPlainObject(track)) return;

  if (!toggleTrackFavorite) {
    showDetailError(TRACKLIST_UNAVAILABLE_MESSAGE);
    return;
  }

  const previous = trackIsFavorite(track);
  const next = !previous;

  // Optimistic UI: the star is painted before the answer arrives.
  setTrackFavorite(position, next);
  trackBusy.add(position);
  renderTracklist();

  let result = null;
  try {
    result = await toggleTrackFavorite(vinylId, position, next);
  } catch (error) {
    // The detail may have changed while the write was in flight: the
    // failure of the old vinyl never paints over the new one (AC-V19).
    if (trimmedText(tracklistState.vinylId) !== vinylId) return;
    trackBusy.delete(position);
    // Fallback: the star returns to the value it had.
    setTrackFavorite(position, previous);
    renderTracklist();
    showDetailError(TRACKLIST_WRITE_ERROR_MESSAGE);
    return;
  }

  // The detail may have changed while the write was in flight: the
  // answer belongs to another vinyl and is discarded. The rows of the
  // stale vinyl are never unlocked (they belong to another document).
  if (trimmedText(tracklistState.vinylId) !== vinylId) return;

  // The repository returns the new state of the star. When it does
  // not, the optimistic value is kept (AC-V19).
  const stored =
    isPlainObject(result) && typeof result.isFavoriteTrack === "boolean"
      ? result.isFavoriteTrack
      : next;
  setTrackFavorite(position, stored);
  trackBusy.delete(position);
  renderTracklist();
  showDetailError("");
}

/**
 * Opens the editor of the vinyl from the tracklist block (UI-V09,
 * UI-V11). The rows of the editor belong to T-V12: the button only
 * invokes the editor of the detail.
 * @returns {void}
 */
function handleTracklistEdit() {
  handleDetailEdit();
}

/* ------------------------------------------------------------------ */
/* Shelves (UI-V10, ALG-V09, REQ-V12, T-V12)                            */
/* ------------------------------------------------------------------ */

/**
 * Spanish message of a repository error, with a fallback (T-V12). The
 * message of `VinylsRepositoryError` is already written in es-ES.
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
 * Creates (once) the message nodes of «Mis Estanterías». `index.html`
 * does not ship them, so they have no stable id: they are found by
 * their `data-vinyl-role` attribute.
 * @returns {void}
 */
function ensureCollectionsMessageNodes() {
  const panel = els.panelCollections;
  if (!panel) return;

  if (!els.collectionsError) {
    const node = document.createElement("p");
    node.className = "vinyls-message vinyls-message--error";
    node.setAttribute("role", "alert");
    node.setAttribute("data-vinyl-role", "collections-error");
    node.hidden = true;

    const form = els.collectionsForm;
    if (form && form.parentNode) {
      form.parentNode.insertBefore(node, form.nextSibling);
    } else {
      panel.appendChild(node);
    }

    els.collectionsError = node;
    cleanups.push(() => node.remove());
  }

  if (!els.collectionsStatus) {
    const node = document.createElement("p");
    node.className = "vinyls-message vinyls-message--status";
    node.setAttribute("role", "status");
    node.setAttribute("data-vinyl-role", "collections-status");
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
}

/**
 * Writes an informative notice in the `role="status"` node of the block.
 * @param {string} message
 * @returns {void}
 */
function showCollectionsStatus(message) {
  setMessage(els.collectionsStatus, message);
}

/**
 * Writes an error in the `role="alert"` node of the block.
 * @param {string} message
 * @returns {void}
 */
function showCollectionsError(message) {
  setMessage(els.collectionsError, message);
  setMessage(els.collectionsStatus, "");
}

/**
 * Normalized key of a shelf name: the comparison ignores the case and
 * the repeated blanks, exactly like the repository (ALG-V09).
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
 * Id of a shelf, whatever the key it comes from.
 * @param {unknown} collection
 * @returns {string}
 */
function collectionIdOf(collection) {
  const source = isPlainObject(collection) ? collection : {};
  return trimmedText(source.id) || trimmedText(source.collectionId);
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
    const id = collectionIdOf(collection);
    if (ignoreId !== "" && id === ignoreId) continue;
    if (collectionNameKey(collection.name) === key) return collection;
  }
  return null;
}

/**
 * Number of vinyls of the collection that belong to a shelf (UI-V10).
 * @param {string} collectionId
 * @returns {number}
 */
function collectionVinylCount(collectionId) {
  const id = trimmedText(collectionId);
  if (id === "") return 0;

  let count = 0;
  for (const vinyl of library) {
    if (!isPlainObject(vinyl)) continue;
    const ids = Array.isArray(vinyl.collectionIds) ? vinyl.collectionIds : [];
    if (ids.includes(id)) count += 1;
  }
  return count;
}

/**
 * Creates the item of a shelf with its name, its count («N vinilos»)
 * and its actions (UI-V10).
 * @param {Record<string, unknown>} collection
 * @returns {HTMLElement|null}
 */
function createCollectionItem(collection) {
  const root = cloneTemplate("vinyl-collection-item-template");
  if (!root) return null;

  const item = findRole(root, "collection-item") || root;
  const nameElement = findRole(root, "collection-name");
  const countElement = findRole(root, "collection-count");
  const descriptionElement = findRole(root, "collection-description");
  const openElement = findRole(root, "collection-open");
  const renameElement = findRole(root, "collection-rename");
  const deleteElement = findRole(root, "collection-delete");

  const source = isPlainObject(collection) ? collection : {};
  const id = collectionIdOf(source);
  const name = trimmedText(source.name) || id;
  const description = trimmedText(source.description);

  // Every instance gets its own ids (`vinyls-collection-open-<id>`).
  const suffix = `${id.replace(/[^A-Za-z0-9_-]+/g, "-") || "shelf"}-${++cardCounter}`;
  uniquifyIds(root, suffix);
  // The root keeps a unique id too: the list never repeats one.
  item.id = `vinyls-collection-item-${suffix}`;

  // The id of the shelf travels in the dataset: the actions are
  // delegated in the list (it is repainted with every load).
  item.dataset.collectionId = id;

  setText(nameElement, name);
  setText(countElement, formatVinylCount(collectionVinylCount(id)));
  setText(descriptionElement, description);
  setVisible(descriptionElement, description !== "");

  if (openElement instanceof HTMLElement) {
    openElement.setAttribute("aria-label", `Ver los vinilos de «${name}»`);
  }
  if (renameElement instanceof HTMLElement) {
    renameElement.setAttribute("aria-label", `Renombrar «${name}»`);
  }
  if (deleteElement instanceof HTMLElement) {
    deleteElement.setAttribute("aria-label", `Eliminar «${name}»`);
    deleteElement.dataset.confirm = "false";
    setText(deleteElement, COLLECTION_DELETE_LABEL);
  }

  return item;
}

/**
 * Paints the list of the shelves and the empty state (UI-V10).
 * @param {Array<Record<string, unknown>>} list
 * @returns {void}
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
 * Paints the state of the delete buttons: the shelf that waits for the
 * confirmation shows «Confirmar» instead of «Eliminar» (AC-V23).
 * @returns {void}
 */
function renderCollectionDeleteState() {
  const list = els.collectionsList;
  if (!list) return;

  const pendingId = collectionsState.pendingDeleteId;
  const items = list.querySelectorAll('[data-vinyl-role="collection-item"]');
  for (const item of items) {
    if (!(item instanceof HTMLElement)) continue;
    const id = item.dataset.collectionId ?? "";
    const button = item.querySelector('[data-vinyl-role="collection-delete"]');
    if (!(button instanceof HTMLElement)) continue;
    const confirming = id !== "" && id === pendingId;
    button.dataset.confirm = confirming ? "true" : "false";
    setText(
      button,
      confirming ? COLLECTION_DELETE_CONFIRM_LABEL : COLLECTION_DELETE_LABEL
    );
    const collection = collectionsState.list.find(
      (entry) => isPlainObject(entry) && collectionIdOf(entry) === id
    );
    const name = collection
      ? trimmedText(/** @type {Record<string, unknown>} */ (collection).name)
      : "";
    button.setAttribute(
      "aria-label",
      confirming
        ? `Confirmar la eliminación de «${name}»`
        : `Eliminar «${name}»`
    );
  }
}

/**
 * Creates (only once) the «Cancelar» button of the shelves form.
 * @returns {HTMLElement|null}
 */
function ensureCollectionsCancelButton() {
  if (els.collectionsCancel && els.collectionsCancel.isConnected) {
    return els.collectionsCancel;
  }

  const form = els.collectionsForm;
  if (!form) return null;

  const actions = form.querySelector(".vinyls-field--actions");
  if (!(actions instanceof HTMLElement)) return null;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--secondary";
  button.setAttribute("data-vinyl-role", "collections-cancel");
  button.textContent = COLLECTION_CANCEL_LABEL;
  button.hidden = true;
  actions.appendChild(button);

  on(button, "click", () => {
    handleCollectionCancel();
  });

  els.collectionsCancel = button;
  cleanups.push(() => {
    button.remove();
    if (els.collectionsCancel === button) els.collectionsCancel = null;
  });
  return button;
}

/**
 * Switches the shelves form between the «create» and the «edit» modes
 * (UI-V10).
 * @param {"create"|"edit"} mode
 * @returns {void}
 */
function setCollectionFormMode(mode) {
  const editing = mode === "edit";
  const form = els.collectionsForm;
  if (form) {
    const title = form.querySelector(".vinyls-panel__subtitle");
    setText(
      title instanceof HTMLElement ? title : null,
      editing ? COLLECTION_FORM_EDIT_TITLE : COLLECTION_FORM_CREATE_TITLE
    );
  }
  setText(
    els.collectionsSubmit,
    editing ? COLLECTION_SUBMIT_EDIT_LABEL : COLLECTION_SUBMIT_CREATE_LABEL
  );
  const cancel = ensureCollectionsCancelButton();
  if (cancel) cancel.hidden = !editing;
}

/**
 * Returns the shelves form to the «create» mode and empties it.
 * @returns {void}
 */
function resetCollectionForm() {
  collectionsState.editingId = "";
  if (els.collectionsForm && typeof els.collectionsForm.reset === "function") {
    els.collectionsForm.reset();
  }
  setCollectionFormMode("create");
  showCollectionsError("");
}

/**
 * Moves the focus to the name field of the shelves form.
 * @returns {void}
 */
function focusCollectionsName() {
  if (els.collectionsName && typeof els.collectionsName.focus === "function") {
    els.collectionsName.focus();
  }
}

/**
 * Sends the shelves form: it creates a new shelf or saves the changes
 * of the one being edited (UI-V10, ALG-V09).
 *
 * An empty or duplicated name never reaches the repository: no write is
 * done and the Spanish notice explains why (AC-V23).
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleCollectionsSubmit(event) {
  if (event) event.preventDefault();

  // A second pulse while a write is in flight never reaches the
  // repository: one action is exactly one write (ALG-V09).
  if (collectionsState.busy) return;

  showCollectionsError("");

  const name = trimmedText(controlValue(els.collectionsName));
  if (name === "") {
    showCollectionsError(COLLECTION_NAME_REQUIRED_MESSAGE);
    focusCollectionsName();
    return;
  }

  const editingId = collectionsState.editingId;
  if (findCollectionByName(name, editingId) !== null) {
    showCollectionsError(COLLECTION_DUPLICATE_NAME_MESSAGE);
    focusCollectionsName();
    return;
  }

  const description = trimmedText(controlValue(els.collectionsDescription));

  if (els.collectionsSubmit) els.collectionsSubmit.disabled = true;
  collectionsState.busy = true;
  try {
    if (editingId !== "") {
      if (updateCollection) {
        await updateCollection(editingId, { name, description });
      } else if (renameCollection) {
        await renameCollection(editingId, name);
      } else {
        throw new Error("El guardado de estanterías no está disponible todavía.");
      }
    } else {
      if (!createCollection) {
        throw new Error("El guardado de estanterías no está disponible todavía.");
      }
      await createCollection({ name, description });
    }
    resetCollectionForm();
    showCollectionsStatus(
      editingId !== "" ? COLLECTION_UPDATED_MESSAGE : COLLECTION_CREATED_MESSAGE
    );
    await refreshCollections();
  } catch (error) {
    // The repository rejects the duplicated names with a Spanish message
    // (ALG-V09): it is shown as it is.
    showCollectionsError(repositoryMessage(error, COLLECTION_SAVE_ERROR_MESSAGE));
  } finally {
    collectionsState.busy = false;
    if (els.collectionsSubmit) els.collectionsSubmit.disabled = false;
  }
}

/**
 * «Renombrar»: loads the shelf in the form, in «edit» mode (UI-V10).
 * The same form edits the description of the shelf.
 * @param {string} collectionId
 * @returns {void}
 */
function handleCollectionRename(collectionId) {
  const id = trimmedText(collectionId);
  if (id === "") return;

  const collection = collectionsState.list.find(
    (item) => isPlainObject(item) && collectionIdOf(item) === id
  );
  if (!collection) return;

  const source = /** @type {Record<string, unknown>} */ (collection);
  const name = trimmedText(source.name);

  collectionsState.editingId = id;
  if (els.collectionsName) els.collectionsName.value = name;
  if (els.collectionsDescription) {
    els.collectionsDescription.value = trimmedText(source.description);
  }
  setCollectionFormMode("edit");
  showCollectionsError("");
  showCollectionsStatus(COLLECTION_EDITING_MESSAGE);
  focusCollectionsName();
}

/**
 * «Cancelar» (or Esc): discards the edition in progress and returns the
 * form to the «create» mode (UI-V10).
 * @returns {void}
 */
function handleCollectionCancel() {
  resetCollectionForm();
  showCollectionsStatus("");
  focusCollectionsName();
}

/**
 * «Ver vinilos»: filters «Mi Colección» by the shelf and opens its tab
 * (UI-V10, REQ-V12, AC-V23).
 * @param {string} collectionId
 * @returns {void}
 */
function handleCollectionOpen(collectionId) {
  const id = trimmedText(collectionId);
  if (id === "") return;

  const select = els.collectionCollection;
  if (select) {
    const exists = Array.from(select.options || []).some(
      (option) => option.value === id
    );
    if (!exists) {
      const collection = collectionsState.list.find(
        (item) => isPlainObject(item) && collectionIdOf(item) === id
      );
      const option = document.createElement("option");
      option.value = id;
      option.textContent = collection
        ? trimmedText(/** @type {Record<string, unknown>} */ (collection).name)
        : id;
      select.appendChild(option);
    }
    select.value = id;
  }

  collectionFilters = { ...collectionFilters, collection: id };
  activateTab("collection");
}

/**
 * Moves the focus to an action of a shelf of the list (UI-V10).
 * @param {string} collectionId Id of the shelf.
 * @param {string} role Role of the action (`collection-delete`, …).
 * @returns {void}
 */
function focusCollectionAction(collectionId, role) {
  const list = els.collectionsList;
  const id = trimmedText(collectionId);
  if (!list || id === "") return;

  const items = list.querySelectorAll('[data-vinyl-role="collection-item"]');
  for (const item of items) {
    if (!(item instanceof HTMLElement)) continue;
    if (item.dataset.collectionId !== id) continue;
    const action = item.querySelector(`[data-vinyl-role="${role}"]`);
    if (action instanceof HTMLElement && typeof action.focus === "function") {
      action.focus();
    }
    return;
  }
}

/**
 * Deletes the shelf after its confirmation (ALG-V09, AC-V23). The
 * vinyls are kept: the repository only removes the id from their
 * `collectionIds`.
 * @param {string} collectionId
 * @returns {Promise<void>}
 */
async function deleteCollectionById(collectionId) {
  const id = trimmedText(collectionId);
  if (id === "") return;
  if (collectionsState.busy) return;

  if (!deleteCollection) {
    showCollectionsError(REPOSITORY_UNAVAILABLE_MESSAGE);
    return;
  }

  collectionsState.pendingDeleteId = "";
  renderCollectionDeleteState();

  if (els.collectionsSubmit) els.collectionsSubmit.disabled = true;
  collectionsState.busy = true;
  try {
    await deleteCollection(id);
    if (collectionsState.editingId === id) resetCollectionForm();
    showCollectionsError("");
    showCollectionsStatus(COLLECTION_DELETED_MESSAGE);
    await refreshCollections();
  } catch (error) {
    showCollectionsError(
      repositoryMessage(error, COLLECTION_DELETE_ERROR_MESSAGE)
    );
  } finally {
    collectionsState.busy = false;
    if (els.collectionsSubmit) els.collectionsSubmit.disabled = false;
  }
}

/**
 * «Eliminar»: the first pulse asks for the confirmation inside the
 * panel (the button becomes «Confirmar»); the second one deletes the
 * shelf. The native `window.confirm` never blocks the view (AC-V23).
 * @param {string} collectionId
 * @returns {void}
 */
function handleCollectionDelete(collectionId) {
  const id = trimmedText(collectionId);
  if (id === "") return;

  // A second pulse while a write is in flight never reaches the
  // repository: one action is exactly one write (ALG-V09).
  if (collectionsState.busy) return;

  if (collectionsState.pendingDeleteId !== id) {
    // First step: the button of the shelf asks for the confirmation.
    collectionsState.pendingDeleteId = id;
    renderCollectionDeleteState();
    showCollectionsError("");
    showCollectionsStatus(COLLECTION_DELETE_ASK_MESSAGE);
    focusCollectionAction(id, "collection-delete");
    return;
  }

  // Second step: the deletion is confirmed.
  void deleteCollectionById(id);
}

/**
 * «Cancelar» of the confirmation: the shelf is kept and the focus goes
 * back to the action that opened the confirmation (UI-V10).
 * @returns {void}
 */
function handleCollectionDeleteCancel() {
  const id = collectionsState.pendingDeleteId;
  collectionsState.pendingDeleteId = "";
  renderCollectionDeleteState();
  showCollectionsStatus("");
  if (id !== "") focusCollectionAction(id, "collection-delete");
}

/**
 * Delegated click handler of the shelves list: the list is repainted
 * with every load, so the actions are delegated (UI-V10).
 * @param {Event} event
 * @returns {void}
 */
function handleCollectionsClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const item = target.closest('[data-vinyl-role="collection-item"]');
  if (!(item instanceof HTMLElement)) return;
  const collectionId = item.dataset.collectionId ?? "";

  if (target.closest('[data-vinyl-role="collection-open"]')) {
    handleCollectionOpen(collectionId);
    return;
  }
  if (target.closest('[data-vinyl-role="collection-rename"]')) {
    handleCollectionRename(collectionId);
    return;
  }
  if (target.closest('[data-vinyl-role="collection-delete"]')) {
    handleCollectionDelete(collectionId);
  }
}

/**
 * Esc cancels the edition in progress or the pending confirmation of a
 * deletion. The listener lives in the panel: the key reaches it from
 * the form and from the buttons of the list (UI-V10).
 * @param {KeyboardEvent} event
 * @returns {void}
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
 * Wires the form, the list and the actions of «Mis Estanterías»
 * (UI-V10, T-V12).
 * @returns {void}
 */
function setupCollections() {
  ensureCollectionsMessageNodes();
  setCollectionFormMode("create");
  showCollectionsError("");
  showCollectionsStatus("");

  if (els.collectionsForm) {
    // The Spanish notices replace the native validation of the browser
    // (`required`).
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
    // button of the list (UI-V10).
    on(els.panelCollections, "keydown", handleCollectionsKeydown);
  }
}

/* ------------------------------------------------------------------ */
/* Editor (UI-V11, ALG-V13, REQ-V18, T-V12)                             */
/* ------------------------------------------------------------------ */

/**
 * Normalizes a song for the editable rows of the editor.
 * @param {unknown} track
 * @returns {{position: string, title: string, duration: string}}
 */
function toEditorTrack(track) {
  const source = isPlainObject(track) ? track : {};
  return {
    position: trimmedText(source.position),
    title: trimmedText(source.title),
    duration: trimmedText(source.duration),
  };
}

/**
 * Creates the editable row of a song (UI-V11) from the template of
 * `index.html`.
 * @param {Record<string, unknown>} track
 * @returns {HTMLElement|null}
 */
function createTrackEditRow(track) {
  const root = cloneTemplate("vinyl-track-edit-row-template");
  if (!root) return null;

  const row = findRole(root, "track-edit") || root;
  const positionElement = findRole(root, "track-position");
  const titleElement = findRole(root, "track-title");
  const durationElement = findRole(root, "track-duration");
  const removeElement = findRole(root, "track-remove");

  const source = toEditorTrack(track);

  uniquifyIds(root, `track-edit-${++cardCounter}`);
  row.id = `vinyl-track-edit-row-${cardCounter}`;

  if (positionElement) positionElement.value = source.position;
  if (titleElement) titleElement.value = source.title;
  if (durationElement) durationElement.value = source.duration;
  if (removeElement instanceof HTMLElement) {
    removeElement.setAttribute(
      "aria-label",
      source.title === ""
        ? "Eliminar la canción"
        : `Eliminar «${source.title}»`
    );
  }

  return row;
}

/**
 * Paints the editable songs of the editor (UI-V11).
 * @returns {void}
 */
function renderEditableTracks() {
  const container = els.editTracksList;
  if (!container) return;

  clearNode(container);
  for (const track of editorState.tracks) {
    const row = createTrackEditRow(track);
    if (row) container.appendChild(row);
  }
  setVisible(container, editorState.tracks.length > 0);
}

/**
 * Reads the songs of the editor, including the empty ones (the rows
 * that the user is still filling in).
 * @returns {Array<{position: string, title: string, duration: string}>}
 */
function readEditableRows() {
  const container = els.editTracksList;
  if (!container) return [];

  const rows = container.querySelectorAll('[data-vinyl-role="track-edit"]');
  const result = [];
  for (const row of rows) {
    if (!(row instanceof HTMLElement)) continue;
    result.push({
      position: trimmedText(
        controlValue(row.querySelector('[data-vinyl-role="track-position"]'))
      ),
      title: trimmedText(
        controlValue(row.querySelector('[data-vinyl-role="track-title"]'))
      ),
      duration: trimmedText(
        controlValue(row.querySelector('[data-vinyl-role="track-duration"]'))
      ),
    });
  }
  return result;
}

/**
 * Reads the songs of the editor for the payload: a row without a title
 * is discarded (ALG-V13).
 * @returns {Array<{position: string|null, title: string, duration: string|null}>}
 */
function readEditableTracks() {
  return readEditableRows()
    .filter((track) => track.title !== "")
    .map((track) => ({
      position: track.position === "" ? null : track.position,
      title: track.title,
      duration: track.duration === "" ? null : track.duration,
    }));
}

/**
 * «Añadir canciones»: parses the pasted list with `addTracksFromText`
 * and adds its songs to the editable rows (UI-V11, ALG-V13). Every
 * line gives a position, a title and a duration.
 * @returns {void}
 */
function handleTracksApply() {
  const text = controlValue(els.editTracksText);
  const existing = readEditableRows();
  const parsed = addTracksFromText(text, existing);

  if (parsed.length === 0) {
    setMessage(els.editError, EDIT_TRACKS_EMPTY_MESSAGE);
    return;
  }

  editorState.tracks = [...existing, ...parsed.map(toEditorTrack)];
  renderEditableTracks();
  if (els.editTracksText) els.editTracksText.value = "";
  setMessage(els.editError, "");
  showStatusNotice(EDIT_TRACKS_ADDED_MESSAGE);
}

/**
 * «Añadir canción»: adds an empty row to the editable songs (UI-V11).
 * @returns {void}
 */
function handleTracksAdd() {
  editorState.tracks = [
    ...readEditableRows(),
    { position: "", title: "", duration: "" },
  ];
  renderEditableTracks();
}

/**
 * Delegated click handler of the editable songs: the «Eliminar» button
 * of a row removes that row (UI-V11).
 * @param {Event} event
 * @returns {void}
 */
function handleEditTracksClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const remove = target.closest('[data-vinyl-role="track-remove"]');
  if (!(remove instanceof HTMLElement)) return;

  const row = remove.closest('[data-vinyl-role="track-edit"]');
  if (!(row instanceof HTMLElement)) return;

  const container = els.editTracksList;
  if (!container) return;

  const rows = Array.from(
    container.querySelectorAll('[data-vinyl-role="track-edit"]')
  );
  const index = rows.indexOf(row);
  if (index === -1) return;

  const next = readEditableRows();
  next.splice(index, 1);
  editorState.tracks = next;
  renderEditableTracks();
}

/**
 * `true` when the file of the cover is an image (AC-V40).
 * @param {unknown} file
 * @returns {boolean}
 */
function isImageFile(file) {
  if (!file || typeof file !== "object") return false;
  const type = typeof file.type === "string" ? file.type.trim().toLowerCase() : "";
  if (type !== "") return type.startsWith("image/");
  const name = typeof file.name === "string" ? file.name.trim().toLowerCase() : "";
  return /\.(png|jpe?g|gif|webp|bmp|avif)$/.test(name);
}

/**
 * Shows the cover of the editor in the live preview (AC-V40).
 * @param {string} url
 * @returns {void}
 */
function showCoverPreview(url) {
  const preview = els.editCoverPreview;
  if (!preview) return;
  const source = trimmedText(url);
  if (source === "") {
    preview.removeAttribute("src");
    preview.hidden = true;
    return;
  }
  preview.setAttribute("src", source);
  preview.hidden = false;
}

/**
 * Validates the external cover URL of the editor while it is written
 * (UI-CX05, REQ-CX04, ALG-CX03-R1..R4).
 *
 * - An empty field clears the preview (the stored cover is kept).
 * - A valid `https:` URL is previewed at once with its normalized
 *   form (`url.href`).
 * - An invalid URL is reported with the shared toast and it is never
 *   previewed nor persisted (ALG-CX03-R4).
 *
 * @returns {void}
 */
function handleCoverUrlInput() {
  const value = trimmedText(controlValue(els.editCoverUrl));

  if (value === "") {
    if (editorState.coverDataUrl === null) showCoverPreview("");
    return;
  }

  const validation = validateCoverUrl(value);
  if (!validation.ok) {
    // The invalid value is not previewed: the preview is cleared and
    // the reason is shown in the shared toast (ALG-CX03-R4).
    showToast({ message: validation.reason, kind: "error" });
    if (editorState.coverDataUrl === null) showCoverPreview("");
    return;
  }

  if (editorState.coverDataUrl === null) {
    showCoverPreview(validation.url.href);
  }
}

/**
 * Releases the object URL of the live preview (ALG-V13).
 * @returns {void}
 */
function revokeCoverPreviewUrl() {
  const url = editorState.coverPreviewUrl;
  if (url !== "" && typeof URL !== "undefined") {
    try {
      if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
    } catch (error) {
      // The browser may refuse to release an unknown URL: it is ignored.
    }
  }
  editorState.coverPreviewUrl = "";
}

/**
 * Chooses the cover of the editor: the preview is updated at once and
 * the file is converted into a Data URL of at most 900 KB (AC-V40,
 * AC-V42, ALG-V13).
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleCoverFileChange(event) {
  // Every pick of a file invalidates the read that is still in flight:
  // the answer of a previous pick never overwrites the newer cover
  // (ALG-V13, AC-V40). The token is captured after the bump.
  editorToken += 1;
  const token = editorToken;

  const target = event && event.target ? event.target : null;
  const files = target && target.files ? target.files : null;
  const file = files && files.length > 0 ? files[0] : null;

  setMessage(els.editCoverError, "");
  editorState.coverDataUrl = null;

  if (!file) {
    revokeCoverPreviewUrl();
    showCoverPreview(trimmedText(controlValue(els.editCoverUrl)));
    return;
  }

  if (!isImageFile(file)) {
    // A file that is not an image never becomes a cover and it never
    // paints a broken preview: only the notice is shown (AC-V40).
    revokeCoverPreviewUrl();
    showCoverPreview(trimmedText(controlValue(els.editCoverUrl)));
    setMessage(els.editCoverError, EDIT_COVER_INVALID_MESSAGE);
    return;
  }

  // Live preview (ALG-V13, AC-V40): the object URL is shown at once.
  let previewUrl = "";
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    try {
      previewUrl = URL.createObjectURL(file);
    } catch (error) {
      previewUrl = "";
    }
  }
  revokeCoverPreviewUrl();
  editorState.coverPreviewUrl = previewUrl;
  showCoverPreview(
    previewUrl !== "" ? previewUrl : trimmedText(controlValue(els.editCoverUrl))
  );

  const dataUrl = await attachCoverDataUrl(file);

  // The editor may have been reset, closed or reused for another vinyl
  // while the file was being read: the answer is discarded and it
  // never paints over the current editor (AC-V40, AC-V42).
  if (token !== editorToken) return;

  if (typeof dataUrl !== "string" || dataUrl === "") {
    // The image still weighs more than 900 KB after being compressed
    // (AC-V42, D-V15): no cover is saved.
    editorState.coverDataUrl = null;
    setMessage(els.editCoverError, EDIT_COVER_TOO_LARGE_MESSAGE);
    return;
  }

  editorState.coverDataUrl = dataUrl;
  setMessage(els.editCoverError, "");
}

/**
 * Resets the state of the editor (UI-V11, T-V12).
 * @returns {void}
 */
function resetEditorState() {
  // The token invalidates the cover reads that are still in flight.
  editorToken += 1;
  revokeCoverPreviewUrl();
  editorState = createEditorState();
  renderEditableTracks();
  showCoverPreview("");
  setMessage(els.editCoverError, "");
}

/**
 * Reads the collection again, so the grid of «Mi Colección» shows the
 * vinyl that has just been written.
 * @returns {Promise<void>}
 */
async function refreshLibrary() {
  if (!listVinyls) return;
  try {
    const snapshot = await listVinyls();
    handleLibrary(snapshot);
  } catch (error) {
    // The real-time subscription repaints the collection on its own.
  }
}

/**
 * Wires the editor `<dialog id="vinyl-edit">` (UI-V11, T-V12): the
 * form, the cover file, the pasted list and the editable songs.
 * @returns {void}
 */
function setupEditor() {
  if (els.editForm) {
    // The Spanish notices replace the native validation of the browser
    // (`required`).
    els.editForm.noValidate = true;
  }
  if (els.editCoverFile) {
    on(els.editCoverFile, "change", (event) => {
      void handleCoverFileChange(event);
    });
  }
  if (els.editCoverUrl) {
    // The external cover URL is validated while it is written
    // (UI-CX05, ALG-CX03-R4): an invalid value is never previewed
    // nor persisted.
    on(els.editCoverUrl, "input", () => {
      handleCoverUrlInput();
    });
    on(els.editCoverUrl, "change", () => {
      handleCoverUrlInput();
    });
  }
  if (els.editTracksApply) {
    on(els.editTracksApply, "click", () => handleTracksApply());
  }
  if (els.editTracksAdd) {
    on(els.editTracksAdd, "click", () => handleTracksAdd());
  }
  if (els.editTracksList) {
    on(els.editTracksList, "click", handleEditTracksClick);
  }
}

/* ------------------------------------------------------------------ */
/* Artist profile (REQ-UI-03, AC-UI-03-a, AC-UI-03-b, AC-UI-03-c)      */
/* ------------------------------------------------------------------ */

/**
 * Injects the provider of the data of the profile of an artist
 * (REQ-APP-01).
 *
 * The provider receives the artist and resolves its vinyls and its
 * experiences; this view only consumes the `experiences` part. The
 * shell (`app.js`) wires it, so the view never imports the repository
 * of the experiences.
 *
 * @param {null | ((artist: { name?: string }) => Promise<{ vinyls?: Array<Record<string, unknown>>, experiences?: Array<Record<string, unknown>> }>)} fn
 * @returns {void}
 */
export function setVinylsArtistProfileDataProvider(fn) {
  vinylsArtistProfileExperiencesProvider = typeof fn === "function" ? fn : null;
}

/**
 * Reads the experiences of the user for the profile of an artist.
 *
 * The read never breaks the profile: a failure (no provider, no
 * session, no network, …) is registered with `console.warn` and the
 * profile shows its empty state (AC-UI-03-b).
 *
 * @param {{ name?: string }} [artist] Artista cuyo perfil se abre.
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
async function loadArtistProfileExperiences(artist) {
  const provider = vinylsArtistProfileExperiencesProvider;
  // Sin proveedor (el shell todavía no lo ha registrado) el perfil
  // muestra su estado vacío de experiencias (AC-UI-03-a).
  if (!provider) return [];
  try {
    const result = await provider(artist ?? {});
    // El proveedor compartido resuelve `{ vinyls, experiences }`: la
    // vista solo consume la parte `experiences` (REQ-APP-01).
    if (Array.isArray(result)) return result;
    const data = isPlainObject(result) ? result : {};
    const experiences = data.experiences;
    return Array.isArray(experiences) ? experiences : [];
  } catch (error) {
    console.warn(
      "[vinyls] No se pudieron cargar las experiencias del perfil del artista.",
      error
    );
    return [];
  }
}

/**
 * Key of a vinyl of the profile: its document id (the fallback is its
 * title and its artist), so every vinyl is shown once (AC-UI-03-a).
 * @param {Record<string, unknown>} vinyl
 * @returns {string}
 */
function artistProfileVinylKey(vinyl) {
  const source = isPlainObject(vinyl) ? vinyl : {};
  const id =
    trimmedText(source.id) || trimmedText(source.docId) || trimmedText(source.vinylId);
  if (id !== "") return `id:${id}`;
  return `t:${trimmedText(source.title)}|${trimmedText(source.artist)}`;
}

/**
 * Key of an experience of the profile: its document id (the fallback is
 * its title and its date), so every experience is shown once
 * (AC-UI-03-a).
 * @param {Record<string, unknown>} experience
 * @returns {string}
 */
function artistProfileExperienceKey(experience) {
  const source = isPlainObject(experience) ? experience : {};
  const id = trimmedText(source.id);
  if (id !== "") return `id:${id}`;
  return `t:${trimmedText(source.title)}|${trimmedText(source.startDate)}`;
}

/**
 * Removes the repeated documents of a list (AC-UI-03-a).
 * @template {Record<string, unknown>} T
 * @param {T[]} list
 * @param {(item: T) => string} keyOf
 * @returns {T[]}
 */
function dedupeByKey(list, keyOf) {
  const seen = new Set();
  const result = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!isPlainObject(item)) continue;
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/**
 * Resolves the image of the artist of the profile (AC-UI-03-b): the
 * cached image wins over the remote one. An empty result means that
 * the profile shows the text placeholder.
 * @param {Record<string, unknown>} artist
 * @returns {string}
 */
function resolveArtistProfileImageUrl(artist) {
  const source = isPlainObject(artist) ? artist : {};
  const cached = trimmedText(source.cacheImageUrl);
  if (cached !== "") return cached;
  return trimmedText(source.imageUrl);
}

/**
 * Creates the image of the artist of the profile (AC-UI-03-b).
 *
 * When there is no image (or it fails to load) a text placeholder is
 * shown: a broken icon is never shown.
 * @param {Record<string, unknown>} artist
 * @param {string} name
 * @returns {HTMLElement}
 */
function createArtistProfileImage(artist, name) {
  const wrapper = document.createElement("div");
  wrapper.className = "vinyls-artist-profile__image";

  const placeholder = createTextElement(
    "span",
    ARTIST_PROFILE_NO_IMAGE_LABEL,
    "vinyls-artist-profile__placeholder"
  );
  placeholder.hidden = true;
  wrapper.appendChild(placeholder);

  const url = resolveArtistProfileImageUrl(artist);
  if (url === "") {
    placeholder.hidden = false;
    return wrapper;
  }

  const image = document.createElement("img");
  image.className = "vinyls-artist-profile__photo";
  image.alt = name;
  image.loading = "lazy";
  on(
    image,
    "error",
    () => {
      // A broken image is never shown: the placeholder takes its place.
      image.hidden = true;
      placeholder.hidden = false;
    },
    artistProfileScope
  );
  image.src = url;
  wrapper.appendChild(image);

  return wrapper;
}

/**
 * Creates a section of the profile: its title and its (still empty)
 * list.
 * @param {string} titleText
 * @param {string} className
 * @returns {{ section: HTMLElement, list: HTMLElement }}
 */
function createArtistProfileSection(titleText, className) {
  const section = document.createElement("section");
  section.className = `vinyls-artist-profile__section ${className}`;

  const heading = document.createElement("h3");
  heading.className = "vinyls-artist-profile__subtitle";
  heading.textContent = titleText;
  section.appendChild(heading);

  const list = document.createElement("ul");
  list.className = "vinyls-artist-profile__list";
  section.appendChild(list);

  return { section, list };
}

/**
 * Paints the items of a list of the profile (or its empty message).
 * @param {HTMLElement|null} list
 * @param {Array<{ title: string, meta: string }>} items
 * @param {string} emptyText
 * @returns {void}
 */
function fillArtistProfileList(list, items, emptyText) {
  if (!list) return;
  clearNode(list);

  if (items.length === 0) {
    list.appendChild(
      createTextElement("li", emptyText, "vinyls-artist-profile__empty")
    );
    return;
  }

  for (const item of items) {
    const row = document.createElement("li");
    row.className = "vinyls-artist-profile__item";

    const title = document.createElement("span");
    title.className = "vinyls-artist-profile__item-title";
    title.textContent = item.title;
    row.appendChild(title);

    if (item.meta !== "") {
      const meta = document.createElement("span");
      meta.className = "vinyls-artist-profile__item-meta";
      meta.textContent = item.meta;
      row.appendChild(meta);
    }

    list.appendChild(row);
  }
}

/**
 * Date of an experience of the profile, formatted the `es-ES` way.
 * @param {Record<string, unknown>} experience
 * @returns {string}
 */
function artistProfileExperienceDate(experience) {
  const source = isPlainObject(experience) ? experience : {};
  const start = trimmedText(source.startDate);
  const end = trimmedText(source.endDate);
  const raw = start !== "" ? start : end;
  if (raw === "") return "";

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (match === null) return raw;

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
  if (Number.isNaN(date.getTime())) return raw;

  return new Intl.DateTimeFormat("es-ES", { dateStyle: "medium" }).format(date);
}

/**
 * Creates (or reuses) the `<dialog>` of the profile of an artist.
 *
 * The dialog lives in the section of the vinyls and it is never
 * duplicated: a second open rebuilds its content (AC-UI-03-c).
 *
 * @param {HTMLElement} root
 * @returns {HTMLDialogElement}
 */
function ensureArtistProfileDialog(root) {
  if (artistProfileDialog && artistProfileDialog.isConnected) {
    return artistProfileDialog;
  }

  disposeScope(artistProfileDialogScope);
  artistProfileDialogScope = [];

  const dialog = document.createElement("dialog");
  dialog.className = "vinyls-artist-profile";
  dialog.setAttribute("aria-label", ARTIST_PROFILE_TITLE);
  root.appendChild(dialog);
  artistProfileDialog = dialog;

  // The native dialog closes itself with the keyboard (Escape): the
  // "close" event removes it from the DOM.
  on(dialog, "close", () => removeArtistProfileDialog(), artistProfileDialogScope);

  // Without a native dialog the keyboard does not close it.
  on(
    dialog,
    "keydown",
    (event) => {
      if (!event || event.key !== "Escape") return;
      if (typeof dialog.showModal === "function") return;
      event.preventDefault();
      closeArtistProfile();
    },
    artistProfileDialogScope
  );

  return dialog;
}

/**
 * Opens the native `<dialog>` of the profile of an artist.
 * @param {HTMLDialogElement|null} dialog
 * @returns {void}
 */
function openArtistProfileDialog(dialog) {
  if (!dialog) return;
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") {
    dialog.showModal();
    return;
  }
  dialog.setAttribute("open", "");
}

/**
 * Paints the profile of an artist inside its `<dialog>`
 * (REQ-UI-03).
 *
 * The dialog is reused: it never lives twice in the DOM and its content
 * is rebuilt on every open (no double render, AC-UI-03-c).
 *
 * @param {Record<string, unknown>} artist
 * @param {{ vinyls: Array<Record<string, unknown>> }} match
 * @returns {void}
 */
function renderArtistProfile(artist, match) {
  const root = els.root;
  if (!root) return;

  disposeScope(artistProfileScope);
  artistProfileScope = [];

  const dialog = ensureArtistProfileDialog(root);
  clearNode(dialog);

  const name = trimmedText(artist.name);

  // Header: the image of the artist, its name and the close button.
  const header = document.createElement("div");
  header.className = "vinyls-artist-profile__header";
  header.appendChild(createArtistProfileImage(artist, name));

  const title = document.createElement("h2");
  title.className = "vinyls-artist-profile__title";
  title.textContent = name;
  header.appendChild(title);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "vinyls-artist-profile__close btn btn--secondary";
  close.textContent = ARTIST_PROFILE_CLOSE_LABEL;
  close.setAttribute("aria-label", `${ARTIST_PROFILE_CLOSE_LABEL}: ${name}`);
  on(close, "click", () => closeArtistProfile(), artistProfileScope);
  header.appendChild(close);
  dialog.appendChild(header);

  // The matched vinyls (the snapshot of the library of this view).
  const vinyls = dedupeByKey(match.vinyls, artistProfileVinylKey).map((vinyl) => ({
    title:
      trimmedText(vinyl.title) !== ""
        ? trimmedText(vinyl.title)
        : ARTIST_PROFILE_UNTITLED_VINYL_MESSAGE,
    meta: trimmedText(vinyl.artist),
  }));

  const vinylsSection = createArtistProfileSection(
    ARTIST_PROFILE_VINYLS_TITLE,
    "vinyls-artist-profile__vinyls"
  );
  fillArtistProfileList(
    vinylsSection.list,
    vinyls,
    ARTIST_PROFILE_EMPTY_VINYLS_MESSAGE
  );
  dialog.appendChild(vinylsSection.section);

  // The related experiences: they are read after the dialog is opened.
  const experiencesSection = createArtistProfileSection(
    ARTIST_PROFILE_EXPERIENCES_TITLE,
    "vinyls-artist-profile__experiences"
  );
  fillArtistProfileList(
    experiencesSection.list,
    [],
    ARTIST_PROFILE_LOADING_MESSAGE
  );
  dialog.appendChild(experiencesSection.section);
  artistProfileExperiencesList = experiencesSection.list;

  openArtistProfileDialog(dialog);
}

/**
 * Paints the experiences related to the vinyls of the profile
 * (REQ-UI-03, AC-UI-03-a).
 * @param {Array<Record<string, unknown>>} experiences
 * @returns {void}
 */
function renderArtistProfileExperiences(experiences) {
  const list = artistProfileExperiencesList;
  if (!list) return;

  const items = dedupeByKey(experiences, artistProfileExperienceKey).map(
    (experience) => ({
      title:
        trimmedText(experience.title) !== ""
          ? trimmedText(experience.title)
          : ARTIST_PROFILE_UNTITLED_EXPERIENCE_MESSAGE,
      meta: artistProfileExperienceDate(experience),
    })
  );

  fillArtistProfileList(
    list,
    items,
    ARTIST_PROFILE_EMPTY_EXPERIENCES_MESSAGE
  );
}

/**
 * Opens the profile of an artist (REQ-UI-03, AC-UI-03-a, AC-UI-03-b,
 * AC-UI-03-c).
 *
 * The vinyls come from the snapshot of the library of this view and the
 * related experiences from the provider that the shell injects
 * (REQ-APP-01). Both are
 * resolved with `matchVinylsByArtistName` (the shared state of
 * `experiencesState.js`), so the data of the two views come from the
 * same source (AC-UI-03-c).
 *
 * @param {{ name?: string, imageUrl?: string, cacheImageUrl?: string }} artist
 * @returns {Promise<void>}
 */
export async function openArtistProfileVinyls(artist) {
  const source = isPlainObject(artist) ? artist : {};
  const name = trimmedText(source.name);
  if (name === "") return;

  const token = ++artistProfileToken;

  // The vinyls of the artist are the ones of the library of this view
  // that match by name (REQ-MATCH-01).
  const match = matchVinylsByArtistName({ name }, library, []);
  renderArtistProfile(source, match);

  const experiences = await loadArtistProfileExperiences(source);

  // The view was unmounted (or another profile was opened) while the
  // experiences were read: the answer never paints over the next state.
  if (token !== artistProfileToken) return;
  if (!artistProfileDialog || !artistProfileDialog.isConnected) return;

  // The experiences related to the vinyls of the profile are the ones
  // whose `vinylId` points to a matched vinyl (REQ-UI-03).
  const full = matchVinylsByArtistName({ name }, library, experiences);
  renderArtistProfileExperiences(full.relatedExperiences);
}

/**
 * Closes the profile of an artist and removes it from the DOM.
 * @returns {void}
 */
function closeArtistProfile() {
  const dialog = artistProfileDialog;
  if (!dialog) {
    removeArtistProfileDialog();
    return;
  }

  try {
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
  } catch (error) {
    // A dialog that cannot be closed is removed anyway.
  }

  removeArtistProfileDialog();
}

/**
 * Removes the dialog of the profile and every listener it owns.
 * @returns {void}
 */
function removeArtistProfileDialog() {
  disposeScope(artistProfileScope);
  artistProfileScope = [];
  disposeScope(artistProfileDialogScope);
  artistProfileDialogScope = [];

  const dialog = artistProfileDialog;
  artistProfileDialog = null;
  artistProfileExperiencesList = null;
  if (dialog && dialog.isConnected) dialog.remove();
}

/**
 * Makes the artist line of a card the entry point of the profile of
 * the artist (REQ-UI-03).
 *
 * The line stays where it is (the layout of the card never changes):
 * it becomes a button-like element with its accessible name and its
 * listeners belong to the scope of the card, so they are removed when
 * the card is replaced and when the view is unmounted.
 *
 * @param {HTMLElement} element
 * @param {string} artistName
 * @param {Record<string, unknown>} source
 * @param {Array<() => void>} scope
 * @returns {void}
 */
function setupArtistProfileTrigger(element, artistName, source, scope) {
  element.setAttribute("role", "button");
  element.setAttribute("tabindex", "0");
  element.setAttribute(
    "aria-label",
    `${ARTIST_PROFILE_TRIGGER_LABEL} ${artistName}`
  );
  // The line is a flex item of the card since it lives next to the
  // main button: it keeps its own height and its own width.
  element.style.flex = "0 0 auto";
  element.style.cursor = "pointer";

  const open = (event) => {
    // The click must not reach the card (it would open the detail of
    // the vinyl instead of the profile of the artist).
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    void openArtistProfileVinyls({
      name: artistName,
      imageUrl:
        trimmedText(source.artistImageUrl) || trimmedText(source.coverUrl),
    });
  };

  on(element, "click", open, scope);
  on(
    element,
    "keydown",
    (event) => {
      if (!event || (event.key !== "Enter" && event.key !== " ")) return;
      open(event);
    },
    scope
  );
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
  collectionsState = createCollectionsState();
  editorState = createEditorState();
  // The profile of an artist never survives a mount: the dialog of the
  // previous one is removed and the pending read is invalidated, so
  // the next mount never shows the profile of another artist
  // (REQ-UI-03).
  artistProfileToken += 1;
  removeArtistProfileDialog();
  // The button «Añadir a biblioteca» of the header is created again
  // by the next mount (UI-CX02).
  detailAddItem = null;
  detailAddMounted = false;
  detailAddCreated = false;
  // The guard tokens are never reset: bumping them invalidates the
  // requests still in flight from a previous mount.
  invalidateCatalogRequests();
  collectionToken += 1;
  shelvesToken += 1;

  setupTabs();
  setupCatalog();
  setupManualAdd();
  setupCollections();
  setupEditor();
  setupCollectionControls();
  setupPendingFilter();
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
  collectionsState = createCollectionsState();
  // The editor releases the object URL of its preview (T-V12).
  resetEditorState();
  // The editor is closed and its state is reset, so the next mount never
  // shows the songs of another vinyl (T-V12).
  if (
    els.editDialog &&
    typeof els.editDialog.close === "function" &&
    els.editDialog.open
  ) {
    els.editDialog.close();
  }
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
  // The button «Añadir a biblioteca» is removed by its own cleanup
  // (the one of `cleanups`): its state is reset here, so the next
  // mount creates it again (UI-CX02).
  detailAddItem = null;
  detailAddMounted = false;
  detailAddCreated = false;
  els.detailAdd = null;
  // The notes of the detail are reset, so the next mount never shows
  // the notes of another vinyl.
  resetNotes();
  // The tracklist of the detail is reset too (AC-V19).
  resetTracklist();
  // The retry button of the notes is created again by the next mount.
  els.detailNotesRetry = null;
  // The guard tokens are bumped, so the answers still in flight never
  // paint over the next mount.
  collectionToken += 1;
  shelvesToken += 1;
  invalidateCatalogRequests();
  // The profile of an artist is closed and removed, so the next mount
  // never shows the profile of another artist (REQ-UI-03).
  artistProfileToken += 1;
  closeArtistProfile();
  removeArtistProfileDialog();
}
