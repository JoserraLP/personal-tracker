// =============================================================
// Wishlist catalog search adapter suite (REQ-W11, AC-W06, Q-W01,
// ALG-W04, D-W04, D-W06) for `js/wishlist/wishlistSearch.js`.
//
// The three library clients are replaced with doubles via
// `mock.module` (flag `--experimental-test-module-mocks`, pattern of
// `tests/wishlist/helpers.mjs`), plus a `fetch` registry proving that
// the adapter never performs a request of its own:
//   - a query shorter than 2 characters resolves to `[]` with zero
//     client calls and zero fetch calls (ALG-W04, D-W04);
//   - the three searches run in parallel (`Promise.allSettled`) and
//     every library result is aggregated in library order;
//   - a rejected library is dropped silently and never breaks the
//     others, with no `console.error` (AC-W06);
//   - suggestions are mapped with `library`, `externalId`, `title`,
//     `subtitle`, `coverUrl` and `catalogUrl` per library;
//   - `searchGames` is preferred and `searchRawgGames` is the Q-W01
//     fallback when `searchGames` is absent (restore + re-mock).
//
// English identifiers; user-visible labels stay Spanish in the source.
// =============================================================

import assert from "node:assert/strict";
import test, { mock } from "node:test";

// -------------------------------------------------------------
// Mock installation and module under test
// -------------------------------------------------------------

const VINYL_CLIENT_URL = new URL(
  "../../js/vinyls/vinylsApiClient.js",
  import.meta.url
).href;
const GAMES_CLIENT_URL = new URL(
  "../../js/games/gamesApiClient.js",
  import.meta.url
).href;
const BOOKS_CLIENT_URL = new URL(
  "../../js/books/booksApiClient.js",
  import.meta.url
).href;

/** Every argument list received by each client entry point. */
const calls = { vinyls: [], games: [], rawg: [], books: [] };

/** Per-test behavior of each double. */
const handlers = {
  vinyls: async () => [],
  games: async () => ({ page: 1, totalPages: 1, results: [] }),
  rawg: async () => ({ page: 1, totalPages: 1, results: [] }),
  books: async () => [],
};

/** Every `fetch` invocation: the adapter must never emit one. */
const fetchCalls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = (...args) => {
  fetchCalls.push(args);
  return Promise.reject(new Error("network disabled in tests"));
};

mock.module(VINYL_CLIENT_URL, {
  namedExports: {
    searchVinyls: (...args) => {
      calls.vinyls.push(args);
      return handlers.vinyls(...args);
    },
  },
});

/** Context of the current games mock (restored before re-mocking). */
let gamesContext = mock.module(GAMES_CLIENT_URL, {
  namedExports: {
    searchGames: (...args) => {
      calls.games.push(args);
      return handlers.games(...args);
    },
    searchRawgGames: (...args) => {
      calls.rawg.push(args);
      return handlers.rawg(...args);
    },
  },
});

mock.module(BOOKS_CLIENT_URL, {
  namedExports: {
    searchBooks: (...args) => {
      calls.books.push(args);
      return handlers.books(...args);
    },
  },
});

const { searchWishlistCatalogs } = await import(
  "../../js/wishlist/wishlistSearch.js"
);

/** Clears every registry and restores the default handlers. */
function resetRegistry() {
  calls.vinyls.length = 0;
  calls.games.length = 0;
  calls.rawg.length = 0;
  calls.books.length = 0;
  fetchCalls.length = 0;
  handlers.vinyls = async () => [];
  handlers.games = async () => ({ page: 1, totalPages: 1, results: [] });
  handlers.rawg = async () => ({ page: 1, totalPages: 1, results: [] });
  handlers.books = async () => [];
}

/** Total number of client entry-point invocations. */
function clientCallCount() {
  return (
    calls.vinyls.length +
    calls.games.length +
    calls.rawg.length +
    calls.books.length
  );
}

test.after(() => {
  globalThis.fetch = originalFetch;
});

// -------------------------------------------------------------
// ALG-W04 / D-W04 — queries shorter than 2 characters
// -------------------------------------------------------------

test("ALG-W04 · queries shorter than 2 characters return [] with zero client and fetch calls", async () => {
  for (const query of ["", "a", "  a  "]) {
    resetRegistry();

    const result = await searchWishlistCatalogs(query);

    assert.deepEqual(result, [], `query ${JSON.stringify(query)}`);
    assert.equal(clientCallCount(), 0, "no client may be touched");
    assert.equal(fetchCalls.length, 0, "no request may reach fetch");
  }
});

// -------------------------------------------------------------
// ALG-W04 — parallel aggregation across the three libraries
// -------------------------------------------------------------

test("ALG-W04 · the three catalogs are searched in parallel and every result is aggregated in library order", async () => {
  resetRegistry();

  // Each double waits until all three have been entered: a sequential
  // implementation would deadlock here and fail the test.
  let arrived = 0;
  let release;
  let fail;
  const gate = new Promise((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  const timeout = setTimeout(
    () => fail(new Error("the three searches did not run in parallel")),
    1000
  );
  const enter = async () => {
    arrived += 1;
    if (arrived === 3) {
      clearTimeout(timeout);
      release();
    }
    await gate;
  };

  handlers.vinyls = async () => {
    await enter();
    return [{ title: "Kind of Blue", artist: "Miles Davis", mbid: "mb-1" }];
  };
  handlers.games = async () => {
    await enter();
    return { page: 1, totalPages: 1, results: [{ id: 42, title: "Hades" }] };
  };
  handlers.books = async () => {
    await enter();
    return [{ title: "Dune", openLibraryKey: "OL1", authors: ["Frank Herbert"] }];
  };

  const result = await searchWishlistCatalogs("  dune  ");

  assert.deepEqual(
    result.map((suggestion) => suggestion.library),
    ["vinyls", "games", "books"],
    "results keep the fixed library order"
  );
  assert.equal(result.length, 3);
  assert.deepEqual(calls.vinyls, [["dune"]], "query is trimmed once");
  assert.deepEqual(calls.games, [["dune"]]);
  assert.deepEqual(calls.books, [["dune"]]);
  assert.equal(fetchCalls.length, 0, "the adapter never fetches itself");
});

// -------------------------------------------------------------
// AC-W06 — degradation when one library rejects
// -------------------------------------------------------------

test("AC-W06 · a rejected books client keeps vinyls and games results with no breaking console.error", async () => {
  resetRegistry();
  handlers.vinyls = async () => [
    { title: "Kind of Blue", artist: "Miles Davis", mbid: "mb-1" },
  ];
  handlers.games = async () => ({
    page: 1,
    totalPages: 1,
    results: [{ id: 42, title: "Hades" }],
  });
  handlers.books = async () => {
    throw new Error("network down");
  };

  const consoleErrors = [];
  const originalError = console.error;
  console.error = (...args) => {
    consoleErrors.push(args.map(String).join(" "));
  };

  let result;
  try {
    result = await searchWishlistCatalogs("dune");
  } finally {
    console.error = originalError;
  }

  assert.deepEqual(
    result.map((suggestion) => suggestion.library),
    ["vinyls", "games"],
    "the rejected library is dropped, the others are kept"
  );
  assert.equal(result.length, 2);
  assert.deepEqual(consoleErrors, [], "no breaking error reaches the console");
  assert.equal(fetchCalls.length, 0);
});

// -------------------------------------------------------------
// ALG-W04 — suggestion mapping including catalogUrl
// -------------------------------------------------------------

test("ALG-W04 · suggestions map every library field including catalogUrl", async () => {
  resetRegistry();
  handlers.vinyls = async () => [
    {
      mbid: "mbid-1",
      discogsReleaseId: "ignored-when-mbid-exists",
      title: "  Kind of Blue  ",
      artist: "Miles Davis",
      coverUrl: "https://img.test/vinyl.jpg",
      catalogUrl: "https://musicbrainz.org/release/mbid-1",
    },
    {
      discogsReleaseId: 998877,
      title: "Blue Train",
      artist: "John Coltrane",
    },
  ];
  handlers.games = async () => ({
    page: 1,
    totalPages: 1,
    results: [
      {
        id: 42,
        title: "Hades",
        platformNames: ["PC", "Switch", "PC"],
        coverUrl: "https://img.test/game.jpg",
        rawgUrl: "https://rawg.io/games/42",
      },
    ],
  });
  handlers.books = async () => [
    {
      openLibraryKey: "OL123",
      googleBooksId: "gb-ignored",
      title: "Dune",
      authors: ["Frank Herbert", "Brian Herbert", "Brian Herbert"],
      coverUrl: "https://img.test/book.jpg",
      catalogUrl: "https://openlibrary.org/works/OL123",
    },
    {
      googleBooksId: "gb-9",
      title: " ",
      authors: ["Nobody"],
    },
  ];

  const result = await searchWishlistCatalogs("dune");

  assert.deepEqual(result, [
    {
      library: "vinyls",
      externalId: "mbid-1",
      title: "Kind of Blue",
      subtitle: "Miles Davis",
      coverUrl: "https://img.test/vinyl.jpg",
      catalogUrl: "https://musicbrainz.org/release/mbid-1",
    },
    {
      library: "vinyls",
      externalId: "998877",
      title: "Blue Train",
      subtitle: "John Coltrane",
      coverUrl: null,
      catalogUrl: null,
    },
    {
      library: "games",
      externalId: "42",
      title: "Hades",
      subtitle: "PC, Switch",
      coverUrl: "https://img.test/game.jpg",
      catalogUrl: "https://rawg.io/games/42",
    },
    {
      library: "books",
      externalId: "OL123",
      title: "Dune",
      subtitle: "Frank Herbert, Brian Herbert",
      coverUrl: "https://img.test/book.jpg",
      catalogUrl: "https://openlibrary.org/works/OL123",
    },
  ]);
});

// -------------------------------------------------------------
// Q-W01 — signature adaptation: searchGames preferred
// -------------------------------------------------------------

test("Q-W01 · searchGames receives the query alone and searchRawgGames stays unused when present", async () => {
  resetRegistry();

  const result = await searchWishlistCatalogs("hades");

  assert.deepEqual(calls.games, [["hades"]], "signature adapted to (query)");
  assert.equal(calls.rawg.length, 0, "searchGames is preferred");
  assert.equal(result.length, 0, "empty payloads map to no suggestions");
});

// -------------------------------------------------------------
// Q-W01 — fallback to searchRawgGames when searchGames is absent
// -------------------------------------------------------------

test("Q-W01 · searchRawgGames is used when searchGames is absent from the client", async () => {
  // The games URL is already mocked with `searchGames`; restore it and
  // re-mock the same URL exposing only `searchRawgGames`, then load a
  // fresh copy of the adapter (cache-busted specifier) so it links
  // against the new mock.
  resetRegistry();
  handlers.rawg = async () => ({
    page: 1,
    totalPages: 1,
    results: [{ id: 7, title: "Zelda", rawgUrl: "https://rawg.io/games/7" }],
  });

  gamesContext.restore();
  gamesContext = mock.module(GAMES_CLIENT_URL, {
    namedExports: {
      searchRawgGames: (...args) => {
        calls.rawg.push(args);
        return handlers.rawg(...args);
      },
    },
  });

  try {
    const freshAdapter = await import(
      "../../js/wishlist/wishlistSearch.js?fallback=1"
    );
    const result = await freshAdapter.searchWishlistCatalogs("zelda");

    assert.equal(calls.games.length, 0, "searchGames does not exist");
    assert.deepEqual(calls.rawg, [["zelda"]], "fallback receives the query");
    assert.deepEqual(result, [
      {
        library: "games",
        externalId: "7",
        title: "Zelda",
        subtitle: "",
        coverUrl: null,
        catalogUrl: "https://rawg.io/games/7",
      },
    ]);
  } finally {
    // Leave the original games mock (`searchGames` preferred) active.
    gamesContext.restore();
    gamesContext = mock.module(GAMES_CLIENT_URL, {
      namedExports: {
        searchGames: (...args) => {
          calls.games.push(args);
          return handlers.games(...args);
        },
        searchRawgGames: (...args) => {
          calls.rawg.push(args);
          return handlers.rawg(...args);
        },
      },
    });
  }
});
