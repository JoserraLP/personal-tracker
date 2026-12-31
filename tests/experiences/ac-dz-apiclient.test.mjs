// =============================================================
// DZ-T9 — Suite del cliente Deezer vía Proxy Worker
// (openspec/changes/experiences-deezer-artists-cache/specs-delta.md §1).
//
// REQ-PROV-01 / AC-PROV-01-a: la petición va exactamente a
//   `{PROXY_URL}/deezer/search/artist?q=...&limit=...` y nunca a
//   api.deezer.com.
// AC-PROV-01-b: en `experiencesApiClient.js` no existe ninguna URL
//   api.deezer.com ejecutable (solo comentario de alternativa futura).
// REQ-PROV-02 / AC-PROV-02-a: 200 con payload Deezer válido descarta
//   los registros sin id numérico o sin nombre y normaliza a
//   `{ artistId, name, normalizedName, imageUrl, source: "remote" }`.
// AC-PROV-02-b: 429 con `Retry-After: "7"` → `rate_limited` con
//   `status: 429` y `retryAfterMs: 7000`.
// AC-PROV-02-c: 503 → `http_error` con `message` no vacío y
//   `console.warn` registrado; `fetch` rechaza → `not_available`.
// AC-PROV-02-d: 200 con `{ data: "no-es-array" }` → `invalid_payload`.
// REQ-PROV-03 / AC-PROV-03-a: tras un `rate_limited` no se emite una
//   segunda petición HTTP en el mismo ciclo.
// AC-TEST-01-a: `globalThis.fetch` es un stub que FALLA con cualquier
//   URL no stubbed — nunca hay red real.
//
// `js/config.js` se sustituye con `mock.module` por un PROXY_URL fijo
// antes de importar el cliente bajo test. UTF-8 sin BOM.
// =============================================================

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { afterEach, beforeEach, mock } from "node:test";

const CONFIG_URL = new URL("../../js/config.js", import.meta.url).href;
const CLIENT_URL = new URL(
  "../../js/experiences/experiencesApiClient.js",
  import.meta.url
);

/** PROXY_URL fijo: la URL del Worker nunca depende del entorno (REQ-PROV-01). */
const PROXY_URL = "https://proxy.example.workers.dev";
const ARTIST_SEARCH_URL = `${PROXY_URL}/deezer/search/artist`;
const EXPECTED_URL = `${ARTIST_SEARCH_URL}?q=Eminem&limit=8`;

// El mock de config.js se registra ANTES de importar el cliente: el
// módulo entero se sustituye (PROXY_URL fijo + resto de exports).
mock.module(CONFIG_URL, {
  namedExports: {
    APP_VERSION: "test",
    firebaseConfig: {},
    TMDB_API_KEY: "",
    RAWG_API_KEY: "",
    GOOGLE_BOOKS_API_KEY: "",
    PROXY_URL,
    STEAM_PROXY_URL: PROXY_URL,
  },
});

const client = await import("../../js/experiences/experiencesApiClient.js");

/** `fetch` original: el stub nunca se encadena sobre otro mock (Q-E03). */
const originalFetch = globalThis.fetch;

/** Respuestas stub por URL EXACTA; una URL sin entrada = violación. */
const stubs = new Map();
/** Llamadas registradas por el stub. */
const calls = [];
/** Llamadas a URLs no stubbed (AC-TEST-01-a). */
const violations = [];

globalThis.fetch = async (url, init = {}) => {
  const key = String(url);
  calls.push({ url: key, init });

  const handler = stubs.get(key);
  if (handler === undefined) {
    violations.push(key);
    throw new Error(`AC-TEST-01-a · fetch llamado con una URL no stubbed: ${key}`);
  }
  return handler(init);
};

beforeEach(() => {
  stubs.clear();
  calls.length = 0;
  violations.length = 0;
});

afterEach(() => {
  assert.deepEqual(
    violations,
    [],
    "AC-TEST-01-a · ninguna petición a una URL no stubbed (sin red real)"
  );
});

test.after(() => {
  mock.restoreAll();
  globalThis.fetch = originalFetch;
});

/**
 * Registra el handler stub para la URL exacta de búsqueda de artistas.
 * @param {string} search Cadena `q=...&limit=...` (sin `?`).
 * @param {(init: RequestInit) => unknown} handler
 */
function stubArtistSearch(search, handler) {
  stubs.set(`${ARTIST_SEARCH_URL}?${search}`, handler);
}

/**
 * Respuesta JSON mínima `{ ok, status, headers, json }` para el stub.
 * @param {unknown} body
 * @param {{ status?: number, headers?: Record<string, string> }} [options]
 */
function jsonReply(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    json: async () => body,
  };
}

// -------------------------------------------------------------
// AC-PROV-02-a — payload 200 válido y normalización
// -------------------------------------------------------------

test("AC-PROV-02-a · 200 con payload Deezer válido → ok:true con artistas normalizados", async () => {
  stubArtistSearch("q=Eminem&limit=8", () =>
    jsonReply({
      data: [
        { id: 13, name: "Eminem", picture_medium: "u" },
        { id: "x", name: "" },
      ],
    })
  );

  const result = await client.searchArtists("Eminem");

  assert.equal(result.ok, true);
  assert.equal(result.kind, "success");
  assert.equal(
    result.artists.length,
    1,
    "el registro sin id numérico y sin nombre se descarta"
  );
  assert.deepEqual(result.artists[0], {
    artistId: "13",
    name: "Eminem",
    normalizedName: "eminem",
    imageUrl: "u",
    source: "remote",
  });
  assert.equal(calls.length, 1);
});

// -------------------------------------------------------------
// AC-PROV-01-a / AC-PROV-01-b — ruta primaria obligatoria
// -------------------------------------------------------------

test("AC-PROV-01-a · la petición va exactamente a {PROXY_URL}/deezer/search/artist y nunca a api.deezer.com", async () => {
  stubArtistSearch("q=Bad%20Bunny&limit=5", () => jsonReply({ data: [] }));

  const result = await client.searchArtists("Bad Bunny", 5);

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${ARTIST_SEARCH_URL}?q=Bad%20Bunny&limit=5`,
    "URL exacta del Proxy Worker (REQ-PROV-01)"
  );
  assert.equal(calls[0].url.includes("api.deezer.com"), false);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(result.ok, true);

  // Límite por defecto `limit=8` (API-PROV-01).
  stubArtistSearch("q=Eminem&limit=8", () => jsonReply({ data: [] }));
  await client.searchArtists("Eminem");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, `${ARTIST_SEARCH_URL}?q=Eminem&limit=8`);
  assert.equal(calls[1].url.includes("api.deezer.com"), false);
});

test("AC-PROV-01-b · el código del cliente no contiene ninguna URL api.deezer.com ejecutable", async () => {
  const source = await readFile(CLIENT_URL, "utf8");

  const offending = source
    .split(/\r?\n/u)
    .filter((line) => line.includes("api.deezer.com"))
    .filter((line) => !/^\s*(\/\/|\*)/u.test(line));

  assert.deepEqual(
    offending,
    [],
    "api.deezer.com solo puede aparecer en comentarios (alternativa futura)"
  );
  // El texto documental sigue presente, pero SOLO en comentario.
  assert.ok(
    source.includes("api.deezer.com"),
    "el comentario de alternativa futura se mantiene documentado"
  );
});

// -------------------------------------------------------------
// AC-PROV-02-b / AC-PROV-03-a — 429 sin reintento automático
// -------------------------------------------------------------

test("AC-PROV-02-b · 429 con Retry-After 7 → rate_limited con status 429 y retryAfterMs 7000", async (t) => {
  t.mock.method(console, "warn", () => {});

  stubArtistSearch("q=Eminem&limit=8", () =>
    jsonReply(
      { error: { type: "quota" } },
      { status: 429, headers: { "Retry-After": "7" } }
    )
  );

  const result = await client.searchArtists("Eminem");

  assert.equal(result.ok, false);
  assert.equal(result.kind, "rate_limited");
  assert.equal(result.status, 429);
  assert.equal(result.retryAfterMs, 7000, "Retry-After (s) → ms");
  assert.ok(
    typeof result.message === "string" && result.message.length > 0,
    "la falla nunca es silenciosa"
  );
  assert.equal(calls.length, 1);
});

test("AC-PROV-03-a · tras un kind rate_limited no se emite una segunda petición HTTP", async (t) => {
  t.mock.method(console, "warn", () => {});

  stubArtistSearch("q=Eminem&limit=8", () =>
    jsonReply({}, { status: 429, headers: { "Retry-After": "7" } })
  );

  const result = await client.searchArtists("Eminem");
  assert.equal(result.kind, "rate_limited");

  // Deja pasar el turno del event loop: un reintento automático se
  // emitiría aquí mismo.
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(
    calls.length,
    1,
    "un solo ciclo HTTP: el retraso lo decide la UI (REQ-PROV-03)"
  );
});

// -------------------------------------------------------------
// AC-PROV-02-c — 503 y error de red
// -------------------------------------------------------------

test("AC-PROV-02-c · 503 → http_error con message no vacío y console.warn registrado", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});

  stubArtistSearch("q=Eminem&limit=8", () =>
    jsonReply({ error: "unavailable" }, { status: 503 })
  );

  const result = await client.searchArtists("Eminem");

  assert.equal(result.ok, false);
  assert.equal(result.kind, "http_error");
  assert.equal(result.status, 503);
  assert.ok(
    typeof result.message === "string" && result.message.length > 0,
    "message no vacío"
  );
  assert.ok(
    warn.mock.callCount() >= 1,
    "console.warn registrado (sin silencios)"
  );
  assert.equal(calls.length, 1);
});

test("AC-PROV-02-c · fetch rechaza → kind not_available con message no vacío", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});

  stubArtistSearch("q=Eminem&limit=8", () => {
    throw new TypeError("fetch failed");
  });

  const result = await client.searchArtists("Eminem");

  assert.equal(result.ok, false, "una caída de red nunca es una lista vacía");
  assert.equal(result.kind, "not_available");
  assert.ok(
    typeof result.message === "string" && result.message.length > 0,
    "message no vacío"
  );
  assert.ok(warn.mock.callCount() >= 1, "console.warn registrado");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, EXPECTED_URL);
});

// -------------------------------------------------------------
// abort → kind aborted
// -------------------------------------------------------------

test("AC-PROV-02 · abort del timeout de 10 s → kind aborted con message no vacío", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });

  stubArtistSearch(
    "q=Eminem&limit=8",
    (init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason));
      })
  );

  const pending = client.searchArtists("Eminem");
  assert.equal(calls.length, 1, "la petición se emite antes del timeout");

  t.mock.timers.tick(10000);

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.kind, "aborted");
  assert.ok(result.message.length > 0);
});

// -------------------------------------------------------------
// AC-PROV-02-d — payload no-array
// -------------------------------------------------------------

test('AC-PROV-02-d · 200 con { data: "no-es-array" } → kind invalid_payload', async (t) => {
  t.mock.method(console, "warn", () => {});

  stubArtistSearch("q=Eminem&limit=8", () =>
    jsonReply({ data: "no-es-array" })
  );

  const result = await client.searchArtists("Eminem");

  assert.equal(result.ok, false);
  assert.equal(result.kind, "invalid_payload");
  assert.ok(
    typeof result.message === "string" && result.message.length > 0,
    "message no vacío"
  );
  assert.equal(calls.length, 1);
});

// -------------------------------------------------------------
// AC-TEST-01-a — stub de fetch estricto, sin red real
// -------------------------------------------------------------

test("AC-TEST-01-a · el stub de fetch FALLA con cualquier URL no stubbed y nunca hay red real", async () => {
  assert.notEqual(globalThis.fetch, originalFetch, "fetch está stubbed");

  await assert.rejects(
    () => globalThis.fetch("https://api.deezer.com/search?q=Eminem"),
    (error) => {
      assert.match(String(error.message), /AC-TEST-01-a/u);
      return true;
    }
  );

  assert.equal(violations.length, 1, "la llamada quedó registrada");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.deezer.com/search?q=Eminem");

  // Se verifica a propósito en este test; el afterEach no debe volverlo
  // a comprobar para esta llamada deliberada.
  violations.length = 0;
});
