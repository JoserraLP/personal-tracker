// =============================================================
// T5 (search-by-creator) — filtrado local: AC-SBC-1, AC-SBC-2
// (REQ-SBC-1 / ALG-SBC-1, moviesState) y AC-SBC-3 (REQ-SBC-2 /
// ALG-SBC-2, seriesState).
//
// `moviesState.js` y `seriesState.js` son módulos puros sin
// importaciones externas, así que se cargan tal cual: sin DOM, sin
// red y sin `mock.module` (NFR-SBC-1: filtrado en memoria).
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import { filterMovies } from "../../js/movies/moviesState.js";
import { filterSeries } from "../../js/series/seriesState.js";

/** Biblioteca de película de la AC-SBC-1 (+ casos extra de tolerancia). */
function movieLibrary() {
  return [
    { id: "m1", title: "Inception", director: "Christopher Nolan" },
    { id: "m2", title: "El gran hotel Budapest", director: null },
    // Mismo id en título y director: la unión no debe duplicarlo.
    { id: "m3", title: "Nolan", director: "Christopher Nolan" },
    // Título ajeno a la query para el check de no regresión.
    { id: "m4", title: "The Matrix", director: "Lana Wachowski" },
    // `director` ausente (undefined) también debe tolerarse.
    { id: "m5", title: "Parásitos", director: undefined },
  ];
}

/** ids devueltos por el filtro, en orden. */
function idsOf(result) {
  return result.map((item) => item.id);
}

/* ------------------------------------------------------------------ */
/* AC-SBC-1 — filtrado por director en Películas                        */
/* ------------------------------------------------------------------ */

test("AC-SBC-1 · buscar «nolan» incluye «Inception», excluye la película con director null y no duplica la unión título+director", () => {
  const movies = movieLibrary();

  const result = filterMovies(movies, { query: "nolan" });

  // Aparece por director; la de director:null no (ni la ajena, ni la
  // de director undefined: null/undefined se toleran sin lanzar).
  assert.deepEqual(idsOf(result), ["m1", "m3"]);
  // Unión deduplicada por id: "Nolan" matchea por título Y director
  // pero se devuelve una sola vez.
  assert.equal(new Set(idsOf(result)).size, result.length);
});

test("AC-SBC-1 · las búsquedas por título previas devuelven los mismos resultados que antes (no regresión)", () => {
  const movies = movieLibrary();

  // Título exacto: solo la película con ese título, aunque otra
  // comparta el apellido del director.
  assert.deepEqual(idsOf(filterMovies(movies, { query: "inception" })), ["m1"]);
  // Título ajeno al director: solo su película.
  assert.deepEqual(idsOf(filterMovies(movies, { query: "matrix" })), ["m4"]);
  // Query que no matchea nada: lista vacía, sin errores.
  assert.deepEqual(
    idsOf(filterMovies(movies, { query: "zzz-no-existe" })),
    []
  );
});

/* ------------------------------------------------------------------ */
/* AC-SBC-2 — trim + lowercase, query vacía sin filtro, tolerancia      */
/* ------------------------------------------------------------------ */

test("AC-SBC-2 · «  NOLAN  » (espacios y mayúsculas) no lanza y matchea igual que «nolan»", () => {
  const movies = movieLibrary();

  let result;
  assert.doesNotThrow(() => {
    result = filterMovies(movies, { query: "  NOLAN  " });
  });

  assert.deepEqual(
    idsOf(result),
    idsOf(filterMovies(movies, { query: "nolan" })),
    "trim + lowercase aplicados"
  );
});

test("AC-SBC-2 · con query vacía el predicado no filtra: se devuelve la colección sin cambios", () => {
  const movies = movieLibrary();

  assert.deepEqual(
    filterMovies(movies, { query: "" }),
    movies,
    "query vacía = colección intacta"
  );
  assert.deepEqual(
    idsOf(filterMovies(movies, { query: "   " })),
    idsOf(movies),
    "solo espacios también cuenta como vacío"
  );
  // Nunca lanza, sea cual sea la query.
  assert.doesNotThrow(() => filterMovies(movies, { query: null }));
  assert.doesNotThrow(() => filterMovies(movies, { query: undefined }));
});

/* ------------------------------------------------------------------ */
/* AC-SBC-3 — series: creador O director, sin duplicados                */
/* ------------------------------------------------------------------ */

test("AC-SBC-3 · «dan erickson» matchea por creator y por director, cada serie una sola vez", () => {
  const series = [
    { id: "s1", name: "Severance", creator: "Dan Erickson", director: null },
    { id: "s2", name: "S1", creator: null, director: "Dan Erickson" },
    // Matchea por título Y por creator: sin duplicados (dedup por id).
    { id: "s3", name: "Dan Erickson", creator: "Dan Erickson", director: null },
    // Sin persona ni título: fuera.
    { id: "s4", name: "Otra serie", creator: null, director: null },
  ];

  const result = filterSeries(series, { query: "dan erickson" });

  assert.deepEqual(idsOf(result), ["s1", "s2", "s3"]);
  assert.equal(new Set(idsOf(result)).size, result.length, "sin duplicados");

  // Case-insensitive + trim + tolerancia a null/undefined.
  assert.deepEqual(
    idsOf(filterSeries(series, { query: "  DAN ERICKSON  " })),
    ["s1", "s2", "s3"]
  );
  // Query vacía: sin filtro.
  assert.deepEqual(filterSeries(series, { query: "" }), series);
  // No regresión por título.
  assert.deepEqual(idsOf(filterSeries(series, { query: "severance" })), ["s1"]);
});
