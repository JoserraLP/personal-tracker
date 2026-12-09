// =============================================================
// T-Q11 — QA de la vista de «Frases» (`js/quotes/quotesView.js`).
//
// Cubre los criterios de `openspec/changes/quotes-section/specs-delta.md`:
//
//   AC-UIQ1-1/2  `css/quotes.css`: `#quotes-grid` con 2/3/4 columnas en
//                los 3 breakpoints (móvil ≤430px, 431-1023px, ≥1024px).
//   AC-UIQ2-1   `.quote-card` con `height: 100%` y `createQuoteCard(`
//                sin renderizar `reflection` en el exterior.
//   AC-UIQ3-1   objetivos táctiles ≥44px (`.quote-card__action`,
//                `.quotes-filter`, acciones del detalle, `.quotes-form__field`,
//                `.quotes-form__action`, `.quotes-confirm__action`).
//   AC-UIQ4-1   `#quotes-detail` con `max-height: 90dvh`; `close()` y
//                retorno del foco al elemento que lo abrió.
//   AC-UIQ5-1/2 badge «Serie · Breaking Bad» (± « · T05E14»).
//   AC-UIQ6-1/2 `<details>` de la reflexión sin `open` y con las acciones
//                antes del `<details>`.
//   AC-UIQ7-1   alta con solo `text` + `sourceType` sin errores.
//   AC-UIQ8-1/2 contadores pre-filtro (2/1) estables y persistencia de
//                búsqueda/filtro entre renders.
//   AC-UIQ9-1  `index.html`: `<link rel="stylesheet" href="./css/quotes.css">`
//                y `#quotes-section` con `aria-labelledby="quotes-heading"`.
//   AC-UIQ10-1  foco dentro del modal y `aria-label` en es-ES.
//   AC-Q05-1    los 8 chips con sus etiquetas exactas.
//   AC-REQQ03-1 «Cancelar» no borra; «Eliminar» borra exactamente esa cita.
//   AC-REQQ03-2 `pendingDeleteQuoteId` / `editingQuoteId` a `null` al cerrar.
//   AC-REQQ07-1 favorito desde la tarjeta y desde el modal (valor opuesto).
//   AC-REQQ10-1 sin palabras de UI en inglés.
//   AC-D2-Q1/2  8 botones de navegación, el último `#nav-quotes`; con la
//                sección activa `aria-expanded="true"` y los otros 7 a «false».
//   AC-D3-Q1/2  `#quotes-section` oculta en reposo; `resetSections()` restaura
//                el estado vacío de la base.
//   AC-NFRQ1-1  sin imports de paquetes npm en `js/quotes/*.js`.
//   AC-NFRQ2-1  `js/app.js` sin import estático de `js/quotes/*` y con un
//                único `import()` dinámico dentro de `loadQuotesView`.
//   AC-NFRQ5-1  `<img src=x onerror=alert(1)>` se pinta como texto literal.
//
// Patrón: `readFileSync` para las aserciones de fuente + DOM falso y
// `mock.module` (flag `--experimental-test-module-mocks`) para el
// repositorio y para las vistas previas que arrastra `js/app.js`.
// Ningún fichero de aplicación se modifica.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, mock } from "node:test";

/* ------------------------------------------------------------------ */
/* Captura de consola (el ruido de `mock.module` se filtra)            */
/* ------------------------------------------------------------------ */

const consoleErrors = [];
const consoleWarns = [];
const originalError = console.error;
const originalWarn = console.warn;

function isToolingNoise(args) {
  const message = String(args[0] ?? "").replace(/^\(node:\d+\)\s+/, "");
  return message.startsWith("ExperimentalWarning:");
}

console.error = (...args) => {
  if (isToolingNoise(args)) return;
  consoleErrors.push(args.map(String).join(" "));
};
console.warn = (...args) => {
  consoleWarns.push(args.map(String).join(" "));
};

after(() => {
  console.error = originalError;
  console.warn = originalWarn;
});

/* ------------------------------------------------------------------ */
/* DOM falso                                                           */
/* ------------------------------------------------------------------ */

class FakeClassList {
  constructor() {
    this.names = new Set();
  }

  add(...values) {
    for (const value of values) this.names.add(value);
  }

  remove(...values) {
    for (const value of values) this.names.delete(value);
  }

  contains(value) {
    return this.names.has(value);
  }

  toggle(value, force) {
    if (force === true) {
      this.names.add(value);
      return true;
    }
    if (force === false) {
      this.names.delete(value);
      return false;
    }
    if (this.names.has(value)) {
      this.names.delete(value);
      return false;
    }
    this.names.add(value);
    return true;
  }
}

class FakeText {
  constructor(text) {
    this.nodeType = 3;
    this.data = String(text);
    this.parentNode = null;
  }

  get textContent() {
    return this.data;
  }

  set textContent(value) {
    this.data = value === undefined || value === null ? "" : String(value);
  }
}

/** @type {Map<string, FakeElement>} */
const registry = new Map();

function matchesSelector(node, selector) {
  const sel = String(selector).trim();
  if (!sel || node.nodeType !== 1) return false;

  const attr = /^\[([A-Za-z0-9_:.-]+)(?:=(?:'([^']*)'|"([^"]*)"|([^\]]*)))?\]$/.exec(
    sel,
  );
  if (attr) {
    const name = attr[1];
    if (!node.attrs.has(name)) return false;
    const value = attr[2] ?? attr[3] ?? attr[4];
    if (value === undefined) return true;
    return node.attrs.get(name) === value;
  }

  if (sel.startsWith(".")) {
    return node.className.split(/\s+/).includes(sel.slice(1));
  }
  if (sel.startsWith("#")) return node.id === sel.slice(1);

  return node.tagName.toLowerCase() === sel.toLowerCase();
}

class FakeElement {
  constructor(tag = "div") {
    this.tagName = String(tag).toUpperCase();
    this.nodeType = 1;
    this.id = "";
    this.className = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.open = false;
    this.type = "";
    this.src = "";
    this.alt = "";
    this.noValidate = false;
    this.children = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.style = { setProperty() {}, removeProperty() {} };
    this.classList = new FakeClassList();
    this._text = "";
  }

  get textContent() {
    if (this.children.length > 0) {
      return this.children.map((child) => child.textContent).join("");
    }
    return this._text;
  }

  set textContent(value) {
    this._text = value === undefined || value === null ? "" : String(value);
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }

  get firstChild() {
    return this.children[0] ?? null;
  }

  get lastChild() {
    return this.children[this.children.length - 1] ?? null;
  }

  get childNodes() {
    return this.children;
  }

  get options() {
    return this.children;
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const index = this.parentNode.children.indexOf(this);
    return this.parentNode.children[index + 1] ?? null;
  }

  get previousElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    for (let i = index - 1; i >= 0; i -= 1) {
      if (siblings[i].nodeType === 1) return siblings[i];
    }
    return null;
  }

  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return registry.get(node.id) === node || node === document.body;
  }

  setAttribute(name, value) {
    this.attrs.set(String(name), String(value));
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this.attrs.has(name);
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  appendChild(child) {
    this.children.push(child);
    child.parentNode = this;
    return child;
  }

  insertBefore(node, ref) {
    if (!ref) return this.appendChild(node);
    const index = this.children.indexOf(ref);
    if (index === -1) return this.appendChild(node);
    this.children.splice(index, 0, node);
    node.parentNode = this;
    return node;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  contains(other) {
    let node = other;
    while (node) {
      if (node === this) return true;
      node = node.parentNode;
    }
    return false;
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (node.nodeType === 1 && matchesSelector(node, selector)) return node;
      node = node.parentNode;
    }
    return null;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.nodeType !== 1) continue;
        if (matchesSelector(child, selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type);
    if (!list) return;
    const index = list.indexOf(handler);
    if (index !== -1) list.splice(index, 1);
  }

  dispatch(type, event) {
    const payload = event ?? createEvent(type, this);
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(payload);
    return payload;
  }

  click() {
    this.dispatch("click", createEvent("click", this));
  }

  focus() {
    document.activeElement = this;
  }

  /** `<dialog>` nativo: `showModal()` / `close()`. */
  showModal() {
    this.open = true;
    this.setAttribute("open", "");
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.removeAttribute("open");
    this.dispatch("close", createEvent("close", this));
  }
}

function createEvent(type, target) {
  return {
    type,
    target,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
  };
}

const body = new FakeElement("body");

globalThis.document = {
  getElementById: (id) => registry.get(id) ?? null,
  createElement: (tag) => new FakeElement(tag),
  createTextNode: (text) => new FakeText(text),
  body,
  activeElement: null,
};
globalThis.Element = FakeElement;
globalThis.HTMLElement = FakeElement;

/* ------------------------------------------------------------------ */
/* Dobles de los módulos (flag `--experimental-test-module-mocks`)     */
/* ------------------------------------------------------------------ */

const UID = "uid-quotes-qa";

/** Repositorio en memoria + registro de llamadas. */
let store = [];
const calls = {
  list: [],
  create: [],
  update: [],
  remove: [],
  favorite: [],
};

function resetCalls() {
  calls.list.length = 0;
  calls.create.length = 0;
  calls.update.length = 0;
  calls.remove.length = 0;
  calls.favorite.length = 0;
}

mock.module(new URL("../../js/quotes/quotesRepository.js", import.meta.url).href, {
  namedExports: {
    listQuotes: async (uid) => {
      calls.list.push(uid);
      return store.map((quote) => ({ ...quote }));
    },
    createQuote: async (uid, draft) => {
      calls.create.push({ uid, draft: { ...draft } });
      const now = new Date();
      const quote = {
        id: `nueva-${store.length + 1}`,
        ...draft,
        favorite: draft.favorite === true,
        createdAt: now,
        updatedAt: now,
      };
      store.push(quote);
      return { ...quote };
    },
    updateQuote: async (uid, quoteId, patch) => {
      calls.update.push({ uid, quoteId, patch: { ...patch } });
      const index = store.findIndex((quote) => quote.id === quoteId);
      if (index === -1) return { ...quoteId };
      store[index] = { ...store[index], ...patch, updatedAt: new Date() };
      return { ...store[index] };
    },
    deleteQuote: async (uid, quoteId) => {
      calls.remove.push({ uid, quoteId });
      store = store.filter((quote) => quote.id !== quoteId);
    },
    setQuoteFavorite: async (uid, quoteId, favorite) => {
      calls.favorite.push({ uid, quoteId, favorite });
      const index = store.findIndex((quote) => quote.id === quoteId);
      if (index === -1) return { ...quoteId };
      store[index] = { ...store[index], favorite };
      return { ...store[index] };
    },
  },
});

// Vistas previas que `js/app.js` importa (o carga en diferido): sus
// dobles cortan la cadena real (Firestore) que estos criterios no tocan.
const viewDoubles = [
  ["../../js/movies/moviesView.js", { mountMovies: () => {}, unmountMovies: () => {} }],
  ["../../js/series/seriesView.js", { mountSeries: () => {}, unmountSeries: () => {} }],
  ["../../js/games/gamesView.js", { mountGames: () => {}, unmountGames: () => {} }],
  ["../../js/books/booksView.js", { mountBooks: () => {}, unmountBooks: () => {} }],
  ["../../js/vinyls/vinylsView.js", { mountVinyls: () => {}, unmountVinyls: () => {} }],
  ["../../js/wishlist/wishlistView.js", { mountWishlist: () => {}, unmountWishlist: () => {} }],
  [
    "../../js/experiences/experiencesView.js",
    { mountExperiences: () => {}, unmountExperiences: () => {} },
  ],
];

for (const [relativePath, namedExports] of viewDoubles) {
  mock.module(new URL(relativePath, import.meta.url).href, { namedExports });
}

/** Callback capturado de `watchAuthState` (la sesión se dispara a mano). */
let authCallback = null;

mock.module(new URL("../../js/firebase.js", import.meta.url).href, {
  namedExports: {
    login: async () => {},
    logout: async () => {},
    watchAuthState: (callback) => {
      authCallback = callback;
    },
  },
});

mock.module(new URL("../../js/admin/allowlistRepository.js", import.meta.url).href, {
  namedExports: {
    checkEmailAllowed: async () => true,
    listAllowedUsers: async () => [],
    addAllowedUser: async () => ({}),
    removeAllowedUser: async () => {},
  },
});

mock.module(new URL("../../js/admin/adminView.js", import.meta.url).href, {
  namedExports: { initAdminView: () => {} },
});

/* ------------------------------------------------------------------ */
/* Construcción del DOM falso (esqueleto de `index.html`)              */
/* ------------------------------------------------------------------ */

function make(
  tag,
  {
    id = "",
    className = "",
    attrs = {},
    text = "",
    hidden = false,
    parent = null,
  } = {},
) {
  const node = new FakeElement(tag);
  node.id = id;
  node.className = className;
  node.hidden = hidden;
  if (text !== "") node.textContent = text;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (id) registry.set(id, node);
  if (parent) parent.appendChild(node);
  return node;
}

const FILTER_CHIPS = [
  ["all", "Todos"],
  ["movie", "Películas"],
  ["series", "Series"],
  ["book", "Libros"],
  ["person", "Personas"],
  ["music", "Música"],
  ["other", "Otros"],
  ["favorites", "Favoritas"],
];

const SOURCE_OPTIONS = [
  ["movie", "Película"],
  ["series", "Serie"],
  ["book", "Libro"],
  ["person", "Persona"],
  ["music", "Música"],
  ["other", "Otro"],
];

function buildDom() {
  registry.clear();

  // --- Shell de la aplicación (AC-D2-Q1, AC-D3-Q1) -------------------
  for (const id of ["view-loading", "view-login", "view-allowed", "view-denied"]) {
    make("div", { id, hidden: true });
  }
  make("p", { id: "login-error", hidden: true });
  make("button", { id: "btn-login" });
  make("button", { id: "btn-logout" });
  make("button", { id: "btn-back" });
  make("img", { id: "user-photo", hidden: true });
  make("span", { id: "user-name" });
  make("span", { id: "user-email" });
  make("p", {
    id: "app-empty",
    text: "Selecciona o añade una categoría para empezar",
  });

  for (const id of [
    "nav-movies",
    "nav-series",
    "nav-games",
    "nav-books",
    "nav-vinyls",
    "nav-wishlist",
    "nav-experiences",
    "nav-quotes",
  ]) {
    make("button", {
      id,
      className: "app-nav__item",
      attrs: { type: "button", "aria-expanded": "false" },
    });
  }

  for (const id of [
    "movies-section",
    "series-section",
    "games-section",
    "books-section",
    "vinyls-section",
    "wishlist-section",
    "experiences-section",
  ]) {
    make("section", { id, hidden: true });
  }
  make("p", { id: "wishlist-error", hidden: true });
  make("p", { id: "experiences-error", hidden: true });
  make("button", { id: "experiences-roulette-open", hidden: true });

  // --- Sección de frases (T-Q07) ------------------------------------
  const section = make("section", {
    id: "quotes-section",
    className: "quotes-section",
    hidden: true,
  });

  const header = make("header", {
    className: "quotes-section__header",
    parent: section,
  });
  make("h2", { id: "quotes-heading", text: "Frases", parent: header });
  const headerActions = make("div", {
    className: "quotes-section__actions",
    parent: header,
  });
  make("button", {
    id: "quotes-add",
    className: "btn",
    attrs: { type: "button" },
    text: "Añadir frase",
    parent: headerActions,
  });

  const searchWrap = make("div", { className: "quotes-search", parent: section });
  make("input", {
    id: "quotes-search",
    className: "quotes-input",
    attrs: { type: "search", name: "query" },
    parent: searchWrap,
  });

  const filters = make("div", {
    id: "quotes-filters",
    className: "quotes-filter-bar",
    parent: section,
  });
  for (const [filterId] of FILTER_CHIPS) {
    const chip = make("button", {
      className: "quotes-filter",
      attrs: { type: "button", "data-quote-filter": filterId, "aria-pressed": "false" },
      parent: filters,
    });
    make("span", { className: "quotes-filter__count", text: "0", parent: chip });
  }

  make("div", { id: "quotes-grid", className: "quotes-grid", parent: section });

  make("p", {
    id: "quotes-empty",
    className: "quotes-empty",
    hidden: true,
    text: "Aún no has guardado ninguna frase.",
    parent: section,
  });
  make("p", {
    id: "quotes-filtered-empty",
    className: "quotes-empty",
    hidden: true,
    text: "No hay frases que coincidan con tu búsqueda.",
    parent: section,
  });
  make("p", {
    id: "quotes-favorites-empty",
    className: "quotes-empty",
    hidden: true,
    text: "Aún no tienes frases favoritas.",
    parent: section,
  });

  // --- Modal de detalle (AC-UIQ4-1, AC-UIQ6-1/2) --------------------
  const detail = make("dialog", {
    id: "quotes-detail",
    attrs: { "aria-modal": "true", "aria-labelledby": "quotes-detail-title" },
    parent: section,
  });
  const detailHeader = make("div", {
    className: "quotes-detail__header",
    parent: detail,
  });
  make("h2", {
    id: "quotes-detail-title",
    className: "quotes-detail__title",
    attrs: { tabindex: "-1" },
    text: "Frase",
    parent: detailHeader,
  });
  make("button", {
    id: "quotes-detail-close",
    className: "btn btn--secondary",
    attrs: { type: "button", "aria-label": "Cerrar el detalle de la frase" },
    text: "Cerrar",
    parent: detailHeader,
  });

  const detailBody = make("div", { className: "quotes-detail__body", parent: detail });
  make("blockquote", {
    id: "quotes-detail-text",
    className: "quotes-detail__text",
    parent: detailBody,
  });
  make("p", {
    id: "quotes-detail-author",
    className: "quotes-detail__author",
    parent: detailBody,
  });
  make("p", {
    id: "quotes-detail-source",
    className: "quotes-detail__source",
    parent: detailBody,
  });
  make("p", {
    id: "quotes-detail-date",
    className: "quotes-detail__date",
    parent: detailBody,
  });

  const detailActions = make("div", {
    className: "quotes-detail__actions",
    parent: detailBody,
  });
  make("button", {
    id: "quotes-detail-edit",
    className: "btn",
    attrs: { type: "button" },
    text: "Editar",
    parent: detailActions,
  });
  const favoriteButton = make("button", {
    id: "quotes-detail-favorite",
    className: "btn btn--secondary",
    attrs: {
      type: "button",
      "aria-pressed": "false",
      "aria-label": "Marcar la frase como favorita",
    },
    parent: detailActions,
  });
  make("span", { attrs: { "aria-hidden": "true" }, text: "★", parent: favoriteButton });
  make("span", {
    id: "quotes-detail-favorite-label",
    text: "Marcar como favorita",
    parent: favoriteButton,
  });
  make("button", {
    id: "quotes-detail-delete",
    className: "btn btn--danger",
    attrs: { type: "button" },
    text: "Eliminar",
    parent: detailActions,
  });

  const reflection = make("details", {
    className: "quotes-detail__reflection",
    parent: detailBody,
  });
  make("summary", { text: "Reflexión personal", parent: reflection });
  make("p", {
    id: "quotes-detail-reflection",
    className: "quotes-detail__reflection-text",
    parent: reflection,
  });

  // --- Formulario (AC-UIQ7-1) ----------------------------------------
  const form = make("dialog", {
    id: "quotes-form",
    attrs: { "aria-modal": "true", "aria-labelledby": "quotes-form-title" },
    parent: section,
  });
  const formElement = make("form", {
    id: "quotes-form-form",
    className: "quotes-form__body",
    attrs: { novalidate: "" },
    parent: form,
  });
  make("h2", {
    id: "quotes-form-title",
    className: "quotes-form__title",
    attrs: { tabindex: "-1" },
    text: "Añadir frase",
    parent: formElement,
  });

  const fields = [
    ["quotes-form-text", "textarea", { name: "text", rows: "4", maxlength: "2000", required: "" }],
    ["quotes-form-author", "input", { name: "author", maxlength: "200" }],
    ["quotes-form-source-title", "input", { name: "sourceTitle", maxlength: "200" }],
    ["quotes-form-source-detail", "input", { name: "sourceDetail", maxlength: "120" }],
    ["quotes-form-reflection", "textarea", { name: "reflection", rows: "4", maxlength: "2000" }],
  ];
  for (const [id, tag, attrs] of fields) {
    const wrapper = make("div", { className: "quotes-form__field", parent: formElement });
    make(tag, { id, className: "quotes-input", attrs, parent: wrapper });
  }

  const selectWrapper = make("div", {
    className: "quotes-form__field",
    parent: formElement,
  });
  const select = make("select", {
    id: "quotes-form-source-type",
    className: "quotes-input",
    attrs: { name: "sourceType", required: "" },
    parent: selectWrapper,
  });
  for (const [value, label] of SOURCE_OPTIONS) {
    make("option", { attrs: { value }, text: label, parent: select });
  }

  const formActions = make("div", {
    className: "quotes-form__actions",
    parent: formElement,
  });
  make("button", {
    id: "quotes-form-cancel",
    className: "btn btn--secondary quotes-form__action",
    attrs: { type: "button" },
    text: "Cancelar",
    parent: formActions,
  });
  make("button", {
    id: "quotes-form-submit",
    className: "btn quotes-form__action",
    attrs: { type: "submit" },
    text: "Guardar frase",
    parent: formActions,
  });

  // --- Confirmación de borrado (REQ-Q03) -----------------------------
  const confirm = make("dialog", {
    id: "quotes-confirm",
    attrs: { "aria-modal": "true" },
    parent: section,
  });
  make("h2", {
    id: "quotes-confirm-title",
    className: "quotes-confirm__title",
    attrs: { tabindex: "-1" },
    text: "Eliminar frase",
    parent: confirm,
  });
  make("p", {
    id: "quotes-confirm-message",
    className: "quotes-confirm__message",
    text: "¿Eliminar esta frase? Esta acción no se puede deshacer.",
    parent: confirm,
  });
  const confirmActions = make("div", {
    className: "quotes-confirm__actions",
    parent: confirm,
  });
  make("button", {
    id: "quotes-confirm-delete",
    className: "btn btn--danger quotes-confirm__action",
    attrs: { type: "button" },
    text: "Eliminar",
    parent: confirmActions,
  });
  make("button", {
    id: "quotes-confirm-cancel",
    className: "btn btn--secondary quotes-confirm__action",
    attrs: { type: "button" },
    text: "Cancelar",
    parent: confirmActions,
  });
}

buildDom();

/* ------------------------------------------------------------------ */
/* Vista real (el repositorio va doblado)                              */
/* ------------------------------------------------------------------ */

const { mountSection, unmountSection } = await import("../../js/quotes/quotesView.js");

/* ------------------------------------------------------------------ */
/* Utilidades                                                           */
/* ------------------------------------------------------------------ */

function el(id) {
  const node = registry.get(id);
  assert.ok(node, `falta #${id} en el DOM falso`);
  return node;
}

function settle(rounds = 8) {
  return (async () => {
    for (let index = 0; index < rounds; index += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  })();
}

function quote(overrides = {}) {
  const now = new Date("2024-05-04T10:00:00.000Z");
  return {
    id: "q1",
    text: "Cita de prueba",
    sourceType: "book",
    favorite: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function beginTest(quotes = []) {
  await unmountSection();
  store = quotes.map((item) => ({ ...item }));
  resetCalls();
  el("quotes-search").value = "";
  document.activeElement = null;
  for (const id of ["quotes-detail", "quotes-form", "quotes-confirm"]) {
    const dialog = el(id);
    if (dialog.open) dialog.close();
  }
  await mountSection(UID);
  await settle();
}

function cards() {
  return el("quotes-grid").children.filter((node) => node.nodeType === 1);
}

function cardById(id) {
  const card = cards().find((node) => node.dataset.id === id);
  assert.ok(card, `no hay tarjeta para la cita ${id}`);
  return card;
}

function badgeOf(card) {
  const badge = card.querySelector(".quote-card__badge");
  assert.ok(badge, "la tarjeta no tiene badge");
  return badge;
}

function buttonWithText(card, text) {
  const button = card
    .querySelectorAll("button")
    .find((node) => node.textContent === text);
  assert.ok(button, `la tarjeta no tiene el botón «${text}»`);
  return button;
}

function chip(filterId) {
  const node = el("quotes-filters").querySelector(`[data-quote-filter='${filterId}']`);
  assert.ok(node, `falta el chip ${filterId}`);
  return node;
}

function chipCount(filterId) {
  const count = chip(filterId).querySelector(".quotes-filter__count");
  assert.ok(count, `el chip ${filterId} no tiene contador`);
  return count.textContent;
}

function chipLabel(filterId) {
  const text = chip(filterId).children.find((node) => node.nodeType === 3);
  assert.ok(text, `el chip ${filterId} no tiene etiqueta`);
  return text.textContent.trim();
}

/** La barra de filtros delega el clic: se despacha en el contenedor. */
function clickChip(filterId) {
  el("quotes-filters").dispatch("click", createEvent("click", chip(filterId)));
}

function errorNotice() {
  const node = el("quotes-section")
    .querySelectorAll("p")
    .find((candidate) => candidate.className === "error");
  return node ?? null;
}

function findByClass(root, className) {
  const match = root.querySelectorAll(`.${className}`)[0];
  assert.ok(match, `no hay elemento .${className}`);
  return match;
}

/* ------------------------------------------------------------------ */
/* Lectura de fuentes                                                  */
/* ------------------------------------------------------------------ */

function readSource(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

const cssSource = readSource("../../css/quotes.css");
const htmlSource = readSource("../../index.html");
const appSource = readSource("../../js/app.js");
const viewSource = readSource("../../js/quotes/quotesView.js");

/** Elimina los comentarios de JS sin romper las cadenas de texto. */
function stripJsComments(source) {
  let out = "";
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") index += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        index += 1;
      }
      index += 2;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      const quote = char;
      out += char;
      index += 1;
      while (index < source.length) {
        if (source[index] === "\\") {
          out += source[index] + (source[index + 1] ?? "");
          index += 2;
          continue;
        }
        out += source[index];
        if (source[index] === quote) {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

/** Cuerpo de una función (`function name(` … `}`) tal cual aparece. */
function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `no existe la función ${name}`);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  throw new Error(`función ${name} sin cerrar`);
}

/* ------------------------------------------------------------------ */
/* (a) Aserciones de fuente                                             */
/* ------------------------------------------------------------------ */

const cssClean = cssSource.replace(/\/\*[\s\S]*?\*\//g, "");

/** Bloque de una media query (conteo de llaves). */
function mediaBlock(css, condition) {
  const pattern = new RegExp(`@media[^\\{]*${condition.replace(/[()]/g, "\\$&")}[^\\{]*\\{`);
  const match = pattern.exec(css);
  assert.ok(match, `falta la media query ${condition}`);
  const open = css.indexOf("{", match.index);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    else if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  throw new Error(`media query ${condition} sin cerrar`);
}

/** Reglas CSS cuyo selector incluye la clase dada. */
function rulesWithClass(css, className) {
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  const found = [];
  let match;
  while ((match = pattern.exec(css)) !== null) {
    const selectors = match[1].split(",").map((part) => part.trim());
    const hit = selectors.some((selector) =>
      selector
        .split(":")
        .some((part) => part.split(".").includes(className)),
    );
    if (hit) found.push(match[2]);
  }
  return found;
}

function assertTouchTarget(css, className, fallbacks = []) {
  const candidates = [className, ...fallbacks];
  const ok = candidates.some((candidate) =>
    rulesWithClass(css, candidate).some((body) =>
      /min-height:\s*44px|min-width:\s*44px/.test(body),
    ),
  );
  assert.ok(ok, `ningún selector de ${candidates.join("/")} declara 44px`);
}

test("AC-UIQ1-1/2 · #quotes-grid usa 2/3/4 columnas en los 3 breakpoints", () => {
  const mobile = mediaBlock(cssClean, "(max-width: 430px)");
  const tablet = mediaBlock(cssClean, "(min-width: 431px) and (max-width: 1023px)");
  const desktop = mediaBlock(cssClean, "(min-width: 1024px)");

  assert.match(
    mobile,
    /#quotes-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    "2 columnas en móvil (≤430px)",
  );
  assert.match(
    tablet,
    /#quotes-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/,
    "3 columnas en 431-1023px",
  );
  assert.match(
    desktop,
    /#quotes-grid\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/,
    "4 columnas en ≥1024px",
  );
});

test("AC-UIQ2-1 · .quote-card con height: 100% y createQuoteCard sin reflection en el exterior", () => {
  assert.ok(
    rulesWithClass(cssClean, "quote-card").some((body) => /height:\s*100%/.test(body)),
    ".quote-card declara height: 100%",
  );

  const cardBody = extractFunction(viewSource, "createQuoteCard");
  assert.ok(cardBody.length > 0, "no se encontró createQuoteCard");
  assert.equal(
    cardBody.includes("reflection"),
    false,
    "la tarjeta exterior no renderiza la reflexión",
  );
});

test("AC-UIQ3-1 · los objetivos táctiles de la sección declaran 44px", () => {
  assertTouchTarget(cssClean, "quote-card__action", ["quotes-card-favorite"]);
  assertTouchTarget(cssClean, "quotes-filter");
  assertTouchTarget(cssClean, "quotes-detail__actions", ["quotes-detail__action", "btn"]);
  assertTouchTarget(cssClean, "quotes-form__field", ["quotes-input"]);
  assertTouchTarget(cssClean, "quotes-form__action");
  assertTouchTarget(cssClean, "quotes-confirm__action");
});

test("AC-UIQ4-1 · #quotes-detail declara max-height: 90dvh", () => {
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  let found = false;
  while ((match = pattern.exec(cssClean)) !== null) {
    const selectors = match[1].split(",").map((part) => part.trim());
    if (!selectors.includes("#quotes-detail")) continue;
    if (/max-height:\s*90dvh/.test(match[2])) found = true;
  }
  assert.ok(found, "#quotes-detail no declara max-height: 90dvh");
});

test("AC-UIQ9-1 · index.html enlaza css/quotes.css y #quotes-section se autolabcla", () => {
  assert.ok(
    htmlSource.includes('<link rel="stylesheet" href="./css/quotes.css">'),
    "falta el <link> a css/quotes.css",
  );
  assert.ok(
    htmlSource.includes(
      '<section id="quotes-section" class="quotes-section" hidden aria-labelledby="quotes-heading">',
    ),
    "#quotes-section no está oculto ni etiquetada",
  );
  assert.ok(htmlSource.includes('<h2 id="quotes-heading">Frases</h2>'), "falta el heading");
});

test("AC-D2-Q1 · la navegación tiene 8 botones y el último es #nav-quotes", () => {
  const buttons = htmlSource.match(/<button[^>]*class="app-nav__item"[^>]*>/g) ?? [];
  assert.equal(buttons.length, 8, "hay 8 botones de navegación");
  const last = buttons[buttons.length - 1];
  assert.ok(last.includes('id="nav-quotes"'), "el último botón es #nav-quotes");
  assert.ok(last.includes('aria-controls="quotes-section"'), "aria-controls correcto");
  assert.ok(last.includes('aria-expanded="false"'), "aria-expanded inicial a false");
  const lastId = htmlSource.indexOf('id="nav-quotes"');
  const lastEnd = htmlSource.indexOf("</button>", lastId);
  assert.ok(
    htmlSource.slice(lastId, lastEnd).includes("Frases"),
    "la etiqueta es «Frases»",
  );
});

test("AC-UIQ7-2/3 · el formulario declara maxlength, required y las 6 opciones de origen", () => {
  const tagOf = (id) => {
    const at = htmlSource.indexOf(`id="${id}"`);
    assert.notEqual(at, -1, `falta #${id}`);
    const start = htmlSource.lastIndexOf("<", at);
    const end = htmlSource.indexOf(">", at);
    return htmlSource.slice(start, end + 1);
  };

  assert.match(tagOf("quotes-form-text"), /maxlength="2000"/);
  assert.match(tagOf("quotes-form-text"), /required/);
  assert.match(tagOf("quotes-form-author"), /maxlength="200"/);
  assert.equal(/required/.test(tagOf("quotes-form-author")), false, "el autor es opcional");
  assert.match(tagOf("quotes-form-source-title"), /maxlength="200"/);
  assert.equal(
    /required/.test(tagOf("quotes-form-source-title")),
    false,
    "el título del origen es opcional",
  );
  assert.match(tagOf("quotes-form-source-detail"), /maxlength="120"/);
  assert.match(tagOf("quotes-form-reflection"), /maxlength="2000"/);
  assert.match(tagOf("quotes-form-source-type"), /required/, "el origen es obligatorio");

  const selectStart = htmlSource.indexOf('<select id="quotes-form-source-type"');
  const selectEnd = htmlSource.indexOf("</select>", selectStart);
  const selectMarkup = htmlSource.slice(selectStart, selectEnd);
  const options = selectMarkup.match(/<option[^>]*>[^<]*<\/option>/g) ?? [];
  assert.equal(options.length, 6, "el select tiene 6 opciones");
  const values = options.map((option) => /value="([^"]*)"/.exec(option)?.[1]);
  assert.deepEqual(
    values,
    ["movie", "series", "book", "person", "music", "other"],
    "los valores son los del enum",
  );
  const labels = options.map((option) =>
    option.replace(/<[^>]*>/g, "").trim(),
  );
  assert.deepEqual(
    labels,
    ["Película", "Serie", "Libro", "Persona", "Música", "Otro"],
    "las etiquetas son las del mapa es-ES",
  );
  assert.match(
    selectMarkup,
    /<option value="other" selected>Otro<\/option>/,
    "«other» viene seleccionado por defecto",
  );
});

test("REQ-Q09 · los 3 estados vacíos están en el markup y empiezan ocultos", () => {
  for (const [id, text] of [
    ["quotes-empty", "Aún no has guardado ninguna frase."],
    ["quotes-filtered-empty", "No hay frases que coincidan con tu búsqueda."],
    ["quotes-favorites-empty", "Aún no tienes frases favoritas."],
  ]) {
    const at = htmlSource.indexOf(`id="${id}"`);
    assert.notEqual(at, -1, `falta #${id}`);
    const start = htmlSource.lastIndexOf("<", at);
    const end = htmlSource.indexOf(">", at);
    const tag = htmlSource.slice(start, end + 1);
    assert.ok(tag.includes("hidden"), `#${id} empieza oculto`);
    assert.ok(tag.includes('class="quotes-empty"'), `#${id} usa .quotes-empty`);
    assert.ok(
      htmlSource.slice(at, at + 200).includes(text),
      `#${id} tiene su texto exacto`,
    );
  }
});

test("AC-NFRQ2-1 · js/app.js solo accede a js/quotes/* con un import() dinámico", () => {
  const code = stripJsComments(appSource);
  const staticImports = code.match(/from\s+["'][^"']*quotes\/[^"']*["']/g) ?? [];
  assert.deepEqual(staticImports, [], "no hay import estático de js/quotes/*");

  const dynamicImports = code.match(/import\([^)]*quotes\/quotesView\.js[^)]*\)/g) ?? [];
  assert.equal(dynamicImports.length, 1, "hay un único import() dinámico");

  const loader = extractFunction(code, "loadQuotesView");
  assert.ok(
    loader.includes('import("./quotes/quotesView.js")'),
    "el import() dinámico vive en loadQuotesView",
  );
});

test("AC-NFRQ1-1 · js/quotes/*.js solo importa rutas relativas y package.json no añade dependencias", () => {
  for (const file of ["quotesState.js", "quotesRepository.js", "quotesView.js"]) {
    const source = stripJsComments(readSource(`../../js/quotes/${file}`));
    const specifiers = [
      ...(source.match(/from\s+["']([^"']+)["']/g) ?? []),
      ...(source.match(/import\(\s*["']([^"']+)["']\s*\)/g) ?? []),
    ].map((entry) => /["']([^"']+)["']/.exec(entry)?.[1]);
    for (const specifier of specifiers) {
      assert.ok(
        specifier.startsWith("."),
        `${file} importa un paquete externo: ${specifier}`,
      );
    }
  }

  const pkg = JSON.parse(readSource("../../package.json"));
  assert.equal(pkg.dependencies, undefined, "sin dependencias nuevas");
  assert.equal(pkg.devDependencies, undefined, "sin devDependencies nuevas");
});

const ENGLISH_UI_WORDS = new Set([
  "Save",
  "Saved",
  "Cancel",
  "Delete",
  "Search",
  "Close",
  "Add",
  "Edit",
  "New",
  "Favorite",
  "Favorites",
  "Loading",
  "Submit",
  "Confirm",
  "Remove",
  "Clear",
  "Apply",
  "Filter",
  "Filters",
  "Quote",
  "Quotes",
  "Open",
  "Show",
  "Hide",
  "Back",
  "Next",
  "Yes",
  "Details",
  "Detail",
  "Author",
  "Source",
  "Text",
  "Type",
  "Title",
  "Reflection",
  "Empty",
  "Required",
  "Optional",
  "Login",
  "Logout",
  "Settings",
  "Button",
  "Input",
  "Field",
  "Form",
  "Link",
  "Image",
  "Media",
  "Modal",
  "Menu",
  "Dashboard",
  "Table",
  "Description",
  "Content",
  "Label",
  "Labels",
  "Category",
  "Tag",
  "Priority",
  "Card",
  "Cards",
  "Grid",
  "Item",
  "Items",
  "Page",
  "Total",
  "Send",
  "Message",
  "Reply",
  "Print",
  "Copy",
  "Download",
  "Upload",
  "Refresh",
  "Undo",
  "Preview",
  "Browse",
  "Sort",
  "Create",
  "Insert",
  "Update",
  "Load",
  "Please",
  "Welcome",
  "Hello",
]);

function assertNoEnglishUi(values, label) {
  for (const value of values) {
    const words = String(value).split(/[^A-Za-zÀ-ÿ]+/).filter(Boolean);
    for (const word of words) {
      assert.equal(
        ENGLISH_UI_WORDS.has(word),
        false,
        `${label}: palabra de interfaz en inglés «${word}» («${value}»)`,
      );
    }
  }
}

test("AC-REQQ10-1 · ni la vista ni la sección de index.html tienen UI en inglés", () => {
  const code = stripJsComments(viewSource);
  const literals = [
    ...(code.match(/"((?:[^"\\]|\\.)*)"/g) ?? []),
    ...(code.match(/'((?:[^'\\]|\\.)*)'/g) ?? []),
    ...(code.match(/`((?:[^`\\]|\\.)*)`/g) ?? []),
  ].map((literal) => literal.slice(1, -1));
  assertNoEnglishUi(literals, "quotesView.js");

  const sectionStart = htmlSource.indexOf('<section id="quotes-section"');
  const sectionEnd = htmlSource.indexOf("</section>", sectionStart);
  assert.notEqual(sectionStart, -1, "falta #quotes-section");
  const markup = htmlSource
    .slice(sectionStart, sectionEnd)
    .replace(/<!--[\s\S]*?-->/g, "");
  const attributes = [...markup.match(/="([^"]*)"/g)].map((entry) =>
    entry.slice(2, -1),
  );
  const texts = markup
    .replace(/<[^>]*>/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  assertNoEnglishUi([...attributes, ...texts], "index.html (#quotes-section)");
});

/* ------------------------------------------------------------------ */
/* (b) Tests de vista (DOM falso + repositorio doblado)                */
/* ------------------------------------------------------------------ */

test("AC-UIQ5-1/2 · el badge muestra «Serie · Breaking Bad» (± « · T05E14»)", async () => {
  await beginTest([
    quote({
      id: "q1",
      sourceType: "series",
      sourceTitle: "Breaking Bad",
    }),
  ]);

  assert.equal(
    badgeOf(cardById("q1")).textContent,
    "Serie · Breaking Bad",
    "badge sin sourceDetail",
  );

  await beginTest([
    quote({
      id: "q1",
      sourceType: "series",
      sourceTitle: "Breaking Bad",
      sourceDetail: "T05E14",
    }),
  ]);

  assert.equal(
    badgeOf(cardById("q1")).textContent,
    "Serie · Breaking Bad · T05E14",
    "badge con sourceDetail",
  );
});

test("AC-Q05-1 · la barra de filtros tiene los 8 chips con sus etiquetas", async () => {
  await beginTest([quote({ id: "q1" })]);

  assert.equal(
    el("quotes-filters").querySelectorAll(".quotes-filter").length,
    8,
    "hay 8 chips",
  );
  for (const [filterId, label] of FILTER_CHIPS) {
    assert.equal(chipLabel(filterId), label, `etiqueta del chip ${filterId}`);
  }
});

test("AC-UIQ6-1/2 · el <details> de la reflexión va colapsado y detrás de las acciones", async () => {
  await beginTest([
    quote({ id: "q1", reflection: "Mi reflexión personal" }),
  ]);

  const card = cardById("q1");
  card.focus();
  card.dispatch("click", createEvent("click", card));

  assert.equal(el("quotes-detail").open, true, "el detalle se abre con showModal()");

  const details = el("quotes-detail").querySelector(".quotes-detail__reflection");
  assert.ok(details, "existe el <details> de la reflexión");
  assert.equal(details.getAttribute("open"), null, "el <details> no llega expandido");
  assert.equal(details.open, false, "el <details> está colapsado");

  const actions = el("quotes-detail").querySelector(".quotes-detail__actions");
  assert.ok(actions, "existen las acciones del detalle");
  const siblings = details.parentNode.children;
  assert.ok(
    siblings.indexOf(actions) < siblings.indexOf(details),
    "las acciones van antes del <details>",
  );
});

test("AC-UIQ4-1 / AC-UIQ10-1 · los 3 diálogos se abren y cierran con foco gestionado", async () => {
  await beginTest([quote({ id: "q1" })]);

  const card = cardById("q1");
  card.focus();
  card.dispatch("click", createEvent("click", card));

  const detail = el("quotes-detail");
  assert.equal(detail.open, true, "el detalle se abre");
  assert.equal(
    document.activeElement,
    el("quotes-detail-title"),
    "el foco entra en el modal",
  );
  assert.equal(
    el("quotes-detail-close").getAttribute("aria-label"),
    "Cerrar el detalle de la frase",
    "el botón de cierre lleva aria-label en es-ES",
  );

  el("quotes-detail-close").dispatch("click", createEvent("click", el("quotes-detail-close")));
  assert.equal(detail.open, false, "el detalle se cierra");
  assert.equal(document.activeElement, card, "el foco vuelve al disparador");

  // Escape (`cancel`) y clic en el backdrop cierran el detalle.
  card.dispatch("click", createEvent("click", card));
  detail.dispatch("cancel", createEvent("cancel", detail));
  assert.equal(detail.open, false, "Escape cierra el detalle");

  card.dispatch("click", createEvent("click", card));
  detail.dispatch("click", createEvent("click", detail));
  assert.equal(detail.open, false, "el backdrop cierra el detalle");

  // Formulario: `showModal()` / `close()`.
  el("quotes-add").dispatch("click", createEvent("click", el("quotes-add")));
  assert.equal(el("quotes-form").open, true, "el formulario se abre");
  assert.equal(
    document.activeElement,
    el("quotes-form-title"),
    "el foco entra en el formulario",
  );
  el("quotes-form-cancel").dispatch(
    "click",
    createEvent("click", el("quotes-form-cancel")),
  );
  assert.equal(el("quotes-form").open, false, "el formulario se cierra");

  // Confirmación: `showModal()` / `close()`.
  buttonWithText(cardById("q1"), "Eliminar").dispatch(
    "click",
    createEvent("click", cardById("q1")),
  );
  assert.equal(el("quotes-confirm").open, true, "la confirmación se abre");
  el("quotes-confirm-cancel").dispatch(
    "click",
    createEvent("click", el("quotes-confirm-cancel")),
  );
  assert.equal(el("quotes-confirm").open, false, "la confirmación se cierra");
});

test("AC-UIQ7-1 · el alta con solo text y sourceType no da errores de validación", async () => {
  await beginTest([]);

  el("quotes-add").dispatch("click", createEvent("click", el("quotes-add")));
  assert.equal(el("quotes-form").open, true, "el formulario se abre");
  assert.equal(el("quotes-form-title").textContent, "Añadir frase", "es un alta");

  el("quotes-form-text").value = "Frase nueva";
  el("quotes-form-source-type").value = "book";

  el("quotes-form-form").dispatch("submit", createEvent("submit", el("quotes-form-form")));
  await settle();

  assert.equal(calls.create.length, 1, "se crea exactamente una cita");
  assert.deepEqual(
    calls.create[0].draft,
    { text: "Frase nueva", sourceType: "book", favorite: false },
    "el borrador solo lleva los campos rellenados",
  );
  assert.equal(el("quotes-form").open, false, "el formulario se cierra");
  const notice = errorNotice();
  assert.ok(notice, "existe el aviso de la sección");
  assert.equal(notice.hidden, true, "sin aviso de error");
  assert.equal(cards().length, 1, "la cita creada se ve en la cuadrícula");
});

test("AC-UIQ8-2 · los contadores son pre-filtro y no cambian al filtrar", async () => {
  await beginTest([
    quote({ id: "q1", sourceType: "book", sourceTitle: "Libro A" }),
    quote({ id: "q2", sourceType: "book", sourceTitle: "Libro B", favorite: true }),
    quote({ id: "q3", sourceType: "music", sourceTitle: "Canción" }),
  ]);

  assert.equal(chipCount("book"), "2", "Libros → 2");
  assert.equal(chipCount("favorites"), "1", "Favoritas → 1");
  assert.equal(chipCount("all"), "3", "Todos → 3");

  clickChip("book");
  await settle();

  assert.equal(chipCount("book"), "2", "Libros sigue en 2 tras filtrar");  assert.equal(chipCount("favorites"), "1", "Favoritas sigue en 1 tras filtrar");
  assert.equal(cards().length, 2, "la cuadrícula muestra los 2 libros");
});

test("AC-UIQ8-1 · la búsqueda y el filtro activo se conservan entre renders", async () => {
  await beginTest([
    quote({ id: "q1", sourceType: "book", sourceTitle: "Cien años de soledad" }),
    quote({ id: "q2", sourceType: "music", sourceTitle: "Otra canción" }),
  ]);

  const search = el("quotes-search");
  search.value = "cien";
  search.dispatch("input", createEvent("input", search));
  await settle();
  assert.equal(cards().length, 1, "la búsqueda filtra la cuadrícula");

  clickChip("book");
  await settle();

  assert.equal(search.value, "cien", "el texto del buscador se conserva");
  assert.equal(chip("book").getAttribute("aria-pressed"), "true", "el filtro sigue activo");
  assert.equal(cards().length, 1, "el filtro y la búsqueda siguen aplicados");

  // Un repintado posterior (favorito) no borra la búsqueda.
  const card = cardById("q1");
  card.querySelector(".quotes-card-favorite").dispatch(
    "click",
    createEvent("click", card.querySelector(".quotes-card-favorite")),
  );
  await settle();
  assert.equal(el("quotes-search").value, "cien", "el buscador sigue con su texto");
  assert.equal(cards().length, 1, "la búsqueda sigue filtrando tras el repintado");
});

test("AC-REQQ03-1 · «Cancelar» no borra y «Eliminar» borra exactamente esa cita", async () => {
  await beginTest([
    quote({ id: "q1", text: "Primera" }),
    quote({ id: "q2", text: "Segunda" }),
  ]);

  const first = cardById("q1");
  buttonWithText(first, "Eliminar").dispatch("click", createEvent("click", first));

  assert.equal(el("quotes-confirm").open, true, "la confirmación se abre");
  assert.equal(
    el("quotes-confirm-message").textContent,
    "¿Eliminar esta frase? Esta acción no se puede deshacer.",
    "el mensaje es el de MESSAGES.confirmDelete",
  );

  el("quotes-confirm-cancel").dispatch(
    "click",
    createEvent("click", el("quotes-confirm-cancel")),
  );
  await settle();

  assert.equal(el("quotes-confirm").open, false, "«Cancelar» cierra el diálogo");
  assert.equal(calls.remove.length, 0, "«Cancelar» no borra nada");
  assert.equal(cards().length, 2, "siguen las 2 citas");

  const second = cardById("q2");
  buttonWithText(second, "Eliminar").dispatch("click", createEvent("click", second));
  el("quotes-confirm-delete").dispatch(
    "click",
    createEvent("click", el("quotes-confirm-delete")),
  );
  await settle();

  assert.equal(calls.remove.length, 1, "se borra exactamente una cita");
  assert.equal(calls.remove[0].quoteId, "q2", "se borra la cita abierta");
  assert.equal(cards().length, 1, "queda la otra cita");
  assert.equal(el("quotes-confirm").open, false, "la confirmación se cierra");
});

test("AC-REQQ03-2 · al cerrar se limpian pendingDeleteQuoteId y editingQuoteId", async () => {
  await beginTest([
    quote({ id: "q1" }),
    quote({ id: "q2" }),
  ]);

  // 1) Cancelar la confirmación limpia `pendingDeleteQuoteId`: la
  //    siguiente eliminación borra la NUEVA cita, no la anterior.
  const first = cardById("q1");
  buttonWithText(first, "Eliminar").dispatch("click", createEvent("click", first));
  el("quotes-confirm-cancel").dispatch(
    "click",
    createEvent("click", el("quotes-confirm-cancel")),
  );
  await settle();

  const second = cardById("q2");
  buttonWithText(second, "Eliminar").dispatch("click", createEvent("click", second));
  el("quotes-confirm-delete").dispatch(
    "click",
    createEvent("click", el("quotes-confirm-delete")),
  );
  await settle();
  assert.deepEqual(
    calls.remove.map((call) => call.quoteId),
    ["q2"],
    "se borró la cita pedida, no la anterior",
  );

  // 2) Cerrar el formulario de edición limpia `editingQuoteId`: el
  //    siguiente alta crea una cita (no actualiza la anterior).
  const card = cardById("q1");
  buttonWithText(card, "Editar").dispatch("click", createEvent("click", card));
  assert.equal(el("quotes-form").open, true, "el formulario de edición se abre");
  assert.equal(el("quotes-form-title").textContent, "Editar frase", "es una edición");

  el("quotes-form-cancel").dispatch(
    "click",
    createEvent("click", el("quotes-form-cancel")),
  );
  assert.equal(el("quotes-form").open, false, "el formulario se cierra");

  el("quotes-add").dispatch("click", createEvent("click", el("quotes-add")));
  el("quotes-form-text").value = "Cita nueva";
  el("quotes-form-source-type").value = "other";
  el("quotes-form-form").dispatch("submit", createEvent("submit", el("quotes-form-form")));
  await settle();

  assert.equal(calls.update.length, 0, "no se actualizó la cita anterior");
  assert.equal(calls.create.length, 1, "se creó una cita nueva");
});

test("AC-REQQ07-1 · el favorito se alterna desde la tarjeta y desde el modal", async () => {
  await beginTest([quote({ id: "q1", favorite: false })]);

  let card = cardById("q1");
  const favoriteButton = card.querySelector(".quotes-card-favorite");
  assert.ok(favoriteButton, "la tarjeta tiene el botón de favorito");
  favoriteButton.dispatch("click", createEvent("click", favoriteButton));
  await settle();

  assert.equal(calls.favorite.length, 1, "una llamada a setQuoteFavorite");
  assert.equal(calls.favorite[0].quoteId, "q1", "sobre la cita correcta");
  assert.equal(calls.favorite[0].favorite, true, "con el valor opuesto");

  card = cardById("q1");
  const painted = card.querySelector(".quotes-card-favorite");
  assert.equal(painted.textContent, "★", "el icono de la tarjeta se actualiza");
  assert.equal(painted.getAttribute("aria-pressed"), "true", "el estado accesible se actualiza");

  // El modal refleja el estado real y alterna al valor contrario.
  card.dispatch("click", createEvent("click", card));
  assert.equal(el("quotes-detail").open, true, "el detalle se abre");
  assert.equal(
    el("quotes-detail-favorite-label").textContent,
    "Quitar de favorita",
    "la etiqueta del modal refleja el estado",
  );

  el("quotes-detail-favorite").dispatch(
    "click",
    createEvent("click", el("quotes-detail-favorite")),
  );
  await settle();

  assert.equal(calls.favorite.length, 2, "dos llamadas a setQuoteFavorite");
  assert.equal(calls.favorite[1].favorite, false, "el modal alterna al valor opuesto");
  assert.equal(
    el("quotes-detail-favorite-label").textContent,
    "Marcar como favorita",
    "la etiqueta del modal se actualiza",
  );
  assert.equal(
    el("quotes-detail-favorite").getAttribute("aria-pressed"),
    "false",
    "el estado accesible del modal se actualiza",
  );
});

test("AC-NFRQ5-1 · el texto de la cita se pinta literal (sin <img>)", async () => {
  const payload = "<img src=x onerror=alert(1)>";
  await beginTest([quote({ id: "q1", text: payload })]);

  const card = cardById("q1");
  const text = card.querySelector(".quote-card__text");
  assert.ok(text, "la tarjeta tiene el texto");
  assert.equal(text.textContent, payload, "el texto aparece literal");
  assert.equal(
    card.querySelectorAll("img").length,
    0,
    "no se crea ningún elemento <img>",
  );
  assert.equal(
    card.children.some((node) => node.nodeType === 1 && node.tagName === "IMG"),
    false,
    "ningún hijo es una imagen",
  );
});

/* ------------------------------------------------------------------ */
/* (b') Shell de la aplicación (`js/app.js`)                            */
/* ------------------------------------------------------------------ */

const NAV_IDS = [
  "nav-movies",
  "nav-series",
  "nav-games",
  "nav-books",
  "nav-vinyls",
  "nav-wishlist",
  "nav-experiences",
  "nav-quotes",
];

const SECTION_IDS = [
  "movies-section",
  "series-section",
  "games-section",
  "books-section",
  "vinyls-section",
  "wishlist-section",
  "experiences-section",
  "quotes-section",
];

test("AC-D2-Q2 / AC-D3-Q1/2 · la navegación activa «Frases» en exclusiva y resetSections restaura el estado vacío", async () => {
  await import("../../js/app.js");
  await settle(12);

  assert.ok(authCallback, "app.js registra el observador de sesión");
  await authCallback({
    email: "qa@example.com",
    displayName: "QA",
    uid: UID,
    emailVerified: true,
  });
  await settle(12);

  // Estado inicial (AC-D3-Q1): `#app-empty` visible, `#quotes-section` oculta.
  assert.equal(el("app-empty").hidden, false, "#app-empty visible sin sección activa");
  assert.equal(el("quotes-section").hidden, true, "#quotes-section oculta en reposo");
  assert.equal(el("nav-quotes").getAttribute("aria-expanded"), "false");

  el("nav-quotes").click();
  await settle(12);

  assert.equal(el("quotes-section").hidden, false, "#quotes-section visible");
  assert.equal(el("app-empty").hidden, true, "#app-empty se oculta");
  assert.equal(el("nav-quotes").getAttribute("aria-expanded"), "true");
  for (const id of NAV_IDS) {
    if (id === "nav-quotes") continue;
    assert.equal(el(id).getAttribute("aria-expanded"), "false", `${id} queda plegado`);
  }
  for (const id of SECTION_IDS) {
    if (id === "quotes-section") continue;
    assert.equal(el(id).hidden, true, `#${id} queda oculta (exclusividad)`);
  }

  // `resetSections()` (fin de sesión) restaura el estado vacío de la base.
  await authCallback(null);
  await settle(12);

  assert.equal(el("app-empty").hidden, false, "#app-empty vuelve a verse");
  assert.equal(
    el("app-empty").textContent,
    "Selecciona o añade una categoría para empezar",
    "el texto de #app-empty no cambia",
  );
  for (const id of SECTION_IDS) {
    assert.equal(el(id).hidden, true, `#${id} queda oculta tras resetSections`);
  }
  for (const id of NAV_IDS) {
    assert.equal(el(id).getAttribute("aria-expanded"), "false", `${id} queda plegado`);
  }

  assert.deepEqual(consoleErrors, [], "sin errores de consola");
  assert.deepEqual(consoleWarns, [], "sin avisos de consola");
});
