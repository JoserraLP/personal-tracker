// T-U18 (issue #268) - QA de uniformidad de tarjetas móviles para
// REQ-U01, REQ-U02, REQ-U03, AC-U01, AC-U02, AC-U03, AC-U04 y AC-U13
// (spec delta: openspec/changes/ui-mobile-cards-unification/specs-delta.md).
//
// Patrón de `tests/games/gamesView.test.mjs`: aserciones sobre el texto
// fuente con `readFileSync` (sin DOM, sin red, sin mocks de módulos).
// Solo lectura: este test no toca ficheros de origen.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** @param {string} rel Ruta relativa de este fichero. @returns {string} */
function read(rel) {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

/** @param {string} rel @returns {Buffer} bytes crudos. */
function readBytes(rel) {
  return readFileSync(new URL(rel, import.meta.url));
}

/**
 * Cuerpos de todas las reglas planas cuyo selector empieza la línea y
 * va seguido de `{` (evita que un selector compuesto que termina en el
 * mismo texto, p. ej. `.wishlist-card[data-status] .wishlist-card-cover`,
 * se confunda con la regla principal).
 * @param {string} css
 * @param {string} selector
 * @returns {string[]}
 */
function ruleBodies(css, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|\\n)[^\\S\\n]*${esc}[^\\S\\n]*\\{`, "g");
  const bodies = [];
  let m;
  while ((m = re.exec(css)) !== null) {
    const open = css.indexOf("{", m.index);
    const close = css.indexOf("}", open);
    bodies.push(css.slice(open + 1, close));
    re.lastIndex = close + 1;
  }
  return bodies;
}

/**
 * Primer cuerpo de regla de `selector`, o lanza si no existe.
 * @param {string} css
 * @param {string} selector
 * @returns {string}
 */
function rule(css, selector) {
  const bodies = ruleBodies(css, selector);
  assert.ok(bodies.length > 0, `falta la regla: ${selector}`);
  return bodies[0];
}

/**
 * Quita comentarios de bloque y de línea para buscar en "código limpio".
 * @param {string} code
 * @returns {string}
 */
function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/**
 * Cuerpo de una función top-level (firma hasta el `}` a column 0),
 * patrón `fnBody` de `tests/games/gamesView.test.mjs`.
 * @param {string} source
 * @param {string} signature
 * @returns {string}
 */
function fnBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `falta la firma: ${signature}`);
  const end = source.indexOf("\n}", start);
  assert.notEqual(end, -1, `función sin cerrar: ${signature}`);
  return source.slice(start, end + 2);
}

/* Catálogo de las 7 categorías (REQ-U01). */
const MODULES = [
  {
    mod: "movies",
    sheet: "../../css/movies.css",
    item: ".movie-card",
    ratio: "2 / 3",
    ratioSelectors: [".movie-card__poster"],
    fitSelectors: [".movie-card__poster"],
    title: ".movie-card__title",
    subtitle: ".movie-card__year",
    view: "../../js/movies/moviesView.js",
    cardSigs: ["function buildCardModel(", "function createMovieCard("],
  },
  {
    mod: "series",
    sheet: "../../css/series.css",
    item: ".series-card",
    ratio: "2 / 3",
    ratioSelectors: [".series-card__poster"],
    fitSelectors: [".series-card__poster"],
    title: ".series-card__title",
    subtitle: ".series-card__year",
    view: "../../js/series/seriesView.js",
    cardSigs: ["function buildCardModel(", "function createSeriesCard("],
  },
  {
    mod: "games",
    sheet: "../../css/games.css",
    item: ".game-card",
    ratio: "3 / 4",
    ratioSelectors: [".game-card__cover"],
    fitSelectors: [".game-card__cover"],
    title: ".game-card__title",
    subtitle: ".game-card__year",
    view: "../../js/games/gamesView.js",
    cardSigs: ["function createGameCard("],
  },
  {
    mod: "books",
    sheet: "../../css/books.css",
    item: ".book-card",
    ratio: "2 / 3",
    ratioSelectors: [".book-card__cover"],
    fitSelectors: [".book-card__cover"],
    title: ".book-card__title",
    subtitle: ".book-card__author",
    view: "../../js/books/booksView.js",
    cardSigs: ["function createBookCard("],
  },
  {
    mod: "vinyls",
    sheet: "../../css/vinyls.css",
    item: ".vinyl-card",
    ratio: "1 / 1",
    ratioSelectors: [".vinyl-card__cover"],
    fitSelectors: [".vinyl-card__cover"],
    title: ".vinyl-card__title",
    subtitle: ".vinyl-card__artist",
    view: "../../js/vinyls/vinylsView.js",
    cardSigs: ["function createVinylCard("],
  },
  {
    mod: "wishlist",
    sheet: "../../css/wishlist.css",
    item: ".wishlist-card",
    ratio: "4 / 3",
    ratioSelectors: [".wishlist-card-cover-wrap"],
    fitSelectors: [".wishlist-card-cover"],
    title: ".wishlist-card-title",
    subtitle: ".wishlist-card-subtitle",
    view: "../../js/wishlist/wishlistView.js",
    cardSigs: ["function createCard("],
  },
  {
    mod: "experiences",
    sheet: "../../css/experiences.css",
    item: ".experience-card",
    ratio: "4 / 3",
    ratioSelectors: [".experience-card-photo"],
    fitSelectors: [".experience-card-image"],
    title: ".experience-card-title",
    subtitle: ".experience-card-subtitle",
    view: "../../js/experiences/experiencesView.js",
    cardSigs: ["function createCard("],
  },
];

const sheets = MODULES.map((m) => ({ ...m, css: read(m.sheet) }));
const htmlSrc = read("../../index.html");

/* ------------------------------------------------------------------ */
/* AC-U01 - height:100% y min-width:0 en el ítem de tarjeta           */
/* ------------------------------------------------------------------ */

test("AC-U01 - las 7 hojas declaran height:100% y min-width:0 en el ítem de tarjeta", () => {
  for (const m of sheets) {
    const bodies = ruleBodies(m.css, m.item);
    assert.ok(bodies.length > 0, `${m.mod}: falta la regla ${m.item}`);
    const ok = bodies.some(
      (b) => /height:\s*100%/.test(b) && /min-width:\s*0/.test(b)
    );
    assert.ok(
      ok,
      `${m.mod}: ${m.item} no declara height: 100% + min-width: 0 juntos`
    );
  }
});

/* ------------------------------------------------------------------ */
/* AC-U02 - aspect-ratio fijo + object-fit:cover por módulo           */
/* ------------------------------------------------------------------ */

test("AC-U02 - portada con aspect-ratio fijo y object-fit:cover por módulo", () => {
  for (const m of sheets) {
    for (const sel of m.ratioSelectors) {
      assert.match(
        rule(m.css, sel),
        new RegExp(`aspect-ratio:\\s*${m.ratio.replace(" ", "\\s*")}`),
        `${m.mod}: ${sel} debe declarar aspect-ratio: ${m.ratio}`
      );
    }
    for (const sel of m.fitSelectors) {
      assert.match(
        rule(m.css, sel),
        /object-fit:\s*cover/,
        `${m.mod}: ${sel} debe declarar object-fit: cover`
      );
    }
  }
});

/* ------------------------------------------------------------------ */
/* AC-U04 - truncado: ellipsis + overflow hidden; títulos clamp 2      */
/* ------------------------------------------------------------------ */

test("AC-U04 - título con -webkit-line-clamp:2 y ellipsis; subtítulo con ellipsis", () => {
  for (const m of sheets) {
    const title = rule(m.css, m.title);
    assert.match(
      title,
      /-webkit-line-clamp:\s*2/,
      `${m.mod}: ${m.title} debe limitar a 2 líneas`
    );
    assert.match(
      title,
      /text-overflow:\s*ellipsis/,
      `${m.mod}: ${m.title} debe declarar text-overflow: ellipsis`
    );
    assert.match(
      title,
      /overflow:\s*hidden/,
      `${m.mod}: ${m.title} debe declarar overflow: hidden`
    );

    const sub = rule(m.css, m.subtitle);
    assert.match(
      sub,
      /text-overflow:\s*ellipsis/,
      `${m.mod}: ${m.subtitle} debe declarar text-overflow: ellipsis`
    );
    assert.match(
      sub,
      /overflow:\s*hidden/,
      `${m.mod}: ${m.subtitle} debe declarar overflow: hidden`
    );
  }
});

/* ------------------------------------------------------------------ */
/* AC-U03 - sin texto largo en el exterior de la tarjeta              */
/* ------------------------------------------------------------------ */

test("AC-U03 - vistas y plantillas sin texto largo de tarjeta", () => {
  const banned =
    /experience-card-notes|experience-card-dates|wishlist-card-description/;

  // 1) Ninguna de las 7 vistas renderiza las clases eliminadas.
  for (const m of MODULES) {
    const src = read(m.view);
    assert.equal(
      src.match(banned),
      null,
      `${m.mod}: clases de texto largo presentes en la vista`
    );
  }

  // 2) index.html no las incluye tampoco.
  assert.equal(
    htmlSrc.match(banned),
    null,
    "index.html: clases de texto largo presentes"
  );

  // 3) Ningún path de render de tarjeta (create*Card/buildCardModel)
  //    emite sinopsis/descripción/overview (comentarios ignorados).
  const longText = /synopsis|description|overview|plot|summary/i;
  for (const m of MODULES) {
    const src = read(m.view);
    for (const sig of m.cardSigs) {
      const clean = stripComments(fnBody(src, sig));
      assert.equal(
        clean.match(longText),
        null,
        `${m.mod}: ${sig} renderiza texto largo en el exterior`
      );
    }
  }

  // 4) Las 5 plantillas de tarjeta de index.html tampoco.
  const cardTemplates = [
    ...htmlSrc.matchAll(/<template id="([^"]*-card-template)">/g),
  ].map((m) => m[1]);
  assert.deepEqual(cardTemplates.sort(), [
    "book-card-template",
    "game-card-template",
    "movie-card-template",
    "series-card-template",
    "vinyl-card-template",
  ]);
  for (const id of cardTemplates) {
    const start = htmlSrc.indexOf(`<template id="${id}">`);
    const end = htmlSrc.indexOf("</template>", start);
    const frag = htmlSrc.slice(start, end);
    assert.equal(
      frag.match(longText),
      null,
      `plantilla ${id}: renderiza texto largo`
    );
  }
});

/* ------------------------------------------------------------------ */
/* AC-U13 - UTF-8 sin BOM en los ficheros tocados                     */
/* ------------------------------------------------------------------ */

test("AC-U13 - las 7 hojas, index.html y las vistas están en UTF-8 sin BOM", () => {
  const touched = [
    ...MODULES.map((m) => m.sheet),
    "../../index.html",
    ...MODULES.map((m) => m.view),
  ];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (const rel of touched) {
    const bytes = readBytes(rel);
    assert.ok(
      !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf),
      `${rel}: contiene BOM UTF-8`
    );
    assert.doesNotThrow(
      () => decoder.decode(bytes),
      `${rel}: no es UTF-8 válido`
    );
  }
});
