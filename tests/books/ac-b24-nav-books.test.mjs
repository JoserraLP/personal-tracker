// =============================================================
// AC-B24 — «Libros» navigation of `js/app.js` (UI-B01, REQ-D2 MOD,
// REQ-D3 MOD, T-B13). Criteria: during an `allowed` session, pressing
// «Libros» hides `#app-empty` (keeping its text), `#movies-section`,
// `#series-section` and `#games-section`, and shows `#books-section`
// with its three tabs; a second press restores `#app-empty` with its
// original text; `#nav-movies` keeps toggling exclusively; importing
// the module emits no console errors.
//
// `js/app.js` imports Firebase (CDN), so it cannot be loaded as is in
// Node. These tests load it with `mock.module` (flag
// `--experimental-test-module-mocks`) replacing `firebase.js`,
// `admin/allowlistRepository.js`, `admin/adminView.js`, the four
// view modules and `books/booksView.js`
// with doubles, against a minimal fake DOM. No application file is
// modified.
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
  mountSeries: 0,
  unmountSeries: 0,
  mountGames: 0,
  unmountGames: 0,
  mountBooks: 0,
  unmountBooks: 0,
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

mock.module(new URL("../../js/series/seriesView.js", import.meta.url).href, {
  namedExports: {
    mountSeries: () => {
      calls.mountSeries += 1;
    },
    unmountSeries: () => {
      calls.unmountSeries += 1;
    },
  },
});

mock.module(new URL("../../js/games/gamesView.js", import.meta.url).href, {
  namedExports: {
    mountGames: () => {
      calls.mountGames += 1;
    },
    unmountGames: () => {
      calls.unmountGames += 1;
    },
  },
});

// Books view: double with counters, to prove that `js/app.js` mounts
// and unmounts `booksView.js` while toggling the section (T-B13,
// AC-B24). It also cuts the real transitive chain
// (`booksRepository.js` → `firebase.js`), whose mocked exports would
// not be enough.
mock.module(new URL("../../js/books/booksView.js", import.meta.url).href, {
  namedExports: {
    mountBooks: () => {
      calls.mountBooks += 1;
    },
    unmountBooks: () => {
      calls.unmountBooks += 1;
    },
  },
});

// `js/app.js` también importa `js/vinyls/vinylsView.js` (T-V13); sin
// este doble se arrastraría la cadena transitiva real
// (`vinylsRepository.js` → `firebase.js`), cuyos exports mockeados no
// son suficientes. No participa en la navegación de AC-B24.
mock.module(new URL("../../js/vinyls/vinylsView.js", import.meta.url).href, {
  namedExports: {
    mountVinyls: () => {},
    unmountVinyls: () => {},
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

test("AC-B24 · importa js/app.js (booksView) sin errores de consola", () => {
  assert.deepEqual(consoleErrors, [], "sin console.error en la importación");
  assert.deepEqual(consoleWarns, [], "sin console.warn en la importación");
});

test("AC-B24 · tras la sesión, #app-empty está visible con su texto y todo plegado", () => {
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navBooks.getAttribute("aria-expanded"), "false");
  assert.equal(booksSection.hidden, true);
  assert.equal(moviesSection.hidden, true);
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
});

test("AC-B24 · pulsar «Libros» oculta #app-empty y las otras secciones y muestra #books-section", () => {
  navBooks.click();

  assert.equal(booksSection.hidden, false, "#books-section visible");
  assert.equal(moviesSection.hidden, true, "#movies-section oculto (exclusión)");
  assert.equal(seriesSection.hidden, true, "#series-section oculto (exclusión)");
  assert.equal(gamesSection.hidden, true, "#games-section oculto (exclusión)");
  assert.equal(appEmpty.hidden, true, "#app-empty oculto");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "el texto de #app-empty no cambia");
  assert.equal(navBooks.getAttribute("aria-expanded"), "true");
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
  assert.equal(navSeries.getAttribute("aria-expanded"), "false");
  assert.equal(navGames.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountBooks, 1, "booksView se monta al mostrar la sección");
});

test("AC-B24 · las tres pestañas de Libros viven dentro de #books-section (index.html)", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const sectionAt = html.indexOf('id="books-section"');
  assert.ok(sectionAt >= 0, "#books-section debe existir en index.html");

  for (const tab of ["books-tab-catalog", "books-tab-library", "books-tab-collections"]) {
    const at = html.indexOf(`id="${tab}"`);
    assert.ok(at > sectionAt, `#${tab} debe declararse tras el inicio de #books-section`);
  }

  // The section is visible, so its three tabs are shown.
  assert.equal(booksSection.hidden, false, "#books-section sigue visible");
});

test("AC-B24 · segundo pulso en «Libros» devuelve #app-empty con su texto original", () => {
  navBooks.click();

  assert.equal(booksSection.hidden, true, "#books-section vuelve a ocultarse");
  assert.equal(moviesSection.hidden, true);
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(appEmpty.hidden, false, "#app-empty vuelve a mostrarse");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "el texto de #app-empty se conserva");
  assert.equal(navBooks.getAttribute("aria-expanded"), "false");
  assert.equal(calls.unmountBooks, 1, "booksView se desmonta al ocultar la sección");
});

test("AC-B24 · #nav-movies alternando con #books-section abierto lo cierra en exclusión", () => {
  // Open books and, with the section visible, press «Películas».
  navBooks.click();
  assert.equal(booksSection.hidden, false, "precondición: #books-section visible");

  navMovies.click();

  assert.equal(moviesSection.hidden, false, "#movies-section visible");
  assert.equal(booksSection.hidden, true, "#books-section se pliega al abrir películas");
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(appEmpty.hidden, true, "#app-empty sigue oculto con una sección abierta");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "el texto de #app-empty no cambia");
  assert.equal(navMovies.getAttribute("aria-expanded"), "true");
  assert.equal(navBooks.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountMovies, 1, "moviesView se monta");
  assert.equal(calls.unmountBooks, 2, "booksView se desmonta al cambiar de sección");

  // Close movies: empty state again.
  navMovies.click();

  assert.equal(moviesSection.hidden, true);
  assert.equal(booksSection.hidden, true);
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
});

test("AC-B24 · ninguna interacción ha emitido errores de consola", () => {
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(consoleWarns, []);
});
