/**
 * Self-contained suite for the SAS add/search sync flow (REQ-SAS-01/02/03).
 *
 * - AC-SAS-02c: sandbox-inspected — catalogItemKey/commitAddedItem are
 *   extracted from js/books/booksView.js into a `new Function` sandbox.
 * - AC-SAS-03b: source-inspected — source-order regex over the extracted
 *   openBookDetail body (syncModalAddButton before showModal).
 * - NFR-SAS-01 asserted (no timers): globalThis.setTimeout is spied and
 *   must never be called during the add flow.
 *
 * The view module is never imported and no mock.module is used.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const VIEW_PATH = fileURLToPath(
  new URL("../../js/books/booksView.js", import.meta.url)
);
const SRC = readFileSync(VIEW_PATH, "utf8");

/** Brace-matched extraction of a `function name(...) { ... }` declaration. */
function extractFn(source, name) {
  const marker = `function ${name}(`;
  let start = source.indexOf(marker);
  assert.notEqual(start, -1, `declaration not found: ${name}`);
  // Keep a preceding `async ` keyword so await stays legal in the sandbox.
  const before = source.slice(Math.max(0, start - 7), start);
  const asyncMatch = /async\s+$/.exec(before);
  if (asyncMatch) start -= asyncMatch[0].length;
  let i = source.indexOf("{", start);
  assert.notEqual(i, -1, `body not found: ${name}`);
  let depth = 0;
  for (; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces: ${name}`);
}

/* Injected constants (values are local to the sandbox; assertions use them). */
const ATTR = {
  label: "data-add-label",
  addBtn: "data-add-button",
  busy: "data-busy",
  key: "data-item-key",
  inLib: "data-in-library",
};
const CLASS_IN_LIB = "is-in-library";
const C = {
  ADD: "Añadir",
  ADDING: "Añadiendo…",
  IN_LIB: "En biblioteca",
  OK: "add-success-notice",
  ERR: "add-error-notice",
};

function makeButton({ text = C.ADD, disabled = false, busy, key, label } = {}) {
  const attrs = new Map();
  if (busy != null) attrs.set(ATTR.busy, busy);
  if (key != null) attrs.set(ATTR.key, key);
  if (label != null) attrs.set(ATTR.label, label);
  const classes = new Set();
  return {
    disabled,
    textContent: text,
    dataset: {},
    attrs,
    getAttribute(n) {
      return attrs.has(n) ? attrs.get(n) : null;
    },
    setAttribute(n, v) {
      attrs.set(n, String(v));
    },
    removeAttribute(n) {
      attrs.delete(n);
    },
    classList: {
      add(c) {
        classes.add(c);
      },
      remove(c) {
        classes.delete(c);
      },
      contains(c) {
        return classes.has(c);
      },
    },
  };
}

const makeRoot = (buttons) => ({ querySelectorAll: () => buttons });

/** Builds a fresh sandbox with all extracted functions + injected stubs. */
function buildSandbox(overrides = {}) {
  const addedItems = [];
  const catalogItems = new Map();
  const els = { root: null, detailAdd: null };
  const notices = { success: [], error: [] };
  const deps = {
    ensureLibrarySnapshot:
      overrides.ensureLibrarySnapshot ?? (async () => ({})),
    addFromCatalog: overrides.addFromCatalog ?? (async () => "doc-1"),
  };
  const body =
    [
      "function ensureLibrarySnapshot() { return deps.ensureLibrarySnapshot(); }",
      "function addFromCatalog(item, snapshot) { return deps.addFromCatalog(item, snapshot); }",
      extractFn(SRC, "catalogItemKey"),
      extractFn(SRC, "isInLibraryTruth"),
      extractFn(SRC, "commitAddedItem"),
      extractFn(SRC, "releaseAddButton"),
      extractFn(SRC, "handleAddToLibrary"),
      extractFn(SRC, "refreshCatalogAddButtons"),
      extractFn(SRC, "addCatalogItemToLibrary"),
    ].join("\n\n") +
    "\nreturn { catalogItemKey, isInLibraryTruth, commitAddedItem," +
    " releaseAddButton, handleAddToLibrary, refreshCatalogAddButtons," +
    " addedItems, catalogItems, els, notices };";
  const factory = new Function(
    "deps",
    "addedItems",
    "catalogItems",
    "els",
    "notices",
    "isPlainObject",
    "isInLibrary",
    "setText",
    "ADD_LABEL",
    "ADDING_LABEL",
    "IN_LIBRARY_LABEL",
    "ADD_LABEL_ATTRIBUTE",
    "ADD_BUTTON_ATTRIBUTE",
    "ADD_BUSY_ATTRIBUTE",
    "ADD_ITEM_KEY_ATTRIBUTE",
    "ADD_IN_LIBRARY_ATTRIBUTE",
    "ADD_IN_LIBRARY_CLASS",
    "ADD_SUCCESS_MESSAGE",
    "ADD_ERROR_MESSAGE",
    "showStatusNotice",
    "showAlertNotice",
    body
  );
  return factory(
    deps,
    addedItems,
    catalogItems,
    els,
    notices,
    (v) => v !== null && typeof v === "object" && !Array.isArray(v),
    () => false,
    (el, text) => {
      el.textContent = text;
    },
    C.ADD,
    C.ADDING,
    C.IN_LIB,
    ATTR.label,
    ATTR.addBtn,
    ATTR.busy,
    ATTR.key,
    ATTR.inLib,
    CLASS_IN_LIB,
    C.OK,
    C.ERR,
    (m) => notices.success.push(m),
    (m) => notices.error.push(m)
  );
}

test("AC-SAS-01a success: button released, En biblioteca, no timers (NFR-SAS-01)", async () => {
  const sb = buildSandbox();
  const item = { openLibraryKey: "OL1", title: "T" };
  const btn = makeButton({ key: "OL1" });
  sb.catalogItems.set(btn, item);
  sb.els.root = makeRoot([btn]);

  const origSetTimeout = globalThis.setTimeout;
  let timeoutCalls = 0;
  globalThis.setTimeout = (...args) => {
    timeoutCalls += 1;
    return origSetTimeout(...args);
  };
  try {
    await sb.handleAddToLibrary(btn);
  } finally {
    globalThis.setTimeout = origSetTimeout;
  }

  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, C.IN_LIB);
  assert.equal(timeoutCalls, 0, "no setTimeout may be used");
  assert.equal(sb.notices.success.length, 1);
  assert.equal(sb.addedItems.length, 1);
});

test("AC-SAS-01b rejected save: released, original label, error notice", async () => {
  const sb = buildSandbox({
    addFromCatalog: async () => {
      throw new Error("persist failed");
    },
  });
  const item = { openLibraryKey: "OL2", title: "T" };
  const btn = makeButton({ key: "OL2" });
  sb.catalogItems.set(btn, item);
  sb.els.root = makeRoot([btn]);

  await sb.handleAddToLibrary(btn);

  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, C.ADD);
  assert.notEqual(btn.textContent, C.ADDING);
  assert.equal(sb.notices.error.length, 1);
  assert.equal(sb.addedItems.length, 0);
});

test("AC-SAS-02c (sandbox-inspected): idempotent commit, string id", () => {
  const sb = buildSandbox();
  const item = { openLibraryKey: " OL-7 ", title: "X" };
  assert.equal(sb.catalogItemKey(item), "OL-7");
  sb.commitAddedItem(item);
  sb.commitAddedItem(item);
  assert.equal(sb.addedItems.length, 1);
  assert.equal(typeof sb.addedItems[0].id, "string");
});

test("AC-SAS-03a after success, card + modal buttons painted same tick", async () => {
  const sb = buildSandbox();
  const item = { openLibraryKey: "OL3", title: "T" };
  const card = makeButton({ key: "OL3" });
  const modal = makeButton({ key: "OL3" });
  sb.catalogItems.set(card, item);
  sb.catalogItems.set(modal, item);
  sb.els.root = makeRoot([card, modal]);

  await sb.handleAddToLibrary(card);

  assert.equal(card.textContent, C.IN_LIB);
  assert.equal(modal.textContent, C.IN_LIB);
  assert.equal(card.disabled, false);
  assert.equal(modal.disabled, false);
});

test("AC-SAS-03b (source-inspected): syncModalAddButton called before showModal", () => {
  const body = extractFn(SRC, "openBookDetail");
  const syncIdx = body.search(/syncModalAddButton\s*\(/);
  const modalIdx = body.search(/\.showModal\s*\(/);
  assert.notEqual(syncIdx, -1, "syncModalAddButton call missing");
  assert.notEqual(modalIdx, -1, "showModal call missing");
  assert.ok(
    syncIdx < modalIdx,
    `syncModalAddButton (${syncIdx}) must precede showModal (${modalIdx})`
  );
});

test("AC-SAS-03c error path: truth not marked, label restored, no data-in-library", async () => {
  const sb = buildSandbox({
    addFromCatalog: async () => {
      throw new Error("persist failed");
    },
  });
  const item = { openLibraryKey: "OL9", title: "T" };
  const btn = makeButton({ key: "OL9" });
  sb.catalogItems.set(btn, item);
  sb.els.root = makeRoot([btn]);

  await sb.handleAddToLibrary(btn);

  assert.equal(sb.isInLibraryTruth(item, "OL9"), false);
  assert.equal(btn.textContent, C.ADD);
  assert.equal(btn.getAttribute(ATTR.inLib), null);
  assert.equal(sb.notices.error.length, 1);
});

test("AC-SAS-03e busy button untouched by refresh, released by releaseAddButton", () => {
  const sb = buildSandbox();
  const item = { openLibraryKey: "OL5", title: "T" };
  const busyBtn = makeButton({ text: C.ADDING, disabled: true, busy: "true", key: "OL5" });
  sb.catalogItems.set(busyBtn, item);
  sb.addedItems.push({ ...item, id: "OL5" });
  sb.els.root = makeRoot([busyBtn]);

  sb.refreshCatalogAddButtons();

  assert.equal(busyBtn.disabled, true, "busy button stays disabled");
  assert.equal(busyBtn.textContent, C.ADDING, "busy button text untouched");
  assert.equal(busyBtn.getAttribute(ATTR.busy), "true");

  sb.releaseAddButton(busyBtn, C.ADD);

  assert.equal(busyBtn.disabled, false);
  assert.equal(busyBtn.getAttribute(ATTR.busy), "false");
  assert.equal(busyBtn.textContent, C.IN_LIB);
});
