// =============================================================
// AC-E13 — «Experiencias» navigation of `js/app.js`
// (REQ-E09, REQ-D2 MOD, REQ-D3 MOD, T-E17 / issue #229). Criteria:
// during an `allowed` session, `#nav-experiences` exists in
// `index.html` with the label «Experiencias» and its `aria-*`
// contract; pressing it shows `#experiences-section` exclusively
// against the six previous sections (movies, series, games, books,
// vinyls, wishlist), hides `#app-empty` (keeping its text) and
// synchronizes `aria-expanded`; a second press restores
// `#app-empty` with its original text; the topbar button
// `#experiences-roulette-open` «Modo Ruleta» is declared in
// `index.html` and only visible while the experiences section is
// active; `#nav-movies` keeps toggling exclusively over it; and
// `js/experiences/experiencesView.js` is imported (mount/unmount)
// without broken imports or console errors.
//
// `js/app.js` imports Firebase (CDN), so it cannot be loaded as is
// in Node. These tests load it with `mock.module` (flag
// `--experimental-test-module-mocks`) replacing `firebase.js`,
// `admin/allowlistRepository.js`, `admin/adminView.js`, the six
// previous view modules and
// `experiences/experiencesView.js` with doubles, against a minimal
// fake DOM. No application file is modified.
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
// `#app-empty` hidden until the `allowed` session, «Modo Ruleta»
// hidden while no experiences section is active).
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
const navExperiences = add("nav-experiences", {
  attrs: { "aria-expanded": "false" },
});
const experiencesSection = add("experiences-section", { hidden: true });
add("experiences-error", { hidden: true });
const rouletteOpen = add("experiences-roulette-open", { hidden: true });

globalThis.document = {
  getElementById: (id) => elements.get(id) ?? null,
};

/** The six previous sections, in navigation order. */
const previousSections = [
  moviesSection,
  seriesSection,
  gamesSection,
  booksSection,
  vinylsSection,
  wishlistSection,
];
const previousNavs = [
  navMovies,
  navSeries,
  navGames,
  navBooks,
  navVinyls,
  navWishlist,
];

// -------------------------------------------------------------
// Doubles for the modules imported by app.js
// -------------------------------------------------------------

/** Callback captured from `watchAuthState` (the session fires by hand). */
let authCallback = null;

/** Mount/unmount counters (they prove the view wiring). */
const calls = {
  mountExperiences: 0,
  unmountExperiences: 0,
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
// toggle against `#experiences-section` (AC-E13).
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
// exports would not be enough. They do not take part in AC-E13.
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

// Wishlist view: only needs its transitive chain cut, since the
// shell preloads it on every session but AC-E13 toggles movies.
mock.module(new URL("../../js/wishlist/wishlistView.js", import.meta.url).href, {
  namedExports: {
    mountWishlist: () => {},
    unmountWishlist: () => {},
  },
});

// Experiences view: double with counters, to prove that `js/app.js`
// imports `experiencesView.js` and mounts/unmounts it while
// toggling the section (AC-E13). It also cuts the real transitive
// chain (`experiencesRepository.js` → `firebase.js`).
mock.module(
  new URL("../../js/experiences/experiencesView.js", import.meta.url).href,
  {
    namedExports: {
      mountExperiences: () => {
        calls.mountExperiences += 1;
      },
      unmountExperiences: () => {
        calls.unmountExperiences += 1;
      },
    },
  },
);

// -------------------------------------------------------------
// Console capture + app.js import
// -------------------------------------------------------------

const consoleErrors = [];
const consoleWarns = [];
const originalError = console.error;
const originalWarn = console.warn;

// Node's own `ExperimentalWarning` for `mock.module` (flag
// `--experimental-test-module-mocks`) is routed through
// `console.error`; it is tooling noise, not output from the app
// under test. Only messages that START with the exact prefix
// `ExperimentalWarning:` are dropped — anchored, so any other
// message (even one merely mentioning the words) stays a failure.
// Node wraps its own warnings in the `(node:PID) ` envelope, which
// is stripped first so the anchor still applies to the message
// itself. The single wrapper below stays in place for the whole
// run; the originals are restored in `after()`.
function isToolingNoise(args) {
  const message = String(args[0] ?? "").replace(/^\(node:\d+\)\s+/, "");
  return message.startsWith("ExperimentalWarning:");
}

function record(target, args) {
  target.push(args.map(String).join(" "));
}

/** Lets the deferred `import()` of `experiencesView.js` settle. */
async function flush() {
  for (let index = 0; index < 10; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// One wrapper for the whole run (import + every interaction): only
// the anchored `ExperimentalWarning:` prefix is ignored, everything
// else is recorded and fails the console assertions.
console.error = (...args) => {
  if (isToolingNoise(args)) return;
  record(consoleErrors, args);
};
console.warn = (...args) => {
  record(consoleWarns, args);
};

// Real import of `js/app.js` (with every view mocked).
await import("../../js/app.js");
await flush();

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

/**
 * Slice of the `<button>…</button>` element that owns the attribute at
 * `idAt`. Anchored on the real opening-tag start (`<button` immediately
 * preceding the id), so the result does not depend on how close the id
 * attribute is to the tag nor on the order of its attributes.
 */
function buttonTagContaining(html, idAt) {
  const tagStart = html.lastIndexOf("<button", idAt);
  assert.ok(tagStart >= 0, "the id must live inside a <button> element");
  const tagEnd = html.indexOf("</button>", idAt);
  assert.ok(tagEnd >= 0, "that <button> must be closed");
  return html.slice(tagStart, tagEnd + "</button>".length);
}

test("AC-E13 · imports js/app.js (experiencesView) without console errors", () => {
  assert.deepEqual(consoleErrors, [], "no console.error on import");
  assert.deepEqual(consoleWarns, [], "no console.warn on import");
  assert.equal(calls.mountExperiences, 0, "nothing is mounted before any press");
});

test("AC-E13 · index.html declares #nav-experiences «Experiencias» and #experiences-roulette-open «Modo Ruleta»", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

  const navAt = html.indexOf('<nav id="app-nav"');
  assert.ok(navAt >= 0, "#app-nav must exist in index.html");

  const buttonAt = html.indexOf('id="nav-experiences"');
  assert.ok(buttonAt > navAt, "#nav-experiences must live inside #app-nav");

  const buttonTag = buttonTagContaining(html, buttonAt);
  assert.ok(buttonTag.includes("Experiencias"), "the label is «Experiencias»");
  assert.ok(buttonTag.includes('type="button"'), "it is a button (not a link)");
  assert.ok(buttonTag.includes('aria-expanded="false"'), "aria-expanded starts at false");
  assert.ok(
    buttonTag.includes('aria-controls="experiences-section"'),
    "aria-controls points to #experiences-section",
  );

  const sectionAt = html.indexOf('id="experiences-section"');
  assert.ok(sectionAt >= 0, "#experiences-section must exist in index.html");

  // Topbar (UI-E02): «Modo Ruleta» lives inside `.app-topbar__actions`
  // and starts hidden.
  const topbarAt = html.indexOf('<div class="app-topbar__actions"');
  assert.ok(topbarAt >= 0, ".app-topbar__actions must exist in index.html");
  const rouletteAt = html.indexOf('id="experiences-roulette-open"');
  assert.ok(rouletteAt > topbarAt, "#experiences-roulette-open must live in the topbar");

  const rouletteTag = buttonTagContaining(html, rouletteAt);
  assert.ok(rouletteTag.includes("Modo Ruleta"), "the label is «Modo Ruleta»");
  assert.ok(rouletteTag.includes('type="button"'), "it is a button");
  assert.ok(rouletteTag.includes("hidden"), "it starts hidden");

  assert.ok(html.indexOf('id="app-empty"') >= 0, "#app-empty must exist in index.html");
  assert.ok(html.includes(EMPTY_TEXT), "the empty-state text is intact in index.html");
});

test("AC-E13 · after the session, #app-empty is visible with its text and everything is folded", () => {
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navExperiences.getAttribute("aria-expanded"), "false");
  assert.equal(experiencesSection.hidden, true);
  assert.equal(rouletteOpen.hidden, true, "«Modo Ruleta» stays hidden");
  for (const section of previousSections) {
    assert.equal(section.hidden, true, `#${section.id} starts folded`);
  }
  for (const nav of previousNavs) {
    assert.equal(nav.getAttribute("aria-expanded"), "false");
  }
});

test("AC-E13 · pressing «Experiencias» shows #experiences-section exclusively, hides #app-empty and shows «Modo Ruleta»", async () => {
  navExperiences.click();
  await flush();

  assert.equal(experiencesSection.hidden, false, "#experiences-section visible");
  assert.equal(moviesSection.hidden, true, "#movies-section hidden (exclusion)");
  assert.equal(seriesSection.hidden, true, "#series-section hidden (exclusion)");
  assert.equal(gamesSection.hidden, true, "#games-section hidden (exclusion)");
  assert.equal(booksSection.hidden, true, "#books-section hidden (exclusion)");
  assert.equal(vinylsSection.hidden, true, "#vinyls-section hidden (exclusion)");
  assert.equal(wishlistSection.hidden, true, "#wishlist-section hidden (exclusion)");
  assert.equal(appEmpty.hidden, true, "#app-empty hidden (REQ-D3 MOD)");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text does not change");
  assert.equal(navExperiences.getAttribute("aria-expanded"), "true");
  for (const nav of previousNavs) {
    assert.equal(nav.getAttribute("aria-expanded"), "false");
  }
  assert.equal(rouletteOpen.hidden, false, "«Modo Ruleta» visible with the section");
  assert.equal(calls.mountExperiences, 1, "experiencesView mounts when the section is shown");
});

test("AC-E13 · a second press restores #app-empty with its original text and hides «Modo Ruleta»", async () => {
  navExperiences.click();
  await flush();

  assert.equal(experiencesSection.hidden, true, "#experiences-section folds again");
  for (const section of previousSections) {
    assert.equal(section.hidden, true, `#${section.id} stays folded`);
  }
  assert.equal(appEmpty.hidden, false, "#app-empty shows again (REQ-D3 MOD)");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text is preserved");
  assert.equal(navExperiences.getAttribute("aria-expanded"), "false");
  assert.equal(rouletteOpen.hidden, true, "«Modo Ruleta» hides with the section");
  assert.equal(
    calls.unmountExperiences,
    1,
    "experiencesView unmounts when the section is hidden",
  );
});

test("AC-E13 · #nav-movies toggling with #experiences-section open closes it exclusively", async () => {
  // Open the experiences and, with the section visible, press «Películas».
  navExperiences.click();
  await flush();
  assert.equal(experiencesSection.hidden, false, "precondition: #experiences-section visible");

  navMovies.click();
  await flush();

  assert.equal(moviesSection.hidden, false, "#movies-section visible");
  assert.equal(experiencesSection.hidden, true, "#experiences-section folds when movies opens");
  assert.equal(seriesSection.hidden, true);
  assert.equal(gamesSection.hidden, true);
  assert.equal(booksSection.hidden, true);
  assert.equal(vinylsSection.hidden, true);
  assert.equal(wishlistSection.hidden, true);
  assert.equal(appEmpty.hidden, true, "#app-empty stays hidden with a section open");
  assert.equal(appEmpty.textContent, EMPTY_TEXT, "#app-empty text does not change");
  assert.equal(navMovies.getAttribute("aria-expanded"), "true");
  assert.equal(navExperiences.getAttribute("aria-expanded"), "false");
  assert.equal(rouletteOpen.hidden, true, "«Modo Ruleta» hides when leaving the section");
  assert.equal(calls.mountMovies, 1, "moviesView mounts");
  assert.equal(calls.unmountExperiences, 2, "experiencesView unmounts when switching sections");

  // Close movies: empty state again, experiences still folded.
  navMovies.click();
  await flush();

  assert.equal(moviesSection.hidden, true);
  assert.equal(experiencesSection.hidden, true);
  assert.equal(appEmpty.hidden, false);
  assert.equal(appEmpty.textContent, EMPTY_TEXT);
  assert.equal(navMovies.getAttribute("aria-expanded"), "false");
  assert.equal(navExperiences.getAttribute("aria-expanded"), "false");
  assert.equal(calls.mountExperiences, 2, "experiencesView mounted once per opening");
});

test("AC-E13 · no interaction has emitted console errors or broken imports", () => {
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(consoleWarns, []);
  assert.equal(
    elements.get("experiences-error").textContent,
    "",
    "no «vista no disponible» notice: experiencesView imported cleanly",
  );
});

