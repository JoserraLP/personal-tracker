// =============================================================
// T-SAS-06 (fix-search-add-sync) — QA de `vinylsView` de
// `js/vinyls/vinylsView.js`: AC-SAS-01a, AC-SAS-01b, AC-SAS-01c,
// AC-SAS-02c, AC-SAS-03a, AC-SAS-03b, AC-SAS-03c y AC-SAS-03e.
//
// `vinylsView.js` importa el repositorio (Firebase), así que no se
// puede cargar tal cual en Node. Sigue el patrón de
// `tests/vinyls/vinylsDetail.test.mjs`: se extraen del fuente (solo
// lectura) las funciones del alta (`refreshCatalogAddButtons`,
// `handleAddToCollection`, `handleDetailAdd`,
// `ensureDetailAddButton`, `updateDetailAddButton`) y se ejecutan con
// `new Function` sobre un DOM falso (sin jsdom, sin red, sin timers —
// NFR-SAS-01). Los identificadores externos (`els`, `addedItems`,
// `library`, `cardKey`, `isInCollection`, `addFromCatalog`,
// `ensureLibrarySnapshot`, avisos, …) se inyectan como parámetros de
// la sandbox; el DOM falso solo expone
// getAttribute/setAttribute/hasAttribute/removeAttribute.
//
// `openDetail` NO se extrae (arrastra todo el pipeline de la ficha):
// AC-SAS-03b se cubre con inspección del orden de fuente.
//
// Cobertura por AC:
//  - AC-SAS-01a: éxito → botón liberado con «En colección» y sin
//    nuevos llamados a snapshot/alta tras asentar (sin re-búsqueda).
//  - AC-SAS-01b: rechazo → etiqueta original restaurada, sin
//    «Añadiendo…», aviso de error y sin timers (NFR-SAS-01).
//  - AC-SAS-01c: error desde el modal → SOLO se libera el botón del
//    modal; la tarjeta no cambia de estado.
//  - AC-SAS-02c: alta repetida del mismo ítem → `addedItems` sin
//    duplicados y `id` en forma de `string`.
//  - AC-SAS-03a: tras el éxito, tarjeta y modal muestran
//    «En colección» en el mismo tick (un solo await, sin timers).
//  - AC-SAS-03b: orden de fuente en `openDetail`
//    (`detailAddItem = null` → `updateDetailAddButton()` →
//    `openDetailDialog()`), inspeccionado desde el fuente.
//  - AC-SAS-03c: en error la verdad en memoria NO se marca y el
//    botón no lleva `data-in-library`.
//  - AC-SAS-03e: un botón con `data-busy="true"` en la raíz no se
//    libera ni se retitula con un refresh directo; solo su `finally`.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viewSrc = readFileSync(
  new URL("../../js/vinyls/vinylsView.js", import.meta.url),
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

/** Valor literal de una constante de cadena del fuente (JSON.parse). */
function constString(name) {
  const src = extractConst(name);
  const literal = src
    .slice(src.indexOf("=") + 1)
    .trim()
    .replace(/;$/, "")
    .trim();
  return JSON.parse(literal);
}

// Funciones extraídas a la sandbox.
const FN_NAMES = [
  "refreshCatalogAddButtons",
  "handleAddToCollection",
  "ensureDetailAddButton",
  "updateDetailAddButton",
  "handleDetailAdd",
];

// Etiquetas y textos: se inyectan VALOR LEÍDO DEL FUENTE, de modo que
// la sandbox nunca se desincroniza de `vinylsView.js`.
const ADD_LABEL = constString("ADD_LABEL");
const DETAIL_ADD_LABEL = constString("DETAIL_ADD_LABEL");
const ADDING_LABEL = constString("ADDING_LABEL");
const IN_COLLECTION_LABEL = constString("IN_COLLECTION_LABEL");
const ADD_SUCCESS_MESSAGE = constString("ADD_SUCCESS_MESSAGE");
const ADD_ERROR_MESSAGE = constString("ADD_ERROR_MESSAGE");
const REPOSITORY_UNAVAILABLE_MESSAGE = constString(
  "REPOSITORY_UNAVAILABLE_MESSAGE"
);

// Fuentes para los checks de NFR-SAS-01 (sin timers) y AC-SAS-03b.
const handleAddSrc = extractFunction("handleAddToCollection");
const handleDetailAddSrc = extractFunction("handleDetailAdd");
const refreshSrc = extractFunction("refreshCatalogAddButtons");

/* ------------------------------------------------------------------ */
/* DOM falso mínimo                                                     */
/* ------------------------------------------------------------------ */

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

function findById(root, id) {
  for (const child of root.children || []) {
    if (child.id === id) return child;
    const found = findById(child, id);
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
    hasAttribute(key) {
      return key in this.attrs;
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
    focus() {},
    get firstChild() {
      return this.children[0] || null;
    },
    ...extra,
  };
}

/** Diálogo falso con cabecera/cuerpo y selector por id (UI-CX02). */
function makeDialog() {
  const node = makeNode("dialog");
  node.open = false;
  node.header = makeNode("header");
  node.header.className = "vinyl-detail__header";
  node.body = makeNode("div");
  node.body.className = "vinyl-detail__body";
  node.appendChild(node.header);
  node.appendChild(node.body);
  node.showModal = function () {
    this.open = true;
  };
  node.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatch("close");
  };
  node.querySelector = function (selector) {
    if (selector === ".vinyl-detail__header") return this.header;
    if (selector === ".vinyl-detail__body") return this.body;
    if (selector === "#vinyl-detail-add") return findById(this, "vinyl-detail-add");
    const role = /^\[data-vinyl-role="([^"]+)"\]$/.exec(selector);
    if (role) return findByRole(this, role[1]);
    return null;
  };
  return node;
}

const fakeDocument = {
  createElement: (tag) => makeNode(tag),
  getElementById: () => null,
};

/**
 * Raíz de sección falso: `querySelectorAll("[data-add-button]")`
 * devuelve la tarjeta y, si existe, el botón del modal (ambos viven
 * bajo `els.root` a efectos del refresh).
 */
function makeRoot(getButtons) {
  return {
    querySelectorAll(selector) {
      if (selector !== "[data-add-button]") return [];
      return getButtons().filter(
        (button) => button.getAttribute("data-add-button") !== null
      );
    },
  };
}

/* ------------------------------------------------------------------ */
/* Fixtures y sandbox                                                   */
/* ------------------------------------------------------------------ */

/** Release del catálogo: `id` coincide con `cardKey` (L1762/L2921). */
function releaseFixture() {
  return {
    id: "7018",
    discogsReleaseId: "7018",
    artist: "Pink Floyd",
    title: "Wish You Were Here",
  };
}

/** Estado observable de un botón (para comparar «sin cambios»). */
function buttonStateOf(button) {
  return {
    disabled: button.disabled,
    text: button.textContent,
    busy: button.getAttribute("data-busy"),
    inLibrary: button.getAttribute("data-in-library"),
    key: button.getAttribute("data-item-key"),
  };
}

/**
 * Monta el flujo de alta con un DOM falso y dobles de repositorio.
 *
 * `options.addFromCatalog(item, snapshot, n)` devuelve la promesa de
 * la escritura (por defecto resuelve con un docId incremental);
 * permite inyectar un gate diferido (AC-SAS-03e) o un rechazo
 * (AC-SAS-01b/01c/03c).
 */
function buildSandbox(options = {}) {
  const calls = {
    snapshot: [],
    add: [],
    status: [],
    alert: [],
    detailError: [],
    toast: [],
    openDetail: [],
  };

  // Verdad en memoria (mismos nombres que en la vista): arrays
  // inyectados que el test inspecciona directamente.
  const addedItems = [];
  const library = options.library ? [...options.library] : [];
  const catalogItems = new Map();

  const item = options.item || releaseFixture();

  // `cardKey` fiel a vinylsView.js:1511 (sin `isPlainObject`).
  const cardKey = (raw) => {
    const source = raw && typeof raw === "object" ? raw : {};
    for (const candidate of ["discogsReleaseId", "mbid", "barcode", "id"]) {
      const value = source[candidate];
      if (typeof value === "string" && value.trim() !== "") return value.trim();
    }
    return "vinyl";
  };

  // `isInCollection` fiel a vinylsView.js:1563 sobre la verdad en
  // memoria inyectada (claves `String(...)`).
  const isInCollection = (raw) => {
    const key = String(cardKey(raw));
    const inAdded = addedItems.some((entry) => String(entry.id) === key);
    const inLibrary = library.some((entry) => String(entry.id) === key);
    return inAdded || inLibrary;
  };

  const els = { root: null, detailDialog: makeDialog(), detailAdd: null };

  // --- Tarjeta del catálogo (createVinylCard, L1762) -----------------
  const cardButton = makeNode("button");
  cardButton.setAttribute("data-add-button", "");
  cardButton.setAttribute("data-add-label", ADD_LABEL);
  cardButton.setAttribute("data-item-key", String(cardKey(item)));
  cardButton.setAttribute("data-busy", "false");
  cardButton.textContent = ADD_LABEL;
  els.root = makeRoot(() =>
    els.detailAdd ? [cardButton, els.detailAdd] : [cardButton]
  );

  // --- Dobles del repositorio (L574, L2325) --------------------------
  const repo = {
    ensureLibrarySnapshot: async () => {
      calls.snapshot.push("snapshot");
      return { items: [] };
    },
    addFromCatalog: (raw, snapshot) => {
      calls.add.push(raw);
      if (options.addFromCatalog) {
        return options.addFromCatalog(raw, snapshot, calls.add.length);
      }
      return Promise.resolve(`doc-${calls.add.length}`);
    },
  };

  // --- Avisos/estado --------------------------------------------------
  const stubs = {
    showStatusNotice: (message) => calls.status.push(message),
    showAlertNotice: (message) => calls.alert.push(message),
    showDetailError: (message) => calls.detailError.push(message),
    showToast: (payload) => calls.toast.push(payload),
    openDetail: (vinylId) => calls.openDetail.push(vinylId),
  };

  const body = [
    ...FN_NAMES.map(extractFunction),
    // Estado del botón del detalle (mismos nombres que en la vista).
    "let detailAddItem = null;",
    "let detailAddMounted = false;",
    "let detailAddCreated = false;",
    "const cleanups = [];",
    "return {",
    "  fns: {",
    "    refreshCatalogAddButtons,",
    "    handleAddToCollection,",
    "    ensureDetailAddButton,",
    "    updateDetailAddButton,",
    "    handleDetailAdd,",
    "  },",
    "  getDetailAddItem: () => detailAddItem,",
    "  setDetailAddItem: (value) => { detailAddItem = value; },",
    "  getCleanups: () => cleanups,",
    "};",
  ].join("\n");

  const factory = new Function(
    "els",
    "document",
    "addedItems",
    "library",
    "catalogItems",
    "cardKey",
    "isInCollection",
    "ADD_LABEL",
    "ADDING_LABEL",
    "IN_COLLECTION_LABEL",
    "DETAIL_ADD_LABEL",
    "ADD_SUCCESS_MESSAGE",
    "ADD_ERROR_MESSAGE",
    "REPOSITORY_UNAVAILABLE_MESSAGE",
    "ensureLibrarySnapshot",
    "addFromCatalog",
    "showStatusNotice",
    "showAlertNotice",
    "showDetailError",
    "showToast",
    "openDetail",
    "detail",
    "ensureDetailCached",
    "getVinyl",
    "setVisible",
    "setText",
    "on",
    body
  );

  const api = factory(
    els,
    fakeDocument,
    addedItems,
    library,
    catalogItems,
    cardKey,
    isInCollection,
    ADD_LABEL,
    ADDING_LABEL,
    IN_COLLECTION_LABEL,
    DETAIL_ADD_LABEL,
    ADD_SUCCESS_MESSAGE,
    ADD_ERROR_MESSAGE,
    REPOSITORY_UNAVAILABLE_MESSAGE,
    repo.ensureLibrarySnapshot,
    repo.addFromCatalog,
    stubs.showStatusNotice,
    stubs.showAlertNotice,
    stubs.showDetailError,
    stubs.showToast,
    stubs.openDetail,
    { source: null, trigger: null },
    null, // ensureDetailCached: la reapertura no se ejercita aquí
    null, // getVinyl
    (node, visible) => {
      if (!node) return;
      node.hidden = !visible;
    },
    (node, text) => {
      if (!node) return;
      node.textContent = typeof text === "string" ? text : "";
    },
    (target, type, handler) => {
      target.addEventListener(type, handler);
    }
  );

  return {
    els,
    calls,
    addedItems,
    library,
    catalogItems,
    cardButton,
    item,
    isInCollection,
    ...api,
  };
}

/* ------------------------------------------------------------------ */
/* AC-SAS-01a — éxito: liberación sin re-búsqueda ni nuevo snapshot     */
/* ------------------------------------------------------------------ */

test("AC-SAS-01a · el alta exitoso libera el botón a «En colección» y no repite snapshot/alta tras asentar", async () => {
  const sb = buildSandbox();
  sb.catalogItems.set(sb.cardButton, sb.item);

  const id = await sb.fns.handleAddToCollection(sb.cardButton);

  assert.equal(id, "doc-1", "devuelve el id del documento");
  assert.equal(sb.cardButton.disabled, false, "botón desbloqueado");
  assert.equal(sb.cardButton.textContent, "En colección");
  assert.equal(sb.cardButton.getAttribute("data-busy"), "false");
  assert.equal(sb.cardButton.getAttribute("data-in-library"), "");
  assert.deepEqual(sb.calls.status, [ADD_SUCCESS_MESSAGE]);

  // NFR-SAS-02: tras asentar no hay round-trip nuevo (sin re-búsqueda).
  const settled = {
    snapshot: sb.calls.snapshot.length,
    add: sb.calls.add.length,
  };
  assert.deepEqual(settled, { snapshot: 1, add: 1 }, "una sola snapshot y un solo alta");
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(
    { snapshot: sb.calls.snapshot.length, add: sb.calls.add.length },
    settled,
    "los recuentos no cambian tras asentar (sin re-search)"
  );
  assert.equal(sb.addedItems.length, 1, "la verdad en memoria se marcó");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-01b — error: etiqueta original + aviso, sin timers            */
/* ------------------------------------------------------------------ */

test("AC-SAS-01b · si el alta rechaza, el botón se libera con su etiqueta original y se muestra el error", async () => {
  const sb = buildSandbox({
    addFromCatalog: () => Promise.reject(new Error("HTTP 500")),
  });
  sb.catalogItems.set(sb.cardButton, sb.item);

  const promise = sb.fns.handleAddToCollection(sb.cardButton);

  // Estado busy síncrono, antes del primer await (D-SAS-01).
  assert.equal(sb.cardButton.disabled, true);
  assert.equal(sb.cardButton.textContent, "Añadiendo…");
  assert.equal(sb.cardButton.getAttribute("data-busy"), "true");

  await promise;

  assert.equal(sb.cardButton.disabled, false, "liberado en el finally");
  assert.equal(sb.cardButton.textContent, "Añadir", "etiqueta original");
  assert.ok(
    !sb.cardButton.textContent.includes("Añadiendo…"),
    "«Añadiendo…» no persiste"
  );
  assert.equal(sb.cardButton.getAttribute("data-busy"), "false");

  // El aviso de error se escribe donde corresponde.
  assert.equal(sb.calls.alert.length, 1, "aviso de error mostrado");
  assert.equal(sb.calls.alert[0], ADD_ERROR_MESSAGE);
  assert.equal(sb.addedItems.length, 0, "sin commit en memoria");

  // NFR-SAS-01: el flujo no usa temporizadores para desbloquear.
  for (const src of [handleAddSrc, handleDetailAddSrc, refreshSrc]) {
    assert.ok(
      !/\bsetTimeout\s*\(|\bsetInterval\s*\(/.test(src),
      "sin timers para liberar el botón"
    );
  }
});

/* ------------------------------------------------------------------ */
/* AC-SAS-01c — error desde el modal: solo se libera el botón del modal */
/* ------------------------------------------------------------------ */

test("AC-SAS-01c · con un error en el modal solo se libera el botón del modal; la tarjeta no cambia de estado", async () => {
  const sb = buildSandbox({
    addFromCatalog: () => Promise.reject(new Error("boom")),
  });

  // Botón del modal «Añadir a biblioteca» montado desde la vista.
  sb.setDetailAddItem(sb.item);
  sb.fns.updateDetailAddButton();
  const modal = sb.els.detailAdd;
  assert.ok(modal, "el botón del modal existe");
  assert.equal(modal.getAttribute("data-add-label"), DETAIL_ADD_LABEL);
  sb.catalogItems.set(modal, sb.item);

  // Tarjeta de OTRO artículo con una escritura en curso: el refresh no
  // debe tocarla y el finally no debe liberarla.
  sb.cardButton.setAttribute("data-item-key", "otro-release");
  sb.cardButton.setAttribute("data-busy", "true");
  sb.cardButton.disabled = true;
  sb.cardButton.textContent = "Añadiendo…";
  const cardBefore = buttonStateOf(sb.cardButton);

  await sb.fns.handleDetailAdd();

  // SOLO el trigger del modal se libera (AC-SAS-01c).
  assert.deepEqual(buttonStateOf(sb.cardButton), cardBefore, "tarjeta intacta");
  assert.equal(modal.disabled, false, "modal liberado");
  assert.equal(modal.getAttribute("data-busy"), "false");
  assert.equal(modal.textContent, DETAIL_ADD_LABEL, "etiqueta original del modal");
  assert.ok(!modal.textContent.includes(ADDING_LABEL), "sin «Añadiendo…»");
  assert.equal(sb.calls.detailError.length, 1, "error mostrado en la ficha");
  assert.equal(sb.calls.detailError[0], ADD_ERROR_MESSAGE);
  assert.equal(sb.addedItems.length, 0, "sin commit en memoria");
  assert.equal(sb.calls.toast.length, 0, "sin toast de éxito");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-02c — alta repetida sin duplicados                            */
/* ------------------------------------------------------------------ */

test("AC-SAS-02c · repetir el alta del mismo item deja addedItems.length === 1 con id string", async () => {
  const sb = buildSandbox();
  sb.catalogItems.set(sb.cardButton, sb.item);

  await sb.fns.handleAddToCollection(sb.cardButton);
  await sb.fns.handleAddToCollection(sb.cardButton);

  assert.equal(sb.calls.add.length, 2, "el alta se intentó dos veces");
  assert.equal(sb.addedItems.length, 1, "una sola entrada para String(id)");
  assert.equal(typeof sb.addedItems[0].id, "string");
  assert.equal(sb.addedItems[0].id, "7018", "clave String(cardKey(item))");

  // El camino del modal, ya en colección, ni siquiera escribe.
  sb.setDetailAddItem(sb.item);
  sb.fns.updateDetailAddButton();
  const modal = sb.els.detailAdd;
  sb.catalogItems.set(modal, sb.item);
  await sb.fns.handleDetailAdd();
  assert.equal(sb.calls.add.length, 2, "el modal no reescribe");
  assert.equal(sb.addedItems.length, 1, "sigue sin duplicados");
  // El modal ni se ofrece: el ítem ya está en la colección
  // (updateDetailAddButton lo oculta y deshabilita).
  assert.equal(modal.hidden, true, "botón del modal oculto");
  assert.equal(modal.disabled, true);
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03a — paridad tarjeta/modal en el mismo tick                  */
/* ------------------------------------------------------------------ */

test("AC-SAS-03a · tras el éxito, tarjeta y modal muestran «En colección» en el mismo tick", async () => {
  const sb = buildSandbox();

  // El botón del modal del header (UI-CX02) con sus data-attributes.
  sb.setDetailAddItem(sb.item);
  sb.fns.updateDetailAddButton();
  const modal = sb.els.detailAdd;
  assert.equal(modal.getAttribute("data-add-button"), "");
  assert.equal(modal.getAttribute("data-add-label"), DETAIL_ADD_LABEL);
  assert.equal(modal.getAttribute("data-item-key"), "7018");
  assert.equal(modal.getAttribute("data-busy"), "false");
  assert.equal(modal.textContent, DETAIL_ADD_LABEL);
  assert.equal(sb.cardButton.textContent, ADD_LABEL, "tarjeta en reposo");

  sb.catalogItems.set(sb.cardButton, sb.item);
  await sb.fns.handleAddToCollection(sb.cardButton);

  // Un solo await y sin timers: ambos botones quedan pintados juntos.
  assert.equal(sb.cardButton.textContent, IN_COLLECTION_LABEL, "tarjeta");
  assert.equal(modal.textContent, IN_COLLECTION_LABEL, "modal");
  assert.equal(sb.cardButton.disabled, false);
  assert.equal(modal.disabled, false);
  assert.equal(modal.getAttribute("data-busy"), "false");
  assert.equal(modal.getAttribute("data-in-library"), "");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03b — orden de fuente en openDetail (source-inspected)        */
/* ------------------------------------------------------------------ */

test("AC-SAS-03b · (source-inspected) openDetail repinta el botón del detalle ANTES de abrir el diálogo", () => {
  // `openDetail` no se extrae (arrastra el pipeline de la ficha): se
  // inspecciona su cuerpo para probar el orden de llamadas.
  const openSrc = extractFunction("openDetail");

  const resetIndex = openSrc.indexOf("detailAddItem = null;");
  const updateIndex = openSrc.indexOf("updateDetailAddButton();");
  const dialogIndex = openSrc.indexOf("openDetailDialog();");

  assert.notEqual(resetIndex, -1, "openDetail limpia detailAddItem");
  assert.notEqual(updateIndex, -1, "openDetail repinta el botón");
  assert.notEqual(dialogIndex, -1, "openDetail abre el diálogo");
  assert.ok(
    resetIndex < updateIndex && updateIndex < dialogIndex,
    "orden: detailAddItem = null → updateDetailAddButton() → openDetailDialog()"
  );

  // El preview de catálogo fija el ítem y vuelve a repintar tras abrir.
  const previewIndex = openSrc.indexOf(
    "detailAddItem = catalogReleaseOf(detail.source);"
  );
  assert.notEqual(previewIndex, -1, "openDetail fija el release del catálogo");
  assert.ok(previewIndex > dialogIndex, "…después del primer paint");
  const previewUpdate = openSrc.indexOf("updateDetailAddButton();", previewIndex);
  assert.ok(
    previewUpdate > previewIndex,
    "…y repinta el botón con el ítem fijado"
  );
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03c — en error la verdad NO se marca                          */
/* ------------------------------------------------------------------ */

test("AC-SAS-03c · con un fallo de guardado, el refresh no marca el item como «En colección»", async () => {
  const sb = buildSandbox({
    addFromCatalog: () => Promise.reject(new Error("boom")),
  });
  sb.catalogItems.set(sb.cardButton, sb.item);

  await sb.fns.handleAddToCollection(sb.cardButton);

  // La verdad en memoria no se modificó en el catch.
  assert.equal(sb.addedItems.length, 0);
  assert.equal(sb.isInCollection(sb.item), false, "lookup en memoria false");

  // Ni la tarjeta queda como «En colección» ni con data-in-library.
  assert.equal(sb.cardButton.textContent, "Añadir");
  assert.equal(sb.cardButton.getAttribute("data-in-library"), null);
  assert.equal(sb.cardButton.disabled, false, "botón liberado igualmente");
  assert.equal(sb.calls.alert.length, 1, "el error sí se mostró");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03e — el refresh no toca un botón en busy                     */
/* ------------------------------------------------------------------ */

test("AC-SAS-03e · con data-busy=true en la raíz, un refresh directo no libera ni retitula el botón", async () => {
  let releaseGate;
  const gate = new Promise((resolve) => {
    releaseGate = resolve;
  });
  const sb = buildSandbox({ addFromCatalog: () => gate });
  sb.catalogItems.set(sb.cardButton, sb.item);

  const promise = sb.fns.handleAddToCollection(sb.cardButton);
  assert.equal(sb.cardButton.disabled, true);
  assert.equal(sb.cardButton.textContent, "Añadiendo…");
  assert.equal(sb.cardButton.getAttribute("data-busy"), "true");

  // Refresh concurrente por cualquier motivo (D-SAS-08).
  sb.fns.refreshCatalogAddButtons(sb.els.root);
  assert.equal(sb.cardButton.disabled, true, "NO liberado");
  assert.equal(sb.cardButton.textContent, "Añadiendo…", "NO retitulado");
  assert.equal(sb.cardButton.getAttribute("data-busy"), "true", "busy intacto");

  // Solo el finally (tras resolver la escritura) lo restaura.
  releaseGate("doc-9");
  await promise;

  assert.equal(sb.cardButton.disabled, false);
  assert.equal(sb.cardButton.textContent, IN_COLLECTION_LABEL);
  assert.equal(sb.cardButton.getAttribute("data-busy"), "false");
  assert.equal(sb.calls.add.length, 1, "una sola escritura");
});
