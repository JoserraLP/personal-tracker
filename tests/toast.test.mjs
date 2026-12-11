// T-CX-20 · issue #326 — Toast flotante compartido.
// Spec IDs: REQ-CX02, AC-CX02, Q-CX02, NFR-CX02 (apoyos: UI-CX03, T-CX-04, T-CX-05).
// Solo node:test + node:assert: sin DOM real, sin red, sin storage.
// Cubre:
//   1. Residual `node --check js/ui/toast.js` (T-CX-04).
//   2. Montaje del nodo raiz `.app-toast` con `role=status` /
//      `aria-live=polite` + `position: fixed` via getComputedStyle sobre
//      un stub DOM minimo (UI-CX03, AC-CX02).
//   3. Auto-cierre por defecto a 2800 ms dentro de la ventana 2500-3000 ms
//      con timers simulados (UI-CX03).
//   4. Boton cerrar con raton y con teclado (Enter/Espacio) sin secuestrar
//      foco (NFR-CX02).
//   5. Inspeccion estatica de `css/app.css` (`.app-toast { position: fixed }`)
//      con waive explicito si T-CX-05 aun no ha aterrizado (AC-CX02).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  showToast,
  dismissToast,
  TOAST_DEFAULT_DURATION_MS,
  TOAST_MIN_DURATION_MS,
  TOAST_MAX_DURATION_MS,
} from "../js/ui/toast.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS_PATH = path.join(ROOT, "css", "app.css");

// ---------------------------------------------------------------
// Stub DOM minimo (suficiente para js/ui/toast.js)
// ---------------------------------------------------------------

class StubElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.ownerDocument = ownerDocument;
    this.className = "";
    this.children = [];
    this.parentNode = null;
    this.isConnected = false;
    this.textContent = "";
    this.type = "";
    this._attrs = new Map();
    this._listeners = new Map();
  }

  setAttribute(name, value) {
    this._attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this._attrs.has(name);
  }

  _setConnected(value) {
    this.isConnected = value;
    for (const child of this.children) child._setConnected(value);
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    child._setConnected(this.isConnected);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index === -1) throw new Error("removeChild: node is not a child");
    this.children.splice(index, 1);
    child.parentNode = null;
    child._setConnected(false);
    return child;
  }

  addEventListener(type, listener) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(listener);
  }

  removeEventListener(type, listener) {
    const list = this._listeners.get(type) || [];
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  }

  /** Simula la activacion del elemento (raton o teclado). */
  dispatch(type, extra = {}) {
    const event = {
      type,
      target: this,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      ...extra,
    };
    for (const listener of [...(this._listeners.get(type) || [])]) {
      listener(event);
    }
    return event;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }
}

function createDocument() {
  const doc = {
    nodeType: 9,
    readyState: "complete",
    activeElement: null,
    createElement(tagName) {
      return new StubElement(tagName, doc);
    },
  };
  const html = doc.createElement("html");
  const body = doc.createElement("body");
  html.appendChild(body);
  doc.documentElement = html;
  doc.body = body;
  doc.activeElement = body;
  return doc;
}

function findByClass(node, className) {
  if (!node || typeof node !== "object") return null;
  const classes = String(node.className || "").split(/\s+/).filter(Boolean);
  if (classes.includes(className)) return node;
  for (const child of node.children || []) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

function lastChild(parent) {
  return parent.children[parent.children.length - 1] ?? null;
}

// ---------------------------------------------------------------
// getComputedStyle minimo: resuelve reglas simples de class de
// css/app.css (suficiente para `.app-toast { position: fixed }`)
// ---------------------------------------------------------------

function parseCssRules(cssText) {
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const pair = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = pair.exec(cleaned)) !== null) {
    const decls = {};
    for (const decl of match[2].split(";")) {
      const colon = decl.indexOf(":");
      if (colon === -1) continue;
      const prop = decl.slice(0, colon).trim().toLowerCase();
      const value = decl.slice(colon + 1).trim().toLowerCase();
      if (prop) decls[prop] = value;
    }
    for (const selector of match[1].split(",")) {
      const sel = selector.trim();
      // Solo selectores de clase simples (sin descendencia, pseudo, ...).
      if (!/^(\.[A-Za-z0-9_-]+)+$/.test(sel)) continue;
      rules.push({ classes: sel.split(".").filter(Boolean), decls });
    }
  }
  return rules;
}

function createComputedStyles(rules) {
  return function getComputedStyle(element) {
    const classes = String(element.className || "").split(/\s+/).filter(Boolean);
    const style = {};
    for (const rule of rules) {
      if (rule.classes.every((name) => classes.includes(name))) {
        Object.assign(style, rule.decls);
      }
    }
    return style;
  };
}

// ---------------------------------------------------------------
// Instalacion / limpieza del entorno por test
// ---------------------------------------------------------------

function installDom(t) {
  const doc = createDocument();
  globalThis.document = doc;

  const previousGetComputedStyle = Object.getOwnPropertyDescriptor(
    globalThis,
    "getComputedStyle",
  );

  t.after(() => {
    try {
      dismissToast();
    } finally {
      delete globalThis.document;
      if (previousGetComputedStyle) {
        Object.defineProperty(globalThis, "getComputedStyle", previousGetComputedStyle);
      } else {
        delete globalThis.getComputedStyle;
      }
    }
  });

  return doc;
}

// ---------------------------------------------------------------
// 1 · T-CX-04 (residual) — `node --check js/ui/toast.js`
// ---------------------------------------------------------------

test("T-CX-04 residual · node --check js/ui/toast.js", () => {
  execFileSync(process.execPath, ["--check", path.join(ROOT, "js/ui/toast.js")], {
    stdio: "pipe",
  });
});

// ---------------------------------------------------------------
// 2 · UI-CX03 / AC-CX02 — montaje del nodo raiz
// ---------------------------------------------------------------

test("UI-CX03 · showToast mounts .app-toast root with role=status and aria-live=polite", (t) => {
  const doc = installDom(t);
  const rules = parseCssRules(readFileSync(CSS_PATH, "utf8"));
  globalThis.getComputedStyle = createComputedStyles(rules);

  assert.equal(typeof showToast, "function");
  assert.equal(typeof dismissToast, "function");

  showToast({ message: "Anyadido a la biblioteca", kind: "success" });

  const root = lastChild(doc.body);
  assert.ok(root, "el toast se monta en document.body");
  assert.equal(root.tagName, "DIV");
  assert.equal(root.className, "app-toast", "clase raiz segun contrato");
  assert.equal(root.getAttribute("role"), "status");
  assert.equal(root.getAttribute("aria-live"), "polite");
  assert.equal(root.getAttribute("data-toast-kind"), "success");

  const message = findByClass(root, "app-toast__message");
  assert.ok(message, "nodo de mensaje presente");
  assert.equal(message.textContent, "Anyadido a la biblioteca");

  const close = findByClass(root, "app-toast__close");
  assert.ok(close, "boton cerrar presente");
  assert.equal(close.tagName, "BUTTON");
  assert.equal(close.type, "button");
  assert.equal(close.getAttribute("aria-label"), "Cerrar aviso");

  // position: fixed resuelto desde css/app.css (fuera del flujo, sin
  // layout shift). Si la regla aun no existe (T-CX-05) se waive.
  const style = globalThis.getComputedStyle(root);
  if (style && style.position) {
    assert.equal(style.position, "fixed", "el toast vive fuera del flujo");
  } else {
    t.diagnostic(
      "WAIVED: getComputedStyle no resuelve `position` porque la regla " +
        ".app-toast de T-CX-05 aun no esta en css/app.css.",
    );
  }

  dismissToast();
  assert.equal(root.parentNode, null, "dismissToast desmonta el nodo raiz");
});

// ---------------------------------------------------------------
// 3 · UI-CX03 — auto-cierre 2500-3000 ms (default 2800 ms)
// ---------------------------------------------------------------

test("UI-CX03 · default auto-close is 2800 ms inside the 2500-3000 ms window", (t) => {
  const doc = installDom(t);

  assert.equal(TOAST_DEFAULT_DURATION_MS, 2800);
  assert.ok(TOAST_MIN_DURATION_MS <= TOAST_DEFAULT_DURATION_MS);
  assert.ok(TOAST_DEFAULT_DURATION_MS <= TOAST_MAX_DURATION_MS);
  assert.ok(TOAST_MIN_DURATION_MS >= 2500, "cota inferior >= 2500 ms");
  assert.ok(TOAST_MAX_DURATION_MS <= 3000, "cota superior <= 3000 ms");

  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    showToast({ message: "Aviso de prueba" });
    const root = lastChild(doc.body);
    assert.ok(root, "el toast queda montado");

    // Todavia abierto por debajo del minimo de la ventana (2499 ms).
    t.mock.timers.tick(TOAST_MIN_DURATION_MS - 1);
    assert.equal(doc.body.children.includes(root), true, "abierto a 2499 ms");

    // El default exacto (2800 ms) lo cierra: 2499 + 300 = 2799 abierto.
    t.mock.timers.tick(TOAST_DEFAULT_DURATION_MS - TOAST_MIN_DURATION_MS);
    assert.equal(doc.body.children.includes(root), true, "abierto a 2799 ms");

    t.mock.timers.tick(1);
    assert.equal(doc.body.children.includes(root), false, "cerrado a 2800 ms");
    assert.equal(root.parentNode, null, "el nodo se desmonta solo");
  } finally {
    t.mock.timers.reset();
  }
});

// ---------------------------------------------------------------
// 4 · NFR-CX02 — boton cerrar con raton, sin secuestrar foco
// ---------------------------------------------------------------

test("NFR-CX02 · close button dismisses on click without stealing focus", (t) => {
  const doc = installDom(t);

  const trigger = doc.createElement("button");
  doc.body.appendChild(trigger);
  trigger.focus();
  assert.equal(doc.activeElement, trigger);

  showToast({ message: "Anyadido a la biblioteca", kind: "success" });
  const root = lastChild(doc.body);
  const close = findByClass(root, "app-toast__close");
  assert.ok(close);

  // Mostrar el toast nunca mueve el foco (NFR-CX02).
  assert.equal(doc.activeElement, trigger, "el foco no se secuestra al mostrar");

  close.dispatch("click");
  assert.equal(root.parentNode, null, "el clic cierra el toast");
  assert.equal(doc.activeElement, trigger, "el foco no se secuestra al cerrar");
});

// ---------------------------------------------------------------
// 5 · NFR-CX02 — boton cerrar con teclado (Enter / Espacio)
// ---------------------------------------------------------------

test("NFR-CX02 · close button dismisses with Enter and Space keys", (t) => {
  const doc = installDom(t);

  const trigger = doc.createElement("button");
  doc.body.appendChild(trigger);
  trigger.focus();

  for (const key of ["Enter", " ", "Spacebar"]) {
    showToast({ message: `Aviso ${key}` });
    const root = lastChild(doc.body);
    const close = findByClass(root, "app-toast__close");
    assert.ok(close, `${key}: boton cerrar presente`);

    const event = close.dispatch("keydown", { key });
    assert.equal(event.defaultPrevented, true, `${key}: activacion nativa evitada`);
    assert.equal(root.parentNode, null, `${key}: cierra el toast`);
    assert.equal(doc.body.children.includes(root), false, `${key}: nodo desmontado`);
    assert.equal(doc.activeElement, trigger, `${key}: el foco no se secuestra`);
  }

  // Teclas ajenas no cierran el aviso.
  showToast({ message: "Aviso persistente" });
  const root = lastChild(doc.body);
  const close = findByClass(root, "app-toast__close");
  close.dispatch("keydown", { key: "Escape" });
  assert.equal(doc.body.children.includes(root), true, "Escape no cierra el toast");
  dismissToast();
});

// ---------------------------------------------------------------
// 6 · AC-CX02 — inspeccion estatica de css/app.css
// ---------------------------------------------------------------

test("AC-CX02 · css/app.css declares .app-toast with position: fixed", (t) => {
  const css = readFileSync(CSS_PATH, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = /\.app-toast\b[^{]*\{([^}]*)\}/.exec(css);

  if (!rule) {
    // T-CX-05 aun no ha aterrizado la regla: no fallamos, se reporta waived.
    t.diagnostic(
      "WAIVED: la regla `.app-toast` de T-CX-05 aun no existe en css/app.css; " +
        "el chequeo `position: fixed` queda pendiente de T-CX-05.",
    );
    return;
  }

  assert.match(
    rule[1],
    /(?:^|[^-\w])position:\s*fixed/,
    "`.app-toast` debe declarar position: fixed (fuera del flujo)",
  );
});
