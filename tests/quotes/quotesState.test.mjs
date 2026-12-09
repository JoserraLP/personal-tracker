// =============================================================
// Suite T-Q04 — módulo puro `js/quotes/quotesState.js`.
//
// Spec IDs: ALG-Q01 (ordenación createdAt desc, desempate id asc),
//           ALG-Q02 (filtro excluyente por kind), ALG-Q03 (búsqueda
//           substring case-insensitive compuesta con cualquier kind),
//           ALG-Q04 (contadores pre-filtro, helper puro),
//           AC-ALGQ1-1, AC-ALGQ2-1, AC-ALGQ3-1, AC-ALGQ4-1,
//           AC-Q05-2 (8 filtros con tildes es-ES, Música ⇒ music,
//           Favoritas ⇒ favorite === true), AC-REQQ03-2 (limpieza de
//           editingQuoteId / pendingDeleteQuoteId al cerrar diálogos).
//
// Sin red, sin DOM, sin mocks: el módulo es ESM puro y no importa
// nada. Solo `node:test` + `node:assert`.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  QUOTE_FILTER_OPTIONS,
  applyQuotesPipeline,
  closeQuotesConfirm,
  closeQuotesDialog,
  closeQuotesForm,
  computeQuotesCounts,
  countQuotesForFilter,
  createQuotesState,
  filterQuotes,
  getVisibleQuotes,
  normalizeQuotes,
  openQuotesForm,
  requestQuoteDelete,
  searchQuotes,
  setQuotesFilter,
  setQuotesSearchText,
  sortQuotes,
} from "../../js/quotes/quotesState.js";

// -------------------------------------------------------------
// Fixtures (fechas desordenadas, orígenes mezclados)
// -------------------------------------------------------------

const T1 = "2024-01-01T10:00:00.000Z";
const T2 = "2024-06-15T10:00:00.000Z";
const T3 = "2024-12-01T10:00:00.000Z";

/** Lista a propósito desordenada: t1, t3, t2 (AC-ALGQ1-1). */
const SHUFFLED_QUOTES = [
  { id: "c1", text: "Primera", sourceType: "book", favorite: false, createdAt: T1 },
  { id: "c3", text: "Tercera", sourceType: "music", favorite: false, createdAt: T3 },
  { id: "c2", text: "Segunda", sourceType: "movie", favorite: false, createdAt: T2 },
];

/** 3 citas: 2 `book` (una favorita) y 1 `music` no favorita (AC-ALGQ4-1). */
const MIXED_QUOTES = [
  {
    id: "b1",
    text: "el precio de la libertad",
    author: "Autor Libro",
    sourceType: "book",
    favorite: true,
    createdAt: T1,
  },
  {
    id: "b2",
    text: "Segundo libro",
    sourceType: "book",
    favorite: false,
    createdAt: T2,
  },
  {
    id: "m1",
    text: "Canción sin copyright",
    sourceTitle: "El precio de la fama",
    sourceType: "music",
    favorite: false,
    createdAt: T3,
  },
];

/** 3 citas ninguna favorita (AC-ALGQ2-1). */
const NOT_FAVORITE_QUOTES = [
  { id: "n1", text: "Una", sourceType: "movie", favorite: false, createdAt: T1 },
  { id: "n2", text: "Dos", sourceType: "series", favorite: false, createdAt: T2 },
  { id: "n3", text: "Tres", sourceType: "person", favorite: false, createdAt: T3 },
];

// -------------------------------------------------------------
// AC-ALGQ1-1 · ALG-Q01 — orden estable createdAt desc, id asc
// -------------------------------------------------------------

test("AC-ALGQ1-1 · sortQuotes ordena createdAt descendente sobre fechas desordenadas", () => {
  const sorted = sortQuotes(SHUFFLED_QUOTES);

  assert.deepEqual(
    sorted.map((quote) => quote.id),
    ["c3", "c2", "c1"],
    "AC-ALGQ1-1 · t3, t2, t1 (más reciente primero)"
  );
  assert.deepEqual(
    sorted.map((quote) => quote.createdAt.toISOString()),
    [T3, T2, T1],
    "AC-ALGQ1-1 · fechas en sentido descendente"
  );
  // La entrada no se muta (helper puro).
  assert.deepEqual(
    SHUFFLED_QUOTES.map((quote) => quote.id),
    ["c1", "c3", "c2"],
    "AC-ALGQ1-1 · la lista recibida queda intacta"
  );
});

test("AC-ALGQ1-1 · sortQuotes desempata por id ascendente a igualdad de createdAt", () => {
  const tied = [
    { id: "zeta", text: "Z", sourceType: "book", favorite: false, createdAt: T2 },
    { id: "alfa", text: "A", sourceType: "book", favorite: false, createdAt: T2 },
    { id: "beta", text: "B", sourceType: "book", favorite: false, createdAt: T2 },
  ];

  assert.deepEqual(
    sortQuotes(tied).map((quote) => quote.id),
    ["alfa", "beta", "zeta"],
    "AC-ALGQ1-1 · empate de fecha ⇒ id ascendente (estabilidad)"
  );

  // Mezclado con fechas distintas: primero la fecha, luego el id.
  const mixed = [
    { id: "aaa", text: "Vieja", sourceType: "book", favorite: false, createdAt: T1 },
    { id: "zzz", text: "Nueva", sourceType: "book", favorite: false, createdAt: T3 },
    { id: "bbb", text: "Nueva 2", sourceType: "book", favorite: false, createdAt: T3 },
  ];
  assert.deepEqual(
    sortQuotes(mixed).map((quote) => quote.id),
    ["bbb", "zzz", "aaa"],
    "AC-ALGQ1-1 · fecha desc primero; id asc solo en el empate"
  );
});

// -------------------------------------------------------------
// AC-Q05-2 · REQ-Q05 — conjunto exacto de 8 filtros con tildes
// -------------------------------------------------------------

test("AC-Q05-2 · QUOTE_FILTER_OPTIONS tiene exactamente 8 filtros con etiquetas es-ES", () => {
  assert.equal(QUOTE_FILTER_OPTIONS.length, 8, "AC-Q05-2 · exactamente 8 chips");

  assert.deepEqual(
    QUOTE_FILTER_OPTIONS.map((option) => option.label),
    ["Todos", "Películas", "Series", "Libros", "Personas", "Música", "Otros", "Favoritas"],
    "AC-Q05-2 · etiquetas en es-ES con tildes, en este orden"
  );

  assert.deepEqual(
    QUOTE_FILTER_OPTIONS.map((option) => option.id),
    ["all", "movie", "series", "book", "person", "music", "other", "favorites"],
    "AC-Q05-2 · ids = claves del contador de ALG-Q04"
  );

  // Ninguna etiqueta sin tilde donde la hay.
  const labels = QUOTE_FILTER_OPTIONS.map((option) => option.label).join("|");
  assert.doesNotMatch(labels, /Peliculas|Musica/u, "AC-Q05-2 · sin etiquetas aplanadas");
  assert.match(labels, /Películas/u, "AC-Q05-2 · «Películas» con tilde");
  assert.match(labels, /Música/u, "AC-Q05-2 · «Música» con tilde");
  assert.match(labels, /Favoritas/u, "AC-Q05-2 · «Favoritas»");

  // Cada opción lleva su filter interno coherente con su id.
  for (const option of QUOTE_FILTER_OPTIONS) {
    assert.equal(typeof option.filter.kind, "string", `AC-Q05-2 · ${option.id} tiene kind`);
  }
  assert.deepEqual(
    { ...QUOTE_FILTER_OPTIONS.find((option) => option.id === "all").filter },
    { kind: "all" }
  );
  assert.deepEqual(
    { ...QUOTE_FILTER_OPTIONS.find((option) => option.id === "music").filter },
    { kind: "sourceType", value: "music" }
  );
  assert.deepEqual(
    { ...QUOTE_FILTER_OPTIONS.find((option) => option.id === "favorites").filter },
    { kind: "favorites" }
  );
});

// -------------------------------------------------------------
// AC-Q05-2 · ALG-Q02 — Música ⇒ solo music; Favoritas ⇒ favorite
// -------------------------------------------------------------

test("AC-Q05-2 · el filtro Música solo devuelve sourceType \"music\"", () => {
  const musicFilter = QUOTE_FILTER_OPTIONS.find((option) => option.id === "music").filter;
  const result = filterQuotes(MIXED_QUOTES, musicFilter);

  assert.equal(result.length, 1, "AC-Q05-2 · solo la cita de música pasa");
  assert.ok(
    result.every((quote) => quote.sourceType === "music"),
    "AC-Q05-2 · ningún resultado con sourceType distinto de \"music\""
  );
  assert.deepEqual(
    result.map((quote) => quote.id),
    ["m1"]
  );
});

test("AC-Q05-2 · ninguna opción salvo Todos arrastra música no intencionada", () => {
  const quotes = [
    ...MIXED_QUOTES,
    { id: "p1", text: "Persona", sourceType: "person", favorite: true, createdAt: T1 },
    { id: "s1", text: "Serie", sourceType: "series", favorite: false, createdAt: T2 },
    { id: "o1", text: "Otro", sourceType: "other", favorite: false, createdAt: T3 },
    { id: "v1", text: "Película", sourceType: "movie", favorite: false, createdAt: T1 },
  ];

  for (const option of QUOTE_FILTER_OPTIONS) {
    const result = filterQuotes(quotes, option.filter);

    if (option.id === "all") {
      assert.equal(result.length, quotes.length, "AC-Q05-2 · Todos sin filtro");
      continue;
    }

    if (option.id === "favorites") {
      assert.ok(
        result.every((quote) => quote.favorite === true),
        "AC-Q05-2 · Favoritas solo aplica favorite === true"
      );
      assert.ok(
        result.every((quote) => quote.favorite !== false),
        "AC-Q05-2 · ninguna cita favorite:false en Favoritas"
      );
      continue;
    }

    assert.ok(
      result.every((quote) => quote.sourceType === option.filter.value),
      `AC-Q05-2 · ${option.label} no arrastra orígenes ajenos`
    );
    if (option.filter.value !== "music") {
      assert.ok(
        result.every((quote) => quote.sourceType !== "music"),
        `AC-Q05-2 · ${option.label} no incluye música`
      );
    }
  }
});

// -------------------------------------------------------------
// AC-ALGQ2-1 · Favoritas con 3 favorite:false ⇒ lista vacía
// -------------------------------------------------------------

test("AC-ALGQ2-1 · Favoritas con 3 citas favorite:false devuelve la lista vacía", () => {
  const favoritesFilter = QUOTE_FILTER_OPTIONS.find(
    (option) => option.id === "favorites"
  ).filter;

  const result = filterQuotes(NOT_FAVORITE_QUOTES, favoritesFilter);
  assert.equal(result.length, 0, "AC-ALGQ2-1 · lista resultante vacía (estado vacío REQ-Q09)");

  // También a través del estado completo (pipeline de la vista).
  let state = createQuotesState({ quotes: NOT_FAVORITE_QUOTES });
  state = setQuotesFilter(state, favoritesFilter);
  assert.deepEqual(
    getVisibleQuotes(state),
    [],
    "AC-ALGQ2-1 · getVisibleQuotes muestra [] ⇒ estado vacío de favoritas"
  );
  assert.equal(hasEmptyFavoritesResult(state), true, "AC-ALGQ2-1 · sin resultados de favoritas");
});

/** Derivado simple: ¿el estado con Favoritas activo no tiene resultados? */
function hasEmptyFavoritesResult(state) {
  return state.filter.kind === "favorites" && getVisibleQuotes(state).length === 0;
}

// -------------------------------------------------------------
// AC-ALGQ3-1 · ALG-Q03 — búsqueda "El precio" case-insensitive
// -------------------------------------------------------------

test("AC-ALGQ3-1 · búsqueda \"El precio\" casa como substring en text/author/sourceTitle", () => {
  const quotes = normalizeQuotes([
    { id: "q1", text: "el precio de la libertad", sourceType: "book", favorite: false },
    { id: "q2", text: "Otra cita", author: "EL PRECIO del autor", sourceType: "movie", favorite: false },
    { id: "q3", text: "Sin coincidencia", sourceTitle: "El Precio De La Fama", sourceType: "music", favorite: false },
    { id: "q4", text: "Nada que ver", author: "Anónimo", sourceType: "other", favorite: false },
  ]);

  const result = searchQuotes(quotes, "El precio");

  assert.deepEqual(
    result.map((quote) => quote.id).sort(),
    ["q1", "q2", "q3"],
    "AC-ALGQ3-1 · case-insensitive en text, author y sourceTitle; substring, no igualdad exacta"
  );
  assert.ok(
    !result.some((quote) => quote.id === "q4"),
    "AC-ALGQ3-1 · quien no contiene el substring no pasa"
  );

  // Substring de verdad: aparece dentro de un campo más largo.
  assert.equal(searchQuotes([{ id: "x", text: "…el precio de la vida…", sourceType: "book", favorite: false }], "El precio").length, 1);
});

test("AC-ALGQ3-1 · la búsqueda compone con cualquier kind (incluido Favoritas)", () => {
  const quotes = normalizeQuotes([
    { id: "f1", text: "el precio de la libertad", sourceType: "book", favorite: true, createdAt: T2 },
    { id: "f2", text: "el precio de la fama", sourceType: "book", favorite: false, createdAt: T3 },
    { id: "f3", text: "otra el precio", sourceType: "music", favorite: true, createdAt: T1 },
    { id: "f4", text: "sin relación", sourceType: "book", favorite: true, createdAt: T2 },
  ]);

  // Búsqueda sola.
  assert.deepEqual(
    searchQuotes(quotes, "El precio").map((quote) => quote.id).sort(),
    ["f1", "f2", "f3"]
  );

  // Compuesta con kind "sourceType".
  const books = applyQuotesPipeline(quotes, {
    filter: { kind: "sourceType", value: "book" },
    searchText: "El precio",
  });
  assert.deepEqual(books.map((quote) => quote.id).sort(), ["f1", "f2"], "AC-ALGQ3-1 · compuesto con sourceType");

  // Compuesta con kind "favorites".
  const favorites = applyQuotesPipeline(quotes, {
    filter: { kind: "favorites" },
    searchText: "El precio",
  });
  assert.deepEqual(favorites.map((quote) => quote.id).sort(), ["f1", "f3"], "AC-ALGQ3-1 · compuesto con favorites");

  // Compuesta con kind "all" y orden del pipeline (orden → filtro → búsqueda).
  const all = applyQuotesPipeline(quotes, { filter: { kind: "all" }, searchText: "el precio" });
  assert.deepEqual(all.map((quote) => quote.id), ["f2", "f1", "f3"], "AC-ALGQ3-1 · pipeline ordenado createdAt desc");

  // El estado completo compone filtro + búsqueda.
  let state = createQuotesState({ quotes });
  state = setQuotesFilter(state, { kind: "favorites" });
  state = setQuotesSearchText(state, "El precio");
  assert.deepEqual(getVisibleQuotes(state).map((quote) => quote.id).sort(), ["f1", "f3"]);
});

// -------------------------------------------------------------
// AC-ALGQ4-1 · ALG-Q04 — contadores pre-filtro (helper puro)
// -------------------------------------------------------------

test("AC-ALGQ4-1 · contadores pre-filtro: Todos 3, Libros 2, Favoritas 1", () => {
  // 3 citas: 2 `book`, 1 de ellas favorita (+ la de música no favorita
  // se sustituye por el cómputo exacto del AC: 2 book / 1 favorita).
  const quotes = normalizeQuotes([
    { id: "b1", text: "Uno", sourceType: "book", favorite: true, createdAt: T1 },
    { id: "b2", text: "Dos", sourceType: "book", favorite: false, createdAt: T2 },
    { id: "p1", text: "Tres", sourceType: "person", favorite: false, createdAt: T3 },
  ]);

  const counts = computeQuotesCounts(quotes);

  assert.equal(counts.all, 3, "AC-ALGQ4-1 · Todos → 3");
  assert.equal(counts.book, 2, "AC-ALGQ4-1 · Libros → 2");
  assert.equal(counts.favorites, 1, "AC-ALGQ4-1 · Favoritas → 1");

  // Las 6 claves de sourceType existen aunque estén a 0.
  for (const sourceType of ["movie", "series", "book", "person", "music", "other"]) {
    assert.equal(typeof counts[sourceType], "number", `AC-ALGQ4-1 · contador ${sourceType} presente`);
  }
  assert.equal(counts.movie, 0);

  // countQuotesForFilter lee las mismas claves.
  assert.equal(countQuotesForFilter(quotes, { kind: "all" }), 3);
  assert.equal(countQuotesForFilter(quotes, { kind: "sourceType", value: "book" }), 2);
  assert.equal(countQuotesForFilter(quotes, { kind: "favorites" }), 1);
});

test("AC-ALGQ4-1 · los contadores no cambian tras filtrar (siempre la lista completa)", () => {
  const quotes = normalizeQuotes([
    { id: "b1", text: "Uno", sourceType: "book", favorite: true, createdAt: T1 },
    { id: "b2", text: "Dos", sourceType: "book", favorite: false, createdAt: T2 },
    { id: "p1", text: "Tres", sourceType: "person", favorite: false, createdAt: T3 },
  ]);

  const before = computeQuotesCounts(quotes);

  // Se filtra (cualquier kind) y se recalcula sobre la MISMA lista completa.
  const filteredFavorites = filterQuotes(quotes, { kind: "favorites" });
  const filteredBooks = filterQuotes(quotes, { kind: "sourceType", value: "book" });
  const afterFavorites = computeQuotesCounts(quotes);
  const afterBooks = computeQuotesCounts(quotes);

  assert.deepEqual(afterFavorites, before, "AC-ALGQ4-1 · idéntico tras filtrar Favoritas");
  assert.deepEqual(afterBooks, before, "AC-ALGQ4-1 · idéntico tras filtrar Libros");
  assert.equal(filteredFavorites.length, 1, "AC-ALGQ4-1 · el filtrado sí reduce la lista visible…");
  assert.equal(filteredBooks.length, 2, "AC-ALGQ4-1 · …pero el contador usa la lista completa");
  assert.equal(before.all, 3, "AC-ALGQ4-1 · Todos sigue en 3 aunque solo se vea 1");

  // La función no muta la entrada (helper puro).
  assert.equal(quotes.length, 3);
  assert.deepEqual(computeQuotesCounts([]), {
    all: 0,
    favorites: 0,
    movie: 0,
    series: 0,
    book: 0,
    person: 0,
    music: 0,
    other: 0,
  });
});

// -------------------------------------------------------------
// Limpieza de editingQuoteId / pendingDeleteQuoteId al cerrar
// -------------------------------------------------------------

test("AC-REQQ03-2 · cerrar #quotes-form limpia editingQuoteId sin tocar pendingDeleteQuoteId", () => {
  let state = createQuotesState({ quotes: SHUFFLED_QUOTES });
  state = openQuotesForm(state, "c2");
  state = requestQuoteDelete(state, "c3");

  assert.equal(state.editingQuoteId, "c2");
  assert.equal(state.pendingDeleteQuoteId, "c3");

  const closed = closeQuotesForm(state);

  assert.equal(closed.editingQuoteId, null, "limpieza de editingQuoteId al cerrar el diálogo");
  assert.equal(closed.pendingDeleteQuoteId, "c3", "pendingDeleteQuoteId intacto");
  assert.equal(state.editingQuoteId, "c2", "el estado recibido no se muta");

  // También vía closeQuotesDialog con el id con y sin "#".
  assert.equal(closeQuotesDialog(state, "#quotes-form").editingQuoteId, null);
  assert.equal(closeQuotesDialog(state, "quotes-form").editingQuoteId, null);
});

test("AC-REQQ03-2 · cerrar #quotes-confirm limpia pendingDeleteQuoteId sin tocar editingQuoteId", () => {
  let state = createQuotesState({ quotes: SHUFFLED_QUOTES });
  state = openQuotesForm(state, "c1");
  state = requestQuoteDelete(state, "c3");

  const closed = closeQuotesConfirm(state);

  assert.equal(closed.pendingDeleteQuoteId, null, "limpieza de pendingDeleteQuoteId al cerrar el diálogo");
  assert.equal(closed.editingQuoteId, "c1", "editingQuoteId intacto");
  assert.equal(state.pendingDeleteQuoteId, "c3", "el estado recibido no se muta");

  assert.equal(closeQuotesDialog(state, "#quotes-confirm").pendingDeleteQuoteId, null);
  assert.equal(closeQuotesDialog(state, "quotes-confirm").pendingDeleteQuoteId, null);

  // Un id de diálogo desconocido no borra nada.
  assert.equal(closeQuotesDialog(state, "#quotes-otro").pendingDeleteQuoteId, "c3");
  assert.equal(closeQuotesDialog(state, "#quotes-otro").editingQuoteId, "c1");
});

// -------------------------------------------------------------
// NFR · módulo puro (sin red, sin DOM)
// -------------------------------------------------------------

test("ALG-Q01..Q04 · quotesState.js es un módulo ESM puro (sin red ni DOM)", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../../js/quotes/quotesState.js", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(source, /^\s*import\s/m, "sin declaraciones import: cero dependencias");
  assert.doesNotMatch(
    source,
    /\bfetch\s*\(|XMLHttpRequest|indexedDB|localStorage|document\.|window\./,
    "sin red ni DOM"
  );
});
