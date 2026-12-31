// =============================================================
// T-E19 (issue #231) — view suite of `js/experiences/experiencesView.js`
// (REQ-E11, AC-E03, AC-E12, AC-E14; Q-E03).
//
// The view is imported for real and mounted against a lightweight fake
// DOM that implements only the surface the view uses (`getElementById`,
// `createElement`, `appendChild`/`removeChild`, `closest`,
// `querySelectorAll`, `classList`, `dataset`, dialogs, listeners with
// bubbling). Its collaborators are replaced with `mock.module` doubles
// (flag `--experimental-test-module-mocks`):
//
//   - `js/experiences/experiencesRepository.js`: in-memory store plus
//     call counters, so every repository flow is observable and no
//     `js/firebase.js` is ever loaded.
//   - `js/experiences/experiencesApiClient.js`: no network at all
//     (Q-E03). `js/experiences/experiencesState.js` is pure and is
//     imported for real, so the filters, the orders and the roulette
//     pool under test are the production ones.
//
// Q-E03: no real network, no real timers (`node:test` mock timers for
// the 300 ms debounce and the ~1.2 s spin), `window.matchMedia` is a
// double for `prefers-reduced-motion` and `Math.random` is replaced so
// the roulette never depends on chance.
//
// Code, identifiers and paths are English; every user-facing string
// asserted here is the Spanish (es-ES) text rendered by the view or
// declared in `index.html`. UTF-8 without BOM. No application file is
// modified.
//
// OSM-T07 (waiver Q-E07): Node has no real Leaflet DOM, so the map is
// observed through an observable `window.L` double (L.map / tileLayer /
// geoJSON / marker / layerGroup / control.zoom with spies for setStyle,
// bindTooltip, invalidateSize and remove). The former AC-E21/AC-E22
// blocks (own controls, passive wheel, scale(1.2)) lost validity and
// are replaced by AC-E26…AC-E29; the real tile alignment, gestures and
// the native popup stay manual verification (AC-E31). AC-E23 (travel
// dates) is untouched.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, mock } from "node:test";

/** Real `Math.random`, restored after the roulette doubles (Q-E03). */
const originalRandom = Math.random;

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
    // MP-T04 (extensión mínima del arnés, waiver Q-E06): objeto
    // `style` plano para que `applyMapTransform`/`setMapPanning` puedan
    // escribir la transformación como lo haría un DOM real.
    this.style = {};
    // MP-T04 (extensión mínima, waiver Q-E06): opciones pasadas a
    // `addEventListener`, para poder afirmar `{ passive: false }` en la
    // rueda del mapa. La forma de `listeners` no cambia.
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

  // MP-T04: registra también las opciones (extensión anotada arriba,
  // waiver Q-E06); el resto del arnés las sigue ignorando.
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

/** `window.matchMedia` double (Q-E03, AC-E12). */
let reducedMotion = true;

globalThis.window = {
  matchMedia: (query) => ({
    matches: reducedMotion && String(query).includes("prefers-reduced-motion"),
    media: String(query),
  }),
  confirm: () => true,
};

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
    id: "cat_routes",
    name: "Rutas y Aventuras",
    modalType: "general",
    isSystem: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "cat_gastronomy",
    name: "Gastronomía",
    modalType: "general",
    isSystem: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "cat_sports_shows",
    name: "Deporte y Espectáculos",
    modalType: "general",
    isSystem: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "cat_challenges_other",
    name: "Retos y Otros",
    modalType: "general",
    isSystem: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
];

const calls = {
  seedExperienceCategories: 0,
  migrateLegacyExperiences: 0,
  listExperienceCategories: 0,
  listExperiences: [],
  addExperience: [],
  updateExperience: [],
  deleteExperience: [],
  setExperienceStatus: [],
  upsertExperienceCategory: [],
  renameExperienceCategory: [],
  deleteExperienceCategory: [],
  upsertRecentArtist: [],
};

function resetCalls() {
  calls.seedExperienceCategories = 0;
  calls.migrateLegacyExperiences = 0;
  calls.listExperienceCategories = 0;
  calls.listExperiences = [];
  calls.addExperience = [];
  calls.updateExperience = [];
  calls.deleteExperience = [];
  calls.setExperienceStatus = [];
  calls.upsertExperienceCategory = [];
  calls.renameExperienceCategory = [];
  calls.deleteExperienceCategory = [];
  calls.upsertRecentArtist = [];
  store.recentArtists = [];
}

const store = { categories: [], experiences: [], recentArtists: [] };

function cloneExperience(raw) {
  return {
    ...raw,
    travelData: raw.travelData ? { ...raw.travelData } : null,
    concertData: raw.concertData
      ? {
          ...raw.concertData,
          artists: (raw.concertData.artists ?? []).map((artist) => ({
            ...artist,
          })),
        }
      : null,
  };
}

const REPO_URL = new URL(
  "../../js/experiences/experiencesRepository.js",
  import.meta.url
).href;

const API_URL = new URL(
  "../../js/experiences/experiencesApiClient.js",
  import.meta.url
).href;

// The repository is replaced wholesale, so `js/firebase.js` is never
// loaded (Q-E03). The view only sees this in-memory store.
//
// Why not reuse `tests/experiences/helpers.mjs`? That helper is the
// Firestore in-memory double for repository-level suites: it keeps the
// real repository, its document paths and its seed/migration behaviour.
// The view suite only needs to observe what the view *calls*, so it
// uses lightweight view-level doubles (a plain store plus call
// counters) instead of replaying the whole repository contract.
mock.module(REPO_URL, {
  namedExports: {
    OTHER_CATEGORY_ID: "cat_challenges_other",
    seedExperienceCategories: async () => {
      calls.seedExperienceCategories += 1;
    },
    migrateLegacyExperiences: async () => {
      calls.migrateLegacyExperiences += 1;
      return { migrated: 0 };
    },
    listExperienceCategories: async () => {
      calls.listExperienceCategories += 1;
      return store.categories.map((category) => ({ ...category }));
    },
    upsertExperienceCategory: async (input) => {
      calls.upsertExperienceCategory.push({ ...input });
      return { ...input, isSystem: false };
    },
    renameExperienceCategory: async (categoryId, name) => {
      calls.renameExperienceCategory.push({ categoryId, name });
    },
    deleteExperienceCategory: async (categoryId) => {
      calls.deleteExperienceCategory.push(categoryId);
      return { reassigned: 0 };
    },
    listExperiences: async (filters = {}) => {
      calls.listExperiences.push({ ...filters });
      return store.experiences.map(cloneExperience);
    },
    addExperience: async (input) => {
      calls.addExperience.push({ ...input });
      const created = cloneExperience({
        ...input,
        id: `added-${calls.addExperience.length}`,
        createdAt: "2026-06-01T09:00:00.000Z",
        updatedAt: "2026-06-01T09:00:00.000Z",
      });
      store.experiences.push(created);
      return created;
    },
    updateExperience: async (expId, patch) => {
      calls.updateExperience.push({ expId, patch: { ...patch } });
      const target = store.experiences.find(
        (experience) => experience.id === expId
      );
      if (target) Object.assign(target, cloneExperience({ ...target, ...patch }));
    },
    deleteExperience: async (expId) => {
      calls.deleteExperience.push(expId);
      store.experiences = store.experiences.filter(
        (experience) => experience.id !== expId
      );
    },
    setExperienceStatus: async (expId, status) => {
      calls.setExperienceStatus.push({ id: expId, status });
      const target = store.experiences.find(
        (experience) => experience.id === expId
      );
      if (target) {
        target.status = status;
        if (status === "done" && target.concertData) {
          target.concertData = {
            ...target.concertData,
            ticketStatus: "attended",
          };
        }
      }
    },
    // Cache of recent artists (REQ-UI-01): the view only reads it and
    // refreshes it on selection, so a plain in-memory list is enough.
    getRecentArtists: async () => store.recentArtists.map((entry) => ({ ...entry })),
    upsertRecentArtist: async (uid, entry) => {
      calls.upsertRecentArtist.push({ uid, entry: { ...entry } });
    },
  },
});

// No external network either: the searches of the city and the artist
// double resolve locally (Q-E03).
mock.module(API_URL, {
  namedExports: {
    GEOCODING_UNAVAILABLE: "GEOCODING_UNAVAILABLE",
    searchCities: async () => [],
    searchArtists: async () => ({ ok: true, kind: "success", artists: [] }),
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
// through its own `./experiencesRepository.js` / `./experiencesApiClient.js`
// specifiers).
const { mountExperiences, unmountExperiences } = await import(
  "../../js/experiences/experiencesView.js"
);

/* ------------------------------------------------------------------ */
/* Store fixtures (AC-E14, AC-E12)                                      */
/* ------------------------------------------------------------------ */

/** Six mixed experiences for the combinable filters (AC-E14). */
const MIXED = [
  {
    id: "exp_travel",
    title: "Viaje a París",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-03-10",
    endDate: "2026-03-15",
    daysCount: 6,
    cost: 500,
    currency: "EUR",
    rating: 9,
    companions: "Ana",
    notes: "Ruta por el centro",
    imageUrl: null,
    isRepeatable: false,
    travelData: {
      city: "París",
      country: "Francia",
      countryCode: "FR",
      lat: 48.85,
      lon: 2.35,
      transport: "avión",
    },
    concertData: null,
    createdAt: "2026-01-06T09:00:00.000Z",
    updatedAt: "2026-01-06T09:00:00.000Z",
  },
  {
    id: "exp_stadium_a",
    title: "Concierto de los Planetas",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    startDate: "2026-04-01",
    endDate: null,
    daysCount: null,
    cost: 120,
    currency: "EUR",
    rating: 8,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: {
      artists: [
        { id: "11", name: "Los Planetas", source: "discogs", imageUrl: null },
      ],
      venue: "Estadio Metropolitano",
      city: "Madrid",
      tourName: null,
      ticketStatus: "attended",
      favoriteSong: null,
      setlistUrl: null,
    },
    createdAt: "2026-01-03T09:00:00.000Z",
    updatedAt: "2026-01-03T09:00:00.000Z",
  },
  {
    id: "exp_stadium_b",
    title: "Concierto del Norte",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    startDate: "2026-04-02",
    endDate: null,
    daysCount: null,
    cost: null,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: {
      artists: [
        { id: "22", name: "Viento Norte", source: "discogs", imageUrl: null },
      ],
      venue: "Estadio Municipal",
      city: "Bilbao",
      tourName: null,
      ticketStatus: "attended",
      favoriteSong: null,
      setlistUrl: null,
    },
    createdAt: "2026-01-04T09:00:00.000Z",
    updatedAt: "2026-01-04T09:00:00.000Z",
  },
  {
    id: "exp_stadium_c",
    title: "Concierto de la Cerámica",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    startDate: "2026-04-03",
    endDate: null,
    daysCount: null,
    cost: 50,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: {
      artists: [
        { id: "33", name: "Radio Árbol", source: "manual", imageUrl: null },
      ],
      venue: "Estadio de la Cerámica",
      city: "Villarreal",
      tourName: null,
      ticketStatus: "attended",
      favoriteSong: null,
      setlistUrl: null,
    },
    createdAt: "2026-01-05T09:00:00.000Z",
    updatedAt: "2026-01-05T09:00:00.000Z",
  },
  {
    id: "exp_stadium_ticket",
    title: "Concierto pendiente",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    startDate: "2026-05-01",
    endDate: null,
    daysCount: null,
    cost: 80,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: {
      artists: [
        { id: "44", name: "The Primitives", source: "discogs", imageUrl: null },
      ],
      venue: "Estadio Santiago Bernabéu",
      city: "Madrid",
      tourName: null,
      ticketStatus: "attended",
      favoriteSong: null,
      setlistUrl: null,
    },
    createdAt: "2026-01-02T09:00:00.000Z",
    updatedAt: "2026-01-02T09:00:00.000Z",
  },
  {
    id: "exp_general",
    title: "Cena de azienda",
    categoryId: "cat_gastronomy",
    modalType: "general",
    status: "done",
    startDate: "2026-02-14",
    endDate: null,
    daysCount: null,
    cost: 20,
    currency: "EUR",
    rating: 7,
    companions: "Equipo",
    notes: "Cena junto al estadio",
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: null,
    createdAt: "2026-01-01T09:00:00.000Z",
    updatedAt: "2026-01-01T09:00:00.000Z",
  },
];

/** Four pending experiences with the costs of AC-E12 (80, 120, 500, null). */
const PENDING = [
  {
    id: "exp_pending_trip",
    title: "Escapada a Toledo",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    startDate: null,
    endDate: null,
    daysCount: null,
    cost: 80,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: {
      city: "Toledo",
      country: "España",
      countryCode: "ES",
      lat: null,
      lon: null,
      transport: null,
    },
    concertData: null,
    createdAt: "2026-02-01T09:00:00.000Z",
    updatedAt: "2026-02-01T09:00:00.000Z",
  },
  {
    id: "exp_pending_concert",
    title: "Concierto en el estadio",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    startDate: null,
    endDate: null,
    daysCount: null,
    cost: 120,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: {
      artists: [
        { id: "55", name: "Festival Ruido", source: "discogs", imageUrl: null },
      ],
      venue: "Estadio Gran Canaria",
      city: "Las Palmas",
      tourName: null,
      ticketStatus: "pending_ticket",
      favoriteSong: null,
      setlistUrl: null,
    },
    createdAt: "2026-02-02T09:00:00.000Z",
    updatedAt: "2026-02-02T09:00:00.000Z",
  },
  {
    id: "exp_pending_gastro",
    title: "Cena gourmet",
    categoryId: "cat_gastronomy",
    modalType: "general",
    status: "wishlist",
    startDate: null,
    endDate: null,
    daysCount: null,
    cost: 500,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: null,
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: null,
    createdAt: "2026-02-03T09:00:00.000Z",
    updatedAt: "2026-02-03T09:00:00.000Z",
  },
  {
    id: "exp_pending_route",
    title: "Ruta sin coste",
    categoryId: "cat_routes",
    modalType: "general",
    status: "wishlist",
    startDate: null,
    endDate: null,
    daysCount: null,
    cost: null,
    currency: "EUR",
    rating: null,
    companions: null,
    notes: "Subida al pico",
    imageUrl: null,
    isRepeatable: false,
    travelData: null,
    concertData: null,
    createdAt: "2026-02-04T09:00:00.000Z",
    updatedAt: "2026-02-04T09:00:00.000Z",
  },
];

/* ------------------------------------------------------------------ */
/* Mount/unmount helpers                                                */
/* ------------------------------------------------------------------ */

let mounted = false;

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

  section.appendChild(make("experiences-roulette-open", "button", {
    hidden: true,
  }));
}

async function mountView({ categories = CATEGORY_SEED, experiences = [] } = {}) {
  if (mounted) unmountExperiences();
  resetCalls();
  store.categories = categories.map((category) => ({ ...category }));
  store.experiences = experiences.map(cloneExperience);
  buildDom();
  mountExperiences();
  mounted = true;
  await flush();
}

after(() => {
  if (mounted) unmountExperiences();
  mounted = false;
  Math.random = originalRandom;
});

/* ------------------------------------------------------------------ */
/* Small assertion helpers                                             */
/* ------------------------------------------------------------------ */

/** Ids of the rendered cards, in display order. */
function cardIds() {
  return [...byId("experiences-list").children].map((card) => card.dataset.id);
}

/** Text of the title of the roulette result ("" when there is none). */
function resultTitle() {
  const title = byId("experiences-roulette-result").children[0];
  return title ? title.textContent : "";
}

function resultMeta() {
  const meta = byId("experiences-roulette-result").children[1];
  return meta ? meta.textContent : "";
}

/** First descendant matching a predicate. */
function findDescendant(root, predicate) {
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (predicate(child)) return child;
      const nested = walk(child);
      if (nested) return nested;
    }
    return null;
  };
  return walk(root);
}

/** Label rendered for a control of `#experience-fields`. */
function labelFor(control) {
  const wrapper = control.parentNode;
  if (!wrapper) return null;
  return (
    wrapper.children.find(
      (child) => child.tagName === "LABEL" && child.htmlFor === control.id
    ) ?? null
  );
}

const eur = (value) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" })
    .format(value);

/** Slice of the element that declares `id`, out of `index.html`. */
function elementHtml(html, id) {
  const at = html.indexOf(`id="${id}"`);
  assert.ok(at >= 0, `falta #${id} en index.html`);
  const start = html.lastIndexOf("<", at);
  const end = html.indexOf("</", at);
  assert.ok(end > at, `#${id} no está cerrado en index.html`);
  return html.slice(start, end + "</button>".length);
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

test("AC-E03 · index.html declares the dialog controls with their Spanish labels", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

  assert.ok(elementHtml(html, "experiences-add").includes("Nueva experiencia"));
  assert.ok(elementHtml(html, "experiences-roulette-open").includes("Modo Ruleta"));
  assert.ok(elementHtml(html, "experiences-roulette-spin").includes("Girar"));
  assert.ok(
    elementHtml(html, "experiences-roulette-again").includes("Volver a girar")
  );
  assert.ok(elementHtml(html, "experiences-roulette-edit").includes("Ver / Editar"));
  assert.ok(
    elementHtml(html, "experiences-roulette-done").includes(
      "Marcar como realizada"
    )
  );
  assert.ok(
    elementHtml(html, "experiences-roulette-empty").includes(
      "No hay experiencias pendientes para la ruleta"
    )
  );
});

test("AC-E03 · #experience-dialog dispatches travel, concert and general forms by modalType", async () => {
  reducedMotion = true;
  await mountView();

  // «Nueva experiencia» with no category filter ⇒ the first category
  // of the seed (`cat_travel`) drives the travel form.
  fire(byId("experiences-add"), "click");

  const dialog = byId("experience-dialog");
  assert.equal(dialog.open, true, "el diálogo se abre");
  assert.equal(
    byId("experience-dialog-title").textContent,
    "Nueva experiencia",
    "título en español"
  );

  const fields = byId("experience-fields");
  assert.equal(fields.dataset.modalType, "travel", "formulario de viaje");

  for (const id of [
    "experience-city-search",
    "experience-city-manual",
    "experience-transport",
    "experience-end-date",
    "experience-days-count",
  ]) {
    assert.ok(byId(id), `el formulario de viaje renderiza #${id}`);
  }
  assert.equal(byId("experience-artist-search"), null, "sin buscador de artistas");
  assert.equal(byId("experience-repeatable"), null, "sin casilla repetible");

  const categorySelect = byId("experience-category");
  assert.deepEqual(
    categorySelect.options.map((item) => item.value),
    CATEGORY_SEED.map((category) => category.id),
    "las 6 categorías del seed (DB-E01)"
  );
  assert.deepEqual(
    categorySelect.options.map((item) => item.textContent),
    [
      "Viajes",
      "Conciertos y Festivales",
      "Rutas y Aventuras",
      "Gastronomía",
      "Deporte y Espectáculos",
      "Retos y Otros",
    ],
    "nombres en español con tildes"
  );
  assert.equal(categorySelect.value, "cat_travel");
  assert.equal(labelFor(categorySelect).textContent, "Categoría");

  const statusSelect = byId("experience-status");
  assert.deepEqual(
    statusSelect.options.map((item) => item.textContent),
    ["Por hacer", "Realizado"],
    "estados del contrato 4.1"
  );
  assert.equal(
    byId("experience-rating").disabled,
    true,
    "sin puntuación hasta estar realizada"
  );
  assert.equal(
    labelFor(byId("experience-notes")).textContent,
    "Notas",
    "el viaje usa «Notas»"
  );

  // The concert category renders the concert form.
  categorySelect.value = "cat_concerts";
  fire(categorySelect, "change");

  assert.equal(fields.dataset.modalType, "concert", "formulario de concierto");
  for (const id of [
    "experience-artist-search",
    "experience-artist-manual",
    "experience-artist-add",
    "experience-artist-chips",
    "experience-venue",
    "experience-concert-city",
    "experience-tour-name",
    "experience-ticket-status",
    "experience-favorite-song",
    "experience-setlist-url",
  ]) {
    assert.ok(byId(id), `el formulario de concierto renderiza #${id}`);
  }
  assert.equal(byId("experience-city-search"), null, "sin buscador de ciudades");
  assert.equal(byId("experience-end-date"), null, "sin fecha de fin");
  assert.equal(byId("experience-repeatable"), null);
  assert.deepEqual(
    byId("experience-ticket-status").options.map((item) => item.textContent),
    ["Sin entrada", "Entrada comprada", "Asistido"],
    "etiquetas de la entrada"
  );
  assert.equal(labelFor(byId("experience-notes")).textContent, "Notas");

  // The general category renders the general form.
  const concertSelect = byId("experience-category");
  concertSelect.value = "cat_routes";
  fire(concertSelect, "change");

  assert.equal(fields.dataset.modalType, "general", "formulario general");
  assert.ok(byId("experience-repeatable"), "casilla «Es repetible»");
  assert.equal(byId("experience-city-search"), null);
  assert.equal(byId("experience-artist-search"), null);
  assert.equal(byId("experience-end-date"), null);
  assert.equal(labelFor(byId("experience-repeatable")).textContent, "Es repetible");
  assert.equal(
    labelFor(byId("experience-notes")).textContent,
    "Ubicación y notas",
    "el formulario general guarda la ubicación libre en las notas"
  );

  unmountExperiences();
  mounted = false;
});

test("AC-E14 · combinable filters drive the rendered list, cost order keeps nulls last and «reciente» reorders", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });

  reducedMotion = true;
  await mountView({ experiences: MIXED });

  // Default order: «reciente» (createdAt desc).
  assert.deepEqual(cardIds(), [
    "exp_travel",
    "exp_stadium_c",
    "exp_stadium_b",
    "exp_stadium_a",
    "exp_stadium_ticket",
    "exp_general",
  ]);
  assert.equal(
    byId("experiences-count").textContent,
    "6 experiencias",
    "contador en español"
  );
  assert.equal(
    byId("experiences-filter-ticket").parentNode.hidden,
    true,
    "el filtro de entrada solo aparece con una categoría de conciertos"
  );

  // Estado `done` → the pending concert leaves the list.
  const statusSelect = byId("experiences-filter-status");
  statusSelect.value = "done";
  fire(statusSelect, "change");
  await flush();
  assert.equal(
    cardIds().includes("exp_stadium_ticket"),
    false,
    "el filtro de estado participa"
  );

  // Categoría `cat_concerts` → the travel and the general one leave.
  const categorySelect = byId("experiences-filter-category");
  categorySelect.value = "cat_concerts";
  fire(categorySelect, "change");
  await flush();
  assert.equal(
    byId("experiences-filter-ticket").parentNode.hidden,
    false,
    "el filtro de entrada se muestra con «Conciertos y Festivales»"
  );
  assert.deepEqual(cardIds(), [
    "exp_stadium_c",
    "exp_stadium_b",
    "exp_stadium_a",
  ]);

  // Ticket status `attended` → all three still match.
  const ticketSelect = byId("experiences-filter-ticket");
  ticketSelect.value = "attended";
  fire(ticketSelect, "change");
  assert.deepEqual(cardIds(), [
    "exp_stadium_c",
    "exp_stadium_b",
    "exp_stadium_a",
  ]);

  // Búsqueda «estadio» (debounce 300 ms, mock timers: no real timers).
  const search = byId("experiences-search");
  search.value = "estadio";
  fire(search, "input");
  t.mock.timers.tick(300);
  assert.deepEqual(cardIds(), [
    "exp_stadium_c",
    "exp_stadium_b",
    "exp_stadium_a",
  ]);
  assert.equal(byId("experiences-count").textContent, "3 experiencias");

  // Orden por «coste»: descendente con los `null` al final.
  const sortSelect = byId("experiences-sort");
  sortSelect.value = "cost";
  fire(sortSelect, "change");
  assert.deepEqual(
    cardIds(),
    ["exp_stadium_a", "exp_stadium_c", "exp_stadium_b"],
    "coste 120 > 50 > null al final (ALG-E05)"
  );

  // Volver a «reciente» reordena por createdAt descendente.
  sortSelect.value = "recent";
  fire(sortSelect, "change");
  assert.deepEqual(
    cardIds(),
    ["exp_stadium_c", "exp_stadium_b", "exp_stadium_a"],
    "createdAt desc"
  );

  // The text query really filters: another query yields fewer cards.
  search.value = "metropolitano";
  fire(search, "input");
  t.mock.timers.tick(300);
  assert.deepEqual(cardIds(), ["exp_stadium_a"], "solo el recinto con ese nombre");

  // Estado `wishlist` → only the pending concert survives every filter.
  search.value = "estadio";
  fire(search, "input");
  t.mock.timers.tick(300);
  statusSelect.value = "wishlist";
  fire(statusSelect, "change");
  await flush();
  assert.deepEqual(
    cardIds(),
    ["exp_stadium_ticket"],
    "estado + categoría + entrada + búsqueda combinados con AND"
  );

  unmountExperiences();
  mounted = false;
});

test("AC-E12 · the roulette pool is filtered by budget and the reduced-motion result is immediate", async (t) => {
  reducedMotion = true;
  const original = Math.random;
  Math.random = () => 0;
  // Registered first, so a failure inside the test cannot leak the
  // stub into the following tests (the explicit restore below keeps the
  // happy path readable, `t.after` covers every early exit).
  t.after(() => {
    Math.random = original;
  });

  await mountView({ experiences: PENDING });

  fire(byId("experiences-roulette-open"), "click");
  assert.equal(
    byId("experiences-roulette-dialog").open,
    true,
    "el diálogo de la ruleta se abre"
  );
  assert.equal(
    byId("experiences-roulette-category").options[0].textContent,
    "Todas",
    "filtro de categoría con «Todas»"
  );

  const budget = byId("experiences-roulette-budget");
  budget.value = "150";
  fire(budget, "input");
  assert.equal(
    byId("experiences-roulette-empty").hidden,
    true,
    "con presupuesto hay elegibles"
  );

  const spin = byId("experiences-roulette-spin");
  const again = byId("experiences-roulette-again");
  const edit = byId("experiences-roulette-edit");
  const done = byId("experiences-roulette-done");
  const stage = byId("experiences-roulette-stage");

  // `random = 0` ⇒ the first eligible one (80 €).
  fire(spin, "click");
  assert.equal(
    resultTitle(),
    "Escapada a Toledo",
    "primer elegible del pool [80, 120]"
  );
  assert.ok(resultMeta().includes(eur(80)), "coste en euros es-ES");
  assert.ok(
    resultMeta().includes("Toledo, España"),
    "ubicación del viaje en el resultado"
  );
  assert.equal(
    stage.classList.contains("roulette--spinning"),
    false,
    "con prefers-reduced-motion no queda la animación"
  );
  assert.equal(edit.hidden, false, "«Ver / Editar» activo");
  assert.equal(done.hidden, false, "«Marcar como realizada» activo");
  assert.equal(again.hidden, false, "«Volver a girar» activo");
  assert.equal(spin.disabled, false, "el botón «Girar» vuelve a operativo");

  // «Volver a girar» excludes the current result while the pool has
  // more than one candidate (ALG-E09): `random = 0` now yields 120 €.
  fire(again, "click");
  assert.equal(
    resultTitle(),
    "Concierto en el estadio",
    "«Volver a girar» excluye el resultado actual"
  );
  assert.ok(resultMeta().includes(eur(120)));

  // A fresh spin with `random ≈ 1` lands on the last candidate: the
  // pool is exactly `[80, 120]` (500 € and `null` excluded).
  Math.random = () => 0.999999;
  fire(spin, "click");
  assert.equal(
    resultTitle(),
    "Concierto en el estadio",
    "el pool filtrado por presupuesto tiene exactamente 2 elementos"
  );

  // Without budget every pending experience is eligible again.
  budget.value = "";
  fire(budget, "input");
  fire(spin, "click");
  assert.equal(
    resultTitle(),
    "Ruta sin coste",
    "sin presupuesto también entran los 500 € y el coste null"
  );
  assert.ok(resultMeta().includes("Sin coste"), "«Sin coste» en español");

  // A budget below every cost empties the pool.
  budget.value = "70";
  fire(budget, "input");
  assert.equal(byId("experiences-roulette-empty").hidden, false);
  assert.equal(
    byId("experiences-roulette-empty").textContent,
    "No hay experiencias pendientes para la ruleta",
    "mensaje en español sin elegibles"
  );
  fire(spin, "click");
  assert.equal(
    byId("experiences-roulette-result").children.length,
    0,
    "sin pool no hay resultado"
  );

  Math.random = original;
  unmountExperiences();
  mounted = false;
});

test("AC-E12 · without reduced motion the spin resolves after ~1.2 s of mock timers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });

  reducedMotion = false;
  const original = Math.random;
  Math.random = () => 0;
  // See above: `t.after` restores the stub on every exit path.
  t.after(() => {
    Math.random = original;
  });

  await mountView({ experiences: PENDING });

  fire(byId("experiences-roulette-open"), "click");

  const spin = byId("experiences-roulette-spin");
  const stage = byId("experiences-roulette-stage");
  fire(spin, "click");

  assert.equal(
    byId("experiences-roulette-result").children.length,
    1,
    "durante la animación solo está «Girando…»"
  );
  assert.equal(
    byId("experiences-roulette-result").children[0].textContent,
    "Girando…",
    "estado intermedio en español"
  );
  assert.equal(
    stage.classList.contains("roulette--spinning"),
    true,
    "la clase de la animación está activa"
  );
  assert.equal(spin.disabled, true, "«Girar» bloqueado durante el giro");

  t.mock.timers.tick(1200);

  assert.equal(resultTitle(), "Escapada a Toledo", "resultado tras 1,2 s");
  assert.equal(
    stage.classList.contains("roulette--spinning"),
    false,
    "la animación termina"
  );
  assert.equal(spin.disabled, false, "«Girar» vuelve a operativo");
  assert.equal(byId("experiences-roulette-edit").hidden, false);

  Math.random = original;
  reducedMotion = true;
  unmountExperiences();
  mounted = false;
});

test("AC-E12 · «Marcar como realizada» goes through setExperienceStatus and refreshes the list", async (t) => {
  reducedMotion = true;
  const original = Math.random;
  Math.random = () => 0;
  // Restore on every exit path, even a failing assertion.
  t.after(() => {
    Math.random = original;
  });

  await mountView({ experiences: PENDING });

  fire(byId("experiences-roulette-open"), "click");
  const budget = byId("experiences-roulette-budget");
  budget.value = "150";
  fire(budget, "input");
  fire(byId("experiences-roulette-spin"), "click");
  assert.equal(resultTitle(), "Escapada a Toledo");

  fire(byId("experiences-roulette-done"), "click");
  await flush();

  assert.deepEqual(
    calls.setExperienceStatus,
    [{ id: "exp_pending_trip", status: "done" }],
    "la transición delega en setExperienceStatus"
  );
  assert.equal(
    byId("experiences-roulette-dialog").open,
    false,
    "el diálogo se cierra"
  );
  assert.equal(
    byId("experiences-status").textContent,
    "Experiencia marcada como realizada.",
    "aviso en español"
  );

  // The list refreshed: the card flips to «Realizado».
  const card = byId("experiences-list").children.find(
    (node) => node.dataset.id === "exp_pending_trip"
  );
  assert.ok(card, "la tarjeta sigue en la lista");
  assert.equal(card.dataset.status, "done");
  const statusButton = findDescendant(
    card,
    (node) => node.dataset && node.dataset.experienceAction === "status"
  );
  assert.equal(
    statusButton.textContent,
    "Marcar como por hacer",
    "la tarjeta refleja el nuevo estado"
  );

  // The pending one left the roulette pool.
  fire(byId("experiences-roulette-open"), "click");
  budget.value = "150";
  fire(budget, "input");
  fire(byId("experiences-roulette-spin"), "click");
  assert.equal(
    resultTitle(),
    "Concierto en el estadio",
    "el pendiente realizado ya no está en la ruleta"
  );

  Math.random = original;
  unmountExperiences();
  mounted = false;
});

test("AC-E14 · «Ver / Editar» reopens the dialog and the card actions call setExperienceStatus", async (t) => {
  reducedMotion = true;
  const original = Math.random;
  Math.random = () => 0;
  // Restore on every exit path, even a failing assertion.
  t.after(() => {
    Math.random = original;
  });

  await mountView({ experiences: PENDING });

  // «Ver / Editar» opens the dialog in edit mode, with no write.
  fire(byId("experiences-roulette-open"), "click");
  const budget = byId("experiences-roulette-budget");
  budget.value = "150";
  fire(budget, "input");
  fire(byId("experiences-roulette-spin"), "click");
  assert.equal(resultTitle(), "Escapada a Toledo");

  fire(byId("experiences-roulette-edit"), "click");
  await flush();

  assert.equal(
    byId("experiences-roulette-dialog").open,
    false,
    "la ruleta se cierra"
  );
  assert.equal(byId("experience-dialog").open, true, "el diálogo se abre");
  assert.equal(
    byId("experience-dialog-title").textContent,
    "Editar experiencia",
    "modo edición en español"
  );
  assert.equal(
    byId("experience-title").value,
    "Escapada a Toledo",
    "el título viene del resultado"
  );
  assert.deepEqual(calls.setExperienceStatus, [], "no cambia el estado");
  assert.deepEqual(calls.addExperience, [], "no crea nada");
  assert.deepEqual(calls.updateExperience, [], "no guarda nada");

  fire(byId("experience-cancel"), "click");
  assert.equal(byId("experience-dialog").open, false);

  // Card action «Marcar como realizado» → setExperienceStatus.
  const firstCard = byId("experiences-list").children.find(
    (node) => node.dataset.id === "exp_pending_trip"
  );
  assert.ok(firstCard, "la tarjeta del viaje pendiente está renderizada");
  const statusButton = findDescendant(
    firstCard,
    (node) => node.dataset && node.dataset.experienceAction === "status"
  );
  assert.equal(
    statusButton.textContent,
    "Marcar como realizado",
    "etiqueta en español de la tarjeta"
  );

  fire(statusButton, "click");
  await flush();

  assert.deepEqual(
    calls.setExperienceStatus,
    [{ id: "exp_pending_trip", status: "done" }],
    "la tarjeta delega en setExperienceStatus"
  );
  assert.equal(
    byId("experiences-status").textContent,
    "Experiencia marcada como realizada.",
    "aviso en español"
  );

  // Card action «Editar» reopens the dialog for that experience.
  const card = byId("experiences-list").children.find(
    (node) => node.dataset.id === "exp_pending_trip"
  );
  const editButton = findDescendant(
    card,
    (node) => node.dataset && node.dataset.experienceAction === "edit"
  );
  assert.equal(editButton.textContent, "Editar");
  fire(editButton, "click");
  assert.equal(byId("experience-dialog").open, true);
  assert.equal(
    byId("experience-dialog-title").textContent,
    "Editar experiencia"
  );
  assert.equal(
    byId("experience-title").value,
    "Escapada a Toledo",
    "el formulario se precarga con los datos"
  );

  Math.random = original;
  unmountExperiences();
  mounted = false;
});

/* ------------------------------------------------------------------ */
/* OSM-T07 (AC-E26 · AC-E27 · AC-E28): mapa Leaflet y degradación con doble `window.L` (Q-E07)                */
/* ------------------------------------------------------------------ */

/**
 * Leaflet double of the view suite: `L.map` records the container and
 * the 6 options, `setView` / `invalidateSize` / `remove` are spies and
 * `L.geoJSON` keeps every feature layer with its click handlers, so
 * the wiring of §4.3 is observable without a real Leaflet DOM (Q-E07).
 * @returns {{ state: any, L: any }}
 */
function createLeafletDouble() {
  const state = {
    mapCalls: [],
    setViewCalls: [],
    invalidateSizeCalls: 0,
    invalidateSizePanelHidden: null,
    removeCalls: 0,
    featureLayers: [],
  };

  /** Layer double of one GeoJSON feature: handlers + light popup. */
  const makeFeatureLayer = (feature) => {
    const handlers = new Map();
    const layer = {
      feature,
      appliedStyle: null,
      popupLabel: null,
      popupOpenCount: 0,
      on(type, handler) {
        if (!handlers.has(type)) handlers.set(type, []);
        handlers.get(type).push(handler);
      },
      bindPopup(label) {
        layer.popupLabel = label;
        return {
          openPopup() {
            layer.popupOpenCount += 1;
            return this;
          },
        };
      },
      fire(type) {
        for (const handler of handlers.get(type) ?? []) handler();
      },
    };
    state.featureLayers.push(layer);
    return layer;
  };

  const L = {
    map(container, options) {
      state.mapCalls.push({ container, options });
      return {
        setView(center, zoom) {
          state.setViewCalls.push({ center: [...center], zoom });
          return this;
        },
        invalidateSize() {
          state.invalidateSizeCalls += 1;
          // Q-E08: recorded once the panel is already visible.
          const panel = byId("experiences-panel-map");
          state.invalidateSizePanelHidden = panel ? panel.hidden : null;
          return this;
        },
        remove() {
          state.removeCalls += 1;
          return this;
        },
      };
    },
    tileLayer: () => ({ addTo: () => undefined }),
    control: { zoom: () => ({ addTo: () => undefined }) },
    marker: () => ({ bindTooltip: () => undefined, on: () => undefined }),
    layerGroup: () => ({
      addTo: () => undefined,
      addLayer: () => undefined,
      clearLayers: () => undefined,
    }),
    geoJSON(data, options = {}) {
      const layers = [];
      for (const feature of (data && data.features) || []) {
        const layer = makeFeatureLayer(feature);
        if (typeof options.style === "function") {
          layer.appliedStyle = options.style(feature);
        }
        layers.push(layer);
        if (typeof options.onEachFeature === "function") {
          options.onEachFeature(feature, layer);
        }
      }
      return {
        addTo: () => undefined,
        setStyle: (styleFn) => {
          for (const layer of layers) layer.appliedStyle = styleFn(layer.feature);
        },
        eachLayer: (callback) => {
          for (const layer of layers) callback(layer);
        },
      };
    },
  };

  return { state, L };
}

/**
 * Installs the double as `window.L` and restores the previous value
 * when the test finishes (waiver Q-E07).
 * @param {import("node:test").TestContext} t
 * @returns {{ state: any, L: any }}
 */
function installLeafletDouble(t) {
  const double = createLeafletDouble();
  const previous = globalThis.window.L;
  globalThis.window.L = double.L;
  t.after(() => {
    if (previous === undefined) delete globalThis.window.L;
    else globalThis.window.L = previous;
  });
  return double;
}

test("AC-E27 · L.map se invoca una sola vez con las 6 opciones e invalidateSize() tras activar la pestaña", async (t) => {
  const double = installLeafletDouble(t);
  reducedMotion = true;
  await mountView({ experiences: MIXED });

  fire(byId("experiences-tab-map"), "click");

  assert.equal(double.state.mapCalls.length, 1, "un solo L.map al activar la pestaña");
  assert.equal(
    double.state.mapCalls[0].container,
    byId("experiences-map"),
    "montado sobre #experiences-map"
  );
  assert.deepEqual(
    double.state.mapCalls[0].options,
    {
      maxBounds: [
        [-85, -180],
        [85, 180],
      ],
      maxBoundsViscosity: 1.0,
      minZoom: 2,
      maxZoom: 12,
      worldCopyJump: false,
      zoomControl: false,
    },
    "las 6 opciones exactas de L.map (REQ-E17)"
  );
  assert.equal(double.state.setViewCalls.length, 1, "setView exactamente una vez");
  assert.deepEqual(
    double.state.setViewCalls[0],
    { center: [20, 0], zoom: 2 },
    "vista inicial [20, 0] zoom 2"
  );
  assert.ok(
    double.state.invalidateSizeCalls >= 1,
    "invalidateSize() tras activar la pestaña (Q-E08)"
  );
  assert.equal(
    double.state.invalidateSizePanelHidden,
    false,
    "invalidateSize() se llama con el panel ya visible"
  );

  // Reactivar la pestaña no recrea el mapa ni resetea la vista.
  fire(byId("experiences-tab-map"), "click");
  assert.equal(double.state.mapCalls.length, 1, "sigue habiendo un solo L.map");
  assert.equal(double.state.setViewCalls.length, 1, "la vista no se resetea");

  unmountExperiences();
  assert.equal(double.state.removeCalls, 1, "unmountExperiences llama a map.remove()");
  mounted = false;
});

test("AC-E26 · con window.L undefined la vista muestra el aviso de degradación sin excepción", async (t) => {
  delete globalThis.window.L;
  t.after(() => {
    delete globalThis.window.L;
  });
  reducedMotion = true;
  await mountView({ experiences: MIXED });

  // Sin ninguna excepción al abrir «Mapa y Países» (CDN caído/bloqueado).
  fire(byId("experiences-tab-map"), "click");

  const container = byId("experiences-map");
  assert.ok(container, "el contenedor del mapa existe");
  const notices = container.querySelectorAll('[role="status"]');
  assert.equal(notices.length, 1, "un único aviso de degradación");
  assert.equal(
    notices[0].textContent,
    "El mapa no está disponible en este momento",
    "aviso en español (UI-E13)"
  );

  // El atlas de banderas y las estadísticas siguen operativos.
  assert.ok(
    byId("experiences-flags").children.length > 0,
    "el atlas de banderas sigue pintado"
  );
  assert.notEqual(
    byId("experiences-stats-travel-countries").textContent,
    "",
    "las estadísticas siguen pintadas"
  );

  // Y el modal del país sigue abriéndose desde una bandera visitada.
  const flag = byId("experiences-flags").querySelectorAll(
    '[data-country-code="FR"]'
  )[0];
  assert.ok(flag, "la bandera de Francia está en el atlas");
  fire(flag, "click");
  assert.equal(
    byId("experiences-country-dialog").open,
    true,
    "el modal se abre desde la bandera visitada"
  );
  assert.equal(byId("experiences-country-name").textContent, "Francia");

  unmountExperiences();
  mounted = false;
});

test("AC-E28 · el clic de una feature visitada llama a openCountryDialog y el de una pendiente no", async (t) => {
  const double = installLeafletDouble(t);
  reducedMotion = true;
  await mountView({ experiences: MIXED });

  fire(byId("experiences-tab-map"), "click");
  assert.equal(double.state.mapCalls.length, 1, "el mapa está montado");

  const layerOf = (iso) =>
    double.state.featureLayers.find(
      (layer) =>
        layer.feature &&
        layer.feature.properties &&
        layer.feature.properties.iso_a2 === iso
    );
  const fr = layerOf("FR");
  const de = layerOf("DE");
  assert.ok(fr && de, "las features FR y DE registraron su handler de clic");

  const dialog = byId("experiences-country-dialog");

  // Visitado ⇒ el clic enlaza con el detalle del país (§4.3, UI-E14).
  fr.fire("click");
  assert.equal(dialog.open, true, "el clic visitado abre #experiences-country-dialog");
  assert.equal(byId("experiences-country-name").textContent, "Francia");
  dialog.close();

  // Pendiente ⇒ popup ligero, sin abrir el modal.
  de.fire("click");
  assert.equal(dialog.open, false, "el clic pendiente NO abre el modal");
  assert.equal(de.popupLabel, "Alemania", "popup ligero con el nombre en español");
  assert.equal(de.popupOpenCount, 1, "el popup ligero se abre");

  unmountExperiences();
  mounted = false;
});

/* ------------------------------------------------------------------ */
/* AC-E23 (intacto): fechas del formulario de viaje                     */
/* ------------------------------------------------------------------ */

test("AC-E23: el formulario de viaje agrupa las fechas, avisa «6 días» y rechaza el rango invertido", async () => {
  reducedMotion = true;
  await mountView();

  fire(byId("experiences-add"), "click");
  const fields = byId("experience-fields");
  assert.equal(fields.dataset.modalType, "travel", "formulario de viaje");

  const children = [...fields.children];
  const indexOfId = (id) =>
    children.findIndex(
      (child) =>
        child === byId(id) ||
        findDescendant(child, (node) => node.id === id) !== null
    );

  const startIdx = indexOfId("experience-start-date");
  const endIdx = indexOfId("experience-end-date");
  const daysIdx = indexOfId("experience-days-count");
  assert.ok(startIdx >= 0, "existe el campo de fecha de inicio");
  assert.ok(
    endIdx > startIdx,
    "existe el campo de fecha de fin después del inicio"
  );
  // Q-E06 waiver: FakeElement lacks compareDocumentPosition; child-index adjacency used
  assert.equal(
    startIdx,
    endIdx - 1,
    "inicio y fin son hermanos adyacentes (el inicio antes)"
  );
  assert.ok(daysIdx > endIdx, "el aviso de días va después de la fecha de fin");

  const startDate = byId("experience-start-date");
  const endDate = byId("experience-end-date");
  startDate.value = "2026-03-10";
  fire(startDate, "input");
  fire(startDate, "change");
  endDate.value = "2026-03-15";
  fire(endDate, "input");
  fire(endDate, "change");
  assert.ok(
    byId("experience-days-count").textContent.includes("6 días"),
    "el aviso en vivo muestra «6 días»"
  );

  // Rango invertido: se rechaza con el mensaje en español y sin guardar.
  startDate.value = "2026-03-15";
  fire(startDate, "input");
  fire(startDate, "change");
  endDate.value = "2026-03-10";
  fire(endDate, "input");
  fire(endDate, "change");

  const title = byId("experience-title");
  title.value = "Viaje con fechas invertidas";
  fire(title, "input");

  fire(byId("experience-form"), "submit");
  await flush();

  assert.ok(
    byId("experience-error").textContent.includes(
      "La fecha de fin no puede ser anterior a la fecha de inicio."
    ),
    "el mensaje de fechas aparece en el área de errores"
  );
  assert.deepEqual(calls.addExperience, [], "no se crea ninguna experiencia");

  unmountExperiences();
  mounted = false;
});