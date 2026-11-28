// =============================================================
// Games API client suite (REQ-G16, NFR-G07).
// Covers AC-G01, AC-G02, AC-G05, AC-G06, AC-G12 and AC-G13:
// NO_API_KEY without network, RAWG URLs with `key` and the 365-day
// `dates` window, GamesApiError mapping, additions 404 → empty list,
// Steam URL helpers and validateSteamId without network.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  assertGamesRejection,
  detailFixture,
  httpError,
  installFetchCounter,
  installFetchMock,
  loadGamesClient,
  pagedResults,
  summaryFixture,
  TEST_API_KEY,
  TEST_STEAM_PROXY,
  VALID_STEAM_ID,
} from "./helpers.mjs";

const NO_KEY_MESSAGE =
  "Falta la clave de la API de RAWG: exploración desactivada.";
const DAY_MS = 24 * 60 * 60 * 1000;

// -------------------------------------------------------------
// AC-G01 — empty RAWG_API_KEY: NO_API_KEY, no network, app usable
// -------------------------------------------------------------

test("AC-G01 · no RAWG key means NO_API_KEY with the exact message and zero requests", async () => {
  const client = await loadGamesClient({ rawgApiKey: "" });
  const { calls } = installFetchCounter();

  assert.equal(client.isRawgConfigured(), false);

  await assertGamesRejection(client.searchGames("Hades"), "NO_API_KEY", NO_KEY_MESSAGE);
  await assertGamesRejection(client.fetchPopular(), "NO_API_KEY", NO_KEY_MESSAGE);
  await assertGamesRejection(client.fetchTopRated(), "NO_API_KEY", NO_KEY_MESSAGE);
  await assertGamesRejection(
    client.fetchRecentReleases(),
    "NO_API_KEY",
    NO_KEY_MESSAGE
  );
  await assertGamesRejection(
    client.fetchRawgGameDetail(3328),
    "NO_API_KEY",
    NO_KEY_MESSAGE
  );
  await assertGamesRejection(
    client.fetchRawgAdditions(3328),
    "NO_API_KEY",
    NO_KEY_MESSAGE
  );

  assert.equal(calls.length, 0, "no request may reach fetch without a key");
});

test("AC-G01 · NO_API_KEY prevails over short queries while helpers keep working", async () => {
  const client = await loadGamesClient({ rawgApiKey: "   " });
  const { calls } = installFetchCounter();

  await assertGamesRejection(client.searchGames("H"), "NO_API_KEY", NO_KEY_MESSAGE);
  assert.equal(calls.length, 0);

  // Manual-entry URL helpers do not depend on the RAWG key.
  assert.equal(
    client.steamHeaderUrl(730),
    "https://cdn.akamai.steamstatic.com/steam/apps/730/header.jpg"
  );
  assert.equal(client.steamStoreUrl(730), "https://store.steampowered.com/app/730/");
});

// -------------------------------------------------------------
// AC-G02 — valid key: search URL and summary fields
// -------------------------------------------------------------

test("AC-G02 · searching «Hades» sends key/search/page to RAWG and maps title, year and scores", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });
  const calls = installFetchMock(
    pagedResults([
      summaryFixture(),
      summaryFixture({
        id: 999,
        name: "Hades II",
        slug: "hades-ii",
        released: null,
        metacritic: null,
        rating: 4.2,
        ratings_count: 321,
      }),
    ])
  );

  assert.equal(client.isRawgConfigured(), true);

  const result = await client.searchGames("Hades");

  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, "https://api.rawg.io/api/games");
  assert.equal(url.searchParams.get("key"), TEST_API_KEY);
  assert.equal(url.searchParams.get("search"), "Hades");
  assert.equal(url.searchParams.get("page"), "1");
  assert.equal(url.searchParams.get("page_size"), "20");
  assert.equal(calls[0].init.method, "GET");

  assert.equal(result.page, 1);
  assert.equal(result.results.length, 2);

  const [first, second] = result.results;
  assert.equal(first.title, "Hades");
  assert.equal(first.releaseYear, 2020);
  assert.equal(first.metacritic, 87);
  assert.equal(first.rating, 4.5);
  // Without Metacritic the RAWG rating is still available for the fallback.
  assert.equal(second.releaseYear, null);
  assert.equal(second.metacritic, null);
  assert.equal(second.rating, 4.2);
});

// -------------------------------------------------------------
// AC-G05 — image/store URLs and RAWG cover source
// -------------------------------------------------------------

test("AC-G05 · Steam header/store helpers build the exact CDN and store URLs", async () => {
  const client = await loadGamesClient();
  const { calls } = installFetchCounter();

  assert.equal(
    client.steamHeaderUrl(730),
    "https://cdn.akamai.steamstatic.com/steam/apps/730/header.jpg"
  );
  assert.equal(client.steamStoreUrl(730), "https://store.steampowered.com/app/730/");
  assert.equal(client.steamHeaderUrl("730"), client.steamHeaderUrl(730));
  assert.equal(client.steamStoreUrl(" 730 "), client.steamStoreUrl(730));

  for (const invalid of [null, undefined, "", "abc", 0, -1, 1.5]) {
    assert.equal(client.steamHeaderUrl(invalid), null, `header ${String(invalid)}`);
    assert.equal(client.steamStoreUrl(invalid), null, `store ${String(invalid)}`);
  }

  assert.equal(calls.length, 0, "URL helpers must not use the network");
});

test("AC-G05 · RAWG summaries keep background_image and null covers stay null", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });
  installFetchMock(
    pagedResults([summaryFixture(), summaryFixture({ id: 2, background_image: null })])
  );

  const result = await client.searchGames("Hades");

  assert.equal(
    result.results[0].coverUrl,
    "https://media.rawg.io/media/games/hades.jpg"
  );
  assert.equal(result.results[1].coverUrl, null);
});

// -------------------------------------------------------------
// AC-G06 — network/401/429/404 map to GamesApiError
// -------------------------------------------------------------

test("AC-G06 · network failure and 429 map to GamesApiError NETWORK/HTTP_429", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });

  installFetchMock(() => {
    throw new TypeError("fetch failed");
  });
  await assertGamesRejection(client.fetchPopular(), "NETWORK");
  assert.equal(client.isRawgConfigured(), true, "session stays operational");

  installFetchMock(httpError(429));
  await assertGamesRejection(
    client.fetchPopular(),
    "HTTP_429",
    "RAWG ha limitado las peticiones (429)."
  );
});

test("AC-G06 · 401, detail 404 and invalid JSON map to HTTP_401/HTTP_404/PARSE", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });

  installFetchMock(httpError(401));
  await assertGamesRejection(
    client.fetchTopRated(),
    "HTTP_401",
    "La clave de RAWG no es válida (401)."
  );

  installFetchMock(httpError(404));
  await assertGamesRejection(client.fetchRawgGameDetail(3328), "HTTP_404");

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  });
  await assertGamesRejection(client.searchGames("Hades"), "PARSE");
});

test("AC-G06 · the client remains usable after a mapped error", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });

  installFetchMock(httpError(429));
  await assertGamesRejection(client.fetchPopular(), "HTTP_429");

  const calls = installFetchMock(pagedResults([summaryFixture()]));
  const result = await client.fetchPopular();

  assert.equal(calls.length, 1);
  assert.equal(result.results.length, 1);
});

// -------------------------------------------------------------
// Additions 404 → empty list (API-G06)
// -------------------------------------------------------------

test("AC-G06 · additions 404 resolves to an empty page instead of throwing", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });
  const calls = installFetchMock(httpError(404));

  const result = await client.fetchRawgAdditions(3328);

  assert.deepEqual(result, { page: 1, totalPages: 0, results: [] });
  assert.equal(calls.length, 1);

  const url = new URL(calls[0].url);
  assert.equal(url.pathname, "/api/games/3328/additions");
  assert.equal(url.searchParams.get("key"), TEST_API_KEY);
  assert.equal(url.searchParams.get("page_size"), "50");
});

test("AC-G06 · additions success is normalized and non-404 errors still propagate", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });

  installFetchMock(
    pagedResults([summaryFixture({ id: 500, name: "Hades: DLC" })], {
      count: 1,
    })
  );
  const result = await client.fetchRawgAdditions(3328);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].title, "Hades: DLC");

  installFetchMock(httpError(429));
  await assertGamesRejection(client.fetchRawgAdditions(3328), "HTTP_429");
});

// -------------------------------------------------------------
// AC-G12 — invalid SteamID64 never reaches the network
// -------------------------------------------------------------

test("AC-G12 · validateSteamId rejects «abc» with STEAM_ID_INVALID and no request", async () => {
  const client = await loadGamesClient({
    rawgApiKey: TEST_API_KEY,
    steamProxyUrl: TEST_STEAM_PROXY,
  });
  const { calls } = installFetchCounter();

  const invalidSteamId = (raw) =>
    assert.throws(
      () => client.validateSteamId(raw),
      (error) => {
        assert.equal(error.name, "GamesApiError");
        assert.equal(error.code, "STEAM_ID_INVALID");
        assert.equal(
          error.message,
          "Introduce un SteamID64 de 17 dígitos (perfil público de Steam)."
        );
        return true;
      }
    );

  invalidSteamId("abc");
  invalidSteamId("1234");
  invalidSteamId(730);
  invalidSteamId(null);

  // fetchOwnedSteamGames validates before building any request.
  await assertGamesRejection(
    client.fetchOwnedSteamGames("abc"),
    "STEAM_ID_INVALID",
    "Introduce un SteamID64 de 17 dígitos (perfil público de Steam)."
  );

  assert.equal(calls.length, 0, "invalid ids must not emit any request");
  assert.equal(client.validateSteamId(`  ${VALID_STEAM_ID}  `), VALID_STEAM_ID);
});

// -------------------------------------------------------------
// AC-G13 — Steam proxy offline: GamesApiError NETWORK, no changes
// -------------------------------------------------------------

test("AC-G13 · offline Steam proxy rejects with NETWORK and the expected request URL", async () => {
  const client = await loadGamesClient({
    rawgApiKey: TEST_API_KEY,
    steamProxyUrl: `${TEST_STEAM_PROXY}/`,
  });
  const { calls, writes } = installFetchCounter();

  await assertGamesRejection(
    client.fetchOwnedSteamGames(VALID_STEAM_ID),
    "NETWORK",
    "No se pudo conectar."
  );

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${TEST_STEAM_PROXY}/owned?steamid=${VALID_STEAM_ID}`
  );
  assert.equal(calls[0].init.method, "GET");
  // AC-G13: the failed sync leaves the library intact (zero writes).
  assert.equal(writes.length, 0, "offline sync must not write any document");
  assert.equal(
    calls.filter((call) => String(call.init.method).toUpperCase() !== "GET")
      .length,
    0
  );
});

// -------------------------------------------------------------
// RAWG list URLs: fixed key and 365-day recent-releases window
// -------------------------------------------------------------

test("AC-G02 · every list request carries the key and the 365-day dates window", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });
  const calls = installFetchMock(pagedResults([]));

  await client.fetchPopular();
  await client.fetchTopRated();
  await client.fetchRecentReleases();

  assert.equal(calls.length, 3);

  for (const call of calls) {
    const url = new URL(call.url);
    assert.equal(url.origin + url.pathname, "https://api.rawg.io/api/games");
    assert.equal(url.searchParams.get("key"), TEST_API_KEY);
    assert.equal(url.searchParams.get("page"), "1");
    assert.equal(url.searchParams.get("page_size"), "20");
  }

  assert.equal(new URL(calls[0].url).searchParams.get("ordering"), "-added");
  assert.equal(new URL(calls[1].url).searchParams.get("ordering"), "-metacritic");
  assert.equal(new URL(calls[2].url).searchParams.get("ordering"), "-released");

  const dates = new URL(calls[2].url).searchParams.get("dates");
  assert.match(dates, /^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/);

  const [from, to] = dates.split(",");
  const windowMs =
    Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  assert.equal(windowMs / DAY_MS, 365, `expected a 365-day window, got ${dates}`);
});

test("AC-G02 · detail URL keeps the key and exposes derived rawgUrl/storeUrl", async () => {
  const client = await loadGamesClient({ rawgApiKey: TEST_API_KEY });
  const calls = installFetchMock(detailFixture());

  const detail = await client.fetchRawgGameDetail(3328);

  const url = new URL(calls[0].url);
  assert.equal(url.pathname, "/api/games/3328");
  assert.equal(url.searchParams.get("key"), TEST_API_KEY);

  assert.equal(detail.rawgUrl, "https://rawg.io/games/hades");
  assert.equal(
    detail.storeUrl,
    "https://store.steampowered.com/app/1145360/"
  );
  assert.equal(detail.avgPlaytimeHours, 12);
});
