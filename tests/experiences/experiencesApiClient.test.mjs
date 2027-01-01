// =============================================================
// T-E16 (issue #228) — Suite for `js/experiences/experiencesApiClient.js`
// (contract 4.4 of openspec/changes/experiences/specs-delta.md).
//
// REQ-E11: automated tests in `tests/experiences/*.test.mjs` runnable with
//          `node --test --experimental-test-module-mocks`.
// AC-E04: searchCities maps Open-Meteo results (uppercase country_code,
//         non-numeric lat/lon discarded, at most 6 suggestions); queries
//         shorter than 2 chars never touch the network; any rejection,
//         HTTP error or the 8 s timeout raises the typed
//         GEOCODING_UNAVAILABLE error that drives the manual fallback.
// DZ-T9 / AC-E05 (migrated from the old T-EFX contract to the Deezer
//         proxy contract, REQ-PROV-01..03): searchArtists returns the
//         discriminated ArtistSearchResult — a valid 200 payload
//         resolves `{ok:true, kind:"success"}` with the records
//         normalized (entries without a numeric `id` or without a
//         non-empty `name` discarded), a dead proxy resolves
//         `{ok:false, kind:"not_available"}`, an HTTP 503 resolves
//         `{ok:false, kind:"http_error"}` with a non-empty `message` and
//         a `console.warn`, and a query shorter than 2 chars resolves
//         `{ok:true, kind:"success", artists:[]}` without any request;
//         buildManualArtist returns `source: "manual"` with a null id.
// Q-E01: the artist URL is built from `PROXY_URL` of js/config.js as
//         `{PROXY_URL}/deezer/search/artist` and never reaches
//         api.deezer.com directly.
// Q-E03: no real network and no real timers — `globalThis.fetch` is a
//         stub saved/restored around the suite that THROWS on any URL
//         which is neither the geocoding route nor the proxy Deezer
//         route (AC-TEST-01-a), the AbortSignal is captured from the
//         fetch init and the timeout runs on `t.mock.timers`.
// =============================================================

import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { PROXY_URL } from "../../js/config.js";

/** Pristine `fetch` captured once so restore never chains mocks (Q-E03). */
const originalFetch = globalThis.fetch;
const installedFetches = [];

/**
 * Only the geocoding route and the Proxy Worker Deezer route are
 * allowed: any other URL makes the stub throw, so a real network call
 * can never happen silently (AC-TEST-01-a).
 * @param {string} url
 */
function assertStubbedUrl(url) {
  const allowed =
    url.startsWith("https://geocoding-api.open-meteo.com/v1/search?") ||
    url.startsWith(`${PROXY_URL.trim()}/deezer/search/artist?`);
  if (allowed) return;
  throw new Error(`AC-TEST-01-a · fetch called with an unstubbed URL: ${url}`);
}

/**
 * Replaces `globalThis.fetch` with a stub recording `{ url, init }`.
 * `payload` may be a body, a full response (`{ ok, status, json }`) or a
 * function receiving `(url, entry)` that returns/throws. Unstubbed URLs
 * throw instead of reaching the network (AC-TEST-01-a). The returned
 * array carries `restore()`; every install is tracked so `test.after`
 * puts the pristine `fetch` back (no leaked mocks, no real network).
 *
 * @param {unknown} payload
 */
function installFetch(payload) {
  const calls = [];

  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init };
    calls.push(entry);
    assertStubbedUrl(entry.url);

    const body =
      typeof payload === "function" ? await payload(entry.url, entry) : payload;

    if (body && typeof body === "object" && "ok" in body && "status" in body) {
      return body;
    }

    return { ok: true, status: 200, json: async () => body };
  };

  calls.restore = () => {
    globalThis.fetch = originalFetch;
  };
  installedFetches.push(calls);
  return calls;
}

const client = await import("../../js/experiences/experiencesApiClient.js");

test.after(() => {
  mock.restoreAll();
  for (const calls of installedFetches) calls.restore();
});

/** Asserts the typed GEOCODING_UNAVAILABLE error of the manual fallback. */
async function assertGeoUnavailable(promise) {
  await assert.rejects(promise, (error) => {
    assert.ok(
      error instanceof client.ExperiencesApiError,
      `expected ExperiencesApiError, got ${error}`
    );
    assert.equal(error.name, "ExperiencesApiError");
    assert.equal(error.code, client.GEOCODING_UNAVAILABLE);
    assert.equal(error.code, "GEOCODING_UNAVAILABLE");
    assert.equal(client.isGeocodingUnavailable(error), true);
    return true;
  });
}

// -------------------------------------------------------------
// AC-E04 — Open-Meteo mapping, uppercase country_code, cap at 6
// -------------------------------------------------------------

test("REQ-E11 · AC-E04 · searchCities maps Open-Meteo results with uppercase country_code and caps at 6", async () => {
  const calls = installFetch({
    results: [
      {
        id: 3128760,
        name: "Barcelona",
        latitude: 41.3888,
        longitude: 2.159,
        country: "Spain",
        country_code: "es",
        admin1: "Catalonia",
      },
      {
        id: 3128761,
        name: "Barceloneta",
        latitude: "n/a",
        longitude: null,
        country: "Spain",
        country_code: "ES",
      },
      {
        name: "Barcelos",
        latitude: 41.5,
        longitude: -8.4,
        country: "Portugal",
        country_code: "pt",
      },
      ...Array.from({ length: 6 }, (_, index) => ({
        id: 1000 + index,
        name: `Extra City ${index}`,
        latitude: 10 + index,
        longitude: 20 + index,
        country: "Nowhere",
        country_code: "xx",
      })),
    ],
  });

  const suggestions = await client.searchCities("Barcel");

  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin, "https://geocoding-api.open-meteo.com");
  assert.equal(url.pathname, "/v1/search");
  assert.equal(url.searchParams.get("name"), "Barcel");
  assert.equal(url.searchParams.get("count"), "6");
  assert.equal(url.searchParams.get("language"), "es");
  assert.equal(url.searchParams.get("format"), "json");
  assert.equal(calls[0].init.method, "GET");

  assert.equal(suggestions.length, 6, "at most 6 suggestions (AC-E04)");
  assert.deepEqual(suggestions[0], {
    id: 3128760,
    name: "Barcelona",
    country: "Spain",
    countryCode: "ES",
    lat: 41.3888,
    lon: 2.159,
    admin1: "Catalonia",
  });
  assert.deepEqual(suggestions[1], {
    id: 3128761,
    name: "Barceloneta",
    country: "Spain",
    countryCode: "ES",
    lat: null,
    lon: null,
    admin1: null,
  });
  assert.deepEqual(suggestions[2], {
    id: "Barcelos",
    name: "Barcelos",
    country: "Portugal",
    countryCode: "PT",
    lat: 41.5,
    lon: -8.4,
    admin1: null,
  });
  assert.equal(suggestions[5].name, "Extra City 2", "results beyond 6 dropped");
});

test("AC-E04 · a city query shorter than 2 chars resolves to [] without any network call", async () => {
  const calls = installFetch({ results: [] });

  assert.deepEqual(await client.searchCities(""), []);
  assert.deepEqual(await client.searchCities("a"), []);
  assert.deepEqual(await client.searchCities("   "), []);
  assert.deepEqual(await client.searchCities(" a "), []);

  assert.equal(calls.length, 0, "short queries must not emit a request");
});

test("AC-E04 · geocoding rejections and HTTP errors raise GEOCODING_UNAVAILABLE for the manual fallback", async () => {
  const networkCalls = installFetch(() => {
    throw new TypeError("fetch failed");
  });
  await assertGeoUnavailable(client.searchCities("Barcelona"));
  assert.equal(networkCalls.length, 1);

  const httpCalls = installFetch({
    ok: false,
    status: 500,
    json: async () => ({}),
  });
  await assertGeoUnavailable(client.searchCities("Barcelona"));
  assert.equal(httpCalls.length, 1);

  const parseCalls = installFetch({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  });
  await assertGeoUnavailable(client.searchCities("Barcelona"));
  assert.equal(parseCalls.length, 1);

  assert.equal(client.isGeocodingUnavailable(new Error("boom")), false);
});

test("AC-E04 · Q-E03 · the 8 s timeout aborts the captured signal and raises GEOCODING_UNAVAILABLE", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const calls = installFetch(
    (url, entry) =>
      new Promise((resolve, reject) => {
        const { signal } = entry.init;
        signal.addEventListener("abort", () => reject(signal.reason));
      })
  );

  const pending = client.searchCities("Barcelona");

  assert.equal(calls.length, 1, "the request is issued before the timeout");
  assert.ok(
    calls[0].init.signal instanceof AbortSignal,
    "the 8 s AbortSignal is captured from the fetch init (Q-E03)"
  );

  t.mock.timers.tick(8000);

  await assertGeoUnavailable(pending);
  assert.equal(calls.length, 1);
});

test("AC-E04 · toTravelData maps a city suggestion directly into travelData", () => {
  const travelData = client.toTravelData(
    {
      id: 3128760,
      name: "Barcelona",
      country: "Spain",
      countryCode: "es",
      lat: 41.3888,
      lon: 2.159,
      admin1: "Catalonia",
    },
    " avión "
  );

  assert.deepEqual(travelData, {
    city: "Barcelona",
    country: "Spain",
    countryCode: "ES",
    lat: 41.3888,
    lon: 2.159,
    transport: "avión",
  });
  assert.deepEqual(Object.keys(travelData).sort(), [
    "city",
    "country",
    "countryCode",
    "lat",
    "lon",
    "transport",
  ]);
});

test("AC-E04 · toTravelData trims transport, maps empty transport to null and discards non-numeric lat/lon", () => {
  const base = {
    name: "Barcelos",
    country: "Portugal",
    countryCode: "PT",
    lat: "n/a",
    lon: Infinity,
  };

  assert.deepEqual(client.toTravelData(base), {
    city: "Barcelos",
    country: "Portugal",
    countryCode: "PT",
    lat: null,
    lon: null,
    transport: null,
  });

  assert.equal(client.toTravelData(base, "   ").transport, null);
  assert.equal(client.toTravelData(base, "").transport, null);
  assert.equal(
    client.toTravelData(base, 42).transport,
    null,
    "non-string transport is discarded"
  );
  assert.equal(client.toTravelData(base, "tren").transport, "tren");

  const numeric = client.toTravelData({ ...base, lat: "41.5", lon: "-8.4" });
  assert.equal(numeric.lat, 41.5, "numeric strings are accepted");
  assert.equal(numeric.lon, -8.4);
  assert.equal(
    client.toTravelData({ ...base, lat: NaN }).lat,
    null,
    "NaN is discarded"
  );

  assert.deepEqual(client.toTravelData(null, "tren"), {
    city: "",
    country: "",
    countryCode: null,
    lat: null,
    lon: null,
    transport: "tren",
  });
});

// -------------------------------------------------------------
// REQ-PROV-01..02 — Deezer artist search through the Proxy Worker
// (migrated from the old T-EFX `{ok, error, message}` contract)
// -------------------------------------------------------------

test("AC-PROV-02-a · searchArtists normalizes a valid Deezer payload, discards invalid records and calls only the proxy route", async () => {
  const calls = installFetch({
    data: [
      { id: 13, name: "Eminem", picture_medium: "u" },
      { id: "x", name: "Sin id numérico" },
      { id: 14, name: "" },
      { id: 15, name: "Bad Bunny", picture_medium: "https://img.test/15.jpg" },
    ],
  });

  const result = await client.searchArtists("Eminem");

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${PROXY_URL.trim()}/deezer/search/artist?q=Eminem&limit=8`,
    "the request goes to the Proxy Worker Deezer route (AC-PROV-01-a)"
  );
  assert.equal(calls[0].url.includes("api.deezer.com"), false);
  assert.equal(calls[0].init.method, "GET");

  // REQ-PROV-02: the success branch is discriminated (`ok`/`kind`) and
  // the records are normalized to NormalizedArtist; the entries without
  // a numeric id or without a non-empty name are discarded.
  assert.equal(result.ok, true, "a successful search resolves ok:true");
  assert.equal(result.kind, "success");
  assert.equal(result.artists.length, 2, "invalid records are discarded");
  assert.deepEqual(result.artists[0], {
    artistId: "13",
    name: "Eminem",
    normalizedName: "eminem",
    imageUrl: "u",
    source: "remote",
  });
  assert.deepEqual(result.artists[1], {
    artistId: "15",
    name: "Bad Bunny",
    normalizedName: "bad bunny",
    imageUrl: "https://img.test/15.jpg",
    source: "remote",
  });
});

test("AC-PROV-02-c · a dead proxy resolves not_available and an HTTP 503 resolves http_error, both logged and never as an empty list", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});

  const rejectionCalls = installFetch(() => {
    throw new TypeError("fetch failed");
  });
  const rejected = await client.searchArtists("Rosalía");
  assert.equal(rejected.ok, false, "a network drop is never an empty list");
  assert.equal(rejected.kind, "not_available");
  assert.ok(
    typeof rejected.message === "string" && rejected.message.length > 0,
    "the failure carries an actionable es-ES message"
  );
  assert.equal(rejectionCalls.length, 1);
  assert.equal(
    rejectionCalls[0].url.startsWith(
      `${PROXY_URL.trim()}/deezer/search/artist?`
    ),
    true
  );

  const httpCalls = installFetch({
    ok: false,
    status: 503,
    json: async () => ({ error: "unavailable" }),
  });
  const failed = await client.searchArtists("Rosalía");
  assert.equal(failed.ok, false);
  assert.equal(failed.kind, "http_error");
  assert.equal(failed.status, 503);
  assert.ok(
    typeof failed.message === "string" && failed.message.length > 0,
    "HTTP failures are never silent (REQ-PROV-02)"
  );
  assert.equal(httpCalls.length, 1);

  assert.ok(
    warn.mock.callCount() >= 1,
    "console.warn is registered on every failure (sin silencios)"
  );
});

test("AC-PROV-03-a · a rate_limited response ends searchArtists with a single HTTP request (no automatic retry)", async (t) => {
  t.mock.method(console, "warn", () => {});

  const calls = installFetch({
    ok: false,
    status: 429,
    headers: { "Retry-After": "7" },
    json: async () => ({ error: { type: "quota" } }),
  });

  const result = await client.searchArtists("Eminem");

  assert.equal(result.ok, false);
  assert.equal(result.kind, "rate_limited");
  assert.equal(result.status, 429);
  assert.equal(result.retryAfterMs, 7000, "Retry-After seconds → ms");
  assert.ok(result.message.length > 0);

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(
    calls.length,
    1,
    "no second HTTP request inside the same cycle (the UI decides the delay)"
  );
});

test("AC-E05 · an artist query shorter than 2 chars resolves to ok:true [] without any request", async () => {
  const calls = installFetch({ data: [] });

  for (const query of ["", "   ", "r"]) {
    const result = await client.searchArtists(query);
    assert.equal(
      result.ok,
      true,
      "a short query is a real empty result, not a failure"
    );
    assert.equal(result.kind, "success");
    assert.deepEqual(result.artists, []);
  }

  assert.equal(calls.length, 0);
});

test("AC-E05 · buildManualArtist returns source manual with a null id", () => {
  assert.deepEqual(client.buildManualArtist("  Rosalía  "), {
    id: null,
    name: "Rosalía",
    source: "manual",
    imageUrl: null,
  });
  assert.deepEqual(client.buildManualArtist(undefined), {
    id: null,
    name: "",
    source: "manual",
    imageUrl: null,
  });
});

// -------------------------------------------------------------
// Q-E01 — the artist route is built from config.PROXY_URL
// -------------------------------------------------------------

test("Q-E01 · the artist URL is built from config.PROXY_URL as {PROXY_URL}/deezer/search/artist", async () => {
  const config = await import("../../js/config.js");
  const calls = installFetch({ data: [] });

  const result = await client.searchArtists("Rosalía");

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${config.PROXY_URL.trim()}/deezer/search/artist?q=Rosal%C3%ADa&limit=8`,
    "the URL comes from js/config.js PROXY_URL (REQ-PROV-01)"
  );
  assert.equal(calls[0].url.includes("api.deezer.com"), false);
  assert.equal(calls[0].url.includes("api.discogs.com"), false);
  assert.equal(result.ok, true);
  assert.equal(result.kind, "success");
  assert.deepEqual(result.artists, []);
});

// -------------------------------------------------------------
// Q-E03 — stubbed globalThis.fetch, captured AbortSignal, no network
// -------------------------------------------------------------

test("Q-E03 · every call goes through the stubbed globalThis.fetch with a captured AbortSignal", async () => {
  const calls = installFetch({ data: [] });

  assert.notEqual(globalThis.fetch, originalFetch, "fetch is stubbed");

  await client.searchCities("Barcelona");
  await client.searchArtists("Rosalía");

  assert.equal(calls.length, 2, "one geocoding call plus one proxy call");
  for (const call of calls) {
    assert.equal(call.init.method, "GET");
    assert.equal(call.init.headers.Accept, "application/json");
    assert.ok(
      call.init.signal instanceof AbortSignal,
      "each request carries its own abort signal"
    );
  }

  assert.match(
    calls[0].url,
    /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?/u
  );
  assert.equal(
    calls[1].url,
    `${PROXY_URL.trim()}/deezer/search/artist?q=Rosal%C3%ADa&limit=8`,
    "Deezer goes through the proxy only, never api.deezer.com"
  );
  assert.equal(calls[1].url.includes("api.deezer.com"), false);
});
