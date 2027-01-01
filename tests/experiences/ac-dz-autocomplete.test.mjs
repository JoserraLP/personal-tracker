// =============================================================
// DZ-T12 — REQ-UI-01 / REQ-UI-02 / REQ-UI-03 / REQ-APP-01
// (openspec/changes/experiences-deezer-artists-cache/specs-delta.md §4).
//
// AC-UI-01-a: la cache se pinta antes de que responda el proxy y el
//             remoto no duplica el artista ya cacheado.
// AC-UI-01-b: el remoto no cacheado se añade al final y al
//             seleccionarlo se llama a `upsertRecentArtist` con el
//             artista normalizado y su `usedAt` (Date).
// AC-UI-01-c: proveedor caído (`kind: "not_available"`) → solo
//             opciones de cache, aviso no intrusivo y `console.warn`
//             (nada se traga en silencio).
// AC-UI-02-a: `rate_limited` con `retryAfterMs: 7000` → aviso y CERO
//             llamadas al proxy durante la ventana; al avanzar los
//             timers ~7700 ms la ventana se cierra y la siguiente
//             búsqueda vuelve a salir.
// AC-UI-03-a: perfil con 3 vinilos y 2 experiencias (por `vinylId`),
//             cada uno una única vez.
// AC-UI-03-b: sin imagen en ninguna parte → placeholder, sin error.
// AC-UI-03-c: `vinylsView.js` y `experiencesView.js` leen el mismo
//             estado (`experiencesState.js`) — aserción a nivel de
//             fuente.
// AC-APP-01-a: modo cache-only con el proveedor fallando →
//             `unhandledRejection` = 0.
//
// Harness: el DOM falso y el esqueleto de `#experiences-section` de
// `ac-efx-artist-search-view.test.mjs` (Q-E03: sin DOM real, sin red —
// repositorio y cliente se sustituyen con `mock.module`; los timers
// del debounce y de la ventana de 429 los gobierna `node:test`).
// Código e identificadores en inglés; todo texto afirmado es el
// es-ES renderizado por la vista. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after, beforeEach, mock } from "node:test";

/* ------------------------------------------------------------------ */
/* Lightweight fake DOM                                                */
/* ------------------------------------------------------------------ */

/** Element registry behind `document.getElementById`. */
const elementsById = new Map();

/** Shared base so `instanceof Element` / `instanceof HTMLElement` work. */
class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName ?? "").toUpperCase();
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this._id = "";
    this._classes = new Set();
    this._text = "";
    this.hidden = false;
    this.disabled = false;
    this.readOnly = false;
    this.checked = false;
    this.value = "";
    this.open = false;
    this.focusCount = 0;
    this.type = "";
    this.name = "";
    this.placeholder = "";
    this.min = "";
    this.max = "";
    this.step = "";
    this.rows = 0;
    this.htmlFor = "";
    this.title = "";
    this.alt = "";
    this.src = "";
    this.loading = "";
    this.noValidate = false;
    this.tabIndex = 0;
    this.style = {};
    this.listenerOptions = new Map();
  }

  /* --- id (it keeps `document.getElementById` in sync) ------------- */

  get id() {
    return this._id;
  }

  set id(value) {
    this._setId(String(value ?? ""));
  }

  _setId(next) {
    if (this._id !== "" && elementsById.get(this._id) === this) {
      elementsById.delete(this._id);
    }
    this._id = next;
    if (next !== "") elementsById.set(next, this);
  }

  _detachTree() {
    if (this._id !== "" && elementsById.get(this._id) === this) {
      elementsById.delete(this._id);
    }
    for (const child of this.childNodes) child._detachTree();
  }

  _attachTree() {
    if (this._id !== "") elementsById.set(this._id, this);
    for (const child of this.childNodes) child._attachTree();
  }

  /* --- class ------------------------------------------------------ */

  get className() {
    return [...this._classes].join(" ");
  }

  set className(value) {
    this._classes = splitClasses(value);
  }

  get classList() {
    const classes = this._classes;
    return {
      add: (...names) => {
        for (const name of names) classes.add(name);
      },
      remove: (...names) => {
        for (const name of names) classes.delete(name);
      },
      contains: (name) => classes.has(name),
      toggle: (name) => {
        if (classes.has(name)) {
          classes.delete(name);
          return false;
        }
        classes.add(name);
        return true;
      },
    };
  }

  /* --- text ------------------------------------------------------- */

  get textContent() {
    let text = this._text;
    for (const child of this.childNodes) text += child.textContent;
    return text;
  }

  set textContent(value) {
    for (const child of this.childNodes) {
      child._detachTree();
      child.parentNode = null;
    }
    this.childNodes = [];
    this._text = String(value ?? "");
  }

  /* --- attributes ------------------------------------------------- */

  setAttribute(name, value) {
    const key = String(name);
    const text = String(value);
    this.attributes.set(key, text);
    if (key === "class") this._classes = splitClasses(text);
    else if (key === "id") this._setId(text);
    else if (key.startsWith("data-")) this.dataset[toCamel(key.slice(5))] = text;
  }

  getAttribute(name) {
    const key = String(name);
    if (this.attributes.has(key)) return this.attributes.get(key);
    if (key.startsWith("data-")) {
      const value = this.dataset[toCamel(key.slice(5))];
      return value === undefined ? null : String(value);
    }
    return null;
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  removeAttribute(name) {
    const key = String(name);
    this.attributes.delete(key);
    if (key === "class") this._classes = new Set();
    else if (key === "id") this._setId("");
    else if (key.startsWith("data-")) delete this.dataset[toCamel(key.slice(5))];
  }

  /* --- tree -------------------------------------------------------- */

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    child._attachTree();
    return child;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index === -1) throw new Error("el nodo no es hijo");
    this.childNodes.splice(index, 1);
    child.parentNode = null;
    child._detachTree();
    return child;
  }

  /** `Node.remove()`: el `<dialog>` del perfil se desprende del árbol. */
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  /** Un nodo está «conectado» mientras tenga padre (AC-UI-03-c). */
  get isConnected() {
    return this.parentNode !== null;
  }

  get firstChild() {
    return this.childNodes.length > 0 ? this.childNodes[0] : null;
  }

  get children() {
    return this.childNodes;
  }

  get options() {
    return this.childNodes.filter((child) => child.tagName === "OPTION");
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  /* --- selectors --------------------------------------------------- */

  matches(selector) {
    const sel = String(selector).trim();
    let match;

    if ((match = /^\[([a-zA-Z-]+)\]$/.exec(sel)) !== null) {
      return this.getAttribute(match[1]) !== null;
    }
    if ((match = /^\[([a-zA-Z-]+)="([^"]*)"\]$/.exec(sel)) !== null) {
      return this.getAttribute(match[1]) === match[2];
    }
    if ((match = /^\.([a-zA-Z0-9_-]+)$/.exec(sel)) !== null) {
      return this._classes.has(match[1]);
    }
    if ((match = /^#([a-zA-Z0-9_-]+)$/.exec(sel)) !== null) {
      return this._id === match[1];
    }
    if (/^[a-zA-Z][a-zA-Z0-9-]*$/.test(sel)) {
      return this.tagName === sel.toUpperCase();
    }
    return false;
  }

  closest(selector) {
    let current = this;
    while (current) {
      if (current.matches(selector)) return current;
      current = current.parentNode;
    }
    return null;
  }

  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  /* --- events ------------------------------------------------------ */

  addEventListener(type, handler, options) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
    if (!this.listenerOptions.has(type)) this.listenerOptions.set(type, []);
    this.listenerOptions.get(type).push(options);
  }

  removeEventListener(type, handler) {
    const handlers = this.listeners.get(type);
    if (!handlers) return;
    const index = handlers.indexOf(handler);
    if (index !== -1) handlers.splice(index, 1);
  }

  /* --- misc -------------------------------------------------------- */

  focus() {
    this.focusCount += 1;
  }

  showModal() {
    this.open = true;
  }

  close() {
    if (!this.open) return;
    this.open = false;
    fire(this, "close");
  }

  get selectedOptions() {
    return this.options.filter((option) => option.value === this.value);
  }
}

function splitClasses(value) {
  return new Set(String(value ?? "").split(/\s+/).filter((name) => name !== ""));
}

function toCamel(name) {
  return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function byId(id) {
  return elementsById.get(id) ?? null;
}

globalThis.Element = FakeElement;
globalThis.HTMLElement = FakeElement;
globalThis.document = {
  getElementById: byId,
  createElement: (tag) => new FakeElement(tag),
};

/**
 * Dispatches an event from `target`, bubbling through the ancestors.
 * @param {FakeElement} target
 * @param {string} type
 * @param {Record<string, unknown>} [init]
 * @returns {Record<string, unknown>}
 */
function fire(target, type, init = {}) {
  const event = {
    type,
    target,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...init,
  };

  let node = target;
  while (node) {
    const handlers = node.listeners.get(type);
    if (handlers) {
      for (const handler of handlers.slice()) handler.call(node, event);
    }
    node = node.parentNode;
  }
  return event;
}

/** `window.matchMedia` double (Q-E03): reduced motion is honoured. */
globalThis.window = {
  matchMedia: (query) => ({
    matches: String(query).includes("prefers-reduced-motion"),
    media: String(query),
  }),
  confirm: () => true,
};

/* ------------------------------------------------------------------ */
/* Skeleton of #experiences-section                                    */
/* ------------------------------------------------------------------ */

/** Lets every pending promise chain settle (no timers involved). */
async function flush() {
  for (let index = 0; index < 8; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function option(value, label, selected = false) {
  const node = new FakeElement("option");
  node.value = value;
  node.textContent = label;
  if (selected) node.attributes.set("selected", "");
  return node;
}

function make(id, tag = "div", props = {}) {
  const node = new FakeElement(tag);
  Object.assign(node, props);
  if (id) node.id = id;
  return node;
}

function fieldWrapper(control) {
  const field = new FakeElement("div");
  field.className = "experiences-field";
  const label = new FakeElement("label");
  label.className = "experiences-label";
  label.htmlFor = control.id;
  label.textContent = control.id;
  field.appendChild(label);
  field.appendChild(control);
  return field;
}

/** Builds the static skeleton of `#experiences-section` (UI-E01/E04). */
function buildDom() {
  elementsById.clear();

  const section = make("experiences-section");
  section.appendChild(make("experiences-error", "p"));
  section.appendChild(make("experiences-status", "p"));
  section.appendChild(make("experiences-add", "button"));
  section.appendChild(make("experiences-manage-categories", "button"));

  const filters = new FakeElement("div");
  section.appendChild(filters);

  filters.appendChild(fieldWrapper(make("experiences-search", "input")));

  const statusSelect = make("experiences-filter-status", "select");
  statusSelect.appendChild(option("all", "Todos"));
  statusSelect.appendChild(option("wishlist", "Por hacer"));
  statusSelect.appendChild(option("done", "Realizado"));
  statusSelect.value = "all";
  filters.appendChild(fieldWrapper(statusSelect));

  const categorySelect = make("experiences-filter-category", "select");
  categorySelect.value = "all";
  filters.appendChild(fieldWrapper(categorySelect));

  const ticketSelect = make("experiences-filter-ticket", "select");
  ticketSelect.appendChild(option("all", "Todas"));
  ticketSelect.appendChild(option("pending_ticket", "Sin entrada"));
  ticketSelect.appendChild(option("ticket_bought", "Entrada comprada"));
  ticketSelect.appendChild(option("attended", "Asistido"));
  ticketSelect.value = "all";
  filters.appendChild(fieldWrapper(ticketSelect));

  const sortSelect = make("experiences-sort", "select");
  sortSelect.appendChild(option("recent", "Más recientes"));
  sortSelect.appendChild(option("date", "Fecha"));
  sortSelect.appendChild(option("rating", "Puntuación"));
  sortSelect.appendChild(option("cost", "Coste"));
  sortSelect.value = "recent";
  filters.appendChild(fieldWrapper(sortSelect));

  section.appendChild(make("experiences-count", "p"));
  section.appendChild(make("experiences-list", "div"));
  section.appendChild(make("experiences-empty", "p", { hidden: true }));

  section.appendChild(make("experiences-tab-list", "button"));
  section.appendChild(make("experiences-tab-map", "button"));
  section.appendChild(make("experiences-panel-list", "section"));
  section.appendChild(make("experiences-panel-map", "section", { hidden: true }));
  section.appendChild(make("experiences-map", "div"));
  section.appendChild(make("experiences-flags", "div"));
  filters.appendChild(make("experiences-flag-search", "input"));
  filters.appendChild(make("experiences-flag-filter", "select"));

  const countryDialog = make("experiences-country-dialog", "dialog");
  countryDialog.appendChild(make("experiences-country-dialog-title", "h2"));
  countryDialog.appendChild(make("experiences-country-flag", "img"));
  countryDialog.appendChild(make("experiences-country-name", "p"));
  countryDialog.appendChild(make("experiences-country-trips", "p"));
  countryDialog.appendChild(make("experiences-country-days", "p"));
  countryDialog.appendChild(make("experiences-country-cost", "p"));
  countryDialog.appendChild(make("experiences-country-cities", "ul"));
  countryDialog.appendChild(make("experiences-country-list", "ul"));
  countryDialog.appendChild(make("experiences-country-close", "button"));
  section.appendChild(countryDialog);

  const stats = [
    "experiences-stats-travel-status",
    "experiences-stats-travel-countries",
    "experiences-stats-travel-cities",
    "experiences-stats-travel-days",
    "experiences-stats-travel-top-country",
    "experiences-stats-concerts-status",
    "experiences-stats-concerts-top-artist",
    "experiences-stats-concerts-cost",
  ];
  for (const id of stats) section.appendChild(make(id, "p"));

  const dialog = make("experience-dialog", "dialog");
  const form = make("experience-form", "form");
  dialog.appendChild(form);
  form.appendChild(make("experience-dialog-title", "h2"));
  form.appendChild(make("experience-fields", "div"));
  form.appendChild(make("experience-error", "p"));
  form.appendChild(make("experience-cancel", "button"));
  form.appendChild(make("experience-submit", "button"));
  section.appendChild(dialog);

  const categoryDialog = make("experience-category-dialog", "dialog");
  categoryDialog.appendChild(make("experience-category-dialog-title", "h2"));
  categoryDialog.appendChild(make("experience-category-list", "ul"));
  categoryDialog.appendChild(make("experience-category-error", "p"));
  categoryDialog.appendChild(make("experience-category-close", "button"));
  section.appendChild(categoryDialog);

  const rouletteDialog = make("experiences-roulette-dialog", "dialog");
  const rouletteTitle = make("experiences-roulette-dialog-title", "h2");
  rouletteTitle.textContent = "¿Qué hacemos hoy?";
  rouletteDialog.appendChild(rouletteTitle);
  const rouletteCategory = make("experiences-roulette-category", "select");
  rouletteCategory.value = "all";
  rouletteDialog.appendChild(rouletteCategory);
  rouletteDialog.appendChild(make("experiences-roulette-budget", "input"));
  const stage = make("experiences-roulette-stage", "div");
  rouletteDialog.appendChild(stage);
  const empty = make("experiences-roulette-empty", "p", { hidden: true });
  empty.textContent = "No hay experiencias pendientes para la ruleta";
  stage.appendChild(empty);
  stage.appendChild(make("experiences-roulette-result", "div"));
  rouletteDialog.appendChild(make("experiences-roulette-error", "p"));
  const spin = make("experiences-roulette-spin", "button");
  spin.textContent = "Girar";
  rouletteDialog.appendChild(spin);
  const again = make("experiences-roulette-again", "button", { hidden: true });
  again.textContent = "Volver a girar";
  rouletteDialog.appendChild(again);
  const edit = make("experiences-roulette-edit", "button", { hidden: true });
  edit.textContent = "Ver / Editar";
  rouletteDialog.appendChild(edit);
  const done = make("experiences-roulette-done", "button", { hidden: true });
  done.textContent = "Marcar como realizada";
  rouletteDialog.appendChild(done);
  const close = make("experiences-roulette-close", "button");
  close.textContent = "Cerrar";
  rouletteDialog.appendChild(close);
  section.appendChild(rouletteDialog);

  section.appendChild(
    make("experiences-roulette-open", "button", { hidden: true })
  );
}

/* ------------------------------------------------------------------ */
/* Doubles for the repository and the API client (Q-E03: no network)    */
/* ------------------------------------------------------------------ */

const CATEGORY_SEED = [
  {
    id: "cat_travel",
    name: "Viajes",
    modalType: "travel",
    isSystem: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "cat_concerts",
    name: "Conciertos y Festivales",
    modalType: "concert",
    isSystem: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "cat_challenges_other",
    name: "Retos y Otros",
    modalType: "general",
    isSystem: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
];

const REPO_URL = new URL(
  "../../js/experiences/experiencesRepository.js",
  import.meta.url
).href;

const API_URL = new URL(
  "../../js/experiences/experiencesApiClient.js",
  import.meta.url
).href;

/** `recent_artists` of the user read by the autocomplete (REQ-UI-01). */
let recentArtists = [];
/** Every `upsertRecentArtist` written by the view. */
const upsertCalls = [];
/** Artist search behaviour each test can swap; every call recorded. */
let searchImpl = async () => ({ ok: true, kind: "success", artists: [] });
const searchCalls = [];

// The repository is replaced wholesale, so `js/firebase.js` is never
// loaded (Q-E03): the view only sees these in-memory answers.
mock.module(REPO_URL, {
  namedExports: {
    OTHER_CATEGORY_ID: "cat_challenges_other",
    seedExperienceCategories: async () => {},
    migrateLegacyExperiences: async () => ({ migrated: 0 }),
    listExperienceCategories: async () =>
      store.categories.map((category) => ({ ...category })),
    listExperiences: async () =>
      store.experiences.map((experience) => ({ ...experience })),
    addExperience: async (input) => ({
      ...input,
      id: `added-${store.experiences.length + 1}`,
      createdAt: "2026-06-01T09:00:00.000Z",
      updatedAt: "2026-06-01T09:00:00.000Z",
    }),
    updateExperience: async () => {},
    deleteExperience: async () => {},
    setExperienceStatus: async () => {},
    upsertExperienceCategory: async (input) => ({ ...input, isSystem: false }),
    renameExperienceCategory: async () => {},
    deleteExperienceCategory: async () => ({ reassigned: 0 }),
    getRecentArtists: async () => recentArtists.map((entry) => ({ ...entry })),
    upsertRecentArtist: async (uid, entry, date) => {
      upsertCalls.push({ uid, entry: { ...entry }, date });
    },
  },
});

// The Deezer proxy is never reached: `searchArtists` resolves from this
// double with the discriminated contract of REQ-PROV-02 (Q-E03).
mock.module(API_URL, {
  namedExports: {
    GEOCODING_UNAVAILABLE: "GEOCODING_UNAVAILABLE",
    searchCities: async () => [],
    searchArtists: (query) => {
      searchCalls.push(String(query));
      return searchImpl(query);
    },
    isGeocodingUnavailable: () => false,
    buildManualArtist: (name) => ({
      id: null,
      name,
      source: "manual",
      imageUrl: null,
    }),
    toTravelData: (suggestion, transport = null) => ({
      city: suggestion?.name ?? "",
      country: suggestion?.country ?? "",
      countryCode: suggestion?.countryCode ?? null,
      lat: typeof suggestion?.lat === "number" ? suggestion.lat : null,
      lon: typeof suggestion?.lon === "number" ? suggestion.lon : null,
      transport,
    }),
  },
});

// The view itself is imported for real (both mocks above are resolved
// through its own `./experiencesRepository.js` /
// `./experiencesApiClient.js` specifiers).
const {
  mountExperiences,
  unmountExperiences,
  openArtistProfile,
  setArtistProfileDataProvider,
} = await import("../../js/experiences/experiencesView.js");

/* ------------------------------------------------------------------ */
/* es-ES texts rendered by the view (MESSAGES)                          */
/* ------------------------------------------------------------------ */

const ARTIST_PROVIDER_UNAVAILABLE =
  "Proveedor de artistas no disponible. Mostrando resultados guardados.";
const ARTIST_RATE_LIMITED =
  "Límite de búsquedas alcanzado. Reintentamos en unos segundos.";
const PROFILE_NO_IMAGE = "Sin imagen";
const PROFILE_VINYLS = "Vinilos";
const PROFILE_EXPERIENCES = "Experiencias relacionadas";

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const NOW = 1_770_000_000_000;

const EMINEM_CACHE = {
  artistId: "13",
  name: "Eminem",
  normalizedName: "eminem",
  usedAt: NOW - 60_000,
  source: "remote",
};

const EMINEM_REMOTE = {
  artistId: "13",
  name: "Eminem",
  normalizedName: "eminem",
  source: "remote",
};

const DR_DRE_REMOTE = {
  artistId: "117",
  name: "Dr. Dre",
  normalizedName: "dr. dre",
  source: "remote",
};

const store = { categories: [], experiences: [] };

let mounted = false;

beforeEach(() => {
  recentArtists = [];
  upsertCalls.length = 0;
  searchCalls.length = 0;
  searchImpl = async () => ({ ok: true, kind: "success", artists: [] });
  setArtistProfileDataProvider(null);
});

after(() => {
  if (mounted) unmountExperiences();
  mounted = false;
  setArtistProfileDataProvider(null);
});

/* ------------------------------------------------------------------ */
/* Mount / form helpers                                                */
/* ------------------------------------------------------------------ */

async function mountView(uid = "uid-dz") {
  if (mounted) unmountExperiences();
  store.categories = CATEGORY_SEED.map((category) => ({ ...category }));
  store.experiences = [];
  buildDom();
  mountExperiences(uid);
  mounted = true;
  await flush();
}

/**
 * Opens the dialog on the concert form and returns the surface of the
 * artist search (UI-EFX-01).
 */
function openConcertForm() {
  fire(byId("experiences-add"), "click");

  const categorySelect = byId("experience-category");
  assert.ok(categorySelect, "el diálogo abre con el selector de categoría");
  categorySelect.value = "cat_concerts";
  fire(categorySelect, "change");

  const input = byId("experience-artist-search");
  assert.ok(input, "el formulario de concierto renderiza el buscador");

  return {
    input,
    add: byId("experience-artist-add"),
    retry: byId("experience-artist-retry"),
    feedback: byId("experience-artist-feedback"),
    message: byId("experience-artist-feedback-message"),
    suggestions: byId("experience-artist-suggestions"),
  };
}

/** Types into the artist search input and fires its delegated event. */
function typeArtistQuery(input, value) {
  input.value = value;
  fire(input, "input");
}

/** Counts the suggestion buttons whose label is exactly `name`. */
function countSuggestions(controls, name) {
  return controls.suggestions
    .querySelectorAll("button")
    .filter((button) => button.textContent === name).length;
}

/** A promise a test resolves by hand (to observe the loading phase). */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** The `<dialog>` of the artist profile (REQ-UI-03). */
function profileDialog() {
  const root = byId("experiences-section");
  assert.ok(root, "la sección existe");
  return root.querySelector(".experiences-artist-profile");
}

/** Rows of a section of the profile dialog. */
function profileItems(className) {
  const dialog = profileDialog();
  assert.ok(dialog, "el diálogo del perfil está en el DOM");
  const section = dialog.querySelector(`.${className}`);
  assert.ok(section, `la sección ${className} existe`);
  return section.querySelectorAll("li");
}

/* ------------------------------------------------------------------ */
/* AC-UI-01 — autocompletado con deduplicación                         */
/* ------------------------------------------------------------------ */

test("AC-UI-01-a · la cache se pinta antes del remoto y no se duplica cuando el remoto la devuelve", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "warn", () => {});
  recentArtists = [{ ...EMINEM_CACHE }];
  await mountView();
  const controls = openConcertForm();

  const pending = deferred();
  searchImpl = () => pending.promise;

  typeArtistQuery(controls.input, "emi");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(searchCalls.length, 1, "el proxy se lanza en paralelo");
  assert.equal(controls.feedback.dataset.phase, "results");
  assert.equal(
    countSuggestions(controls, "Eminem"),
    1,
    "«Eminem» visible por cache antes de que responda el proxy"
  );

  pending.resolve({
    ok: true,
    kind: "success",
    artists: [EMINEM_REMOTE, DR_DRE_REMOTE],
  });
  await flush();

  assert.equal(
    countSuggestions(controls, "Eminem"),
    1,
    "sin duplicado cuando el remoto lo devuelve (ALG-DEDUP-01)"
  );
  assert.equal(
    countSuggestions(controls, "Dr. Dre"),
    1,
    "el remoto no cacheado aparece"
  );
  assert.equal(controls.feedback.dataset.phase, "results");
});

test("AC-UI-01-b · el remoto no cacheado se añade y al seleccionarlo se llama upsertRecentArtist con el artista normalizado", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(console, "warn", () => {});
  recentArtists = [{ ...EMINEM_CACHE }];
  await mountView();
  const controls = openConcertForm();

  searchImpl = async () => ({
    ok: true,
    kind: "success",
    artists: [DR_DRE_REMOTE],
  });

  typeArtistQuery(controls.input, "dr");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(searchCalls.length, 1);
  assert.equal(countSuggestions(controls, "Eminem"), 0, '«dr» no filtra a Eminem');
  assert.equal(
    countSuggestions(controls, "Dr. Dre"),
    1,
    "el resultado remoto entra después de la cache"
  );

  const [button] = controls.suggestions
    .querySelectorAll("button")
    .filter((node) => node.textContent === "Dr. Dre");
  assert.ok(button, "la sugerencia es un botón seleccionable");
  fire(button, "click");
  await flush();

  assert.equal(upsertCalls.length, 1, "la selección refresca la cache");
  const call = upsertCalls[0];
  assert.equal(call.uid, "uid-dz", "el dueño de la vista");
  assert.equal(call.entry.artistId, "117");
  assert.equal(call.entry.name, "Dr. Dre");
  assert.equal(
    call.entry.normalizedName,
    "dr. dre",
    "el artista normalizado (normalizeName)"
  );
  assert.equal(call.entry.source, "remote");
  assert.ok(
    call.date instanceof Date,
    "usedAt: la fecha de ahora viaja como Date (REQ-UI-01.3)"
  );
  assert.ok(
    Math.abs(call.date.getTime() - Date.now()) < 60_000,
    "usedAt ≈ ahora"
  );
});

test("AC-UI-01-c · proveedor caído → solo cache, aviso no intrusivo y console.warn registrado", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const warn = t.mock.method(console, "warn", () => {});
  recentArtists = [{ ...EMINEM_CACHE }];
  await mountView();
  const controls = openConcertForm();

  searchImpl = async () => ({
    ok: false,
    kind: "not_available",
    message: "El proveedor de artistas no responde.",
  });

  typeArtistQuery(controls.input, "emi");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(
    controls.feedback.dataset.phase,
    "provider_unavailable",
    "fase degradada"
  );
  assert.equal(
    controls.message.textContent,
    ARTIST_PROVIDER_UNAVAILABLE,
    "aviso no intrusivo «proveedor no disponible»"
  );
  assert.equal(controls.message.hidden, false, "el aviso se ve");
  assert.equal(
    countSuggestions(controls, "Eminem"),
    1,
    "solo opciones de cache"
  );
  assert.equal(
    countSuggestions(controls, "Dr. Dre"),
    0,
    "sin resultados remotos"
  );
  assert.ok(
    warn.mock.callCount() >= 1,
    "nada se traga en silencio: console.warn registrado"
  );
  assert.equal(
    controls.input.disabled,
    false,
    "el input sigue editable (NFR-EFX-01)"
  );
});

/* ------------------------------------------------------------------ */
/* AC-UI-02 — estado visible ante 429                                   */
/* ------------------------------------------------------------------ */

test("AC-UI-02-a · rate_limited retryAfterMs 7000 → aviso y cero llamadas al proxy hasta cerrar la ventana (~7700 ms)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const warn = t.mock.method(console, "warn", () => {});
  recentArtists = [{ ...EMINEM_CACHE }];
  await mountView();
  const controls = openConcertForm();

  searchImpl = async () => ({
    ok: false,
    kind: "rate_limited",
    status: 429,
    retryAfterMs: 7000,
    message: "Demasiadas búsquedas.",
  });

  typeArtistQuery(controls.input, "emi");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(searchCalls.length, 1, "el 429 llega de la primera llamada");
  assert.equal(controls.feedback.dataset.phase, "rate_limited");
  assert.equal(
    controls.message.textContent,
    ARTIST_RATE_LIMITED,
    "aviso de límite alcanzado"
  );
  assert.equal(controls.message.hidden, false);
  assert.equal(
    countSuggestions(controls, "Eminem"),
    1,
    "los resultados de cache se usan en el ínterin"
  );

  // Durante la ventana la UI no vuelve a llamar al proxy.
  typeArtistQuery(controls.input, "eminem");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(
    searchCalls.length,
    1,
    "cero llamadas nuevas al proxy dentro de la ventana"
  );
  assert.equal(controls.feedback.dataset.phase, "rate_limited");
  assert.equal(
    countSuggestions(controls, "Eminem"),
    1,
    "la cache sigue visible durante la espera"
  );
  assert.ok(warn.mock.callCount() >= 1, "el 429 queda registrado");

  // ~7000 ms con tolerancia: el temporizador cierra la ventana.
  t.mock.timers.tick(7700);

  // Con la ventana cerrada el proxy vuelve a estar disponible.
  searchImpl = async () => ({
    ok: true,
    kind: "success",
    artists: [DR_DRE_REMOTE],
  });

  typeArtistQuery(controls.input, "eminem");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(
    searchCalls.length,
    2,
    "cerrada la ventana la búsqueda vuelve a salir"
  );
  assert.notEqual(controls.feedback.dataset.phase, "rate_limited");
});

/* ------------------------------------------------------------------ */
/* AC-UI-03 — perfil de artista                                         */
/* ------------------------------------------------------------------ */

const PROFILE_VINYLS_DATA = [
  { id: "v1", title: "The Slim Shady LP", artist: "Eminem" },
  { id: "v2", title: "The Marshall Mathers LP", artist: "Eminem" },
  { id: "v3", title: "Recovery", artist: "Eminem" },
  { id: "v9", title: "2001", artist: "Dr. Dre" },
];

const PROFILE_EXPERIENCES_DATA = [
  {
    id: "e1",
    title: "Concierto de Eminem",
    vinylId: "v1",
    startDate: "2026-05-01",
  },
  {
    id: "e2",
    title: "Escucha Recovery",
    vinylId: "v3",
    startDate: "2026-06-01",
  },
  {
    id: "e3",
    title: "Concierto de Dr. Dre",
    vinylId: "v9",
    startDate: "2026-07-01",
  },
];

test("AC-UI-03-a · el perfil muestra 3 vinilos y 2 experiencias, cada uno una única vez", async () => {
  await mountView();

  setArtistProfileDataProvider(async () => ({
    vinyls: PROFILE_VINYLS_DATA.map((vinyl) => ({ ...vinyl })),
    experiences: PROFILE_EXPERIENCES_DATA.map((experience) => ({
      ...experience,
    })),
    artist: { artistId: "13", name: "Eminem" },
  }));

  await openArtistProfile({ artistId: "13", name: "Eminem" });

  const vinylRows = profileItems("experiences-artist-profile__vinyls");
  const experienceRows = profileItems("experiences-artist-profile__experiences");

  assert.equal(
    vinylRows.length,
    3,
    "los 3 vinilos que emparejan por nombre (el de Dr. Dre no)"
  );
  assert.equal(
    experienceRows.length,
    2,
    "las 2 experiencias cuyo vinylId apunta a un vinilo emparejado"
  );

  const vinylTitles = vinylRows.map((row) =>
    row.querySelector(".experiences-artist-profile__item-title").textContent
  );
  assert.equal(new Set(vinylTitles).size, 3, "sin vinilos duplicados");

  const experienceTitles = experienceRows.map((row) =>
    row.querySelector(".experiences-artist-profile__item-title").textContent
  );
  assert.equal(
    new Set(experienceTitles).size,
    2,
    "sin experiencias duplicadas"
  );
  assert.equal(experienceTitles.includes("Concierto de Dr. Dre"), false);

  // Un segundo render reconstruye el diálogo: nunca vive dos veces.
  await openArtistProfile({ artistId: "13", name: "Eminem" });
  const dialogs = byId("experiences-section").querySelectorAll(
    ".experiences-artist-profile"
  );
  assert.equal(dialogs.length, 1, "un solo diálogo en el DOM (AC-UI-03-c)");
  assert.equal(
    profileItems("experiences-artist-profile__vinyls").length,
    3,
    "el re-render mantiene los mismos conteos"
  );
});

test("AC-UI-03-b · sin imagen en ninguna parte se muestra el placeholder y no hay error", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const error = t.mock.method(console, "error", () => {});
  await mountView();

  setArtistProfileDataProvider(async () => ({
    vinyls: PROFILE_VINYLS_DATA.map((vinyl) => ({ ...vinyl })),
    experiences: PROFILE_EXPERIENCES_DATA.map((experience) => ({
      ...experience,
    })),
    artist: { artistId: "13", name: "Eminem" },
  }));

  await openArtistProfile({ artistId: "13", name: "Eminem" });

  const dialog = profileDialog();
  const placeholder = dialog.querySelector(
    ".experiences-artist-profile__placeholder"
  );
  assert.ok(placeholder, "el placeholder existe");
  assert.equal(placeholder.hidden, false, "el placeholder se muestra");
  assert.equal(placeholder.textContent, PROFILE_NO_IMAGE);
  assert.equal(
    dialog.querySelector(".experiences-artist-profile__photo"),
    null,
    "no hay <img> roto"
  );
  assert.equal(warn.mock.callCount(), 0, "sin avisos: nada falla en silencio");
  assert.equal(error.mock.callCount(), 0, "cero errores en consola");

  // La imagen disponible sí se pinta (cache o remota).
  await openArtistProfile({
    artistId: "13",
    name: "Eminem",
    imageUrl: "https://img.example/eminem.jpg",
  });
  const photo = profileDialog().querySelector(
    ".experiences-artist-profile__photo"
  );
  assert.ok(photo, "la imagen disponible se muestra");
  assert.equal(photo.src, "https://img.example/eminem.jpg");
});

test("AC-UI-03-c · vinylsView y experiencesView leen el mismo estado (experiencesState)", async () => {
  const vinylsSource = await readFile(
    new URL("../../js/vinyls/vinylsView.js", import.meta.url),
    "utf8"
  );
  assert.match(
    vinylsSource,
    /import\s*\{[^}]*\bmatchVinylsByArtistName\b[^}]*\}\s*from\s*"\.\.\/experiences\/experiencesState\.js"/u,
    "vinylsView importa matchVinylsByArtistName desde experiencesState"
  );

  const experiencesSource = await readFile(
    new URL("../../js/experiences/experiencesView.js", import.meta.url),
    "utf8"
  );
  assert.match(
    experiencesSource,
    /import\s*\{[^}]*\bmatchVinylsByArtistName\b[^}]*\}\s*from\s*"\.\/experiencesState\.js"/u,
    "experiencesView usa el mismo estado: una sola fuente de datos"
  );
});

/* ------------------------------------------------------------------ */
/* AC-APP-01 — integración en app.js                                    */
/* ------------------------------------------------------------------ */

test("AC-APP-01-a · modo cache-only con el proveedor caído: aviso visible y 0 unhandledRejection", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const warn = t.mock.method(console, "warn", () => {});

  const rejections = [];
  const onRejection = (reason) => rejections.push(reason);
  process.on("unhandledRejection", onRejection);

  try {
    recentArtists = [{ ...EMINEM_CACHE }];

    // Worker no desplegado (`{PROXY_URL}` inválido): el cliente falla.
    searchImpl = async () => {
      throw new Error("proxy no desplegado");
    };
    // Y el proveedor del perfil también.
    setArtistProfileDataProvider(async () => {
      throw new Error("proxy no desplegado");
    });

    await mountView();
    const controls = openConcertForm();

    typeArtistQuery(controls.input, "emi");
    t.mock.timers.tick(300);
    await flush();

    assert.equal(searchCalls.length, 1, "el ciclo de búsqueda corrió");
    assert.equal(
      controls.feedback.dataset.phase,
      "provider_unavailable",
      "aviso visible en modo cache-only"
    );
    assert.equal(
      controls.message.textContent,
      ARTIST_PROVIDER_UNAVAILABLE,
      "el usuario ve que el proveedor no está disponible"
    );
    assert.equal(countSuggestions(controls, "Eminem"), 1, "la cache responde");

    // Seleccionar en modo cache-only también se recuerda sin rechazos.
    const [button] = controls.suggestions
      .querySelectorAll("button")
      .filter((node) => node.textContent === "Eminem");
    fire(button, "click");
    await flush();
    assert.equal(upsertCalls.length, 1, "la cache local se refresca");

    // El perfil con el proveedor caído nunca rompe la app.
    await openArtistProfile({ artistId: "13", name: "Eminem" });
    await flush();

    assert.ok(warn.mock.callCount() >= 1, "las fallas quedan registradas");
    assert.equal(
      rejections.length,
      0,
      "ninguna promesa queda sin manejar (unhandledRejection = 0)"
    );
  } finally {
    process.off("unhandledRejection", onRejection);
    setArtistProfileDataProvider(null);
  }
});
