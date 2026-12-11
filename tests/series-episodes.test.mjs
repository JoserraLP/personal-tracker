// REQ-CX01 / ALG-CX01 — Pipeline puro de filtrado de episodios (series).
//
// Cubre:
// - Q-CX02: caso positivo y negativo para cada regla ALG-CX01-R1..R4.
// - AC-CX01: temporada con solo episodios «TBA» no genera opción de temporada.
// - REQ-CX01: pureza y determinismo del pipeline (sin efectos DOM).
// - NFR-CX01: 500 episodios filtrados en < 50 ms (performance.now()).

import assert from "node:assert/strict";
import test from "node:test";
import { performance } from "node:perf_hooks";

import {
  isPlaceholderEpisode,
  filteredEpisodeRows,
  validSeasonNumbers,
} from "../js/series/seriesState.js";

/** Crea una fila de episodio válida con valores por defecto. */
function row(overrides = {}) {
  return {
    id: "ep-1",
    season: 1,
    episodeNumber: 1,
    title: "Piloto",
    airDate: "2024-01-01",
    synopsis: "Sinopsis de muestra.",
    ...overrides,
  };
}

/** Suma de filas agrupadas por temporada. */
function totalRows(bySeason) {
  let total = 0;
  for (const episodes of bySeason.values()) total += episodes.length;
  return total;
}

// ---------------------------------------------------------------------------
// AC-CX01 — Temporada con solo episodios «TBA» ⇒ sin opción de temporada.
// ---------------------------------------------------------------------------
test("AC-CX01 · temporada solo con episodios «TBA» no aparece en las opciones", () => {
  const rows = [
    row({ id: "s1-e1", season: 1, title: "Piloto" }),
    row({ id: "s2-e1", season: 2, title: "TBA", airDate: null, synopsis: "" }),
    row({ id: "s2-e2", season: 2, title: "to be announced", airDate: null, synopsis: "" }),
    row({ id: "s2-e3", season: 2, title: "TbA", airDate: null, synopsis: "" }),
  ];

  const bySeason = filteredEpisodeRows(rows);

  // Positivo: la temporada 2 (solo TBA) no genera opción de temporada.
  assert.equal(bySeason.has(2), false);
  assert.deepEqual(validSeasonNumbers(rows), [1]);

  // Negativo: una temporada con al menos un episodio válido sí aparece,
  // y sus filas TBA quedan fuera del listado.
  const mixed = [
    row({ id: "s3-e1", season: 3, title: "TBA", airDate: null, synopsis: "" }),
    row({ id: "s3-e2", season: 3, episodeNumber: 2, title: "El final" }),
  ];
  const mixedBySeason = filteredEpisodeRows(mixed);
  assert.deepEqual([...mixedBySeason.keys()], [3]);
  assert.deepEqual(
    mixedBySeason.get(3).map((ep) => ep.id),
    ["s3-e2"],
  );
});

// ---------------------------------------------------------------------------
// ALG-CX01-R1 — Título vacío.
// ---------------------------------------------------------------------------
test("REQ-CX01 · ALG-CX01-R1 título vacío: positivo y negativo", () => {
  // Positivo: se descarta.
  assert.equal(isPlaceholderEpisode(row({ title: "" })), true);
  assert.equal(isPlaceholderEpisode(row({ title: "     " })), true);

  // Negativo: un título con contenido se conserva.
  assert.equal(isPlaceholderEpisode(row({ title: "  Piloto  " })), false);
});

// ---------------------------------------------------------------------------
// ALG-CX01-R2 — «TBA» / «To Be Announced» (case-insensitive).
// ---------------------------------------------------------------------------
test("REQ-CX01 · ALG-CX01-R2 TBA / To Be Announced: positivo y negativo", () => {
  // Positivo: se descarta sin distinguir mayúsculas ni espacios.
  const placeholders = [
    "TBA",
    "tba",
    "  TbA  ",
    "To Be Announced",
    "TO BE ANNOUNCED",
    "to   be   announced",
  ];
  for (const title of placeholders) {
    assert.equal(isPlaceholderEpisode(row({ title })), true, `debería descartar «${title}»`);
  }

  // Negativo: títulos que solo se parecen se conservan.
  assert.equal(isPlaceholderEpisode(row({ title: "TBA: parte 2" })), false);
  assert.equal(isPlaceholderEpisode(row({ title: "The Bad Batch" })), false);
});

// ---------------------------------------------------------------------------
// ALG-CX01-R3 — «Episodio N» sin airDate Y sin synopsis.
// ---------------------------------------------------------------------------
test("REQ-CX01 · ALG-CX01-R3 «Episodio N» sin fecha y sin sinopsis: positivo y negativo", () => {
  // Positivo: sin fecha y sin sinopsis ⇒ descartado.
  assert.equal(
    isPlaceholderEpisode(row({ title: "Episodio 12", airDate: null, synopsis: "" })),
    true,
  );
  assert.equal(
    isPlaceholderEpisode(row({ title: "episodio 7", airDate: null, synopsis: "   " })),
    true,
  );
  assert.equal(
    isPlaceholderEpisode(row({ title: "  Episodio 3  ", airDate: "", synopsis: "" })),
    true,
  );

  // Negativo: con fecha O con sinopsis se conserva; o no cumple el regex.
  assert.equal(
    isPlaceholderEpisode(row({ title: "Episodio 12", airDate: "2024-05-06", synopsis: "" })),
    false,
  );
  assert.equal(
    isPlaceholderEpisode(row({ title: "Episodio 12", airDate: null, synopsis: "Algo ocurre." })),
    false,
  );
  assert.equal(
    isPlaceholderEpisode(row({ title: "Episodio final", airDate: null, synopsis: "" })),
    false,
  );
});

// ---------------------------------------------------------------------------
// ALG-CX01-R4 — Temporada con 0 episodios válidos ⇒ ausente.
// ---------------------------------------------------------------------------
test("REQ-CX01 · ALG-CX01-R4 temporada con 0 episodios válidos: positivo y negativo", () => {
  const rows = [
    row({ id: "v1", season: 1, title: "Uno" }),
    row({ id: "p1", season: 2, title: "" }),
    row({ id: "p2", season: 2, title: "TBA", airDate: null, synopsis: "" }),
    row({ id: "p3", season: 2, title: "Episodio 9", airDate: null, synopsis: "" }),
  ];

  const bySeason = filteredEpisodeRows(rows);

  // Positivo: la temporada 2 queda oculta (ni en el Map ni en la lista).
  assert.equal(bySeason.has(2), false);
  assert.deepEqual(validSeasonNumbers(rows), [1]);

  // Negativo: la temporada 1 (con episodio válido) permanece.
  assert.equal(bySeason.has(1), true);
  assert.deepEqual(
    bySeason.get(1).map((ep) => ep.id),
    ["v1"],
  );
});

// ---------------------------------------------------------------------------
// Q-CX02 — Cobertura de reglas: positivo + negativo por regla.
// ---------------------------------------------------------------------------
test("Q-CX02 · cada regla ALG-CX01-R1..R4 tiene caso positivo y negativo", () => {
  const cases = [
    {
      rule: "ALG-CX01-R1",
      discard: row({ title: "   " }),
      keep: row({ title: "Piloto" }),
    },
    {
      rule: "ALG-CX01-R2",
      discard: row({ title: "to be announced", airDate: null, synopsis: "" }),
      keep: row({ title: "TBA (pendiente de fecha)" }),
    },
    {
      rule: "ALG-CX01-R3",
      discard: row({ title: "Episodio 3", airDate: null, synopsis: "" }),
      keep: row({ title: "Episodio 3", airDate: "2024-02-02", synopsis: "" }),
    },
  ];

  for (const { rule, discard, keep } of cases) {
    assert.equal(isPlaceholderEpisode(discard), true, `${rule}: caso positivo`);
    assert.equal(isPlaceholderEpisode(keep), false, `${rule}: caso negativo`);
  }

  // R4: positivo (temporada sin válidos ausente) y negativo (temporada
  // con válidos presente).
  const r4Rows = [
    row({ id: "r4-a", season: 1, title: "TBA", airDate: null, synopsis: "" }),
    row({ id: "r4-b", season: 2, title: "Válido" }),
  ];
  const r4Map = filteredEpisodeRows(r4Rows);
  assert.equal(r4Map.has(1), false, "ALG-CX01-R4: caso positivo");
  assert.equal(r4Map.has(2), true, "ALG-CX01-R4: caso negativo");
  assert.deepEqual(validSeasonNumbers(r4Rows), [2]);
});

// ---------------------------------------------------------------------------
// REQ-CX01 — Pureza y determinismo (sin mutación, sin DOM, repetible).
// ---------------------------------------------------------------------------
test("REQ-CX01 · pipeline puro y determinista: no muta la entrada y es repetible", () => {
  const rows = [
    row({ id: "c", season: 3, episodeNumber: 1, title: "Tercera" }),
    row({ id: "a", season: 1, episodeNumber: 2, title: "Segunda" }),
    row({ id: "b", season: 1, episodeNumber: 1, title: "Primera" }),
    row({ id: "t", season: 3, episodeNumber: 2, title: "TBA", airDate: null, synopsis: "" }),
  ];
  const snapshot = structuredClone(rows);

  const first = filteredEpisodeRows(rows);
  const second = filteredEpisodeRows(rows);

  // La entrada no se muta.
  assert.deepEqual(rows, snapshot);

  // Resultados deterministas: mismo orden de temporadas y episodios.
  assert.deepEqual([...first.keys()], [...second.keys()]);
  assert.deepEqual([...first.keys()], [1, 3]);
  assert.deepEqual(
    first.get(1).map((ep) => ep.id),
    ["b", "a"],
  );
  assert.deepEqual([...second.keys()], [...first.keys()]);
  for (const season of first.keys()) {
    assert.deepEqual(first.get(season), second.get(season));
  }

  // Los arrays devueltos son nuevos: mutar el resultado no afecta a la
  // entrada ni a llamadas posteriores.
  first.get(1).push(row({ id: "mutado" }));
  assert.deepEqual(rows, snapshot);
  assert.equal(filteredEpisodeRows(rows).get(1).length, 2);

  // validSeasonNumbers también es puro y estable.
  assert.deepEqual(validSeasonNumbers(rows), [1, 3]);
  assert.deepEqual(validSeasonNumbers(rows), validSeasonNumbers(rows));
  assert.deepEqual(rows, snapshot);
});

// ---------------------------------------------------------------------------
// NFR-CX01 — 500 episodios filtrados en < 50 ms.
// ---------------------------------------------------------------------------
test("NFR-CX01 · filtrar 500 episodios en < 50 ms", () => {
  const rows = [];
  for (let i = 0; i < 500; i += 1) {
    const placeholder = i % 5 === 0;
    rows.push(
      row({
        id: `ep-${i}`,
        season: (i % 10) + 1,
        episodeNumber: Math.floor(i / 10) + 1,
        title: placeholder ? "TBA" : `Episodio ${i}`,
        airDate: placeholder ? null : "2024-01-01",
        synopsis: placeholder ? "" : "Sinopsis.",
      }),
    );
  }

  // Calentamiento (JIT) fuera de la medición.
  filteredEpisodeRows(rows);

  const started = performance.now();
  const bySeason = filteredEpisodeRows(rows);
  const seasons = validSeasonNumbers(rows);
  const elapsed = performance.now() - started;

  // 100 de 500 episodios son «TBA» ⇒ quedan 400 válidos repartidos por
  // temporadas (todas conservan al menos un episodio válido).
  assert.equal(totalRows(bySeason), 400);
  assert.deepEqual(seasons, [...bySeason.keys()]);
  assert.ok(elapsed < 50, `NFR-CX01 incumplido: ${elapsed.toFixed(2)} ms >= 50 ms`);
});
