// =============================================================
// T-EFX-04 (issue #363) — view suite for the artist search states of
// `js/experiences/experiencesView.js` (AC-EFX-04..09 and AC-EFX-12;
// openspec/changes/fix-experiences-vinyls-artists/specs-delta.md §2).
//
// AC-EFX-04: input and button are released exactly once via `finally`
//            on the success, empty and provider outcomes (no orphan
//            `loading` state).
// AC-EFX-05: `ok:false` with `kind:"not_available"` paints the
//            non-intrusive `MESSAGES.artistProviderUnavailable` notice
//            (phase `provider_unavailable`) without the empty text and
//            without swallowing the client message (console.warn).
// AC-EFX-06: `ok:true, kind:"success"` with `[]` paints
//            `MESSAGES.artistEmpty` with no error banner.
// AC-EFX-12: a client defect (a throw despite D-EFX-01) is caught by
//            the defensive `catch`: phase `provider_unavailable`, the
//            controls are released and no unhandled rejection.
// AC-EFX-07: with `debouncedArtistSearch === null` the scheduler
//            lazy-inits the debounce and the search really runs (no
//            silent no-op).
// AC-EFX-08: two `scheduleArtistSearch()` calls inside the debounce
//            window run exactly one search.
// AC-EFX-09: a rejected migration surfaces
//            `#experiences-migration-notice` (`role="alert"` +
//            `MESSAGES.migrationFailed`), logs the original error,
//            keeps the tab operable and, once dismissed, never
//            reappears in the same session.
//
// Harness: the lightweight fake DOM and the `#experiences-section`
// skeleton used by `experiencesView.test.mjs` (Q-E03: no real DOM, no
// real timers — `node:test` mock timers drive the 300 ms debounce, no
// network — the repository and the API client are replaced with
// `mock.module` doubles, so the Discogs proxy is never reached).
//
// Code and identifiers are English; every asserted string is the
// Spanish (es-ES) text rendered by the view. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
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
    // Object `style` flat so `applyMapTransform` / `setMapPanning` can
    // write the transform as a real DOM would (waiver Q-E06).
    this.style = {};
    // Options passed to `addEventListener`, to assert `{ passive: false }`
    // on the wheel of the map. The `listeners` shape does not change.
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

  /* --- attributes -------------------------------------------------- */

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
    // `dataset.x` and the `data-x` attribute are the same thing in a
    // real DOM: the view writes one and queries the other.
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
 * Dispatches an event from `target`, bubbling through the ancestors
 * (the view relies on delegated listeners).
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

/**
 * Builds the static skeleton of `#experiences-section` (the ids of
 * UI-E01/E04/E09 as declared in `index.html`).
 */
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
  // OSM-T07: the old SVG map is gone; the Leaflet container of the
  // production DOM is #experiences-map (UI-E06, REQ-E17).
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

/** Repository behaviour each test can swap (the migration rejects on demand). */
let seedImpl = async () => {};
let migrateImpl = async () => ({ migrated: 0 });
let listCategoriesImpl = async () => [];
let listExperiencesImpl = async () => [];

const counters = {
  seed: 0,
  migrate: 0,
  listCategories: 0,
  listExperiences: 0,
};

// The repository is replaced wholesale, so `js/firebase.js` is never
// loaded (Q-E03): the view only sees these in-memory answers.
mock.module(REPO_URL, {
  namedExports: {
    OTHER_CATEGORY_ID: "cat_challenges_other",
    seedExperienceCategories: async () => {
      counters.seed += 1;
      return seedImpl();
    },
    migrateLegacyExperiences: async () => {
      counters.migrate += 1;
      return migrateImpl();
    },
    listExperienceCategories: async () => {
      counters.listCategories += 1;
      return listCategoriesImpl();
    },
    listExperiences: async () => {
      counters.listExperiences += 1;
      return listExperiencesImpl();
    },
    addExperience: async (input) => ({
      ...input,
      id: `added-${counters.listExperiences}`,
      createdAt: "2026-06-01T09:00:00.000Z",
      updatedAt: "2026-06-01T09:00:00.000Z",
    }),
    updateExperience: async () => {},
    deleteExperience: async () => {},
    setExperienceStatus: async () => {},
    upsertExperienceCategory: async (input) => ({
      ...input,
      isSystem: false,
    }),
    renameExperienceCategory: async () => {},
    deleteExperienceCategory: async () => ({ reassigned: 0 }),
    // Cache of recent artists (REQ-UI-01): the view reads it before
    // the proxy answers; the view-level double keeps it empty unless a
    // test seeds `recentArtists`.
    getRecentArtists: async () =>
      store.recentArtists.map((entry) => ({ ...entry })),
    upsertRecentArtist: async (uid, entry) => {
      upsertCalls.push({ uid, entry: { ...entry } });
    },
  },
});

/** Artist search behaviour each test can swap; every call is recorded. */
let searchImpl = async () => ({ ok: true, kind: "success", artists: [] });
const searchCalls = [];
/** Every `upsertRecentArtist` written by the view (REQ-UI-01). */
const upsertCalls = [];

// The Discogs proxy is never reached: `searchArtists` resolves from
// this double with the discriminated contract of REQ-EFX-01 (Q-E03).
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
const { mountExperiences, unmountExperiences } = await import(
  "../../js/experiences/experiencesView.js"
);

/* ------------------------------------------------------------------ */
/* es-ES texts rendered by the view (MESSAGES)                          */
/* ------------------------------------------------------------------ */

const ARTIST_EMPTY = "No hay artistas que coincidan con la búsqueda.";
const ARTIST_SEARCH_ERROR = "No se pudo buscar el artista. Inténtalo de nuevo.";
const ARTIST_PROVIDER_UNAVAILABLE =
  "Proveedor de artistas no disponible. Mostrando resultados guardados.";
const ARTIST_RATE_LIMITED =
  "Límite de búsquedas alcanzado. Reintentamos en unos segundos.";
const MIGRATION_FAILED =
  "No se pudieron importar tus datos guardados. El resto de la pestaña sigue funcionando.";
const MIGRATION_LOG = "No se pudieron migrar las experiencias heredadas.";
const NETWORK_MESSAGE =
  "No se pudo conectar con el catálogo de artistas. Revisa tu conexión e inténtalo de nuevo; también puedes escribir el artista a mano.";

/* ------------------------------------------------------------------ */
/* Mount/unmount helpers                                                */
/* ------------------------------------------------------------------ */

let mounted = false;

beforeEach(() => {
  searchCalls.length = 0;
  upsertCalls.length = 0;
  store.recentArtists = [];
  searchImpl = async () => ({ ok: true, kind: "success", artists: [] });
  seedImpl = async () => {};
  migrateImpl = async () => ({ migrated: 0 });
  listCategoriesImpl = async () =>
    store.categories.map((category) => ({ ...category }));
  listExperiencesImpl = async () => [];
  counters.seed = 0;
  counters.migrate = 0;
  counters.listCategories = 0;
  counters.listExperiences = 0;
});

async function mountView() {
  if (mounted) unmountExperiences();
  store.categories = CATEGORY_SEED.map((category) => ({ ...category }));
  store.experiences = [];
  buildDom();
  mountExperiences();
  mounted = true;
  await flush();
}

after(() => {
  if (mounted) unmountExperiences();
  mounted = false;
});

const store = { categories: [], experiences: [], recentArtists: [] };

/* ------------------------------------------------------------------ */
/* Assertion helpers                                                    */
/* ------------------------------------------------------------------ */

/**
 * Opens the dialog on the concert form and returns the surface of the
 * artist search (UI-EFX-01).
 *
 * @returns {{
 *   input: FakeElement,
 *   add: FakeElement,
 *   retry: FakeElement,
 *   feedback: FakeElement,
 *   message: FakeElement,
 *   suggestions: FakeElement
 * }}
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

/**
 * Counts the `disabled` transitions of a control, so a test can assert
 * that `finally` releases it exactly once per search (AC-EFX-04).
 *
 * @param {FakeElement} element
 * @returns {{ disabledTimes: number, enabledTimes: number }}
 */
function trackDisabled(element) {
  let current = element.disabled;
  const log = { disabledTimes: 0, enabledTimes: 0 };
  Object.defineProperty(element, "disabled", {
    configurable: true,
    get() {
      return current;
    },
    set(next) {
      const value = Boolean(next);
      if (value !== current) {
        if (value) log.disabledTimes += 1;
        else log.enabledTimes += 1;
      }
      current = value;
    },
  });
  return log;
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

/**
 * Re-attaches the field of `element` to `#experience-fields` after an
 * unmount emptied the container, so its events still bubble to the form.
 *
 * @param {FakeElement} element
 */
function reattachToFormFields(element) {
  const fields = byId("experience-fields");
  assert.ok(fields, "el contenedor del formulario sigue en el DOM");
  let node = element;
  while (node.parentNode && node.parentNode !== fields) node = node.parentNode;
  if (node.parentNode !== fields) fields.appendChild(node);
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

test("AC-EFX-04 · input and button are re-enabled exactly once via finally on success, empty and error", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await mountView();
  const controls = openConcertForm();
  const inputLog = trackDisabled(controls.input);
  const addLog = trackDisabled(controls.add);
  assert.equal(controls.input.disabled, false);
  assert.equal(controls.add.disabled, false);

  // (a) success: the controls are busy while the search runs…
  let pending = deferred();
  searchImpl = () => pending.promise;
  typeArtistQuery(controls.input, "Nina Simone");
  t.mock.timers.tick(300);
  // La cache se lee antes de lanzar el proxy (REQ-UI-01): el buscador
  // se registra en el primer turno de microtareas.
  await flush();

  assert.equal(searchCalls.length, 1, "the debounced search ran");
  assert.equal(controls.input.disabled, true, "disabled during the search");
  assert.equal(controls.add.disabled, true, "the button too");
  assert.equal(
    controls.input.getAttribute("aria-busy"),
    "true",
    "aria-busy marks the loading phase"
  );
  assert.equal(inputLog.enabledTimes, 0, "nothing is released before the result");

  pending.resolve({
    ok: true,
    kind: "success",
    artists: [
      { artistId: "1", name: "Nina Simone", normalizedName: "nina simone", source: "remote" },
    ],
  });
  await flush();

  assert.equal(controls.input.disabled, false, "released by finally");
  assert.equal(controls.add.disabled, false, "released by finally");
  assert.equal(controls.input.getAttribute("aria-busy"), null);
  assert.equal(
    inputLog.enabledTimes,
    1,
    "released exactly once on the success outcome"
  );
  assert.equal(addLog.enabledTimes, 1, "the button too");
  assert.equal(controls.feedback.dataset.phase, "results");

  // (b) empty outcome.
  pending = deferred();
  searchImpl = () => pending.promise;
  typeArtistQuery(controls.input, "Miles Davis");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(controls.input.disabled, true, "busy again");
  assert.equal(inputLog.disabledTimes, 2);
  pending.resolve({ ok: true, kind: "success", artists: [] });
  await flush();

  assert.equal(controls.input.disabled, false);
  assert.equal(
    inputLog.enabledTimes,
    2,
    "one release per search, no orphan loading state"
  );
  assert.equal(addLog.enabledTimes, 2);
  assert.equal(controls.feedback.dataset.phase, "empty");

  // (c) provider outcome (`kind: "not_available"`).
  pending = deferred();
  searchImpl = () => pending.promise;
  typeArtistQuery(controls.input, "Bad Bunny");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(controls.input.disabled, true, "busy again");
  pending.resolve({
    ok: false,
    kind: "not_available",
    message: NETWORK_MESSAGE,
  });
  await flush();

  assert.equal(controls.input.disabled, false);
  assert.equal(controls.add.disabled, false);
  assert.equal(
    inputLog.enabledTimes,
    3,
    "one release per search on every outcome"
  );
  assert.equal(addLog.enabledTimes, 3);
  assert.equal(
    controls.feedback.dataset.phase,
    "provider_unavailable",
    "la caída del proveedor pinta la fase nueva, no «error»"
  );
  assert.equal(
    inputLog.enabledTimes,
    inputLog.disabledTimes,
    "every disable is paired with exactly one release"
  );
});

test("AC-EFX-05 · ok:false not_available paints the provider notice (no empty text, no silent failure)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const warn = t.mock.method(console, "warn", () => {});
  await mountView();
  const controls = openConcertForm();
  searchImpl = async () => ({
    ok: false,
    kind: "not_available",
    message: NETWORK_MESSAGE,
  });

  typeArtistQuery(controls.input, "Nina Simone");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(
    controls.feedback.dataset.phase,
    "provider_unavailable",
    "phase: provider_unavailable (el contrato discriminado)"
  );
  assert.equal(
    controls.message.textContent,
    ARTIST_PROVIDER_UNAVAILABLE,
    "el aviso no intrusivo del proveedor se muestra"
  );
  assert.equal(controls.message.hidden, false, "el aviso es visible");
  assert.equal(
    controls.message.textContent.includes(ARTIST_EMPTY),
    false,
    "MESSAGES.artistEmpty is not shown on a provider failure"
  );
  assert.equal(
    controls.message.textContent.includes("No se pudo"),
    false,
    "sin texto de error intrusivo"
  );
  // El mensaje original del cliente no se traga: queda en la consola.
  assert.ok(
    warn.mock.calls.some((call) =>
      String(call.arguments[0]).includes(NETWORK_MESSAGE)
    ),
    "console.warn registra el mensaje del cliente (nada en silencio)"
  );
  assert.equal(controls.input.disabled, false, "el input sigue editable (NFR-EFX-01)");
  assert.equal(
    controls.retry.hidden,
    true,
    "el aviso sustituye al botón Reintentar de la fase «error»"
  );
});

test("AC-EFX-06 · ok:true with [] shows MESSAGES.artistEmpty with no error banner", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await mountView();
  const controls = openConcertForm();
  searchImpl = async () => ({ ok: true, kind: "success", artists: [] });

  typeArtistQuery(controls.input, "artista inexistente");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(controls.feedback.dataset.phase, "empty", "phase: empty");
  assert.equal(
    controls.message.textContent,
    ARTIST_EMPTY,
    "MESSAGES.artistEmpty is shown"
  );
  assert.equal(controls.message.hidden, false);
  assert.equal(
    controls.retry.hidden,
    true,
    "no error banner and no Reintentar on an empty result"
  );
  assert.equal(
    controls.message.textContent.includes("No se pudo"),
    false,
    "no error text at all"
  );
  assert.equal(controls.input.disabled, false);
});

test("AC-EFX-12 · a client defect paints provider_unavailable and releases the controls", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await mountView();
  const controls = openConcertForm();
  const inputLog = trackDisabled(controls.input);
  const addLog = trackDisabled(controls.add);

  const uncaught = [];
  const onUnhandled = (reason) => uncaught.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    // The client breaks its own contract (D-EFX-01) and throws.
    searchImpl = () => {
      throw new Error("defecto interno de searchArtists");
    };

    typeArtistQuery(controls.input, "Nina Simone");
    t.mock.timers.tick(300);
    await flush();

    assert.equal(searchCalls.length, 1, "the defective client was invoked");
    assert.equal(
      controls.feedback.dataset.phase,
      "provider_unavailable",
      "the defensive catch paints the degraded phase, never a silent no-op"
    );
    assert.equal(
      controls.message.textContent,
      ARTIST_PROVIDER_UNAVAILABLE,
      "el aviso no intrusivo del proveedor"
    );
    assert.equal(
      controls.message.textContent.includes(ARTIST_SEARCH_ERROR),
      false,
      "el texto genérico de error ya no se pinta en esta fase"
    );
    assert.equal(controls.retry.hidden, true, "sin banner de error");
    assert.equal(controls.input.disabled, false, "released by finally");
    assert.equal(controls.add.disabled, false, "released by finally");
    assert.equal(inputLog.enabledTimes, 1, "exactly one release");
    assert.equal(addLog.enabledTimes, 1, "exactly one release");
    assert.equal(
      uncaught.length,
      0,
      "no uncaught exception escapes runArtistSearch"
    );
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("AC-EFX-07 · with debouncedArtistSearch null the scheduler lazy-inits and the search runs", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await mountView();

  // Altered initialization order (AC-EFX-07): a second mount without a
  // previous unmount replaces the cleanup scopes, so the form listener
  // of the first mount survives; the unmount then sets
  // `debouncedArtistSearch = null` while that listener stays attached.
  mountExperiences();
  await flush();
  const controls = openConcertForm();
  unmountExperiences();

  // The unmount emptied `#experience-fields`: re-attach the field of the
  // input so its event still bubbles to the form.
  reattachToFormFields(controls.input);

  typeArtistQuery(controls.input, "Miles Davis");
  assert.equal(
    searchCalls.length,
    0,
    "inside the debounce window: not scheduled as a no-op"
  );

  t.mock.timers.tick(300);
  await flush();
  assert.equal(
    searchCalls.length,
    1,
    "the lazy-init debounce really scheduled the search"
  );
  assert.deepEqual(searchCalls, ["Miles Davis"]);
});

test("AC-EFX-08 · two scheduleArtistSearch calls inside the window run a single search", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await mountView();
  const controls = openConcertForm();

  typeArtistQuery(controls.input, "Miles");
  t.mock.timers.tick(100);
  assert.equal(searchCalls.length, 0, "the first call is still pending");

  typeArtistQuery(controls.input, "Miles Davis");
  t.mock.timers.tick(300);
  await flush();

  assert.equal(
    searchCalls.length,
    1,
    "the first timer was cancelled: only one search ran"
  );
  assert.deepEqual(searchCalls, ["Miles Davis"], "the last query wins");
  await flush();
  assert.equal(controls.input.disabled, false);
});

test("AC-EFX-09 · a rejected migration surfaces a dismissable role=alert notice without blocking the tab", async () => {
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => {
    logged.push(args);
  };

  try {
    migrateImpl = async () => {
      throw new Error("fallo de migración");
    };
    await mountView();

    const notice = byId("experiences-migration-notice");
    assert.ok(notice, "el aviso de migración existe");
    assert.equal(notice.hidden, false, "visible tras el rechazo");
    assert.equal(notice.getAttribute("role"), "alert");
    const text = byId("experiences-migration-notice-text");
    assert.equal(
      text.textContent,
      MIGRATION_FAILED,
      "el texto de MESSAGES.migrationFailed"
    );
    assert.ok(logged.length >= 1, "el error original queda registrado");
    assert.equal(logged[0][0], MIGRATION_LOG);

    // The tab stays fully operable with the notice visible (UI-EFX-02).
    fire(byId("experiences-add"), "click");
    assert.equal(
      byId("experience-dialog").open,
      true,
      "la pestaña sigue operable"
    );

    // The dismiss control hides it for the rest of the session.
    fire(byId("experiences-migration-notice-dismiss"), "click");
    assert.equal(notice.hidden, true, "el aviso se puede cerrar");

    // A fresh mount in the same session never reopens it.
    unmountExperiences();
    mounted = false;
    await mountView();
    const remounted = byId("experiences-migration-notice");
    assert.ok(remounted, "el aviso sigue disponible tras el remount");
    assert.equal(
      remounted.hidden,
      true,
      "no reaparece en la misma sesión tras cerrarse"
    );
  } finally {
    console.error = originalError;
  }
});
