// =============================================================
// T-EFX-04 (issue #363) — client suite of the discriminated
// `searchArtists()` contract (openspec/changes/fix-experiences-vinyls-
// artists/specs-delta.md, §1 REQ-EFX-01).
//
// AC-EFX-01: a dead proxy (network drop or HTTP 500) resolves
//            `{ok:false, kind:"not_available" | "http_error"}` with an
//            actionable es-ES message — never `{ok:true, artists:[]}`
//            and never a throw.
// AC-EFX-02: an empty `PROXY_URL` resolves `{ok:false, kind:"not_available"}`
//            with zero fetch calls (see the sibling
//            `ac-efx-artist-search-unconfigured.test.mjs`).
// AC-EFX-03: a valid Deezer payload without results resolves
//            `{ok:true, kind:"success", artists: []}` (a real empty,
//            not a failure).
//
// Q-E03: no real network and no real timers — `globalThis.fetch` is a
// stub saved/restored around the suite and `js/config.js` (the
// `PROXY_URL` of the Proxy Worker) is replaced with a `mock.module`
// double (flag `--experimental-test-module-mocks`), so the client under
// test never reaches the network and its URL never depends on the
// environment (REQ-PROV-01).
//
// Code and identifiers are English; every asserted message is the
// Spanish (es-ES) text rendered by the client. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
import test, { mock } from "node:test";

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
// Module double: `js/config.js` (PROXY_URL fijo del Proxy Worker)
// -------------------------------------------------------------

// El cliente lee `PROXY_URL` de `js/config.js`: el módulo entero se
// sustituye por un valor configurado, así la URL nunca depende del
// entorno (REQ-PROV-01) y `fetch` sigue siendo el stub de arriba.
// El estado sin configurar vive en `ac-efx-artist-search-unconfigured.test.mjs`
// (el mock de módulos se registra una sola vez por fichero).
const CONFIG_URL = new URL("../../js/config.js", import.meta.url).href;

mock.module(CONFIG_URL, {
  namedExports: {
    APP_VERSION: "test",
    firebaseConfig: {},
    TMDB_API_KEY: "",
    RAWG_API_KEY: "",
    GOOGLE_BOOKS_API_KEY: "",
    PROXY_URL: "https://proxy.test.example/discogs",
    STEAM_PROXY_URL: "https://proxy.test.example/discogs",
  },
});

const client = await import("../../js/experiences/experiencesApiClient.js");

// Every failure logs a `console.warn` (REQ-PROV-02): the suite keeps
// the runner output clean; the logging itself is asserted in
// `ac-dz-apiclient.test.mjs`.
mock.method(console, "warn", () => {});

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

test("AC-EFX-01 · a dropped connection resolves ok:false not_available with an es-ES message, never an empty list", async () => {
  const calls = installFetch(() => {
    throw new TypeError("fetch failed");
  });

  // The contract never throws (D-EFX-01): the rejection must resolve.
  const result = await client.searchArtists("Nina Simone");

  assert.equal(result.ok, false, "a network drop is never an empty list");
  assert.equal(result.kind, "not_available", "el contrato discriminado usa kind");
  assertActionableEsMessage(result.message);
  assert.equal(calls.length, 1, "the proxy was actually requested");
  assert.equal(
    result.ok === true && Array.isArray(result.artists),
    false,
    "it is never represented as {ok:true, artists:[]}"
  );
});

test("AC-EFX-01 · a proxy HTTP 500 resolves ok:false http_error with its status", async () => {
  const calls = installFetch({
    ok: false,
    status: 500,
    json: async () => ({ error: "worker exploded" }),
  });

  const result = await client.searchArtists("Nina Simone");

  assert.equal(result.ok, false, "an HTTP 500 is never an empty list");
  assert.equal(
    result.kind,
    "http_error",
    "there is no NETWORK collapse: 500 keeps its kind and status"
  );
  assert.equal(result.status, 500);
  assertActionableEsMessage(result.message);
  assert.equal(calls.length, 1);
});

// -------------------------------------------------------------
// AC-EFX-02 — unconfigured proxy
// -------------------------------------------------------------

// El estado sin configurar (`PROXY_URL` vacío ⇒ `not_available` con
// cero `fetch`) vive en `ac-efx-artist-search-unconfigured.test.mjs`:
// el mock de `js/config.js` se registra una sola vez por fichero y
// aquí el Proxy Worker está configurado.

// -------------------------------------------------------------
// AC-EFX-03 — valid JSON without results: a real empty
// -------------------------------------------------------------

test("AC-EFX-03 · a valid Deezer payload without artists resolves ok:true kind success [] (a real empty, not an error)", async () => {
  const calls = installFetch({ data: [] });

  const result = await client.searchArtists("artista inexistente");

  assert.deepEqual(result, { ok: true, kind: "success", artists: [] });
  assert.equal(calls.length, 1, "the proxy was requested");

  // A payload with only non-artist records is still a real empty.
  const labelCalls = installFetch({
    data: [{ id: 7, type: "label", title: "Fake Label" }],
  });
  const onlyLabels = await client.searchArtists("artista inexistente");

  assert.deepEqual(onlyLabels, { ok: true, kind: "success", artists: [] });
  assert.equal(labelCalls.length, 1);
});
