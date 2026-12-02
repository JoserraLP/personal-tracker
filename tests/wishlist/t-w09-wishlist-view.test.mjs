// =============================================================
// T-W09 — `js/wishlist/wishlistView.js` (REQ-W01, REQ-W04, REQ-W05,
// REQ-W08, UI-W05, ALG-W02, ALG-W03, ALG-W06, ALG-W07, D-W02).
//
// QA of the view closure: it drives the real `mountWishlist()` /
// `unmountWishlist()` against a fake DOM (id index + `Element`,
// `document` and `window` globals) and the in-memory Firestore
// double of `tests/wishlist/helpers.mjs` (`loadRepository()`), so
// every "zero writes" criterion is asserted with the real write log
// of the repository.
//
// Mocked modules (flag `--experimental-test-module-mocks`):
//   - `js/firebase.js` — via `loadRepository()` (helpers.mjs).
//   - `js/wishlist/wishlistSearch.js` — the catalog adapter would
//     pull the three `*ApiClient.js` modules (config/network) that
//     these criteria never touch.
// `wishlistView.js`, `wishlistState.js` and `wishlistRepository.js`
// run for real; no production file is modified.
//
// Covered acceptance criteria:
//   AC-W01  First entry seeds the 10 DB-W01 categories in Spanish
//           (filter + manager list) with 10 writes; a second entry
//           performs 0 writes (ALG-W06).
//   AC-W02  Category form: `Fotografía 2` shows the Spanish warning
//           with 0 writes; `cat_fotografia` is stored with 1 write.
//   AC-W03  Legacy `cat_juegos` -> `cat_games` driven by the view:
//           3 items migrated, old doc deleted, second entry is a
//           no-op (D-W02).
//   REQ-W01 System categories are never deleted (view guard, 0
//           writes); custom ones are deleted after confirmation.
//   REQ-W04 `#wishlist-import` shows the Spanish count summary and
//           stays idempotent (ALG-W02).
//   AC-W08  «Comprado» promotes the real vinyl (ALG-W03 fields) with
//           the Spanish feedback and exactly 2 writes.
//   AC-W09  Repeat mark -> 0 writes; target already owned -> only the
//           item is written; games/books get owned + backlog/to_read.
//   AC-W12  `#wishlist-print` dumps `deriveWishlistPrintSnapshot`
//           into the print sheet and calls `window.print()`.
// =============================================================

import assert from "node:assert/strict";
import test, { mock } from "node:test";

import {
  UID,
  writes,
  writeCount,
  loadRepository,
  resetStore,
  setUser,
  seedCategory,
  getCategory,
  hasCategory,
  countCategoryDocs,
  seedItem,
  getItem,
  countItemDocs,
  seedLibraryDoc,
  getLibraryDoc,
  todayLocalIso,
  baseItemDoc,
  baseCategoryDoc,
  baseVinylDoc,
  baseGameDoc,
  baseBookDoc,
} from "./helpers.mjs";

import { deriveWishlistPrintSnapshot } from "../../js/wishlist/wishlistState.js";

/* ------------------------------------------------------------- */
/* Fake DOM: id index + Element/document/window globals           */
/* ------------------------------------------------------------- */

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
}

/** Minimal event: enough for `preventDefault` and a `target`. */
function createEvent(type, target) {
  return {
    type,
    target,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

/** `data-wishlist-action` -> `wishlistAction` (inverse of dataset). */
function dataAttrToKey(attr) {
  return attr.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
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
    this.children = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.listeners = new Map();
    // The view reads/writes `dataset` as a plain object (cards,
    // category entries, print sheet blocks).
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

  get options() {
    return this.children;
  }

  /** The print sheet is connected when it hangs under #wishlist-section. */
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node.id === "wishlist-section";
  }

  setAttribute(name, value) {
    this.attrs.set(String(name), String(value));
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  appendChild(child) {
    this.children.push(child);
    child.parentNode = this;
    return child;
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

  /** Supports the `[data-…]` selectors of the delegated handlers. */
  closest(selector) {
    const match = /^\[([A-Za-z0-9_-]+)\]$/.exec(selector);
    let node = this;
    while (node) {
      if (match) {
        const attr = match[1];
        if (node.attrs && node.attrs.has(attr)) return node;
        if (attr.startsWith("data-") && node.dataset) {
          const key = dataAttrToKey(attr);
          if (Object.prototype.hasOwnProperty.call(node.dataset, key)) {
            return node;
          }
        }
      }
      node = node.parentNode;
    }
    return null;
  }

  /** Only the header lookup of `cacheElements()` is needed. */
  querySelector(selector) {
    if (selector === ".wishlist-section__header") {
      return (
        this.children.find(
          (child) => child.className === "wishlist-section__header"
        ) ?? null
      );
    }
    return null;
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

  focus() {}
}

/** @type {Map<string, FakeElement>} */
const elements = new Map();

function register(id, tag, options = {}) {
  const element = new FakeElement(tag);
  element.id = id;
  if (options.text !== undefined) element.textContent = options.text;
  if (options.className) element.className = options.className;
  if (options.hidden === true) element.hidden = true;
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) {
      element.setAttribute(name, value);
    }
  }
  elements.set(id, element);
  return element;
}

function asDialog(element) {
  element.showModal = function showModal() {
    this.open = true;
  };
  element.close = function close() {
    if (!this.open) return;
    this.open = false;
    this.dispatch("close");
  };
  return element;
}

/** Rebuilds the `#wishlist-section` skeleton of index.html. */
function rebuildDom() {
  elements.clear();

  const root = register("wishlist-section", "section");
  const header = new FakeElement("header");
  header.className = "wishlist-section__header";
  root.appendChild(header);

  register("wishlist-error", "p", { hidden: true });
  register("wishlist-status", "p", { hidden: true });
  register("wishlist-add", "button", { text: "Añadir deseo" });
  register("wishlist-import", "button", { text: "Importar pendientes" });
  register("wishlist-manage-categories", "button", {
    text: "Gestionar categorías",
  });
  register("wishlist-print", "button", { text: "Imprimir" });

  register("wishlist-search", "input");
  register("wishlist-search-mode", "button", { text: "Buscar en catálogos" });
  register("wishlist-catalog-results", "div", { hidden: true });
  register("wishlist-catalog-list", "div");

  register("wishlist-filter-status", "select");
  register("wishlist-filter-category", "select");
  register("wishlist-filter-priority", "select");
  register("wishlist-sort", "select");

  register("wishlist-summary", "p");
  register("wishlist-list", "div");
  register("wishlist-empty", "p", { hidden: true });

  asDialog(register("wishlist-item-dialog", "dialog"));
  register("wishlist-item-form", "form");
  register("wishlist-item-dialog-title", "h2");
  register("wishlist-item-title", "input");
  register("wishlist-item-price", "input");
  register("wishlist-item-url", "input");
  register("wishlist-item-category", "select");
  register("wishlist-item-priority", "select");
  register("wishlist-item-description", "textarea");
  register("wishlist-item-error", "p", { hidden: true });
  register("wishlist-item-cancel", "button", { text: "Cancelar" });
  register("wishlist-item-submit", "button", { text: "Guardar" });

  asDialog(register("wishlist-category-dialog", "dialog"));
  register("wishlist-category-form", "form");
  register("wishlist-category-dialog-title", "h2");
  register("wishlist-category-id", "input");
  register("wishlist-category-name", "input");
  register("wishlist-category-color", "input");
  register("wishlist-category-icon", "input");
  register("wishlist-category-error", "p", { hidden: true });
  register("wishlist-category-cancel", "button", { text: "Cancelar" });
  register("wishlist-category-submit", "button", { text: "Guardar" });
  register("wishlist-category-list", "ul");
}

const body = new FakeElement("body");
body.id = "body";

globalThis.document = {
  getElementById: (id) => elements.get(id) ?? null,
  createElement: (tag) => new FakeElement(tag),
  body,
};
globalThis.Element = FakeElement;

/** `window.print()` log: `{ sheet }` records the state at print time. */
const printLog = [];
const confirmState = { answer: true, messages: [] };
const windowListeners = new Map();

function findPrintOutput() {
  const root = elements.get("wishlist-section");
  if (!root) return null;
  return root.children.find((child) => child.id === "wishlist-print-output") ?? null;
}

globalThis.window = {
  print() {
    const sheet = findPrintOutput();
    printLog.push({ sheet: Boolean(sheet), text: sheet ? sheet.textContent : "" });
  },
  confirm(message) {
    confirmState.messages.push(message);
    return confirmState.answer;
  },
  addEventListener(type, handler) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(handler);
  },
  removeEventListener(type, handler) {
    const list = windowListeners.get(type);
    if (!list) return;
    const index = list.indexOf(handler);
    if (index !== -1) list.splice(index, 1);
  },
};

function dispatchWindow(type) {
  const event = createEvent(type, globalThis.window);
  for (const handler of [...(windowListeners.get(type) ?? [])]) handler(event);
  return event;
}

/* ------------------------------------------------------------- */
/* Doubles and helpers                                            */
/* ------------------------------------------------------------- */

// The real `wishlistSearch.js` pulls the three `*ApiClient.js`
// modules (config + network); the view does not need them here.
mock.module(new URL("../../js/wishlist/wishlistSearch.js", import.meta.url).href, {
  namedExports: {
    WISHLIST_LIBRARY_ORDER: ["vinyls", "games", "books"],
    WISHLIST_LIBRARY_LABELS: {
      vinyls: "Vinilos",
      games: "Videojuegos",
      books: "Libros",
    },
    searchWishlistCatalogs: async () => [],
    groupWishlistCatalogSuggestions: () => [],
  },
});

const repo = await loadRepository();
const { mountWishlist, unmountWishlist } = await import(
  "../../js/wishlist/wishlistView.js"
);

/** Lets every `void`-chained promise of the view settle. */
async function settle(rounds = 8) {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Unmounts, clears the Firestore double and rebuilds the DOM. */
function beginTest() {
  unmountWishlist();
  resetStore();
  setUser(UID);
  rebuildDom();
  printLog.length = 0;
  confirmState.answer = true;
  confirmState.messages.length = 0;
}

async function mountAndSettle() {
  mountWishlist();
  await settle();
}

/** A second entry: fresh DOM, same store (idempotency proof). */
async function enterAgain() {
  unmountWishlist();
  rebuildDom();
  mountWishlist();
  await settle();
}

function el(id) {
  const node = elements.get(id);
  assert.ok(node, `missing #${id} in the fake DOM`);
  return node;
}

function clickOn(dispatcher, target = dispatcher) {
  dispatcher.dispatch("click", createEvent("click", target));
}

function submitForm(form) {
  form.dispatch("submit", createEvent("submit", form));
}

function findWhere(root, predicate) {
  if (!root) return null;
  if (predicate(root)) return root;
  for (const child of root.children ?? []) {
    const found = findWhere(child, predicate);
    if (found) return found;
  }
  return null;
}

function findEntry(categoryId) {
  return findWhere(
    el("wishlist-category-list"),
    (node) => node.dataset && node.dataset.id === categoryId
  );
}

function findCardAction(action, itemId) {
  return findWhere(
    el("wishlist-list"),
    (node) =>
      node.dataset &&
      node.dataset.wishlistAction === action &&
      node.dataset.id === itemId
  );
}

function seedOptionsNames() {
  return el("wishlist-filter-category").options.map(
    (option) => option.textContent
  );
}

const EXPECTED_SEED_NAMES = [
  "Ropa y calzado",
  "Moto",
  "Viajes",
  "Tecnología",
  "Hogar",
  "Otros",
  "Multimedia",
  "Vinilos",
  "Videojuegos",
  "Libros",
];

/* ------------------------------------------------------------- */
/* AC-W01 — idempotent seed of the 10 system categories           */
/* ------------------------------------------------------------- */

test("AC-W01 · la primera entrada siembra las 10 categorías en español y la segunda no escribe nada", async () => {
  beginTest();
  await mountAndSettle();

  assert.equal(el("wishlist-error").hidden, true, "sin error de carga");
  assert.equal(countCategoryDocs(), 10, "10 documentos de categoría");
  assert.equal(writeCount(), 10, "10 escrituras en la primera entrada");

  const names = seedOptionsNames();
  for (const expected of EXPECTED_SEED_NAMES) {
    assert.ok(names.includes(expected), `falta la categoría «${expected}»`);
  }

  const list = el("wishlist-category-list");
  assert.equal(list.children.length, 10, "el gestor lista las 10");
  for (const entry of list.children) {
    assert.equal(entry.dataset.system, "true", "las 10 son del sistema");
    assert.equal(
      findWhere(entry, (node) => node.dataset.wishlistCategoryAction === "delete"),
      null,
      "ninguna lleva botón «Eliminar»"
    );
  }

  await enterAgain();

  assert.equal(writeCount(), 10, "0 escrituras en la segunda entrada");
  assert.equal(countCategoryDocs(), 10, "siguen siendo 10");
  assert.equal(el("wishlist-category-list").children.length, 10);
  for (const expected of EXPECTED_SEED_NAMES) {
    assert.ok(seedOptionsNames().includes(expected), `sigue «${expected}»`);
  }
});

/* ------------------------------------------------------------- */
/* AC-W03 — legacy rename driven by the view (D-W02)              */
/* ------------------------------------------------------------- */

test("AC-W03 · la entrada por la vista migra cat_juegos → cat_games con los 3 ítems y no vuelve a escribir", async () => {
  beginTest();
  seedCategory(
    "cat_juegos",
    baseCategoryDoc({ id: "cat_juegos", nameEs: "Juegos", isSystem: false })
  );
  for (const id of ["wl1", "wl2", "wl3"]) {
    seedItem(id, baseItemDoc({ title: `Deseo ${id}`, categoryId: "cat_juegos" }));
  }

  await mountAndSettle();

  assert.equal(hasCategory("cat_juegos"), false, "el doc legado se borra");
  assert.ok(hasCategory("cat_games"), "existe cat_games");
  const games = getCategory("cat_games");
  assert.equal(games.nameEs, "Videojuegos");
  assert.equal(games.isSystem, true);

  for (const id of ["wl1", "wl2", "wl3"]) {
    assert.equal(getItem(id).categoryId, "cat_games", `${id} reasignado`);
  }
  assert.ok(seedOptionsNames().includes("Videojuegos"), "visible en el filtro");
  assert.equal(countCategoryDocs(), 10, "10 categorías tras la migración");

  // 1 set (cat_games) + 3 updates (ítems) + 1 delete (legado) del
  // rename, más 9 setDoc del seed que completa el sistema.
  assert.equal(writeCount(), 14, "escrituras de la primera entrada");

  await enterAgain();

  assert.equal(writeCount(), 14, "la segunda entrada no cambia nada");
  assert.equal(hasCategory("cat_juegos"), false);
  assert.equal(getItem("wl1").categoryId, "cat_games");
});

/* ------------------------------------------------------------- */
/* AC-W02 — slug validation in the view (0 writes on failure)     */
/* ------------------------------------------------------------- */

test("AC-W02 · un slug inválido no escribe nada y un slug válido guarda la categoría", async () => {
  beginTest();
  await mountAndSettle();
  const before = writeCount();

  clickOn(el("wishlist-manage-categories"));
  await settle();
  assert.equal(el("wishlist-category-dialog").open, true, "el diálogo abre");

  el("wishlist-category-id").value = "Fotografía 2";
  el("wishlist-category-name").value = "Fotografía";
  submitForm(el("wishlist-category-form"));
  await settle();

  const error = el("wishlist-category-error");
  assert.equal(error.hidden, false, "el aviso es visible");
  assert.equal(
    error.textContent,
    "El identificador debe empezar por «cat_» y usar solo minúsculas, números o guiones bajos."
  );
  assert.equal(writeCount(), before, "0 escrituras con slug inválido");
  assert.equal(countCategoryDocs(), 10, "ninguna categoría creada");

  el("wishlist-category-id").value = "cat_fotografia";
  el("wishlist-category-name").value = "Fotografía";
  submitForm(el("wishlist-category-form"));
  await settle();

  assert.equal(writeCount(), before + 1, "exactamente 1 escritura");
  assert.ok(hasCategory("cat_fotografia"));
  const created = getCategory("cat_fotografia");
  assert.equal(created.nameEs, "Fotografía");
  assert.equal(created.isSystem, false);
  assert.equal(countCategoryDocs(), 11);
  assert.equal(el("wishlist-category-error").hidden, true, "aviso limpiado");
  assert.equal(el("wishlist-status").textContent, "Categoría guardada.");
  assert.equal(el("wishlist-category-id").value, "", "el formulario se vacía");

  const entry = findEntry("cat_fotografia");
  assert.ok(entry, "la categoría aparece en el gestor");
  assert.equal(entry.dataset.system, "false");
  assert.ok(
    findWhere(entry, (node) => node.dataset.wishlistCategoryAction === "delete"),
    "las personalizadas sí llevan «Eliminar»"
  );
});

/* ------------------------------------------------------------- */
/* REQ-W01 — delete: system rejected, custom works                */
/* ------------------------------------------------------------- */

test("REQ-W01 · el gestor rechaza el borrado de categorías del sistema y borra las personalizadas", async () => {
  beginTest();
  await mountAndSettle();
  const before = writeCount();

  const systemEntry = findEntry("cat_other");
  assert.ok(systemEntry, "la entrada del sistema está pintada");
  assert.equal(systemEntry.dataset.system, "true");
  assert.equal(
    findWhere(systemEntry, (node) => node.dataset.wishlistCategoryAction === "delete"),
    null,
    "sin botón «Eliminar» en el sistema"
  );

  // A tampered DOM still hits the view guard before any repository
  // call (ALG-W07): zero writes and the Spanish warning.
  const rogue = document.createElement("button");
  rogue.dataset.wishlistCategoryAction = "delete";
  rogue.dataset.id = "cat_other";
  systemEntry.appendChild(rogue);
  clickOn(el("wishlist-category-list"), rogue);
  await settle();

  assert.equal(
    el("wishlist-category-error").textContent,
    "Ese identificador pertenece a una categoría del sistema."
  );
  assert.equal(writeCount(), before, "0 escrituras al rechazar");
  assert.ok(hasCategory("cat_other"), "el sistema sigue intacto");

  // Custom category: create it, then delete it after confirmation.
  el("wishlist-category-id").value = "cat_viajes_rapidos";
  el("wishlist-category-name").value = "Viajes rápidos";
  submitForm(el("wishlist-category-form"));
  await settle();
  assert.equal(writeCount(), before + 1, "1 escritura de alta");
  assert.ok(hasCategory("cat_viajes_rapidos"));

  const customEntry = findEntry("cat_viajes_rapidos");
  assert.ok(customEntry, "la personalizadas está en el gestor");
  const deleteButton = findWhere(
    customEntry,
    (node) => node.dataset.wishlistCategoryAction === "delete"
  );
  assert.ok(deleteButton, "las personalizadas sí llevan «Eliminar»");

  confirmState.answer = true;
  clickOn(el("wishlist-category-list"), deleteButton);
  await settle();

  assert.equal(hasCategory("cat_viajes_rapidos"), false, "borrada");
  assert.equal(writeCount(), before + 2, "1 alta + 1 borrado");
  assert.equal(countCategoryDocs(), 10, "vuelvo a las 10 del sistema");
  assert.equal(
    el("wishlist-status").textContent,
    "Categoría eliminada. Sus deseos se han movido a «Otros»."
  );
  assert.ok(
    confirmState.messages.some((message) => message.includes("Viajes rápidos")),
    "pregunta antes de borrar"
  );
});

/* ------------------------------------------------------------- */
/* REQ-W04 — reverse import with the Spanish count summary        */
/* ------------------------------------------------------------- */

test("REQ-W04 · #wishlist-import muestra el recuento en español y es idempotente", async () => {
  beginTest();
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({ title: "Vinilo pendiente", ownershipStatus: "wishlist" })
  );
  seedLibraryDoc(
    "vinyls",
    "v2",
    baseVinylDoc({ title: "Otro vinilo", ownershipStatus: "wishlist" })
  );
  seedLibraryDoc("games", "g1", baseGameDoc({ owned: false }));
  await mountAndSettle();

  const button = el("wishlist-import");
  const status = el("wishlist-status");
  const before = writeCount();

  clickOn(button);
  assert.equal(button.textContent, "Importando pendientes…", "estado ocupado");
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute("aria-busy"), "true");
  await settle();

  assert.equal(status.textContent, "Importación completada: 3 añadidos.");
  assert.equal(status.hidden, false, "el resumen es visible");
  assert.equal(writeCount() - before, 3, "1 escritura por artículo");
  assert.equal(countItemDocs(), 3);
  assert.equal(button.disabled, false, "el botón se reactiva");
  assert.equal(button.getAttribute("aria-busy"), null, "sin aria-busy");
  assert.equal(button.textContent, "Importar pendientes", "etiqueta restaurada");
  assert.equal(el("wishlist-error").hidden, true);

  const beforeSecond = writeCount();
  clickOn(button);
  await settle();

  assert.equal(
    status.textContent,
    "Importación completada: 0 añadidos · 3 ya estaban en la lista."
  );
  assert.equal(writeCount(), beforeSecond, "0 escrituras en la 2ª pasada");
  assert.equal(countItemDocs(), 3, "sin duplicados");
});

test("REQ-W04 · el recuento de #wishlist-import usa el singular cuando toca", async () => {
  beginTest();
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({ title: "Vinilo pendiente", ownershipStatus: "wishlist" })
  );
  await mountAndSettle();

  const button = el("wishlist-import");
  clickOn(button);
  await settle();
  assert.equal(
    el("wishlist-status").textContent,
    "Importación completada: 1 añadido."
  );

  clickOn(button);
  await settle();
  assert.equal(
    el("wishlist-status").textContent,
    "Importación completada: 0 añadidos · 1 ya estaba en la lista."
  );
  assert.equal(countItemDocs(), 1);
});

/* ------------------------------------------------------------- */
/* AC-W08 — «Comprado» promotes the real vinyl                    */
/* ------------------------------------------------------------- */

test("AC-W08 · «Comprado» promociona el vinilo real con feedback en español (2 escrituras)", async () => {
  beginTest();
  seedItem(
    "wl_buy",
    baseItemDoc({
      title: "Vinilo deseado",
      price: 20.5,
      coverUrl: "https://img.test/wish.jpg",
      sourceLibrary: "vinyls",
      sourceId: "v1",
      categoryId: "cat_vinyls",
    })
  );
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({
      ownershipStatus: "wishlist",
      acquiredAt: null,
      purchasePrice: null,
      coverUrl: "https://img.test/original.jpg",
    })
  );
  await mountAndSettle();

  const list = el("wishlist-list");
  const buy = findCardAction("buy", "wl_buy");
  assert.ok(buy, "el botón «Comprado» está en la tarjeta");

  const before = writeCount();
  clickOn(list, buy);
  await settle();

  assert.equal(
    el("wishlist-status").textContent,
    "Deseo marcado como comprado y actualizado en tu biblioteca."
  );
  assert.equal(el("wishlist-error").hidden, true, "sin error");
  assert.equal(writeCount() - before, 2, "1 escritura en el deseo + 1 en el vinilo");

  const item = getItem("wl_buy");
  assert.equal(item.status, "purchased");
  assert.equal(item.purchasedAt, todayLocalIso());

  const vinyl = getLibraryDoc("vinyls", "v1");
  assert.equal(vinyl.ownershipStatus, "owned");
  assert.equal(vinyl.purchasePrice, 20.5, "price del deseo (ALG-W03)");
  assert.equal(vinyl.acquiredAt, todayLocalIso(), "acquiredAt de hoy");
  assert.equal(
    vinyl.coverUrl,
    "https://img.test/wish.jpg",
    "la portada del deseo sobrescribe"
  );

  const buyAgain = findCardAction("buy", "wl_buy");
  assert.ok(buyAgain, "la tarjeta se repinta");
  assert.equal(buyAgain.disabled, true, "el botón queda deshabilitado");
});

/* ------------------------------------------------------------- */
/* AC-W09 — idempotent mark, owned target, games and books        */
/* ------------------------------------------------------------- */

test("AC-W09 · marcar dos veces «Comprado» sin origen: la 2ª no escribe y avisa en español", async () => {
  beginTest();
  seedItem("wl_plain", baseItemDoc({ title: "Deseo sin origen" }));
  await mountAndSettle();

  const list = el("wishlist-list");

  const before = writeCount();
  clickOn(list, findCardAction("buy", "wl_plain"));
  await settle();
  assert.equal(
    el("wishlist-status").textContent,
    "Deseo marcado como comprado."
  );
  assert.equal(writeCount() - before, 1, "solo el deseo se marca");
  assert.equal(getItem("wl_plain").status, "purchased");

  const beforeSecond = writeCount();
  // The fake DOM still delivers the click on the disabled button, so
  // the idempotency guard of the view is exercised.
  clickOn(list, findCardAction("buy", "wl_plain"));
  await settle();
  assert.equal(
    el("wishlist-status").textContent,
    "Este deseo ya estaba marcado como comprado."
  );
  assert.equal(writeCount(), beforeSecond, "0 escrituras en la 2ª marca");
});

test("AC-W09 · el destino ya poseído solo recibe la escritura del deseo y el feedback lo dice", async () => {
  beginTest();
  seedItem(
    "wl_own",
    baseItemDoc({
      title: "Ya poseído",
      sourceLibrary: "vinyls",
      sourceId: "v1",
      categoryId: "cat_vinyls",
    })
  );
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({
      ownershipStatus: "owned",
      acquiredAt: "2024-01-01",
      purchasePrice: 99,
    })
  );
  await mountAndSettle();

  const before = writeCount();
  const writesBefore = writes.length;
  clickOn(el("wishlist-list"), findCardAction("buy", "wl_own"));
  await settle();

  assert.equal(
    el("wishlist-status").textContent,
    "Deseo marcado como comprado. El objeto ya estaba en tu biblioteca."
  );
  const newWrites = writes.slice(writesBefore);
  assert.equal(newWrites.length, 1, "solo el deseo se escribe");
  assert.equal(writeCount() - before, 1);
  assert.ok(
    newWrites.every((entry) => entry.path.includes("/wishlist_items/")),
    "ninguna escritura en la biblioteca"
  );

  const vinyl = getLibraryDoc("vinyls", "v1");
  assert.equal(vinyl.purchasePrice, 99, "el vinilo no se toca");
  assert.equal(vinyl.acquiredAt, "2024-01-01");
  assert.equal(getItem("wl_own").status, "purchased");
});

test("AC-W09 · juegos y libros pendientes pasan a owned con backlog/to_read", async () => {
  beginTest();
  seedItem(
    "wl_game",
    baseItemDoc({
      title: "Juego deseado",
      coverUrl: "https://img.test/game-wish.jpg",
      sourceLibrary: "games",
      sourceId: "g1",
      categoryId: "cat_games",
    })
  );
  seedItem(
    "wl_book",
    baseItemDoc({
      title: "Libro deseado",
      coverUrl: "https://img.test/book-wish.jpg",
      sourceLibrary: "books",
      sourceId: "b1",
      categoryId: "cat_books",
    })
  );
  seedLibraryDoc(
    "games",
    "g1",
    baseGameDoc({ owned: false, status: "none", coverUrl: null })
  );
  seedLibraryDoc(
    "books",
    "b1",
    baseBookDoc({ owned: false, status: "none", coverUrl: null })
  );
  await mountAndSettle();

  const list = el("wishlist-list");

  let before = writeCount();
  clickOn(list, findCardAction("buy", "wl_game"));
  await settle();
  assert.equal(
    el("wishlist-status").textContent,
    "Deseo marcado como comprado y actualizado en tu biblioteca."
  );
  assert.equal(writeCount() - before, 2, "deseo + juego");
  const game = getLibraryDoc("games", "g1");
  assert.equal(game.owned, true);
  assert.equal(game.status, "backlog");
  assert.equal(game.coverUrl, "https://img.test/game-wish.jpg");

  before = writeCount();
  clickOn(list, findCardAction("buy", "wl_book"));
  await settle();
  assert.equal(writeCount() - before, 2, "deseo + libro");
  const book = getLibraryDoc("books", "b1");
  assert.equal(book.owned, true);
  assert.equal(book.status, "to_read");
  assert.equal(book.coverUrl, "https://img.test/book-wish.jpg");

  assert.equal(getItem("wl_game").status, "purchased");
  assert.equal(getItem("wl_book").status, "purchased");
  assert.equal(el("wishlist-error").hidden, true);
});

/* ------------------------------------------------------------- */
/* AC-W12 — print sheet over the pure snapshot + window.print()   */
/* ------------------------------------------------------------- */

test("AC-W12 · #wishlist-print vuelca el snapshot puro y llama a window.print()", async () => {
  beginTest();
  seedItem(
    "wl_print",
    baseItemDoc({
      title: "Vinilo para imprimir",
      price: 12.5,
      categoryId: "cat_vinyls",
    })
  );
  seedItem(
    "wl_other",
    baseItemDoc({ title: "Otro deseo", price: 7.5, categoryId: "cat_other" })
  );
  await mountAndSettle();

  assert.equal(findPrintOutput(), null, "antes de imprimir no hay hoja");

  const button = el("wishlist-print");
  clickOn(button);

  assert.equal(printLog.length, 1, "window.print() se invoca una vez");
  assert.equal(printLog[0].sheet, true, "la hoja ya está pintada al imprimir");
  assert.equal(
    el("wishlist-status").textContent,
    "Lista de deseos preparada para imprimir."
  );
  assert.equal(button.disabled, false, "el botón se reactiva");
  assert.equal(button.getAttribute("aria-busy"), null);
  assert.equal(
    button.getAttribute("aria-controls"),
    "wishlist-print-output",
    "el botón apunta a la hoja"
  );

  const sheet = findPrintOutput();
  assert.ok(sheet, "#wishlist-print-output existe");
  assert.equal(sheet.getAttribute("aria-hidden"), "true");
  assert.equal(sheet.className, "wishlist-print");

  // The sheet mirrors the pure snapshot of the state module.
  const items = await repo.listWishlistItems();
  const categories = await repo.listWishlistCategories();
  const snapshot = deriveWishlistPrintSnapshot(items, categories);
  assert.equal(snapshot.sections.length, 2, "Vinilos + Otros");

  const text = sheet.textContent;
  assert.ok(text.includes("Lista de deseos"), "título de la hoja");
  assert.ok(text.includes("Generado:"), "fecha de generación");
  assert.ok(text.includes("Subtotal:"), "subtotales por categoría");
  assert.ok(text.includes("Total:"), "total general");
  assert.ok(text.includes("12,50"), "subtotal de Vinilos en es-ES");
  assert.ok(text.includes("20,00"), "total en es-ES");
  for (const section of snapshot.sections) {
    assert.ok(
      text.includes(section.category.nameEs),
      `sección «${section.category.nameEs}»`
    );
    for (const item of section.items) {
      assert.ok(text.includes(item.title), `ítem «${item.title}»`);
    }
  }

  assert.ok(document.body.classList.contains("has-print"), "estado de impresión");
  const header = el("wishlist-section").querySelector(
    ".wishlist-section__header"
  );
  assert.ok(header, "la cabecera se encuentra");
  assert.ok(header.dataset.generated, "fecha en la cabecera");

  // `afterprint` cleans the state when the print dialog closes.
  dispatchWindow("afterprint");
  assert.equal(document.body.classList.contains("has-print"), false);
  assert.equal(findPrintOutput(), null, "la hoja se retira");
  assert.equal(button.getAttribute("aria-controls"), null);
  assert.equal(header.dataset.generated, undefined, "fecha retirada");
});
