// =============================================================
// T-EFX-04 (issue #363) — AC-EFX-02: an unconfigured Proxy Worker
// (`PROXY_URL` vacío) resolves a typed failure with ZERO fetch calls.
// (openspec/changes/fix-experiences-vinyls-artists/specs-delta.md §1).
//
// Vive en su propio fichero porque `js/config.js` se sustituye con
// `mock.module` UNA sola vez por fichero y aquí el `PROXY_URL` es
// vacío; el caso configurado vive en `ac-efx-artist-search.test.mjs`.
//
// Q-E03: `globalThis.fetch` es un stub que registra las llamadas:
// cualquier petición sería visible. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
import test, { mock } from "node:test";

const CONFIG_URL = new URL("../../js/config.js", import.meta.url).href;

// Proxy Worker no desplegado / `{PROXY_URL}` inválido (REQ-APP-01,
// AC-APP-01-a): el módulo entero se sustituye con un valor vacío.
mock.module(CONFIG_URL, {
  namedExports: {
    APP_VERSION: "test",
    firebaseConfig: {},
    TMDB_API_KEY: "",
    RAWG_API_KEY: "",
    GOOGLE_BOOKS_API_KEY: "",
    PROXY_URL: "",
    STEAM_PROXY_URL: "",
  },
});

/** `fetch` original capturado una vez (el stub nunca se encadena). */
const originalFetch = globalThis.fetch;
const calls = [];

globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  return { ok: true, status: 200, json: async () => ({ data: [] }) };
};

test.after(() => {
  mock.restoreAll();
  globalThis.fetch = originalFetch;
});

test("AC-EFX-02 · an empty PROXY_URL resolves ok:false not_available with zero fetch calls", async () => {
  // El `console.warn` de la falla ya está cubierto en
  // `ac-dz-apiclient.test.mjs`; aquí solo importa el contrato.
  const warn = mock.method(console, "warn", () => {});
  const client = await import("../../js/experiences/experiencesApiClient.js");

  const result = await client.searchArtists("Nina Simone");

  assert.equal(result.ok, false, "a missing proxy is a typed failure");
  assert.equal(result.kind, "not_available");
  assert.ok(
    typeof result.message === "string" && result.message.length > 0,
    "el fallo nunca es silencioso"
  );
  assert.equal(result.message.includes("http"), false, "sin URLs en la UI");
  assert.equal(calls.length, 0, "no request without a configured proxy");
  assert.ok(warn.mock.callCount() >= 1, "console.warn registrado");
});
