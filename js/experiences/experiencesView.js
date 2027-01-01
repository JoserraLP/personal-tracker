// =============================================================
// Experiences section view (T-E08).
//
// Base orchestrator of the «Experiencias» section. It owns the DOM of
// `#experiences-section` (skeleton of T-E03) and orchestrates the three
// modules of the change:
//
//   - `experiencesState.js` (T-E01): normalization, combinable filters
//     and the four sort keys (REQ-E09, ALG-E05).
//   - `experiencesRepository.js` (T-E04/T-E05): the only writer. The
//     view never touches Firestore directly (REQ-E02, SEC-E03).
//   - `experiencesApiClient.js` (T-E06): the only network layer. The
//     city search degrades to the manual fallback and the artist search
//     degrades to the manual artist (REQ-E03, REQ-E04, ALG-E02, ALG-E03).
//
// Scope of this task (T-E08):
//   - REQ-E09, ALG-E05, D-E08: the combinable filters (text with a
//     300 ms debounce, status, category and ticket status) and the four
//     sort orders (`date`, `rating`, `cost`, `recent`).
//   - UI-E03: the card `<article class="experience-card">` with its
//     short subtitle (the category), status/ticket badges, cost,
//     rating, photo (never a broken icon) and its actions. The long
//     texts (dates and notes) are not in the exterior of the card
//     (REQ-U02, D-U03): they stay editable in `#experience-dialog`
//     (Q-U02).
//   - UI-E04: the three forms of `#experience-dialog` selected by the
//     `modalType` of the category (travel, concert and general) with
//     the city search (manual fallback) and the artist search (chips
//     plus manual entry).
//   - UI-E05: the «Gestionar categorías» dialog with the editable
//     name, the editable ASCII slug, the `modalType` selector and the
//     protected system rows.
//   - REQ-E02..REQ-E05: create, edit and delete of the experiences and
//     the status transitions against the repository.
//   - ALG-E10: the idempotent legacy migration runs after the seed of
//     the categories (D-E11).
//
// Scope of this task (T-E09):
//   - REQ-E06, REQ-E07, UI-E06, UI-E07, UI-E08, UI-E10, ALG-E06,
//     ALG-E08: the «Mapa y Países» tab (the world map with Leaflet and
//     its GeoJSON layer, the atlas
//     of flags with its instant search and its «Todos / Visitados /
//     Pendientes» filter, the detail dialog of a country with its
//     clickable list of trips and the statistics panel).
//
// Scope of this task (T-E10):
//   - REQ-E08, UI-E02, UI-E09, ALG-E09, AC-E12: the «Modo Ruleta»
//     dialog with its pool of pending experiences, its category and
//     budget filters, the ~1.2 s animation that respects
//     `prefers-reduced-motion` and the result with the «Volver a
//     girar», «Ver / Editar» and «Marcar como realizada» buttons.
//
// Conventions: ESM module without build step (REQ-C1), English
// identifiers and comments, Spanish (es-ES) user-facing strings,
// UTF-8 without BOM. Every listener registered here is removed again by
// `unmountExperiences` (pattern of `js/wishlist/wishlistView.js`).
// =============================================================

import {
  computeDaysCount,
  computeExperienceStats,
  computeRoulettePool,
  deriveCountrySummaries,
  filterExperiences,
  getVisitedCountryCodes,
  isValidCategorySlug,
  matchVinylsByArtistName,
  normalizeExperience,
  normalizeExperienceCategory,
  normalizeName,
  pickRandomExperience,
  sortExperiences,
} from "./experiencesState.js";

import { WORLD_COUNTRIES } from "./worldCountriesData.js";

import {
  MAP_FALLBACK_MESSAGE,
  collectCityMarkers,
  createMapController,
  isLeafletAvailable,
} from "./mapViewport.js";

import {
  OTHER_CATEGORY_ID,
  addExperience,
  deleteExperience,
  deleteExperienceCategory,
  getRecentArtists,
  listExperienceCategories,
  listExperiences,
  migrateLegacyExperiences,
  renameExperienceCategory,
  seedExperienceCategories,
  setExperienceStatus,
  updateExperience,
  upsertExperienceCategory,
  upsertRecentArtist,
} from "./experiencesRepository.js";

import {
  buildManualArtist,
  isGeocodingUnavailable,
  searchArtists,
  searchCities,
  toTravelData,
} from "./experiencesApiClient.js";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/**
 * @typedef {Object} ExperienceCategoryView
 * @property {string} id English slug (`cat_*`).
 * @property {string} name Visible name in Spanish.
 * @property {"travel"|"concert"|"general"} modalType
 * @property {boolean} isSystem
 */

/**
 * @typedef {Object} ArtistDraft
 * @property {string|null} id Deezer id (`null` for a manual artist).
 * @property {string} name
 * @property {"remote"|"manual"} source
 * @property {string|null} imageUrl
 */

/**
 * Suggestion of the artist search: a cached artist (with its `usedAt`)
 * or an artist of the Deezer proxy (REQ-UI-01, REQ-UI-02,
 * UI-AUTOCOMPLETE).
 *
 * @typedef {Object} ArtistSuggestion
 * @property {string} artistId
 * @property {string} name
 * @property {string} normalizedName
 * @property {string} [imageUrl]
 * @property {number} [usedAt]
 * @property {"remote"|"manual"} source
 */

/**
 * State of the artist search (UI-EFX-01, REQ-EFX-02).
 *
 * Exactly one phase is visible at a time: the feedback container shows
 * the loading text, the empty text, the error message with its «Reintentar»
 * button or the list of results.
 *
 * @typedef {{ phase: "idle" }
 *   | { phase: "loading"; query: string }
 *   | { phase: "empty"; query: string }
 *   | { phase: "error"; query: string; error: string; message: string }
 *   | { phase: "provider_unavailable"; query: string; artists: ArtistSuggestion[] }
 *   | { phase: "rate_limited"; query: string; artists: ArtistSuggestion[] }
 *   | { phase: "results"; query: string; artists: ArtistSuggestion[] }} ArtistSearchState
 */

/**
 * Artist whose profile is opened (REQ-UI-03).
 *
 * It accepts the draft shape of the concert form (`id`, `name`,
 * `imageUrl`) and the normalized shape of the search (`artistId`,
 * `name`, `imageUrl`).
 *
 * @typedef {Object} ArtistProfileRequest
 * @property {string} [artistId]
 * @property {string} [id]
 * @property {string} name
 * @property {string} [imageUrl]
 * @property {string} [cacheImageUrl]
 */

/**
 * Data of the profile of an artist (REQ-UI-03).
 *
 * @typedef {Object} ArtistProfileData
 * @property {Array<Record<string, unknown>>} vinyls
 * @property {Array<Record<string, unknown>>} experiences
 * @property {Record<string, unknown>} [artist]
 */

/**
 * @typedef {Object} ExperienceDraft
 * @property {string} categoryId
 * @property {"travel"|"concert"|"general"} modalType
 * @property {string} title
 * @property {"wishlist"|"done"} status
 * @property {string} startDate
 * @property {string} endDate
 * @property {string} cost
 * @property {string} companions
 * @property {string} rating
 * @property {string} imageUrl
 * @property {string} notes
 * @property {boolean} isRepeatable
 * @property {string} transport
 * @property {string} city
 * @property {string} country
 * @property {string} countryCode
 * @property {number|null} lat
 * @property {number|null} lon
 * @property {string} citySearch
 * @property {string} artistSearch
 * @property {string} manualArtist
 * @property {ArtistDraft[]} artists
 * @property {string} venue
 * @property {string} concertCity
 * @property {string} tourName
 * @property {"pending_ticket"|"ticket_bought"|"attended"} ticketStatus
 * @property {string} favoriteSong
 * @property {string} setlistUrl
 */

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Debounce of the instant search of the list (D-E08, ALG-E05). */
const SEARCH_DEBOUNCE_MS = 300;

/** Debounce of the city and the artist searches (UI-E04). */
const LOOKUP_DEBOUNCE_MS = 300;

/** Debounce of the instant search of the atlas of flags (UI-E07, D-E08). */
const FLAG_SEARCH_DEBOUNCE_MS = 300;

/** Placeholder of the empty values of the statistics panel (UI-E10). */
const EMPTY_VALUE = "—";

/** Values of the filter of the atlas of flags (UI-E07). */
const FLAG_FILTER_VALUES = new Set(["all", "visited", "pending"]);

/** Canonical Spanish name and flag of every country (D-E04). */
const COUNTRY_BY_CODE = new Map(
  WORLD_COUNTRIES.map((country) => [country.code, country])
);

/** Minimum length of a free-text query (ALG-E02, ALG-E03). */
const MIN_QUERY_LENGTH = 2;

/**
 * Maximum number of suggestions of the artist search (UI-AUTOCOMPLETE,
 * REQ-UI-01).
 */
const AUTOCOMPLETE_LIMIT = 10;

/**
 * Maximum number of cached artists read from the repository
 * (REQ-UI-01, AC-UI-01-a).
 */
const RECENT_ARTISTS_LIMIT = 10;

/** Value of the filters and the orders that do not restrict (ALG-E05). */
const ALL_FILTER_VALUE = "all";

/** Default sort key: «Más recientes» (ALG-E05). */
const DEFAULT_SORT_KEY = "recent";

/** Duration of the spin animation of the roulette (UI-E09, AC-E12). */
const ROULETTE_SPIN_MS = 1200;

/** Sort keys accepted by `#experiences-sort` (ALG-E05). */
const SORT_KEYS = new Set(["date", "rating", "cost", "recent"]);

/** Status values accepted by the form and the filters (contrato 4.1). */
const STATUS_VALUES = new Set(["wishlist", "done"]);

/** Ticket status values accepted by the form and the filters. */
const TICKET_STATUS_VALUES = new Set([
  "pending_ticket",
  "ticket_bought",
  "attended",
]);

/** Modal types of the three forms of the dialog (UI-E04). */
const MODAL_TYPE_VALUES = new Set(["travel", "concert", "general"]);

/** Slug format of a category (REQ-E01, ALG-E04). */
const CATEGORY_SLUG_PATTERN = /^cat_[a-z0-9_]+$/;

/** Ceiling of a Data URL: 120 KB = 120 * 1024 bytes (D-E10). */
const MAX_IMAGE_DATA_URL_BYTES = 120 * 1024;

/** Visible name of the fallback category of the deleted categories. */
const OTHER_CATEGORY_NAME = "Retos y Otros";

/** Spanish labels of the status of an experience (UI-E03). */
const STATUS_LABELS = Object.freeze({
  wishlist: "Por hacer",
  done: "Realizado",
});

/** Spanish labels of the ticket status of a concert (UI-E03). */
const TICKET_STATUS_LABELS = Object.freeze({
  pending_ticket: "Sin entrada",
  ticket_bought: "Entrada comprada",
  attended: "Asistido",
});

/** Spanish labels of the three forms of the dialog (UI-E04). */
const MODAL_TYPE_LABELS = Object.freeze({
  travel: "Viaje",
  concert: "Concierto",
  general: "General",
});

/** Money formatted the `es-ES` way (D-E09). */
const CURRENCY_FORMATTER = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

/** Dates formatted the `es-ES` way, without timezone shifts. */
const DATE_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * All the user-facing strings of the section, in Spanish (es-ES).
 * @type {Record<string, string>}
 */
const MESSAGES = Object.freeze({
  // General.
  loadError: "No se pudieron cargar las experiencias. Inténtalo de nuevo.",
  categoriesLoadError:
    "No se pudieron cargar las categorías. Inténtalo de nuevo.",
  countOne: "1 experiencia",
  countMany: "{count} experiencias",
  emptyCollection:
    "Todavía no tienes experiencias. Añade la primera con «Nueva experiencia».",
  emptyFilter: "No hay experiencias que coincidan con los filtros.",
  saved: "Experiencia guardada.",
  created: "Experiencia creada.",
  deleted: "Experiencia eliminada.",
  noChanges: "No hay cambios que guardar.",
  confirmDelete: "¿Eliminar esta experiencia?",
  saveError: "No se pudo guardar la experiencia.",
  deleteError: "No se pudo eliminar la experiencia.",
  markedDone: "Experiencia marcada como realizada.",
  markedWishlist: "Experiencia marcada como por hacer.",
  statusError: "No se pudo cambiar el estado de la experiencia.",

  // Dialog.
  dialogCreateTitle: "Nueva experiencia",
  dialogEditTitle: "Editar experiencia",
  errorTitleRequired: "El título de la experiencia es obligatorio.",
  errorCostInvalid: "El coste debe ser un número mayor o igual que 0.",
  errorRatingInvalid: "La valoración debe ser un número entre 1 y 10.",
  errorDateRange:
    "La fecha de fin no puede ser anterior a la fecha de inicio.",
  errorImageInvalid:
    "La imagen debe ser una URL http(s) o un Data URL válido.",
  errorImageTooLarge: "La imagen no puede superar los 120 KB.",
  ratingHintDone:
    "La puntuación solo se puede fijar cuando la experiencia está realizada.",
  ratingHintPending:
    "Marca la experiencia como realizada para poder puntuarla.",

  // Form fields.
  fieldCategory: "Categoría",
  fieldTitle: "Título",
  fieldStatus: "Estado",
  fieldStartDate: "Fecha de inicio",
  fieldEndDate: "Fecha de fin",
  fieldCost: "Coste (€)",
  fieldCompanions: "Compañeros",
  fieldRating: "Puntuación (1-10)",
  fieldImageUrl: "Imagen (URL)",
  fieldNotes: "Notas",
  fieldLocationNotes: "Ubicación y notas",
  fieldLocationNotesHint:
    "La ubicación libre y las notas se guardan en este campo.",
  fieldTransport: "Transporte",
  fieldCity: "Ciudad",
  fieldCountry: "País",
  fieldCountryCode: "Código de país (ISO-2)",
  fieldVenue: "Recinto",
  fieldConcertCity: "Ciudad",
  fieldTourName: "Gira o festival",
  fieldTicketStatus: "Estado de la entrada",
  fieldFavoriteSong: "Canción favorita",
  fieldSetlistUrl: "Enlace del setlist",
  fieldRepeatable: "Es repetible",
  placeholderTitle: "Escribe un título",
  placeholderImageUrl: "https://… o una imagen en base64",
  placeholderCountryCode: "ES",
  placeholderArtistSearch: "Busca un artista",
  placeholderManualArtist: "Nombre del artista",
  placeholderCitySearch: "Busca una ciudad",
  daysCount: "{count} días",
  daysCountOne: "1 día",
  daysCountUnknown: "Revisa las fechas del viaje",

  // City search.
  citySearchLabel: "Buscar ciudad",
  cityManualToggle: "Introducir la ciudad manualmente",
  cityManualHint:
    "Escribe la ciudad, el país y su código ISO-2 a mano.",
  geocodingFallback:
    "No se pudo consultar el buscador de ciudades. Introduce la ciudad manualmente.",
  geocodingError: "No se pudo buscar la ciudad.",
  cityEmpty: "No hay ciudades que coincidan con la búsqueda.",

  // Artist search.
  artistSearchLabel: "Buscar artista",
  artistManualLabel: "Añadir artista manual",
  artistManualButton: "Añadir artista",
  artistManualRequired: "Escribe el nombre del artista.",
  artistEmpty: "No hay artistas que coincidan con la búsqueda.",
  artistSearching: "Buscando…",
  artistRetry: "Reintentar",
  artistSearchError: "No se pudo buscar el artista. Inténtalo de nuevo.",
  artistProviderUnavailable:
    "Proveedor de artistas no disponible. Mostrando resultados guardados.",
  artistRateLimited:
    "Límite de búsquedas alcanzado. Reintentamos en unos segundos.",
  artistChipRemove: "Quitar",
  artistAdded: "Artista añadido.",
  artistRemoved: "Artista eliminado.",

  // Artist profile (REQ-UI-03, AC-UI-03-a, AC-UI-03-b).
  artistProfileButton: "Ver perfil",
  artistProfileTitle: "Perfil del artista",
  artistProfileClose: "Cerrar",
  artistProfileNoImage: "Sin imagen",
  artistProfileVinylsTitle: "Vinilos",
  artistProfileExperiencesTitle: "Experiencias relacionadas",
  artistProfileEmptyVinyls: "Sin vinilos emparejados.",
  artistProfileEmptyExperiences: "Sin experiencias relacionadas.",
  artistProfileUntitledVinyl: "Vinilo sin título",
  artistProfileUntitledExperience: "Experiencia sin título",
  artistProfileDataError:
    "No se pudieron cargar los datos del perfil del artista.",

  // Categories (UI-E05, ALG-E04).
  categoryNewName: "Nombre de la categoría",
  categoryNewSlug: "Identificador",
  categoryNewType: "Tipo de formulario",
  categorySave: "Guardar",
  categoryDelete: "Eliminar",
  categorySystemBadge: "Sistema",
  categorySaveNew: "Categoría guardada.",
  categoryRenamed: "Categoría renombrada.",
  categoryDeleted:
    "Categoría eliminada. Sus experiencias se han movido a «Retos y Otros».",
  categorySaveError: "No se pudo guardar la categoría.",
  categoryDeleteError: "No se pudo eliminar la categoría.",
  categoryNameRequired: "El nombre de la categoría es obligatorio.",
  categorySlugInvalid:
    "El identificador debe empezar por «cat_» y usar minúsculas, números o guiones bajos.",
  categorySlugEmpty:
    "El identificador no puede quedar vacío. Escribe uno, por ejemplo «cat_photography».",
  categorySystemProtected:
    "Ese identificador pertenece a una categoría del sistema.",
  categorySystemIdLocked:
    "El identificador de una categoría del sistema no se puede cambiar.",
  categoryDeleteConfirm:
    "Esta categoría no tiene experiencias. ¿Quieres eliminarla?",
  categoryDeleteConfirmWithCount:
    "Se eliminarán {count} experiencias de esta categoría y se moverán a «Retos y Otros». ¿Quieres continuar?",
  categoryDeleteSystem:
    "No se puede borrar una categoría del sistema.",

  // Map, atlas of flags, country dialog and statistics
  // (UI-E06, UI-E07, UI-E08, UI-E10).
  flagsEmpty: "No hay países que coincidan con la búsqueda o el filtro.",
  countryTripsOne: "1 viaje realizado",
  countryTripsMany: "{count} viajes realizados",
  countryDaysOne: "1 día",
  countryDaysMany: "{count} días",
  countryCompanions: "Compañeros",
  statsTravelStatus: "{done} realizados · {pending} pendientes",
  statsTravelCountries: "{count} países visitados ({percent}%)",
  statsTravelCitiesOne: "1 ciudad",
  statsTravelCitiesMany: "{count} ciudades",
  statsTravelDaysOne: "1 día",
  statsTravelDaysMany: "{count} días",
  statsTravelTopCountry: "País más visitado: {name}",
  statsConcertsStatus:
    "{attended} asistidos · {pending} pendientes ({withTicket} con entrada · {withoutTicket} sin entrada)",
  statsTopArtist: "Artista más visto: {name}",
  statsTicketsCost: "{amount} en entradas",

  // Roulette (UI-E02, UI-E09, ALG-E09, AC-E12).
  rouletteEmpty: "No hay experiencias pendientes para la ruleta",
  rouletteNoCost: "Sin coste",
  rouletteStatusError:
    "No se pudo marcar la experiencia como realizada.",
  rouletteSpinning: "Girando…",

  // Migration notice (UI-EFX-02, REQ-EFX-04, AC-EFX-09).
  migrationFailed:
    "No se pudieron importar tus datos guardados. El resto de la pestaña sigue funcionando.",
  migrationNoticeDismiss: "Cerrar aviso",
});

/* ------------------------------------------------------------------ */
/* Module state                                                        */
/* ------------------------------------------------------------------ */

/** @type {Record<string, HTMLElement|null>} */
let els = {};

/** @type {Array<() => void>} */
let cleanups = [];

/** @type {Array<() => void>} */
let formScope = [];

/** @type {Array<() => void>} */
let cityScope = [];

/** @type {Array<() => void>} */
let artistScope = [];

/** @type {Array<() => void>} */
let artistChipScope = [];

/**
 * Provider of the data of the artist profile (REQ-UI-03).
 *
 * The view never reads the repository of the other modules by itself:
 * `app.js` injects the provider with `setArtistProfileDataProvider`.
 * The provider receives the artist and returns (or resolves to) its
 * vinilos and its experiences.
 *
 * @type {null | ((artist: ArtistProfileRequest) => ArtistProfileData|Promise<ArtistProfileData>)}
 */
let artistProfileDataProvider = null;

/**
 * Listeners of the profile dialog of an artist (REQ-UI-03).
 * @type {Array<() => void>}
 */
let artistProfileScope = [];

/**
 * Listeners of the `<dialog>` of the profile of an artist.
 *
 * They belong to the dialog itself (not to its content), so they
 * survive a re-render and they are disposed with the dialog.
 * @type {Array<() => void>}
 */
let artistProfileDialogScope = [];

/**
 * `<dialog>` of the profile of an artist (`null` when it is closed).
 * @type {HTMLDialogElement|null}
 */
let artistProfileDialog = null;

/**
 * Guard token of the profile: it invalidates the answers that arrive
 * after an unmount, so an in-flight load never paints over the next
 * mount (pattern of `viewToken`).
 */
let artistProfileToken = 0;

/**
 * Listeners of the migration notice. They are not disposed on unmount:
 * the notice lives in the section and must stay dismissable (UI-EFX-02).
 * @type {Array<() => void>}
 */
let migrationScope = [];

/**
 * Current state of the artist search (UI-EFX-01, REQ-EFX-02).
 * @type {ArtistSearchState}
 */
let artistSearchState = { phase: "idle" };

/** Last query of the artist search (the «Reintentar» button reuses it). */
let lastArtistQuery = "";

/**
 * Id of the user that owns the view (`null` when it is unknown).
 *
 * It is the owner of the cached artists of the autocomplete
 * (REQ-UI-01, REQ-UI-02).
 * @type {string|null}
 */
let viewUid = null;

/**
 * Timestamp (ms) until which the artist proxy is rate limited
 * (AC-UI-02-a).
 */
let artistRateLimitUntil = 0;

/**
 * Timer that closes the rate-limit window of the artist proxy
 * (AC-UI-02-a).
 * @type {ReturnType<typeof setTimeout>|null}
 */
let artistRateLimitTimer = null;

/**
 * `true` when the notice of the migration was dismissed: it never
 * reappears in the same session (UI-EFX-02, AC-EFX-09).
 */
let migrationNoticeDismissed = false;

/** @type {Array<() => void>} */
let categoryScope = [];

/**
 * Leaflet controller of the map (`#experiences-map`, UI-E06, REQ-E17).
 *
 * It is created on the first activation of the «Mapa y Países» tab
 * (`ensureMapMounted`) and destroyed on unmount, so the mount is
 * idempotent and leaves no residual state (REQ-E17, NFR-E02).
 * @type {ReturnType<typeof createMapController>|null}
 */
let mapController = null;

/** Signature of the last atlas render (it avoids rebuilding it). */
let atlasSignature = "";

/** Normalized query of the instant search of the atlas (UI-E07). */
let flagQuery = "";

/** Filter of the atlas of flags: «all», «visited» or «pending». */
let flagFilter = "all";

/** Guard token of the search of the atlas of flags. */
let flagToken = 0;

/** @type {Array<ReturnType<typeof normalizeExperience>>} */
let experiences = [];

/** @type {ExperienceCategoryView[]} */
let categories = [];

/** @type {{ query: string, status: string, categoryId: string, ticketStatus: string }} */
let filters = createDefaultFilters();

/** @type {"date"|"rating"|"cost"|"recent"} */
let sortKey = DEFAULT_SORT_KEY;

/**
 * Guard token of the mount: it invalidates the answers that arrive
 * after an unmount, so an in-flight load never paints over a fresh
 * mount (pattern of `viewToken` in `js/wishlist/wishlistView.js`).
 */
let viewToken = 0;

/** Guard token of the city searches. */
let cityToken = 0;

/** Guard token of the artist searches. */
let artistToken = 0;

/** @type {string|null} Id of the experience being edited (null = new). */
let editingExperienceId = null;

/** @type {ReturnType<typeof normalizeExperience>|null} */
let originalExperience = null;

/** @type {ExperienceDraft} */
let draft = createDraft();

/** `true` when the manual city block is visible (AC-E04). */
let manualCityVisible = false;

/** @type {null | ((...args: any[]) => void) & { cancel: () => void }} */
let debouncedSearch = null;

/** @type {null | ((...args: any[]) => void) & { cancel: () => void }} */
let debouncedCitySearch = null;

/** @type {null | ((...args: any[]) => void) & { cancel: () => void }} */
let debouncedArtistSearch = null;

/** @type {null | ((...args: any[]) => void) & { cancel: () => void }} */
let debouncedFlagSearch = null;

/** @type {ReturnType<typeof normalizeExperience>|null} Result of the roulette. */
let rouletteCurrent = null;

/** Guard token of the spin of the roulette (UI-E09). */
let rouletteToken = 0;

/** Timer of the spin of the roulette (`null` when it is idle). */
let rouletteTimer = null;

/**
 * Random source of the roulette (private, ALG-E09).
 *
 * The random source is injected in the pure `pickRandomExperience(pool,
 * random)` of the state module, not in the view: this module only keeps
 * a private wrapper, so a test that replaces the global `Math.random`
 * also drives the roulette.
 */
const rouletteRandom = () => Math.random();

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
 * Shows or hides a node with its `hidden` attribute.
 * @param {HTMLElement|null} node
 * @param {boolean} visible
 */
function setVisible(node, visible) {
  if (!node) return;
  node.hidden = !visible;
}

/**
 * Registers a DOM listener and remembers how to remove it.
 *
 * The `scope` argument is the list of cleanups that owns the listener.
 * For convenience, a plain object in that position is read as the
 * `options` of `addEventListener` (e.g. `{ passive: false }` on the
 * `wheel` of the map, UI-E11).
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 * @param {Array<() => void>|AddEventListenerOptions|boolean} [scope]
 * @param {AddEventListenerOptions|boolean} [options]
 */
function on(target, type, handler, scope = cleanups, options = undefined) {
  if (!target) return;
  const owner = Array.isArray(scope) ? scope : cleanups;
  const listenerOptions = Array.isArray(scope) ? options : scope;
  target.addEventListener(type, handler, listenerOptions);
  owner.push(() => target.removeEventListener(type, handler));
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
 * Creates a `<button>` of the section.
 * @param {string} id
 * @param {string} label
 * @param {string} [className]
 * @returns {HTMLButtonElement}
 */
function createButton(id, label, className) {
  const button = document.createElement("button");
  button.id = id;
  button.type = "button";
  button.className = className || "btn";
  button.textContent = label;
  return button;
}

/**
 * Creates an `<input>` bound to a draft field.
 * @param {{
 *   id: string,
 *   field?: string,
 *   type?: string,
 *   value?: string,
 *   placeholder?: string,
 *   min?: number|string,
 *   max?: number|string,
 *   step?: number|string,
 *   autocomplete?: boolean,
 *   readOnly?: boolean
 * }} options
 * @returns {HTMLInputElement}
 */
function createInput(options) {
  const input = document.createElement("input");
  input.id = options.id;
  input.className = "experiences-input";
  input.type = options.type || "text";
  input.name = options.id;
  if (options.value !== undefined && options.value !== null) {
    input.value = String(options.value);
  }
  if (options.placeholder) input.placeholder = options.placeholder;
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);
  if (options.autocomplete === false) input.setAttribute("autocomplete", "off");
  if (options.readOnly) input.readOnly = true;
  if (options.field) input.dataset.experienceField = options.field;
  return input;
}

/**
 * Creates a `<select>` bound to a draft field.
 * @param {{
 *   id: string,
 *   field?: string,
 *   value?: string,
 *   options: Array<{ value: string, label: string }>
 * }} options
 * @returns {HTMLSelectElement}
 */
function createSelect(options) {
  const select = document.createElement("select");
  select.id = options.id;
  select.className = "experiences-input";
  select.name = options.id;
  for (const option of options.options) {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    select.appendChild(node);
  }
  select.value = options.value === undefined ? "" : String(options.value);
  if (options.field) select.dataset.experienceField = options.field;
  return select;
}

/**
 * Creates a `<textarea>` bound to a draft field.
 * @param {{ id: string, field?: string, value?: string, rows?: number }} options
 * @returns {HTMLTextAreaElement}
 */
function createTextarea(options) {
  const textarea = document.createElement("textarea");
  textarea.id = options.id;
  textarea.className = "experiences-input";
  textarea.name = options.id;
  textarea.rows = options.rows || 3;
  if (options.value) textarea.value = String(options.value);
  if (options.field) textarea.dataset.experienceField = options.field;
  return textarea;
}

/**
 * Creates a labelled field of the form.
 *
 * The optional `trailingControl` is appended after the main control: it
 * hosts the secondary actions of a field (the «Añadir artista» button
 * of the concert form, UI-E04).
 * @param {string} labelText
 * @param {HTMLElement} control
 * @param {string} [hintText]
 * @param {HTMLElement} [trailingControl]
 * @returns {HTMLElement}
 */
function createField(labelText, control, hintText, trailingControl) {
  const field = document.createElement("div");
  field.className = "experiences-field";

  const label = document.createElement("label");
  label.className = "experiences-label";
  label.htmlFor = control.id;
  label.textContent = labelText;
  field.appendChild(label);
  field.appendChild(control);

  if (trailingControl) {
    field.appendChild(trailingControl);
  }

  if (hintText) {
    field.appendChild(
      createTextElement("p", hintText, "experiences-hint")
    );
  }

  return field;
}

/**
 * Opens a native `<dialog>`.
 * @param {HTMLDialogElement|null} dialog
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
 * Asks the user for a confirmation. Without `window.confirm` the action
 * is cancelled (pattern of `js/wishlist/wishlistView.js`).
 * @param {string} message
 * @returns {boolean}
 */
function confirmAction(message) {
  try {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      return window.confirm(message) === true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Small format helpers                                                */
/* ------------------------------------------------------------------ */

/**
 * Formats an amount of money the `es-ES` way (D-E09).
 * @param {number|null|undefined} value
 * @returns {string}
 */
function formatCurrency(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return CURRENCY_FORMATTER.format(value);
}

/**
 * Formats a `YYYY-MM-DD` date as `10 de marzo de 2026` without
 * timezone shifts.
 * @param {unknown} value
 * @returns {string}
 */
function formatDate(value) {
  const text = trimmedText(value);
  if (text === "") return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return text;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  if (Number.isNaN(date.getTime())) return text;
  return DATE_FORMATTER.format(date);
}

/**
 * Spanish message of an error, with a fallback when the error does not
 * carry one (the repository already writes Spanish messages).
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
function errorMessage(error, fallback) {
  if (
    error &&
    typeof error === "object" &&
    typeof (/** @type {{message?: unknown}} */ (error).message) === "string" &&
    trimmedText(/** @type {{message?: string}} */ (error).message) !== ""
  ) {
    return /** @type {{message: string}} */ (error).message;
  }
  return fallback;
}

/**
 * Replaces the `{count}` placeholder of a message.
 * @param {string} template
 * @param {number} count
 * @returns {string}
 */
function fillCount(template, count) {
  return template.replace("{count}", String(count));
}

/**
 * Replaces the `{key}` placeholders of a message.
 * @param {string} template
 * @param {Record<string, string|number>} values
 * @returns {string}
 */
function fillMessage(template, values) {
  let text = template;
  for (const key of Object.keys(values)) {
    text = text.replace(`{${key}}`, String(values[key]));
  }
  return text;
}

/* ------------------------------------------------------------------ */
/* Element cache                                                       */
/* ------------------------------------------------------------------ */

/**
 * Caches every node of the section. The ids are the stable ones of
 * UI-E01 (skeleton of T-E03); none of them is renamed here.
 */
function cacheElements() {
  els = {};

  els.root = byId("experiences-section");

  // General notices.
  els.error = byId("experiences-error");
  els.status = byId("experiences-status");

  // Header actions.
  els.addButton = byId("experiences-add");
  els.manageCategories = byId("experiences-manage-categories");

  // Filters and order (REQ-E09, ALG-E05).
  els.search = byId("experiences-search");
  els.filterStatus = byId("experiences-filter-status");
  els.filterCategory = byId("experiences-filter-category");
  els.filterTicket = byId("experiences-filter-ticket");
  els.sort = byId("experiences-sort");

  // List.
  els.count = byId("experiences-count");
  els.list = byId("experiences-list");
  els.empty = byId("experiences-empty");

  // Tabs (UI-E06): the panels are shown by the view.
  els.tabList = byId("experiences-tab-list");
  els.tabMap = byId("experiences-tab-map");
  els.panelList = byId("experiences-panel-list");
  els.panelMap = byId("experiences-panel-map");

  // Map and atlas of flags (UI-E06, UI-E07).
  els.map = byId("experiences-map");
  els.flags = byId("experiences-flags");
  els.flagSearch = byId("experiences-flag-search");
  els.flagFilter = byId("experiences-flag-filter");

  // Country dialog (UI-E08).
  els.countryDialog = byId("experiences-country-dialog");
  els.countryDialogTitle = byId("experiences-country-dialog-title");
  els.countryFlag = byId("experiences-country-flag");
  els.countryName = byId("experiences-country-name");
  els.countryTrips = byId("experiences-country-trips");
  els.countryDays = byId("experiences-country-days");
  els.countryCost = byId("experiences-country-cost");
  els.countryCities = byId("experiences-country-cities");
  els.countryList = byId("experiences-country-list");
  els.countryClose = byId("experiences-country-close");

  // Statistics panel (UI-E10).
  els.statsTravelStatus = byId("experiences-stats-travel-status");
  els.statsTravelCountries = byId("experiences-stats-travel-countries");
  els.statsTravelCities = byId("experiences-stats-travel-cities");
  els.statsTravelDays = byId("experiences-stats-travel-days");
  els.statsTravelTopCountry = byId("experiences-stats-travel-top-country");
  els.statsConcertsStatus = byId("experiences-stats-concerts-status");
  els.statsConcertsTopArtist = byId("experiences-stats-concerts-top-artist");
  els.statsConcertsCost = byId("experiences-stats-concerts-cost");

  // Experience dialog (UI-E04).
  els.experienceDialog = byId("experience-dialog");
  els.experienceForm = byId("experience-form");
  els.experienceDialogTitle = byId("experience-dialog-title");
  els.experienceFields = byId("experience-fields");
  els.experienceError = byId("experience-error");
  els.experienceCancel = byId("experience-cancel");
  els.experienceSubmit = byId("experience-submit");

  // Category dialog (UI-E05).
  els.categoryDialog = byId("experience-category-dialog");
  els.categoryDialogTitle = byId("experience-category-dialog-title");
  els.categoryList = byId("experience-category-list");
  els.categoryError = byId("experience-category-error");
  els.categoryClose = byId("experience-category-close");

  // Roulette dialog (UI-E02, UI-E09).
  els.rouletteOpen = byId("experiences-roulette-open");
  els.rouletteDialog = byId("experiences-roulette-dialog");
  els.rouletteTitle = byId("experiences-roulette-dialog-title");
  els.rouletteCategory = byId("experiences-roulette-category");
  els.rouletteBudget = byId("experiences-roulette-budget");
  els.rouletteStage = byId("experiences-roulette-stage");
  els.rouletteEmpty = byId("experiences-roulette-empty");
  els.rouletteResult = byId("experiences-roulette-result");
  els.rouletteError = byId("experiences-roulette-error");
  els.rouletteSpin = byId("experiences-roulette-spin");
  els.rouletteAgain = byId("experiences-roulette-again");
  els.rouletteEdit = byId("experiences-roulette-edit");
  els.rouletteDone = byId("experiences-roulette-done");
  els.rouletteClose = byId("experiences-roulette-close");
}

/* ------------------------------------------------------------------ */
/* State helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * Default values of the combinable filters (REQ-E09).
 * @returns {{ query: string, status: string, categoryId: string, ticketStatus: string }}
 */
function createDefaultFilters() {
  return {
    query: "",
    status: ALL_FILTER_VALUE,
    categoryId: ALL_FILTER_VALUE,
    ticketStatus: ALL_FILTER_VALUE,
  };
}

/**
 * Empty draft of the experience form.
 * @returns {ExperienceDraft}
 */
function createDraft() {
  return {
    categoryId: "",
    modalType: "general",
    title: "",
    status: "wishlist",
    startDate: "",
    endDate: "",
    cost: "",
    companions: "",
    rating: "",
    imageUrl: "",
    notes: "",
    isRepeatable: false,
    transport: "",
    city: "",
    country: "",
    countryCode: "",
    lat: null,
    lon: null,
    citySearch: "",
    artistSearch: "",
    manualArtist: "",
    artists: [],
    venue: "",
    concertCity: "",
    tourName: "",
    ticketStatus: "pending_ticket",
    favoriteSong: "",
    setlistUrl: "",
  };
}

/**
 * Normalizes a category document of the repository.
 * @param {unknown} raw
 * @returns {ExperienceCategoryView|null}
 */
function normalizeCategory(raw) {
  if (!raw || typeof raw !== "object") return null;
  const source = /** @type {Record<string, unknown>} */ (raw);
  const id = trimmedText(source.id);
  if (id === "") return null;
  const modalType = trimmedText(source.modalType);
  return {
    id,
    name: trimmedText(source.name) || id,
    modalType: MODAL_TYPE_VALUES.has(modalType)
      ? /** @type {"travel"|"concert"|"general"} */ (modalType)
      : "general",
    isSystem: source.isSystem === true,
  };
}

/**
 * Category of the user with the given id, or null.
 * @param {string} categoryId
 * @returns {ExperienceCategoryView|null}
 */
function findCategory(categoryId) {
  const id = trimmedText(categoryId);
  if (id === "") return null;
  return categories.find((category) => category.id === id) || null;
}

/**
 * Visible name of a category (its id when it is unknown).
 * @param {string} categoryId
 * @returns {string}
 */
function categoryLabel(categoryId) {
  const category = findCategory(categoryId);
  return category ? category.name : trimmedText(categoryId);
}

/**
 * Modal type of a category (the stored one of the experience wins in
 * the edit mode, D-E03).
 * @param {string} categoryId
 * @returns {"travel"|"concert"|"general"}
 */
function categoryModalType(categoryId) {
  const category = findCategory(categoryId);
  return category ? category.modalType : "general";
}

/**
 * Options of the category selects.
 * @returns {Array<{ value: string, label: string }>}
 */
function categoryOptions() {
  return categories.map((category) => ({
    value: category.id,
    label: category.name,
  }));
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

/**
 * Shows an error in the general notice of the section.
 * @param {unknown} error
 * @param {string} fallback
 */
function showError(error, fallback) {
  setMessage(els.error, errorMessage(error, fallback));
}

/**
 * Shows an informative notice in the general notice of the section.
 * @param {string} message
 */
function showStatus(message) {
  setMessage(els.status, message);
}

/**
 * Inserts a node inside a parent with feature detection.
 *
 * The DOM of the tests does not implement every method, so the insertion
 * degrades gracefully and never throws (UI-EFX-02).
 * @param {Node|null} parent
 * @param {Node} node
 * @param {Node|null} [reference]
 * @returns {boolean} `true` when the node was inserted
 */
function insertNode(parent, node, reference = null) {
  if (!parent) return false;

  if (typeof parent.insertBefore === "function") {
    parent.insertBefore(node, reference);
    return true;
  }
  if (typeof parent.appendChild === "function") {
    parent.appendChild(node);
    return true;
  }
  if (reference) {
    const sibling = /** @type {{before?: (node: Node) => void}} */ (reference);
    if (typeof sibling.before === "function") {
      sibling.before(node);
      return true;
    }
  }
  return false;
}

/**
 * Creates the notice of a failed migration inside the section
 * (UI-EFX-02, REQ-EFX-04).
 *
 * The notice is not blocking: the tab stays fully operable and the
 * dismiss control hides it for the rest of the session.
 * @returns {HTMLElement|null}
 */
function ensureMigrationNotice() {
  const existing = byId("experiences-migration-notice");
  if (existing) return existing;

  const root = els.root || byId("experiences-section");
  if (!root) return null;

  const notice = document.createElement("div");
  notice.id = "experiences-migration-notice";
  notice.className = "experiences-message experiences-message--error";
  notice.setAttribute("role", "alert");
  notice.hidden = true;

  const text = document.createElement("span");
  text.id = "experiences-migration-notice-text";
  text.textContent = MESSAGES.migrationFailed;
  notice.appendChild(text);

  const dismiss = createButton(
    "experiences-migration-notice-dismiss",
    MESSAGES.migrationNoticeDismiss,
    "btn btn--secondary"
  );
  dismiss.dataset.experienceMigrationDismiss = "true";
  on(
    dismiss,
    "click",
    () => {
      // Once dismissed the notice never reappears in the same session
      // (UI-EFX-02, AC-EFX-09).
      migrationNoticeDismissed = true;
      notice.hidden = true;
    },
    migrationScope
  );
  notice.appendChild(dismiss);

  const header =
    typeof root.querySelector === "function" ? root.querySelector("header") : null;
  if (header && header.parentNode === root) {
    insertNode(root, notice, header.nextSibling);
  } else {
    insertNode(root, notice, root.firstChild);
  }

  return notice;
}

/**
 * Shows the notice of a failed migration (UI-EFX-02, AC-EFX-09).
 *
 * The notice is its own surface: it never reuses the feedback container
 * of the artist search, whose states belong to the artist lookup.
 */
function showMigrationNotice() {
  if (migrationNoticeDismissed) return;

  const notice = ensureMigrationNotice();
  if (!notice) return;

  const text = byId("experiences-migration-notice-text");
  if (text) text.textContent = MESSAGES.migrationFailed;
  notice.hidden = false;
}

/**
 * Seeds the categories and migrates the legacy documents before the
 * first read (REQ-E01, ALG-E03, ALG-E10, D-E11).
 *
 * The seed is idempotent (a second entry performs zero writes) and the
 * migration is idempotent and non destructive. A failure of the
 * migration never blocks the list: the normalization already derives
 * the legacy fields (ALG-E01). The failure is logged and surfaced in a
 * non blocking notice (REQ-EFX-04, UI-EFX-02, AC-EFX-09).
 * @returns {Promise<void>}
 */
async function bootstrap() {
  const token = viewToken;

  try {
    await seedExperienceCategories();
  } catch (error) {
    if (token !== viewToken) return;
    showError(error, MESSAGES.categoriesLoadError);
  }
  if (token !== viewToken) return;

  try {
    await migrateLegacyExperiences();
  } catch (error) {
    // The migration is a repair: its failure never blocks the list.
    console.error("No se pudieron migrar las experiencias heredadas.", error);
    showMigrationNotice();
    if (token !== viewToken) return;
  }
  if (token !== viewToken) return;

  await loadCategories();
  if (token !== viewToken) return;

  await loadExperiences();
}

/**
 * Loads the categories of the user and repaints the selects and the
 * manager of the category dialog.
 * @returns {Promise<void>}
 */
async function loadCategories() {
  const token = viewToken;
  try {
    const loaded = await listExperienceCategories();
    if (token !== viewToken) return;
    const list = Array.isArray(loaded) ? loaded : [];
    categories = list
      .map((raw) => normalizeCategory(raw))
      .filter((category) => category !== null);
  } catch (error) {
    if (token !== viewToken) return;
    categories = [];
    showError(error, MESSAGES.categoriesLoadError);
  }

  renderCategoryOptions();
  renderCategoryManager();
}

/**
 * Loads the experiences with the hybrid strategy of ALG-E05: the server
 * only resolves the status and the category, the rest of the filters
 * and the four orders stay in the client (D-E08).
 * @returns {Promise<void>}
 */
async function loadExperiences() {
  const token = viewToken;

  /** @type {{ status?: string, categoryId?: string }} */
  const serverFilters = {};
  if (filters.status !== ALL_FILTER_VALUE) {
    serverFilters.status = filters.status;
  }
  if (filters.categoryId !== ALL_FILTER_VALUE) {
    serverFilters.categoryId = filters.categoryId;
  }

  try {
    const loaded = await listExperiences(serverFilters);
    if (token !== viewToken) return;
    const list = Array.isArray(loaded) ? loaded : [];
    experiences = list.map((raw) => normalizeExperience(raw));
  } catch (error) {
    if (token !== viewToken) return;
    experiences = [];
    showError(error, MESSAGES.loadError);
  }

  render();
}

/* ------------------------------------------------------------------ */
/* Rendering: list and cards                                           */
/* ------------------------------------------------------------------ */

/**
 * Experiences that pass the combinable filters (REQ-E09, ALG-E05).
 * @returns {Array<ReturnType<typeof normalizeExperience>>}
 */
function visibleExperiences() {
  return sortExperiences(
    filterExperiences(experiences, {
      query: filters.query,
      status: filters.status,
      categoryId: filters.categoryId,
      ticketStatus: filters.ticketStatus,
    }),
    sortKey
  );
}

/**
 * Paints the counter of the section.
 * @param {number} count
 */
function renderCount(count) {
  if (!els.count) return;
  els.count.textContent =
    count === 1
      ? MESSAGES.countOne
      : fillCount(MESSAGES.countMany, count);
}

/**
 * Paints the empty state of the section.
 * @param {number} visibleCount
 */
function renderEmptyState(visibleCount) {
  if (!els.empty) return;
  if (visibleCount > 0) {
    els.empty.hidden = true;
    return;
  }
  els.empty.hidden = false;
  els.empty.textContent =
    experiences.length === 0 ? MESSAGES.emptyCollection : MESSAGES.emptyFilter;
}

/**
 * Paints the cards of the list (UI-E03).
 * @param {Array<ReturnType<typeof normalizeExperience>>} list
 */
function renderCards(list) {
  if (!els.list) return;
  clearNode(els.list);
  for (const experience of list) {
    els.list.appendChild(createCard(experience));
  }
}

/**
 * Creates the card of an experience (UI-E03).
 *
 * The exterior of the card is minimal (REQ-U02, UI-U01): photo, title
 * (two lines at most), short subtitle (the category), a compact row
 * of badges (status and ticket), the compact cost/rating and the
 * actions. The long texts (dates and notes) are not rendered here
 * (D-U03): they stay visible and editable in `#experience-dialog`
 * (Q-U02).
 *
 * The classes are the canonical ones of `css/experiences.css`:
 * `experience-card`, `experience-card-photo`, `experience-card-image`,
 * `experience-card-title`, `experience-card-subtitle`,
 * `experience-card-badges`, `experience-card-status`,
 * `experience-card-ticket`, `experience-card-cost`,
 * `experience-card-rating` and `experience-card-actions`.
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {HTMLElement}
 */
function createCard(experience) {
  const card = document.createElement("article");
  card.className = "experience-card";
  card.dataset.id = experience.id;
  card.dataset.status = experience.status;
  card.dataset.categoryId = experience.categoryId;

  // Photo: without a valid image the placeholder of the stylesheet is
  // shown and never a broken icon (UI-E03).
  const photo = document.createElement("div");
  photo.className = "experience-card-photo";
  const image = document.createElement("img");
  image.className = "experience-card-image";
  image.alt = "";
  image.loading = "lazy";
  if (experience.imageUrl) {
    image.src = experience.imageUrl;
    image.addEventListener("error", () => {
      image.removeAttribute("src");
      image.dataset.missing = "true";
    });
  } else {
    image.dataset.missing = "true";
  }
  photo.appendChild(image);
  card.appendChild(photo);

  card.appendChild(
    createTextElement("h3", experience.title, "experience-card-title")
  );

  // Short subtitle (UI-U01): the category of the experience, one line
  // with ellipsis. It replaces the former category badge, so the badge
  // row stays compact (status + ticket).
  const subtitle = categoryLabel(experience.categoryId);
  if (subtitle !== "") {
    card.appendChild(
      createTextElement("p", subtitle, "experience-card-subtitle")
    );
  }

  const badges = document.createElement("div");
  badges.className = "experience-card-badges";

  const status = createTextElement(
    "span",
    STATUS_LABELS[experience.status] ?? STATUS_LABELS.wishlist,
    "experience-card-status"
  );
  status.dataset.status = experience.status;
  badges.appendChild(status);

  if (experience.concertData !== null) {
    const ticket = createTextElement(
      "span",
      TICKET_STATUS_LABELS[experience.concertData.ticketStatus] ??
        TICKET_STATUS_LABELS.pending_ticket,
      "experience-card-ticket"
    );
    ticket.dataset.ticket = experience.concertData.ticketStatus;
    badges.appendChild(ticket);
  }

  card.appendChild(badges);

  // The dates and the notes of the experience are not part of the
  // exterior of the card (REQ-U02, D-U03): they stay visible and
  // editable in `#experience-dialog` (Q-U02).

  if (experience.cost !== null) {
    card.appendChild(
      createTextElement(
        "p",
        formatCurrency(experience.cost),
        "experience-card-cost"
      )
    );
  }

  // The rating is only shown for the realized experiences (UI-E03).
  if (experience.status === "done" && experience.rating !== null) {
    card.appendChild(
      createTextElement(
        "p",
        `${experience.rating}/10`,
        "experience-card-rating"
      )
    );
  }

  const actions = document.createElement("div");
  actions.className = "experience-card-actions";

  const statusButton = createTextElement(
    "button",
    experience.status === "done"
      ? "Marcar como por hacer"
      : "Marcar como realizado",
    "btn experience-card-status"
  );
  statusButton.type = "button";
  statusButton.dataset.experienceAction = "status";
  statusButton.dataset.id = experience.id;
  actions.appendChild(statusButton);

  const edit = createTextElement("button", "Editar", "btn experience-card-edit");
  edit.type = "button";
  edit.dataset.experienceAction = "edit";
  edit.dataset.id = experience.id;
  actions.appendChild(edit);

  const remove = createTextElement(
    "button",
    "Eliminar",
    "btn experience-card-delete"
  );
  remove.type = "button";
  remove.dataset.experienceAction = "delete";
  remove.dataset.id = experience.id;
  actions.appendChild(remove);

  card.appendChild(actions);

  return card;
}

/**
 * Text of the dates of an experience: the range of a travel or its
 * single date, with the inclusive days of the travel. It is not part
 * of the exterior of the card (REQ-U02, D-U03): the dialogs and the
 * roulette result show it.
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {string}
 */
function cardDatesText(experience) {
  const start = formatDate(experience.startDate);
  const end = formatDate(experience.endDate);

  let text = "";
  if (start !== "" && end !== "") text = `${start} - ${end}`;
  else if (start !== "") text = start;
  else if (end !== "") text = end;
  else text = "Sin fecha";

  if (experience.daysCount !== null && experience.modalType === "travel") {
    text += ` · ${
      experience.daysCount === 1
        ? MESSAGES.daysCountOne
        : fillCount(MESSAGES.daysCount, experience.daysCount)
    }`;
  }

  return text;
}

/**
 * Paints the whole list: the cards, the counter and the empty state.
 * The «Mapa y Países» tab is repainted too, so the map, the atlas and
 * the statistics follow the data (UI-E06, UI-E07, UI-E10).
 */
function render() {
  const visible = visibleExperiences();
  renderCards(visible);
  renderCount(visible.length);
  renderEmptyState(visible.length);
  renderMapTab();
}

/* ------------------------------------------------------------------ */
/* Filters and order (REQ-E09, ALG-E05, D-E08)                         */
/* ------------------------------------------------------------------ */

/**
 * Paints the options of the category filter and keeps the current
 * selection when it is still valid.
 */
function renderCategoryOptions() {
  const select = els.filterCategory;
  if (!select) return;

  const current = controlValue(select);
  clearNode(select);

  const all = document.createElement("option");
  all.value = ALL_FILTER_VALUE;
  all.textContent = "Todas";
  select.appendChild(all);

  for (const category of categories) {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    select.appendChild(option);
  }

  const values = new Set(
    Array.from(select.options).map((option) => option.value)
  );
  select.value = values.has(current) ? current : ALL_FILTER_VALUE;
  if (select.value !== current) {
    filters.categoryId = select.value;
  }

  updateTicketFilterVisibility();
}

/**
 * The ticket filter is only shown when the selected category is a
 * concert one (REQ-E09).
 */
function updateTicketFilterVisibility() {
  const select = els.filterTicket;
  if (!select) return;

  const field = select.closest(".experiences-field");
  const category = findCategory(filters.categoryId);
  const isConcert = category !== null && category.modalType === "concert";

  setVisible(field, isConcert);
  if (!isConcert && filters.ticketStatus !== ALL_FILTER_VALUE) {
    filters.ticketStatus = ALL_FILTER_VALUE;
    select.value = ALL_FILTER_VALUE;
  }
}

/**
 * Wires the instant search with its 300 ms debounce (D-E08).
 */
function setupSearch() {
  debouncedSearch = debounce(() => {
    render();
  }, SEARCH_DEBOUNCE_MS);

  if (els.search) {
    on(els.search, "input", () => {
      filters.query = controlValue(els.search);
      if (debouncedSearch) debouncedSearch();
    });
  }
}

/**
 * Wires the combinable filters and the four sort keys (REQ-E09).
 */
function setupFilters() {
  if (els.filterStatus) {
    on(els.filterStatus, "change", () => {
      const value = controlValue(els.filterStatus);
      filters.status = STATUS_VALUES.has(value) ? value : ALL_FILTER_VALUE;
      void loadExperiences();
    });
  }

  if (els.filterCategory) {
    on(els.filterCategory, "change", () => {
      const value = controlValue(els.filterCategory);
      filters.categoryId = value || ALL_FILTER_VALUE;
      updateTicketFilterVisibility();
      void loadExperiences();
    });
  }

  if (els.filterTicket) {
    on(els.filterTicket, "change", () => {
      const value = controlValue(els.filterTicket);
      filters.ticketStatus = TICKET_STATUS_VALUES.has(value)
        ? value
        : ALL_FILTER_VALUE;
      render();
    });
  }

  if (els.sort) {
    on(els.sort, "change", () => {
      const value = controlValue(els.sort);
      sortKey = SORT_KEYS.has(value)
        ? /** @type {"date"|"rating"|"cost"|"recent"} */ (value)
        : DEFAULT_SORT_KEY;
      render();
    });
  }
}

/* ------------------------------------------------------------------ */
/* Tabs (UI-E06): the «Mapa y Países» tab belongs to T-E09             */
/* ------------------------------------------------------------------ */

/**
 * Activates a tab and its panel (`aria-selected` + roving tabindex).
 * @param {"list"|"map"} key
 */
function activateTab(key) {
  const entries = [
    { key: "list", tab: els.tabList, panel: els.panelList },
    { key: "map", tab: els.tabMap, panel: els.panelMap },
  ];

  for (const entry of entries) {
    const selected = entry.key === key;
    if (entry.tab) {
      entry.tab.setAttribute("aria-selected", selected ? "true" : "false");
      entry.tab.tabIndex = selected ? 0 : -1;
    }
    setVisible(entry.panel, selected);
  }

  // The «Mapa y Países» tab is painted on every activation and the
  // map is mounted on its first one: the panel is already visible, so
  // Leaflet can measure its container (UI-E06, REQ-E17, Q-E08).
  renderMapTab();

  if (key === "map") {
    ensureMapMounted();
    invalidateMapSize();
  }
}

/**
 * Wires the two tabs of the section.
 */
function setupTabs() {
  if (els.tabList) {
    on(els.tabList, "click", () => activateTab("list"));
  }
  if (els.tabMap) {
    on(els.tabMap, "click", () => activateTab("map"));
  }
}

/* ------------------------------------------------------------------ */
/* «Mapa y Países»: mapa, atlas de banderas, detalle de país y          */
/* estadísticas (UI-E06, UI-E07, UI-E08, UI-E10, ALG-E06, ALG-E08)      */
/* ------------------------------------------------------------------ */

/**
 * Writes the class names of a node and keeps its `classList` in sync
 * (some nodes have no usable `className` in every browser).
 * @param {Element|null} node
 * @param {string[]} names Class names to write.
 * @param {string[]} [managed] Class names owned by the view: they are
 * removed before the new ones are written.
 */
function writeClassNames(node, names, managed = []) {
  if (!node) return;
  const list = names.filter((name) => name !== "");

  const classList = node.classList;
  if (classList && typeof classList.remove === "function") {
    for (const name of managed) classList.remove(name);
  }
  if (classList && typeof classList.add === "function") {
    for (const name of list) classList.add(name);
  }
  if (typeof node.setAttribute === "function") {
    node.setAttribute("class", list.join(" "));
  }
}

/**
 * Normalizes a text for the instant searches of the section: NFD
 * without diacritics, lowercase and trimmed (the criterion of
 * ALG-E05).
 * @param {unknown} value
 * @returns {string}
 */
function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Canonical Spanish name of a country (its code when it is unknown).
 * @param {string} code
 * @returns {string}
 */
function countryName(code) {
  const normalized = trimmedText(code).toUpperCase();
  const country = COUNTRY_BY_CODE.get(normalized);
  return country ? country.nameEs : normalized;
}

/**
 * ISO-2 codes of the visited countries (ALG-E08): the travels done
 * with a non-null `countryCode`.
 * @returns {Set<string>}
 */
function visitedCountryCodes() {
  return new Set(getVisitedCountryCodes(experiences));
}

/**
 * Creates an entry of the atlas of flags (UI-E07). The visited ones
 * carry `.flag--visited` and the rest `.flag--unvisited` with
 * `aria-disabled="true"` (AC-E08).
 * @param {{ code: string, nameEs: string, flagUrl: string }} country
 * @param {boolean} isVisited
 * @returns {HTMLElement}
 */
function createFlagEntry(country, isVisited) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.countryCode = country.code;
  writeClassNames(
    button,
    isVisited
      ? ["experiences-flag", "flag--visited"]
      : ["experiences-flag", "flag--unvisited"],
    ["flag--visited", "flag--unvisited"]
  );

  const image = document.createElement("img");
  image.alt = "";
  image.loading = "lazy";
  image.src = country.flagUrl;
  writeClassNames(image, isVisited ? ["flag--visited"] : ["flag--unvisited"], [
    "flag--visited",
    "flag--unvisited",
  ]);

  button.appendChild(image);
  button.appendChild(
    createTextElement("span", country.nameEs, "experiences-flag__name")
  );

  // The flags of the countries that were not visited never open the
  // detail of the country (UI-E07, AC-E08).
  if (!isVisited) {
    button.setAttribute("aria-disabled", "true");
  }

  return button;
}

/**
 * Paints the atlas of flags with its instant search and its «Todos /
 * Visitados / Pendientes» filter (UI-E07, AC-E08).
 * @param {Set<string>} visited
 */
function renderAtlas(visited) {
  const container = els.flags;
  if (!container) return;

  const signature = `${flagQuery}|${flagFilter}|${[...visited].join(",")}`;
  if (signature === atlasSignature) return;
  atlasSignature = signature;

  clearNode(container);

  let shown = 0;
  for (const country of WORLD_COUNTRIES) {
    const isVisited = visited.has(country.code);

    if (flagFilter === "visited" && !isVisited) continue;
    if (flagFilter === "pending" && isVisited) continue;
    if (
      flagQuery !== "" &&
      !normalizeSearchText(country.nameEs).includes(flagQuery)
    ) {
      continue;
    }

    container.appendChild(createFlagEntry(country, isVisited));
    shown += 1;
  }

  if (shown === 0) {
    container.appendChild(
      createTextElement("p", MESSAGES.flagsEmpty, "experiences-empty")
    );
  }
}

/**
 * Paints the statistics panel of the section (UI-E10, ALG-E06).
 *
 * Every total comes from the pure helpers of `experiencesState.js` and
 * every amount is formatted the `es-ES` way. The two blocks have their
 * own axis (UI-E10): the trips block counts the travels and the
 * concerts block the concerts, so a list with only one of them shows
 * the zeros of the other one instead of an empty panel.
 */
function renderStats() {
  const stats = computeExperienceStats(experiences);

  setText(
    els.statsTravelStatus,
    fillMessage(MESSAGES.statsTravelStatus, {
      done: stats.travel.done,
      pending: stats.travel.pending,
    })
  );

  setText(
    els.statsTravelCountries,
    fillMessage(MESSAGES.statsTravelCountries, {
      count: stats.travel.countriesVisited,
      percent: stats.travel.worldPercent,
    })
  );

  setText(
    els.statsTravelCities,
    stats.travel.distinctCities === 1
      ? MESSAGES.statsTravelCitiesOne
      : fillMessage(MESSAGES.statsTravelCitiesMany, {
          count: stats.travel.distinctCities,
        })
  );

  setText(
    els.statsTravelDays,
    stats.travel.totalDays === 1
      ? MESSAGES.statsTravelDaysOne
      : fillMessage(MESSAGES.statsTravelDaysMany, {
          count: stats.travel.totalDays,
        })
  );

  // The most visited country only exists when a country was visited.
  const topCountry = stats.travel.topCountry;
  setText(
    els.statsTravelTopCountry,
    topCountry === null
      ? EMPTY_VALUE
      : fillMessage(MESSAGES.statsTravelTopCountry, {
          name: countryName(topCountry.code) || topCountry.nameEs,
        })
  );

  setText(
    els.statsConcertsStatus,
    fillMessage(MESSAGES.statsConcertsStatus, {
      attended: stats.concerts.attended,
      pending: stats.concerts.pending,
      withTicket: stats.concerts.pendingWithTicket,
      withoutTicket: stats.concerts.pendingWithoutTicket,
    })
  );

  // The most seen artist only exists when a concert was attended.
  const topArtist = stats.concerts.topArtist;
  setText(
    els.statsConcertsTopArtist,
    topArtist === null
      ? EMPTY_VALUE
      : fillMessage(MESSAGES.statsTopArtist, { name: topArtist.name })
  );

  setText(
    els.statsConcertsCost,
    fillMessage(MESSAGES.statsTicketsCost, {
      amount: formatCurrency(stats.concerts.ticketsCost),
    })
  );
}

/**
 * Repaints the «Mapa y Países» tab: the atlas of flags, the statistics
 * panel and the data of the mounted map (UI-E06, UI-E07, UI-E10,
 * REQ-E18, REQ-E19).
 *
 * The atlas and the statistics are always painted; the map is only
 * updated when its controller is mounted: the mount is the exclusive
 * responsibility of `ensureMapMounted()` and a re-render never
 * recreates the map nor resets its view (§4.3, Q-E08).
 */
function renderMapTab() {
  const visited = visitedCountryCodes();
  renderAtlas(visited);
  renderStats();

  if (mapController && mapController.isMounted()) {
    mapController.render(visited, collectCityMarkers(experiences));
  }
}

/**
 * Creates the Leaflet controller of the map on the first activation of
 * the «Mapa y Países» tab (REQ-E17, UI-E13, §4.3).
 *
 * The controller receives the initial data directly in `mount()`, so
 * there is no second `render()` at startup (Q-E08). Without Leaflet the
 * container shows the notice `MAP_FALLBACK_MESSAGE` and the atlas of
 * flags and the statistics keep working (REQ-E16, AC-E26).
 * @returns {void}
 */
function ensureMapMounted() {
  if (mapController) return;

  const container = els.map;
  if (!container) return;

  if (!isLeafletAvailable()) {
    showMapFallback(container);
    return;
  }

  mapController = createMapController({
    container,
    onCountryClick: openCountryDialog,
    onCityClick: openCountryDialog,
  });

  mapController.mount(visitedCountryCodes(), collectCityMarkers(experiences));
}

/**
 * Recalculates the size of the map: it is needed after the panel that
 * hosts it becomes visible, otherwise Leaflet measures a container of
 * zero size (REQ-E17, Q-E08).
 * @returns {void}
 */
function invalidateMapSize() {
  if (!mapController || !mapController.isMounted()) return;
  mapController.invalidateSize();
}

/**
 * Shows the notice of the degraded map inside the container of the map
 * (REQ-E16, UI-E13): Leaflet is not available, but the atlas of flags
 * and the statistics keep working.
 * @param {HTMLElement} container Container of the map.
 * @returns {void}
 */
function showMapFallback(container) {
  if (typeof container.querySelector === "function") {
    const shown = container.querySelector('[role="status"]');
    if (shown) return;
  }

  const notice = document.createElement("p");
  notice.setAttribute("role", "status");
  notice.textContent = MAP_FALLBACK_MESSAGE;
  container.appendChild(notice);
}

/**
 * Dates of a trip of the country detail: the range of its travel or
 * its single date.
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {string}
 */
function tripDatesText(experience) {
  const start = formatDate(experience.startDate);
  const end = formatDate(experience.endDate);
  if (start !== "" && end !== "") return `${start} - ${end}`;
  if (start !== "") return start;
  if (end !== "") return end;
  return "";
}

/**
 * Creates a row of the clickable list of the trips of a country
 * (UI-E08, AC-E09): title, city, dates, companions, rating and photo.
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {HTMLElement}
 */
function createCountryTripRow(experience) {
  const item = document.createElement("li");

  const button = document.createElement("button");
  button.type = "button";
  button.dataset.countryAction = "experience";
  button.dataset.experienceId = experience.id;

  button.appendChild(
    createTextElement("span", experience.title, "experiences-country__title")
  );

  const travel = experience.travelData || {};
  const parts = [];
  if (travel.city) parts.push(travel.city);
  const dates = tripDatesText(experience);
  if (dates !== "") parts.push(dates);
  if (experience.companions) {
    parts.push(`${MESSAGES.countryCompanions}: ${experience.companions}`);
  }
  if (experience.status === "done" && experience.rating !== null) {
    parts.push(`${experience.rating}/10`);
  }
  button.appendChild(
    createTextElement("span", parts.join(" · "), "experiences-country__meta")
  );

  if (experience.imageUrl) {
    const photo = document.createElement("img");
    photo.alt = "";
    photo.loading = "lazy";
    photo.setAttribute("width", "72");
    photo.setAttribute("height", "48");
    photo.src = experience.imageUrl;
    photo.addEventListener("error", () => {
      photo.removeAttribute("src");
      photo.dataset.missing = "true";
    });
    button.appendChild(photo);
  }

  item.appendChild(button);
  return item;
}

/**
 * Opens the detail of a country: its flag in color, its name in
 * Spanish, its totals and the clickable list of its trips (UI-E08,
 * AC-E09).
 * @param {string} code ISO-2 code of the country.
 */
function openCountryDialog(code) {
  const countryCode = trimmedText(code).toUpperCase();
  if (countryCode === "") return;

  const summary = deriveCountrySummaries(experiences, WORLD_COUNTRIES).find(
    (entry) => entry.code === countryCode
  );
  if (!summary) return;

  if (els.countryFlag) {
    els.countryFlag.src = summary.flagUrl;
    els.countryFlag.alt = summary.nameEs;
    els.countryFlag.hidden = false;
  }

  setText(els.countryName, summary.nameEs);
  setText(
    els.countryTrips,
    summary.tripCount === 1
      ? MESSAGES.countryTripsOne
      : fillCount(MESSAGES.countryTripsMany, summary.tripCount)
  );
  setText(
    els.countryDays,
    summary.totalDays === 1
      ? MESSAGES.countryDaysOne
      : fillCount(MESSAGES.countryDaysMany, summary.totalDays)
  );
  setText(els.countryCost, formatCurrency(summary.totalCost));

  if (els.countryCities) {
    clearNode(els.countryCities);
    for (const city of summary.cities) {
      els.countryCities.appendChild(
        createTextElement("li", city, "experiences-country__city")
      );
    }
  }

  if (els.countryList) {
    clearNode(els.countryList);
    for (const experience of summary.experiences) {
      els.countryList.appendChild(createCountryTripRow(experience));
    }
  }

  openDialog(els.countryDialog);
  if (
    els.countryDialogTitle &&
    typeof els.countryDialogTitle.focus === "function"
  ) {
    els.countryDialogTitle.focus();
  }
}

/**
 * ISO-2 code of the country of a delegated event: the flags of the
 * atlas use `data-country-code` (the SVG paths of the old map are
 * gone: the layer of the new map is built by the controller).
 * @param {Event} event
 * @param {HTMLElement|null} container
 * @param {string} [attribute]
 * @returns {string}
 */
function eventCountryCode(event, container, attribute = "data-country") {
  const target = event && event.target ? event.target : null;
  if (!target || typeof target.closest !== "function") return "";
  const node = target.closest(`[${attribute}]`);
  if (!node || !container || !container.contains(node)) return "";
  const dataset = node.dataset || {};
  const raw = attribute === "data-country" ? dataset.country : dataset.countryCode;
  return trimmedText(raw).toUpperCase();
}

/**
 * Wires the «Mapa y Países» tab: the atlas of flags with its instant
 * search (300 ms debounce and token guard) and its filter, and the
 * detail dialog of a country (UI-E06, UI-E07, UI-E08).
 *
 * The map itself is wired by the Leaflet controller, whose callbacks
 * open the detail of a country (§4.3, UI-E14).
 */
function setupMapTab() {
  debouncedFlagSearch = debounce((token) => {
    // A newer search always wins: the pending answer is discarded.
    if (token !== flagToken) return;
    renderAtlas(visitedCountryCodes());
  }, FLAG_SEARCH_DEBOUNCE_MS);

  if (els.flagSearch) {
    on(els.flagSearch, "input", () => {
      flagQuery = normalizeSearchText(controlValue(els.flagSearch));
      flagToken += 1;
      if (debouncedFlagSearch) debouncedFlagSearch(flagToken);
    });
  }

  if (els.flagFilter) {
    on(els.flagFilter, "change", () => {
      const value = controlValue(els.flagFilter);
      flagFilter = FLAG_FILTER_VALUES.has(value) ? value : "all";
      renderAtlas(visitedCountryCodes());
    });
  }

  if (els.flags) {
    on(els.flags, "click", (event) => {
      const code = eventCountryCode(event, els.flags, "data-country-code");
      if (code === "") return;
      // The flags of the countries that were not visited never open
      // the detail of the country (UI-E07, AC-E08).
      if (!visitedCountryCodes().has(code)) return;
      openCountryDialog(code);
    });
  }

  if (els.countryList) {
    on(els.countryList, "click", (event) => {
      const target = event && event.target ? event.target : null;
      if (!target || typeof target.closest !== "function") return;
      const button = target.closest("[data-country-action]");
      if (!button || !els.countryList.contains(button)) return;
      const id = button.dataset.experienceId || "";
      const experience = experiences.find((entry) => entry.id === id);
      if (!experience) return;
      closeDialog(els.countryDialog);
      openExperienceDialog(experience);
    });
  }

  if (els.countryClose) {
    on(els.countryClose, "click", () => closeDialog(els.countryDialog));
  }
}

/* ------------------------------------------------------------------ */
/* Experience dialog: the three forms (UI-E04, REQ-E03, REQ-E04, REQ-E05) */
/* ------------------------------------------------------------------ */

/**
 * Opens the experience dialog for a new experience or for an existing
 * one (UI-E04).
 * @param {ReturnType<typeof normalizeExperience>|null} experience
 */
function openExperienceDialog(experience) {
  if (!els.experienceDialog) return;

  editingExperienceId = experience ? experience.id : null;
  originalExperience = experience ? { ...experience } : null;
  manualCityVisible = false;

  if (experience) {
    draft = draftFromExperience(experience);
  } else {
    draft = createDraft();
    const wanted =
      filters.categoryId !== ALL_FILTER_VALUE ? filters.categoryId : "";
    draft.categoryId = findCategory(wanted) ? wanted : "";
    if (draft.categoryId === "" && categories.length > 0) {
      draft.categoryId = categories[0].id;
    }
    draft.modalType = categoryModalType(draft.categoryId);
  }

  setText(
    els.experienceDialogTitle,
    experience ? MESSAGES.dialogEditTitle : MESSAGES.dialogCreateTitle
  );
  setMessage(els.experienceError, "");

  renderFormFields();
  openDialog(els.experienceDialog);

  if (
    els.experienceDialogTitle &&
    typeof els.experienceDialogTitle.focus === "function"
  ) {
    els.experienceDialogTitle.focus();
  }
}

/**
 * Builds the draft of an existing experience.
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {ExperienceDraft}
 */
function draftFromExperience(experience) {
  const travel = experience.travelData || {};
  const concert = experience.concertData || {};

  return {
    ...createDraft(),
    categoryId: experience.categoryId,
    modalType: experience.modalType,
    title: experience.title,
    status: experience.status,
    startDate: experience.startDate || "",
    endDate: experience.endDate || "",
    cost: experience.cost === null ? "" : String(experience.cost),
    companions: experience.companions || "",
    rating: experience.rating === null ? "" : String(experience.rating),
    imageUrl: experience.imageUrl || "",
    notes: experience.notes || "",
    isRepeatable: experience.isRepeatable === true,
    transport: travel.transport || "",
    city: travel.city || "",
    country: travel.country || "",
    countryCode: travel.countryCode || "",
    lat: typeof travel.lat === "number" ? travel.lat : null,
    lon: typeof travel.lon === "number" ? travel.lon : null,
    artists: Array.isArray(concert.artists)
      ? concert.artists.map((artist) => ({
          id: artist.id || null,
          name: artist.name || "",
          source: artist.source === "manual" ? "manual" : "remote",
          imageUrl: artist.imageUrl || null,
        }))
      : [],
    venue: concert.venue || "",
    concertCity: concert.city || "",
    tourName: concert.tourName || "",
    ticketStatus: TICKET_STATUS_VALUES.has(concert.ticketStatus)
      ? concert.ticketStatus
      : "pending_ticket",
    favoriteSong: concert.favoriteSong || "",
    setlistUrl: concert.setlistUrl || "",
  };
}

/**
 * Rebuilds the fields of the form according to the `modalType` of the
 * draft (UI-E04).
 */
function renderFormFields() {
  const container = els.experienceFields;
  if (!container) return;

  disposeScope(formScope);
  disposeScope(cityScope);
  disposeScope(artistScope);
  disposeScope(artistChipScope);
  formScope = [];
  cityScope = [];
  artistScope = [];
  artistChipScope = [];

  clearNode(container);
  container.dataset.modalType = draft.modalType;

  // The category decides the form of the experience (REQ-E02).
  const categoryControl = createSelect({
    id: "experience-category",
    field: "categoryId",
    value: draft.categoryId,
    options: categoryOptions(),
  });
  container.appendChild(createField(MESSAGES.fieldCategory, categoryControl));

  const titleControl = createInput({
    id: "experience-title",
    field: "title",
    value: draft.title,
    placeholder: MESSAGES.placeholderTitle,
  });
  container.appendChild(createField(MESSAGES.fieldTitle, titleControl));

  const statusControl = createSelect({
    id: "experience-status",
    field: "status",
    value: draft.status,
    options: [
      { value: "wishlist", label: STATUS_LABELS.wishlist },
      { value: "done", label: STATUS_LABELS.done },
    ],
  });
  container.appendChild(createField(MESSAGES.fieldStatus, statusControl));

  if (draft.modalType === "travel") buildTravelFields(container);
  else if (draft.modalType === "concert") buildConcertFields(container);
  else buildGeneralFields(container);

  buildCommonFields(container, draft.modalType);
  renderArtistChips();
  updateDaysCount();
  updateRatingAvailability();
}

/**
 * Builds the fields of the travel form (REQ-E03, UI-E04).
 * @param {HTMLElement} container
 */
function buildTravelFields(container) {
  const search = createInput({
    id: "experience-city-search",
    field: "citySearch",
    type: "search",
    value: draft.citySearch,
    placeholder: MESSAGES.placeholderCitySearch,
    autocomplete: false,
  });
  container.appendChild(createField(MESSAGES.citySearchLabel, search));

  const suggestions = document.createElement("ul");
  suggestions.id = "experience-city-suggestions";
  suggestions.className = "experiences-category-list";
  container.appendChild(suggestions);

  const toggle = createButton(
    "experience-city-manual-toggle",
    MESSAGES.cityManualToggle,
    "btn btn--secondary"
  );
  on(
    toggle,
    "click",
    () => {
      manualCityVisible = !manualCityVisible;
      updateManualCityVisibility();
    },
    formScope
  );
  container.appendChild(toggle);

  const manual = document.createElement("div");
  manual.id = "experience-city-manual";
  manual.className = "experiences-form__fields";
  manual.hidden = !manualCityVisible;

  const city = createInput({
    id: "experience-city",
    field: "city",
    value: draft.city,
  });
  manual.appendChild(createField(MESSAGES.fieldCity, city));

  const country = createInput({
    id: "experience-country",
    field: "country",
    value: draft.country,
  });
  manual.appendChild(createField(MESSAGES.fieldCountry, country));

  const countryCode = createInput({
    id: "experience-country-code",
    field: "countryCode",
    value: draft.countryCode,
    placeholder: MESSAGES.placeholderCountryCode,
  });
  manual.appendChild(createField(MESSAGES.fieldCountryCode, countryCode));

  manual.appendChild(
    createTextElement("p", MESSAGES.cityManualHint, "experiences-hint")
  );

  container.appendChild(manual);

  const transport = createInput({
    id: "experience-transport",
    field: "transport",
    value: draft.transport,
  });
  container.appendChild(createField(MESSAGES.fieldTransport, transport));

  // The start date is rendered here (and not with the other common
  // fields) so the two dates of the trip stay together: the start
  // date, the end date and the live number of days (REQ-E14, UI-E12).
  buildStartDateField(container);

  const endDate = createInput({
    id: "experience-end-date",
    field: "endDate",
    type: "date",
    value: draft.endDate,
  });
  container.appendChild(createField(MESSAGES.fieldEndDate, endDate));

  const days = createTextElement(
    "p",
    "",
    "experiences-hint"
  );
  days.id = "experience-days-count";
  container.appendChild(days);
}

/**
 * Builds the fields of the concert form (REQ-E04, UI-E04).
 * @param {HTMLElement} container
 */
function buildConcertFields(container) {
  const search = createInput({
    id: "experience-artist-search",
    field: "artistSearch",
    type: "search",
    value: draft.artistSearch,
    placeholder: MESSAGES.placeholderArtistSearch,
    autocomplete: false,
  });
  container.appendChild(createField(MESSAGES.artistSearchLabel, search));

  // Feedback container of the artist search (UI-EFX-01): exactly one of
  // loading / empty / error / results is shown at a time.
  const feedback = document.createElement("div");
  feedback.id = "experience-artist-feedback";
  feedback.className = "experiences-hint";
  feedback.setAttribute("role", "status");
  feedback.setAttribute("aria-live", "polite");

  const feedbackMessage = document.createElement("p");
  feedbackMessage.id = "experience-artist-feedback-message";
  feedbackMessage.className = "experiences-hint";
  feedbackMessage.hidden = true;
  feedback.appendChild(feedbackMessage);

  const retry = createButton(
    "experience-artist-retry",
    MESSAGES.artistRetry,
    "btn btn--secondary"
  );
  retry.hidden = true;
  retry.dataset.experienceArtistRetry = "true";
  on(
    retry,
    "click",
    () => {
      // The retry reuses the last query without reloading the page
      // (NFR-EFX-01).
      void runArtistSearch(lastArtistQuery);
    },
    formScope
  );
  feedback.appendChild(retry);

  const suggestions = document.createElement("ul");
  suggestions.id = "experience-artist-suggestions";
  suggestions.className = "experiences-category-list";
  feedback.appendChild(suggestions);

  container.appendChild(feedback);

  const manual = createInput({
    id: "experience-artist-manual",
    field: "manualArtist",
    value: draft.manualArtist,
    placeholder: MESSAGES.placeholderManualArtist,
  });
  const manualButton = createButton(
    "experience-artist-add",
    MESSAGES.artistManualButton,
    "btn btn--secondary"
  );
  on(
    manualButton,
    "click",
    () => {
      const name = trimmedText(draft.manualArtist);
      if (name === "") {
        setMessage(els.experienceError, MESSAGES.artistManualRequired);
        return;
      }
      setMessage(els.experienceError, "");
      addArtist(buildManualArtist(name));
      draft.manualArtist = "";
      const control = byId("experience-artist-manual");
      if (control) control.value = "";
    },
    formScope
  );
  container.appendChild(
    createField(MESSAGES.artistManualLabel, manual, undefined, manualButton)
  );

  const chips = document.createElement("ul");
  chips.id = "experience-artist-chips";
  chips.className = "experiences-category-list";
  container.appendChild(chips);

  const venue = createInput({
    id: "experience-venue",
    field: "venue",
    value: draft.venue,
  });
  container.appendChild(createField(MESSAGES.fieldVenue, venue));

  const concertCity = createInput({
    id: "experience-concert-city",
    field: "concertCity",
    value: draft.concertCity,
  });
  container.appendChild(createField(MESSAGES.fieldConcertCity, concertCity));

  const tourName = createInput({
    id: "experience-tour-name",
    field: "tourName",
    value: draft.tourName,
  });
  container.appendChild(createField(MESSAGES.fieldTourName, tourName));

  const ticketStatus = createSelect({
    id: "experience-ticket-status",
    field: "ticketStatus",
    value: draft.ticketStatus,
    options: [
      { value: "pending_ticket", label: TICKET_STATUS_LABELS.pending_ticket },
      { value: "ticket_bought", label: TICKET_STATUS_LABELS.ticket_bought },
      { value: "attended", label: TICKET_STATUS_LABELS.attended },
    ],
  });
  container.appendChild(
    createField(MESSAGES.fieldTicketStatus, ticketStatus)
  );

  const favoriteSong = createInput({
    id: "experience-favorite-song",
    field: "favoriteSong",
    value: draft.favoriteSong,
  });
  container.appendChild(
    createField(MESSAGES.fieldFavoriteSong, favoriteSong)
  );

  const setlistUrl = createInput({
    id: "experience-setlist-url",
    field: "setlistUrl",
    type: "url",
    value: draft.setlistUrl,
  });
  container.appendChild(createField(MESSAGES.fieldSetlistUrl, setlistUrl));
}

/**
 * Builds the fields of the general form (REQ-E05, UI-E04).
 *
 * The free location of a general experience lives in `notes`: the data
 * model of the contract 4.1 has no `location` field, so the general
 * form offers a single free-text field («Ubicación y notas») that is
 * persisted as `notes` and searched as such (REQ-E05, proposal §2.1).
 * @param {HTMLElement} container
 */
function buildGeneralFields(container) {
  const repeatable = createInput({
    id: "experience-repeatable",
    field: "isRepeatable",
    type: "checkbox",
  });
  repeatable.checked = draft.isRepeatable === true;
  container.appendChild(createField(MESSAGES.fieldRepeatable, repeatable));
}

/**
 * Builds the field of the start date (shared by the three forms).
 * @param {HTMLElement} container
 * @returns {HTMLInputElement}
 */
function buildStartDateField(container) {
  const startDate = createInput({
    id: "experience-start-date",
    field: "startDate",
    type: "date",
    value: draft.startDate,
  });
  container.appendChild(createField(MESSAGES.fieldStartDate, startDate));
  return startDate;
}

/**
 * Builds the fields shared by the three forms (REQ-E03, REQ-E04,
 * REQ-E05).
 * @param {HTMLElement} container
 * @param {string} modalType Form of the experience: `travel`,
 *   `concert` or `general` (REQ-E02).
 */
function buildCommonFields(container, modalType) {
  // The travel form already renders the start date right before the
  // end date (REQ-E14, UI-E12); the concert and the general forms
  // render it here.
  if (modalType !== "travel") {
    buildStartDateField(container);
  }

  const cost = createInput({
    id: "experience-cost",
    field: "cost",
    type: "number",
    value: draft.cost,
    min: 0,
    step: "0.01",
    inputMode: "decimal",
  });
  container.appendChild(createField(MESSAGES.fieldCost, cost));

  const companions = createInput({
    id: "experience-companions",
    field: "companions",
    value: draft.companions,
  });
  container.appendChild(createField(MESSAGES.fieldCompanions, companions));

  const rating = createInput({
    id: "experience-rating",
    field: "rating",
    type: "number",
    value: draft.rating,
    min: 1,
    max: 10,
    step: 1,
    inputMode: "numeric",
  });
  container.appendChild(
    createField(
      MESSAGES.fieldRating,
      rating,
      draft.status === "done"
        ? MESSAGES.ratingHintDone
        : MESSAGES.ratingHintPending
    )
  );

  const imageUrl = createInput({
    id: "experience-image-url",
    field: "imageUrl",
    value: draft.imageUrl,
    placeholder: MESSAGES.placeholderImageUrl,
    autocomplete: false,
  });
  container.appendChild(createField(MESSAGES.fieldImageUrl, imageUrl));

  // The free text of the form. In the general form it also carries the
  // free location of the experience (REQ-E05): the notes are stored
  // verbatim, without any prefix.
  const notes = createTextarea({
    id: "experience-notes",
    field: "notes",
    value: draft.notes,
  });
  const isGeneral = modalType === "general";
  container.appendChild(
    createField(
      isGeneral ? MESSAGES.fieldLocationNotes : MESSAGES.fieldNotes,
      notes,
      isGeneral ? MESSAGES.fieldLocationNotesHint : undefined
    )
  );
}

/**
 * Shows or hides the manual city block of the travel form (AC-E04).
 */
function updateManualCityVisibility() {
  const manual = byId("experience-city-manual");
  if (!manual) return;
  manual.hidden = !manualCityVisible;
}

/**
 * Updates the live `daysCount` of the travel form (UI-E04, ALG-E01).
 */
function updateDaysCount() {
  const node = byId("experience-days-count");
  if (!node) return;

  const start = trimmedText(draft.startDate);
  const end = trimmedText(draft.endDate);
  const days = computeDaysCount(start === "" ? null : start, end === "" ? null : end);

  if (days === null) {
    node.textContent =
      start === "" ? "" : MESSAGES.daysCountUnknown;
    return;
  }

  node.textContent =
    days === 1 ? MESSAGES.daysCountOne : fillCount(MESSAGES.daysCount, days);
}

/**
 * The rating can only be fixed when the experience is realized
 * (REQ-E03, REQ-E04, REQ-E05).
 */
function updateRatingAvailability() {
  const rating = byId("experience-rating");
  if (!rating) return;
  rating.disabled = draft.status !== "done";
}

/**
 * Copies the values of the rendered controls into the draft.
 *
 * The delegated `input`/`change` listeners keep the draft up to date,
 * but a re-render of the form (a change of category) can happen with a
 * control whose event was not delivered. The snapshot guarantees that
 * no value is lost (UI-E04).
 * @returns {void}
 */
function syncDraftFromDom() {
  const container = els.experienceFields;
  if (!container || typeof container.querySelectorAll !== "function") return;

  const controls = container.querySelectorAll("[data-experience-field]");
  for (const control of controls) {
    if (!(control instanceof HTMLElement)) continue;
    const field = control.dataset.experienceField || "";
    if (field === "") continue;

    if (field === "isRepeatable") {
      draft.isRepeatable =
        /** @type {HTMLInputElement} */ (control).checked === true;
      continue;
    }

    if (field === "categoryId") continue;

    const value = controlValue(
      /** @type {HTMLInputElement} */ (control)
    );

    switch (field) {
      case "title":
        draft.title = value;
        break;
      case "status":
        draft.status = value === "done" ? "done" : "wishlist";
        break;
      case "startDate":
        draft.startDate = value;
        break;
      case "endDate":
        draft.endDate = value;
        break;
      case "cost":
        draft.cost = value;
        break;
      case "rating":
        draft.rating = value;
        break;
      case "companions":
        draft.companions = value;
        break;
      case "imageUrl":
        draft.imageUrl = value;
        break;
      case "notes":
        draft.notes = value;
        break;
      case "transport":
        draft.transport = value;
        break;
      case "city":
        draft.city = value;
        break;
      case "country":
        draft.country = value;
        break;
      case "countryCode":
        draft.countryCode = value;
        break;
      case "citySearch":
        draft.citySearch = value;
        break;
      case "artistSearch":
        draft.artistSearch = value;
        break;
      case "manualArtist":
        draft.manualArtist = value;
        break;
      case "venue":
        draft.venue = value;
        break;
      case "concertCity":
        draft.concertCity = value;
        break;
      case "tourName":
        draft.tourName = value;
        break;
      case "ticketStatus":
        draft.ticketStatus = TICKET_STATUS_VALUES.has(value)
          ? /** @type {"pending_ticket"|"ticket_bought"|"attended"} */ (value)
          : "pending_ticket";
        break;
      case "favoriteSong":
        draft.favoriteSong = value;
        break;
      case "setlistUrl":
        draft.setlistUrl = value;
        break;
      default:
        break;
    }
  }
}

/**
 * Reads the value of a control of the form into the draft.
 * @param {Event} event
 */
function handleFormEvent(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const field =
    target instanceof HTMLElement && target.dataset
      ? target.dataset.experienceField || ""
      : "";
  if (field === "") return;

  switch (field) {
    case "categoryId": {
      const value = controlValue(target);
      if (value === draft.categoryId) break;
      // The snapshot of the controls is taken before the re-render: the
      // values that the new form does not show are kept in the draft
      // (UI-E04).
      syncDraftFromDom();
      draft.categoryId = value;
      draft.modalType = categoryModalType(value);
      renderFormFields();
      break;
    }
    case "status":
      draft.status = controlValue(target) === "done" ? "done" : "wishlist";
      updateRatingAvailability();
      break;
    case "startDate":
      draft.startDate = controlValue(target);
      updateDaysCount();
      break;
    case "endDate":
      draft.endDate = controlValue(target);
      updateDaysCount();
      break;
    case "title":
      draft.title = controlValue(target);
      break;
    case "cost":
      draft.cost = controlValue(target);
      break;
    case "rating":
      draft.rating = controlValue(target);
      break;
    case "companions":
      draft.companions = controlValue(target);
      break;
    case "imageUrl":
      draft.imageUrl = controlValue(target);
      break;
    case "notes":
      draft.notes = controlValue(target);
      break;
    case "isRepeatable":
      draft.isRepeatable = /** @type {HTMLInputElement} */ (target).checked;
      break;
    case "transport":
      draft.transport = controlValue(target);
      break;
    case "city":
      draft.city = controlValue(target);
      break;
    case "country":
      draft.country = controlValue(target);
      break;
    case "countryCode":
      draft.countryCode = controlValue(target);
      break;
    case "citySearch":
      draft.citySearch = controlValue(target);
      scheduleCitySearch();
      break;
    case "artistSearch":
      draft.artistSearch = controlValue(target);
      scheduleArtistSearch();
      break;
    case "manualArtist":
      draft.manualArtist = controlValue(target);
      break;
    case "venue":
      draft.venue = controlValue(target);
      break;
    case "concertCity":
      draft.concertCity = controlValue(target);
      break;
    case "tourName":
      draft.tourName = controlValue(target);
      break;
    case "ticketStatus": {
      const value = controlValue(target);
      draft.ticketStatus = TICKET_STATUS_VALUES.has(value)
        ? /** @type {"pending_ticket"|"ticket_bought"|"attended"} */ (value)
        : "pending_ticket";
      break;
    }
    case "favoriteSong":
      draft.favoriteSong = controlValue(target);
      break;
    case "setlistUrl":
      draft.setlistUrl = controlValue(target);
      break;
    default:
      break;
  }
}

/**
 * Wires the dialog of the experience: the delegated listeners of the
 * form, the submit and the cancel button.
 */
function setupExperienceDialog() {
  if (els.experienceForm) {
    els.experienceForm.noValidate = true;
    on(els.experienceForm, "input", handleFormEvent);
    on(els.experienceForm, "change", handleFormEvent);
    on(els.experienceForm, "submit", (event) => {
      void handleExperienceSubmit(event);
    });
  }

  if (els.experienceCancel) {
    on(els.experienceCancel, "click", () => closeDialog(els.experienceDialog));
  }

  if (els.experienceDialog) {
    on(els.experienceDialog, "close", () => {
      editingExperienceId = null;
      originalExperience = null;
    });
  }
}

/* ------------------------------------------------------------------ */
/* City search (REQ-E03, ALG-E02, AC-E04)                              */
/* ------------------------------------------------------------------ */

/**
 * Schedules the debounced city search.
 */
function scheduleCitySearch() {
  if (!debouncedCitySearch) return;
  debouncedCitySearch();
}

/**
 * Searches cities over Open-Meteo and paints the suggestions.
 *
 * A rejection with the code `GEOCODING_UNAVAILABLE` reveals the manual
 * fallback and never blocks the save (ALG-E02, AC-E04).
 * @returns {Promise<void>}
 */
async function runCitySearch() {
  const query = trimmedText(draft.citySearch);
  if (query.length < MIN_QUERY_LENGTH) {
    renderCitySuggestions([]);
    return;
  }

  const token = ++cityToken;

  try {
    const suggestions = await searchCities(query);
    if (token !== cityToken) return;
    renderCitySuggestions(Array.isArray(suggestions) ? suggestions : []);
  } catch (error) {
    if (token !== cityToken) return;
    if (isGeocodingUnavailable(error) || isGeocodingCode(error)) {
      manualCityVisible = true;
      updateManualCityVisibility();
      renderCitySuggestions([]);
      showStatus(MESSAGES.geocodingFallback);
      return;
    }
    renderCitySuggestions([]);
    setMessage(els.experienceError, errorMessage(error, MESSAGES.geocodingError));
  }
}

/**
 * `true` when the error carries the `GEOCODING_UNAVAILABLE` code.
 * @param {unknown} error
 * @returns {boolean}
 */
function isGeocodingCode(error) {
  if (!error || typeof error !== "object") return false;
  const code = /** @type {{code?: unknown}} */ (error).code;
  return typeof code === "string" && code === "GEOCODING_UNAVAILABLE";
}

/**
 * Paints the suggestions of the city search.
 * @param {Array<Record<string, unknown>>} suggestions
 */
function renderCitySuggestions(suggestions) {
  const list = byId("experience-city-suggestions");
  if (!list) return;

  disposeScope(cityScope);
  cityScope = [];
  clearNode(list);

  if (suggestions.length === 0) {
    const query = trimmedText(draft.citySearch);
    if (query.length >= MIN_QUERY_LENGTH) {
      list.appendChild(
        createTextElement("li", MESSAGES.cityEmpty, "experiences-hint")
      );
    }
    return;
  }

  for (const suggestion of suggestions) {
    const item = document.createElement("li");
    const label = [
      trimmedText(suggestion.name),
      trimmedText(suggestion.country),
    ]
      .filter((part) => part !== "")
      .join(", ");
    const button = createButton(
      "",
      label,
      "btn btn--secondary"
    );
    button.removeAttribute("id");
    on(
      button,
      "click",
      () => {
        applyCitySuggestion(suggestion);
      },
      cityScope
    );
    item.appendChild(button);
    list.appendChild(item);
  }
}

/**
 * Fills the travel data with the chosen city (AC-E04).
 *
 * The transport of the draft is preserved: picking a city never loses
 * the way of arriving (REQ-E03).
 * @param {Record<string, unknown>} suggestion
 */
function applyCitySuggestion(suggestion) {
  syncDraftFromDom();
  const travel = toTravelData(suggestion, draft.transport);
  draft.city = travel.city;
  draft.country = travel.country;
  draft.countryCode = travel.countryCode || "";
  draft.lat = travel.lat;
  draft.lon = travel.lon;
  manualCityVisible = true;
  renderFormFields();
}

/* ------------------------------------------------------------------ */
/* Artist search (REQ-E04, ALG-E03, AC-E05, REQ-EFX-02, UI-EFX-01)      */
/* ------------------------------------------------------------------ */

/**
 * Schedules the debounced artist search.
 *
 * The debounce is created lazily when it does not exist yet, so the
 * scheduling is never a silent no-op (REQ-EFX-03, ALG-EFX-03,
 * AC-EFX-07). The delay is the one already declared in the view
 * (`LOOKUP_DEBOUNCE_MS`), so the window of the debounce does not change
 * and two consecutive calls still run a single search (AC-EFX-08).
 */
function scheduleArtistSearch() {
  if (debouncedArtistSearch === null) {
    debouncedArtistSearch = debounce(() => {
      void runArtistSearch();
    }, LOOKUP_DEBOUNCE_MS);
  }
  debouncedArtistSearch();
}

/**
 * Searches artists over the Deezer proxy and paints the state of the
 * search.
 *
 * Explicit state machine (UI-EFX-01, REQ-EFX-02, ALG-EFX-02,
 * REQ-UI-01, REQ-UI-02, ALG-DEDUP-01):
 *
 * 1. The cached artists of the user are read and painted first, so the
 *    local options appear before the proxy answers (AC-UI-01-a).
 * 2. The client resolves a discriminated result: `ok: true` paints
 *    `results` with the merged list (cache + proxy, deduplicated by
 *    `String(artistId)`); `ok: false` paints `provider_unavailable`
 *    (the cached options stay visible, AC-UI-01-c) or `rate_limited`
 *    (AC-UI-02-a).
 * 3. An unexpected rejection paints `provider_unavailable` (the client
 *    promises never to throw, but the view never assumes it:
 *    AC-EFX-12, AC-UI-01-c).
 * 4. The `finally` block always releases the controls (AC-EFX-04).
 *
 * @param {string} [queryOverride] Query to reuse (the «Reintentar» button).
 * @returns {Promise<void>}
 */
async function runArtistSearch(queryOverride = "") {
  const query =
    queryOverride !== "" ? queryOverride : trimmedText(draft.artistSearch);
  const token = ++artistToken;

  if (query.length < MIN_QUERY_LENGTH) {
    artistSearchState = { phase: "idle" };
    setArtistSearchLoading(false);
    renderArtistSearchState();
    return;
  }

  lastArtistQuery = query;

  // The proxy is rate limited: the request is not sent and the cached
  // artists are painted with the notice of the limit (AC-UI-02-a).
  if (Date.now() < artistRateLimitUntil) {
    const limited = await loadCachedArtists(query);
    if (token !== artistToken) return;
    artistSearchState = { phase: "rate_limited", query, artists: limited };
    renderArtistSearchState();
    return;
  }

  artistSearchState = { phase: "loading", query };
  setArtistSearchLoading(true);
  renderArtistSearchState();

  // The cached artists are read before the proxy answers: they are
  // painted as soon as they arrive (AC-UI-01-a).
  let cached = [];

  try {
    cached = await loadCachedArtists(query);
    if (token !== artistToken) return;
    artistSearchState = { phase: "results", query, artists: cached };
    renderArtistSearchState();

    const result = await searchArtists(query);
    if (token !== artistToken) return;

    if (result && result.ok === true) {
      const remote = Array.isArray(result.artists) ? result.artists : [];
      const merged = mergeArtists(cached, remote, AUTOCOMPLETE_LIMIT);
      artistSearchState =
        merged.length === 0
          ? { phase: "empty", query }
          : { phase: "results", query, artists: merged };
    } else if (result && result.kind === "rate_limited") {
      applyArtistRateLimit(result);
      warnArtistProvider(result.message);
      artistSearchState = { phase: "rate_limited", query, artists: cached };
    } else {
      // `not_available`, `aborted`, `http_error` and `invalid_payload`:
      // the cached artists stay visible (AC-UI-01-c).
      warnArtistProvider(result ? result.message : "");
      artistSearchState = {
        phase: "provider_unavailable",
        query,
        artists: cached,
      };
    }
    renderArtistSearchState();
  } catch (error) {
    // Defensive path: the client never throws (D-EFX-01), but the view
    // never assumes it (AC-EFX-12, AC-UI-01-c).
    if (token !== artistToken) return;
    warnArtistProvider(error && error.message ? error.message : "");
    artistSearchState = {
      phase: "provider_unavailable",
      query,
      artists: cached,
    };
    renderArtistSearchState();
  } finally {
    // The controls are always released, exactly once and unconditionally
    // (ALG-EFX-02, AC-EFX-04).
    if (token === artistToken) setArtistSearchLoading(false);
  }
}

/**
 * Reads the cached artists of the user that match the query
 * (REQ-UI-01, AC-UI-01-a).
 *
 * A failure never breaks the search: the cached list is simply empty
 * and the problem is written in the console.
 * @param {string} query
 * @returns {Promise<Array<ArtistSuggestion>>}
 */
async function loadCachedArtists(query) {
  if (!viewUid) return [];

  let needle = "";
  try {
    needle = normalizeName(query);
  } catch {
    needle = "";
  }
  if (needle === "") return [];

  try {
    const entries = await getRecentArtists(viewUid, RECENT_ARTISTS_LIMIT);
    if (!Array.isArray(entries)) return [];

    return entries.filter((entry) => {
      if (!entry || typeof entry !== "object") return false;
      const normalized =
        typeof entry.normalizedName === "string" && entry.normalizedName !== ""
          ? entry.normalizedName
          : normalizeName(String(entry.name === undefined ? "" : entry.name));
      return normalized.includes(needle);
    });
  } catch (error) {
    console.warn(
      "[experiences] No se pudieron leer los artistas recientes.",
      error
    );
    return [];
  }
}

/**
 * Merges the cached artists with the ones of the proxy
 * (ALG-DEDUP-01).
 *
 * The cached artists come first (the most recently used first) and the
 * ones of the proxy follow in arrival order. The key of the
 * deduplication is `String(artistId)`: a proxy artist whose id is
 * already cached never repeats an entry, but it can complete the image
 * of the cached one. The inputs are never mutated.
 *
 * @param {Array<ArtistSuggestion>} cache Cached artists (with `usedAt`).
 * @param {Array<ArtistSuggestion>} remote Artists of the proxy.
 * @param {number} limit Maximum number of suggestions.
 * @returns {Array<ArtistSuggestion>}
 */
export function mergeArtists(cache, remote, limit) {
  const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0;
  if (max === 0) return [];

  /** @type {Array<ArtistSuggestion>} */
  const merged = [];
  /** @type {Map<string, ArtistSuggestion>} */
  const byKey = new Map();
  /** @type {Set<string>} */
  const cachedKeys = new Set();

  const cached = Array.isArray(cache) ? [...cache] : [];
  cached.sort((a, b) => usedAtOf(b) - usedAtOf(a));

  for (const entry of cached) {
    if (merged.length >= max) break;
    if (!entry || typeof entry !== "object") continue;
    const key = artistKey(entry);
    if (key === "" || byKey.has(key)) continue;
    const copy = { ...entry };
    byKey.set(key, copy);
    cachedKeys.add(key);
    merged.push(copy);
  }

  const remoteList = Array.isArray(remote) ? remote : [];
  for (const artist of remoteList) {
    if (merged.length >= max) break;
    if (!artist || typeof artist !== "object") continue;
    const key = artistKey(artist);
    if (key === "") continue;

    const cachedCopy = byKey.get(key);
    if (cachedCopy) {
      // The cached artist wins, but the proxy can complete its image
      // (ALG-DEDUP-01).
      if (cachedKeys.has(key) && !cachedCopy.imageUrl && artist.imageUrl) {
        cachedCopy.imageUrl = artist.imageUrl;
      }
      continue;
    }

    const copy = { ...artist };
    byKey.set(key, copy);
    merged.push(copy);
  }

  return merged;
}

/**
 * Deduplication key of an artist (`String(artistId)`).
 * @param {ArtistSuggestion} entry
 * @returns {string}
 */
function artistKey(entry) {
  if (!entry || typeof entry !== "object") return "";
  const id = entry.artistId;
  if (id === undefined || id === null) return "";
  return String(id).trim();
}

/**
 * Timestamp of the last use of a cached artist (0 when it is unknown).
 * @param {ArtistSuggestion} entry
 * @returns {number}
 */
function usedAtOf(entry) {
  const usedAt = entry && entry.usedAt;
  if (typeof usedAt === "number" && Number.isFinite(usedAt)) return usedAt;
  if (usedAt instanceof Date) return usedAt.getTime();
  if (typeof usedAt === "string") {
    const parsed = Date.parse(usedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/**
 * Closes the rate-limit window of the artist proxy (AC-UI-02-a).
 * @param {{ retryAfterMs?: number }} result
 * @returns {void}
 */
function applyArtistRateLimit(result) {
  const retryAfterMs =
    typeof result?.retryAfterMs === "number" &&
    Number.isFinite(result.retryAfterMs)
      ? Math.max(0, result.retryAfterMs)
      : 0;

  artistRateLimitUntil = Date.now() + retryAfterMs;

  if (artistRateLimitTimer) {
    clearTimeout(artistRateLimitTimer);
    artistRateLimitTimer = null;
  }

  if (retryAfterMs > 0) {
    artistRateLimitTimer = setTimeout(() => {
      artistRateLimitUntil = 0;
      artistRateLimitTimer = null;
    }, retryAfterMs * 1.1);
  }
}

/**
 * Writes a warning about a degraded provider (never silent).
 * @param {unknown} message
 * @returns {void}
 */
function warnArtistProvider(message) {
  const text =
    typeof message === "string" && message !== ""
      ? message
      : MESSAGES.artistProviderUnavailable;
  console.warn(`[experiences] ${text}`);
}

/**
 * Enables or disables the controls of the artist search (UI-EFX-01).
 *
 * While the search runs the input and the button are disabled and busy;
 * in every other phase the input stays editable (NFR-EFX-01).
 * @param {boolean} loading
 */
function setArtistSearchLoading(loading) {
  const controls = [
    byId("experience-artist-search"),
    byId("experience-artist-add"),
    byId("experience-artist-retry"),
  ];

  for (const control of controls) {
    if (!control) continue;
    control.disabled = loading;
    if (loading) {
      control.setAttribute("aria-busy", "true");
    } else {
      control.removeAttribute("aria-busy");
    }
  }
}

/**
 * Paints the current state of the artist search (UI-EFX-01).
 *
 * The feedback container shows exactly one state: the loading text, the
 * empty text, the error message with its «Reintentar» button or the list
 * of results. The error never shows the empty message (AC-EFX-05).
 *
 * The suggestions stay visible when the provider degrades: the cached
 * artists are shown with the notice of the provider (AC-UI-01-c) or of
 * the rate limit (AC-UI-02-a).
 */
function renderArtistSearchState() {
  const state = artistSearchState;
  const feedback = byId("experience-artist-feedback");
  const message = byId("experience-artist-feedback-message");
  const retry = byId("experience-artist-retry");

  let text = "";
  if (state.phase === "loading") {
    text = MESSAGES.artistSearching;
  } else if (state.phase === "empty") {
    text = MESSAGES.artistEmpty;
  } else if (state.phase === "error") {
    text = state.message;
  } else if (state.phase === "provider_unavailable") {
    text = MESSAGES.artistProviderUnavailable;
  } else if (state.phase === "rate_limited") {
    text = MESSAGES.artistRateLimited;
  }

  if (message) {
    message.textContent = text;
    message.hidden = text === "";
  }
  if (retry) retry.hidden = state.phase !== "error";
  if (feedback) feedback.dataset.phase = state.phase;

  const showsSuggestions =
    state.phase === "results" ||
    state.phase === "provider_unavailable" ||
    state.phase === "rate_limited";
  renderArtistSuggestions(showsSuggestions ? state.artists : []);
}

/**
 * Paints the suggestions of the artist search.
 *
 * A suggestion is a cached artist or an artist of the proxy: both are
 * mapped to the same draft shape before they are added (REQ-UI-01,
 * UI-AUTOCOMPLETE).
 * @param {Array<ArtistSuggestion>} artists
 */
function renderArtistSuggestions(artists) {
  const list = byId("experience-artist-suggestions");
  if (!list) return;

  disposeScope(artistScope);
  artistScope = [];
  clearNode(list);

  for (const artist of artists) {
    if (!artist || typeof artist !== "object") continue;
    const item = document.createElement("li");
    const button = createButton(
      "",
      trimmedText(artist.name),
      "btn btn--secondary"
    );
    button.removeAttribute("id");
    on(
      button,
      "click",
      () => {
        const picked = pickArtist(artist);
        if (!picked) return;
        addArtist(picked);
        rememberArtist(picked);
      },
      artistScope
    );
    item.appendChild(button);
    list.appendChild(item);
  }
}

/**
 * Maps a suggestion (cached or remote) to the draft shape of an artist
 * (REQ-UI-01, UI-AUTOCOMPLETE).
 * @param {ArtistSuggestion} artist
 * @returns {ArtistDraft|null}
 */
function pickArtist(artist) {
  const id = artistKey(artist);
  const name = trimmedText(artist.name);
  if (id === "" || name === "") return null;

  const isCached = Object.prototype.hasOwnProperty.call(artist, "usedAt");
  const source = isCached
    ? artist.source === "manual"
      ? "manual"
      : "remote"
    : "remote";

  return { id, name, source, imageUrl: artist.imageUrl || null };
}

/**
 * Remembers the artist in the cache of the user (REQ-UI-01).
 *
 * The write is fire and forget: it never blocks the UI and its failure
 * is only written in the console.
 * @param {ArtistDraft} artist
 * @returns {void}
 */
function rememberArtist(artist) {
  if (!viewUid) return;

  const id =
    artist.id === null || artist.id === undefined ? "" : String(artist.id);
  const name = trimmedText(artist.name);
  if (id === "" || name === "") return;

  const entry = {
    artistId: id,
    name,
    normalizedName: normalizeName(name),
    imageUrl: artist.imageUrl || undefined,
    source: artist.source === "manual" ? "manual" : "remote",
  };

  try {
    const pending = upsertRecentArtist(viewUid, entry, new Date());
    if (pending && typeof pending.then === "function") {
      pending.then(undefined, (error) => {
        console.warn(
          "[experiences] No se pudo guardar el artista reciente.",
          error
        );
      });
    }
  } catch (error) {
    console.warn("[experiences] No se pudo guardar el artista reciente.", error);
  }
}

/**
 * Adds an artist to the draft without duplicating it.
 * @param {ArtistDraft} artist
 */
function addArtist(artist) {
  const name = trimmedText(artist.name);
  if (name === "") return;

  const exists = draft.artists.some(
    (entry) =>
      trimmedText(entry.name).toLowerCase() === name.toLowerCase() &&
      (entry.id || "") === (artist.id || "")
  );
  if (exists) return;

  draft.artists = [...draft.artists, { ...artist, name }];
  renderArtistChips();
}

/**
 * Paints the chips of the artists of the concert form (UI-E04).
 */
function renderArtistChips() {
  const list = byId("experience-artist-chips");
  if (!list) return;

  disposeScope(artistChipScope);
  artistChipScope = [];
  clearNode(list);

  draft.artists.forEach((artist, index) => {
    const item = document.createElement("li");
    item.appendChild(
      createTextElement("span", artist.name, "experiences-hint")
    );

    // The profile of the artist (REQ-UI-03): a compact secondary
    // button that opens the dialog of the artist.
    const profile = createButton(
      "",
      MESSAGES.artistProfileButton,
      "experiences-artist-chip__profile btn btn--secondary"
    );
    profile.removeAttribute("id");
    profile.setAttribute(
      "aria-label",
      `${MESSAGES.artistProfileButton}: ${artist.name}`
    );
    on(
      profile,
      "click",
      () => {
        void openArtistProfile({
          ...artist,
          artistId: artist.id || undefined,
        });
      },
      artistChipScope
    );
    item.appendChild(profile);

    const remove = createButton(
      "",
      MESSAGES.artistChipRemove,
      "btn btn--secondary"
    );
    remove.removeAttribute("id");
    remove.setAttribute(
      "aria-label",
      `${MESSAGES.artistChipRemove} ${artist.name}`
    );
    on(
      remove,
      "click",
      () => {
        draft.artists = draft.artists.filter((_, position) => position !== index);
        renderArtistChips();
      },
      artistChipScope
    );
    item.appendChild(remove);

    list.appendChild(item);
  });
}

/* ------------------------------------------------------------------ */
/* Artist profile (REQ-UI-03, AC-UI-03-a, AC-UI-03-b)                 */
/* ------------------------------------------------------------------ */

/**
 * Injects the provider of the data of the artist profile (REQ-UI-03).
 *
 * The provider receives the artist and returns (or resolves to) its
 * vinilos and its experiences. `app.js` wires it (REQ-APP-01): the
 * view never reads the repository of the other modules by itself.
 *
 * @param {null | ((artist: ArtistProfileRequest) => ArtistProfileData|Promise<ArtistProfileData>)} provider
 * @returns {void}
 */
export function setArtistProfileDataProvider(provider) {
  artistProfileDataProvider = typeof provider === "function" ? provider : null;
}

/**
 * Reads the data of the profile of an artist from the provider.
 *
 * A failing provider never breaks the profile: it falls back to the
 * empty lists and the failure is written in the console (a `catch` is
 * never silent, AC-APP-01-a).
 *
 * @param {ArtistProfileRequest} artist
 * @returns {Promise<{ vinyls: Array<Record<string, unknown>>, experiences: Array<Record<string, unknown>>, artist: Record<string, unknown>|null }>}
 */
async function resolveArtistProfileData(artist) {
  const provider = artistProfileDataProvider;
  if (!provider) {
    return { vinyls: [], experiences: [], artist: null };
  }

  try {
    const result = await provider(artist);
    const data =
      result && typeof result === "object"
        ? /** @type {Partial<ArtistProfileData>} */ (result)
        : {};
    return {
      vinyls: Array.isArray(data.vinyls) ? data.vinyls : [],
      experiences: Array.isArray(data.experiences) ? data.experiences : [],
      artist:
        data.artist && typeof data.artist === "object"
          ? data.artist
          : null,
    };
  } catch (error) {
    console.warn(`[experiences] ${MESSAGES.artistProfileDataError}`, error);
    return { vinyls: [], experiences: [], artist: null };
  }
}

/**
 * Opens the profile of an artist (REQ-UI-03).
 *
 * The profile is a `<dialog>` created on the fly (the skeleton of the
 * section never changes): it shows the image of the artist, the
 * vinilos matched by name (REQ-MATCH-01) and the experiences related
 * to them (the ones whose `vinylId` points to a matched vinilo).
 *
 * @param {ArtistProfileRequest} artist
 * @returns {Promise<void>}
 */
export async function openArtistProfile(artist) {
  const name = trimmedText(artist ? artist.name : "");
  if (name === "") return;

  const token = ++artistProfileToken;
  const data = await resolveArtistProfileData(artist);

  // The view was unmounted (or another profile was opened) while the
  // provider answered: the answer never paints over the next mount.
  if (token !== artistProfileToken) return;

  const match = matchVinylsByArtistName(
    { name },
    data.vinyls,
    data.experiences
  );
  renderArtistProfile(artist, match, data.artist);
}

/**
 * Paints the profile of an artist inside its `<dialog>` (REQ-UI-03).
 *
 * The dialog is reused: it never lives twice in the DOM and its
 * content is rebuilt on every open (no double render, AC-UI-03-c).
 *
 * @param {ArtistProfileRequest} artist
 * @param {{ vinyls: Array<Record<string, unknown>>, relatedExperiences: Array<Record<string, unknown>> }} match
 * @param {Record<string, unknown>|null} resolvedArtist
 * @returns {void}
 */
function renderArtistProfile(artist, match, resolvedArtist) {
  const root = els.root || byId("experiences-section");
  if (!root) return;

  disposeScope(artistProfileScope);
  artistProfileScope = [];

  const dialog = ensureArtistProfileDialog(root);
  clearNode(dialog);

  const name = trimmedText(artist.name);

  // Header: the image of the artist, its name and the close button.
  const header = document.createElement("div");
  header.className = "experiences-artist-profile__header";
  header.appendChild(createArtistProfileImage(artist, resolvedArtist, name));

  const title = document.createElement("h2");
  title.className = "experiences-artist-profile__title";
  title.textContent = name;
  header.appendChild(title);

  const close = createButton(
    "",
    MESSAGES.artistProfileClose,
    "experiences-artist-profile__close btn btn--secondary"
  );
  close.removeAttribute("id");
  close.setAttribute("aria-label", `${MESSAGES.artistProfileClose}: ${name}`);
  on(close, "click", () => closeArtistProfile(), artistProfileScope);
  header.appendChild(close);
  dialog.appendChild(header);

  // The matched vinilos (title and artist of every vinilo).
  const vinyls = dedupeBy(match.vinyls, vinylKey).map((vinyl) => ({
    title:
      trimmedText(vinyl.title) !== ""
        ? trimmedText(vinyl.title)
        : MESSAGES.artistProfileUntitledVinyl,
    meta: trimmedText(vinyl.artist),
  }));

  // The related experiences (title and date of every experience).
  const related = dedupeBy(match.relatedExperiences, experienceKey).map(
    (experience) => ({
      title:
        trimmedText(experience.title) !== ""
          ? trimmedText(experience.title)
          : MESSAGES.artistProfileUntitledExperience,
      meta: experienceDate(experience),
    })
  );

  dialog.appendChild(
    createArtistProfileSection(
      MESSAGES.artistProfileVinylsTitle,
      vinyls,
      MESSAGES.artistProfileEmptyVinyls,
      "experiences-artist-profile__vinyls"
    )
  );

  dialog.appendChild(
    createArtistProfileSection(
      MESSAGES.artistProfileExperiencesTitle,
      related,
      MESSAGES.artistProfileEmptyExperiences,
      "experiences-artist-profile__experiences"
    )
  );

  openDialog(dialog);
}

/**
 * Creates (or reuses) the `<dialog>` of the profile of an artist.
 *
 * The dialog lives in the section and it is never duplicated: a second
 * open rebuilds its content (AC-UI-03-c).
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
  dialog.className = "experiences-artist-profile";
  dialog.setAttribute("aria-label", MESSAGES.artistProfileTitle);
  root.appendChild(dialog);
  artistProfileDialog = dialog;

  // The native dialog closes itself with the keyboard (Escape): the
  // "close" event removes it from the DOM.
  on(
    dialog,
    "close",
    () => removeArtistProfileDialog(),
    artistProfileDialogScope
  );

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
 * Creates the image of the artist (AC-UI-03-b).
 *
 * The image of the cache wins when the caller passes a cache-sourced
 * artist. When no image exists (or it fails to load) a text
 * placeholder is shown: never a broken icon.
 *
 * @param {ArtistProfileRequest} artist
 * @param {Record<string, unknown>|null} resolvedArtist
 * @param {string} name
 * @returns {HTMLElement}
 */
function createArtistProfileImage(artist, resolvedArtist, name) {
  const wrapper = document.createElement("div");
  wrapper.className = "experiences-artist-profile__image";

  const placeholder = createTextElement(
    "span",
    MESSAGES.artistProfileNoImage,
    "experiences-artist-profile__placeholder"
  );
  placeholder.hidden = true;
  wrapper.appendChild(placeholder);

  const url = resolveArtistImageUrl(artist, resolvedArtist);
  if (url === "") {
    placeholder.hidden = false;
    return wrapper;
  }

  const image = document.createElement("img");
  image.className = "experiences-artist-profile__photo";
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
 * Resolves the image of the artist (AC-UI-03-b).
 *
 * The image of the cache wins when the caller passes a cache-sourced
 * artist (`cacheImageUrl`); the remote image is the fallback.
 *
 * @param {ArtistProfileRequest} artist
 * @param {Record<string, unknown>|null} resolvedArtist
 * @returns {string}
 */
function resolveArtistImageUrl(artist, resolvedArtist) {
  const sources = [artist, resolvedArtist];

  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    const cached = trimmedText(
      /** @type {{ cacheImageUrl?: unknown }} */ (source).cacheImageUrl
    );
    if (cached !== "") return cached;
  }

  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    const image = trimmedText(
      /** @type {{ imageUrl?: unknown }} */ (source).imageUrl
    );
    if (image !== "") return image;
  }

  return "";
}

/**
 * Creates a section of the profile: its title and its list (or its
 * empty message).
 *
 * @param {string} titleText
 * @param {Array<{ title: string, meta: string }>} items
 * @param {string} emptyText
 * @param {string} className
 * @returns {HTMLElement}
 */
function createArtistProfileSection(titleText, items, emptyText, className) {
  const section = document.createElement("section");
  section.className = `experiences-artist-profile__section ${className}`;

  const heading = document.createElement("h3");
  heading.className = "experiences-artist-profile__subtitle";
  heading.textContent = titleText;
  section.appendChild(heading);

  if (items.length === 0) {
    section.appendChild(
      createTextElement("p", emptyText, "experiences-artist-profile__empty")
    );
    return section;
  }

  const list = document.createElement("ul");
  list.className = "experiences-artist-profile__list";

  for (const item of items) {
    const row = document.createElement("li");
    row.className = "experiences-artist-profile__item";

    const title = document.createElement("span");
    title.className = "experiences-artist-profile__item-title";
    title.textContent = item.title;
    row.appendChild(title);

    if (item.meta !== "") {
      const meta = document.createElement("span");
      meta.className = "experiences-artist-profile__item-meta";
      meta.textContent = item.meta;
      row.appendChild(meta);
    }

    list.appendChild(row);
  }

  section.appendChild(list);
  return section;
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
  if (dialog && dialog.isConnected) dialog.remove();
}

/**
 * Removes the repeated documents of a list (AC-UI-03-a: every vinilo
 * and every experience appears once).
 *
 * @template {Record<string, unknown>} T
 * @param {T[]} list
 * @param {(item: T) => string} keyOf
 * @returns {T[]}
 */
function dedupeBy(list, keyOf) {
  const seen = new Set();
  const result = [];

  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item !== "object") continue;
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }

  return result;
}

/**
 * Identifier of a document (its doc id), as a string.
 * @param {unknown} value
 * @returns {string}
 */
function documentId(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/**
 * Key of a vinilo: its document id (the fallback is its title and its
 * artist).
 * @param {Record<string, unknown>} vinyl
 * @returns {string}
 */
function vinylKey(vinyl) {
  const id = documentId(vinyl.id);
  if (id !== "") return `id:${id}`;
  return `t:${trimmedText(vinyl.title)}|${trimmedText(vinyl.artist)}`;
}

/**
 * Key of an experience: its document id (the fallback is its title and
 * its date).
 * @param {Record<string, unknown>} experience
 * @returns {string}
 */
function experienceKey(experience) {
  const id = documentId(experience.id);
  if (id !== "") return `id:${id}`;
  return `t:${trimmedText(experience.title)}|${trimmedText(experience.startDate)}`;
}

/**
 * Date of an experience, formatted the `es-ES` way.
 * @param {Record<string, unknown>} experience
 * @returns {string}
 */
function experienceDate(experience) {
  const start = trimmedText(experience.startDate);
  if (start !== "") return formatDate(start);
  const end = trimmedText(experience.endDate);
  if (end !== "") return formatDate(end);
  return "";
}

/* ------------------------------------------------------------------ */
/* Validation and writes (REQ-E02, REQ-E05, AC-E06, AC-E07)            */
/* ------------------------------------------------------------------ */

/**
 * Byte size of a base64 payload, or null when it is malformed.
 * @param {string} payload
 * @returns {number|null}
 */
function base64ByteLength(payload) {
  const clean = payload.replace(/\s+/g, "");
  if (clean === "") return 0;
  // D-E10: the base64 payload must be a multiple of four characters.
  if (clean.length % 4 !== 0) return null;

  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const computed = Math.floor((clean.length * 3) / 4) - padding;

  // Standard alphabet: the computed size is exact.
  if (/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return computed;

  // URL-safe alphabet (`-` and `_`): the payload is decoded to count
  // the real bytes (D-E10).
  try {
    if (typeof atob === "function") {
      const binary = atob(clean.replace(/-/g, "+").replace(/_/g, "/"));
      return binary.length;
    }
  } catch (error) {
    return null;
  }

  return computed;
}

/**
 * Byte size of the payload of a Data URL, or null when it is
 * malformed.
 * @param {string} dataUrl
 * @returns {number|null}
 */
function dataUrlByteLength(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma < 5) return null;

  const metadata = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);

  if (/;base64(?:;|$)/i.test(metadata)) return base64ByteLength(payload);

  try {
    const decoded = decodeURIComponent(payload);
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(decoded).length;
    }
    return decoded.length;
  } catch (error) {
    return payload.length;
  }
}

/**
 * Validates the `imageUrl` of the form (UI-E04, D-E10).
 *
 * It accepts an `http(s)` URL or a Data URL whose decoded size is at
 * most 120 * 1024 bytes (the boundary is included).
 * @param {string} value
 * @returns {string|null} The Spanish error or null when it is valid.
 */
function validateImageUrl(value) {
  const text = trimmedText(value);
  if (text === "") return null;

  if (/^data:/i.test(text)) {
    const bytes = dataUrlByteLength(text);
    if (bytes === null) return MESSAGES.errorImageInvalid;
    if (bytes > MAX_IMAGE_DATA_URL_BYTES) return MESSAGES.errorImageTooLarge;
    return null;
  }

  if (/^https?:\/\/\S+$/i.test(text)) return null;

  return MESSAGES.errorImageInvalid;
}

/**
 * Reads and validates the form of the dialog (UI-E04, AC-E07).
 *
 * The validation happens in the view before any repository call, so an
 * invalid title, rating, date or image performs **zero writes** and the
 * dialog stays open.
 * @returns {{ payload: Record<string, unknown>|null, error: string|null }}
 */
function collectPayload() {
  const title = trimmedText(draft.title);
  if (title === "") {
    return { payload: null, error: MESSAGES.errorTitleRequired };
  }

  const costText = trimmedText(draft.cost);
  let cost = null;
  if (costText !== "") {
    const parsed = Number(costText.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { payload: null, error: MESSAGES.errorCostInvalid };
    }
    cost = parsed;
  }

  const ratingText = trimmedText(draft.rating);
  let rating = null;
  if (ratingText !== "") {
    const parsed = Number(ratingText.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10) {
      return { payload: null, error: MESSAGES.errorRatingInvalid };
    }
    rating = parsed;
  }

  const startDate = trimmedText(draft.startDate);
  const endDate = trimmedText(draft.endDate);
  if (startDate !== "" && endDate !== "" && endDate < startDate) {
    return { payload: null, error: MESSAGES.errorDateRange };
  }

  const imageUrl = trimmedText(draft.imageUrl);
  const imageError = validateImageUrl(imageUrl);
  if (imageError !== null) {
    return { payload: null, error: imageError };
  }

  /** @type {Record<string, unknown>} */
  const payload = {
    title,
    categoryId: draft.categoryId || OTHER_CATEGORY_ID,
    status: draft.status,
    startDate: startDate === "" ? null : startDate,
    cost,
    companions: trimmedText(draft.companions) || null,
    rating,
    imageUrl: imageUrl === "" ? null : imageUrl,
    notes: trimmedText(draft.notes) || null,
    isRepeatable: draft.isRepeatable === true,
  };

  if (draft.modalType === "travel") {
    payload.endDate = endDate === "" ? null : endDate;
    payload.travelData = {
      city: trimmedText(draft.city),
      country: trimmedText(draft.country),
      countryCode:
        trimmedText(draft.countryCode) === ""
          ? null
          : trimmedText(draft.countryCode).toUpperCase(),
      lat: typeof draft.lat === "number" ? draft.lat : null,
      lon: typeof draft.lon === "number" ? draft.lon : null,
      transport: trimmedText(draft.transport) || null,
    };
  }

  if (draft.modalType === "concert") {
    payload.concertData = {
      artists: draft.artists.map((artist) => ({
        id: artist.id || null,
        name: trimmedText(artist.name),
        source: artist.source === "manual" ? "manual" : "remote",
        imageUrl: artist.imageUrl || null,
      })),
      venue: trimmedText(draft.venue) || null,
      city: trimmedText(draft.concertCity) || null,
      tourName: trimmedText(draft.tourName) || null,
      ticketStatus: draft.ticketStatus,
      favoriteSong: trimmedText(draft.favoriteSong) || null,
      setlistUrl: trimmedText(draft.setlistUrl) || null,
    };
  }

  return { payload, error: null };
}

/**
 * Comparable snapshot of an experience (used to detect the changes of
 * an edition).
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {Record<string, unknown>}
 */
function snapshotFromExperience(experience) {
  const travel = experience.travelData || {};
  const concert = experience.concertData || {};

  return {
    title: experience.title,
    categoryId: experience.categoryId,
    status: experience.status,
    startDate: experience.startDate ?? null,
    endDate: experience.endDate ?? null,
    cost: experience.cost ?? null,
    companions: experience.companions ?? null,
    rating: experience.rating ?? null,
    imageUrl: experience.imageUrl ?? null,
    notes: experience.notes ?? null,
    isRepeatable: experience.isRepeatable === true,
    travelData:
      experience.modalType === "travel"
        ? {
            city: travel.city ?? "",
            country: travel.country ?? "",
            countryCode: travel.countryCode ?? null,
            lat: travel.lat ?? null,
            lon: travel.lon ?? null,
            transport: travel.transport ?? null,
          }
        : null,
    concertData:
      experience.modalType === "concert"
        ? {
            artists: Array.isArray(concert.artists)
              ? concert.artists.map((artist) => ({
                  id: artist.id || null,
                  name: artist.name || "",
                  source: artist.source === "manual" ? "manual" : "remote",
                  imageUrl: artist.imageUrl || null,
                }))
              : [],
            venue: concert.venue ?? null,
            city: concert.city ?? null,
            tourName: concert.tourName ?? null,
            ticketStatus: concert.ticketStatus ?? "pending_ticket",
            favoriteSong: concert.favoriteSong ?? null,
            setlistUrl: concert.setlistUrl ?? null,
          }
        : null,
  };
}

/**
 * Comparable snapshot of the payload of the form.
 * @param {Record<string, unknown>} payload
 * @returns {Record<string, unknown>}
 */
function snapshotFromPayload(payload) {
  return {
    title: payload.title ?? "",
    categoryId: payload.categoryId ?? OTHER_CATEGORY_ID,
    status: payload.status ?? "wishlist",
    startDate: payload.startDate ?? null,
    endDate: payload.endDate ?? null,
    cost: payload.cost ?? null,
    companions: payload.companions ?? null,
    rating: payload.rating ?? null,
    imageUrl: payload.imageUrl ?? null,
    notes: payload.notes ?? null,
    isRepeatable: payload.isRepeatable === true,
    travelData: payload.travelData ?? null,
    concertData: payload.concertData ?? null,
  };
}

/**
 * Saves the dialog: create or edit against the repository
 * (REQ-E02, REQ-E05).
 * @param {Event} [event]
 * @returns {Promise<void>}
 */
async function handleExperienceSubmit(event) {
  if (event) event.preventDefault();

  const { payload, error } = collectPayload();
  if (error !== null || payload === null) {
    setMessage(els.experienceError, error ?? MESSAGES.saveError);
    return;
  }
  setMessage(els.experienceError, "");

  const editing = editingExperienceId;
  const token = viewToken;

  if (editing) {
    const before = originalExperience
      ? snapshotFromExperience(originalExperience)
      : null;
    const after = snapshotFromPayload(payload);
    if (before !== null && JSON.stringify(before) === JSON.stringify(after)) {
      closeDialog(els.experienceDialog);
      showStatus(MESSAGES.noChanges);
      return;
    }
  }

  if (els.experienceSubmit) els.experienceSubmit.disabled = true;

  try {
    if (editing) {
      await updateExperience(editing, payload);
      if (token !== viewToken) return;
      closeDialog(els.experienceDialog);
      await loadExperiences();
      if (token !== viewToken) return;
      showStatus(MESSAGES.saved);
      return;
    }

    await addExperience(payload);
    if (token !== viewToken) return;
    closeDialog(els.experienceDialog);
    await loadExperiences();
    if (token !== viewToken) return;
    showStatus(MESSAGES.created);
  } catch (writeError) {
    if (token !== viewToken) return;
    setMessage(els.experienceError, errorMessage(writeError, MESSAGES.saveError));
  } finally {
    if (els.experienceSubmit) els.experienceSubmit.disabled = false;
  }
}

/**
 * Deletes an experience after asking for confirmation (REQ-E02).
 * @param {string} experienceId
 * @returns {Promise<void>}
 */
async function handleDeleteExperience(experienceId) {
  const id = trimmedText(experienceId);
  if (id === "") return;
  if (!confirmAction(MESSAGES.confirmDelete)) return;

  const token = viewToken;
  try {
    await deleteExperience(id);
    if (token !== viewToken) return;
    await loadExperiences();
    if (token !== viewToken) return;
    showStatus(MESSAGES.deleted);
  } catch (error) {
    if (token !== viewToken) return;
    showError(error, MESSAGES.deleteError);
  }
}

/**
 * Moves an experience between `wishlist` and `done` (ALG-E07, AC-E06).
 * @param {string} experienceId
 * @returns {Promise<void>}
 */
async function handleStatusToggle(experienceId) {
  const id = trimmedText(experienceId);
  if (id === "") return;

  const experience = experiences.find((entry) => entry.id === id);
  if (!experience) return;

  const next = experience.status === "done" ? "wishlist" : "done";
  const token = viewToken;

  try {
    await setExperienceStatus(id, next);
    if (token !== viewToken) return;
    await loadExperiences();
    if (token !== viewToken) return;
    showStatus(next === "done" ? MESSAGES.markedDone : MESSAGES.markedWishlist);
  } catch (error) {
    if (token !== viewToken) return;
    showError(error, MESSAGES.statusError);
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

  const button = target.closest("[data-experience-action]");
  if (!button || !els.list.contains(button)) return;

  const action = button.dataset.experienceAction || "";
  const id = button.dataset.id || "";

  if (action === "edit") {
    const experience = experiences.find((entry) => entry.id === id);
    if (experience) openExperienceDialog(experience);
    return;
  }

  if (action === "delete") {
    await handleDeleteExperience(id);
    return;
  }

  if (action === "status") {
    await handleStatusToggle(id);
  }
}

/* ------------------------------------------------------------------ */
/* Category manager (UI-E05, REQ-E01, ALG-E04, AC-E02)                 */
/* ------------------------------------------------------------------ */

/**
 * Slug of a category from its visible name (ALG-E04).
 *
 * NFD without diacritics, lowercase, every character outside
 * `[a-z0-9 ]` becomes `_` and the `cat_` prefix is added when it is
 * missing.
 * @param {string} name
 * @returns {string}
 */
function slugify(name) {
  const base = String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (base === "") return "cat_";
  return base.startsWith("cat_") ? base : `cat_${base}`;
}

/**
 * @typedef {Object} CategoryRow
 * @property {string|null} existingId Id of the stored category (null = new).
 * @property {HTMLInputElement} nameInput
 * @property {HTMLInputElement} slugInput
 * @property {HTMLSelectElement} typeSelect
 * @property {boolean} slugDirty `true` when the user edited the slug.
 */

/** @type {Map<HTMLElement, CategoryRow>} */
let categoryRows = new Map();

/**
 * Creates the row of a category of the manager (UI-E05).
 * @param {ExperienceCategoryView|null} category
 * @returns {HTMLElement}
 */
function createCategoryRow(category) {
  const existingId = category ? category.id : null;
  const row = document.createElement("li");
  row.className = "experiences-category-row";

  const nameInput = createInput({
    id: existingId
      ? `experience-category-name-${existingId}`
      : "experience-category-name-new",
    value: category ? category.name : "",
    placeholder: MESSAGES.categoryNewName,
    autocomplete: false,
  });

  const slugInput = createInput({
    id: existingId
      ? `experience-category-id-${existingId}`
      : "experience-category-id-new",
    value: category ? category.id : "",
    placeholder: "cat_photography",
    autocomplete: false,
    readOnly: category !== null && category.isSystem,
  });

  const typeSelect = createSelect({
    id: existingId
      ? `experience-category-type-${existingId}`
      : "experience-category-type-new",
    value: category ? category.modalType : "general",
    options: [
      { value: "travel", label: MODAL_TYPE_LABELS.travel },
      { value: "concert", label: MODAL_TYPE_LABELS.concert },
      { value: "general", label: MODAL_TYPE_LABELS.general },
    ],
  });

  /** @type {CategoryRow} */
  const entry = {
    existingId,
    nameInput,
    slugInput,
    typeSelect,
    slugDirty: false,
  };
  categoryRows.set(row, entry);

  // The slug follows the name until the user edits it (UI-E05).
  on(
    nameInput,
    "input",
    () => {
      if (entry.slugDirty) return;
      slugInput.value = slugify(nameInput.value);
    },
    categoryScope
  );

  on(
    slugInput,
    "input",
    () => {
      entry.slugDirty = true;
    },
    categoryScope
  );

  row.appendChild(nameInput);
  row.appendChild(slugInput);
  row.appendChild(typeSelect);

  if (category !== null && category.isSystem) {
    const badge = createTextElement(
      "span",
      MESSAGES.categorySystemBadge,
      "experiences-hint"
    );
    row.appendChild(badge);
  }

  const save = createButton(
    "",
    MESSAGES.categorySave,
    "btn"
  );
  save.removeAttribute("id");
  save.dataset.experienceCategoryAction = "save";
  row.appendChild(save);

  const remove = createButton(
    "",
    MESSAGES.categoryDelete,
    "btn btn--danger"
  );
  remove.removeAttribute("id");
  remove.dataset.experienceCategoryAction = "delete";
  if (category !== null && category.isSystem) {
    remove.disabled = true;
    remove.setAttribute("aria-disabled", "true");
    remove.title = MESSAGES.categoryDeleteSystem;
  }
  row.appendChild(remove);

  return row;
}

/**
 * Paints the manager of the categories (UI-E05).
 */
function renderCategoryManager() {
  if (!els.categoryList) return;

  disposeScope(categoryScope);
  categoryScope = [];
  categoryRows = new Map();

  clearNode(els.categoryList);
  els.categoryList.appendChild(createCategoryRow(null));

  for (const category of categories) {
    els.categoryList.appendChild(createCategoryRow(category));
  }
}

/**
 * Opens the dialog of the categories.
 */
function openCategoryDialog() {
  if (!els.categoryDialog) return;
  renderCategoryManager();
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
 * Saves a category of the manager (UI-E05, ALG-E04, AC-E02).
 *
 * The validation happens in the view before any repository call: an
 * invalid slug or an empty name performs **zero writes**.
 * @param {CategoryRow} row
 * @returns {Promise<void>}
 */
async function handleCategorySave(row) {
  const name = trimmedText(row.nameInput.value);
  const slug = trimmedText(row.slugInput.value);
  const modalType = row.typeSelect.value;

  if (name === "") {
    setMessage(els.categoryError, MESSAGES.categoryNameRequired);
    return;
  }

  if (slug === "cat_") {
    setMessage(els.categoryError, MESSAGES.categorySlugEmpty);
    return;
  }

  if (!isValidCategorySlug(slug) || !CATEGORY_SLUG_PATTERN.test(slug)) {
    setMessage(els.categoryError, MESSAGES.categorySlugInvalid);
    return;
  }

  const token = viewToken;

  try {
    if (row.existingId) {
      const existing = findCategory(row.existingId);
      if (!existing) {
        setMessage(els.categoryError, MESSAGES.categorySaveError);
        return;
      }

      if (existing.isSystem) {
        // A system category only accepts its rename (ALG-E04).
        if (slug !== existing.id) {
          setMessage(els.categoryError, MESSAGES.categorySystemIdLocked);
          return;
        }
        await renameExperienceCategory(existing.id, name);
        if (token !== viewToken) return;
        await loadCategories();
        if (token !== viewToken) return;
        showStatus(MESSAGES.categoryRenamed);
        return;
      }

      if (slug !== existing.id) {
        // The slug changed: the experiences move to the new identifier
        // before the old document is removed (ALG-E04).
        await upsertExperienceCategory({ id: slug, name, modalType });
        if (token !== viewToken) return;

        const all = await listExperiences();
        if (token !== viewToken) return;
        const affected = Array.isArray(all) ? all : [];
        for (const experience of affected) {
          if (experience.categoryId !== existing.id) continue;
          await updateExperience(experience.id, { categoryId: slug });
          if (token !== viewToken) return;
        }

        await deleteExperienceCategory(existing.id);
        if (token !== viewToken) return;
        await loadCategories();
        if (token !== viewToken) return;
        await loadExperiences();
        if (token !== viewToken) return;
        showStatus(MESSAGES.categorySaveNew);
        return;
      }

      await upsertExperienceCategory({ id: slug, name, modalType });
      if (token !== viewToken) return;
      await loadCategories();
      if (token !== viewToken) return;
      showStatus(MESSAGES.categorySaveNew);
      return;
    }

    await upsertExperienceCategory({ id: slug, name, modalType });
    if (token !== viewToken) return;
    await loadCategories();
    if (token !== viewToken) return;
    showStatus(MESSAGES.categorySaveNew);
  } catch (error) {
    if (token !== viewToken) return;
    setMessage(els.categoryError, errorMessage(error, MESSAGES.categorySaveError));
  }
}

/**
 * Deletes a custom category after asking for confirmation (UI-E05,
 * ALG-E04, AC-E02).
 * @param {CategoryRow} row
 * @returns {Promise<void>}
 */
async function handleCategoryDelete(row) {
  const id = trimmedText(row.existingId);
  if (id === "") return;

  const category = findCategory(id);
  if (!category || category.isSystem) {
    setMessage(els.categoryError, MESSAGES.categoryDeleteSystem);
    return;
  }

  const count = experiences.filter(
    (experience) => experience.categoryId === id
  ).length;

  const confirmation =
    count > 0
      ? fillCount(MESSAGES.categoryDeleteConfirmWithCount, count)
      : MESSAGES.categoryDeleteConfirm;

  if (!confirmAction(confirmation)) return;

  const token = viewToken;

  try {
    await deleteExperienceCategory(id);
    if (token !== viewToken) return;
    await loadCategories();
    if (token !== viewToken) return;
    await loadExperiences();
    if (token !== viewToken) return;
    showStatus(MESSAGES.categoryDeleted);
  } catch (error) {
    if (token !== viewToken) return;
    setMessage(
      els.categoryError,
      errorMessage(error, MESSAGES.categoryDeleteError)
    );
  }
}

/**
 * Handles the click of a button of the category manager (delegated
 * event).
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function handleCategoryListClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || !els.categoryList) return;

  const button = target.closest("[data-experience-category-action]");
  if (!button || !els.categoryList.contains(button)) return;

  const item = button.closest("li");
  const row = item ? categoryRows.get(item) : null;
  if (!row) return;

  const action = button.dataset.experienceCategoryAction || "";
  if (action === "save") {
    await handleCategorySave(row);
    return;
  }

  if (action === "delete") {
    await handleCategoryDelete(row);
  }
}

/**
 * Wires the dialog of the categories (UI-E05).
 */
function setupCategoryDialog() {
  if (els.categoryList) {
    on(els.categoryList, "click", (event) => {
      void handleCategoryListClick(event);
    });
  }

  if (els.categoryClose) {
    on(els.categoryClose, "click", () => closeDialog(els.categoryDialog));
  }
}

/* ------------------------------------------------------------------ */
/* Roulette (UI-E02, UI-E09, ALG-E09, AC-E12)                           */
/* ------------------------------------------------------------------ */

/**
 * `true` when the user asked for a reduced motion: the result is
 * immediate, without the animation (UI-E09, AC-E12).
 *
 * @returns {boolean}
 */
function prefersReducedMotion() {
  try {
    if (typeof window === "undefined") return false;
    if (typeof window.matchMedia !== "function") return false;
    return (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches === true
    );
  } catch (error) {
    return false;
  }
}

/**
 * Fills the category filter of the roulette with the categories of the
 * user: «Todas» plus every category (UI-E09).
 */
function renderRouletteCategoryOptions() {
  const select = els.rouletteCategory;
  if (!select) return;

  const current = trimmedText(controlValue(select));
  clearNode(select);

  const all = document.createElement("option");
  all.value = ALL_FILTER_VALUE;
  all.textContent = "Todas";
  select.appendChild(all);

  const values = [ALL_FILTER_VALUE];

  for (const category of categories) {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    select.appendChild(option);
    values.push(category.id);
  }

  select.value = values.includes(current) ? current : ALL_FILTER_VALUE;
}

/**
 * Category selected in the filter of the roulette («all» = all of
 * them).
 *
 * @returns {string}
 */
function rouletteCategoryId() {
  const value = trimmedText(controlValue(els.rouletteCategory));
  return value === "" ? ALL_FILTER_VALUE : value;
}

/**
 * Maximum budget of the roulette (`null` = no limit). An empty or
 * invalid value means no limit (ALG-E09).
 *
 * @returns {number|null}
 */
function rouletteMaxBudget() {
  const raw = trimmedText(controlValue(els.rouletteBudget));
  if (raw === "") return null;
  // es-ES format: the dot is the thousands separator and the comma is
  // the decimal one, so «1.234,56» means 1234.56 (ALG-E09).
  const value = Number(raw.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

/**
 * Pool of the pending experiences eligible for the roulette: the ones
 * with the `wishlist` status, filtered by category and by maximum
 * budget (ALG-E09).
 *
 * @returns {Array<ReturnType<typeof normalizeExperience>>}
 */
function computeRoulettePoolFromState() {
  return computeRoulettePool(experiences, {
    categoryId: rouletteCategoryId(),
    maxBudget: rouletteMaxBudget(),
  });
}

/**
 * Location of an experience for the result of the roulette: the city
 * and the country of a travel, the venue and the city of a concert.
 *
 * @param {ReturnType<typeof normalizeExperience>} experience
 * @returns {string}
 */
function rouletteLocationText(experience) {
  const travel = experience.travelData || {};
  const concert = experience.concertData || {};
  const parts = [];

  if (travel.city) parts.push(travel.city);
  if (travel.country) parts.push(travel.country);
  if (concert.venue) parts.push(concert.venue);
  if (concert.city) parts.push(concert.city);

  return parts.join(", ");
}

/**
 * Paints the result of the roulette: the title, the category, the
 * dates, the cost and the location (UI-E09).
 *
 * @param {ReturnType<typeof normalizeExperience>} experience
 */
function renderRouletteResult(experience) {
  const container = els.rouletteResult;
  if (!container) return;

  clearNode(container);

  container.appendChild(
    createTextElement(
      "h3",
      experience.title,
      "experiences-roulette__result-title"
    )
  );

  const parts = [categoryLabel(experience.categoryId)];
  parts.push(cardDatesText(experience));
  parts.push(
    experience.cost === null
      ? MESSAGES.rouletteNoCost
      : formatCurrency(experience.cost)
  );

  const location = rouletteLocationText(experience);
  if (location !== "") parts.push(location);

  container.appendChild(
    createTextElement(
      "p",
      parts.join(" · "),
      "experiences-roulette__result-meta"
    )
  );
}

/**
 * Shows or hides the actions of the result («Volver a girar»,
 * «Ver / Editar» and «Marcar como realizada»).
 *
 * @param {boolean} visible
 */
function setRouletteActionsVisible(visible) {
  setVisible(els.rouletteAgain, visible);
  setVisible(els.rouletteEdit, visible);
  setVisible(els.rouletteDone, visible);
}

/**
 * Empties the result of the roulette and hides its actions.
 */
function clearRouletteResult() {
  clearNode(els.rouletteResult);
  setRouletteActionsVisible(false);
}

/**
 * Paints the «Girando…» state of the roulette and marks the stage as
 * busy (UI-E09).
 */
function showRouletteSpinning() {
  const stage = els.rouletteStage;
  if (stage) {
    if (stage.classList) stage.classList.add("roulette--spinning");
    if (typeof stage.setAttribute === "function") {
      stage.setAttribute("aria-busy", "true");
    }
  }

  const container = els.rouletteResult;
  if (!container) return;
  clearNode(container);
  container.appendChild(
    createTextElement(
      "p",
      MESSAGES.rouletteSpinning,
      "experiences-roulette__result-meta"
    )
  );
}

/**
 * Leaves the spinning state of the roulette (UI-E09).
 */
function hideRouletteSpinning() {
  const stage = els.rouletteStage;
  if (stage) {
    if (stage.classList) stage.classList.remove("roulette--spinning");
    if (typeof stage.removeAttribute === "function") {
      stage.removeAttribute("aria-busy");
    }
  }
}

/**
 * Shows the empty message of the roulette when the pool is empty and
 * hides it otherwise (UI-E09).
 *
 * @param {Array<ReturnType<typeof normalizeExperience>>} pool
 */
function updateRouletteEmptyState(pool) {
  setMessage(
    els.rouletteEmpty,
    pool.length === 0 ? MESSAGES.rouletteEmpty : ""
  );
}

/**
 * Spins the roulette: it picks an experience of the pool and paints it
 * when the animation ends (~1.2 s), or immediately when the user asked
 * for a reduced motion (UI-E09, ALG-E09, AC-E12).
 *
 * @param {boolean} excludeCurrent `true` for «Volver a girar»: the
 *   current result is excluded from the pool (ALG-E09).
 */
function spinRoulette(excludeCurrent) {
  // A spin already in flight is never interrupted (AC-E12).
  if (rouletteTimer !== null) return;

  const pool = computeRoulettePoolFromState();
  updateRouletteEmptyState(pool);

  if (pool.length === 0) {
    clearRouletteResult();
    rouletteCurrent = null;
    return;
  }

  const currentId = rouletteCurrent ? rouletteCurrent.id : "";
  const candidates =
    excludeCurrent && pool.length > 1 && currentId !== ""
      ? pool.filter((entry) => entry.id !== currentId)
      : pool;

  const picked = pickRandomExperience(candidates, rouletteRandom);
  if (!picked) {
    clearRouletteResult();
    rouletteCurrent = null;
    return;
  }

  rouletteCurrent = picked;
  const token = ++rouletteToken;

  clearRouletteResult();
  showRouletteSpinning();
  if (els.rouletteSpin) els.rouletteSpin.disabled = true;

  if (prefersReducedMotion()) {
    // 0 ms: the result is immediate, without animation (AC-E12).
    finishRouletteSpin(token, picked);
    return;
  }

  rouletteTimer = setTimeout(() => {
    rouletteTimer = null;
    finishRouletteSpin(token, picked);
  }, ROULETTE_SPIN_MS);
}

/**
 * Paints the result of a finished spin. A spin whose guard token is
 * stale (the dialog was closed meanwhile) is discarded.
 *
 * @param {number} token
 * @param {ReturnType<typeof normalizeExperience>} picked
 */
function finishRouletteSpin(token, picked) {
  if (token !== rouletteToken) return;

  hideRouletteSpinning();
  if (els.rouletteSpin) els.rouletteSpin.disabled = false;
  // A new spin always starts with the actions enabled: the button
  // «Marcar como realizada» must be usable again after a previous
  // successful marking (ALG-E09, AC-E12).
  if (els.rouletteDone) els.rouletteDone.disabled = false;

  renderRouletteResult(picked);
  setRouletteActionsVisible(true);
}

/**
 * Cancels a pending spin: the timer is cleared, the guard token
 * invalidates the pending answer and the spinning state is left
 * (UI-E09).
 */
function cancelRouletteSpin() {
  rouletteToken += 1;

  if (rouletteTimer !== null) {
    clearTimeout(rouletteTimer);
    rouletteTimer = null;
  }

  hideRouletteSpinning();
  if (els.rouletteSpin) els.rouletteSpin.disabled = false;
}

/**
 * Closes the roulette dialog and cancels a pending spin.
 */
function closeRouletteDialog() {
  cancelRouletteSpin();
  closeDialog(els.rouletteDialog);
}

/**
 * Opens the «Modo Ruleta» dialog: it fills the category filter, resets
 * the maximum budget and paints the state of the pool (UI-E02, UI-E09).
 */
function openRouletteDialog() {
  if (!els.rouletteDialog) return;

  cancelRouletteSpin();
  renderRouletteCategoryOptions();
  if (els.rouletteBudget) els.rouletteBudget.value = "";
  setMessage(els.rouletteError, "");
  rouletteCurrent = null;
  clearRouletteResult();
  // The dialog always opens with the actions enabled: «Marcar como
  // realizada» must be usable again after a previous successful
  // marking (ALG-E09, AC-E12).
  if (els.rouletteDone) els.rouletteDone.disabled = false;
  updateRouletteEmptyState(computeRoulettePoolFromState());

  openDialog(els.rouletteDialog);

  if (els.rouletteTitle && typeof els.rouletteTitle.focus === "function") {
    els.rouletteTitle.focus();
  }
}

/**
 * «Volver a girar»: it picks again, excluding the current result
 * (ALG-E09).
 */
function handleRouletteAgain() {
  spinRoulette(true);
}

/**
 * «Ver / Editar»: it opens the dialog of the current result (UI-E09).
 */
function handleRouletteEdit() {
  const current = rouletteCurrent;
  if (!current) return;

  closeRouletteDialog();
  openExperienceDialog(current);
}

/**
 * «Marcar como realizada»: it sets the status to `done`, closes the
 * dialog and refreshes the list, the statistics and the map
 * (ALG-E07, ALG-E09, AC-E12).
 *
 * @returns {Promise<void>}
 */
async function handleRouletteDone() {
  const current = rouletteCurrent;
  if (!current) return;

  const token = viewToken;
  if (els.rouletteDone) els.rouletteDone.disabled = true;

  try {
    await setExperienceStatus(current.id, "done");
    if (token !== viewToken) return;

    closeRouletteDialog();

    await loadExperiences();
    if (token !== viewToken) return;

    showStatus(MESSAGES.markedDone);
  } catch (error) {
    if (token !== viewToken) return;
    setMessage(
      els.rouletteError,
      errorMessage(error, MESSAGES.rouletteStatusError)
    );
    if (els.rouletteDone) els.rouletteDone.disabled = false;
  }
}

/**
 * Wires the controls of the roulette dialog: the spin, the re-pick,
 * the actions of the result and the filters of the pool (UI-E09).
 */
function setupRoulette() {
  if (els.rouletteOpen) {
    on(els.rouletteOpen, "click", () => openRouletteDialog());
  }

  if (els.rouletteClose) {
    on(els.rouletteClose, "click", () => closeRouletteDialog());
  }

  if (els.rouletteSpin) {
    on(els.rouletteSpin, "click", () => spinRoulette(false));
  }

  if (els.rouletteAgain) {
    on(els.rouletteAgain, "click", () => handleRouletteAgain());
  }

  if (els.rouletteEdit) {
    on(els.rouletteEdit, "click", () => handleRouletteEdit());
  }

  if (els.rouletteDone) {
    on(els.rouletteDone, "click", () => {
      void handleRouletteDone();
    });
  }

  if (els.rouletteCategory) {
    on(els.rouletteCategory, "change", () => {
      // The filters change the pool: the previous result no longer
      // belongs to it (UI-E09). The stale result is dropped, so it can
      // never be excluded from the next pick (ALG-E09).
      rouletteCurrent = null;
      clearRouletteResult();
      updateRouletteEmptyState(computeRoulettePoolFromState());
    });
  }

  if (els.rouletteBudget) {
    const refreshBudget = () => {
      // The filters change the pool: the previous result no longer
      // belongs to it (UI-E09). The stale result is dropped, so it can
      // never be excluded from the next pick (ALG-E09).
      rouletteCurrent = null;
      clearRouletteResult();
      updateRouletteEmptyState(computeRoulettePoolFromState());
    };
    on(els.rouletteBudget, "input", refreshBudget);
    on(els.rouletteBudget, "change", refreshBudget);
  }

  if (els.rouletteDialog) {
    // The dialog can also be closed with the keyboard (Escape).
    on(els.rouletteDialog, "close", () => cancelRouletteSpin());
  }
}

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

/**
 * Wires the header actions and the delegated click of the cards.
 * The roulette has its own setup (`setupRoulette`).
 */
function setupActions() {
  if (els.addButton) {
    on(els.addButton, "click", () => openExperienceDialog(null));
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
 * Mounts the experiences view and wires every internal listener.
 *
 * The shell (`js/app.js`) mounts the view when `#experiences-section`
 * becomes visible and unmounts it when it is hidden (REQ-E09, AC-E13).
 *
 * The mount invalidates the answers of the previous one: an in-flight
 * load never paints over a fresh mount (the `viewToken` guard).
 *
 * @param {string|null} [uid] Id of the user that owns the view: it is
 * the owner of the cached artists of the autocomplete (REQ-UI-01).
 * @returns {void}
 */
export function mountExperiences(uid = null) {
  viewUid = typeof uid === "string" && uid !== "" ? uid : null;
  cacheElements();
  if (!els.root) return;

  cleanups = [];
  formScope = [];
  cityScope = [];
  artistScope = [];
  artistChipScope = [];
  categoryScope = [];
  categoryRows = new Map();

  // A remount starts without any profile dialog (REQ-UI-03).
  removeArtistProfileDialog();

  experiences = [];
  categories = [];
  filters = createDefaultFilters();
  sortKey = DEFAULT_SORT_KEY;
  editingExperienceId = null;
  originalExperience = null;
  draft = createDraft();
  manualCityVisible = false;
  atlasSignature = "";
  flagQuery = "";
  flagFilter = "all";

  // The artist search starts idle on every mount (UI-EFX-01).
  artistSearchState = { phase: "idle" };
  lastArtistQuery = "";

  // The roulette starts clean on every mount: no pending spin and no
  // stale result (UI-E09). A spin started before the remount is
  // cancelled: its timer never survives the new mount (UI-E09, AC-E12).
  rouletteCurrent = null;
  rouletteToken += 1;
  cancelRouletteSpin();

  // A new mount invalidates the answers of the previous one.
  viewToken += 1;
  cityToken += 1;
  artistToken += 1;
  flagToken += 1;

  // `debouncedSearch` is created by `setupSearch()`: it must exist only
  // once, otherwise a pending timer would survive its replacement.
  if (debouncedSearch && typeof debouncedSearch.cancel === "function") {
    debouncedSearch.cancel();
  }
  debouncedSearch = null;

  debouncedCitySearch = debounce(() => {
    void runCitySearch();
  }, LOOKUP_DEBOUNCE_MS);

  debouncedArtistSearch = debounce(() => {
    void runArtistSearch();
  }, LOOKUP_DEBOUNCE_MS);

  if (debouncedFlagSearch && typeof debouncedFlagSearch.cancel === "function") {
    debouncedFlagSearch.cancel();
  }
  debouncedFlagSearch = null;

  setupSearch();
  setupFilters();
  setupTabs();
  setupMapTab();
  setupExperienceDialog();
  setupCategoryDialog();
  setupActions();
  setupRoulette();

  activateTab("list");
  renderCategoryOptions();
  render();

  // The notice of a failed migration lives in the section: it is created
  // on every mount and it only reappears when it was not dismissed
  // (UI-EFX-02).
  ensureMigrationNotice();

  // The seed of the categories and the legacy migration run before the
  // first read (REQ-E01, ALG-E03, ALG-E10).
  void bootstrap();
}

/**
 * Removes every listener and pending request created by
 * `mountExperiences`.
 *
 * The guard token is renewed, so the answers still in flight never
 * paint over the next mount.
 * @returns {void}
 */
export function unmountExperiences() {
  // The pending spin of the roulette is cancelled: its timer never
  // survives the unmount (UI-E09, AC-E12).
  cancelRouletteSpin();

  // The rate-limit window of the artist proxy is closed: its timer never
  // survives the unmount (AC-UI-02-a).
  if (artistRateLimitTimer) {
    clearTimeout(artistRateLimitTimer);
    artistRateLimitTimer = null;
  }
  artistRateLimitUntil = 0;

  if (debouncedSearch && typeof debouncedSearch.cancel === "function") {
    debouncedSearch.cancel();
  }
  if (debouncedCitySearch && typeof debouncedCitySearch.cancel === "function") {
    debouncedCitySearch.cancel();
  }
  if (
    debouncedArtistSearch &&
    typeof debouncedArtistSearch.cancel === "function"
  ) {
    debouncedArtistSearch.cancel();
  }
  if (debouncedFlagSearch && typeof debouncedFlagSearch.cancel === "function") {
    debouncedFlagSearch.cancel();
  }
  debouncedSearch = null;
  debouncedCitySearch = null;
  debouncedArtistSearch = null;
  debouncedFlagSearch = null;

  disposeScope(cleanups);
  disposeScope(formScope);
  disposeScope(cityScope);
  disposeScope(artistScope);
  disposeScope(artistChipScope);
  disposeScope(categoryScope);
  cleanups = [];
  formScope = [];
  cityScope = [];
  artistScope = [];
  artistChipScope = [];
  categoryScope = [];
  categoryRows = new Map();

  clearNode(els.list);
  clearNode(els.experienceFields);
  clearNode(els.categoryList);
  clearNode(els.flags);
  atlasSignature = "";
  flagQuery = "";
  flagFilter = "all";

  // The map is destroyed: it leaves no residual state and the next
  // mount starts from scratch (REQ-E17, NFR-E02).
  mapController?.destroy();
  mapController = null;
  clearNode(els.map);

  if (els.empty) els.empty.hidden = true;
  if (els.count) els.count.textContent = MESSAGES.countMany.replace("{count}", "0");
  setMessage(els.error, "");
  setMessage(els.status, "");
  setMessage(els.experienceError, "");
  setMessage(els.categoryError, "");

  experiences = [];
  categories = [];
  filters = createDefaultFilters();
  sortKey = DEFAULT_SORT_KEY;
  // A stale query must never reappear on the next mount.
  if (els.search) els.search.value = "";
  editingExperienceId = null;
  originalExperience = null;
  draft = createDraft();
  manualCityVisible = false;

  // The artist search does not leave a loading state behind (UI-EFX-01).
  artistSearchState = { phase: "idle" };
  lastArtistQuery = "";

  // The roulette starts clean on the next mount: no pending spin and
  // no stale result (UI-E09).
  rouletteCurrent = null;
  rouletteToken += 1;
  cancelRouletteSpin();
  clearRouletteResult();
  setMessage(els.rouletteEmpty, "");
  setMessage(els.rouletteError, "");

  // The guard tokens invalidate the pending answers of the unmounted
  // view: they never paint over the next mount.
  viewToken += 1;
  cityToken += 1;
  artistToken += 1;
  flagToken += 1;

  closeDialog(els.experienceDialog);
  closeDialog(els.categoryDialog);
  closeDialog(els.countryDialog);
  closeDialog(els.rouletteDialog);

  // The profile of an artist is removed with the section: its dialog
  // and its listeners never survive the unmount (REQ-UI-03).
  artistProfileToken += 1;
  removeArtistProfileDialog();
}