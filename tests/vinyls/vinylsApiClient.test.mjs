// =============================================================
// Vinyls API client suite (REQ-V17, NFR-V07, REQ-PX10).
// Covers AC-V01, AC-V02, AC-V03, AC-V05, AC-V06, AC-V07, AC-V42,
// AC-PX14 (browser side of NFR-PX02) and AC-PX19:
// - empty PROXY_URL ⇒ zero requests to api.discogs.com AND to the
//   proxy, plus the NO_TOKEN notice (AC-V01 modified / AC-PX18);
// - Discogs search URLs on `{PROXY_URL}/discogs/...` without an
//   `Authorization` header, MusicBrainz URLs with `fmt=json` (AC-V02);
// - barcode (8–14 digits) / catno / free-text q routing (AC-V03);
// - 401/429/404/network/PARSE mapped to VinylsApiError (API-V05/API-V06);
// - silent Discogs→MusicBrainz fallback (AC-V06);
// - MusicBrainz serialized queue with ≥1000 ms between launches and its
//   own User-Agent (AC-V07);
// - Cover Art Archive URL for MusicBrainz and `cover_image` for Discogs
//   (AC-V05);
// - `attachCoverDataUrl` ≤900 KB guard (AC-V42);
// - `fetchDiscogsRelease`/`fetchMusicBrainzRelease` 404 ⇒ null.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  assertDiscogsSearchUrl,
  assertMusicBrainzSearchUrl,
  assertVinylsRejection,
  discogsReleaseDetail,
  discogsSearchBody,
  discogsSearchResult,
  httpError,
  installCanvasMock,
  installFetchMock,
  isDirectDiscogsHost,
  isDiscogsUrl,
  isMusicBrainzUrl,
  isProxyUrl,
  jpegDataUrlOfBytes,
  loadVinylsClient,
  MAX_COVER_BYTES,
  musicBrainzRelease,
  musicBrainzReleaseDetail,
  musicBrainzSearchBody,
  NO_TOKEN_MESSAGE,
  TEST_PROXY_URL,
} from "./helpers.mjs";

// Every test installs its own `fetch` mock; tracking the handles lets one
// module-level teardown restore the pristine `globalThis.fetch` instead of
// leaking the mock into other suites (NFR-V07).
const installedFetchMocks = [];

function installFetch(payload) {
  const calls = installFetchMock(payload);
  installedFetchMocks.push(calls);
  return calls;
}

test.after(() => {
  for (const calls of installedFetchMocks) calls.restore();
});

const NETWORK_MESSAGE = "No se pudo conectar con el catálogo.";
const AUTH_MESSAGE = "No se pudo autenticar con Discogs.";
const RATE_LIMIT_MESSAGE = "No se pudo conectar con el catálogo.";
const PARSE_MESSAGE = "Respuesta no válida del catálogo.";
const NOT_FOUND_MESSAGE = "Lanzamiento no encontrado.";
const USER_AGENT = "PersonalTracker/00000000";
const TIMER_SLACK_MS = 20;

// -------------------------------------------------------------
// AC-V01 (modified) — empty PROXY_URL: MusicBrainz only, zero
// Discogs requests (NO_TOKEN before any URL is built, AC-PX18)
// -------------------------------------------------------------

test("AC-V01 · an empty PROXY_URL searches MusicBrainz with zero requests and a NO_TOKEN notice", async () => {
  const client = await loadVinylsClient({ proxyUrl: "" });
  const calls = installFetch(
    musicBrainzSearchBody([musicBrainzRelease()])
  );

  assert.equal(client.isDiscogsConfigured(), false);
  assert.equal(client.discogsBaseUrl(), "", "API-PX11: empty base, no URL built");
  assert.equal(client.isMusicBrainzConfigured(), true);

  const result = await client.searchVinyls("Pink Floyd");

  assert.equal(result.length, 1);
  assert.equal(result[0].source, "musicbrainz");
  assert.equal(calls.length, 1, "one MusicBrainz request");
  assert.equal(
    calls.filter((call) => isDiscogsUrl(call.url, "")).length,
    0,
    "no request may target the proxy Discogs route"
  );
  assert.equal(
    calls.filter((call) => isDirectDiscogsHost(call.url)).length,
    0,
    "no request may reach api.discogs.com without a proxy"
  );
  assert.equal(
    calls.filter((call) => isProxyUrl(call.url, "")).length,
    0,
    "no request may reach the loaded (empty) PROXY_URL either"
  );
  assert.equal(isMusicBrainzUrl(calls[0].url), true);

  // The detail endpoint refuses NO_TOKEN before building a URL, so a
  // `new URL("")` can never throw: only the VinylsApiError surfaces.
  await assertVinylsRejection(
    client.fetchDiscogsRelease("7018"),
    "NO_TOKEN",
    NO_TOKEN_MESSAGE
  );
  assert.equal(calls.length, 1, "NO_TOKEN must not emit any request");
});

test("AC-V01 · a whitespace-only PROXY_URL counts as not configured and stays offline", async () => {
  const client = await loadVinylsClient({ proxyUrl: "   " });
  const calls = installFetch(
    musicBrainzSearchBody([musicBrainzRelease()])
  );

  assert.equal(client.isDiscogsConfigured(), false);
  assert.equal(client.isMusicBrainzConfigured(), true);

  const result = await client.searchVinyls("Pink Floyd");

  assert.equal(result.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(
    calls.filter((call) => isDiscogsUrl(call.url, "   ")).length,
    0
  );
  assert.equal(calls.filter((call) => isProxyUrl(call.url, "   ")).length, 0);

  // Mirror the empty-proxy test: the detail endpoint refuses offline.
  await assertVinylsRejection(
    client.fetchDiscogsRelease("7018"),
    "NO_TOKEN",
    NO_TOKEN_MESSAGE
  );
  assert.equal(calls.length, 1, "NO_TOKEN must not emit any request");
});

// -------------------------------------------------------------
// AC-V02 — Discogs type=release/per_page=20, MusicBrainz fmt=json
// -------------------------------------------------------------

test("AC-V02 · a configured PROXY_URL queries the proxy Discogs route without Authorization", async () => {
  const client = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });
  const calls = installFetch(discogsSearchBody([discogsSearchResult()]));

  assert.equal(client.isDiscogsConfigured(), true);
  assert.equal(client.discogsBaseUrl(), `${TEST_PROXY_URL}/discogs`);

  const result = await client.searchVinyls("Pink Floyd");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(
    calls[0].init.headers.Authorization,
    undefined,
    "the browser never sends a Discogs token (REM-PX03)"
  );
  assert.deepEqual(Object.keys(calls[0].init.headers).sort(), [
    "Accept",
    "User-Agent",
  ]);
  assertDiscogsSearchUrl(calls[0].url, { field: "q", value: "Pink Floyd" });

  const item = result[0];
  assert.equal(item.source, "discogs");
  assert.equal(item.discogsReleaseId, "7018");
  assert.equal(item.artist, "Pink Floyd");
  assert.equal(item.title, "Wish You Were Here");
  assert.equal(item.releaseYear, 1975);
  assert.equal(item.label, "Harvest");
  assert.equal(item.catalogNumber, "PCS 7018");
  assert.equal(item.vinylFormat, "LP");
  assert.equal(item.country, "GB");
  assert.deepEqual(item.genres, ["Rock", "Prog Rock"]);
  assert.equal(
    item.coverUrl,
    "https://img.discogs.com/wish-you-were-here.jpg"
  );
  assert.equal(item.barcode, "0190295944527");
  assert.equal(item.catalogUrl, "https://www.discogs.com/release/7018");
});

test("AC-V02 · MusicBrainz search URLs always carry fmt=json and limit=20", async () => {
  const client = await loadVinylsClient({ proxyUrl: "" });
  const calls = installFetch(
    musicBrainzSearchBody([musicBrainzRelease()])
  );

  await client.searchVinyls("Pink Floyd");

  assert.equal(calls.length, 1);
  const url = assertMusicBrainzSearchUrl(calls[0].url);
  assert.equal(url.searchParams.get("query"), "Pink Floyd");
  assert.equal(calls[0].init.headers["User-Agent"], USER_AGENT);
});

// -------------------------------------------------------------
// AC-V03 — barcode / catno / q routing
// -------------------------------------------------------------

test("AC-V03 · 13 digits route to barcode, «PCS 7018» to catno and free text to q", async () => {
  const client = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });
  const calls = installFetch(discogsSearchBody([]));

  await client.searchVinyls("0190295944527");
  await client.searchVinyls("PCS 7018");
  await client.searchVinyls("Wish you were here");

  assert.equal(calls.length, 3);
  assertDiscogsSearchUrl(calls[0].url, {
    field: "barcode",
    value: "0190295944527",
  });
  assertDiscogsSearchUrl(calls[1].url, {
    field: "catno",
    value: "PCS 7018",
  });
  assertDiscogsSearchUrl(calls[2].url, {
    field: "q",
    value: "Wish you were here",
  });

  // Fewer than 2 characters never reach the network (API-V01 boundary).
  assert.deepEqual(await client.searchVinyls("W"), []);
  assert.equal(calls.length, 3, "short queries must not emit a request");
});

test("AC-V03 · MusicBrainz routing keeps the barcode:/catno: prefixes and free-text q", async () => {
  const client = await loadVinylsClient({ proxyUrl: "" });
  const calls = installFetch(musicBrainzSearchBody([]));

  await client.searchVinyls("0190295944527");
  await client.searchVinyls("PCS 7018");
  await client.searchVinyls("Wish you were here");

  assert.equal(calls.length, 3);
  assert.equal(
    assertMusicBrainzSearchUrl(calls[0].url).searchParams.get("query"),
    "barcode:0190295944527"
  );
  assert.equal(
    assertMusicBrainzSearchUrl(calls[1].url).searchParams.get("query"),
    "catno:PCS 7018"
  );
  assert.equal(
    assertMusicBrainzSearchUrl(calls[2].url).searchParams.get("query"),
    "Wish you were here"
  );
});

// -------------------------------------------------------------
// AC-V05 — Cover Art Archive URL (MusicBrainz) / cover_image (Discogs)
// -------------------------------------------------------------

test("AC-V05 · MusicBrainz derives the Cover Art Archive URL and Discogs keeps cover_image", async () => {
  const mbClient = await loadVinylsClient({ proxyUrl: "" });
  installFetch(musicBrainzSearchBody([musicBrainzRelease()]));

  const mbResult = await mbClient.searchVinyls("Pink Floyd");
  const mbItem = mbResult[0];

  assert.equal(
    mbItem.coverUrl,
    "https://coverartarchive.org/release/mbid-wish-you-were-here/front-500"
  );
  assert.equal(
    mbClient.coverArtArchiveUrl("mbid-wish-you-were-here"),
    "https://coverartarchive.org/release/mbid-wish-you-were-here/front-500"
  );
  assert.equal(mbClient.coverArtArchiveUrl(null), null);
  assert.equal(mbItem.artist, "Pink Floyd");
  assert.equal(mbItem.title, "Wish You Were Here");
  assert.equal(mbItem.releaseYear, 1975);
  assert.equal(mbItem.label, "Harvest");
  assert.equal(mbItem.catalogNumber, "PCS 7018");
  assert.equal(mbItem.barcode, "0190295944527");
  assert.equal(
    mbItem.catalogUrl,
    "https://musicbrainz.org/release/mbid-wish-you-were-here"
  );

  const dgClient = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });
  installFetch(discogsSearchBody([discogsSearchResult()]));

  const dgResult = await dgClient.searchVinyls("Pink Floyd");

  assert.equal(
    dgResult[0].coverUrl,
    "https://img.discogs.com/wish-you-were-here.jpg"
  );
});

// -------------------------------------------------------------
// API-V05 / API-V06 — HTTP and network errors map to VinylsApiError
// -------------------------------------------------------------

test("API-V06 · Discogs detail 401/429 and network failures map to VinylsApiError", async () => {
  const client = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });

  installFetch(httpError(401));
  await assertVinylsRejection(
    client.fetchDiscogsRelease("7018"),
    "HTTP_401",
    AUTH_MESSAGE
  );

  installFetch(httpError(429));
  await assertVinylsRejection(
    client.fetchDiscogsRelease("7018"),
    "HTTP_429",
    RATE_LIMIT_MESSAGE
  );

  installFetch(() => {
    throw new TypeError("fetch failed");
  });
  await assertVinylsRejection(
    client.fetchDiscogsRelease("7018"),
    "NETWORK",
    NETWORK_MESSAGE
  );
});

test("API-V06 · malformed Discogs JSON maps to PARSE", async () => {
  const client = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });

  installFetch({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  });

  await assertVinylsRejection(
    client.fetchDiscogsRelease("7018"),
    "PARSE",
    PARSE_MESSAGE
  );
});

const MUSICBRAINZ_ERRORS = [
  { name: "401", make: () => httpError(401), code: "HTTP_401" },
  { name: "429", make: () => httpError(429), code: "HTTP_429" },
  {
    name: "network",
    make: () => {
      throw new TypeError("fetch failed");
    },
    code: "NETWORK",
  },
];

for (const scenario of MUSICBRAINZ_ERRORS) {
  test(`API-V06 · MusicBrainz ${scenario.name} maps to ${scenario.code}`, async () => {
    const client = await loadVinylsClient({ proxyUrl: "" });
    installFetch(scenario.make);

    await assertVinylsRejection(
      client.fetchMusicBrainzRelease("mbid-1"),
      scenario.code
    );
  });
}

// -------------------------------------------------------------
// AC-V06 — silent Discogs → MusicBrainz fallback
// -------------------------------------------------------------

const DISCOGS_FAILURES = [
  { name: "HTTP_401", make: () => httpError(401) },
  { name: "HTTP_404", make: () => httpError(404) },
  { name: "HTTP_429", make: () => httpError(429) },
  {
    name: "NETWORK",
    make: () => {
      throw new TypeError("fetch failed");
    },
  },
  {
    name: "PARSE",
    make: () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    }),
  },
];

for (const failure of DISCOGS_FAILURES) {
  test(`AC-V06 · a Discogs ${failure.name} falls back silently to MusicBrainz`, async () => {
    const client = await loadVinylsClient({
      proxyUrl: TEST_PROXY_URL,
    });
    const calls = installFetch((url) =>
      isDiscogsUrl(url)
        ? failure.make()
        : musicBrainzSearchBody([musicBrainzRelease()])
    );

    const result = await client.searchVinyls("Pink Floyd");

    assert.equal(result.length, 1, "the MusicBrainz result is returned");
    assert.equal(result[0].source, "musicbrainz");
    assert.equal(calls.length, 2, "Discogs then MusicBrainz");
    assert.equal(isDiscogsUrl(calls[0].url), true);
    assert.equal(isMusicBrainzUrl(calls[1].url), true);
  });
}

test("AC-V06 · when MusicBrainz also fails the error reaches the caller", async () => {
  const client = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });
  const calls = installFetch((url) =>
    isDiscogsUrl(url) ? httpError(429) : httpError(503)
  );

  await assertVinylsRejection(
    client.searchVinyls("Pink Floyd"),
    "NETWORK",
    NETWORK_MESSAGE
  );
  assert.equal(calls.length, 2);
  assert.equal(isDiscogsUrl(calls[0].url), true);
  assert.equal(isMusicBrainzUrl(calls[1].url), true);
});

// -------------------------------------------------------------
// AC-V07 — MusicBrainz serialized queue ≥1000 ms + own User-Agent
// -------------------------------------------------------------

test("AC-V07 · three MusicBrainz requests are serialized with ≥1000 ms between launches", async () => {
  const client = await loadVinylsClient({ proxyUrl: "" });
  const calls = installFetch(musicBrainzSearchBody([]));

  await Promise.all([
    client.searchVinyls("pink floyd"),
    client.searchVinyls("led zeppelin"),
    client.searchVinyls("queen"),
  ]);

  assert.equal(calls.length, 3);

  for (const call of calls) {
    assert.equal(isMusicBrainzUrl(call.url), true);
    assert.equal(
      assertMusicBrainzSearchUrl(call.url).searchParams.get("fmt"),
      "json"
    );
    assert.equal(call.init.headers["User-Agent"], USER_AGENT);
  }

  const firstGap = calls[1].startedAt - calls[0].startedAt;
  const secondGap = calls[2].startedAt - calls[1].startedAt;
  const minimumGap = 1000 - TIMER_SLACK_MS;

  assert.ok(
    firstGap >= minimumGap,
    `first gap must be ≥${minimumGap} ms (got ${firstGap})`
  );
  assert.ok(
    secondGap >= minimumGap,
    `second gap must be ≥${minimumGap} ms (got ${secondGap})`
  );
});

// -------------------------------------------------------------
// AC-V42 — attachCoverDataUrl ≤900 KB guard
// -------------------------------------------------------------

test("AC-V42 · attachCoverDataUrl returns a data URL up to 900 KB and null above it", async (t) => {
  const client = await loadVinylsClient();

  const atLimitUrl = jpegDataUrlOfBytes(MAX_COVER_BYTES);
  const coverMock = installCanvasMock({ dataUrl: atLimitUrl });
  t.after(() => coverMock.restore());

  const atLimit = await client.attachCoverDataUrl({
    type: "image/jpeg",
    name: "cover.jpg",
  });

  assert.equal(atLimit, atLimitUrl, "exactly 900 KB is accepted");
  assert.equal(coverMock.canvas.width, 500);
  assert.equal(coverMock.canvas.height, 500);

  const overLimitUrl = jpegDataUrlOfBytes(MAX_COVER_BYTES + 1);
  coverMock.canvas.toDataURL = () => overLimitUrl;

  const overLimit = await client.attachCoverDataUrl({
    type: "image/jpeg",
    name: "too-large.jpg",
  });

  assert.equal(overLimit, null, "more than 900 KB returns null");

  // Non-image files are rejected without decoding.
  assert.equal(
    await client.attachCoverDataUrl({ type: "text/plain", name: "notes.txt" }),
    null
  );
});

// -------------------------------------------------------------
// API-V05 — release detail 404 ⇒ null
// -------------------------------------------------------------

test("API-V05 · fetchDiscogsRelease and fetchMusicBrainzRelease resolve 404 to null", async () => {
  const discogsClient = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });
  const discogsCalls = installFetch(httpError(404));

  assert.equal(await discogsClient.fetchDiscogsRelease("7018"), null);
  assert.equal(discogsCalls.length, 1);
  assert.equal(
    new URL(discogsCalls[0].url).origin,
    new URL(TEST_PROXY_URL).origin
  );
  assert.equal(new URL(discogsCalls[0].url).pathname, "/discogs/releases/7018");

  const mbClient = await loadVinylsClient({ proxyUrl: "" });
  const mbCalls = installFetch(httpError(404));

  assert.equal(await mbClient.fetchMusicBrainzRelease("mbid-1"), null);
  assert.equal(mbCalls.length, 1);

  const url = new URL(mbCalls[0].url);
  assert.equal(url.pathname, "/ws/2/release/mbid-1");
  assert.equal(url.searchParams.get("fmt"), "json");
});

test("API-V05 · a MusicBrainz search 404 maps to HTTP_404", async () => {
  const client = await loadVinylsClient({ proxyUrl: "" });
  const calls = installFetch(httpError(404));

  await assertVinylsRejection(
    client.searchVinyls("Pink Floyd"),
    "HTTP_404",
    NOT_FOUND_MESSAGE
  );
  assert.equal(calls.length, 1);
  assert.equal(isMusicBrainzUrl(calls[0].url), true);
});

// -------------------------------------------------------------
// API-V02 / API-V04 — successful release details are normalized
// -------------------------------------------------------------

test("API-V02 · a Discogs release detail normalizes label, format, rpm and tracklist", async () => {
  const client = await loadVinylsClient({
    proxyUrl: TEST_PROXY_URL,
  });
  const calls = installFetch(discogsReleaseDetail());

  const detail = await client.fetchDiscogsRelease("7018");

  assert.equal(calls.length, 1);
  assert.equal(
    new URL(calls[0].url).pathname,
    "/discogs/releases/7018",
    "detail goes through {PROXY_URL}/discogs (API-PX11)"
  );
  assert.equal(detail.source, "discogs");
  assert.equal(detail.artist, "Pink Floyd");
  assert.equal(detail.title, "Wish You Were Here");
  assert.equal(detail.releaseYear, 1975);
  assert.equal(detail.label, "Harvest");
  assert.equal(detail.catalogNumber, "PCS 7018");
  assert.equal(detail.barcode, "0190295944527");
  assert.equal(detail.vinylFormat, '12"');
  assert.equal(detail.rpm, 33);
  assert.equal(detail.tracklist.length, 1);
  assert.equal(detail.tracklist[0].position, "A1");
  assert.equal(detail.tracklist[0].duration, "13:30");
});

test("API-V04 · a MusicBrainz release detail normalizes tracks and durations", async () => {
  const client = await loadVinylsClient({ proxyUrl: "" });
  const calls = installFetch(musicBrainzReleaseDetail());

  const detail = await client.fetchMusicBrainzRelease("mbid-1");

  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, "/ws/2/release/mbid-1");
  assert.equal(url.searchParams.get("fmt"), "json");
  assert.equal(detail.source, "musicbrainz");
  assert.equal(detail.artist, "Pink Floyd");
  assert.equal(detail.title, "Wish You Were Here");
  assert.equal(detail.releaseYear, 1975);
  assert.equal(detail.vinylFormat, '12"');
  assert.equal(detail.tracklist.length, 1);
  assert.equal(detail.tracklist[0].position, "A1");
  assert.equal(detail.tracklist[0].duration, "13:30");
});

// -------------------------------------------------------------
// AC-PX14 (NFR-PX02) — browser side: every Discogs call goes to
// {PROXY_URL}/discogs, never to api.discogs.com or id.twitch.tv
// -------------------------------------------------------------

test("AC-PX14 · NFR-PX02 · Discogs traffic stays on PROXY_URL with no direct host and no Authorization", async () => {
  const client = await loadVinylsClient({ proxyUrl: TEST_PROXY_URL });
  const calls = installFetch((url) =>
    String(url).includes("/discogs/database/search")
      ? discogsSearchBody([discogsSearchResult()])
      : discogsReleaseDetail()
  );

  await client.searchVinyls("Pink Floyd");
  await client.fetchDiscogsRelease("7018");

  assert.equal(calls.length, 2, "one search plus one detail request");
  for (const call of calls) {
    assert.equal(isDirectDiscogsHost(call.url), false);
    assert.notEqual(new URL(call.url).hostname, "id.twitch.tv");
    assert.equal(
      isProxyUrl(call.url, TEST_PROXY_URL),
      true,
      "everything rides the loaded PROXY_URL"
    );
    assert.equal(
      isDiscogsUrl(call.url, TEST_PROXY_URL),
      true,
      "and always on its /discogs route"
    );
    assert.equal(call.init.headers.Authorization, undefined);
  }
});
