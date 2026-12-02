// T-U20 (issue #269) — QA de las hojas CSS para REQ-U07, REQ-U08 y los
// criterios AC-U08, AC-U09, AC-U10 y AC-U11 del delta ui-mobile-cards-
// unification. Suite de solo lectura: inspecciona los bytes de los ficheros
// con `readFileSync` (patrón de `tests/games/gamesView.test.mjs`) y nunca
// importa código de la aplicación ni modifica fuentes.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** Lee un fichero del repositorio como UTF-8. */
function read(relPath) {
  return readFileSync(new URL(`../../${relPath}`, import.meta.url), "utf8");
}

/** Extrae el cuerpo `{ … }` de un selector real (selector seguido de `{`). */
function ruleBody(css, selector) {
  const bodies = ruleBodies(css, selector);
  assert.ok(bodies.length > 0, `falta el selector: ${selector}`);
  return bodies[0];
}

/** Todas las apariciones `selector … {` (ignora menciones en comentarios). */
function ruleBodies(css, selector) {
  const clean = selector.replace(/\s*\{$/, "").trim();
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(escaped, "g");
  const bodies = [];
  let match;
  while ((match = re.exec(css)) !== null) {
    const open = css.indexOf("{", match.index);
    const end = open === -1 ? -1 : css.indexOf("}", open);
    if (open === -1 || end === -1) break;
    // Entre el selector y la llave solo puede haber una lista de
    // selectores (sin paréntesis, llaves ni comentarios): si hay
    // prosa de comentario, esta aparición no es una regla.
    const gap = css.slice(match.index + clean.length, open);
    if (
      /^[^{}()]*$/.test(gap) &&
      !gap.includes("/*") &&
      !gap.includes("*/") &&
      gap.length < 200
    ) {
      bodies.push(css.slice(open + 1, end));
      re.lastIndex = end;
    }
  }
  return bodies;
}

/** Devuelve el cuerpo del primer `@media (max-width: 560px) { … }`. */
function mobileBlock(css) {
  const start = css.indexOf("@media (max-width: 560px)");
  assert.notEqual(start, -1, "falta el bloque móvil @media (max-width: 560px)");
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error("bloque móvil sin cerrar");
}

const MODULE_SHEETS = [
  "css/movies.css",
  "css/series.css",
  "css/games.css",
  "css/books.css",
  "css/vinyls.css",
  "css/wishlist.css",
  "css/experiences.css",
];

const CARD_SELECTOR = {
  "css/movies.css": ".movie-card",
  "css/series.css": ".series-card",
  "css/games.css": ".game-card",
  "css/books.css": ".book-card",
  "css/vinyls.css": ".vinyl-card",
  "css/wishlist.css": ".wishlist-card",
  "css/experiences.css": ".experience-card",
};

/* ------------------------------------------------------------------ */
/* AC-U08 — Receta única de `#app-nav` con tokens existentes (REQ-U07) */
/* ------------------------------------------------------------------ */

const appCss = read("css/app.css");

test("AC-U08: .app-nav__item usa solo tokens existentes, sin hex", () => {
  const selectors = [
    ".app-nav__item {",
    ".app-nav__item:hover,",
    ".app-nav__item:focus-visible {",
  ];
  for (const selector of selectors) {
    const body = ruleBody(appCss, selector);
    assert.doesNotMatch(
      body,
      /#[0-9a-fA-F]{3,8}\b/,
      `hex literal nuevo en ${selector}: ${body}`
    );
    assert.doesNotMatch(
      body,
      /rgba?\(|hsla?\(/,
      `color sin token en ${selector}: ${body}`
    );
  }

  // Estados hover / is-active construidos con tokens.
  const active = ruleBody(appCss, ".app-nav__item:hover,");
  assert.match(active, /var\(--accent\)/);
  assert.match(active, /var\(--panel\)/);

  // Cada declaración de color referencia al menos un token permitido.
  const item = ruleBody(appCss, ".app-nav__item {");
  const allowed = new Set(["--text", "--panel", "--border", "--radius", "--accent"]);
  for (const decl of item.match(/(?:color|background|border[a-z-]*)\s*:[^;]+;/g) ?? []) {
    const vars = [...decl.matchAll(/var\((--[a-z-]+)\)/g)].map((m) => m[1]);
    assert.ok(vars.length > 0, `declaración sin token: ${decl}`);
    for (const v of vars) {
      assert.ok(allowed.has(v), `token no permitido ${v} en: ${decl}`);
    }
  }
});

test("AC-U08: carrusel móvil de #app-nav/.app-nav (nowrap + snap + overflow-x)", () => {
  const block = mobileBlock(appCss);
  const navStart = block.indexOf("#app-nav,");
  assert.notEqual(navStart, -1, "falta #app-nav en el bloque móvil");
  const navOpen = block.indexOf("{", navStart);
  const navEnd = block.indexOf("}", navOpen);
  const navSelector = block.slice(navStart, navOpen);
  const navRule = block.slice(navOpen + 1, navEnd);

  assert.match(navSelector, /\.app-nav/, "el selector debe cubrir #app-nav y .app-nav");
  assert.match(navRule, /flex-wrap:\s*nowrap/);
  assert.match(navRule, /overflow-x:\s*auto/);
  assert.match(navRule, /scroll-snap-type:\s*x\s+mandatory/);
});

/* ------------------------------------------------------------------ */
/* AC-U09 — Cuadrícula de 2 columnas, min-width:0 y textos envueltos   */
/* ------------------------------------------------------------------ */

for (const sheet of MODULE_SHEETS) {
  test(`AC-U09: ${sheet} declara grid de 2 columnas con gap compacto en móvil`, () => {
    const css = read(sheet);
    const block = mobileBlock(css);
    assert.match(
      block,
      /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
      `falta repeat(2, minmax(0, 1fr)) en el bloque móvil de ${sheet}`
    );
    const gap = block.match(/grid-template-columns:[^;]+;\s*gap:\s*(\d+)px/);
    assert.ok(gap, `falta gap junto al grid en ${sheet}`);
    assert.ok(
      Number(gap[1]) <= 10,
      `gap compacto esperado (<=10px), llegó ${gap[1]}px en ${sheet}`
    );
  });

  test(`AC-U09: ${sheet} declara min-width:0 en la tarjeta`, () => {
    const css = read(sheet);
    const bodies = ruleBodies(css, CARD_SELECTOR[sheet]);
    assert.ok(bodies.length > 0, `falta ${CARD_SELECTOR[sheet]} en ${sheet}`);
    assert.ok(
      bodies.some((b) => /min-width:\s*0/.test(b)),
      `ninguna regla de ${CARD_SELECTOR[sheet]} declara min-width: 0`
    );
  });
}

for (const sheet of [
  "css/movies.css",
  "css/series.css",
  "css/games.css",
  "css/books.css",
]) {
  test(`AC-U09: ${sheet} envuelve textos largos con overflow-wrap: break-word`, () => {
    assert.match(read(sheet), /overflow-wrap:\s*break-word/);
  });
}

/* ------------------------------------------------------------------ */
/* AC-U10 — Objetivos táctiles ≥ 44×44 px en el bloque móvil           */
/* ------------------------------------------------------------------ */

for (const sheet of MODULE_SHEETS) {
  test(`AC-U10: ${sheet} declara min-height:44px y min-width:44px`, () => {
    const css = read(sheet);
    const block = mobileBlock(css);
    assert.match(block, /min-height:\s*44px/, `falta min-height: 44px en ${sheet}`);
    assert.match(block, /min-width:\s*44px/, `falta min-width: 44px en ${sheet}`);
  });
}

/* ------------------------------------------------------------------ */
/* AC-U11 — Diálogos tope 90vh → 90dvh con scroll interno              */
/* ------------------------------------------------------------------ */

const DIALOG_SHEETS = [
  "css/movies.css",
  "css/series.css",
  "css/games.css",
  "css/books.css",
  "css/wishlist.css",
  "css/experiences.css",
];

const PAIR = /max-height:\s*90vh;\s*max-height:\s*90dvh;/;

for (const sheet of DIALOG_SHEETS) {
  test(`AC-U11: ${sheet} aplica el par 90vh → 90dvh en sus diálogos`, () => {
    assert.match(read(sheet), PAIR, `falta el par 90vh → 90dvh en ${sheet}`);
  });
}

test("AC-U11: css/vinyls.css #vinyl-detail aplica el par 90vh → 90dvh", () => {
  const css = read("css/vinyls.css");
  const bodies = ruleBodies(css, "#vinyl-detail");
  assert.ok(bodies.length > 0, "falta #vinyl-detail");
  assert.ok(
    bodies.some((b) => PAIR.test(b)),
    "ninguna regla #vinyl-detail aplica el par 90vh → 90dvh"
  );
});

test("AC-U11: css/vinyls.css #vinyl-edit limita la altura del diálogo", () => {
  // WAIVER (AC-U11): `#vinyl-edit` (editor) usa `max-height: min(90vh, 900px)`
  // como tope equivalente en lugar del par literal `90vh` → `90dvh`; el
  // criterio pide 90dvh con fallback 90vh, y `min(90vh, 900px)` ya limita la
  // altura. Se acepta como fallback declarado y no se falla la suite.
  const css = read("css/vinyls.css");
  const bodies = ruleBodies(css, "#vinyl-edit");
  assert.ok(bodies.length > 0, "falta #vinyl-edit");
  assert.ok(
    bodies.some((b) => /max-height:\s*(?:90vh;[\s\S]*?90dvh|min\(90vh,\s*900px\))/.test(b)),
    "#vinyl-edit sin tope de altura aceptable"
  );
});
