// =============================================================
// T-EFX-04 (issue #363) — client suite of the discriminated
// `searchArtists()` contract (openspec/changes/fix-experiences-vinyls-
// artists/specs-delta.md, §1 REQ-EFX-01).
//
// AC-EFX-01: a dead proxy (network drop or HTTP 500) resolves
//            `{ok:false, error:"NETWORK"}` with an actionable es-ES
//            message — never `{ok:true, artists:[]}` and never a throw.
// AC-EFX-02: an empty `PROXY_URL` resolves
//            `{ok:false, error:"NOT_CONFIGURED"}` with zero fetch calls.
// AC-EFX-03: valid JSON without results resolves `{ok:true, artists: []}`
//            (a real empty, not a failure).
//
// Q-E03: no real network and no real timers — `globalThis.fetch` is a
// stub saved/restored around the suite and the vinyls config predicates
// (`isDiscogsConfigured` / `discogsBaseUrl`) are replaced with a mutable
// `mock.module` double (flag `--experimental-test-module-mocks`), so a
// single load of the client covers both the configured and the
// unconfigured proxy states.
//
// Code and identifiers are English; every asserted message is the
// Spanish (es-ES) text rendered by the client. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach, mock } from "node:test";

/** Pristine `fetch` captured once so restore never chains mocks (Q-E03). */
const originalFetch = globalThis.fetch;
const installedFetches = [];

/**
 * Replaces `globalThis.fetch` with a stub recording `{ url, init }`.
 * `payload` may be a body, a full response (`{ ok, status, json }`) or a
 * function receiving `(url, entry)` that returns/throws. Every install
 * is tracked so `test.after` puts the pristine `fetch` back.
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
};

mock.module(VINYLS_MODULE_URL, {
  namedExports: {
    isDiscogsConfigured: () => discogsDouble.configured,
    discogsBaseUrl: () => discogsDouble.baseUrl,
  },
});

const client = await import("../../js/experiences/experiencesApiClient.js");

beforeEach(() => {
  discogsDouble.configured = true;
  discogsDouble.baseUrl = "https://proxy.test.example/discogs";
});

test.after(() => {
  mock.restoreAll();
  for (const calls of installedFetches) calls.restore();
});

/**
 * Asserts the shape of an `ok:false` message: a non empty es-ES string
 * without technical details (NFR-EFX-02: no URLs, no stack traces).
 *
 * @param {unknown} message
 */
function assertActionableEsMessage(message) {
  assert.equal(typeof message, "string", "the failure carries a message");
  assert.ok(message.length > 0, "the message is not empty");
  assert.match(message, /[áéíóúñ]/u, "the message is es-ES");
  assert.equal(message.includes("http"), false, "no URLs in the UI");
  assert.equal(message.includes("at Object"), false, "no stack traces");
}

// -------------------------------------------------------------
// AC-EFX-01 — a dead proxy is a typed failure, never an empty list
// -------------------------------------------------------------

test("AC-EFX-01 · a dropped connection resolves ok:false NETWORK with an es-ES message, never an empty list", async () => {
  const calls = installFetch(() => {
    throw new TypeError("fetch failed");
  });

  // The contract never throws (D-EFX-01): the rejection must resolve.
  const result = await client.searchArtists("Nina Simone");

  assert.equal(result.ok, false, "a network drop is never an empty list");
  assert.equal(result.error, "NETWORK");
  assertActionableEsMessage(result.message);
  assert.equal(calls.length, 1, "the proxy was actually requested");
  assert.equal(
    result.ok === true && Array.isArray(result.artists),
    false,
    "it is never represented as {ok:true, artists:[]}"
  );
});

test("AC-EFX-01 · a proxy HTTP 500 resolves ok:false NETWORK (unlisted status, ALG-EFX-01)", async () => {
  const calls = installFetch({
    ok: false,
    status: 500,
    json: async () => ({ error: "worker exploded" }),
  });

  const result = await client.searchArtists("Nina Simone");

  assert.equal(result.ok, false, "an HTTP 500 is never an empty list");
  assert.equal(
    result.error,
    "NETWORK",
    "there is no HTTP_5XX code: 500 collapses into NETWORK"
  );
  assertActionableEsMessage(result.message);
  assert.equal(calls.length, 1);
});

// -------------------------------------------------------------
// AC-EFX-02 — unconfigured proxy: typed failure without a request
// -------------------------------------------------------------

test("AC-EFX-02 · an empty PROXY_URL resolves ok:false NOT_CONFIGURED with zero fetch calls", async () => {
  discogsDouble.configured = false;
  const calls = installFetch({ results: [] });

  const result = await client.searchArtists("Nina Simone");

  assert.equal(result.ok, false, "a missing proxy is a typed failure");
  assert.equal(result.error, "NOT_CONFIGURED");
  assertActionableEsMessage(result.message);
  assert.equal(calls.length, 0, "no request without a configured proxy");

  // The same typed failure covers a proxy URL blank after trim.
  discogsDouble.configured = true;
  discogsDouble.baseUrl = "   ";
  const blankCalls = installFetch({ results: [] });
  const blank = await client.searchArtists("Nina Simone");

  assert.equal(blank.ok, false);
  assert.equal(blank.error, "NOT_CONFIGURED");
  assert.equal(blankCalls.length, 0, "still no request with a blank base URL");
});

// -------------------------------------------------------------
// AC-EFX-03 — valid JSON without results: a real empty
// -------------------------------------------------------------

test("AC-EFX-03 · valid JSON without results resolves ok:true artists [] (a real empty, not an error)", async () => {
  const calls = installFetch({ results: [] });

  const result = await client.searchArtists("artista inexistente");

  assert.deepEqual(result, { ok: true, artists: [] });
  assert.equal(calls.length, 1, "the proxy was requested");

  // A payload with only non-artist records is still a real empty.
  const labelCalls = installFetch({
    results: [{ id: 7, type: "label", title: "Fake Label" }],
  });
  const onlyLabels = await client.searchArtists("artista inexistente");

  assert.deepEqual(onlyLabels, { ok: true, artists: [] });
  assert.equal(labelCalls.length, 1);
});
