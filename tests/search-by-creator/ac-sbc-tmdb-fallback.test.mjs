// =============================================================
// T5 (search-by-creator) — pipeline TMDB con fallback:
// AC-SBC-5, AC-SBC-6 (REQ-SBC-4 / ALG-SBC-3 / SEC-SBC-3) y
// NFR-SBC-2 sobre `searchMoviesByCreator` de
// `js/movies/tmdbClient.js`.
//
// Patrón de `tests/series/helpers.mjs`: `mock.module` de
// `js/config.js` (flag `--experimental-test-module-mocks`) ANTES de
// importar dinámicamente el cliente, y un `globalThis.fetch` falso
// que registra cada petición (con guardado/restauración del fetch
// real). Sin DOM, sin red real, sin timers propios.
// =============================================================

import assert from "node:assert/strict";
import { mock, test } from "node:test";

const TEST_API_KEY = "test-api-key";

mock.module(new URL("../../js/config.js", import.meta.url).href, {
  namedExports: {
    TMDB_API_KEY: TEST_API_KEY,
    APP_VERSION: "00000000",
    firebaseConfig: {},
    GOOGLE_BOOKS_API_KEY: "",
    RAWG_API_KEY: "",
    PROXY_URL: "",
    STEAM_PROXY_URL: "",
  },
});

const client = await import("../../js/movies/tmdbClient.js");

/* ------------------------------------------------------------------ */
/* Dobles de red                                                       */
/* ------------------------------------------------------------------ */

const realFetch = globalThis.fetch;

/** Respuesta HTTP 200 con `body` como JSON. */
function ok(body) {
  return { ok: true, status: 200, json: async () => body };
}

/** Respuesta HTTP no-OK (p. ej. 500). */
function httpFail(status) {
  return { ok: false, status, json: async () => ({ status_message: "error" }) };
}

/** Error de transporte: la promesa de `fetch` se rechaza. */
function networkFail() {
  throw new TypeError("fetch failed");
}

/**
 * Instala un `fetch` falso. `route(url, callIndex)` devuelve la
 * respuesta o lanza el error. Devuelve el registro de llamadas
 * `{ url, init }`.
 */
function installFetch(route) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init };
    calls.push(entry);
    return route(entry.url, calls.length);
  };
  return calls;
}

/** Restaura el `fetch` real (siempre en `finally`). */
function restoreFetch() {
  globalThis.fetch = realFetch;
}

/** Router por defecto: película / persona / créditos según la URL. */
function router({ movie = emptyMoviePage(), person = emptyPersonPage(), credits = {} } = {}) {
  return (url) => {
    if (url.includes("/search/movie")) return ok(movie);
    if (url.includes("/search/person")) return ok(person);
    if (url.includes("/combined_credits")) return ok(credits);
    throw new Error(`URL inesperada: ${url}`);
  };
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function movieSummary(overrides = {}) {
  return {
    id: 603,
    title: "The Matrix",
    original_title: "The Matrix",
    poster_path: "/matrix.jpg",
    release_date: "1999-03-31",
    genre_ids: [28, 878],
    overview: "Una película.",
    vote_average: 8.4,
    vote_count: 1000,
    ...overrides,
  };
}

function emptyMoviePage() {
  return { page: 1, total_pages: 1, results: [] };
}

function moviePage(results) {
  return { page: 1, total_pages: 1, results };
}

function emptyPersonPage() {
  return { page: 1, total_pages: 1, results: [] };
}

function personPage(results) {
  return { page: 1, total_pages: 1, results };
}

/** "Christopher Nolan" con créditos de dirección + creación. */
const NOLAN = { id: 238, name: "Christopher Nolan" };

const NOLAN_CREDITS = {
  crew: [
    {
      id: 27056,
      job: "Director",
      media_type: "movie",
      title: "Inception",
      original_title: "Inception",
      release_date: "2010-07-16",
      genre_ids: [28],
      overview: "",
      vote_average: 8.4,
      vote_count: 10000,
    },
    {
      id: 999001,
      job: "Creator",
      media_type: "tv",
      name: "Severance",
      first_air_date: "2022-02-18",
      overview: "",
      vote_average: 8.4,
      vote_count: 100,
    },
  ],
  cast: [],
};

/** `min(personas, PERSON_LIMIT = 5)` personas con id 101..108. */
function manyPersons(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: 101 + index,
    name: `Persona ${index + 1}`,
  }));
}

/* ------------------------------------------------------------------ */
/* AC-SBC-5 — fallback a /search/person con rol y URL codificada        */
/* ------------------------------------------------------------------ */

test("AC-SBC-5 · con 0 resultados por título, el fallback resuelve works con role «director»/«creator» por la URL autorizada, query URL-encoded y 1+1+min(personas,5) peticiones", async () => {
  const calls = installFetch(
    router({
      movie: emptyMoviePage(),
      person: personPage([NOLAN]),
      credits: NOLAN_CREDITS,
    })
  );

  try {
    const result = await client.searchMoviesByCreator("nolan");

    // Estructura del DTO API-SBC-2.
    assert.deepEqual(result.byTitle, [], "sin resultados por título");
    assert.equal(result.byPerson.length, 1);
    assert.equal(result.byPerson[0].personId, 238);
    assert.equal(result.byPerson[0].personName, "Christopher Nolan");

    // Cada obra porta el campo asertable `role` del DTO.
    const works = result.byPerson[0].works;
    assert.equal(works.length, 2, "dirección + creación");
    assert.deepEqual(
      works.map((work) => work.role),
      ["director", "creator"]
    );
    for (const work of works) {
      assert.ok(["director", "creator"].includes(work.role));
      assert.ok(Number.isFinite(work.id), "work normalizado con id");
      assert.equal(typeof work.title, "string");
    }

    // NFR-SBC-2: exactamente 1 título + 1 persona + min(1, 5) créditos.
    assert.equal(calls.length, 1 + 1 + 1, `peticiones: ${calls.length}`);

    // SEC-SBC-3: misma origen/clave ya autorizados; sin dominios ni
    // claves nuevas, query URL-encoded.
    for (const call of calls) {
      const url = new URL(call.url);
      assert.equal(url.origin, "https://api.themoviedb.org");
      assert.equal(url.searchParams.get("api_key"), TEST_API_KEY);
      assert.equal(url.searchParams.get("language"), "es-ES");
      assert.ok(!call.url.includes(" "), "sin espacios crudos en la URL");
    }
    const personUrl = new URL(calls[1].url);
    assert.equal(personUrl.pathname, "/3/search/person");
    assert.equal(personUrl.searchParams.get("query"), "nolan");
    assert.equal(personUrl.searchParams.get("page"), "1");
    assert.equal(calls[1].url.includes("query=nolan"), true);
  } finally {
    restoreFetch();
  }
});

test("AC-SBC-5 · la query con espacios y símbolos viaja URL-encoded en la petición al proxy", async () => {
  const calls = installFetch(
    router({
      movie: emptyMoviePage(),
      person: personPage([NOLAN]),
      credits: NOLAN_CREDITS,
    })
  );

  try {
    await client.searchMoviesByCreator("nolan & co");

    for (const call of calls) {
      // Solo título y /search/person llevan `query`; los créditos son
      // por ruta. Ninguna URL admite texto crudo ni espacios.
      if (call.url.includes("/combined_credits")) continue;
      assert.ok(
        call.url.includes("query=nolan%20%26%20co"),
        `query codificada en ${call.url}`
      );
      assert.ok(!call.url.includes("& co"), "sin texto crudo");
    }
    for (const call of calls) {
      assert.ok(!call.url.includes(" "), `sin espacios crudos en ${call.url}`);
    }
    assert.equal(calls.length, 3, "1 título + 1 persona + 1 crédito");
  } finally {
    restoreFetch();
  }
});

/* ------------------------------------------------------------------ */
/* AC-SBC-6 — condición única de fallback y propagación de errores      */
/* ------------------------------------------------------------------ */

test("AC-SBC-6 (a) · si la búsqueda por título devuelve ≥1 resultado NO se llama a /search/person: exactamente 1 petición y solo byTitle", async () => {
  const calls = installFetch(
    router({
      movie: moviePage([movieSummary()]),
      person: personPage([NOLAN]),
      credits: NOLAN_CREDITS,
    })
  );

  try {
    const result = await client.searchMoviesByCreator("matrix");

    assert.equal(result.byTitle.length, 1);
    assert.deepEqual(result.byPerson, [], "sin fallback aunque nadie sea atribuible");
    assert.equal(calls.length, 1, "exactamente 1 petición");
    assert.ok(calls[0].url.includes("/search/movie"));
    assert.ok(
      !calls.some((call) => call.url.includes("/search/person")),
      "nunca /search/person"
    );
  } finally {
    restoreFetch();
  }
});

test("AC-SBC-6 (b) · un error de red en la búsqueda por título se propaga tal cual, sin fallback (y un 5xx tampoco dispara fallback)", async () => {
  // (b) Error de transporte.
  let calls = installFetch(() => networkFail());
  try {
    await assert.rejects(
      client.searchMoviesByCreator("nolan"),
      (error) => {
        assert.equal(error.name, "TmdbError");
        assert.equal(error.code, "NETWORK");
        return true;
      }
    );
    assert.equal(calls.length, 1, "solo la petición de título");
    assert.ok(!calls.some((call) => call.url.includes("/search/person")));
  } finally {
    restoreFetch();
  }

  // 5xx en la búsqueda por título: mismo criterio (sin fallback).
  calls = installFetch(() => httpFail(500));
  try {
    await assert.rejects(client.searchMoviesByCreator("nolan"), (error) => {
      assert.equal(error.name, "TmdbError");
      assert.equal(error.code, "NETWORK");
      return true;
    });
    assert.equal(calls.length, 1, "solo la petición de título");
    assert.ok(!calls.some((call) => call.url.includes("/search/person")));
  } finally {
    restoreFetch();
  }
});

test("AC-SBC-6 (c) · si /search/person falla con error de red se propaga sin resultados parciales ni reintento", async () => {
  const calls = installFetch((url) => {
    if (url.includes("/search/movie")) return ok(emptyMoviePage());
    return networkFail(); // /search/person rechaza
  });

  try {
    await assert.rejects(
      client.searchMoviesByCreator("nolan"),
      (error) => {
        assert.equal(error.name, "TmdbError");
        assert.equal(error.code, "NETWORK");
        return true;
      },
      "el error de /search/person se propaga"
    );
    // 1 título + 1 persona fallida: sin créditos, sin reintento.
    assert.equal(calls.length, 2, `peticiones: ${calls.length}`);
    assert.equal(
      calls.filter((call) => call.url.includes("/combined_credits")).length,
      0,
      "sin llamadas de créditos"
    );
    assert.equal(
      calls.filter((call) => call.url.includes("/search/person")).length,
      1,
      "un solo intento de /search/person"
    );
  } finally {
    restoreFetch();
  }
});

/* ------------------------------------------------------------------ */
/* NFR-SBC-2 — número exacto y determinista de peticiones               */
/* ------------------------------------------------------------------ */

test("NFR-SBC-2 · con fallback, el total es exactamente 1+1+min(personas,5) = 7 con 8 personas (cap PERSON_LIMIT, sin bucle de páginas)", async () => {
  const persons = manyPersons(8);
  const creditsByPerson = new Map(
    persons.map((person) => [person.id, NOLAN_CREDITS])
  );

  const calls = installFetch((url) => {
    if (url.includes("/search/movie")) return ok(emptyMoviePage());
    if (url.includes("/search/person")) return ok(personPage(persons));
    const match = url.match(/\/person\/(\d+)\/combined_credits/);
    if (match) return ok(creditsByPerson.get(Number(match[1])));
    throw new Error(`URL inesperada: ${url}`);
  });

  try {
    const result = await client.searchMoviesByCreator("persona cualquiera");

    assert.equal(calls.length, 7, `total exacto: ${calls.length}`);
    assert.equal(
      calls.filter((call) => call.url.includes("/search/movie")).length,
      1
    );
    assert.equal(
      calls.filter((call) => call.url.includes("/search/person")).length,
      1,
      "una sola página de personas"
    );
    const creditCalls = calls.filter((call) =>
      call.url.includes("/combined_credits")
    );
    assert.equal(creditCalls.length, 5, "min(8, PERSON_LIMIT=5)");
    assert.deepEqual(
      creditCalls.map((call) => Number(call.url.match(/\/person\/(\d+)\//)[1])),
      [101, 102, 103, 104, 105],
      "solo la primera página, en orden"
    );
    // Sin fallback más allá de la primera página: ninguna URL de página 2.
    assert.ok(!calls.some((call) => call.url.includes("page=2")));
    assert.equal(result.byPerson.length, 5);
  } finally {
    restoreFetch();
  }
});

test("AC-SBC-6 (d) · una query corta con byTitle.length === 0 ya NO sale en corto: dispara el fallback a /search/person", async () => {
  const calls = installFetch(
    router({
      movie: emptyMoviePage(),
      person: personPage([NOLAN]),
      credits: NOLAN_CREDITS,
    })
  );

  try {
    // 1 carácter: `searchMovies` (legado, fuera de alcance) devuelve
    // 0 resultados sin red; el guard de fallback es SOLO
    // byTitle.length === 0, así que el fallback debe ejecutarse.
    const result = await client.searchMoviesByCreator("n");

    assert.deepEqual(result.byTitle, []);
    assert.equal(result.byPerson.length, 1, "fallback disparado");
    assert.equal(result.byPerson[0].personId, 238);
    assert.deepEqual(
      result.byPerson[0].works.map((work) => work.role),
      ["director", "creator"]
    );

    // Presupuesto NFR-SBC-2 intacto (≤ 7): sin petición de título
    // (la corta no llega a la red) + 1 persona + min(1, 5) créditos.
    assert.equal(calls.length, 2, `peticiones: ${calls.length}`);
    assert.ok(calls[0].url.includes("/search/person"));
    assert.equal(
      calls.filter((call) => call.url.includes("/combined_credits")).length,
      1
    );
    assert.ok(calls.length <= 7, "máximo 7 peticiones");
  } finally {
    restoreFetch();
  }
});

test("NFR-SBC-2 · sin fallback (byTitle > 0) el total es exactamente 1 petición", async () => {
  const calls = installFetch(
    router({ movie: moviePage([movieSummary()]) })
  );

  try {
    const result = await client.searchMoviesByCreator("matrix");

    assert.equal(calls.length, 1, `total exacto: ${calls.length}`);
    assert.equal(result.byTitle.length, 1);
    assert.deepEqual(result.byPerson, []);
  } finally {
    restoreFetch();
  }
});
