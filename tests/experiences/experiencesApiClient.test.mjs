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
// AC-E05 / REQ-EFX-01: searchArtists keeps only `type === "artist"`
//         records deduped by id inside a discriminated result: a dead
//         proxy reports `{ok:false, error:"NETWORK"}` (never an empty
//         list), an unconfigured proxy reports
//         `{ok:false, error:"NOT_CONFIGURED"}` without any request and a
//         query shorter than 2 chars resolves `{ok:true, artists: []}`
//         without any request; buildManualArtist returns
//         `source: "manual"` with a null id.
// Q-E01: the client reuses `discogsBaseUrl()` / `isDiscogsConfigured()`
//         from js/vinyls/vinylsApiClient.js and never reaches
//         api.discogs.com directly.
// Q-E03: no real network and no real timers — `globalThis.fetch` is a
//         stub saved/restored around the suite, the 8 s AbortSignal is
//         captured from the fetch init and the timeout runs on
//         `t.mock.timers`.
//
// The vinyls client is replaced via `mock.module` with a mutable double so
// a single load of the experiences client covers both the configured and
// the unconfigured proxy states (the experiences client imports it with a
// fixed specifier, so it cannot be cache-busted from here).
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach, mock } from "node:test";

/** Pristine `fetch` captured once so restore never chains mocks (Q-E03). */
const originalFetch = globalThis.fetch;
const installedFetches = [];

/**
 * Replaces `globalThis.fetch` with a stub recording `{ url, init }`.
 * `payload` may be a body, a full response (`{ ok, status, json }`) or a
 * function receiving `(url, entry)` that returns/throws. The returned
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

// -------------------------------------------------------------
// Module double: the vinyls signatures reused by the client (Q-E01)
// -------------------------------------------------------------

const VINYLS_MODULE_URL = new URL(
  "../../js/vinyls/vinylsApiClient.js",
  import.meta.url
).href;

const discogsDouble = {
  configured: true,
  baseUrl: "https://proxy.test.example/discogs",
  configuredCalls: 0,
  baseUrlCalls: 0,
};

mock.module(VINYLS_MODULE_URL, {
  namedExports: {
    isDiscogsConfigured: () => {
      discogsDouble.configuredCalls += 1;
      return discogsDouble.configured;
    },
    discogsBaseUrl: () => {
      discogsDouble.baseUrlCalls += 1;
      return discogsDouble.baseUrl;
    },
  },
});

const client = await import("../../js/experiences/experiencesApiClient.js");

beforeEach(() => {
  discogsDouble.configured = true;
  discogsDouble.baseUrl = "https://proxy.test.example/discogs";
  discogsDouble.configuredCalls = 0;
  discogsDouble.baseUrlCalls = 0;
});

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
// AC-E05 — Discogs artist search through the proxy
// -------------------------------------------------------------

test("AC-E05 · searchArtists keeps only type artist results and dedupes by id", async () => {
  const calls = installFetch({
    results: [
      {
        id: 111,
        type: "artist",
        title: "Rosalía",
        thumb: "https://img.test/111.jpg",
      },
      { id: 111, type: "artist", title: "Rosalía duplicate" },
      { id: 222, type: "label", title: "Fake Label" },
      {
        id: 333,
        type: "artist",
        title: "Bad Bunny",
        cover_image: "https://img.test/333.jpg",
      },
      { type: "artist", title: "Missing Id" },
      { id: 444, type: "artist", title: "" },
      { id: 555, type: "release", title: "Album" },
      { id: 666, type: "artist", title: "Named Artist" },
    ],
  });

  // REQ-EFX-01: the success branch is discriminated (`ok: true`) and the
  // items are normalized to `{id, name, thumbUrl}`. The label/release
  // records are dropped, the duplicate id is deduped (first wins) and the
  // id-less artist keeps a stable slug id.
  const result = await client.searchArtists("Rosalía");

  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(
    calls[0].url.startsWith(`${discogsDouble.baseUrl}/database/search`),
    true,
    "the URL is built from discogsBaseUrl() (Q-E01)"
  );
  assert.equal(url.searchParams.get("type"), "artist");
  assert.equal(url.searchParams.get("q"), "Rosalía");
  assert.equal(calls[0].url.includes("api.discogs.com"), false);
  assert.equal(calls[0].init.headers.Authorization, undefined);

  assert.equal(result.ok, true, "a successful search resolves ok:true");
  assert.deepEqual(result.artists, [
    { id: "111", name: "Rosalía", thumbUrl: "https://img.test/111.jpg" },
    { id: "333", name: "Bad Bunny", thumbUrl: "https://img.test/333.jpg" },
    { id: "missing-id", name: "Missing Id", thumbUrl: null },
    { id: "666", name: "Named Artist", thumbUrl: null },
  ]);
});

test("AC-E05 · searchArtists reports a dead proxy as ok:false NETWORK, never as an empty list", async () => {
  const rejectionCalls = installFetch(() => {
    throw new TypeError("fetch failed");
  });
  const rejected = await client.searchArtists("Rosalía");
  assert.equal(rejected.ok, false, "a network drop is never an empty list");
  assert.equal(rejected.error, "NETWORK");
  assert.ok(
    typeof rejected.message === "string" && rejected.message.length > 0,
    "the failure carries an actionable es-ES message"
  );
  assert.equal(rejectionCalls.length, 1);

  const httpCalls = installFetch({
    ok: false,
    status: 503,
    json: async () => ({ error: "unavailable" }),
  });
  const failed = await client.searchArtists("Rosalía");
  assert.equal(failed.ok, false);
  assert.equal(
    failed.error,
    "NETWORK",
    "any unlisted status collapses into NETWORK (ALG-EFX-01)"
  );
  assert.ok(failed.message.length > 0);
  assert.equal(httpCalls.length, 1);
});

test("AC-E05 · isDiscogsConfigured() false means no request at all", async () => {
  discogsDouble.configured = false;
  const calls = installFetch({ results: [] });

  const result = await client.searchArtists("Rosalía");
  assert.equal(result.ok, false, "an unconfigured proxy is a typed failure");
  assert.equal(result.error, "NOT_CONFIGURED");
  assert.ok(
    typeof result.message === "string" && result.message.length > 0,
    "the failure carries an actionable es-ES message"
  );

  assert.equal(calls.length, 0, "no request without a configured proxy");
});

test("AC-E05 · an artist query shorter than 2 chars resolves to ok:true [] without any request", async () => {
  const calls = installFetch({ results: [] });

  for (const query of ["", "   ", "r"]) {
    const result = await client.searchArtists(query);
    assert.equal(
      result.ok,
      true,
      "a short query is a real empty result, not a failure"
    );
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
// Q-E01 — signatures reused from js/vinyls/vinylsApiClient.js
// -------------------------------------------------------------

test("Q-E01 · the client reuses discogsBaseUrl() and isDiscogsConfigured() from the vinyls library", async () => {
  const realVinyls = await import(
    new URL("../../js/vinyls/vinylsApiClient.js?q-e01=1", import.meta.url).href
  );
  const config = await import("../../js/config.js");

  assert.equal(typeof realVinyls.isDiscogsConfigured, "function");
  assert.equal(typeof realVinyls.discogsBaseUrl, "function");
  assert.equal(
    realVinyls.isDiscogsConfigured(),
    true,
    "the repo PROXY_URL has content (js/config.js:59)"
  );
  assert.equal(
    realVinyls.discogsBaseUrl(),
    `${config.PROXY_URL.trim()}/discogs`
  );

  discogsDouble.configuredCalls = 0;
  discogsDouble.baseUrlCalls = 0;
  const calls = installFetch({ results: [] });

  await client.searchArtists("Rosalía");

  assert.equal(calls.length, 1);
  assert.ok(discogsDouble.configuredCalls >= 1, "isDiscogsConfigured() consulted");
  assert.ok(discogsDouble.baseUrlCalls >= 1, "discogsBaseUrl() builds the URL");
});

// -------------------------------------------------------------
// Q-E03 — stubbed globalThis.fetch, captured AbortSignal, no network
// -------------------------------------------------------------

test("Q-E03 · every call goes through the stubbed globalThis.fetch with a captured AbortSignal", async () => {
  const calls = installFetch({ results: [] });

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
    new URL(calls[1].url).searchParams.get("type"),
    "artist",
    "Discogs goes through the proxy only, never directly"
  );
  assert.equal(calls[1].url.includes("api.discogs.com"), false);
});
