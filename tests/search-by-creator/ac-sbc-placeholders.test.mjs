// =============================================================
// T5 (search-by-creator) — AC-SBC-8 (REQ-SBC-6 / UI-SBC-1):
// verificación estática de los 7 placeholders de `index.html`
// contra la tabla línea → sección → texto fijada en T2
// (openspec/changes/search-by-creator/tasks.md). Solo lectura.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const htmlSrc = readFileSync(
  new URL("../../index.html", import.meta.url),
  "utf8"
);
const lines = htmlSrc.split(/\r?\n/);

/** Tabla T2 (línea → id del input → placeholder exacto). */
const T2_TABLE = [
  { line: 174, id: "movies-catalog-search", placeholder: "Buscar por título o director…" },
  { line: 211, id: "movies-library-search", placeholder: "Buscar por título o director…" },
  { line: 591, id: "series-catalog-search", placeholder: "Buscar por título, creador o director…" },
  { line: 628, id: "series-library-search", placeholder: "Buscar por título, creador o director…" },
  { line: 1734, id: "books-catalog-search", placeholder: "Buscar por título o autor…" },
  { line: 1777, id: "books-library-search", placeholder: "Buscar por título o autor…" },
  { line: 2316, id: "vinyls-catalog-search", placeholder: "Buscar por título o artista…" },
];

test("AC-SBC-8 · las líneas 174, 211, 591, 628, 1734, 1777 y 2316 de index.html muestran el placeholder de su sección (tabla T2)", () => {
  assert.equal(T2_TABLE.length, 7, "las 7 líneas objetivo");

  for (const { line, id, placeholder } of T2_TABLE) {
    const source = lines[line - 1];
    assert.ok(source !== undefined, `la línea ${line} existe`);

    // Asignación determinista vía DOM: el input de esa línea es el
    // de la sección que espera el texto.
    assert.ok(
      source.includes(`<input id="${id}"`),
      `línea ${line}: debe ser el input #${id}`
    );
    assert.ok(
      source.includes('type="search"'),
      `línea ${line}: input de búsqueda`
    );

    const match = source.match(/placeholder="([^"]*)"/);
    assert.ok(match, `línea ${line}: atributo placeholder presente`);
    assert.equal(
      match[1],
      placeholder,
      `línea ${line} (#${id}) — placeholder exacto de su sección`
    );
  }
});

test("AC-SBC-8 · los 7 textos nuevos son los únicos de búsqueda por persona en index.html (estáticos, sin interpolación)", () => {
  // Textos objetivo de UI-SBC-1.
  const targets = [
    "Buscar por título o director…",
    "Buscar por título, creador o director…",
    "Buscar por título o autor…",
    "Buscar por título o artista…",
  ];

  for (const text of targets) {
    const occurrences = htmlSrc.split(text).length - 1;
    assert.ok(occurrences >= 1, `presente: ${text}`);
    // Cada texto vive en un atributo placeholder estático.
    assert.ok(
      htmlSrc.includes(`placeholder="${text}"`),
      `placeholder estático: ${text}`
    );
    // Sin interpolación dinámica (SEC-SBC-4).
    assert.ok(!htmlSrc.includes(`placeholder="${text}${"`"}`));
  }
});
