// =============================================================
// js/ui/toast.js — Shared floating toast (REQ-CX02, UI-CX03, NFR-CX02).
//
// One live region reused by the whole app: the detail views (`movies`,
// `series`, `games`, `books`, `vinyls`) call `showToast()` instead of
// writing inline notices, so the feedback never moves the layout of the
// page (NFR-CX03) and is announced politely by screen readers (NFR-CX02).
//
// Contract (UI-CX03):
//   - Root node: <div class="app-toast" role="status" aria-live="polite">.
//     It is created on the first call and reused by the next ones.
//   - `position: fixed` comes from the `.app-toast` class of
//     `css/app.css` (T-CX-05): the toast lives outside the document
//     flow, so it never shifts the layout of the view.
//   - Auto-close between 2500 and 3000 ms (default 2800) plus an
//     accessible close button, operable with the keyboard (Enter/Space).
//   - The visual variant is exposed through `data-toast-kind`
//     ("info" | "success" | "error"), so the stylesheet can colour the
//     toast without changing the class list of the root node.
//
// Conventions: comments and identifiers are English; the only
// user-facing string (the label of the close button) is Spanish (es-ES).
// Pure client-side ESM: no imports, no network, no storage, no focus
// stealing (the toast is never focused automatically).
// =============================================================

/**
 * Visual variant of the toast.
 *
 * @typedef {"info"|"success"|"error"} ToastKind
 */

/**
 * Options accepted by `showToast()`.
 *
 * @typedef {Object} ToastOptions
 * @property {string} message Text shown to the user (required).
 * @property {ToastKind} [kind="info"] Visual variant of the toast.
 * @property {number} [durationMs=2800] Auto-close delay in milliseconds. It is
 *   clamped to the 2500-3000 ms window (UI-CX03).
 */

/** Default auto-close delay in ms (inside the 2500-3000 ms window). */
export const TOAST_DEFAULT_DURATION_MS = 2800;

/** Lower bound of the documented auto-close window in ms. */
export const TOAST_MIN_DURATION_MS = 2500;

/** Upper bound of the documented auto-close window in ms. */
export const TOAST_MAX_DURATION_MS = 3000;

/** Class of the live region (styled in `css/app.css`, T-CX-05). */
const ROOT_CLASS = "app-toast";

/** Class of the element that holds the message text. */
const MESSAGE_CLASS = "app-toast__message";

/** Class of the close button. */
const CLOSE_CLASS = "app-toast__close";

/** Spanish (es-ES) accessible name of the close button. */
const CLOSE_LABEL = "Cerrar aviso";

/** Visible glyph of the close button (the name comes from `aria-label`). */
const CLOSE_GLYPH = "\u00d7";

/** Valid values of `data-toast-kind`. */
const KINDS = Object.freeze(["info", "success", "error"]);

/** Live region reused by every call to `showToast()`. */
let activeRoot = null;

/** Child of the live region that holds the message text. */
let activeMessage = null;

/** Close button of the live region. */
let activeClose = null;

/** Pending auto-close timer of the live region. */
let activeTimer = null;

/** Element focused before the live region was created (focus restore). */
let previousFocus = null;

// -------------------------------------------------------------
// DOM helpers
// -------------------------------------------------------------

/**
 * The current document, or `null` when there is no DOM at all.
 *
 * @returns {Document|null}
 */
function getDocument() {
  return typeof document === "undefined" ? null : document;
}

/**
 * Whether a node is still attached to its document.
 *
 * @param {Node|null|undefined} node
 * @returns {boolean}
 */
function isAttached(node) {
  if (!node) return false;
  if (typeof node.isConnected === "boolean") return node.isConnected;
  return Boolean(node.parentNode);
}

/**
 * Whether `node` is `ancestor` or one of its descendants.
 *
 * @param {Node|null|undefined} ancestor
 * @param {Node|null|undefined} node
 * @returns {boolean}
 */
function containsNode(ancestor, node) {
  if (!ancestor || !node) return false;
  let current = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.parentNode;
  }
  return false;
}

/**
 * The element that currently holds the focus, if any.
 *
 * @param {Document} doc
 * @returns {Element|null}
 */
function getActiveElement(doc) {
  const active = doc.activeElement;
  return active && typeof active === "object" ? active : null;
}

/**
 * Where the live region is appended: the body of the document.
 *
 * @param {Document} doc
 * @returns {Element|null}
 */
function getHost(doc) {
  return doc.body || doc.documentElement || null;
}

// -------------------------------------------------------------
// Live region
// -------------------------------------------------------------

/**
 * Creates the live region the first time and reuses it afterwards.
 *
 * The node is `<div class="app-toast" role="status" aria-live="polite">`
 * with the message and the close button inside it.
 *
 * @param {Document} doc
 * @returns {HTMLElement}
 */
function ensureRoot(doc) {
  if (activeRoot && isAttached(activeRoot)) return activeRoot;

  const root = doc.createElement("div");
  root.className = ROOT_CLASS;
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("data-toast-kind", "info");

  const message = doc.createElement("p");
  message.className = MESSAGE_CLASS;
  root.appendChild(message);

  const close = doc.createElement("button");
  close.type = "button";
  close.className = CLOSE_CLASS;
  close.setAttribute("aria-label", CLOSE_LABEL);
  close.textContent = CLOSE_GLYPH;
  close.addEventListener("click", () => {
    dismissToast();
  });
  close.addEventListener("keydown", (event) => {
    const key = event && event.key;
    if (key !== "Enter" && key !== " " && key !== "Spacebar") return;
    // The native activation of the button is prevented so the toast is
    // closed exactly once, both with a mouse and with the keyboard.
    if (typeof event.preventDefault === "function") event.preventDefault();
    dismissToast();
  });
  root.appendChild(close);

  previousFocus = getActiveElement(doc);

  const host = getHost(doc);
  if (host) host.appendChild(root);

  activeRoot = root;
  activeMessage = message;
  activeClose = close;
  return root;
}

/**
 * Normalizes the options of `showToast()`.
 *
 * @param {ToastOptions|undefined|null} opts
 * @returns {{message: string, kind: ToastKind, durationMs: number}|null}
 */
function normalizeOptions(opts) {
  if (!opts || typeof opts !== "object") return null;

  const message = typeof opts.message === "string" ? opts.message.trim() : "";
  if (message === "") return null;

  const kind = KINDS.includes(opts.kind) ? opts.kind : "info";

  const requestedDuration =
    typeof opts.durationMs === "number" &&
    Number.isFinite(opts.durationMs) &&
    opts.durationMs > 0
      ? opts.durationMs
      : TOAST_DEFAULT_DURATION_MS;

  // UI-CX03: the auto-close always resolves inside the documented
  // 2500-3000 ms window, whatever the caller asks for.
  const durationMs = Math.min(
    TOAST_MAX_DURATION_MS,
    Math.max(TOAST_MIN_DURATION_MS, requestedDuration),
  );

  return { message, kind, durationMs };
}

/**
 * (Re)arms the auto-close timer of the live region.
 *
 * @param {number} durationMs
 */
function scheduleClose(durationMs) {
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  activeTimer = setTimeout(() => {
    activeTimer = null;
    dismissToast();
  }, durationMs);
}

// -------------------------------------------------------------
// Public API (UI-CX03, NFR-CX02)
// -------------------------------------------------------------

/**
 * Shows a floating toast with the given message.
 *
 * The live region (`<div class="app-toast" role="status"
 * aria-live="polite">`) is created on the first call and reused by the
 * following ones; the message is replaced and the auto-close timer is
 * restarted. The toast is closed automatically after `durationMs`
 * (default 2800 ms) or when the user activates its close button with
 * the mouse, with Enter or with Space. The focus is never stolen: the
 * toast is not focused and the element focused before its creation gets
 * the focus back if the toast had it.
 *
 * @param {ToastOptions} opts Message, optional kind and optional delay.
 * @returns {void}
 */
export function showToast(opts) {
  const doc = getDocument();
  if (!doc) return;

  const options = normalizeOptions(opts);
  if (!options) return;

  const root = ensureRoot(doc);

  root.setAttribute("data-toast-kind", options.kind);
  if (activeMessage) activeMessage.textContent = options.message;

  scheduleClose(options.durationMs);
}

/**
 * Closes the toast immediately, if any.
 *
 * @returns {void}
 */
export function dismissToast() {
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }

  const root = activeRoot;
  activeRoot = null;
  activeMessage = null;
  activeClose = null;

  if (!root) return;

  const doc = getDocument();
  const focused = doc ? getActiveElement(doc) : null;
  const hadFocus = containsNode(root, focused);

  if (root.parentNode) root.parentNode.removeChild(root);

  // The focus is only restored when the toast owned it: showing a toast
  // never moves the focus of the page (NFR-CX02).
  if (hadFocus && previousFocus && typeof previousFocus.focus === "function") {
    if (isAttached(previousFocus)) previousFocus.focus();
  }
  previousFocus = null;
}
