// =============================================================
// T5 (search-by-creator) — AC-SBC-4 (REQ-SBC-3, verificación):
// `booksState.js` ya busca por autor y `vinylsState.js` por artista.
// No se modifica su lógica; este test congela el comportamiento.
// Módulos puros sin importaciones externas: sin DOM, sin red.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import { filterBooks } from "../../js/books/booksState.js";
import { filterVinyls } from "../../js/vinyls/vinylsState.js";

/* ------------------------------------------------------------------ */
/* AC-SBC-4 — Libros: búsqueda por autor                                */
/* ------------------------------------------------------------------ */

test("AC-SBC-4 · buscar «le guin» en Libros devuelve el libro de Ursula K. Le Guin exactamente una vez y las búsquedas por título no cambian", () => {
  const books = [
    {
      id: "b1",
      title: "La mano izquierda de la oscuridad",
      authors: ["Ursula K. Le Guin"],
    },
    { id: "b2", title: "Ficción", authors: ["Borges"] },
    // Título que contiene la query del autor: unión sin duplicados.
    { id: "b3", title: "Le Guin: una vida", authors: ["Ana Pérez"] },
  ];

  const byAuthor = filterBooks(books, { query: "le guin" });
  assert.deepEqual(
    byAuthor.map((book) => book.id),
    ["b1", "b3"],
    "autor matcheado y unión sin duplicados"
  );

  // No regresión: la búsqueda por título sigue igual que antes.
  assert.deepEqual(
    filterBooks(books, { query: "ficción" }).map((book) => book.id),
    ["b2"]
  );
  assert.deepEqual(
    filterBooks(books, { query: "oscuridad" }).map((book) => book.id),
    ["b1"]
  );

  // Case-insensitive + trim + query vacía sin filtro.
  assert.deepEqual(
    filterBooks(books, { query: "  LE GUIN " }).map((book) => book.id),
    ["b1", "b3"]
  );
  assert.deepEqual(filterBooks(books, { query: "" }).length, books.length);
});

/* ------------------------------------------------------------------ */
/* AC-SBC-4 — Vinilos: búsqueda por artista                             */
/* ------------------------------------------------------------------ */

test("AC-SBC-4 · buscar «miles» en Vinilos devuelve el vinilo de Miles Davis exactamente una vez y las búsquedas por título no cambian", () => {
  const vinyls = [
    { id: "v1", title: "Kind of Blue", artist: "Miles Davis" },
    { id: "v2", title: "A Love Supreme", artist: "John Coltrane" },
    // Título que contiene la query del artista: unión sin duplicados.
    { id: "v3", title: "Miles Ahead", artist: "Gil Evans" },
  ];

  const byArtist = filterVinyls(vinyls, { query: "miles" });
  assert.deepEqual(
    byArtist.map((vinyl) => vinyl.id),
    ["v1", "v3"],
    "artista matcheado y unión sin duplicados"
  );

  // No regresión: la búsqueda por título sigue igual que antes.
  assert.deepEqual(
    filterVinyls(vinyls, { query: "kind of blue" }).map((v) => v.id),
    ["v1"]
  );
  assert.deepEqual(
    filterVinyls(vinyls, { query: "love supreme" }).map((v) => v.id),
    ["v2"]
  );

  // Case-insensitive + trim + query vacía sin filtro.
  assert.deepEqual(
    filterVinyls(vinyls, { query: "  MILES " }).map((v) => v.id),
    ["v1", "v3"]
  );
  assert.equal(filterVinyls(vinyls, { query: "" }).length, vinyls.length);
});
