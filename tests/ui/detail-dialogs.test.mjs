// T-U19 (issue #270) - QA de los diálogos de detalle para AC-U05, AC-U06,
// AC-U07, Q-U01 y Q-U02 (delta ui-mobile-cards-unification).
//
// Como `index.html` y las vistas importan Firebase, se verifica su código
// fuente con `readFileSync` (patrón de `tests/games/gamesView.test.mjs`).
// Sin red, sin mocks de DOM.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const htmlSrc = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const moviesSrc = readFileSync(
  new URL("../../js/movies/moviesView.js", import.meta.url),
  "utf8"
);
const seriesSrc = readFileSync(
  new URL("../../js/series/seriesView.js", import.meta.url),
  "utf8"
);
const gamesSrc = readFileSync(
  new URL("../../js/games/gamesView.js", import.meta.url),
  "utf8"
);
const booksSrc = readFileSync(
  new URL("../../js/books/booksView.js", import.meta.url),
  "utf8"
);
const experiencesSrc = readFileSync(
  new URL("../../js/experiences/experiencesView.js", import.meta.url),
  "utf8"
);

/**
 * Body of a top-level function, from its signature to the closing `}` at
 * column 0.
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

/** The 4 dialogs with long catalog text. */
const DIALOGS = ["movie", "series", "game", "book"];

/* ------------------------------------------------------------------ */
/* AC-U05 - bloque de seguimiento antes que la sinopsis                */
/* ------------------------------------------------------------------ */

test("AC-U05 - tracking block appears before the synopsis details in the 4 dialogs", () => {
  for (const name of DIALOGS) {
    const dialogStart = htmlSrc.indexOf(`<dialog id="${name}-detail"`);
    assert.notEqual(dialogStart, -1, `falta <dialog id="${name}-detail">`);
    const dialogEnd = htmlSrc.indexOf("</dialog>", dialogStart);
    assert.notEqual(dialogEnd, -1, `diálogo ${name}-detail sin cerrar`);
    const dialog = htmlSrc.slice(dialogStart, dialogEnd);

    const trackingAt = dialog.indexOf(
      `aria-labelledby="${name}-detail-tracking-heading"`
    );
    assert.notEqual(
      trackingAt,
      -1,
      `falta el bloque de seguimiento ${name}-detail__block`
    );
    const synopsisAt = dialog.indexOf(
      `<details class="${name}-detail__synopsis">`
    );
    assert.notEqual(
      synopsisAt,
      -1,
      `falta <details class="${name}-detail__synopsis">`
    );

    assert.ok(
      trackingAt < synopsisAt,
      `${name}-detail: el bloque de datos personales debe ir ANTES que la sinopsis`
    );
  }
});

/* ------------------------------------------------------------------ */
/* AC-U06 - details colapsable cerrado por defecto + Q-U01             */
/* ------------------------------------------------------------------ */

test("AC-U06 - synopsis is a closed <details> with the right summary and inner id", () => {
  const expectations = [
    ["movie", "Sinopsis", "movie-detail-overview"],
    ["series", "Sinopsis", "series-detail-overview"],
    ["game", "Sinopsis", "game-detail-overview"],
    ["book", "Descripción", "book-detail-description"],
  ];

  for (const [name, summary, innerId] of expectations) {
    const detailsTag = `<details class="${name}-detail__synopsis">`;
    const at = htmlSrc.indexOf(detailsTag);
    assert.notEqual(at, -1, `falta ${detailsTag}`);

    // The opening tag must NOT carry the `open` attribute.
    assert.equal(
      htmlSrc.includes(`<details class="${name}-detail__synopsis" open`),
      false,
      `${name}-detail__synopsis no debe estar abierto por defecto`
    );
    assert.equal(
      htmlSrc.includes(`<details class="${name}-detail__synopsis" open>`),
      false,
      `${name}-detail__synopsis sin atributo open`
    );

    const end = htmlSrc.indexOf("</details>", at);
    assert.notEqual(end, -1, `${name}-detail__synopsis sin cerrar`);
    const block = htmlSrc.slice(at, end);

    assert.ok(
      block.includes(`<summary>${summary}</summary>`),
      `${name}: summary «${summary}» (acentuado) dentro del details`
    );
    assert.ok(
      block.includes(`id="${innerId}"`),
      `#${innerId} conservado dentro de su <details>`
    );
  }

  // Resúmenes: «Sinopsis» ×3 + «Descripción» ×1 (acentuada).
  const count = (needle) => htmlSrc.split(needle).length - 1;
  assert.equal(count("<summary>Sinopsis</summary>"), 3, "Sinopsis ×3");
  assert.equal(count("<summary>Descripción</summary>"), 1, "Descripción ×1");
});

test("Q-U01 - #book-detail-description is the only catalog long block of book-detail", () => {
  const dialogStart = htmlSrc.indexOf('<dialog id="book-detail"');
  assert.notEqual(dialogStart, -1, "falta <dialog id=\"book-detail\">");
  const dialogEnd = htmlSrc.indexOf("</dialog>", dialogStart);
  const dialog = htmlSrc.slice(dialogStart, dialogEnd);

  // Exactly one <details> (the collapsible description) in the dialog.
  const detailsCount = dialog.split("<details").length - 1;
  assert.equal(detailsCount, 1, "book-detail tiene un solo bloque largo colapsable");

  // The description id lives inside that single details…
  const at = dialog.indexOf('<details class="book-detail__synopsis">');
  const end = dialog.indexOf("</details>", at);
  const block = dialog.slice(at, end);
  assert.ok(block.includes('id="book-detail-description"'));

  // …and it is the only occurrence of the id in the whole document.
  assert.equal(
    htmlSrc.split('id="book-detail-description"').length - 1,
    1,
    "#book-detail-description es el único bloque largo de catálogo"
  );
  // No other long catalog block (e.g. an overview) in book-detail.
  assert.equal(
    dialog.includes("book-detail-overview"),
    false,
    "sin otro bloque largo de catálogo en book-detail"
  );
});

/* ------------------------------------------------------------------ */
/* AC-U07 - avisos compactos, botones de alta cableados, role=status   */
/* ------------------------------------------------------------------ */

test("AC-U07 - hint constants keep their names with the compact text, old long texts gone", () => {
  const compact = "No está en tu biblioteca";

  // Names preserved in the 4 modules.
  assert.match(moviesSrc, /const DETAIL_CATALOG_HINT =/);
  assert.match(seriesSrc, /const DETAIL_CATALOG_HINT =/);
  assert.match(gamesSrc, /const DETAIL_CATALOG_HINT =/);
  assert.match(booksSrc, /const DETAIL_NOT_IN_LIBRARY_MESSAGE =/);

  // Each constant holds exactly the compact badge text.
  assert.match(
    moviesSrc,
    new RegExp(`const DETAIL_CATALOG_HINT = ["']${compact}["'];`),
    "movies: texto compacto"
  );
  assert.match(
    seriesSrc,
    new RegExp(`const DETAIL_CATALOG_HINT = ["']${compact}["'];`),
    "series: texto compacto"
  );
  assert.match(
    gamesSrc,
    new RegExp(`const DETAIL_CATALOG_HINT = ["']${compact}["'];`),
    "games: texto compacto"
  );
  assert.match(
    booksSrc,
    new RegExp(`const DETAIL_NOT_IN_LIBRARY_MESSAGE = ["']${compact}["'];`),
    "books: texto compacto"
  );

  // The old long texts are gone (they lived in HEAD before this delta).
  const oldLongTexts = [
    ["movies", moviesSrc, "añádela desde el catálogo"],
    ["movies", moviesSrc, "Esta película no está en tu biblioteca"],
    ["series", seriesSrc, "Esta serie todavía no está en tu biblioteca"],
    ["games", gamesSrc, "Este juego no está en tu biblioteca"],
    ["books", booksSrc, "Este libro todavía no está en tu biblioteca"],
  ];
  for (const [module, src, text] of oldLongTexts) {
    assert.equal(
      src.includes(text),
      false,
      `${module}: debe desaparecer el texto largo «${text}»`
    );
  }
});

test("AC-U07 - add buttons #*-detail-add wired to the catalog add flow, role=status kept", () => {
  const compact = "No está en tu biblioteca";

  // --- movies: #movie-detail-add -> handleDetailAddClick -> addCatalogMovie
  assert.ok(moviesSrc.includes('addButton.id = "movie-detail-add"'), "id #movie-detail-add");
  assert.match(
    moviesSrc,
    /addButton\.addEventListener\("click", handleDetailAddClick\)/,
    "movies: click cableado"
  );
  const movieAdd = fnBody(moviesSrc, "async function handleDetailAddClick()");
  assert.ok(movieAdd.includes("addCatalogMovie(raw)"), "movies: addCatalogMovie en el handler");
  assert.ok(moviesSrc.includes("return addFromTmdb(raw);"), "movies: addFromTmdb compartido");
  const movieHint = fnBody(moviesSrc, "function ensureDetailHintNode()");
  assert.ok(movieHint.includes('node.setAttribute("role", "status")'), "movies: role=status");
  assert.ok(movieHint.includes("DETAIL_CATALOG_HINT"), "movies: badge con el aviso compacto");

  // --- series: #series-detail-add -> handleDetailAddSeries -> addSeriesToLibrary
  assert.ok(seriesSrc.includes('addButton.id = "series-detail-add"'), "id #series-detail-add");
  assert.match(
    seriesSrc,
    /addButton\.addEventListener\("click", handleDetailAddSeries\)/,
    "series: click cableado"
  );
  const seriesAdd = fnBody(seriesSrc, "async function handleDetailAddSeries()");
  assert.ok(
    seriesAdd.includes("addSeriesToLibrary(payload, title)"),
    "series: addSeriesToLibrary en el handler"
  );
  assert.ok(seriesSrc.includes("await addFromTmdb(payload);"), "series: addFromTmdb compartido");
  const seriesNodes = fnBody(seriesSrc, "function ensureDetailNodes()");
  assert.ok(
    seriesNodes.includes('detailHintNode.setAttribute("role", "status")'),
    "series: role=status"
  );
  assert.ok(seriesNodes.includes("DETAIL_CATALOG_HINT"), "series: badge con el aviso compacto");

  // --- games: #game-detail-add -> handleDetailAdd -> addCatalogGameToLibrary
  assert.ok(gamesSrc.includes("button.id = 'game-detail-add'"), "id #game-detail-add");
  assert.match(
    gamesSrc,
    /on\(button, 'click', \(\) => \{\s*\n\s*void handleDetailAdd\(\);/,
    "games: click cableado"
  );
  const gameAdd = fnBody(gamesSrc, "async function handleDetailAdd()");
  assert.ok(
    gameAdd.includes("addCatalogGameToLibrary(raw, rawgId)"),
    "games: addCatalogGameToLibrary en el handler"
  );
  assert.ok(gamesSrc.includes("await addFromRawg({"), "games: addFromRawg compartido");
  const gameHint = fnBody(gamesSrc, "function ensureDetailHintNode()");
  assert.ok(
    gameHint.includes("node.setAttribute('role', 'status')"),
    "games: role=status"
  );
  assert.ok(gameHint.includes("DETAIL_CATALOG_HINT"), "games: badge con el aviso compacto");

  // --- books: #book-detail-add -> handleDetailAdd -> addCatalogItemToLibrary
  assert.ok(booksSrc.includes('button.id = "book-detail-add"'), "id #book-detail-add");
  assert.match(
    booksSrc,
    /on\(els\.detailAdd, "click", \(\) => \{\s*\n\s*void handleDetailAdd\(\);/,
    "books: click cableado"
  );
  const bookAdd = fnBody(booksSrc, "async function handleDetailAdd()");
  assert.ok(
    bookAdd.includes("addCatalogItemToLibrary(item)"),
    "books: addCatalogItemToLibrary en el handler"
  );
  assert.ok(
    booksSrc.includes("await addFromCatalog(item, snapshot);"),
    "books: addFromCatalog compartido"
  );
  const bookHint = fnBody(booksSrc, "function ensureDetailHintNode()");
  assert.ok(bookHint.includes('hint.setAttribute("role", "status")'), "books: role=status");
  assert.ok(bookHint.includes("DETAIL_NOT_IN_LIBRARY_MESSAGE"), "books: badge con el aviso");

  // Compact text present in the 4 modules.
  for (const [name, src] of [
    ["movies", moviesSrc],
    ["series", seriesSrc],
    ["games", gamesSrc],
    ["books", booksSrc],
  ]) {
    assert.ok(src.includes(compact), `${name}: texto compacto «${compact}»`);
    assert.ok(src.includes("Añadir a biblioteca"), `${name}: etiqueta del botón`);
  }
});

/* ------------------------------------------------------------------ */
/* Q-U02 - #experience-notes editable en experiencesView              */
/* ------------------------------------------------------------------ */

test("Q-U02 - #experience-notes is an editable textarea bound to the notes field", () => {
  // The dialog that hosts the form exists.
  assert.ok(htmlSrc.includes('<dialog id="experience-dialog"'), "#experience-dialog en index.html");

  // createTextarea builds a real <textarea> (editable, not readonly).
  const create = fnBody(experiencesSrc, "function createTextarea(options)");
  assert.ok(create.includes('document.createElement("textarea")'), "crea un <textarea>");
  assert.ok(create.includes("textarea.id = options.id"), "asigna el id pasado");
  assert.equal(/readOnly|readonly|disabled/.test(create), false, "sin readonly/disabled");

  // The notes field uses that helper with id #experience-notes and field notes.
  const at = experiencesSrc.indexOf('id: "experience-notes"');
  assert.notEqual(at, -1, "#experience-notes creado en experiencesView");
  const call = experiencesSrc.slice(at, at + 200);
  assert.ok(call.includes('field: "notes"'), "vinculado al campo notes");
  assert.ok(
    experiencesSrc.slice(Math.max(0, at - 120), at).includes("createTextarea"),
    "creado con createTextarea"
  );
});
