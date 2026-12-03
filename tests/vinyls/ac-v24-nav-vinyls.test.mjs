// =============================================================
// AC-V24 / AC-V25 — «Vinilos» navigation of `js/app.js`
// (UI-V01, REQ-D2 MOD, REQ-D3 MOD, REQ-V17, NFR-V07). Criteria:
// during an `allowed` session, pressing «Vinilos» hides
// `#app-empty` (keeping its text), `#movies-section`,
// `#series-section`, `#games-section` and `#books-section`, and
// shows `#vinyls-section` with its three tabs (AC-V24); a second
// press restores `#app-empty` with its original text (AC-V25);
// `#nav-movies` keeps toggling exclusively; importing the module
// emits no console errors.
//
// `js/app.js` imports Firebase (CDN), so it cannot be loaded as is
// in Node. These tests load it with `mock.module` (flag
// `--experimental-test-module-mocks`) replacing `firebase.js`,
// `admin/allowlistRepository.js`, `admin/adminView.js`, the four
// previous view modules and
// `vinyls/vinylsView.js` with doubles, against a minimal fake DOM.
// No application file is modified.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, mock } from "node:test";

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

const EMPTY_TEXT = "Selecciona o añade una categoría para empezar";

/** @type {Map<string, FakeElement>} */
const elements = new Map();

function add(id, opts) {
  const element = new FakeElement(id, opts);
  elements.set(id, element);
  return element;
}

// Access shell (state machine).
add("view-loading", { hidden: true });
add("view-login", { hidden: true });
add("view-allowed", { hidden: true });
add("view-denied", { hidden: true });
add("login-error", { hidden: true });
add("btn-login");
add("btn-logout");
add("btn-back");
add("user-photo", { hidden: true });
add("user-name");
add("user-email");

// Top bar + category navigation + empty state, with the initial state
// of index.html (sections folded, `aria-expanded` «false»,
// `#app-empty` hidden until the `allowed` session).
const appEmpty = add("app-empty", { hidden: true, text: EMPTY_TEXT });
const navMovies = add("nav-movies", { attrs: { "aria-expanded": "false" } });
const moviesSection = add("movies-section", { hidden: true });
const navSeries = add("nav-series", { attrs: { "aria-expanded": "false" } });
const seriesSection = add("series-section", { hidden: true });
const navGames = add("nav-games", { attrs: { "aria-expanded": "false" } });
const gamesSection = add("games-section", { hidden: true });
const navBooks = add("nav-books", { attrs: { "aria-expanded": "false" } });
const booksSection = add("books-section", { hidden: true });
const navVinyls = add("nav-vinyls", { attrs: { "aria-expanded": "false" } });
const vinylsSection = add("vinyls-section", { hidden: true });

globalThis.document = {
  getElementById: (id) => elements.get(id) ?? null,
};

// -------------------------------------------------------------
// Doubles for the modules imported by app.js
// -------------------------------------------------------------

/** Callback captured from `watchAuthState` (the session fires by hand). */
let authCallback = null;

/** Mount/unmount counters (they prove the view wiring). */
const calls = {
  mountMovies: 0,
  unmountMovies: 0,
  mountVinyls: 0,
  unmountVinyls: 0,
};

mock.module(new URL("../../js/firebase.js", import.meta.url).href, {
  namedExports: {
    login: async () => {},
    logout: async () => {},
    watchAuthState: (callback) => {
      authCallback = callback;
    },
  },
});

// Access gate double (REQ-L08, AC-L06): `checkEmailAllowed` always
// authorises the session, and the CRUD helpers are stubbed so the
// transitive chain never reaches Firestore (no network).
mock.module(
  new URL("../../js/admin/allowlistRepository.js", import.meta.url).href,
  {
    namedExports: {
      checkEmailAllowed: async () => true,
      listAllowedUsers: async () => [],
      addAllowedUser: async () => ({}),
      removeAllowedUser: async () => {},
    },
  },
);

// `js/app.js` calls `initAdminView` straight from the gate, so its
// double keeps it a no-op without dragging `adminView.js`'s own
// transitive chain (`allowlistRepository.js` → `firebase.js`).
mock.module(new URL("../../js/admin/adminView.js", import.meta.url).href, {
  namedExports: { initAdminView: () => {} },
});

// Movies view: double with counters, needed to prove the exclusive
// toggle against `#vinyls-section` (AC-V24).
mock.module(new URL("../../js/movies/moviesView.js", import.meta.url).href, {
  namedExports: {
    mountMovies: () => {
      calls.mountMovies += 1;
    },
    unmountMovies: () => {
      calls.unmountMovies += 1;
    },
  },
});

// The remaining previous views only need to cut their real
// transitive chain (`*Repository.js` → `firebase.js`), whose mocked
// exports would not be enough. They do not take part in AC-V24/AC-V25.
mock.module(new URL("../../js/series/seriesView.js", import.meta.url).href, {
  namedExports: {
    mountSeries: () => {},
    unmountSeries: () => {},
  },
});

mock.module(new URL("../../js/games/gamesView.js", import.meta.url).href, {
  namedExports: {
    mountGames: () => {},
    unmountGames: () => {},
  },
});

mock.module(new URL("../../js/books/booksView.js", import.meta.url).href, {
  namedExports: {
    mountBooks: () => {},
    unmountBooks: () => {},
  },
});

// Vinyls view: double with counters, to prove that `js/app.js` mounts
// and unmounts `vinylsView.js` while toggling the section (AC-V24,
// AC-V25). It also cuts the real transitive chain
// (`vinylsRepository.js` → `firebase.js`).
mock.module(new URL("../../js/vinyls/vinylsView.js", import.meta.url).href, {
  namedExports: {
    mountVinyls: () => {
      calls.mountVinyls += 1;
    },
    unmountVinyls: () => {
      calls.unmountVinyls += 1;
    },
  },
});

// -------------------------------------------------------------
// Console capture + app.js import
// -------------------------------------------------------------

const consoleErrors = [];
const consoleWarns = [];
const originalError = console.error;
const originalWarn = console.warn;

console.error = (...args) => {
  consoleErrors.push(args.map(String).join(" "));
};
console.warn = (...args) => {
  consoleWarns.push(args.map(String).join(" "));
};

// Real import of `js/app.js` (with every view mocked).
await import("../../js/app.js");

after(() => {
  console.error = originalError;
  console.warn = originalWarn;
});

// `allowed` session: the mocked observer left its callback registered.
assert.ok(authCallback, "app.js must register watchAuthState on import");
await authCallback({ email: "allowed@example.com", displayName: "QA" });

// -------------------------------------------------------------
// Tests
// -------------------------------------------------------------

test("AC-V24 · imports js/app.js (vinylsView) without console errors", () => {
  assert.deepEqual(consoleErrors, [], "no console.error on import");
  assert.deepEqual(consoleWarns, [], "no console.warn on import");
});

test("AC-V24 · after the session, #app-empty is visible with its text and everything is folded", () => {
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navVinyls.getAttribute("aria-expanded"), "false");
  assert.equal(vinylsSection.hidden, true);
  assert.equal(moviesSection.hidden, true);
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(booksSection.hidden, true);
});

test("AC-V24 · pressing «Vinilos» hides #app-empty and the four previous sections and shows #vinyls-section", () => {
  navVinyls.click();

  assert.equal(vinylsSection.hidden, false, "#vinyls-section visible");
  assert.equal(moviesSection.hidden, true, "#movies-section hidden (exclusion)");
  assert.equal(seriesSection.hidden, true, "#series-section hidden (exclusion)");
  assert.equal(gamesSection.hidden, true, "#games-section hidden (exclusion)");
  assert.equal(booksSection.hidden, true, "#books-section hidden (exclusion)");
  assert.equal(appEmpty.hidden, true, "#app-empty hidden");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text does not change");
  assert.equal(navVinyls.getAttribute("aria-expanded"), "true");
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
  assert.equal(navSeries.getAttribute("aria-expanded"), "false");
  assert.equal(navGames.getAttribute("aria-expanded"), "false");
  assert.equal(navBooks.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountVinyls, 1, "vinylsView mounts when the section is shown");
});

test("AC-V24 · the three Vinilos tabs live inside #vinyls-section (index.html)", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const sectionAt = html.indexOf('id="vinyls-section"');
  assert.ok(sectionAt >= 0, "#vinyls-section must exist in index.html");

  for (const tab of ["vinyls-tab-catalog", "vinyls-tab-collection", "vinyls-tab-collections"]) {
    const at = html.indexOf(`id="${tab}"`);
    assert.ok(at > sectionAt, `#${tab} must be declared after the start of #vinyls-section`);
  }

  // The section is visible, so its three tabs are shown.
  assert.equal(vinylsSection.hidden, false, "#vinyls-section is still visible");
});

test("AC-V25 · a second press on «Vinilos» restores #app-empty with its original text", () => {
  navVinyls.click();

  assert.equal(vinylsSection.hidden, true, "#vinyls-section folds again");
  assert.equal(moviesSection.hidden, true);
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(booksSection.hidden, true);
  assert.equal(appEmpty.hidden, false, "#app-empty shows again");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text is preserved");
  assert.equal(navVinyls.getAttribute("aria-expanded"), "false");
  assert.equal(calls.unmountVinyls, 1, "vinylsView unmounts when the section is hidden");
});

test("AC-V24 · #nav-movies toggling with #vinyls-section open closes it exclusively", () => {
  // Open vinyls and, with the section visible, press «Películas».
  navVinyls.click();
  assert.equal(vinylsSection.hidden, false, "precondition: #vinyls-section visible");

  navMovies.click();

  assert.equal(moviesSection.hidden, false, "#movies-section visible");
  assert.equal(vinylsSection.hidden, true, "#vinyls-section folds when movies opens");
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(booksSection.hidden, true);
  assert.equal(appEmpty.hidden, true, "#app-empty stays hidden with a section open");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text does not change");
  assert.equal(navMovies.getAttribute("aria-expanded"), "true");
  assert.equal(navVinyls.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountMovies, 1, "moviesView mounts");
  assert.equal(calls.unmountVinyls, 2, "vinylsView unmounts when switching sections");

  // Close movies: empty state again.
  navMovies.click();

  assert.equal(moviesSection.hidden, true);
  assert.equal(vinylsSection.hidden, true);
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
});

test("AC-V24 · no interaction has emitted console errors", () => {
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(consoleWarns, []);
});
