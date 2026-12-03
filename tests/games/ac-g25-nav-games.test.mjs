// =============================================================
// AC-G25 — Navegación «Videojuegos» de `js/app.js` (UI-G01, REQ-D2
// MOD, REQ-D3 MOD). Criterio: en sesión `allowed`, pulsar «Videojuegos»
// oculta `#app-empty` (conservando su texto), `#movies-section` y
// `#series-section`, y muestra `#games-section` con sus tres pestañas;
// un segundo pulso vuelve a `#app-empty` con su texto original; y
// `#nav-movies` sigue alternando de forma excluyente; la importación
// no genera errores de consola.
//
// `js/app.js` importa Firebase (CDN), así que no se puede cargar tal
// cual en Node. Estas pruebas lo cargan con `mock.module` (flag
// `--experimental-test-module-mocks`) sustituyendo `firebase.js`,
// `admin/allowlistRepository.js`, `admin/adminView.js`,
// `moviesView.js`, `seriesView.js`,
// `games/gamesView.js` y `books/booksView.js` por dobles, contra un
// DOM falso mínimo. No se modifica ningún fichero de la aplicación.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, mock } from "node:test";

// -------------------------------------------------------------
// DOM falso (suficiente para los puntos de entrada de app.js)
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

// Shell de acceso (máquina de estados).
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

// Barra superior + navegación de categorías + estado vacío, con el
// estado inicial de index.html (secciones plegadas, `aria-expanded`
// a «false», `#app-empty` oculto hasta la sesión `allowed`).
const appEmpty = add("app-empty", { hidden: true, text: EMPTY_TEXT });
const navMovies = add("nav-movies", { attrs: { "aria-expanded": "false" } });
const moviesSection = add("movies-section", { hidden: true });
const navSeries = add("nav-series", { attrs: { "aria-expanded": "false" } });
const seriesSection = add("series-section", { hidden: true });
const navGames = add("nav-games", { attrs: { "aria-expanded": "false" } });
const gamesSection = add("games-section", { hidden: true });

globalThis.document = {
  getElementById: (id) => elements.get(id) ?? null,
};

// -------------------------------------------------------------
// Dobles de los módulos importados por app.js
// -------------------------------------------------------------

/** Callback capturado de `watchAuthState` (la sesión se dispara a mano). */
let authCallback = null;

/** Contadores de montaje/desmontaje (prueban el cableado de las vistas). */
const calls = {
  mountGames: 0,
  unmountGames: 0,
  mountMovies: 0,
  unmountMovies: 0,
  mountSeries: 0,
  unmountSeries: 0,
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

// Doble del gate de acceso (REQ-L08, AC-L06): `checkEmailAllowed`
// autoriza siempre la sesión y los helpers CRUD quedan stubbeados
// para que la cadena transitiva no llegue a Firestore (sin red).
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

// `js/app.js` llama a `initAdminView` desde el gate; el doble lo
// deja como no-op sin arrastrar la cadena transitiva de
// `adminView.js` (`allowlistRepository.js` → `firebase.js`).
mock.module(new URL("../../js/admin/adminView.js", import.meta.url).href, {
  namedExports: { initAdminView: () => {} },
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

// Vistas de videojuegos: doble con contadores, para probar que
// `js/app.js` monta y desmonta `gamesView.js` al alternar la sección
// (UI-G01, AC-G25). También corta la cadena transiva real
// (`gamesRepository.js` → `firebase.js`).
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

// `js/app.js` también importa `js/books/booksView.js` (T-B13); sin
// este doble se arrastraría la cadena transiva real
// (`booksRepository.js` → `firebase.js`), cuyos exports mockeados no
// son suficientes. No participa en la navegación de AC-G25.
mock.module(new URL("../../js/books/booksView.js", import.meta.url).href, {
  namedExports: {
    mountBooks: () => {},
    unmountBooks: () => {},
  },
});

// `js/app.js` también importa `js/vinyls/vinylsView.js` (T-V13); sin
// este doble se arrastraría la cadena transitiva real
// (`vinylsRepository.js` → `firebase.js`), cuyos exports mockeados no
// son suficientes. No participa en la navegación de AC-G25.
mock.module(new URL("../../js/vinyls/vinylsView.js", import.meta.url).href, {
  namedExports: {
    mountVinyls: () => {},
    unmountVinyls: () => {},
  },
});

// -------------------------------------------------------------
// Captura de consola + importación de app.js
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

// Importación real de `js/app.js` (con las tres vistas mockeadas).
await import("../../js/app.js");

after(() => {
  console.error = originalError;
  console.warn = originalWarn;
});

// Sesión `allowed`: el observador mockeado deja el callback registrado.
assert.ok(authCallback, "app.js debe registrar watchAuthState al importarse");
await authCallback({ email: "allowed@example.com", displayName: "QA" });

// -------------------------------------------------------------
// Tests
// -------------------------------------------------------------

test("AC-G25 · importa js/app.js (gamesView) sin errores de consola", () => {
  assert.deepEqual(consoleErrors, [], "sin console.error en la importación");
  assert.deepEqual(consoleWarns, [], "sin console.warn en la importación");
});

test("AC-G25 · tras la sesión, #app-empty está visible con su texto y todo plegado", () => {
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navGames.getAttribute("aria-expanded"), "false");
  assert.equal(gamesSection.hidden, true);
  assert.equal(moviesSection.hidden, true);
  assert.equal(seriesSection.hidden, true);
});

test("AC-G25 · pulsar «Videojuegos» oculta #app-empty, #movies-section y #series-section y muestra #games-section", () => {
  navGames.click();

  assert.equal(gamesSection.hidden, false, "#games-section visible");
  assert.equal(moviesSection.hidden, true, "#movies-section oculto (exclusión)");
  assert.equal(seriesSection.hidden, true, "#series-section oculto (exclusión)");
  assert.equal(appEmpty.hidden, true, "#app-empty oculto");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "el texto de #app-empty no cambia");
  assert.equal(navGames.getAttribute("aria-expanded"), "true");
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
  assert.equal(navSeries.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountGames, 1, "gamesView se monta al mostrar la sección");
});

test("AC-G25 · las tres pestañas de Videojuegos viven dentro de #games-section (index.html)", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const sectionAt = html.indexOf('id="games-section"');
  assert.ok(sectionAt >= 0, "#games-section debe existir en index.html");

  for (const tab of ["games-tab-catalog", "games-tab-library", "games-tab-collections"]) {
    const at = html.indexOf(`id="${tab}"`);
    assert.ok(at > sectionAt, `#${tab} debe declararse tras el inicio de #games-section`);
  }

  // La sección está visible, así que sus tres pestañas se muestran.
  assert.equal(gamesSection.hidden, false, "#games-section sigue visible");
});

test("AC-G25 · segundo pulso en «Videojuegos» devuelve #app-empty con su texto original", () => {
  navGames.click();

  assert.equal(gamesSection.hidden, true, "#games-section vuelve a ocultarse");
  assert.equal(moviesSection.hidden, true);
  assert.equal(seriesSection.hidden, true);
  assert.equal(appEmpty.hidden, false, "#app-empty vuelve a mostrarse");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "el texto de #app-empty se conserva");
  assert.equal(navGames.getAttribute("aria-expanded"), "false");
  assert.equal(calls.unmountGames, 1, "gamesView se desmonta al ocultar la sección");
});

test("AC-G25 · #nav-movies alternando con #games-section abierto lo cierra en exclusión", () => {
  // Abre videojuegos y, con la sección visible, pulsa «Películas».
  navGames.click();
  assert.equal(gamesSection.hidden, false, "precondición: #games-section visible");

  navMovies.click();

  assert.equal(moviesSection.hidden, false, "#movies-section visible");
  assert.equal(gamesSection.hidden, true, "#games-section se pliega al abrir películas");
  assert.equal(seriesSection.hidden, true);
  assert.equal(appEmpty.hidden, true, "#app-empty sigue oculto con una sección abierta");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "el texto de #app-empty no cambia");
  assert.equal(navMovies.getAttribute("aria-expanded"), "true");
  assert.equal(navGames.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountMovies, 1, "moviesView se monta");
  assert.equal(calls.unmountGames, 2, "gamesView se desmonta al cambiar de sección");

  // Cerrar películas: estado vacío de nuevo.
  navMovies.click();

  assert.equal(moviesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
});

test("AC-G25 · ninguna interacción ha emitido errores de consola", () => {
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(consoleWarns, []);
});
