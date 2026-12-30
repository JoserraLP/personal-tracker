/**
 * QA tests for `js/games/gamesView.js` — delta `openspec/changes/fix-search-add-sync`.
 *
 * AC-SAS-01a, AC-SAS-01b, AC-SAS-02b, AC-SAS-02c, AC-SAS-02d,
 * AC-SAS-03a, AC-SAS-03b, AC-SAS-03c, AC-SAS-03e
 *
 * Two techniques (pattern borrowed from tests/games/gamesView.test.mjs):
 *   1. source inspection — readFileSync + brace-matched function extraction,
 *      used where the requirement is about source ordering / absence
 *      (AC-SAS-02d, AC-SAS-03b);
 *   2. behavioural extraction — the real function bodies are lifted into a
 *      `new Function` factory whose free variables resolve through a `with`
 *      scope proxy: real JS globals pass through, every application identifier
 *      must be explicitly mocked (loud failure otherwise) and timers/network
 *      throw (NFR-SAS-01: no network, no timers).
 *
 * No real DOM, no network, no timers.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const SOURCE = readFileSync(new URL("../../js/games/gamesView.js", import.meta.url), "utf8");

const EN_LIBRARY = "En biblioteca";
const IDLE_LABEL = "Añadir";
const RAWG_ID = 123;
const RAWG_KEY = "123";

/* ------------------------------------------------------------------ */
/* Source extraction helpers                                          */
/* ------------------------------------------------------------------ */

/** Scan from an opening brace to its matching closing brace, skipping strings/comments. */
function scanBalanced(text, openIdx) {
  let depth = 0;
  let i = openIdx;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (quote) {
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      i += 1;
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  throw new Error(`unbalanced braces starting at offset ${openIdx}`);
}

/** Full source text of a declaration (`function x(...) {...}` or `x = (...) => {...}`). */
function extractDeclaration(name) {
  const patterns = [
    new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`),
    new RegExp(`\\b${name}\\s*=\\s*async\\s+function\\s*\\([^)]*\\)\\s*\\{`),
    new RegExp(`\\b${name}\\s*=\\s*\\([^)]*\\)\\s*=>\\s*\\{`),
    new RegExp(`\\b${name}\\s*=\\s*[A-Za-z_$][\\w$]*\\s*=>\\s*\\{`),
  ];
  for (const re of patterns) {
    const m = re.exec(SOURCE);
    if (!m) continue;
    const open = SOURCE.indexOf("{", m.index + m[0].length - 1);
    if (open === -1) continue;
    const close = scanBalanced(SOURCE, open);
    return SOURCE.slice(m.index, close + 1);
  }
  throw new Error(`gamesView.js: declaration for ${name}() not found`);
}

/** Inner body (without the outer braces) of a function declaration. */
function functionBody(name) {
  const decl = extractDeclaration(name);
  return decl.slice(decl.indexOf("{") + 1, decl.length - 1);
}

/* ------------------------------------------------------------------ */
/* Behavioural harness                                                */
/* ------------------------------------------------------------------ */

const REAL_GLOBALS = {
  Object,
  String,
  Number,
  Boolean,
  Array,
  JSON,
  Math,
  Date,
  Promise,
  RegExp,
  Map,
  Set,
  WeakMap,
  WeakSet,
  Symbol,
  Proxy,
  Reflect,
  Error,
  TypeError,
  RangeError,
  SyntaxError,
  console,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  encodeURIComponent,
  decodeURIComponent,
  encodeURI,
  decodeURI,
  undefined,
  NaN,
  Infinity,
  globalThis,
};

const BANNED = {
  setTimeout: "timers are forbidden (NFR-SAS-01)",
  clearTimeout: "timers are forbidden (NFR-SAS-01)",
  setInterval: "timers are forbidden (NFR-SAS-01)",
  clearInterval: "timers are forbidden (NFR-SAS-01)",
  setImmediate: "timers are forbidden (NFR-SAS-01)",
  requestAnimationFrame: "timers are forbidden (NFR-SAS-01)",
  fetch: "network is forbidden (NFR-SAS-01)",
  XMLHttpRequest: "network is forbidden (NFR-SAS-01)",
  WebSocket: "network is forbidden (NFR-SAS-01)",
  import: "dynamic network import is forbidden (NFR-SAS-01)",
};

function createScope(overrides) {
  return new Proxy(Object.create(null), {
    has(_t, prop) {
      return true; // every free identifier must resolve through this proxy
    },
    get(_t, prop) {
      if (typeof prop === "symbol") return undefined;
      const key = String(prop);
      if (Object.prototype.hasOwnProperty.call(overrides, key)) return overrides[key];
      if (Object.prototype.hasOwnProperty.call(REAL_GLOBALS, key)) return REAL_GLOBALS[key];
      if (Object.prototype.hasOwnProperty.call(BANNED, key)) {
        return () => {
          throw new Error(`gamesView called ${key}: ${BANNED[key]}`);
        };
      }
      throw new Error(
        `gamesView referenced the unmocked identifier "${key}" — add it to the harness`,
      );
    },
    set(_t, prop, value) {
      overrides[String(prop)] = value;
      return true;
    },
  });
}

/** Extract top-level `const X = <literal>` values so label constants resolve. */
function literalConstants() {
  const out = {};
  const re =
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|(-?\d+(?:\.\d+)?|true|false|null))\s*;/g;
  let m;
  while ((m = re.exec(SOURCE)) !== null) {
    const name = m[1];
    if (Object.prototype.hasOwnProperty.call(out, name)) continue;
    if (m[2] !== undefined) out[name] = m[2];
    else if (m[3] !== undefined) out[name] = m[3];
    else out[name] = JSON.parse(m[4]);
  }
  return out;
}

/** Lift the named declarations into one scope and return them. */
function loadFunctions(names, overrides) {
  const decls = names.map((n) => extractDeclaration(n)).join("\n");
  const scope = createScope(overrides);
  const factory = new Function(
    "scope",
    `with (scope) {\n${decls}\nreturn { ${names.join(", ")} };\n}`,
  );
  return factory(scope);
}

/* ------------------------------------------------------------------ */
/* Fake DOM                                                           */
/* ------------------------------------------------------------------ */

function attrToKey(attr) {
  return attr.replace(/^data-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function keyToAttr(key) {
  return `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

function makeAddButton({ label = IDLE_LABEL, rawgId = RAWG_KEY, attributes: extra = {} } = {}) {
  const attributes = new Map();
  const put = (k, v) => attributes.set(k, String(v));
  put("data-add-button", "");
  put("data-add-label", label);
  put("data-rawg-id", String(rawgId));
  for (const [k, v] of Object.entries(extra)) put(k, v);

  const dataset = new Proxy(
    {},
    {
      get(_t, prop) {
        if (typeof prop !== "string") return undefined;
        const attr = keyToAttr(prop);
        return attributes.has(attr) ? attributes.get(attr) : undefined;
      },
      set(_t, prop, value) {
        if (typeof prop !== "string") return false;
        attributes.set(keyToAttr(prop), String(value));
        return true;
      },
      has(_t, prop) {
        return typeof prop === "string" && attributes.has(keyToAttr(prop));
      },
      deleteProperty(_t, prop) {
        return typeof prop === "string" && attributes.delete(keyToAttr(prop));
      },
      ownKeys() {
        return [...attributes.keys()].filter((k) => k.startsWith("data-")).map(attrToKey);
      },
      getOwnPropertyDescriptor(_t, prop) {
        const attr = keyToAttr(String(prop));
        if (!attributes.has(attr)) return undefined;
        return { configurable: true, enumerable: true, value: attributes.get(attr) };
      },
    },
  );

  return {
    tagName: "BUTTON",
    disabled: false,
    textContent: label,
    dataset,
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() {
        return false;
      },
    },
    style: {},
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
    addEventListener() {},
    removeEventListener() {},
    focus() {},
    click() {},
    closest() {
      return null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
}

function makeRoot(buttons) {
  const root = {
    querySelectorAllCalls: 0,
    querySelectorAll(selector) {
      root.querySelectorAllCalls += 1;
      if (selector === "[data-add-button]") {
        return buttons.filter((b) => b.hasAttribute("data-add-button"));
      }
      return [];
    },
    querySelector(selector) {
      return root.querySelectorAll(selector)[0] ?? null;
    },
  };
  return root;
}

/* ------------------------------------------------------------------ */
/* Harness                                                            */
/* ------------------------------------------------------------------ */

const FUNCTIONS_UNDER_TEST = [
  "setText",
  "rawgKey",
  "documentId",
  "isTrackedGame",
  "releaseAddButton",
  "refreshCatalogAddButtons",
  "syncDetailAddButton",
  "handleAddToLibrary",
];

function createHarness({ deferred = false } = {}) {
  const tracked = new Map();
  const calls = [];
  const record =
    (name) =>
    (...args) => {
      calls.push({ name, args });
    };

  let resolveSave;
  let rejectSave;
  const saveGate = deferred
    ? new Promise((res, rej) => {
        resolveSave = res;
        rejectSave = rej;
      })
    : null;
  const addCatalogGameToLibrary = (...args) => {
    calls.push({ name: "addCatalogGameToLibrary", args });
    return saveGate ?? Promise.resolve({ id: "doc-1", rawg_id: RAWG_ID });
  };

  const cardBtn = makeAddButton({ label: IDLE_LABEL, rawgId: RAWG_KEY });
  const siblingBtn = makeAddButton({ label: IDLE_LABEL, rawgId: RAWG_KEY });
  const detailBtn = makeAddButton({ label: IDLE_LABEL, rawgId: RAWG_KEY });
  // `#games-section` contains both the results grid and the detail dialog.
  const root = makeRoot([cardBtn, siblingBtn, detailBtn]);

  // gamesView.js: `const catalogSummaries = new WeakMap()` keyed by button.
  const catalogSummaries = new WeakMap();
  for (const button of [cardBtn, siblingBtn, detailBtn]) {
    catalogSummaries.set(button, { id: "doc-1", rawg_id: RAWG_ID, name: "Hades" });
  }

  const overrides = {
    ...literalConstants(),
    tracked,
    catalogSummaries,
    detailAddButton: detailBtn,
    els: { root, catalogError: { textContent: "", hidden: false } },
    addCatalogGameToLibrary,
    setMessage: record("setMessage"),
    showToast: record("showToast"),
    ensureLibrarySnapshot: record("ensureLibrarySnapshot"),
    reSearch: record("reSearch"),
  };

  const api = loadFunctions(FUNCTIONS_UNDER_TEST, overrides);

  const callsNamed = (re) => calls.filter((c) => re.test(c.name));

  return {
    api,
    overrides,
    tracked,
    calls,
    callsNamed,
    root,
    cardBtn,
    siblingBtn,
    detailBtn,
    saveCalls: () => callsNamed(/^addCatalogGameToLibrary$/).length,
    snapshotCalls: () => callsNamed(/snapshot/i),
    searchCalls: () => callsNamed(/search/i),
    errorToasts: () =>
      calls.filter((c) => c.name === "showToast" && c.args[0]?.kind === "error"),
    resolveSave: (value) => resolveSave?.(value ?? { id: "doc-1", rawg_id: RAWG_ID }),
    rejectSave: (err) => rejectSave?.(err ?? new Error("save failed")),
  };
}

/* ------------------------------------------------------------------ */
/* AC-SAS-01a / AC-SAS-01b                                            */
/* ------------------------------------------------------------------ */

test("AC-SAS-01a: success releases the button (disabled=false, \"En biblioteca\") with no snapshot/re-search", async () => {
  const h = createHarness();
  const btn = h.cardBtn;

  await h.api.handleAddToLibrary(btn);

  assert.equal(btn.disabled, false, "the button must be usable again after a successful save");
  assert.equal(btn.textContent, EN_LIBRARY, "the button must read \"En biblioteca\"");
  assert.notEqual(btn.dataset.busy, "true", "the busy flag must be cleared");
  assert.equal(h.saveCalls(), 1, "exactly one repository write");
  assert.equal(h.snapshotCalls().length, 0, "success must not create/refresh a library snapshot");
  assert.equal(h.searchCalls().length, 0, "success must not re-run the search");
});

test("AC-SAS-01b: rejected save restores disabled=false + original label, shows error feedback and drops the busy label", async () => {
  const h = createHarness({ deferred: true });
  const btn = h.cardBtn;

  const pending = h.api.handleAddToLibrary(btn);
  assert.equal(btn.dataset.busy, "true", "the button is marked busy while the save is in flight");
  assert.equal(btn.disabled, true, "the button is disabled while the save is in flight");

  h.rejectSave(new Error("firestore unavailable"));
  await pending;

  assert.equal(btn.disabled, false, "the button must be usable again after a failed save");
  assert.equal(btn.textContent, IDLE_LABEL, "the original (idle) label must come back");
  assert.notEqual(btn.dataset.busy, "true", "the busy label/flag must be gone");
  assert.equal(
    h.errorToasts().length,
    1,
    `exactly one error toast must be raised, got calls: ${JSON.stringify(h.calls.map((c) => c.name))}`,
  );
  assert.equal(h.tracked.size, 0, "a rejected save must not mark the truth");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-02b / AC-SAS-02c / AC-SAS-02d                                */
/* ------------------------------------------------------------------ */

test("AC-SAS-02b: tracked holds the String(rawgId) key and the immediate refresh paints \"En biblioteca\"", async () => {
  const h = createHarness();

  await h.api.handleAddToLibrary(h.cardBtn);

  assert.ok(h.tracked.has(RAWG_KEY), "the tracked map must be keyed by String(rawgId)");
  for (const key of h.tracked.keys()) {
    assert.equal(typeof key, "string", "every tracked key must be a string");
  }
  assert.equal(
    h.siblingBtn.textContent,
    EN_LIBRARY,
    "the refresh that runs right after tracked.set must paint the sibling button",
  );
  assert.ok(
    h.siblingBtn.hasAttribute("data-in-library"),
    "data-in-library must be toggled on by the refresh",
  );
});

test("AC-SAS-02c: repeating the add short-circuits on isTrackedGame and never writes twice", async () => {
  const h = createHarness();

  await h.api.handleAddToLibrary(h.cardBtn);
  assert.equal(h.saveCalls(), 1, "first add writes once");

  // Second add: the button is enabled again, but the truth is already marked.
  await h.api.handleAddToLibrary(h.cardBtn);
  assert.equal(h.saveCalls(), 1, "second add must not reach the repository again");
  assert.equal(h.tracked.size, 1, "the tracked entry must not be duplicated");
  assert.equal(h.cardBtn.textContent, EN_LIBRARY, "the label must stay \"En biblioteca\"");
});

test("AC-SAS-02d: the success path contains no ensureLibrarySnapshot / re-search call (source inspection)", () => {
  const body = functionBody("handleAddToLibrary");
  assert.ok(body.length > 0, "handleAddToLibrary must be extractable from the source");

  const identifiers = body.match(/[A-Za-z_$][\w$]*/g) ?? [];
  const offenders = [...new Set(identifiers.filter((id) => /snapshot|search/i.test(id)))];
  assert.deepEqual(
    offenders,
    [],
    "handleAddToLibrary must not snapshot the library nor re-run the search",
  );
  assert.ok(body.includes("tracked"), "sanity: the extracted body is the real one");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03a / AC-SAS-03b / AC-SAS-03c / AC-SAS-03e                  */
/* ------------------------------------------------------------------ */

test("AC-SAS-03a: card and modal buttons both read \"En biblioteca\" in the same tick after one add", async () => {
  const h = createHarness();

  await h.api.handleAddToLibrary(h.cardBtn);

  // No further awaits: everything below happens in the same tick.
  assert.equal(h.cardBtn.textContent, EN_LIBRARY, "card (trigger) painted by the add flow");
  assert.equal(h.siblingBtn.textContent, EN_LIBRARY, "sibling card painted by the refresh");
  assert.equal(h.detailBtn.textContent, EN_LIBRARY, "modal button painted by the same refresh");
  assert.ok(h.detailBtn.hasAttribute("data-in-library"), "modal marked as in the library");

  // The dialog sync derives from the very same truth, still without awaiting.
  h.api.syncDetailAddButton({ id: "doc-1", rawgId: RAWG_ID });
  assert.equal(h.detailBtn.textContent, EN_LIBRARY, "modal button keeps \"En biblioteca\"");
  assert.equal(h.detailBtn.dataset.rawgId, RAWG_KEY, "syncDetailAddButton must set data-rawg-id");
});

test("AC-SAS-03b: openGameDetail calls syncDetailAddButton BEFORE showModal (source ordering)", () => {
  const decl = extractDeclaration("openGameDetail");
  const syncIdx = decl.indexOf("syncDetailAddButton(");
  const modalIdx = decl.indexOf("showModal(");

  assert.notEqual(syncIdx, -1, "openGameDetail must call syncDetailAddButton()");
  assert.notEqual(modalIdx, -1, "openGameDetail must call showModal()");
  assert.ok(
    syncIdx < modalIdx,
    `syncDetailAddButton (offset ${syncIdx}) must run before showModal (offset ${modalIdx})`,
  );
});

test("AC-SAS-03c: on a failed save the truth is NOT marked", async () => {
  const h = createHarness({ deferred: true });

  const pending = h.api.handleAddToLibrary(h.cardBtn);
  h.rejectSave(new Error("permission denied"));
  await pending;

  assert.equal(h.tracked.size, 0, "a failed save must not mark the game as tracked");
  assert.equal(h.tracked.has(RAWG_KEY), false, "no String(rawgId) entry after the error");
  assert.notEqual(h.siblingBtn.textContent, EN_LIBRARY, "refresh must not paint \"En biblioteca\"");

  h.api.syncDetailAddButton({ id: "doc-1", rawgId: RAWG_ID });
  assert.notEqual(h.detailBtn.textContent, EN_LIBRARY, "the modal must not read \"En biblioteca\"");
  assert.ok(
    !h.detailBtn.hasAttribute("data-in-library"),
    "the modal must not be marked as in the library",
  );
});

test("AC-SAS-03e: refreshCatalogAddButtons leaves a data-busy=\"true\" button alone; only the finally restores it", async () => {
  const h = createHarness({ deferred: true });
  const btn = h.cardBtn;

  const pending = h.api.handleAddToLibrary(btn); // runs synchronously up to the await
  assert.equal(btn.dataset.busy, "true", "the trigger is busy while the save is in flight");

  const before = {
    text: btn.textContent,
    disabled: btn.disabled,
    busy: btn.dataset.busy,
    inLibrary: btn.dataset.inLibrary,
  };

  h.root.querySelectorAllCalls = 0;
  h.api.refreshCatalogAddButtons(h.root);
  assert.equal(
    h.root.querySelectorAllCalls,
    1,
    "refreshCatalogAddButtons must do a single querySelectorAll sweep",
  );

  assert.deepEqual(
    { text: btn.textContent, disabled: btn.disabled, busy: btn.dataset.busy, inLibrary: btn.dataset.inLibrary },
    before,
    "a busy button must not be released or re-titled by a concurrent refresh",
  );
  assert.notEqual(btn.textContent, EN_LIBRARY, "the busy button is not re-titled to \"En biblioteca\"");

  h.resolveSave();
  await pending;

  assert.equal(btn.disabled, false, "the finally block re-enables the button");
  assert.equal(btn.textContent, EN_LIBRARY, "the finally block restores the truth-based label");
  assert.notEqual(btn.dataset.busy, "true", "the finally block clears data-busy");
});
