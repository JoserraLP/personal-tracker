// =============================================================
// F-B02 (issue #167) — «Reintentar» del catálogo de libros.
//
// Casos:
//   1. La búsqueda de texto fallida (Enter, sin el debounce de 300 ms)
//      pinta el mensaje NETWORK literal en #books-catalog-error y deja
//      visible el botón [data-book-role="catalog-retry"].
//   2. El browse por chip fallido pinta el mismo mensaje; los chips
//      viven bajo #books-section con data-book-role="chip" y
//      data-subject / data-subject-id.
//   3. «Reintentar» entra en estado ocupado (disabled + aria-busy) y
//      repite la última acción (misma query / mismo subject) usando un
//      fetch diferido.
//   4. Una búsqueda exitosa sin resultados oculta el botón.
//   5. Borrar por debajo del mínimo anula la acción registrada: un
//      error posterior no vuelve a mostrar el botón.
//   6. unmountBooks elimina el botón del DOM (vía cleanups).
//   7. El reintento ocupado ignora los clics extra (guarda de reentrada).
//   8. Un unmount con el reintento en vuelo no lanza y no deja ocupado el
//      botón del montaje nuevo.
//   9. La respuesta tardía de un montaje anterior no pinta en el nuevo.
//
// Sin jsdom ni happy-dom: aquí vive un mini-DOM autocontenido (mismo
// soporte que el harness previo: ids, [attr="v"], #id, .class, listas
// por coma, insertBefore/appendChild/removeChild, listeners).
//
// Node puro: `node --test --experimental-test-module-mocks`.
// Los módulos de red/repositorio/config se sustituyen con
// `mock.module` ANTES de importar la vista (import dinámico).
// No se toca ningún fichero de js/.
// =============================================================

import assert from "node:assert/strict";
import { mock, test } from "node:test";

/* ------------------------------------------------------------------ */
/* Mini-DOM                                                            */
/* ------------------------------------------------------------------ */

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.attrs = new Map();
    this.listeners = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.ownText = "";
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.type = "";
    this.className = "";
    this.style = {};
    this.id = "";
    this.noValidate = false;
    this.dataset = {};
    this.classList = {
      add: (name) => {
        const parts = String(this.className).split(/\s+/).filter(Boolean);
        if (!parts.includes(name)) parts.push(name);
        this.className = parts.join(" ");
      },
      remove: (name) => {
        const parts = String(this.className)
          .split(/\s+/)
          .filter((item) => item !== "" && item !== name);
        this.className = parts.join(" ");
      },
      contains: (name) =>
        String(this.className).split(/\s+/).includes(name),
    };
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const at = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[at + 1] ?? null;
  }

  /** Opciones de un `<select>`: los hijos con etiqueta OPTION. */
  get options() {
    return this.childNodes.filter((child) => child.tagName === "OPTION");
  }

  get textContent() {
    if (this.childNodes.length === 0) return this.ownText;
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.childNodes = [];
    this.ownText = value === null || value === undefined ? "" : String(value);
  }

  setAttribute(name, value) {
    this.attrs.set(String(name), String(value));
    if (name === "id") this.id = String(value);
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  hasAttribute(name) {
    return this.attrs.has(name);
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type);
    if (!list) return;
    const at = list.indexOf(handler);
    if (at >= 0) list.splice(at, 1);
  }

  dispatchEvent(event) {
    const list = this.listeners.get(event.type) ?? [];
    for (const handler of [...list]) handler(event);
    return true;
  }

  click() {
    this.dispatchEvent({ type: "click", target: this, preventDefault() {} });
  }

  focus() {}

  reset() {}

  showModal() {}

  close() {}

  appendChild(child) {
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(node, reference) {
    if (!reference) return this.appendChild(node);
    const at = this.childNodes.indexOf(reference);
    if (at < 0) return this.appendChild(node);
    node.parentNode = this;
    this.childNodes.splice(at, 0, node);
    return node;
  }

  removeChild(node) {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) {
      this.childNodes.splice(at, 1);
      node.parentNode = null;
    }
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  contains(node) {
    if (node === this) return true;
    return this.childNodes.some((child) => child.contains(node));
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (node.matches && node.matches(selector)) return node;
      node = node.parentNode;
    }
    return null;
  }

  descendants() {
    const out = [];
    for (const child of this.childNodes) {
      out.push(child);
      out.push(...child.descendants());
    }
    return out;
  }

  matches(selector) {
    return selector
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "")
      .some((part) => matchesSimple(this, part));
  }

  querySelectorAll(selector) {
    return this.descendants().filter((node) => node.matches(selector));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function matchesSimple(element, selector) {
  if (selector.startsWith("[")) {
    const body = selector.slice(1, -1);
    const eq = body.indexOf("=");
    if (eq < 0) return element.hasAttribute(body);
    const name = body.slice(0, eq);
    const raw = body.slice(eq + 1).replace(/^["']|["']$/g, "");
    return element.getAttribute(name) === raw;
  }
  if (selector.startsWith(".")) {
    return String(element.className).split(/\s+/).includes(selector.slice(1));
  }
  if (selector.startsWith("#")) {
    return element.id === selector.slice(1);
  }
  return element.tagName === selector.toUpperCase();
}

class FakeDocument {
  constructor() {
    this.byId = new Map();
    this.activeElement = null;
    this.body = new FakeElement("body");
  }

  createElement(tagName) {
    return new FakeElement(tagName);
  }

  getElementById(id) {
    return this.byId.get(id) ?? null;
  }

  querySelector(selector) {
    return this.body.querySelector(selector);
  }

  querySelectorAll(selector) {
    return this.body.querySelectorAll(selector);
  }

  addEventListener() {}

  removeEventListener() {}

  element(tagName, id, attrs = {}) {
    const node = new FakeElement(tagName);
    node.id = id;
    node.setAttribute("id", id);
    for (const [name, value] of Object.entries(attrs)) {
      node.setAttribute(name, value);
    }
    this.byId.set(id, node);
    return node;
  }
}

/* ------------------------------------------------------------------ */
/* Módulos sustituidos                                                 */
/* ------------------------------------------------------------------ */

const CONFIG_URL = new URL("../../js/config.js", import.meta.url).href;
const API_CLIENT_URL = new URL(
  "../../js/books/booksApiClient.js",
  import.meta.url
).href;
const REPOSITORY_URL = new URL(
  "../../js/books/booksRepository.js",
  import.meta.url
).href;
const BOOKS_VIEW_URL = new URL(
  "../../js/books/booksView.js",
  import.meta.url
).href;

const NETWORK_MESSAGE =
  "No se pudo conectar con Open Library. Puedes añadir el libro manualmente.";

/** Error de red con forma de BooksApiError (código NETWORK). */
function networkError() {
  return Object.assign(new Error("fetch failed"), { code: "NETWORK" });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const calls = { search: [], subject: [] };
const behavior = {
  search: () => Promise.reject(networkError()),
  subject: () => Promise.reject(networkError()),
};

function resetBehavior() {
  calls.search.length = 0;
  calls.subject.length = 0;
  behavior.search = () => Promise.reject(networkError());
  behavior.subject = () => Promise.reject(networkError());
}

mock.module(CONFIG_URL, {
  namedExports: { GOOGLE_BOOKS_API_KEY: "" },
});

mock.module(API_CLIENT_URL, {
  namedExports: {
    searchBooks: (query) => {
      calls.search.push(String(query));
      return behavior.search(query);
    },
    browseBooksBySubject: (subject) => {
      calls.subject.push(String(subject));
      return behavior.subject(subject);
    },
    isGoogleBooksConfigured: () => false,
    lookupIsbn: () => Promise.resolve(null),
    openLibraryCoverUrl: () => "",
  },
});

mock.module(REPOSITORY_URL, {
  namedExports: {
    NOTE_CONTENT_ERROR_MESSAGE: "La nota no puede estar vacía.",
    addFromCatalog: async () => null,
  addManual: async () => null,
  addNote: async () => null,
  applyPage: async () => null,
  createCollection: async () => null,
  deleteBook: async () => null,
  deleteCollection: async () => null,
  deleteNote: async () => null,
  ensureDetailCached: async () => null,
  getBook: async () => null,
  incrementReread: async () => null,
  listBooks: async () => [],
  listCollections: async () => [],
  loadNotes: async () => [],
  setBookStatus: async () => null,
  setCollections: async () => null,
  setFavorite: async () => null,
  setFormat: async () => null,
  setOwned: async () => null,
  subscribeBook: () => () => {},
  subscribeBooks: (onData) => {
    queueMicrotask(() => onData([]));
    return () => {};
  },
  toggleNoteFavorite: async () => null,
  updateCollection: async () => null,
  updatePersonal: async () => null,
  },
});

/* ------------------------------------------------------------------ */
/* Globales y montaje de la vista                                      */
/* ------------------------------------------------------------------ */

globalThis.HTMLElement = FakeElement;
globalThis.window = { confirm: () => false };

// Los ~104 ids que cacheElements() lee con byId("...").
const ALL_IDS = [
  "book-detail",
  "book-detail-authors",
  "book-detail-close",
  "book-detail-collections",
  "book-detail-cover",
  "book-detail-current-page",
  "book-detail-delete",
  "book-detail-description",
  "book-detail-dirty-warning",
  "book-detail-external-rating",
  "book-detail-favorite",
  "book-detail-finished",
  "book-detail-format",
  "book-detail-genres",
  "book-detail-isbn",
  "book-detail-language",
  "book-detail-note-chapter",
  "book-detail-note-comment",
  "book-detail-note-error",
  "book-detail-note-form",
  "book-detail-note-page",
  "book-detail-note-quote",
  "book-detail-notes",
  "book-detail-notes-count",
  "book-detail-notes-empty",
  "book-detail-notes-error",
  "book-detail-notes-filter",
  "book-detail-notes-filter-empty",
  "book-detail-notes-list",
  "book-detail-note-submit",
  "book-detail-ol-link",
  "book-detail-owned",
  "book-detail-page-apply",
  "book-detail-pages",
  "book-detail-progress",
  "book-detail-publisher",
  "book-detail-refresh",
  "book-detail-reread-count",
  "book-detail-reread-inc",
  "book-detail-review",
  "book-detail-save",
  "book-detail-series",
  "book-detail-spoiler-reveal",
  "book-detail-spoilers",
  "book-detail-spoiler-warning",
  "book-detail-started",
  "book-detail-status",
  "book-detail-subtitle",
  "book-detail-tags",
  "book-detail-title",
  "book-detail-total-pages",
  "book-detail-user-rating",
  "book-detail-year",
  "books-catalog-empty",
  "books-catalog-error",
  "books-catalog-genres",
  "books-catalog-grid",
  "books-catalog-results",
  "books-catalog-search",
  "books-collection-description",
  "books-collection-name",
  "books-collections-empty",
  "books-collections-form",
  "books-collections-list",
  "books-collection-submit",
  "books-error",
  "books-gb-warning",
  "books-isbn-error",
  "books-library-clear",
  "books-library-collection",
  "books-library-count",
  "books-library-empty",
  "books-library-error",
  "books-library-format",
  "books-library-genre",
  "books-library-grid",
  "books-library-owned",
  "books-library-search",
  "books-library-sort",
  "books-library-status",
  "books-manual-author",
  "books-manual-error",
  "books-manual-form",
  "books-manual-format",
  "books-manual-isbn",
  "books-manual-open",
  "books-manual-pages",
  "books-manual-status",
  "books-manual-submit",
  "books-manual-title",
  "books-manual-year",
  "books-panel-catalog",
  "books-panel-collections",
  "books-panel-library",
  "books-section",
  "books-stats-avg-external",
  "books-stats-avg-user",
  "books-stats-owned",
  "books-stats-pages",
  "books-stats-read",
  "books-stats-reading",
  "books-tab-catalog",
  "books-tab-collections",
  "books-tab-library",
];

function tagFor(id) {
  if (id === "book-detail") return "dialog";
  if (id.endsWith("-form")) return "form";
  if (id.startsWith("books-tab")) return "button";
  return "div";
}

/**
 * Construye el árbol mínimo: todos los ids cacheables cuelgan de
 * #books-section (así #books-catalog-error tiene parentNode y los
 * chips son descendientes de la raíz, como en index.html).
 */
function buildDocument() {
  const doc = new FakeDocument();
  const section = doc.element("section", "books-section");
  doc.body.appendChild(section);

  for (const id of ALL_IDS) {
    if (id === "books-section") continue;
    const node = doc.element(tagFor(id), id);
    section.appendChild(node);
  }

  const genres = doc.byId.get("books-catalog-genres");
  const chip = new FakeElement("button");
  chip.setAttribute("data-book-role", "chip");
  chip.setAttribute("data-subject", "science fiction");
  chip.setAttribute("data-subject-id", "scifi");
  chip.textContent = "Ciencia ficción";
  genres.appendChild(chip);

  return doc;
}

const view = await import(BOOKS_VIEW_URL);

let mounted = false;

/** Limpia la montura anterior y monta sobre un DOM nuevo. */
async function mountFresh() {
  if (mounted) view.unmountBooks();
  resetBehavior();
  const doc = buildDocument();
  globalThis.document = doc;
  view.mountBooks();
  mounted = true;
  await settle();
  return doc;
}

/** Suelta microtareas (y algunos macrotasks) hasta que todo asiente. */
async function settle(rounds = 30) {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function pressEnter(input) {
  input.dispatchEvent({
    type: "keydown",
    key: "Enter",
    target: input,
    preventDefault() {},
  });
}

function retryButton(doc) {
  const anchor = doc.getElementById("books-catalog-error");
  if (!anchor || !anchor.parentNode) return null;
  return anchor.parentNode.querySelector('[data-book-role="catalog-retry"]');
}

/* ------------------------------------------------------------------ */
/* Casos                                                               */
/* ------------------------------------------------------------------ */

test("F-B02 · caso 1: la búsqueda fallida pinta el mensaje NETWORK y muestra Reintentar", async () => {
  const doc = await mountFresh();

  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();

  assert.deepEqual(calls.search, ["dune"], "Enter evita el debounce");

  const error = doc.getElementById("books-catalog-error");
  assert.equal(error.textContent, NETWORK_MESSAGE, "mensaje NETWORK literal");
  assert.equal(error.hidden, false);

  const retry = retryButton(doc);
  assert.ok(retry, "existe el botón [data-book-role=\"catalog-retry\"]");
  assert.equal(retry.hidden, false, "el botón está visible");
  assert.equal(retry.textContent, "Reintentar");
  assert.equal(retry.disabled, false);
});

test("F-B02 · caso 2: el browse por chip fallido pinta el mismo mensaje y ofrece Reintentar", async () => {
  const doc = await mountFresh();

  const root = doc.getElementById("books-section");
  const chips = root.querySelectorAll('[data-book-role="chip"]');
  assert.ok(chips.length >= 1, "hay chips bajo #books-section");

  const chip = chips[0];
  assert.equal(chip.getAttribute("data-subject"), "science fiction");
  assert.equal(chip.getAttribute("data-subject-id"), "scifi");

  chip.click();
  await settle();

  assert.deepEqual(calls.subject, ["science fiction"]);

  const error = doc.getElementById("books-catalog-error");
  assert.equal(error.textContent, NETWORK_MESSAGE, "mensaje NETWORK literal");
  assert.equal(error.hidden, false);

  const retry = retryButton(doc);
  assert.ok(retry, "existe el botón Reintentar tras fallar el chip");
  assert.equal(retry.hidden, false);
});

test("F-B02 · caso 3: Reintentar entra en estado ocupado y repite la última acción", async () => {
  const doc = await mountFresh();

  // --- búsqueda de texto -----------------------------------------
  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();

  const retry = retryButton(doc);
  assert.ok(retry && retry.hidden === false, "el botón está visible");

  const pendingSearch = deferred();
  behavior.search = () => pendingSearch.promise;

  retry.click();
  assert.equal(retry.disabled, true, "disabled mientras está en vuelo");
  assert.equal(retry.getAttribute("aria-busy"), "true");
  assert.equal(retry.textContent, "Reintentando…");
  assert.deepEqual(calls.search, ["dune", "dune"], "repite la misma query");

  pendingSearch.resolve([]);
  await settle();

  assert.equal(retry.disabled, false);
  assert.equal(retry.getAttribute("aria-busy"), null);
  assert.equal(retry.textContent, "Reintentar");

  // --- browse por chip -------------------------------------------
  const root = doc.getElementById("books-section");
  const chip = root.querySelectorAll('[data-book-role="chip"]')[0];
  chip.click();
  await settle();

  assert.ok(!retry.hidden, "el botón vuelve a mostrarse con el chip fallido");

  const pendingSubject = deferred();
  behavior.subject = () => pendingSubject.promise;
  const searchCallsBefore = calls.search.length;

  retry.click();
  assert.equal(retry.disabled, true);
  assert.equal(retry.getAttribute("aria-busy"), "true");
  assert.equal(retry.textContent, "Reintentando…");
  assert.deepEqual(
    calls.subject,
    ["science fiction", "science fiction"],
    "repite el mismo subject"
  );
  assert.equal(calls.search.length, searchCallsBefore, "no toca la búsqueda");

  pendingSubject.resolve([]);
  await settle();

  assert.equal(retry.disabled, false);
  assert.equal(retry.getAttribute("aria-busy"), null);
  assert.equal(retry.textContent, "Reintentar");
});

test("F-B02 · caso 4: una búsqueda exitosa sin resultados oculta el botón", async () => {
  const doc = await mountFresh();

  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();

  const retry = retryButton(doc);
  assert.ok(retry && retry.hidden === false, "visible tras el fallo");

  behavior.search = async () => [];
  input.value = "otra cosa";
  pressEnter(input);
  await settle();

  assert.equal(retry.hidden, true, "sin resultados no hay Reintentar");
  assert.equal(
    doc.getElementById("books-catalog-error").textContent,
    "",
    "el aviso anterior se limpia"
  );
  assert.match(
    doc.getElementById("books-catalog-empty").textContent,
    /Sin resultados/
  );
});

test("F-B02 · caso 5: bajar del mínimo anula la acción registrada y un error tardío no muestra el botón", async () => {
  const doc = await mountFresh();

  const input = doc.getElementById("books-catalog-search");
  const pending = deferred();
  behavior.search = () => pending.promise;

  input.value = "dune";
  pressEnter(input); // búsqueda en vuelo, con acción registrada
  await settle();

  const retry = retryButton(doc);
  assert.ok(retry, "el botón ya existe (creado en el montaje)");
  assert.equal(retry.hidden, true, "aún no hay error: oculto");

  // Por debajo del mínimo (1 carácter): la acción se anula.
  input.value = "d";
  pressEnter(input);
  await settle();

  assert.equal(retry.hidden, true, "sin acción no se ofrece Reintentar");

  // El error llega después: el token caducado no pinta nada.
  pending.reject(networkError());
  await settle();

  assert.equal(
    doc.getElementById("books-catalog-error").textContent,
    "",
    "el error tardío no pinta mensaje"
  );
  assert.equal(retry.hidden, true, "el error tardío no muestra Reintentar");

  // Sin acción registrada, pulsar el botón no reinvoca nada.
  const before = calls.search.length;
  retry.click();
  await settle();
  assert.equal(calls.search.length, before, "sin acción no hay reintento");
});

test("F-B02 · caso 6: unmountBooks elimina el botón Reintentar del DOM", async () => {
  const doc = await mountFresh();
  const anchor = doc.getElementById("books-catalog-error");
  assert.ok(anchor.parentNode, "#books-catalog-error cuelga de un padre");

  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();

  const retry = retryButton(doc);
  assert.ok(retry && retry.parentNode, "el botón está insertado en el DOM");

  view.unmountBooks();
  mounted = false;

  assert.equal(retry.parentNode, null, "el cleanup retira el botón");
  const root = doc.getElementById("books-section");
  assert.equal(
    root.querySelectorAll('[data-book-role="catalog-retry"]').length,
    0,
    "no queda ningún Reintentar en la sección"
  );
});

test("F-B02 · caso 7: el reintento ocupado ignora los clics extra (guarda de reentrada)", async () => {
  const doc = await mountFresh();

  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();

  const retry = retryButton(doc);
  assert.ok(retry && retry.hidden === false, "el botón está visible tras el fallo");

  const pendingSearch = deferred();
  behavior.search = () => pendingSearch.promise;

  retry.click();
  assert.equal(retry.disabled, true, "disabled mientras está en vuelo");
  assert.deepEqual(calls.search, ["dune", "dune"], "un único reintento");

  // Clics extra con el botón todavía ocupado: la reentrada no dispara
  // ninguna petición más.
  retry.click();
  retry.click();
  await settle();

  assert.deepEqual(
    calls.search,
    ["dune", "dune"],
    "la guarda de ocupado evita peticiones adicionales"
  );
  assert.equal(retry.disabled, true, "sigue ocupado");
  assert.equal(retry.getAttribute("aria-busy"), "true");
  assert.equal(retry.textContent, "Reintentando…");

  pendingSearch.resolve([]);
  await settle();

  assert.equal(retry.disabled, false, "al resolver vuelve a estar disponible");
  assert.equal(retry.getAttribute("aria-busy"), null);
  assert.equal(retry.textContent, "Reintentar");
});

test("F-B02 · caso 8: un unmount con el reintento en vuelo no lanza y no afecta al montaje nuevo", async () => {
  const doc = await mountFresh();

  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();

  const retry = retryButton(doc);
  assert.ok(retry && retry.hidden === false, "el botón está visible tras el fallo");

  const staleSearch = deferred();
  behavior.search = () => staleSearch.promise;

  retry.click();
  assert.equal(retry.disabled, true, "el reintento está en vuelo");

  // Unmount con la petición en vuelo: nunca debe lanzar.
  assert.doesNotThrow(
    () => {
      view.unmountBooks();
    },
    "el unmount con un reintento en vuelo no lanza"
  );
  mounted = false;

  // Montaje nuevo: tiene su propio botón, libre y sin estado ocupado.
  const newDoc = await mountFresh();
  const newInput = newDoc.getElementById("books-catalog-search");
  newInput.value = "dune";
  pressEnter(newInput);
  await settle();

  const newRetry = retryButton(newDoc);
  assert.ok(
    newRetry && newRetry.hidden === false,
    "el montaje nuevo tiene su propio botón visible"
  );
  assert.equal(newRetry.disabled, false, "el botón nuevo no está deshabilitado");
  assert.equal(newRetry.getAttribute("aria-busy"), null, "el botón nuevo no está ocupado");
  assert.equal(newRetry.textContent, "Reintentar");

  // El montaje nuevo entra también en estado ocupado.
  const freshSearch = deferred();
  behavior.search = () => freshSearch.promise;
  newRetry.click();
  assert.equal(newRetry.disabled, true, "el botón nuevo está ocupado");
  assert.equal(newRetry.getAttribute("aria-busy"), "true");
  assert.equal(newRetry.textContent, "Reintentando…");

  // La respuesta tardía del montaje viejo no puede tocar el botón nuevo.
  staleSearch.resolve([]);
  await settle();

  assert.equal(newRetry.disabled, true, "el botón nuevo sigue ocupado");
  assert.equal(newRetry.getAttribute("aria-busy"), "true");
  assert.equal(newRetry.textContent, "Reintentando…");

  freshSearch.resolve([]);
  await settle();

  assert.equal(newRetry.disabled, false, "el botón nuevo vuelve a estar disponible");
  assert.equal(newRetry.getAttribute("aria-busy"), null);
  assert.equal(newRetry.textContent, "Reintentar");
});

test("F-B02 · caso 9: la respuesta tardía de un montaje anterior no pinta en el montaje nuevo", async () => {
  const doc = await mountFresh();

  const staleSearch = deferred();
  behavior.search = () => staleSearch.promise;

  const input = doc.getElementById("books-catalog-search");
  input.value = "dune";
  pressEnter(input);
  await settle();
  assert.deepEqual(calls.search, ["dune"], "la búsqueda del montaje viejo está en vuelo");

  view.unmountBooks();
  mounted = false;

  // Montaje nuevo: su propia búsqueda responde con un resultado vacío.
  const newDoc = await mountFresh();
  behavior.search = async () => [];
  const newInput = newDoc.getElementById("books-catalog-search");
  newInput.value = "dune";
  pressEnter(newInput);
  await settle();

  const empty = newDoc.getElementById("books-catalog-empty");
  const grid = newDoc.getElementById("books-catalog-grid");
  assert.match(empty.textContent, /Sin resultados/, "el montaje nuevo muestra su resultado");
  assert.equal(grid.hidden, true, "la rejilla del montaje nuevo sigue vacía");

  // Llega la respuesta del montaje viejo: el token la caduca.
  staleSearch.resolve([
    { title: "Libro fantasma", authors: ["Anónimo"], publishYear: 1999 },
  ]);
  await settle();

  assert.match(
    empty.textContent,
    /Sin resultados/,
    "la respuesta tardía no repinta el catálogo"
  );
  assert.equal(grid.hidden, true, "la respuesta tardía no enseña la rejilla");
  assert.equal(
    newDoc.getElementById("books-catalog-error").textContent,
    "",
    "la respuesta tardía no pinta ningún error"
  );
});
