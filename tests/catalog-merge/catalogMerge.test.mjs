// T06 · fix-catalog-search-merge — QA suite for AC-CSM-1..AC-CSM-7.
//
// - AC-CSM-6: contract of the pure helper `mergeCatalogWithLibraryItem`
//   in the five domains (REQ-CSM-1, constraints C-1..C-7).
// - AC-CSM-1..AC-CSM-5: source-level assertions over the *View.js files
//   (readFileSync, same pattern as tests/ui/cards-uniformity.test.mjs):
//   the R2a barrier runs before the docId resolution, the merge happens
//   while the card model is built and games `resolveDetailDocId` no
//   longer discriminates by mode.
// - AC-CSM-7: no regression in «Mi biblioteca», scoped per domain.
//
// No network, no Firestore, no DOM: the helpers are pure and the views
// are only read as text.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { mergeCatalogWithLibraryItem as mergeMovies } from "../../js/movies/moviesState.js";
import { mergeCatalogWithLibraryItem as mergeSeries } from "../../js/series/seriesState.js";
import { mergeCatalogWithLibraryItem as mergeGames } from "../../js/games/gamesState.js";
import { mergeCatalogWithLibraryItem as mergeBooks } from "../../js/books/booksState.js";
import {
  mergeCatalogWithLibraryItem as mergeVinyls,
  vinylCatalogIdentifier,
} from "../../js/vinyls/vinylsState.js";

// ---------------------------------------------------------------
// Domain fixtures (REQ-CSM-1 tabla R1a/R1b/R1c).
//
// Every catalog fixture carries fields that COLLIDE with the personal
// ones (status, rating, isFavorite, notes) so C-3 can be verified: the
// library must win in `libraryItem` while the catalog keeps its own
// values untouched (C-4).
// ---------------------------------------------------------------

const DOMAINS = [
  {
    name: "movies",
    merge: mergeMovies,
    catalog: () => ({
      id: 550,
      title: "Fight Club",
      status: "watchlist",
      rating: 3.2,
      isFavorite: false,
      notes: "del catálogo",
      watchCount: 0,
    }),
    entry: () => ({
      docId: "m1",
      status: "completed",
      isFavorite: true,
      rating: 9,
      progress: null,
      notes: "personal",
      watchCount: 3,
    }),
    resolverKey: "550",
    c7: { status: "completed", rating: 9, progress: null },
    expected: {
      docId: "m1",
      status: "completed",
      isFavorite: true,
      rating: 9,
      progress: null,
      notes: "personal",
      watchCount: 3,
    },
    hasWatchCount: true,
  },
  {
    name: "series",
    merge: mergeSeries,
    catalog: () => ({
      tmdbId: 1399,
      name: "Game of Thrones",
      status: "watchlist",
      rating: 8.1,
      isFavorite: true,
      notes: "del catálogo",
    }),
    entry: () => ({
      id: "s1",
      status: "in_progress",
      isFavorite: false,
      rating: 7.5,
      currentEpisode: 4,
      notes: "ep 4",
      watchedEpisodesCount: 40,
    }),
    resolverKey: "1399",
    c7: { status: "in_progress", rating: 7.5, progress: 4 },
    expected: {
      docId: "s1",
      status: "in_progress",
      isFavorite: false,
      rating: 7.5,
      progress: 4,
      notes: "ep 4",
      watchCount: 40,
    },
    hasWatchCount: true,
  },
  {
    name: "games",
    merge: mergeGames,
    catalog: () => ({
      id: 3498,
      title: "Grand Theft Auto V",
      status: "wishlist",
      rating: 4.4,
      isFavorite: false,
      notes: "del catálogo",
    }),
    entry: () => ({
      id: "g1",
      status: "playing",
      isFavorite: true,
      userRating: 6.5,
      playtimeMinutes: 1200,
      userReview: "ok",
    }),
    resolverKey: "3498",
    c7: { status: "playing", rating: 6.5, progress: 1200 },
    expected: {
      docId: "g1",
      status: "playing",
      isFavorite: true,
      rating: 6.5,
      progress: 1200,
      notes: "ok",
    },
    hasWatchCount: false,
  },
  {
    name: "books",
    merge: mergeBooks,
    catalog: () => ({
      isbn13: 9788437604947,
      title: "El nombre del viento",
      status: "reading",
      rating: 4.6,
      isFavorite: false,
      notes: "del catálogo",
    }),
    entry: () => ({
      id: "b1",
      status: "want",
      isFavorite: true,
      userRating: 8,
      currentPage: 120,
      userReview: "nota",
    }),
    resolverKey: "9788437604947",
    c7: { status: "want", rating: 8, progress: 120 },
    expected: {
      docId: "b1",
      status: "want",
      isFavorite: true,
      rating: 8,
      progress: 120,
      notes: "nota",
    },
    hasWatchCount: false,
  },
  {
    name: "vinyls",
    merge: mergeVinyls,
    catalog: () => ({
      artist: "Pink Floyd",
      title: "The Dark Side of the Moon",
      status: "wishlist",
      rating: 3,
      isFavorite: false,
      notes: "del catálogo",
    }),
    entry: () => ({
      id: "v1",
      ownershipStatus: "owned",
      userRating: 4,
      notes: "edición 1977",
      isFavorite: true,
      progress: 55,
    }),
    // `vinyls` resolves by predicate (D-CSM-4): the key is the
    // canonical catalog identifier, computed with the exported helper.
    resolverKey: null,
    c7: { status: "owned", rating: 4, progress: null },
    expected: {
      docId: "v1",
      status: "owned",
      isFavorite: true,
      rating: 4,
      progress: null,
      notes: "edición 1977",
    },
    hasWatchCount: false,
  },
];

function expectedKeyFor(domain, catalog) {
  return domain.resolverKey !== null
    ? domain.resolverKey
    : String(vinylCatalogIdentifier(catalog));
}

// ---------------------------------------------------------------
// AC-CSM-6 — helper contract, parameterized over the 5 domains.
// ---------------------------------------------------------------

for (const domain of DOMAINS) {
  const { name, merge, c7, expected, hasWatchCount } = domain;

  test(`AC-CSM-6 · ${name}: tracked entry -> isTracked true, library wins, verbatim, intact, deterministic`, () => {
    const catalog = domain.catalog();
    const seeded = domain.entry();
    const frozen = structuredClone(catalog);
    const seenKeys = [];
    const seenItems = [];
    const resolver = (key, item) => {
      seenKeys.push(key);
      seenItems.push(item);
      return seeded;
    };

    const merged = merge(catalog, resolver);

    // Entry found: tracked and a full personal projection.
    assert.equal(merged.isTracked, true, `${name} must report isTracked`);
    assert.notEqual(merged.libraryItem, null, `${name} must project the entry`);

    // C-2: the resolver is always invoked with String(externalId).
    assert.equal(seenKeys.length, 1, `${name} resolver called once`);
    assert.equal(typeof seenKeys[0], "string", `${name} resolver key is a string`);
    assert.equal(seenKeys[0], expectedKeyFor(domain, catalog), `${name} String(externalId)`);
    if (name === "vinyls") {
      // vinyls receives the catalog item as second argument (D-CSM-4).
      assert.equal(seenItems[0], catalog, "vinyls resolver gets the catalog item");
    }

    // C-7 + C-3: the seeded personal values propagate byte-equal and
    // win over the colliding catalog fields.
    for (const [field, value] of Object.entries(expected)) {
      assert.equal(merged.libraryItem[field], value, `${name}.libraryItem.${field}`);
    }
    assert.equal(merged.libraryItem.status, c7.status, `${name} status verbatim (C-7)`);
    assert.equal(merged.libraryItem.rating, c7.rating, `${name} rating verbatim (C-7)`);
    assert.equal(merged.libraryItem.progress, c7.progress, `${name} progress verbatim (C-7)`);
    assert.equal(typeof merged.libraryItem.docId, "string", `${name} docId is a string`);
    assert.equal(typeof merged.libraryItem.isFavorite, "boolean", `${name} isFavorite is boolean`);

    if (hasWatchCount) {
      assert.equal(merged.libraryItem.watchCount, expected.watchCount, `${name} watchCount`);
    } else {
      assert.equal(
        "watchCount" in merged.libraryItem,
        false,
        `${name} has no watchCount (movies/series only)`
      );
    }

    // C-4: the catalog is the very same object, deep-equal to the seed.
    assert.equal(merged.catalog, catalog, `${name} returns the catalog reference`);
    assert.deepEqual(catalog, frozen, `${name} catalog not mutated`);

    // C-1: same inputs -> same output.
    const again = merge(catalog, resolver);
    assert.deepEqual(again, merged, `${name} deterministic on repeat`);
  });

  test(`AC-CSM-6 · ${name}: resolver miss -> isTracked false, libraryItem null, catalog intact (C-5)`, () => {
    const catalog = domain.catalog();
    const frozen = structuredClone(catalog);
    const seenKeys = [];

    const merged = merge(catalog, (key) => {
      seenKeys.push(key);
      return undefined;
    });

    assert.equal(merged.isTracked, false, `${name} untracked on miss`);
    assert.equal(merged.libraryItem, null, `${name} libraryItem null on miss`);
    assert.equal(merged.catalog, catalog, `${name} keeps the catalog reference`);
    assert.deepEqual(catalog, frozen, `${name} catalog intact on miss`);
    assert.equal(typeof seenKeys[0], "string", `${name} key normalized even on miss`);
    assert.equal(seenKeys[0], expectedKeyFor(domain, catalog), `${name} String(externalId) on miss`);
  });
}

// ---------------------------------------------------------------
// Per-domain progress semantics (tabla R1c).
// ---------------------------------------------------------------

test("AC-CSM-6 · movies: progress is null and the views live in watchCount", () => {
  const merged = mergeMovies({ id: 550, title: "Fight Club" }, () => ({
    docId: "m1",
    status: "completed",
    watchCount: 3,
  }));

  assert.equal(merged.libraryItem.progress, null);
  assert.equal(merged.libraryItem.watchCount, 3);
});

test("AC-CSM-6 · series: progress is the seeded currentEpisode", () => {
  const merged = mergeSeries({ tmdbId: 1399, name: "GoT" }, () => ({
    id: "s1",
    status: "in_progress",
    currentEpisode: 4,
    watchedEpisodesCount: 40,
  }));

  assert.equal(merged.libraryItem.progress, 4);
  assert.equal(merged.libraryItem.watchCount, 40);
});

test("AC-CSM-6 · games: progress is playtimeMinutes (minutes)", () => {
  const merged = mergeGames({ id: 3498, title: "GTA V" }, () => ({
    id: "g1",
    status: "playing",
    playtimeMinutes: 1200,
    userRating: 6.5,
  }));

  assert.equal(merged.libraryItem.progress, 1200);
  assert.equal(merged.libraryItem.rating, 6.5);
});

test("AC-CSM-6 · books: progress is currentPage", () => {
  const merged = mergeBooks({ isbn13: 9788437604947, title: "Nombre del viento" }, () => ({
    id: "b1",
    status: "want",
    currentPage: 120,
    userRating: 8,
  }));

  assert.equal(merged.libraryItem.progress, 120);
  assert.equal(merged.libraryItem.rating, 8);
});

test("AC-CSM-6 · vinyls: progress is always null, even when the entry has one", () => {
  const catalog = { artist: "Pink Floyd", title: "The Dark Side of the Moon" };
  const merged = mergeVinyls(catalog, () => ({
    id: "v1",
    ownershipStatus: "owned",
    progress: 55,
    userRating: 4,
  }));

  assert.equal(merged.libraryItem.progress, null, "vinyls has no progress concept");
  assert.equal(merged.libraryItem.status, "owned");
  assert.equal(merged.libraryItem.rating, 4);
  assert.equal(merged.libraryItem.docId, "v1");
});

// ---------------------------------------------------------------
// Source-level helpers: read the views as text (no DOM harness).
// ---------------------------------------------------------------

const readSource = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

const SOURCES = {
  movies: readSource("../../js/movies/moviesView.js"),
  series: readSource("../../js/series/seriesView.js"),
  games: readSource("../../js/games/gamesView.js"),
  books: readSource("../../js/books/booksView.js"),
  vinyls: readSource("../../js/vinyls/vinylsView.js"),
};

/**
 * Extracts a top-level function by brace counting (source assertions
 * only: the views are never executed).
 * @param {string} source
 * @param {string} signature e.g. "async function openBookDetail(item, mode, trigger)"
 * @returns {string}
 */
function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `signature not found: ${signature}`);
  const open = source.indexOf("{", start + signature.length);
  assert.notEqual(open, -1, `body not found: ${signature}`);

  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces: ${signature}`);
}

// The views mix quote styles (`"./moviesState.js"` vs `'./gamesState.js'`).
const usesHelper = (src, stateFile) =>
  assert.match(
    src,
    new RegExp(
      `import\\s*\\{[^}]*mergeCatalogWithLibraryItem[^}]*\\}\\s*from\\s*["'][^"']*${stateFile}["']`
    ),
    `must import mergeCatalogWithLibraryItem from ${stateFile}`
  );

// ---------------------------------------------------------------
// AC-CSM-1 — Movies: barrier before the docId, merge at card build.
// ---------------------------------------------------------------

test("AC-CSM-1 · moviesView: R2a barrier before docId resolution and merge at card build", () => {
  const src = SOURCES.movies;
  usesHelper(src, "moviesState\\.js");
  assert.match(src, /const LIBRARY_READY_TIMEOUT_MS = 4000;/, "R2a cap");
  assert.match(
    src,
    /function ensureLibraryIndexReady\(timeoutMs = LIBRARY_READY_TIMEOUT_MS\)/,
    "barrier defined with the shared cap"
  );

  const detail = functionBody(src, "async function openMovieDetailDialog(model)");
  const barrier = detail.indexOf("await ensureLibraryIndexReady()");
  assert.notEqual(barrier, -1, "the detail must await the R2a barrier");
  assert.ok(
    barrier < detail.indexOf("mergeCatalogWithLibraryItem(model?.raw"),
    "the merge runs after the barrier"
  );
  assert.ok(
    barrier < detail.indexOf("loadLibraryDetail(docId"),
    "loadLibraryDetail runs after the barrier"
  );

  // REQ-CSM-3 C-1: the merge happens while the card model is built.
  assert.match(
    src,
    /isCatalog\s*\?\s*mergeCatalogWithLibraryItem\(source, resolveMovieLibraryEntry\)/,
    "buildCardModel fuses catalog + library"
  );

  // REQ-CSM-9: a late snapshot repaints the visible catalog cards.
  const snapshot = functionBody(src, "function onLibraryStatsSnapshot(movies)");
  assert.match(snapshot, /refreshCatalogCardsWithLibrary\(\)/, "late snapshot re-renders cards");
});

// ---------------------------------------------------------------
// AC-CSM-2 — Series: barrier before the library/catalog bifurcation.
// ---------------------------------------------------------------

test("AC-CSM-2 · seriesView: barrier awaits before the detail bifurcation", () => {
  const src = SOURCES.series;
  usesHelper(src, "seriesState\\.js");
  assert.match(src, /const LIBRARY_READY_TIMEOUT_MS = 4000;/, "R2a cap");
  assert.match(
    src,
    /function ensureLibraryIndexReady\(timeoutMs = LIBRARY_READY_TIMEOUT_MS\)/,
    "barrier defined with the shared cap"
  );

  const detail = functionBody(src, "async function openSeriesDetailDialog(model)");
  const barrier = detail.indexOf("await ensureLibraryIndexReady()");
  assert.notEqual(barrier, -1, "the detail must await the R2a barrier");
  assert.ok(
    barrier < detail.indexOf("resolveSeriesLibraryEntry("),
    "the index is read only after the barrier"
  );
  assert.ok(
    barrier < detail.indexOf("loadCatalogDetail("),
    "the catalog fallback runs after the barrier"
  );
  assert.ok(
    barrier < detail.lastIndexOf("loadLibraryDetail(libraryDocId"),
    "the library branch is chosen after the barrier"
  );

  assert.match(
    src,
    /context === "catalog"\s*\?\s*mergeCatalogWithLibraryItem\(source, resolveSeriesLibraryEntry\)/,
    "buildCardModel fuses catalog + library"
  );

  // REQ-CSM-9: a late snapshot repaints the visible catalog cards.
  const snapshot = functionBody(src, "function onLibraryStatsSnapshot(series)");
  assert.match(snapshot, /refreshCatalogCards\(\)/, "late snapshot re-renders cards");
});

// ---------------------------------------------------------------
// AC-CSM-3 — Games: `tracked` consulted in catalog mode.
// ---------------------------------------------------------------

test("AC-CSM-3 · gamesView: resolveDetailDocId consults tracked without mode discrimination", () => {
  const src = SOURCES.games;
  usesHelper(src, "gamesState\\.js");
  assert.match(src, /const LIBRARY_READY_TIMEOUT_MS = 4000;/, "R2a cap");
  assert.match(
    src,
    /async function ensureLibraryIndexReady\(timeoutMs = LIBRARY_READY_TIMEOUT_MS\)/,
    "barrier defined with the shared cap"
  );

  const resolver = functionBody(src, "function resolveDetailDocId(doc, mode)");
  assert.match(resolver, /tracked\.get\(String\(/, "the in-memory index is the source of truth");
  assert.doesNotMatch(
    resolver,
    /mode === 'catalog'/,
    "the tracked lookup must not be gated by mode"
  );
  assert.match(resolver, /mode === 'library'/, "library keeps its direct docId path");

  const detail = functionBody(src, "async function openGameDetail(doc, mode, trigger)");
  assert.match(
    detail,
    /if \(mode !== 'library'\) \{\s*await ensureLibraryIndexReady\(\);\s*\}/,
    "catalog detail waits on the barrier"
  );
  const barrier = detail.indexOf("await ensureLibraryIndexReady()");
  const resolved = detail.indexOf("resolveDetailDocId(doc, mode)");
  assert.ok(resolved > barrier, "the docId is resolved after the barrier");

  // REQ-CSM-3 C-1: the merge happens while the card is built.
  assert.match(
    src,
    /mode === 'catalog'\s*\?\s*mergeCatalogWithLibraryItem\(doc, resolveTrackedEntry\)/,
    "createGameCard fuses catalog + library"
  );
});

// ---------------------------------------------------------------
// AC-CSM-4 — Books: catalog badge + guaranteed snapshot barrier.
// ---------------------------------------------------------------

test("AC-CSM-4 · booksView: badge in catalog mode and snapshot barrier before the duplicate", () => {
  const src = SOURCES.books;
  usesHelper(src, "booksState\\.js");
  assert.match(src, /const LIBRARY_READY_TIMEOUT_MS = 4000;/, "R2a cap");
  assert.match(src, /async function ensureLibrarySnapshot\(/, "reused barrier");

  const card = functionBody(src, "function buildBookCardModel(item, mode)");
  assert.match(card, /mergeCatalogWithLibraryItem\(catalog, resolver\)/, "model fuses both sources");
  assert.match(
    card,
    /libraryItem && typeof libraryItem\.status === "string"/,
    "the badge comes from the library in every mode"
  );

  const detail = functionBody(src, "async function openBookDetail(item, mode, trigger)");
  const guard = detail.indexOf('if (!libraryMode && docId === "")');
  const barrier = detail.indexOf("await awaitLibrarySnapshot()");
  assert.notEqual(guard, -1, "library mode is guarded");
  assert.notEqual(barrier, -1, "the detail awaits the snapshot barrier");
  assert.ok(guard < barrier, "the library path never waits (AC-CSM-7)");
  assert.ok(
    detail.indexOf("findDuplicateBook(snapshot, source)") > barrier,
    "the duplicate is resolved after the snapshot"
  );
});

// ---------------------------------------------------------------
// AC-CSM-5 — Vinyls: fusion + detail from search.
// ---------------------------------------------------------------

test("AC-CSM-5 · vinylsView: catalog card fusion and barrier before docId resolution", () => {
  const src = SOURCES.vinyls;
  usesHelper(src, "vinylsState\\.js");
  assert.match(src, /const LIBRARY_READY_TIMEOUT_MS = 4000;/, "R2a cap");
  assert.match(src, /async function ensureLibrarySnapshot\(/, "reused barrier");

  const mergeFn = functionBody(src, "function mergeCatalogPersonalData(candidate)");
  assert.match(mergeFn, /mergeCatalogWithLibraryItem\(candidate/, "card model fuses both sources");
  assert.match(
    src,
    /mode === "catalog"\s*\?\s*mergeCatalogPersonalData\(source\)/,
    "the fusion runs only for catalog cards"
  );

  const catalogDetail = functionBody(src, "async function openVinylDetailFromCatalog(source, trigger)");
  const barrier = catalogDetail.indexOf("await ensureLibrarySnapshot()");
  assert.notEqual(barrier, -1, "the catalog detail awaits the barrier");
  assert.ok(
    catalogDetail.indexOf("resolveLibraryDocId(source)") > barrier,
    "the docId is resolved after the barrier"
  );
});

// ---------------------------------------------------------------
// AC-CSM-7 — No regression in «Mi biblioteca» (scoped per domain).
// ---------------------------------------------------------------

test("AC-CSM-7 · movies: the library docId ignores the barrier and the merge", () => {
  const detail = functionBody(SOURCES.movies, "async function openMovieDetailDialog(model)");

  // The library branch resolves the docId directly (same as before).
  // NOTE: `knownDocId` above uses the same `context === "library"`
  // guard, so the docId TERNARY is matched explicitly.
  const libraryBranch = detail.match(
    /model\?\.context === "library"\s*\?\s*([^:]*?)\s*:/
  );
  assert.ok(libraryBranch, "the library ternary branch exists");
  const docIdBranch = detail.match(
    /model\?\.context === "library"\s*\?\s*(resolveDetailDocId\(model\))\s*:/
  );
  assert.ok(
    docIdBranch,
    "the library docId comes from resolveDetailDocId, never from indexReady or the merge"
  );
  assert.equal(docIdBranch[1], "resolveDetailDocId(model)");
  assert.doesNotMatch(
    libraryBranch[1],
    /indexReady|mergeCatalogWithLibraryItem/,
    "no library branch consults the barrier or the merge"
  );

  // The merge only runs for catalog cards.
  assert.match(
    detail,
    /model\?\.context === "catalog"\s*\?\s*mergeCatalogWithLibraryItem\(model\?\.raw/,
    "merge gated by catalog context"
  );
});

test("AC-CSM-7 · series: the library path returns before the barrier", () => {
  const detail = functionBody(SOURCES.series, "async function openSeriesDetailDialog(model)");
  const early = detail.search(
    /if \(docId\) \{\s*await loadLibraryDetail\(docId, false\);\s*return;\s*\}/
  );
  const barrier = detail.indexOf("await ensureLibraryIndexReady()");

  assert.notEqual(early, -1, "known docId short-circuits the detail");
  assert.ok(early < barrier, "the library path never awaits the barrier");
});

test("AC-CSM-7 · games: the barrier and the merge are skipped in library mode", () => {
  const src = SOURCES.games;
  const detail = functionBody(src, "async function openGameDetail(doc, mode, trigger)");
  assert.match(
    detail,
    /if \(mode !== 'library'\) \{\s*await ensureLibraryIndexReady\(\);\s*\}/,
    "library mode never waits"
  );

  // Library cards build no merge: same values as before the change.
  assert.match(
    src,
    /mode === 'catalog'\s*\?\s*mergeCatalogWithLibraryItem\(doc, resolveTrackedEntry\)\s*:\s*null/,
    "the library card path builds no merge"
  );
});

test("AC-CSM-7 · books: library detail never waits and the library card keeps its own values", () => {
  const src = SOURCES.books;

  const detail = functionBody(src, "async function openBookDetail(item, mode, trigger)");
  const guard = detail.indexOf('if (!libraryMode && docId === "")');
  const barrier = detail.indexOf("await awaitLibrarySnapshot()");
  assert.notEqual(guard, -1, "library mode guard present");
  assert.notEqual(barrier, -1, "barrier present for the catalog path");
  assert.ok(guard < barrier, "library mode never awaits the barrier");

  // The helper runs in the library card path too, but through a
  // MODE-DEPENDENT resolver: in library mode the card IS the document,
  // so the rendered values are the ones rendered before the change.
  const card = functionBody(src, "function buildBookCardModel(item, mode)");
  assert.match(card, /const libraryMode = mode === "library";/, "mode flag kept");
  assert.match(
    card,
    /createLibraryEntryResolver\(catalog, mode\)/,
    "the resolver is mode-dependent"
  );
  assert.match(card, /!libraryMode && userRating !== null/, "library rating rendering unchanged");
});

test("AC-CSM-7 · vinyls: the collection path returns before the barrier", () => {
  const open = functionBody(SOURCES.vinyls, "function openVinylDetail(item, trigger)");
  const early = open.indexOf('if (knownDocId !== "")');
  const toCatalog = open.indexOf("void openVinylDetailFromCatalog(source, trigger || null);");

  assert.notEqual(early, -1, "known docId short-circuit present");
  assert.ok(early < toCatalog, "the collection path never reaches the barrier");
});

// ---------------------------------------------------------------
// Cross-cutting: search never blocks (REQ-CSM-3 C-2) and the barrier
// implementations are pure waits with the shared cap (R2a, C-1).
// ---------------------------------------------------------------

test("REQ-CSM-3 C-2 · card construction never awaits any library barrier", () => {
  const builders = [
    ["movies", functionBody(SOURCES.movies, "function buildCardModel(movie, context, gridKey = \"\")")],
    ["series", functionBody(SOURCES.series, "function buildCardModel(series, context, gridKey = \"\")")],
    ["games", functionBody(SOURCES.games, "function createGameCard(doc, mode)")],
    ["books", functionBody(SOURCES.books, "function buildBookCardModel(item, mode)")],
    ["vinyls", functionBody(SOURCES.vinyls, "function mergeCatalogPersonalData(candidate)")],
  ];

  for (const [name, body] of builders) {
    assert.doesNotMatch(
      body,
      /ensureLibraryIndexReady|ensureLibrarySnapshot|await\s+ensureLibrary/,
      `${name} card build must not wait for the barrier`
    );
    assert.match(body, /mergeCatalogWithLibraryItem\(/, `${name} card build must fuse`);
  }
});

test("R2a · every view caps the wait with LIBRARY_READY_TIMEOUT_MS and waits without I/O", () => {
  const barriers = [
    ["movies", functionBody(SOURCES.movies, "function ensureLibraryIndexReady(timeoutMs = LIBRARY_READY_TIMEOUT_MS)")],
    ["series", functionBody(SOURCES.series, "function ensureLibraryIndexReady(timeoutMs = LIBRARY_READY_TIMEOUT_MS)")],
    ["games", functionBody(SOURCES.games, "async function ensureLibraryIndexReady(timeoutMs = LIBRARY_READY_TIMEOUT_MS)")],
    ["books", functionBody(SOURCES.books, "async function ensureLibrarySnapshot()")],
    ["vinyls", functionBody(SOURCES.vinyls, "async function ensureLibrarySnapshot()")],
  ];

  for (const [name, body] of barriers) {
    assert.match(
      body,
      /LIBRARY_READY_TIMEOUT_MS/,
      `${name} barrier is bounded by LIBRARY_READY_TIMEOUT_MS`
    );
    assert.doesNotMatch(
      body,
      /\bfetch\s*\(|XMLHttpRequest|\baxios\b/,
      `${name} barrier performs no network I/O`
    );
  }

  for (const name of Object.keys(SOURCES)) {
    assert.match(SOURCES[name], /const LIBRARY_READY_TIMEOUT_MS = 4000;/, `${name} cap = 4000`);
  }
});

// ---------------------------------------------------------------
// Hygiene: this file itself must be UTF-8 without BOM (AC-U13
// pattern).
// ---------------------------------------------------------------

test("T06 · catalogMerge.test.mjs is UTF-8 without BOM", () => {
  const raw = readFileSync(new URL("./catalogMerge.test.mjs", import.meta.url));
  assert.notDeepEqual(
    [...raw.subarray(0, 3)],
    [0xef, 0xbb, 0xbf],
    "the suite file must not start with a BOM"
  );
  assert.equal(raw.includes(0x00), false, "the suite file must be plain UTF-8 text");
});
