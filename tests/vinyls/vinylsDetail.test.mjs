// =============================================================
// T-V09 (issue #176) — QA de la ficha `<dialog id="vinyl-detail">
// de `js/vinyls/vinylsView.js`: AC-V04, AC-V11, AC-V12, AC-V13,
// AC-V15, AC-V16, AC-V17, AC-V18, AC-V32, AC-V34 y AC-V35.
//
// `vinylsView.js` importa el repositorio (Firebase), así que no se
// puede cargar tal cual en Node. Sigue el patrón de
// `tests/series/t-s06-series-view.test.mjs` y
// `tests/games/gamesView.test.mjs`: se extraen del fuente (solo
// lectura) las funciones/constantes del diálogo y se ejecutan con
// `new Function` sobre un DOM falso (sin jsdom, sin red, sin tocar
// ficheros de producción). Los parsers reales de ALG-V04 y los mapas
// de `js/vinyls/vinylsState.js` se importan tal cual.
//
// La parte Firestore de AC-V11/AC-V15/AC-V32 (regla idempotente de
// `acquiredAt`, escrituras inmediatas y caché `metadataCachedAt`) ya
// la cubre `tests/vinyls/vinylsRepository.test.mjs`; aquí se cubre el
// lado de la vista: qué llamada hace la ficha y con qué argumentos.
// AC-V34/AC-V35 se ejercitan de verdad sobre el DOM falso (foco,
// evento `cancel` de ESC, aviso «Cambios sin guardar»).
//
// T-V10 (issue #177) añade el bloque «Notas del Vinilo»: la sandbox
// extrae también sus helpers (FN_NAMES/CONST_NAMES) y sus dobles de
// repositorio (`loadNotes`/`addNote`/`toggleNotePin`/`deleteNote`),
// con checks focales de AC-V20, AC-V21, AC-V22 y AC-V39.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CONDITION_LABELS,
  NOTE_CATEGORY_LABELS,
  OWNERSHIP_LABELS,
  VINYL_FORMAT_LABELS,
  addTracksFromText,
  parsePrice,
  parseReleaseYear,
  parseRpm,
  parseUserRating,
} from "../../js/vinyls/vinylsState.js";

// T-CX-16 (issue #322) — la vista valida la URL de la carátula con
// `validateCoverUrl`/`resolveCoverUrl` (js/ui/urlCover.js). El sandbox
// extrae funciones con `new Function` y una lista fija de externos: si
// no se inyectan, las funciones extraídas lanzan ReferenceError.
import { resolveCoverUrl, validateCoverUrl } from "../../js/ui/urlCover.js";

// Literales del bloque de notas: `vinylsView.js` no los exporta, pero
// el DOM falso del sandbox necesita los mismos valores (T-V10).
const NOTES_FILTER_ALL = "all";
const NOTES_FILTER_PINNED = "pinned";
const NOTES_DEFAULT_CATEGORY = "listening";

const viewSrc = readFileSync(
  new URL("../../js/vinyls/vinylsView.js", import.meta.url),
  "utf8"
);
const htmlSrc = readFileSync(
  new URL("../../index.html", import.meta.url),
  "utf8"
);

/* ------------------------------------------------------------------ */
/* Extractores del fuente (solo lectura)                                */
/* ------------------------------------------------------------------ */

function extractFunction(name) {
  let start = viewSrc.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `función ausente en vinylsView.js: ${name}`);
  // Conserva el prefijo `async` de las funciones asíncronas.
  if (viewSrc.slice(start - 6, start) === "async ") start -= 6;
  const end = viewSrc.indexOf("\n}", start);
  assert.notEqual(end, -1, `función sin cerrar: ${name}`);
  return viewSrc.slice(start, end + 2);
}

function extractConst(name) {
  const start = viewSrc.indexOf(`const ${name} =`);
  assert.notEqual(start, -1, `constante ausente en vinylsView.js: ${name}`);
  const end = viewSrc.indexOf(";", start);
  assert.notEqual(end, -1, `constante sin cerrar: ${name}`);
  return viewSrc.slice(start, end + 1);
}

const FN_NAMES = [
  "isPlainObject",
  "trimmedText",
  "splitList",
  "controlValue",
  "setText",
  "setVisible",
  "setMessage",
  "formatDecimalEs",
  "todayLocalDate",
  "labelOf",
  "setControlValue",
  "rpmLabel",
  "clearNode",
  "createTextElement",
  "findRole",
  "favoriteLabelElement",
  "applyFavoriteState",
  "fillSelect",
  "on",
  "createDetailState",
  "ensureDetailMessageNodes",
  "showDetailError",
  "showDetailNotice",
  // T-CX-10 (issue #316) — botón «Añadir a biblioteca» de la ficha
  // (UI-CX02) y sus avisos migrados al toast compartido (UI-CX03).
  "catalogReleaseOf",
  "ensureDetailAddButton",
  "updateDetailAddButton",
  "handleDetailAdd",
  "renderDetailSkeleton",
  "renderDetailErrorState",
  "renderDetailMetadata",
  "renderDetailCollections",
  "applyDetailFavorite",
  "renderDetailTracking",
  "detailBaselineSnapshot",
  "captureDetailBaseline",
  "updateDetailBaselineField",
  "markDetailDirty",
  "clearDetailDirty",
  "setDetailTrackingEnabled",
  "openDetailDialog",
  "restoreDetailFocus",
  "focusDetail",
  "closeDetailDialog",
  "requestCloseDetail",
  "openDetail",
  "handleDetailStatusChange",
  "handleDetailFavoriteToggle",
  "handleDetailConditionChange",
  "handleDetailCollectionChange",
  "handleDetailSave",
  "handleDetailRefresh",
  "setupDetail",
  // T-V10 — bloque «Notas del Vinilo»: cierre transitivo de
  // openDetail / closeDetailDialog / setupDetail.
  "disposeScope",
  "uniquifyIds",
  "createNotesState",
  "formatNoteCount",
  "noteCategory",
  "noteIsPinned",
  "noteIdOf",
  "noteCreatedMillis",
  "sortNotes",
  "filterNotes",
  "disposeNoteScope",
  "ensureNotesRetryButton",
  "setNoteRetryBusy",
  "setNoteFormEnabled",
  "setNoteSubmitEnabled",
  "setNoteRowEnabled",
  "createNoteRow",
  "renderNotes",
  "resetNotes",
  "resetNotesFilter",
  "loadDetailNotes",
  "handleNotesFilterChange",
  "handleNotesRetry",
  "setNoteError",
  "noteErrorMessage",
  "noteFormCategory",
  "resetNoteForm",
  "createdNoteId",
  "handleNoteSubmit",
  "handleNotePinToggle",
  "handleNoteDelete",
  // T-V11 — bloque «Tracklist» (UI-V09, ALG-V13): cierre transitivo de
  // openDetail / closeDetailDialog / setupDetail y del editor.
  "createTracklistState",
  "formatTrackCount",
  "trackIsFavorite",
  "normalizeTrackEntries",
  "disposeTracklistScope",
  "createTrackRow",
  "renderTracklist",
  "resetTracklist",
  "setTrackFavorite",
  "handleTrackFavoriteToggle",
  "handleTracklistEdit",
  "handleDetailEdit",
  "openManualEditor",
  "resetManualForm",
  "fillEditorFields",
  // T-V12 — «Mis Estanterías» (UI-V10, ALG-V09) y el editor
  // `<dialog id="vinyl-edit">` (UI-V11, ALG-V13).
  "byId",
  "cloneTemplate",
  "resolveRepositoryFunction",
  "createEditorState",
  "createCollectionsState",
  "resetEditorState",
  "renderEditableTracks",
  "createTrackEditRow",
  "showCoverPreview",
  "revokeCoverPreviewUrl",
  "toEditorTrack",
  "readEditableRows",
  "readEditableTracks",
  "handleTracksApply",
  "handleTracksAdd",
  "handleEditTracksClick",
  "isImageFile",
  "handleCoverFileChange",
  "buildManualPayload",
  "handleManualSubmit",
  "repositoryMessage",
  "collectionNameKey",
  "collectionIdOf",
  "findCollectionByName",
  "collectionVinylCount",
  "createCollectionItem",
  "renderCollections",
  "renderCollectionDeleteState",
  "ensureCollectionsCancelButton",
  "ensureCollectionsMessageNodes",
  "showCollectionsStatus",
  "showCollectionsError",
  "setCollectionFormMode",
  "resetCollectionForm",
  "focusCollectionsName",
  "handleCollectionsSubmit",
  "handleCollectionRename",
  "handleCollectionCancel",
  "handleCollectionOpen",
  "focusCollectionAction",
  "deleteCollectionById",
  "handleCollectionDelete",
  "handleCollectionDeleteCancel",
  "handleCollectionsClick",
  "handleCollectionsKeydown",
  "setupCollections",
  "shelfFilterOptions",
  "handleShelves",
  "handleShelvesError",
  "loadShelves",
  "refreshCollections",
  "activateTab",
  "tabElements",
  "renderCollection",
];

/**
 * The names never repeat: a duplicate would extract the same source
 * twice and would expose the same function twice in the sandbox.
 */
const FN_NAMES_UNIQUE = Array.from(new Set(FN_NAMES));

const CONST_NAMES = [
  "EMPTY_VALUE",
  "DETAIL_LOADING_TITLE",
  "DETAIL_CATALOG_LINK_DISCOGS",
  "DETAIL_CATALOG_LINK_MUSICBRAINZ",
  "DETAIL_FAVORITE_LABEL",
  "DETAIL_UNFAVORITE_LABEL",
  "DETAIL_DISCARD_CONFIRM_MESSAGE",
  "DETAIL_DIRTY_MESSAGE",
  "DETAIL_SAVE_SUCCESS_MESSAGE",
  "DETAIL_REFRESH_SUCCESS_MESSAGE",
  "DETAIL_REFRESH_EMPTY_MESSAGE",
  "DETAIL_DISCARD_MESSAGE",
  "DETAIL_WRITE_ERROR_MESSAGE",
  "DETAIL_LOAD_ERROR_MESSAGE",
  "DETAIL_REFRESH_ERROR_MESSAGE",
  "DETAIL_NOT_IN_COLLECTION_MESSAGE",
  // T-CX-10 — etiqueta del botón «Añadir a biblioteca».
  "DETAIL_ADD_LABEL",
  "DETAIL_NO_COLLECTIONS_MESSAGE",
  "DETAIL_PRICE_ERROR_MESSAGE",
  "DETAIL_RATING_ERROR_MESSAGE",
  "REPOSITORY_UNAVAILABLE_MESSAGE",
  "FAVORITE_LABEL",
  "UNFAVORITE_LABEL",
  "CONDITION_OPTIONS",
  // T-V10 — textos y valores del bloque de notas.
  "NOTES_FILTER_ALL",
  "NOTES_FILTER_PINNED",
  "NOTES_DEFAULT_CATEGORY",
  "NOTE_CONTENT_ERROR_MESSAGE",
  "NOTES_LOAD_ERROR_MESSAGE",
  "NOTES_EMPTY_MESSAGE",
  "NOTES_FILTER_EMPTY_MESSAGE",
  "NOTE_WRITE_ERROR_MESSAGE",
  "NOTE_DELETE_ERROR_MESSAGE",
  "NOTES_UNAVAILABLE_MESSAGE",
  "NOTES_RETRY_LABEL",
  // T-V11 — textos del bloque «Tracklist».
  "TRACKLIST_EMPTY_MESSAGE",
  "TRACKLIST_EMPTY_CATALOG_MESSAGE",
  "TRACKLIST_WRITE_ERROR_MESSAGE",
  "TRACKLIST_UNAVAILABLE_MESSAGE",
  "TRACK_FAVORITE_LABEL",
  "TRACK_UNFAVORITE_LABEL",
  // T-V12 — textos de «Mis Estanterías» (UI-V10).
  "COLLECTION_NAME_REQUIRED_MESSAGE",
  "COLLECTION_DUPLICATE_NAME_MESSAGE",
  "COLLECTION_CREATED_MESSAGE",
  "COLLECTION_UPDATED_MESSAGE",
  "COLLECTION_DELETED_MESSAGE",
  "COLLECTION_SAVE_ERROR_MESSAGE",
  "COLLECTION_DELETE_ERROR_MESSAGE",
  "COLLECTION_LOAD_ERROR_MESSAGE",
  "COLLECTION_DELETE_LABEL",
  "COLLECTION_DELETE_CONFIRM_LABEL",
  "COLLECTION_CANCEL_LABEL",
  "COLLECTION_FORM_CREATE_TITLE",
  "COLLECTION_FORM_EDIT_TITLE",
  "COLLECTION_SUBMIT_CREATE_LABEL",
  "COLLECTION_SUBMIT_EDIT_LABEL",
  "COLLECTION_EDITING_MESSAGE",
  "COLLECTION_DELETE_ASK_MESSAGE",
  // T-V12 — textos del editor (UI-V11).
  "EDIT_COVER_INVALID_MESSAGE",
  "EDIT_COVER_TOO_LARGE_MESSAGE",
  "EDIT_TRACKS_EMPTY_MESSAGE",
  "EDIT_TRACKS_ADDED_MESSAGE",
  "MANUAL_ARTIST_ERROR_MESSAGE",
  "MANUAL_TITLE_ERROR_MESSAGE",
  "MANUAL_ERROR_MESSAGE",
  // T-V12 — contrato del repositorio y filtros.
  "addManual",
  "updateVinyl",
  "createCollection",
  "updateCollection",
  "renameCollection",
  "deleteCollection",
  "listCollections",
  "ALL_FILTERS_VALUE",
  "ALL_FILTERS_LABEL",
  "DEFAULT_SORT_KEY",
  "DEFAULT_COLLECTION_FILTERS",
  "TABS",
  "SHELVES_ERROR_MESSAGE",
];

/* ------------------------------------------------------------------ */
/* DOM falso mínimo                                                     */
/* ------------------------------------------------------------------ */

/** Log de foco compartido; lo vacía cada sandbox. */
let FOCUS_LOG = [];

function makeEvent(target) {
  return {
    target,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

function findByRole(root, role) {
  for (const child of root.children || []) {
    if (
      typeof child.getAttribute === "function" &&
      child.getAttribute("data-vinyl-role") === role
    ) {
      return child;
    }
    const found = findByRole(child, role);
    if (found) return found;
  }
  return null;
}

function makeNode(tag = "div", extra = {}) {
  const listeners = Object.create(null);
  return {
    tagName: String(tag).toUpperCase(),
    nodeType: 1,
    textContent: "",
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    className: "",
    id: "",
    type: "",
    attrs: Object.create(null),
    children: [],
    parentNode: null,
    listeners,
    setAttribute(key, value) {
      this.attrs[key] = String(value);
    },
    getAttribute(key) {
      return key in this.attrs ? this.attrs[key] : null;
    },
    removeAttribute(key) {
      delete this.attrs[key];
    },
    addEventListener(type, handler) {
      (listeners[type] || (listeners[type] = [])).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners[type];
      if (!list) return;
      const index = list.indexOf(handler);
      if (index !== -1) list.splice(index, 1);
    },
    dispatch(type, event) {
      const ev = event || makeEvent(this);
      for (const handler of [...(listeners[type] || [])]) handler(ev);
      return ev;
    },
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child);
      child.parentNode = null;
      return child;
    },
    insertBefore(child, reference) {
      const index = reference == null ? -1 : this.children.indexOf(reference);
      if (index === -1) this.children.push(child);
      else this.children.splice(index, 0, child);
      child.parentNode = this;
      return child;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    focus() {
      FOCUS_LOG.push(this);
    },
    get firstChild() {
      return this.children[0] || null;
    },
    get nextSibling() {
      if (!this.parentNode) return null;
      const index = this.parentNode.children.indexOf(this);
      return index === -1 ? null : this.parentNode.children[index + 1] || null;
    },
    get options() {
      return this.children;
    },
    ...extra,
  };
}

function makeDialog() {
  const node = makeNode("dialog");
  node.open = false;
  node.body = makeNode("div");
  node.appendChild(node.body);
  node.showModal = function () {
    this.open = true;
  };
  node.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatch("close");
  };
  // ESC del navegador: dispara `cancel`; si no se cancela, cierra.
  node.pressEscape = function () {
    const event = makeEvent(this);
    this.dispatch("cancel", event);
    if (!event.defaultPrevented && this.open) this.close();
    return event;
  };
  node.querySelector = function (selector) {
    const role = /^\[data-vinyl-role="([^"]+)"\]$/.exec(selector);
    if (role) return findByRole(this, role[1]);
    if (selector === ".vinyl-detail__body") return this.body;
    return null;
  };
  return node;
}

const fakeDocument = {
  createElement: (tag) => makeNode(tag),
  // T-V12: `byId`/`cloneTemplate` no encuentran ninguna plantilla en el
  // sandbox, así que las filas se pintan vacías.
  getElementById: () => null,
};

/**
 * Doble de `<template id="vinyl-track-row-template">` (UI-V09): cada
 * `cloneNode` devuelve una fila nueva con sus cuatro papeles
 * (`position`, `title`, `duration` y `favorite`), de modo que la vista
 * puede pintar filas dentro del sandbox.
 * @returns {object}
 */
function makeTrackTemplate() {
  const build = () => {
    const row = makeNode("li");
    row.id = "vinyl-track-row";
    row.setAttribute("data-vinyl-role", "track");

    const parts = [];
    for (const [role, tag, id] of [
      ["position", "span", "track-row-position"],
      ["title", "span", "track-row-title"],
      ["duration", "span", "track-row-duration"],
      ["favorite", "button", "track-row-favorite"],
    ]) {
      const child = makeNode(tag);
      child.id = id;
      child.setAttribute("data-vinyl-role", role);
      row.appendChild(child);
      parts.push(child);
    }

    // `findRole` busca por el atributo `data-vinyl-role`.
    row.querySelector = (selector) => {
      const match = /^\[data-vinyl-role="([^"]+)"\]$/.exec(selector);
      if (!match) return null;
      return findByRole(row, match[1]);
    };
    // `uniquifyIds` renombra los ids de la fila clonada.
    row.querySelectorAll = (selector) => (selector === "[id]" ? parts : []);
    row.cloneNode = () => build();

    return row;
  };

  const template = makeNode("template");
  template.content = { firstElementChild: build() };
  return template;
}

/* ------------------------------------------------------------------ */
/* Fixtures y sandbox                                                   */
/* ------------------------------------------------------------------ */

function vinylFixture(overrides = {}) {
  return {
    id: "v1",
    artist: "Pink Floyd",
    title: "Wish You Were Here",
    releaseYear: 1975,
    label: "Harvest",
    catalogNumber: "PCS 7018",
    vinylFormat: "LP",
    rpm: 33,
    country: "GB",
    barcode: "0190295944527",
    genres: ["Rock", "Prog Rock"],
    coverUrl: "https://img.example/wish.jpg",
    catalogUrl: "https://www.discogs.com/release/7018",
    discogsReleaseId: "7018",
    mbid: null,
    ownershipStatus: "wishlist",
    acquiredAt: null,
    purchasePrice: null,
    currency: "EUR",
    estimatedValue: null,
    userRating: null,
    userReview: null,
    tags: [],
    conditionMedia: "",
    conditionSleeve: "",
    isFavorite: false,
    collectionIds: [],
    tracklist: [
      { position: "A1", title: "Shine On You Crazy Diamond", duration: "13:30" },
    ],
    ...overrides,
  };
}

/** Fecha local de hoy en `YYYY-MM-DD` (misma regla que la vista). */
function todayLocalIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

const EL_TAGS = {
  detailCover: "img",
  detailArtist: "p",
  detailTitle: "h2",
  detailYear: "span",
  detailLabel: "p",
  detailFormat: "span",
  detailCountry: "span",
  detailBarcode: "p",
  detailGenres: "p",
  detailCatalogLink: "a",
  detailStatus: "select",
  detailFavorite: "button",
  detailConditionMedia: "select",
  detailConditionSleeve: "select",
  detailAcquired: "input",
  detailPrice: "input",
  detailCurrency: "select",
  detailEstimated: "input",
  detailUserRating: "input",
  detailReview: "textarea",
  detailTags: "input",
  detailCollections: "div",
  detailSave: "button",
  detailRefresh: "button",
  detailEdit: "button",
  detailDelete: "button",
  detailClose: "button",
  detailDirtyWarning: "p",
  // T-V10 — bloque «Notas del Vinilo» (UI-V07, UI-V08).
  detailNotes: "section",
  detailNotesCount: "span",
  detailNotesFilter: "select",
  detailNotesError: "p",
  detailNotesEmpty: "p",
  detailNotesFilterEmpty: "p",
  detailNotesList: "div",
  noteForm: "form",
  noteCategory: "select",
  noteTrackRef: "input",
  noteContent: "textarea",
  noteSubmit: "button",
  noteError: "p",
  // T-V11 — bloque «Tracklist» (UI-V09).
  detailTracklist: "section",
  detailTracklistCount: "p",
  detailTracklistEmpty: "p",
  detailTracklistList: "ul",
  detailTracklistEdit: "button",
  trackTemplate: "template",
  // T-V12 — «Mis Estanterías» (UI-V10).
  collectionsForm: "form",
  collectionsName: "input",
  collectionsDescription: "textarea",
  collectionsSubmit: "button",
  collectionsList: "ul",
  collectionsEmpty: "p",
  collectionsError: "p",
  collectionsStatus: "p",
  // T-V12 — editor `<dialog id="vinyl-edit">` (UI-V11).
  editArtist: "input",
  editTitle: "input",
  editError: "p",
  editCoverError: "p",
  editCoverPreview: "img",
  editCoverFile: "input",
  editCoverUrl: "input",
  editTracksText: "textarea",
  editTracksList: "ul",
};

/**
 * Monta el diálogo de la ficha con un DOM falso y dobles del
 * repositorio. `options.detailResult` es lo que devuelve
 * `ensureDetailCached` (por defecto un vinilo ya cacheado).
 */
function buildSandbox(options = {}) {
  FOCUS_LOG = [];
  const log = FOCUS_LOG;

  const els = {};
  for (const [key, tag] of Object.entries(EL_TAGS)) els[key] = makeNode(tag);
  els.detailDialog = makeDialog();
  // La plantilla real de la pista (UI-V09) con `cloneNode`, para que
  // `createTrackRow` pueda pintar filas en el sandbox.
  els.trackTemplate = makeTrackTemplate();
  if (options.omitDetailStatus) els.detailStatus = null;

  // El filtro real es un <select> con «Todas»/«Fijadas» y las
  // categorías: `setControlValue` solo conserva valores con opción.
  for (const value of [
    NOTES_FILTER_ALL,
    NOTES_FILTER_PINNED,
    ...Object.keys(NOTE_CATEGORY_LABELS),
  ]) {
    const option = makeNode("option");
    option.value = value;
    option.textContent =
      NOTE_CATEGORY_LABELS[value] ||
      (value === NOTES_FILTER_PINNED ? "Fijadas" : "Todas");
    els.detailNotesFilter.appendChild(option);
  }
  for (const value of Object.keys(NOTE_CATEGORY_LABELS)) {
    const option = makeNode("option");
    option.value = value;
    option.textContent = NOTE_CATEGORY_LABELS[value];
    els.noteCategory.appendChild(option);
  }
  els.detailNotesFilter.value = NOTES_FILTER_ALL;
  els.noteCategory.value = NOTES_DEFAULT_CATEGORY;

  const trigger = makeNode("button");
  const confirmState = { answer: options.confirmAnswer === true, messages: [] };

  const calls = {
    setOwnershipStatus: [],
    setFavorite: [],
    setConditionMedia: [],
    setConditionSleeve: [],
    toggleVinylCollection: [],
    updatePersonal: [],
    ensureDetailCached: [],
    getVinyl: [],
    loadNotes: [],
    addNote: [],
    toggleNotePin: [],
    deleteNote: [],
    toggleTrackFavorite: [],
    // T-CX-10: los avisos migrados de `showDetailNotice` al toast.
    showToast: [],
  };

  const detailResult =
    options.detailResult !== undefined
      ? options.detailResult
      : { vinyl: vinylFixture(), fromCache: true, refreshed: true };

  const stubs = {
    setOwnershipStatus: async (id, status) => {
      calls.setOwnershipStatus.push([id, status]);
    },
    setFavorite: async (id, value) => {
      calls.setFavorite.push([id, value]);
    },
    setConditionMedia: async (id, value) => {
      calls.setConditionMedia.push([id, value]);
    },
    setConditionSleeve: async (id, value) => {
      calls.setConditionSleeve.push([id, value]);
    },
    toggleVinylCollection: async (id, collectionId) => {
      calls.toggleVinylCollection.push([id, collectionId]);
    },
    updatePersonal: async (id, fields) => {
      calls.updatePersonal.push([id, fields]);
    },
    ensureDetailCached: async (id, opts) => {
      calls.ensureDetailCached.push([id, opts]);
      if (options.ensureDetail) return options.ensureDetail(id, opts);
      return detailResult;
    },
    getVinyl: async (id) => {
      calls.getVinyl.push([id]);
      return options.getVinylResult !== undefined ? options.getVinylResult : null;
    },
    // Bloque de notas (T-V10): dobles del repositorio.
    loadNotes: async (vinylId) => {
      calls.loadNotes.push([vinylId]);
      if (options.loadNotes) return options.loadNotes(vinylId);
      return options.loadNotesResult !== undefined ? options.loadNotesResult : [];
    },
    addNote: async (vinylId, payload) => {
      calls.addNote.push([vinylId, payload]);
      if (options.addNote) return options.addNote(vinylId, payload);
      return options.addNoteResult !== undefined
        ? options.addNoteResult
        : "note-new";
    },
    toggleNotePin: async (vinylId, noteId) => {
      calls.toggleNotePin.push([vinylId, noteId]);
      if (options.toggleNotePin) return options.toggleNotePin(vinylId, noteId);
      return options.toggleNotePinResult !== undefined
        ? options.toggleNotePinResult
        : { isPinned: true };
    },
    deleteNote: async (vinylId, noteId) => {
      calls.deleteNote.push([vinylId, noteId]);
      if (options.deleteNote) return options.deleteNote(vinylId, noteId);
      return undefined;
    },
    // Bloque «Tracklist» (T-V11): doble del repositorio.
    toggleTrackFavorite: async (vinylId, index, isFavorite) => {
      calls.toggleTrackFavorite.push([vinylId, index, isFavorite]);
      if (options.toggleTrackFavorite) {
        return options.toggleTrackFavorite(vinylId, index, isFavorite);
      }
      return options.toggleTrackFavoriteResult !== undefined
        ? options.toggleTrackFavoriteResult
        : { vinylId, index, isFavoriteTrack: isFavorite };
    },
    ...options.stubs,
  };

  const body = [
    ...CONST_NAMES.map(extractConst),
    ...FN_NAMES_UNIQUE.map(extractFunction),
    "let detail = createDetailState();",
    "let detailTrigger = null;",
    "let detailLoadToken = 0;",
    // T-CX-10 — estado del botón «Añadir a biblioteca» (mismos
    // nombres que en la vista).
    "let detailAddItem = null;",
    "let detailAddMounted = false;",
    "let detailAddCreated = false;",
    "let catalogItems = new Map();",
    // Estado del bloque de notas (mismos nombres que en la vista).
    "let notesState = createNotesState();",
    "let notesToken = 0;",
    "let notesScope = [];",
    "let noteButtons = new Map();",
    "let notesBusy = new Set();",
    "let notesRetryBusy = false;",
    // Estado del bloque «Tracklist» (mismos nombres que en la vista).
    "let tracklistState = createTracklistState();",
    "let tracklistScope = [];",
    "let trackBusy = new Set();",
    "let editingVinylId = \"\";",
    // T-V12 — estado de «Mis Estanterías» y del editor.
    "let collectionsState = createCollectionsState();",
    "let editorState = createEditorState();",
    "let editorToken = 0;",
    "let cardCounter = 0;",
    "let activeTab = \"catalog\";",
    "let library = [];",
    "let shelvesToken = 0;",
    "let collectionFilters = { ...DEFAULT_COLLECTION_FILTERS };",
    "let cleanups = [];",
    "return {",
    "  getDetail: () => detail,",
    "  setDetailState: (patch) => { detail = { ...createDetailState(), ...patch }; },",
    "  getTrigger: () => detailTrigger,",
    "  getCleanups: () => cleanups,",
    "  getNotesState: () => notesState,",
    "  getTracklistState: () => tracklistState,",
    "  getTrackBusy: () => trackBusy,",
    "  getEditingVinylId: () => editingVinylId,",
    "  getCollectionsState: () => collectionsState,",
    "  getEditorState: () => editorState,",
    "  getCollectionFilters: () => collectionFilters,",
    "  setCollectionFilters: (patch) => { collectionFilters = { ...collectionFilters, ...patch }; },",
    "  setLibrary: (list) => { library = list; },",
    `  fns: { ${FN_NAMES_UNIQUE.join(", ")} },`,
    "};",
  ].join("\n");

  const factory = new Function(
    "els",
    "shelves",
    "document",
    "vinylsRepository",
    "setOwnershipStatus",
    "setFavorite",
    "setConditionMedia",
    "setConditionSleeve",
    "updatePersonal",
    "ensureDetailCached",
    "getVinyl",
    "toggleVinylCollection",
    "loadNotes",
    "addNote",
    "toggleNotePin",
    "deleteNote",
    "toggleTrackFavorite",
    "parsePrice",
    "parseUserRating",
    "VINYL_FORMAT_LABELS",
    "OWNERSHIP_LABELS",
    "CONDITION_LABELS",
    "NOTE_CATEGORY_LABELS",
    "confirmAction",
    "addTracksFromText",
    "attachCoverDataUrl",
    "parseReleaseYear",
    "parseRpm",
    "showToast",
    "validateCoverUrl",
    "resolveCoverUrl",
    body
  );

  const api = factory(
    els,
    options.shelves || [],
    fakeDocument,
    options.vinylsRepository || {},
    stubs.setOwnershipStatus,
    stubs.setFavorite,
    stubs.setConditionMedia,
    stubs.setConditionSleeve,
    stubs.updatePersonal,
    stubs.ensureDetailCached,
    stubs.getVinyl,
    stubs.toggleVinylCollection,
    stubs.loadNotes,
    stubs.addNote,
    stubs.toggleNotePin,
    stubs.deleteNote,
    stubs.toggleTrackFavorite,
    parsePrice,
    parseUserRating,
    VINYL_FORMAT_LABELS,
    OWNERSHIP_LABELS,
    CONDITION_LABELS,
    NOTE_CATEGORY_LABELS,
    (message) => {
      confirmState.messages.push(message);
      return confirmState.answer;
    },
    addTracksFromText,
    options.attachCoverDataUrl ||
      (async () => null),
    parseReleaseYear,
    parseRpm,
    // T-CX-10: doble grabador del toast compartido (UI-CX03).
    (o) => calls.showToast.push(o),
    // T-CX-16: helpers reales de URL de carátula (js/ui/urlCover.js).
    validateCoverUrl,
    resolveCoverUrl
  );

  return {
    els,
    calls,
    trigger,
    dialog: els.detailDialog,
    focusLog: log,
    setConfirmAnswer(value) {
      confirmState.answer = value;
    },
    confirmMessages: confirmState.messages,
    ...api,
  };
}

/** Abre la ficha del vinilo cacheado por defecto. */
async function openDetail(sandbox, vinylId = "v1") {
  await sandbox.fns.openDetail(vinylId, null, sandbox.trigger);
  return sandbox;
}

/* ------------------------------------------------------------------ */
/* AC-V04 — metadatos completos, bloques ocultos y tolerancia a 404     */
/* ------------------------------------------------------------------ */

test("AC-V04 · la ficha pinta artista, título, año, sello/catno, formato+rpm, país, código, géneros, portada y enlace", () => {
  const sb = buildSandbox();
  sb.fns.renderDetailMetadata(vinylFixture());

  const e = sb.els;
  assert.equal(e.detailTitle.textContent, "Wish You Were Here");
  assert.equal(e.detailArtist.textContent, "Pink Floyd");
  assert.equal(e.detailYear.textContent, "1975");
  assert.equal(e.detailLabel.textContent, "Sello: Harvest · Cat. nº: PCS 7018");
  assert.equal(e.detailLabel.hidden, false);
  assert.equal(e.detailFormat.textContent, "LP · 33⅓ rpm");
  assert.equal(e.detailFormat.hidden, false);
  assert.equal(e.detailCountry.textContent, "GB");
  assert.equal(e.detailBarcode.textContent, "Código de barras: 0190295944527");
  assert.equal(e.detailGenres.textContent, "Rock, Prog Rock");
  assert.equal(e.detailCover.getAttribute("src"), vinylFixture().coverUrl);
  assert.equal(e.detailCover.hidden, false);
  assert.equal(e.detailCover.getAttribute("data-missing"), null);

  // Enlace de catálogo: Discogs con id propio, MusicBrainz con mbid.
  assert.equal(e.detailCatalogLink.hidden, false);
  assert.equal(
    e.detailCatalogLink.getAttribute("href"),
    "https://www.discogs.com/release/7018"
  );
  assert.equal(e.detailCatalogLink.textContent, "Ver en Discogs");

  sb.fns.renderDetailMetadata(
    vinylFixture({ discogsReleaseId: null, mbid: "mbid-wish" })
  );
  assert.equal(e.detailCatalogLink.textContent, "Ver en MusicBrainz");

  // El bloque del tracklist existe en la ficha (filas, T-V11).
  assert.ok(htmlSrc.includes('id="vinyl-detail-tracklist-list"'));
});

test("AC-V04 · un vinilo manual sin sello ni tracklist oculta esos bloques y nunca pinta null/undefined", () => {
  const sb = buildSandbox();
  const e = sb.els;
  sb.fns.renderDetailMetadata(
    vinylFixture({
      artist: "",
      title: "",
      releaseYear: null,
      label: null,
      catalogNumber: null,
      vinylFormat: null,
      rpm: null,
      country: null,
      barcode: null,
      genres: [],
      coverUrl: null,
      catalogUrl: null,
      discogsReleaseId: null,
      tracklist: [],
    })
  );

  assert.equal(e.detailTitle.textContent, "—");
  assert.equal(e.detailLabel.hidden, true);
  assert.equal(e.detailFormat.hidden, true);
  assert.equal(e.detailCountry.hidden, true);
  assert.equal(e.detailBarcode.hidden, true);
  assert.equal(e.detailGenres.hidden, true);
  assert.equal(e.detailCatalogLink.hidden, true);
  assert.equal(e.detailCatalogLink.getAttribute("href"), null);
  assert.equal(e.detailCover.getAttribute("data-missing"), "true");
  assert.equal(e.detailCover.hidden, true);

  const painted = [
    e.detailTitle,
    e.detailArtist,
    e.detailYear,
    e.detailLabel,
    e.detailFormat,
    e.detailCountry,
    e.detailBarcode,
    e.detailGenres,
  ]
    .map((node) => node.textContent)
    .join(" | ");
  assert.ok(!painted.includes("null"), `aparece «null»: ${painted}`);
  assert.ok(!painted.includes("undefined"), `aparece «undefined»: ${painted}`);
});

test("AC-V04 · un 404 en el detalle muestra el error en español y oculta los bloques de metadatos", async () => {
  const sb = buildSandbox({ detailResult: null });
  await openDetail(sb);

  const e = sb.els;
  assert.equal(
    e.detailError.textContent,
    "No se pudieron cargar los datos del vinilo."
  );
  assert.equal(e.detailError.hidden, false);
  assert.equal(e.detailError.getAttribute("role"), "alert");
  for (const key of [
    "detailLabel",
    "detailFormat",
    "detailCountry",
    "detailBarcode",
    "detailGenres",
    "detailCatalogLink",
    "detailCover",
  ]) {
    assert.equal(e[key].hidden, true, `${key} debe quedar oculto`);
  }
});

/* ------------------------------------------------------------------ */
/* AC-V11 — acquiredAt al pasar a owned (camino de la vista)            */
/* ------------------------------------------------------------------ */

test("AC-V11 · al pasar a owned la ficha fecha acquiredAt con hoy, sin ensuciar «Guardar»", async () => {
  const sb = buildSandbox({
    detailResult: {
      vinyl: vinylFixture({ ownershipStatus: "wishlist", acquiredAt: null }),
      fromCache: true,
      refreshed: true,
    },
  });
  await openDetail(sb);
  assert.equal(sb.els.detailAcquired.value, "");

  sb.els.detailStatus.value = "owned";
  await sb.fns.handleDetailStatusChange();

  const today = todayLocalIso();
  assert.deepEqual(
    sb.calls.setOwnershipStatus,
    [["v1", "owned"]],
    "escritura inmediata de estado"
  );
  assert.equal(sb.els.detailAcquired.value, today, "acquiredAt = hoy (local)");
  assert.equal(sb.getDetail().vinyl.acquiredAt, today);
  assert.equal(sb.calls.updatePersonal.length, 0, "sin «Guardar»");

  // La fecha ya está en la línea base: no es un cambio pendiente.
  sb.fns.markDetailDirty();
  assert.equal(sb.getDetail().dirty, false);
  assert.equal(sb.els.detailDirtyWarning.hidden, true);

  // Idempotente: repetir «owned» no cambia la fecha.
  await sb.fns.handleDetailStatusChange();
  assert.equal(sb.els.detailAcquired.value, today);

  // Salir de «owned» conserva la fecha (la vista nunca la borra).
  sb.els.detailStatus.value = "sold";
  await sb.fns.handleDetailStatusChange();
  assert.equal(sb.els.detailAcquired.value, today);
  assert.deepEqual(sb.calls.setOwnershipStatus, [
    ["v1", "owned"],
    ["v1", "owned"],
    ["v1", "sold"],
  ]);
  assert.equal(sb.calls.updatePersonal.length, 0);
});

/* ------------------------------------------------------------------ */
/* AC-V12 — precio con parsePrice (ALG-V04)                             */
/* ------------------------------------------------------------------ */

test("AC-V12 · «20,50» guarda 20,5; «-3» y «abc» dan el error es sin escribir; vacío guarda null sin error", async () => {
  const sb = buildSandbox();
  await openDetail(sb);
  const priceError = "Introduce un precio válido, mayor o igual a 0.";

  sb.els.detailPrice.value = "20,50";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 1);
  assert.equal(sb.calls.updatePersonal[0][1].purchasePrice, 20.5);
  assert.equal(sb.els.detailError.hidden, true);

  sb.els.detailPrice.value = "-3";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 1, "no escribe con precio inválido");
  assert.equal(sb.els.detailError.textContent, priceError);
  assert.equal(sb.els.detailError.hidden, false);

  sb.els.detailPrice.value = "abc";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 1);
  assert.equal(sb.els.detailError.textContent, priceError);

  sb.els.detailPrice.value = "";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 2);
  assert.equal(sb.calls.updatePersonal[1][1].purchasePrice, null);
  assert.equal(sb.els.detailError.hidden, true);
});

/* ------------------------------------------------------------------ */
/* AC-V13 — Goldmine M..P + «Sin especificar»                           */
/* ------------------------------------------------------------------ */

test("AC-V13 · los selectores Goldmine ofrecen «Sin especificar» + M..P en español y guardan tal cual", async () => {
  const sb = buildSandbox();
  sb.fns.setupDetail();
  await openDetail(sb);

  const expectedValues = ["", "M", "NM", "VG+", "VG", "G+", "G", "F", "P"];
  for (const key of ["detailConditionMedia", "detailConditionSleeve"]) {
    const select = sb.els[key];
    assert.deepEqual(
      select.options.map((option) => option.value),
      expectedValues,
      `${key}: orden Goldmine`
    );
    assert.deepEqual(
      select.options.map((option) => option.textContent),
      expectedValues.map((value) => CONDITION_LABELS[value]),
      `${key}: etiquetas Goldmine en español`
    );
    assert.equal(select.options[0].textContent, "Sin especificar");
  }
  assert.deepEqual(Object.keys(CONDITION_LABELS), expectedValues, "mapa de etiquetas");

  // El valor se guarda de inmediato, «""» incluido.
  sb.els.detailConditionMedia.value = "";
  await sb.fns.handleDetailConditionChange("media");
  assert.deepEqual(sb.calls.setConditionMedia, [["v1", ""]]);

  sb.els.detailConditionSleeve.value = "VG+";
  await sb.fns.handleDetailConditionChange("sleeve");
  assert.deepEqual(sb.calls.setConditionSleeve, [["v1", "VG+"]]);

  assert.equal(sb.calls.updatePersonal.length, 0, "sin «Guardar»");
});

/* ------------------------------------------------------------------ */
/* AC-V15 — escrituras inmediatas vs bloque «Guardar»                   */
/* ------------------------------------------------------------------ */

test("AC-V15 · estado/favorito/condición/estantería se escriben solos; el resto espera a «Guardar»", async () => {
  const sb = buildSandbox({ shelves: [{ id: "s1", name: "Favoritos" }] });
  sb.fns.setupDetail();
  await openDetail(sb);

  // Los listeners están cableados (setupDetail).
  assert.equal(sb.els.detailStatus.listeners.change.length, 1);
  assert.equal(sb.els.detailFavorite.listeners.click.length, 1);
  assert.equal(sb.els.detailConditionMedia.listeners.change.length, 1);
  assert.equal(sb.els.detailConditionSleeve.listeners.change.length, 1);
  assert.equal(sb.els.detailCollections.listeners.change.length, 1);
  assert.equal(sb.els.detailSave.listeners.click.length, 1);
  assert.equal(sb.els.detailPrice.listeners.input.length, 1);

  // Inmediatos: ninguno pasa por updatePersonal.
  sb.els.detailStatus.value = "owned";
  await sb.fns.handleDetailStatusChange();
  await sb.fns.handleDetailFavoriteToggle();
  sb.els.detailConditionSleeve.value = "NM";
  await sb.fns.handleDetailConditionChange("sleeve");
  const checkbox = makeNode("input");
  checkbox.type = "checkbox";
  checkbox.value = "s1";
  checkbox.checked = true;
  await sb.fns.handleDetailCollectionChange({ target: checkbox });

  assert.equal(sb.calls.setOwnershipStatus.length, 1);
  assert.equal(sb.calls.setFavorite.length, 1);
  assert.equal(sb.calls.setConditionSleeve.length, 1);
  assert.equal(sb.calls.toggleVinylCollection.length, 1);
  assert.equal(sb.calls.updatePersonal.length, 0, "los inmediatos no usan «Guardar»");
  assert.equal(sb.getDetail().dirty, false, "los inmediatos no ensucian la ficha");

  // El bloque «Guardar» marca cambios pendientes con input.
  sb.els.detailPrice.value = "12,34";
  sb.els.detailPrice.dispatch("input");
  assert.equal(sb.getDetail().dirty, true);
  assert.equal(sb.els.detailDirtyWarning.hidden, false);
  assert.equal(sb.els.detailDirtyWarning.textContent, "Cambios sin guardar");

  // Solo «Guardar» persiste ese bloque.
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 1);
  assert.deepEqual(Object.keys(sb.calls.updatePersonal[0][1]).sort(), [
    "acquiredAt",
    "currency",
    "estimatedValue",
    "purchasePrice",
    "tags",
    "userRating",
    "userReview",
  ]);
  assert.equal(sb.calls.updatePersonal[0][1].purchasePrice, 12.34);
  assert.equal(sb.getDetail().dirty, false);
  assert.equal(sb.els.detailDirtyWarning.hidden, true);
  // T-CX-10: el aviso de guardado viaja por el toast compartido.
  assert.deepEqual(sb.calls.showToast, [
    { message: "Cambios guardados.", kind: "success" },
  ]);
});

/* ------------------------------------------------------------------ */
/* AC-V16 — nota 0–10 con medios puntos y coma decimal                  */
/* ------------------------------------------------------------------ */

test("AC-V16 · «7,5» guarda 7,5; «11» y «7,3» dan el error es sin escribir", async () => {
  const sb = buildSandbox();
  await openDetail(sb);
  const ratingError = "Introduce una nota entre 0 y 10, en medios puntos.";

  sb.els.detailUserRating.value = "7,5";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal[0][1].userRating, 7.5);
  assert.equal(sb.els.detailError.hidden, true);

  sb.els.detailUserRating.value = "11";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 1, "no escribe con nota fuera de rango");
  assert.equal(sb.els.detailError.textContent, ratingError);

  sb.els.detailUserRating.value = "7,3";
  await sb.fns.handleDetailSave();
  assert.equal(
    sb.calls.updatePersonal.length,
    1,
    "no escribe con nota sin medios puntos"
  );
  assert.equal(sb.els.detailError.textContent, ratingError);

  sb.els.detailUserRating.value = "";
  await sb.fns.handleDetailSave();
  assert.equal(sb.calls.updatePersonal.length, 2);
  assert.equal(sb.calls.updatePersonal[1][1].userRating, null);
  assert.equal(sb.els.detailError.hidden, true);
});

/* ------------------------------------------------------------------ */
/* AC-V17 — reseña y etiquetas detrás de «Guardar»                      */
/* ------------------------------------------------------------------ */

test("AC-V17 · reseña y etiquetas se persisten con «Guardar» y se ven al reabrir la ficha", async () => {
  const sb = buildSandbox();
  await openDetail(sb);

  sb.els.detailReview.value = "Gran disco, mejor en vinilo.";
  sb.els.detailTags.value = "prog, 1975 ,";
  await sb.fns.handleDetailSave();

  assert.equal(sb.calls.updatePersonal.length, 1);
  const fields = sb.calls.updatePersonal[0][1];
  assert.equal(fields.userReview, "Gran disco, mejor en vinilo.");
  assert.deepEqual(fields.tags, ["prog", "1975"], "comas recortadas y vacías fuera");
  assert.equal(sb.getDetail().vinyl.userReview, fields.userReview);
  assert.deepEqual(sb.getDetail().vinyl.tags, fields.tags);

  // Reabrir la ficha repinta desde el vinilo actualizado.
  sb.fns.renderDetailTracking(sb.getDetail().vinyl);
  assert.equal(sb.els.detailReview.value, "Gran disco, mejor en vinilo.");
  assert.equal(sb.els.detailTags.value, "prog, 1975");
  assert.equal(sb.getDetail().dirty, false, "sin cambios pendientes tras reabrir");
  assert.equal(sb.els.detailDirtyWarning.hidden, true);
});

/* ------------------------------------------------------------------ */
/* AC-V18 — favorito inmediato con aria-pressed                         */
/* ------------------------------------------------------------------ */

test("AC-V18 · el favorito de la ficha y de la tarjeta se escribe de inmediato con aria-pressed", async () => {
  const sb = buildSandbox();
  await openDetail(sb);

  await sb.fns.handleDetailFavoriteToggle();
  assert.deepEqual(sb.calls.setFavorite, [["v1", true]], "escritura inmediata");
  assert.equal(sb.els.detailFavorite.getAttribute("aria-pressed"), "true");
  assert.equal(
    sb.fns.favoriteLabelElement(sb.els.detailFavorite).textContent,
    "Quitar favorito"
  );
  assert.equal(sb.getDetail().vinyl.isFavorite, true);

  // Segundo clic: se desactiva.
  await sb.fns.handleDetailFavoriteToggle();
  assert.deepEqual(sb.calls.setFavorite, [["v1", true], ["v1", false]]);
  assert.equal(sb.els.detailFavorite.getAttribute("aria-pressed"), "false");
  assert.equal(
    sb.fns.favoriteLabelElement(sb.els.detailFavorite).textContent,
    "Marcar como favorito"
  );

  // Tarjeta de la colección (mismo AC).
  const cardButton = makeNode("button");
  sb.fns.applyFavoriteState(cardButton, true);
  assert.equal(cardButton.getAttribute("aria-pressed"), "true");
  assert.equal(cardButton.textContent, "Quitar favorito");
  sb.fns.applyFavoriteState(cardButton, false);
  assert.equal(cardButton.getAttribute("aria-pressed"), "false");
  assert.equal(cardButton.textContent, "Favorito");
});

/* ------------------------------------------------------------------ */
/* AC-V32 — detalle cacheado y «Actualizar datos» con force             */
/* ------------------------------------------------------------------ */

test("AC-V32 · abrir hace 1 llamada sin force y «Actualizar datos» fuerza 1 recarga", async () => {
  const sb = buildSandbox();
  await openDetail(sb);

  assert.equal(sb.calls.ensureDetailCached.length, 1, "1 llamada al abrir");
  assert.equal(sb.calls.ensureDetailCached[0][0], "v1");
  assert.equal(
    sb.calls.ensureDetailCached[0][1],
    undefined,
    "sin force: la caché metadataCachedAt decide (repo, AC-V32)"
  );

  await sb.fns.handleDetailRefresh();
  assert.equal(sb.calls.ensureDetailCached.length, 2, "1 recarga al pulsar");
  assert.deepEqual(sb.calls.ensureDetailCached[1], ["v1", { force: true }]);
  // T-CX-10: «Actualizar datos» avisa por el toast compartido.
  assert.deepEqual(sb.calls.showToast, [
    { message: "Datos actualizados.", kind: "success" },
  ]);
  assert.equal(sb.els.detailError.hidden, true);
  assert.equal(sb.getDetail().vinyl.title, "Wish You Were Here");
});

/* ------------------------------------------------------------------ */
/* AC-V34 — foco inicial, ESC que restaura el foco y etiquetas          */
/* ------------------------------------------------------------------ */

test("AC-V34 · el foco inicial cae en el primer campo (#vinyl-detail-status)", async () => {
  const sb = buildSandbox();
  await openDetail(sb);

  assert.equal(sb.focusLog[0], sb.els.detailStatus, "foco en el primer campo");
  assert.equal(sb.getTrigger(), sb.trigger, "disparador recordado");

  // Respaldo al título cuando el estado no está en el marcado.
  const fallback = buildSandbox({ omitDetailStatus: true });
  await openDetail(fallback);
  assert.equal(fallback.focusLog[0], fallback.els.detailTitle);
});

test("AC-V34 · ESC cierra la ficha y devuelve el foco al disparador", async () => {
  const sb = buildSandbox();
  sb.fns.setupDetail();
  await openDetail(sb);

  assert.equal(sb.dialog.open, true);
  const event = sb.dialog.pressEscape();
  assert.equal(event.defaultPrevented, true, "ESC se gestiona en `cancel`");
  assert.equal(sb.dialog.open, false, "ESC cierra la ficha");
  assert.equal(
    sb.focusLog[sb.focusLog.length - 1],
    sb.trigger,
    "el foco vuelve al disparador"
  );

  // El disparador ya no se repite: cerrar de nuevo no mueve el foco.
  const length = sb.focusLog.length;
  sb.dialog.pressEscape();
  assert.equal(sb.focusLog.length, length);
});

test("AC-V34 · todos los controles de la ficha tienen label/aria y los errores usan role=alert", () => {
  const start = htmlSrc.indexOf('<dialog id="vinyl-detail"');
  assert.notEqual(start, -1, "falta <dialog id=\"vinyl-detail\"> en index.html");
  const dialogHtml = htmlSrc
    .slice(start, htmlSrc.indexOf("</dialog>", start))
    .replace(/<!--[\s\S]*?-->/g, "");

  const controls = [...dialogHtml.matchAll(/<(input|select|textarea)\b[^>]*>/g)];
  assert.ok(controls.length >= 10, `controles encontrados: ${controls.length}`);
  for (const [full] of controls) {
    const idMatch = /id="([^"]+)"/.exec(full);
    if (!idMatch) continue;
    const id = idMatch[1];
    const hasLabel = dialogHtml.includes(`for="${id}"`);
    const hasAria = /aria-label="/.test(full) || /aria-labelledby="/.test(full);
    assert.ok(hasLabel || hasAria, `control sin etiqueta: ${full}`);
  }
  assert.match(
    dialogHtml,
    /id="vinyl-detail-favorite"[^>]*aria-labelledby="vinyl-detail-favorite-label"/,
    "interruptor de favorito con nombre accesible"
  );

  // Los mensajes de la ficha los crea la vista con role="alert"/"status".
  const sb = buildSandbox();
  sb.fns.showDetailError("boom");
  assert.equal(sb.els.detailError.getAttribute("role"), "alert");
  assert.equal(sb.els.detailError.textContent, "boom");
  assert.equal(sb.els.detailError.hidden, false);
  sb.fns.showDetailNotice("aviso");
  assert.equal(sb.els.detailNotice.getAttribute("role"), "status");
  assert.equal(sb.els.detailNotice.hidden, false);
});

/* ------------------------------------------------------------------ */
/* AC-V35 — «Cambios sin guardar»                                       */
/* ------------------------------------------------------------------ */

test("AC-V35 · «Cerrar» avisa, los datos no se pierden hasta confirmar y «Guardar» limpia el aviso", async () => {
  const sb = buildSandbox();
  sb.fns.setupDetail();
  await openDetail(sb);

  // Cambio pendiente en el bloque «Guardar».
  sb.els.detailReview.value = "Reseña nueva";
  sb.els.detailReview.dispatch("input");
  assert.equal(sb.getDetail().dirty, true);
  assert.equal(sb.els.detailDirtyWarning.textContent, "Cambios sin guardar");
  assert.equal(sb.els.detailDirtyWarning.hidden, false);

  // Cancelar el cierre conserva la ficha y los datos.
  sb.setConfirmAnswer(false);
  sb.fns.requestCloseDetail();
  assert.equal(sb.dialog.open, true, "la ficha sigue abierta");
  assert.equal(sb.getDetail().docId, "v1", "los datos no se pierden");
  assert.equal(sb.els.detailReview.value, "Reseña nueva");
  assert.ok(
    sb.confirmMessages.includes("¿Cerrar sin guardar los cambios?"),
    "pregunta al usuario"
  );

  // «Guardar» escribe y limpia el aviso.
  await sb.fns.handleDetailSave();
  assert.equal(sb.getDetail().dirty, false);
  assert.equal(sb.els.detailDirtyWarning.hidden, true);
  // T-CX-10: el guardado avisa por el toast compartido.
  assert.deepEqual(sb.calls.showToast, [
    { message: "Cambios guardados.", kind: "success" },
  ]);
  assert.equal(sb.calls.updatePersonal[0][1].userReview, "Reseña nueva");

  // Confirmar el cierre sí cierra y descarta el estado.
  sb.els.detailReview.value = "otra";
  sb.els.detailReview.dispatch("input");
  sb.setConfirmAnswer(true);
  sb.fns.requestCloseDetail();
  assert.equal(sb.dialog.open, false);
  assert.equal(sb.getDetail().docId, "");
  // T-CX-10: guardar y descartar se registran en el toast compartido.
  assert.deepEqual(sb.calls.showToast, [
    { message: "Cambios guardados.", kind: "success" },
    { message: "Se han descartado los cambios sin guardar.", kind: "info" },
  ]);
});

/* ------------------------------------------------------------------ */
/* AC-V20 — validación del formulario de notas                          */
/* ------------------------------------------------------------------ */

test("AC-V20 · sin contenido aparece «Escribe la nota.» y no se crea documento", async () => {
  const sb = buildSandbox();
  await openDetail(sb);

  sb.els.noteContent.value = "   ";
  await sb.fns.handleNoteSubmit();

  assert.equal(sb.els.noteError.textContent, "Escribe la nota.");
  assert.equal(sb.els.noteError.hidden, false, "el aviso es visible");
  assert.equal(
    sb.calls.addNote.length,
    0,
    "el repositorio nunca recibe la escritura"
  );

  // Con contenido sí se escribe de inmediato con los campos del form.
  sb.els.noteContent.value = "Prensa nueva";
  sb.els.noteCategory.value = "pressing";
  sb.els.noteTrackRef.value = "B2";
  await sb.fns.handleNoteSubmit();

  assert.deepEqual(sb.calls.addNote, [
    [
      "v1",
      { content: "Prensa nueva", category: "pressing", trackRef: "B2" },
    ],
  ]);
  assert.equal(sb.els.noteError.hidden, true, "sin aviso tras guardar");
  assert.equal(sb.els.noteContent.value, "", "el formulario se vacía");
  assert.equal(sb.getNotesState().notes.length, 1, "la nota se pinta en cliente");
});

/* ------------------------------------------------------------------ */
/* AC-V21 — filtro local por categoría y «Fijadas»                     */
/* ------------------------------------------------------------------ */

test("AC-V21 · el filtro por categoría y «Fijadas» se aplica en cliente sin nuevas consultas", async () => {
  const notes = [
    {
      id: "n1",
      content: "una",
      category: "listening",
      trackRef: null,
      isPinned: false,
      createdAt: 1000,
    },
    {
      id: "n2",
      content: "dos",
      category: "pressing",
      trackRef: "A2",
      isPinned: true,
      createdAt: 2000,
    },
    {
      id: "n3",
      content: "tres",
      category: "listening",
      trackRef: null,
      isPinned: false,
      createdAt: 3000,
    },
    {
      id: "n4",
      content: "cuatro",
      category: "pressing",
      trackRef: null,
      isPinned: true,
      createdAt: 4000,
    },
  ];
  const sb = buildSandbox({ loadNotesResult: notes });
  await openDetail(sb);
  assert.equal(sb.calls.loadNotes.length, 1, "1 consulta al abrir la ficha");
  assert.equal(sb.getNotesState().notes.length, 4);

  sb.els.detailNotesFilter.value = "pressing";
  sb.fns.handleNotesFilterChange();
  assert.equal(sb.calls.loadNotes.length, 1, "el filtro no dispara consultas");
  assert.equal(sb.getNotesState().filter, "pressing");
  assert.deepEqual(
    sb.fns.filterNotes(notes, "pressing").map((note) => note.id),
    ["n2", "n4"],
    "solo la categoría elegida"
  );

  sb.els.detailNotesFilter.value = NOTES_FILTER_PINNED;
  sb.fns.handleNotesFilterChange();
  assert.equal(sb.calls.loadNotes.length, 1, "«Fijadas» tampoco consulta");
  assert.equal(sb.getNotesState().filter, NOTES_FILTER_PINNED);
  assert.deepEqual(
    sb.fns.filterNotes(notes, NOTES_FILTER_PINNED).map((note) => note.id),
    ["n2", "n4"],
    "las fijadas primero, por orden de creación"
  );
  assert.deepEqual(
    sb.fns.filterNotes(notes, NOTES_FILTER_ALL).map((note) => note.id),
    ["n2", "n4", "n1", "n3"],
    "«Todas» ordena fijadas primero"
  );
  assert.equal(sb.els.detailNotesCount.textContent, "4 notas");
});

/* ------------------------------------------------------------------ */
/* AC-V22 — notas con campos opcionales a null nunca bloqueadas         */
/* ------------------------------------------------------------------ */

test("AC-V22 · una nota sin trackRef ni isPinned (null) nunca bloquea la lista", async () => {
  const note = {
    id: "n-null",
    content: "Sin pista ni alfiler",
    category: null,
    trackRef: null,
    isPinned: null,
    createdAt: 1712345678901,
  };
  const sb = buildSandbox({ loadNotesResult: [note] });
  await openDetail(sb);

  assert.equal(sb.getNotesState().notes.length, 1, "la nota se carga igual");
  assert.equal(sb.fns.noteIsPinned(note), false, "isPinned null ⇒ no fijada");
  assert.equal(
    sb.fns.noteCategory(note),
    NOTES_DEFAULT_CATEGORY,
    "category null ⇒ Escucha / General"
  );
  assert.equal(sb.fns.noteIdOf(note), "n-null");
  assert.deepEqual(
    sb.fns.filterNotes([note], NOTES_FILTER_PINNED),
    [],
    "no aparece en «Fijadas»"
  );
  assert.equal(sb.fns.filterNotes([note], NOTES_FILTER_ALL).length, 1);
  assert.equal(sb.els.detailNotesCount.textContent, "1 nota");
  assert.equal(sb.els.detailNotesEmpty.hidden, true, "no es un vinilo vacío");
  assert.equal(sb.els.detailNotesError.hidden, true, "sin error de carga");
});

/* ------------------------------------------------------------------ */
/* AC-V39 — carga perezosa de las notas                                 */
/* ------------------------------------------------------------------ */

test("AC-V39 · 0 consultas de notas al montar y 1 por apertura de la ficha", async () => {
  const sb = buildSandbox();
  sb.fns.setupDetail();
  assert.equal(
    sb.calls.loadNotes.length,
    0,
    "0 consultas al renderizar/montar la colección"
  );
  assert.equal(sb.getNotesState().loading, false);

  await openDetail(sb);
  assert.equal(sb.calls.loadNotes.length, 1, "1 consulta al abrir la ficha");
  assert.deepEqual(sb.calls.loadNotes[0], ["v1"]);

  // Cerrar la ficha no consulta: el estado vuelve a su valor inicial.
  sb.setConfirmAnswer(true);
  sb.fns.requestCloseDetail();
  assert.equal(sb.calls.loadNotes.length, 1, "cerrar no consulta");
  assert.equal(sb.getNotesState().vinylId, "", "el estado de notas se limpia");

  await openDetail(sb);
  assert.equal(sb.calls.loadNotes.length, 2, "una sola consulta por apertura");
});

/* ------------------------------------------------------------------ */
/* UI-V09 — bloque «Tracklist» de la ficha                             */
/* ------------------------------------------------------------------ */

test("UI-V09 · el bloque «Tracklist» cuenta «N pistas» y avisa en español cuando está vacío", async () => {
  const sb = buildSandbox({
    detailResult: {
      vinyl: vinylFixture({ tracklist: [] }),
      fromCache: true,
      refreshed: true,
    },
  });
  await openDetail(sb);

  assert.equal(sb.els.detailTracklistCount.textContent, "0 pistas");
  assert.equal(sb.els.detailTracklistEmpty.hidden, false, "el aviso es visible");
  assert.equal(
    sb.els.detailTracklistEmpty.textContent,
    "Sin tracklist importado. Edítalo desde el editor."
  );
  assert.equal(sb.els.detailTracklistList.hidden, true, "sin filas");

  // Con pistas: el contador en singular y el aviso oculto.
  const withTracks = buildSandbox();
  await openDetail(withTracks);
  assert.equal(withTracks.els.detailTracklistCount.textContent, "1 pista");
  assert.equal(withTracks.els.detailTracklistEmpty.hidden, true);
  assert.equal(withTracks.els.detailTracklistList.hidden, false);

  // El tracklist viene del documento del vinilo (DB-V01, REQ-V09).
  const tracks = withTracks.getTracklistState().tracks;
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].position, "A1");
  assert.equal(tracks[0].title, "Shine On You Crazy Diamond");
  assert.equal(tracks[0].duration, "13:30");
  assert.equal(tracks[0].isFavoriteTrack, false);

  // El contador plural.
  const many = buildSandbox({
    detailResult: {
      vinyl: vinylFixture({
        tracklist: [
          { position: "A1", title: "Uno", duration: "3:00" },
          { position: "A2", title: "Dos", duration: "4:00" },
          { position: "B1", title: "Tres", duration: "5:00", isFavoriteTrack: true },
        ],
      }),
      fromCache: true,
      refreshed: true,
    },
  });
  await openDetail(many);
  assert.equal(many.els.detailTracklistCount.textContent, "3 pistas");
  assert.equal(many.getTracklistState().tracks[2].isFavoriteTrack, true);

  // La fila pintada (UI-V09): posición, título, duración y la estrella
  // con `aria-pressed` según el documento.
  const rows = many.els.detailTracklistList.children;
  assert.equal(rows.length, 3, "las tres filas se pintan");
  const first = rows[0];
  assert.equal(findByRole(first, "position").textContent, "A1");
  assert.equal(findByRole(first, "title").textContent, "Uno");
  assert.equal(findByRole(first, "duration").textContent, "3:00");
  assert.equal(
    findByRole(first, "favorite").getAttribute("aria-pressed"),
    "false",
    "la estrella refleja el documento"
  );
  assert.equal(
    findByRole(rows[2], "favorite").getAttribute("aria-pressed"),
    "true",
    "la pista favorita se marca al reabrir"
  );
  assert.equal(
    findByRole(first, "favorite").getAttribute("aria-busy"),
    "false",
    "sin escritura en vuelo"
  );
});

test("UI-V09 · la vista previa del catálogo muestra el aviso sin mencionar el editor", async () => {
  const sb = buildSandbox();
  // Un release del catálogo: no hay documento que escribir, así que el
  // aviso nunca habla del editor.
  await sb.fns.openDetail("", { title: "Release", tracklist: [] }, sb.trigger);

  assert.equal(sb.els.detailTracklistEmpty.hidden, false, "el aviso es visible");
  assert.equal(
    sb.els.detailTracklistEmpty.textContent,
    "Sin tracklist importado."
  );
  assert.ok(
    !sb.els.detailTracklistEmpty.textContent.includes("editor"),
    "el aviso del catálogo no menciona el editor"
  );
  assert.equal(
    sb.els.detailTracklistEdit.hidden,
    true,
    "sin «Editar canciones» sin documento"
  );
  assert.equal(sb.els.detailTracklistCount.textContent, "0 pistas");
});

test("UI-V09 · la plantilla de la pista trae posición, título, duración y la estrella con aria-pressed", () => {
  const start = htmlSrc.indexOf('<template id="vinyl-track-row-template">');
  assert.notEqual(start, -1, "falta la plantilla de la pista");
  const template = htmlSrc.slice(start, htmlSrc.indexOf("</template>", start));

  for (const id of [
    "vinyl-track-row",
    "track-row-position",
    "track-row-title",
    "track-row-duration",
    "track-row-favorite",
  ]) {
    assert.ok(template.includes(`id="${id}"`), `falta el id ${id}`);
  }
  for (const role of ["position", "title", "duration", "favorite"]) {
    assert.ok(
      template.includes(`data-vinyl-role="${role}"`),
      `falta el rol ${role}`
    );
  }
  assert.match(
    template,
    /id="track-row-favorite"[^>]*aria-pressed="false"/,
    "la estrella arranca sin pulsar"
  );

  // El bloque de la ficha y sus ids estables.
  assert.ok(htmlSrc.includes('id="vinyl-detail-tracklist"'));
  assert.ok(htmlSrc.includes('id="vinyl-detail-tracklist-heading"'));
  assert.ok(htmlSrc.includes('id="vinyl-detail-tracklist-count"'));
  assert.ok(htmlSrc.includes('id="vinyl-detail-tracklist-empty"'));
  assert.ok(htmlSrc.includes('id="vinyl-detail-tracklist-edit"'));
  assert.match(
    htmlSrc,
    /id="vinyl-detail-tracklist-edit"[^>]*>Editar canciones</,
    "el botón abre el editor"
  );
});

test("AC-V19 · la estrella alterna isFavoriteTrack de inmediato, sin «Guardar»", async () => {
  const sb = buildSandbox();
  await openDetail(sb);

  await sb.fns.handleTrackFavoriteToggle(0);

  // La escritura es inmediata, fuera del bloque «Guardar».
  assert.deepEqual(sb.calls.toggleTrackFavorite, [["v1", 0, true]]);
  assert.equal(sb.calls.updatePersonal.length, 0, "sin «Guardar»");
  assert.equal(sb.getDetail().dirty, false, "no ensucia la ficha");
  assert.equal(
    sb.getTracklistState().tracks[0].isFavoriteTrack,
    true,
    "la pista queda como favorita"
  );
  assert.equal(sb.getTrackBusy().has(0), false, "la escritura ya no está en vuelo");

  // Un segundo clic la devuelve.
  await sb.fns.handleTrackFavoriteToggle(0);
  assert.deepEqual(sb.calls.toggleTrackFavorite, [
    ["v1", 0, true],
    ["v1", 0, false],
  ]);
  assert.equal(sb.getTracklistState().tracks[0].isFavoriteTrack, false);
});

test("AC-V19 · la estrella se pinta al instante (optimista) y un fallo la devuelve con un aviso en español", async () => {
  let release = null;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const sb = buildSandbox({
    toggleTrackFavorite: async (vinylId, index, isFavorite) => {
      await gate;
      return { vinylId, index, isFavoriteTrack: isFavorite };
    },
  });
  await openDetail(sb);

  const pending = sb.fns.handleTrackFavoriteToggle(0);
  // Optimista: el estado ya está alternado antes de la respuesta.
  assert.equal(sb.getTracklistState().tracks[0].isFavoriteTrack, true);
  assert.equal(sb.getTrackBusy().has(0), true, "la escritura en vuelo marca la pista");

  // La estrella pintada refleja el estado y se marca como ocupada.
  const star = findByRole(sb.els.detailTracklistList.children[0], "favorite");
  assert.equal(star.getAttribute("aria-pressed"), "true");
  assert.equal(star.getAttribute("aria-busy"), "true", "la estrella está ocupada");
  assert.equal(star.disabled, true, "la estrella está desactivada");

  release();
  await pending;
  assert.equal(sb.getTrackBusy().has(0), false);
  assert.equal(sb.els.detailError.hidden, true, "sin error tras la escritura");
  const settled = findByRole(sb.els.detailTracklistList.children[0], "favorite");
  assert.equal(settled.getAttribute("aria-busy"), "false", "la estrella se libera");
  assert.equal(settled.disabled, false);

  // Un fallo devuelve la estrella a su valor y avisa en español.
  const failing = buildSandbox({
    toggleTrackFavorite: async () => {
      throw new Error("boom");
    },
  });
  await openDetail(failing);
  await failing.fns.handleTrackFavoriteToggle(0);

  assert.equal(
    failing.getTracklistState().tracks[0].isFavoriteTrack,
    false,
    "vuelve al valor anterior"
  );
  assert.equal(failing.els.detailError.hidden, false, "el aviso es visible");
  assert.equal(
    failing.els.detailError.textContent,
    "No se pudo actualizar la pista favorita."
  );
  assert.equal(failing.getTrackBusy().has(0), false);
});

test("AC-V19 · una respuesta tardía de otro vinilo no repinta el tracklist actual", async () => {
  let release = null;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const sb = buildSandbox({
    toggleTrackFavorite: async (vinylId, index, isFavorite) => {
      await gate;
      return { vinylId, index, isFavoriteTrack: isFavorite };
    },
  });
  await openDetail(sb);

  const pending = sb.fns.handleTrackFavoriteToggle(0);
  // Se abre otro vinilo: la respuesta vieja se descarta.
  await openDetail(sb, "v2");
  release();
  await pending;

  assert.equal(sb.getTracklistState().vinylId, "v2");
  assert.equal(
    sb.getTracklistState().tracks[0].isFavoriteTrack,
    false,
    "el tracklist del vinilo actual no se toca"
  );
});

test("UI-V09 · «Editar canciones» abre el editor con el vinilo de la ficha", async () => {
  const sb = buildSandbox();
  sb.fns.setupDetail();
  await openDetail(sb);

  assert.equal(
    sb.els.detailTracklistEdit.listeners.click.length,
    1,
    "el botón está cableado"
  );
  sb.els.detailTracklistEdit.dispatch("click");
  assert.equal(
    sb.getEditingVinylId(),
    "v1",
    "el editor se abre con el vinilo de la ficha"
  );
});

/* ------------------------------------------------------------------ */
/* T-V12 (issue #179) — «Mis Estanterías» y el editor (UI-V10, UI-V11)  */
/* ------------------------------------------------------------------ */

test("AC-V23 · un nombre de estantería duplicado muestra el aviso en español y no escribe", async () => {
  const calls = { createCollection: [], updateCollection: [], renameCollection: [] };
  const sb = buildSandbox({
    vinylsRepository: {
      createCollection: async (input) => {
        calls.createCollection.push(input);
        return "c-new";
      },
      updateCollection: async (id, input) => {
        calls.updateCollection.push([id, input]);
        return id;
      },
      renameCollection: async (id, name) => {
        calls.renameCollection.push([id, name]);
        return id;
      },
      listCollections: async () => [],
    },
  });

  // Ya existe una estantería llamada «Rock».
  sb.fns.renderCollections([{ id: "c1", name: "Rock", description: "Guitarras" }]);
  sb.els.collectionsName.value = "  rock  ";
  sb.els.collectionsDescription.value = "Otra descripción";

  await sb.fns.handleCollectionsSubmit({ preventDefault() {} });

  assert.equal(
    sb.els.collectionsError.textContent,
    "Ya existe una estantería con ese nombre.",
    "el aviso de duplicado está en español"
  );
  assert.equal(calls.createCollection.length, 0, "no se crea la estantería");
  assert.equal(calls.updateCollection.length, 0, "no se actualiza ninguna");
  assert.equal(calls.renameCollection.length, 0, "no se renombra ninguna");
});

test("AC-V23 · «Eliminar» pide la confirmación en el panel y el segundo pulso borra la estantería", async () => {
  const calls = { deleteCollection: [] };
  const sb = buildSandbox({
    vinylsRepository: {
      deleteCollection: async (id) => {
        calls.deleteCollection.push(id);
        return 0;
      },
      listCollections: async () => [],
    },
  });

  sb.fns.renderCollections([{ id: "c1", name: "Rock", description: "" }]);

  // Primer pulso: la vista pide la confirmación, no borra nada.
  sb.fns.handleCollectionDelete("c1");
  assert.equal(calls.deleteCollection.length, 0, "el primer pulso no borra");
  assert.equal(
    sb.getCollectionsState().pendingDeleteId,
    "c1",
    "la estantería espera la confirmación"
  );
  assert.equal(
    sb.els.collectionsStatus.textContent,
    "Pulsa «Confirmar» para eliminar la estantería o «Cancelar» para conservarla."
  );

  // Segundo pulso: la estantería se borra.
  sb.fns.handleCollectionDelete("c1");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls.deleteCollection, ["c1"], "la estantería se borra");
  assert.equal(
    sb.getCollectionsState().pendingDeleteId,
    "",
    "la confirmación se consume"
  );
});

test("AC-V37 · el editor exige artista y título y no escribe cuando faltan", async () => {
  const calls = { addManual: [] };
  const sb = buildSandbox({
    vinylsRepository: {
      addManual: async (input) => {
        calls.addManual.push(input);
        return "v-new";
      },
    },
  });

  sb.els.editArtist.value = "   ";
  sb.els.editTitle.value = "Wish You Were Here";
  await sb.fns.handleManualSubmit();
  assert.equal(
    sb.els.editError.textContent,
    "Escribe el artista del vinilo.",
    "el error del artista está en español"
  );
  assert.equal(calls.addManual.length, 0, "no se escribe el vinilo");

  sb.els.editArtist.value = "Pink Floyd";
  sb.els.editTitle.value = "   ";
  await sb.fns.handleManualSubmit();
  assert.equal(
    sb.els.editError.textContent,
    "Escribe el título del vinilo.",
    "el error del título está en español"
  );
  assert.equal(calls.addManual.length, 0, "no se escribe el vinilo");
});

test("AC-V40 · el archivo que no es imagen muestra el aviso en español y no guarda portada", async () => {
  const sb = buildSandbox({
    attachCoverDataUrl: async () => null,
  });

  const input = sb.els.editCoverFile;
  input.files = [{ type: "application/pdf", name: "portada.pdf", size: 1024 }];

  await sb.fns.handleCoverFileChange({ target: input });

  assert.equal(
    sb.els.editCoverError.textContent,
    "El archivo elegido no es una imagen. Elige una imagen de la portada.",
    "el aviso de archivo inválido está en español"
  );
  assert.equal(sb.getEditorState().coverDataUrl, null, "no se guarda portada");
});

test("AC-V42 · una imagen que no baja de 900 KB muestra el aviso en español y no guarda portada", async () => {
  const sb = buildSandbox({
    attachCoverDataUrl: async () => null,
  });

  const input = sb.els.editCoverFile;
  input.files = [{ type: "image/png", name: "portada.png", size: 4 * 1024 * 1024 }];

  await sb.fns.handleCoverFileChange({ target: input });

  assert.equal(
    sb.els.editCoverError.textContent,
    "La imagen es demasiado grande. Usa una de menos de 900 KB.",
    "el aviso de imagen pesada está en español"
  );
  assert.equal(sb.getEditorState().coverDataUrl, null, "no se guarda portada");
});

test("AC-V40 · una imagen válida actualiza la previsualización y guarda la portada", async () => {
  const dataUrl = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==";
  const sb = buildSandbox({
    attachCoverDataUrl: async () => dataUrl,
  });

  const input = sb.els.editCoverFile;
  // Un `Blob` real: `URL.createObjectURL` solo acepta blobs.
  input.files = [new Blob(["portada"], { type: "image/png" })];

  await sb.fns.handleCoverFileChange({ target: input });

  assert.equal(
    sb.getEditorState().coverDataUrl,
    dataUrl,
    "la portada se guarda en el estado del editor"
  );

  const preview = sb.els.editCoverPreview;
  assert.equal(preview.hidden, false, "la previsualización se muestra");
  assert.ok(
    typeof preview.getAttribute("src") === "string" &&
      preview.getAttribute("src") !== "",
    "la previsualización apunta a la imagen elegida"
  );

  assert.equal(
    sb.els.editCoverError.hidden,
    true,
    "no hay aviso de error con una imagen válida"
  );

  const payload = sb.fns.buildManualPayload();
  assert.equal(
    payload.coverDataUrl,
    dataUrl,
    "la portada viaja en el payload del editor"
  );
});
