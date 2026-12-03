// =============================================================
// T-L13 — gate de acceso en `js/app.js` (REQ-L02, ALG-L06, AC-L06,
// AC-L07).
//
// Loads the real `js/app.js` against a minimal fake DOM with
// `mock.module` (flag `--experimental-test-module-mocks`):
//   - `js/firebase.js`: captures the `watchAuthState` callback and
//     counts `logout()` calls;
//   - `js/admin/allowlistRepository.js`: the repository mock that
//     drives the gate — `checkEmailAllowed` resolves from a queue
//     the test controls and records the `(email, emailVerified)`
//     wiring (the repository-side matrix lives in
//     `allowlistRepository.test.mjs`);
//   - `js/admin/adminView.js` and every view module: no-ops that
//     cut the transitive chain (no Firestore, no network).
//
// Sequence covered:
//   AC-L06  `loading` → `denied` + awaited `logout()`, never
//           `allowed`, `initAdminView` not called, and the user's
//           `emailVerified` reaches `checkEmailAllowed` (a gate
//           `false` — e.g. `emailVerified !== true` — denies).
//   AC-L07  the `denied` state persists across a null session until
//           «Volver»; `loading` → `allowed` only after the decision
//           resolves, with `initAdminView(user.email)` and no
//           logout.
//
// No application file is modified (NFR-L01: no new dependencies).
// =============================================================

import assert from "node:assert/strict";
import test, { after, mock } from "node:test";

import { ADMIN_EMAIL } from "./helpers.mjs";

// -------------------------------------------------------------
// Fake DOM (enough for the app.js entry points)
// -------------------------------------------------------------

class FakeElement {
  constructor(id, { hidden = false, text = "", attrs = {} } = {}) {
    this.id = id;
    this.hidden = hidden;
    this.textContent = text;
    this.disabled = false;
    this.src = "";
    this.alt = "";
    this.attrs = new Map(Object.entries(attrs));
    this.listeners = new Map();
  }

  setAttribute(name, value) {
    this.attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }

  click() {
    for (const handler of this.listeners.get("click") ?? []) {
      handler({ type: "click", target: this });
    }
  }
}

/** @type {Map<string, FakeElement>} */
const elements = new Map();

function add(id, opts) {
  const element = new FakeElement(id, opts);
  elements.set(id, element);
  return element;
}

// Access shell: the initial state of index.html (`#view-loading`
// visible, the rest hidden).
const viewLoading = add("view-loading");
const viewLogin = add("view-login", { hidden: true });
const viewAllowed = add("view-allowed", { hidden: true });
const viewDenied = add("view-denied", { hidden: true });
add("login-error", { hidden: true });
add("btn-login");
add("btn-logout");
add("btn-back");
add("user-photo", { hidden: true });
add("user-name");
add("user-email");
add("app-empty", { hidden: true });
add("nav-movies", { attrs: { "aria-expanded": "false" } });
add("movies-section", { hidden: true });
add("nav-series", { attrs: { "aria-expanded": "false" } });
add("series-section", { hidden: true });
add("nav-games", { attrs: { "aria-expanded": "false" } });
add("games-section", { hidden: true });
add("nav-books", { attrs: { "aria-expanded": "false" } });
add("books-section", { hidden: true });
add("nav-vinyls", { attrs: { "aria-expanded": "false" } });
add("vinyls-section", { hidden: true });
add("nav-wishlist", { attrs: { "aria-expanded": "false" } });
add("wishlist-section", { hidden: true });
add("wishlist-error", { hidden: true });
add("nav-experiences", { attrs: { "aria-expanded": "false" } });
add("experiences-section", { hidden: true });
add("experiences-error", { hidden: true });
add("experiences-roulette-open", { hidden: true });
const btnBack = elements.get("btn-back");

globalThis.document = {
  getElementById: (id) => elements.get(id) ?? null,
  addEventListener: () => {},
};

/** Reverts the shell to the fresh-page state of index.html. */
function simulatePageLoad() {
  viewLoading.hidden = false;
  viewLogin.hidden = true;
  viewAllowed.hidden = true;
  viewDenied.hidden = true;
}

// -------------------------------------------------------------
// Doubles for the modules imported by app.js
// -------------------------------------------------------------

/** Callback captured from `watchAuthState` (fired by hand). */
let authCallback = null;

/** Recorded gate decisions: `{ email, emailVerified }`. */
const gateCalls = [];

/** Promises handed to the gate, resolved by the tests in order. */
const gateResults = [];

let logoutCalls = 0;
/** Emails passed to `initAdminView`. */
const initAdminCalls = [];

function deferGate() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Queues a pending decision; returns its `resolve(true|false)`. */
function queueGate() {
  const deferred = deferGate();
  gateResults.push(deferred.promise);
  return deferred.resolve;
}

mock.module(new URL("../../js/firebase.js", import.meta.url).href, {
  namedExports: {
    login: async () => {},
    logout: async () => {
      logoutCalls += 1;
    },
    watchAuthState: (callback) => {
      authCallback = callback;
    },
  },
});

// The repository mock drives the gate (no Firestore, no network).
mock.module(new URL("../../js/admin/allowlistRepository.js", import.meta.url).href, {
  namedExports: {
    checkEmailAllowed: (email, emailVerified) => {
      gateCalls.push({ email, emailVerified });
      const next = gateResults.shift();
      return next === undefined ? Promise.resolve(false) : next;
    },
    listAllowedUsers: async () => [],
    getAllowlistEntry: async () => null,
    addAllowedUser: async () => ({}),
    removeAllowedUser: async () => {},
    AllowlistRepositoryError: class AllowlistRepositoryError extends Error {},
  },
});

mock.module(new URL("../../js/admin/adminView.js", import.meta.url).href, {
  namedExports: {
    initAdminView: (email) => {
      initAdminCalls.push(email);
    },
    renderAdminUsers: () => {},
    openAdminUsersDialog: () => {},
    closeAdminUsersDialog: () => {},
    refreshAdminUsers: async () => {},
  },
});

// View modules: no-ops that cut their transitive chain to Firebase.
for (const [path, names] of [
  ["../../js/movies/moviesView.js", ["mountMovies", "unmountMovies"]],
  ["../../js/series/seriesView.js", ["mountSeries", "unmountSeries"]],
  ["../../js/games/gamesView.js", ["mountGames", "unmountGames"]],
  ["../../js/books/booksView.js", ["mountBooks", "unmountBooks"]],
  ["../../js/vinyls/vinylsView.js", ["mountVinyls", "unmountVinyls"]],
  ["../../js/wishlist/wishlistView.js", ["mountWishlist", "unmountWishlist"]],
  ["../../js/experiences/experiencesView.js", ["mountExperiences", "unmountExperiences"]],
]) {
  const namedExports = {};
  for (const name of names) namedExports[name] = () => {};
  mock.module(new URL(path, import.meta.url).href, { namedExports });
}

// -------------------------------------------------------------
// Console capture + app.js import
// -------------------------------------------------------------

const consoleErrors = [];
const consoleWarns = [];
const originalError = console.error;
const originalWarn = console.warn;

console.error = (...args) => {
  const text = args.map(String).join(" ");
  // The runner itself warns on `--experimental-test-module-mocks`.
  if (text.includes("ExperimentalWarning: Module mocking")) return;
  consoleErrors.push(text);
};
console.warn = (...args) => {
  consoleWarns.push(args.map(String).join(" "));
};

await import("../../js/app.js");

after(() => {
  console.error = originalError;
  console.warn = originalWarn;
});

/** Lets the async gate reach `checkEmailAllowed` (and beyond). */
const tick = () => new Promise((resolve) => setImmediate(resolve));

assert.ok(authCallback, "app.js must register watchAuthState on import");

// -------------------------------------------------------------
// Tests (ordered: `deniedAccess` is module state)
// -------------------------------------------------------------

test("AC-L06 · loading se mantiene durante la consulta y el false termina en denied + logout()", async () => {
  const resolveGate = queueGate();
  const run = authCallback({
    email: "nuevo@example.com",
    emailVerified: false,
    displayName: "QA",
  });
  await tick();

  // Mientras decide: sigue en `loading`, nada se renderiza antes.
  assert.equal(viewLoading.hidden, false, "loading visible durante la consulta");
  assert.equal(viewAllowed.hidden, true, "allowed NO se renderiza antes de resolver");
  assert.equal(viewDenied.hidden, true, "denied tampoco");
  assert.deepEqual(
    gateCalls.at(-1),
    { email: "nuevo@example.com", emailVerified: false },
    "el gate pasa email y emailVerified al repositorio (AC-L06)"
  );

  resolveGate(false);
  await run;

  assert.equal(viewDenied.hidden, false, "false ⇒ denied");
  assert.equal(viewLoading.hidden, true, "loading se apaga");
  assert.equal(viewAllowed.hidden, true, "nunca se llega a allowed");
  assert.equal(logoutCalls, 1, "denied dispara logout()");
  assert.deepEqual(initAdminCalls, [], "initAdminView no se llama en denied");
});

test("AC-L07 · el estado denied persiste ante una sesión nula hasta «Volver»", async () => {
  await authCallback(null);

  assert.equal(viewDenied.hidden, false, "denied persiste (deniedAccess)");
  assert.equal(viewLogin.hidden, true, "no cae a login");

  btnBack.click();

  assert.equal(viewLogin.hidden, false, "«Volver» muestra login");
  assert.equal(viewDenied.hidden, true);
});

test("AC-L07 · loading → allowed solo tras resolver, con initAdminView y sin logout", async () => {
  simulatePageLoad(); // página recién cargada: `loading` visible
  const resolveGate = queueGate();
  const run = authCallback({
    email: ADMIN_EMAIL,
    emailVerified: true,
    displayName: "Admin",
  });
  await tick();

  assert.equal(viewLoading.hidden, false, "sigue en loading durante la consulta");
  assert.equal(viewAllowed.hidden, true, "no se renderiza allowed antes de resolver");
  assert.deepEqual(
    gateCalls.at(-1),
    { email: ADMIN_EMAIL, emailVerified: true },
    "emailVerified llega intacto al repositorio"
  );

  resolveGate(true);
  await run;

  assert.equal(viewAllowed.hidden, false, "true ⇒ allowed");
  assert.equal(viewLoading.hidden, true, "loading se apaga");
  assert.equal(viewDenied.hidden, true);
  assert.deepEqual(initAdminCalls, [ADMIN_EMAIL], "initAdminView(user.email) en allowed");
  assert.equal(logoutCalls, 1, "allowed no vuelve a hacer logout");
  assert.equal(gateCalls.length, 2, "una decisión por sesión");
});

test("AC-L06/AC-L07 · ninguna interacción ha emitido errores de consola", () => {
  assert.deepEqual(consoleErrors, [], "sin console.error");
  assert.deepEqual(consoleWarns, [], "sin console.warn");
});
