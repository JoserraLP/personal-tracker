// =============================================================
// AC-W14 — «Lista de deseos» navigation of `js/app.js`
// (UI-W01, REQ-W10, REQ-D2 MOD, REQ-D3 MOD). Criteria: during an
// `allowed` session, `#nav-wishlist` exists in `index.html` with the
// label «Lista de deseos» and its `aria-*` contract; pressing it
// shows `#wishlist-section` exclusively against the other five
// sections, hides `#app-empty` (keeping its text) and synchronizes
// `aria-expanded`; a second press restores `#app-empty` with its
// original text; `#nav-movies` keeps toggling exclusively over the
// wishlist section; and `js/wishlist/wishlistView.js` is imported
// (mount/unmount) without console errors or broken imports.
//
// `js/app.js` imports Firebase (CDN), so it cannot be loaded as is
// in Node. These tests load it with `mock.module` (flag
// `--experimental-test-module-mocks`) replacing `firebase.js`,
// `admin/allowlistRepository.js`, `admin/adminView.js`, the five
// previous view modules and
// `wishlist/wishlistView.js` with doubles, against a minimal fake
// DOM. No application file is modified.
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
const navWishlist = add("nav-wishlist", { attrs: { "aria-expanded": "false" } });
const wishlistSection = add("wishlist-section", { hidden: true });
add("wishlist-error", { hidden: true });

globalThis.document = {
  getElementById: (id) => elements.get(id) ?? null,
};

/** The six category sections, in navigation order. */
const otherSections = [moviesSection, seriesSection, gamesSection, booksSection, vinylsSection];
const otherNavs = [navMovies, navSeries, navGames, navBooks, navVinyls];

// -------------------------------------------------------------
// Doubles for the modules imported by app.js
// -------------------------------------------------------------

/** Callback captured from `watchAuthState` (the session fires by hand). */
let authCallback = null;

/** Mount/unmount counters (they prove the view wiring). */
const calls = {
  mountWishlist: 0,
  unmountWishlist: 0,
  mountMovies: 0,
  unmountMovies: 0,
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
// toggle against `#wishlist-section` (AC-W14).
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
// exports would not be enough. They do not take part in AC-W14.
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

mock.module(new URL("../../js/vinyls/vinylsView.js", import.meta.url).href, {
  namedExports: {
    mountVinyls: () => {},
    unmountVinyls: () => {},
  },
});

// Wishlist view: double with counters, to prove that `js/app.js`
// imports `wishlistView.js` and mounts/unmounts it while toggling
// the section (AC-W14). It also cuts the real transitive chain
// (`wishlistRepository.js` → `firebase.js`).
mock.module(new URL("../../js/wishlist/wishlistView.js", import.meta.url).href, {
  namedExports: {
    mountWishlist: () => {
      calls.mountWishlist += 1;
    },
    unmountWishlist: () => {
      calls.unmountWishlist += 1;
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

// Node's own `ExperimentalWarning` for `mock.module` (flag
// `--experimental-test-module-mocks`) is routed through
// `console.error`/`console.warn`; it is tooling noise, not output
// from the app under test, so it is filtered out.
function isToolingNoise(args) {
  const message = args.map(String).join(" ");
  return message.includes("ExperimentalWarning") || message.includes("Module mocking");
}

console.error = (...args) => {
  if (isToolingNoise(args)) return;
  consoleErrors.push(args.map(String).join(" "));
};
console.warn = (...args) => {
  if (isToolingNoise(args)) return;
  consoleWarns.push(args.map(String).join(" "));
};

/** Lets the deferred `import()` of `wishlistView.js` settle. */
async function flush() {
  for (let index = 0; index < 10; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// Real import of `js/app.js` (with every view mocked).
await import("../../js/app.js");

after(() => {
  console.error = originalError;
  console.warn = originalWarn;
});

// `allowed` session: the mocked observer left its callback registered.
assert.ok(authCallback, "app.js must register watchAuthState on import");
await authCallback({ email: "allowed@example.com", displayName: "QA" });
await flush();

// -------------------------------------------------------------
// Tests
// -------------------------------------------------------------

test("AC-W14 · imports js/app.js (wishlistView) without console errors", () => {
  assert.deepEqual(consoleErrors, [], "no console.error on import");
  assert.deepEqual(consoleWarns, [], "no console.warn on import");
  assert.equal(calls.mountWishlist, 0, "nothing is mounted before any press");
});

test("AC-W14 · index.html declares #nav-wishlist «Lista de deseos» with its aria contract", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

  const navAt = html.indexOf('<nav id="app-nav"');
  assert.ok(navAt >= 0, "#app-nav must exist in index.html");

  const buttonAt = html.indexOf('id="nav-wishlist"');
  assert.ok(buttonAt > navAt, "#nav-wishlist must live inside #app-nav");

  const buttonTag = html.slice(buttonAt - 20, html.indexOf("</button>", buttonAt) + 9);
  assert.ok(buttonTag.includes("Lista de deseos"), "the label is «Lista de deseos»");
  assert.ok(buttonTag.includes('type="button"'), "it is a button (not a link)");
  assert.ok(buttonTag.includes('aria-expanded="false"'), "aria-expanded starts at false");
  assert.ok(buttonTag.includes('aria-controls="wishlist-section"'), "aria-controls points to #wishlist-section");

  const sectionAt = html.indexOf('id="wishlist-section"');
  assert.ok(sectionAt >= 0, "#wishlist-section must exist in index.html");
  assert.ok(html.indexOf('id="app-empty"') >= 0, "#app-empty must exist in index.html");
  assert.ok(html.includes(EMPTY_TEXT), "the empty-state text is intact in index.html");
});

test("AC-W14 · after the session, #app-empty is visible with its text and everything is folded", () => {
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navWishlist.getAttribute("aria-expanded"), "false");
  assert.equal(wishlistSection.hidden, true);
  for (const section of otherSections) {
    assert.equal(section.hidden, true, `#${section.id} starts folded`);
  }
  for (const nav of otherNavs) {
    assert.equal(nav.getAttribute("aria-expanded"), "false");
  }
});

test("AC-W14 · pressing «Lista de deseos» shows #wishlist-section exclusively and hides #app-empty", async () => {
  navWishlist.click();
  await flush();

  assert.equal(wishlistSection.hidden, false, "#wishlist-section visible");
  assert.equal(moviesSection.hidden, true, "#movies-section hidden (exclusion)");
  assert.equal(seriesSection.hidden, true, "#series-section hidden (exclusion)");
  assert.equal(gamesSection.hidden, true, "#games-section hidden (exclusion)");
  assert.equal(booksSection.hidden, true, "#books-section hidden (exclusion)");
  assert.equal(vinylsSection.hidden, true, "#vinyls-section hidden (exclusion)");
  assert.equal(appEmpty.hidden, true, "#app-empty hidden");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text does not change");
  assert.equal(navWishlist.getAttribute("aria-expanded"), "true");
  for (const nav of otherNavs) {
    assert.equal(nav.getAttribute("aria-expanded"), "false");
  }
  assert.equal(calls.mountWishlist, 1, "wishlistView mounts when the section is shown");
});

test("AC-W14 · a second press restores #app-empty with its original text", async () => {
  navWishlist.click();
  await flush();

  assert.equal(wishlistSection.hidden, true, "#wishlist-section folds again");
  for (const section of otherSections) {
    assert.equal(section.hidden, true, `#${section.id} stays folded`);
  }
  assert.equal(appEmpty.hidden, false, "#app-empty shows again");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text is preserved");
  assert.equal(navWishlist.getAttribute("aria-expanded"), "false");
  assert.equal(calls.unmountWishlist, 1, "wishlistView unmounts when the section is hidden");
});

test("AC-W14 · #nav-movies toggling with #wishlist-section open closes it exclusively", async () => {
  // Open the wishlist and, with the section visible, press «Películas».
  navWishlist.click();
  await flush();
  assert.equal(wishlistSection.hidden, false, "precondition: #wishlist-section visible");

  navMovies.click();
  await flush();

  assert.equal(moviesSection.hidden, false, "#movies-section visible");
  assert.equal(wishlistSection.hidden, true, "#wishlist-section folds when movies opens");
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(booksSection.hidden, true);
  assert.equal(vinylsSection.hidden, true);
  assert.equal(appEmpty.hidden, true, "#app-empty stays hidden with a section open");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text does not change");
  assert.equal(navMovies.getAttribute("aria-expanded"), "true");
  assert.equal(navWishlist.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountMovies, 1, "moviesView mounts");
  assert.equal(calls.unmountWishlist, 2, "wishlistView unmounts when switching sections");

  // Close movies: empty state again, wishlist still folded.
  navMovies.click();
  await flush();

  assert.equal(moviesSection.hidden, true);
  assert.equal(wishlistSection.hidden, true);
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
  assert.equal(navWishlist.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountWishlist, 2, "wishlistView mounted once per opening");
});

test("AC-W14 · no interaction has emitted console errors", () => {
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(consoleWarns, []);
});
