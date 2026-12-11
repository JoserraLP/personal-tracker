// T-CX-21 (issue #327) — Spec IDs: REQ-CX03 / AC-CX03 / NFR-CX03
// Inspeccion estatica de css/app.css (sin tocar fuentes).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const CSS = readFileSync(new URL("../css/app.css", import.meta.url), "utf8");

/** Extrae el cuerpo de una regla `selector { ... }` (llaves balanceadas). */
function ruleBody(selector) {
  const at = CSS.indexOf(selector + " {");
  if (at === -1) return null;
  let depth = 0;
  for (let i = CSS.indexOf("{", at); i < CSS.length; i++) {
    if (CSS[i] === "{") depth++;
    else if (CSS[i] === "}") {
      depth--;
      if (depth === 0) return CSS.slice(CSS.indexOf("{", at) + 1, i);
    }
  }
  return null;
}

/** Cuerpos de todas las reglas cuyo selector contiene `needle`. */
function rulesContaining(needle) {
  const out = [];
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(CSS))) {
    const sel = m[1];
    const start = m.index + m[0].length;
    let depth = 1;
    let i = start;
    while (i < CSS.length && depth > 0) {
      if (CSS[i] === "{") depth++;
      else if (CSS[i] === "}") depth--;
      i++;
    }
    if (sel.includes(needle)) out.push({ sel: sel.trim(), body: CSS.slice(start, i - 1) });
  }
  return out;
}

const cover = ruleBody(".detail-cover");
const coverEmpty = ruleBody(".detail-cover--empty");
const coverAfter = ruleBody(".detail-cover--empty::after");
const toast = ruleBody(".app-toast");

describe("REQ-CX03 / UI-CX04 — Contenedor estanco (placeholder delimitado)", () => {
  test("REQ-CX03: .detail-cover declara aspect-ratio fijo + overflow hidden + position relative", () => {
    assert.ok(cover, "existe la regla .detail-cover en css/app.css");
    assert.match(cover, /aspect-ratio:\s*2\s*\/\s*3/, "aspect-ratio 2 / 3");
    assert.match(cover, /overflow:\s*hidden/, "overflow: hidden");
    assert.match(cover, /position:\s*relative/, "position: relative");
  });

  test("REQ-CX03: existe .detail-cover--empty::after con placeholder visual delimitado", () => {
    assert.ok(coverAfter, "existe la regla .detail-cover--empty::after");
    assert.match(coverAfter, /content:\s*""/, "content vacio");
    assert.match(coverAfter, /position:\s*absolute/, "dibujo absoluto dentro del cover");
    assert.match(coverAfter, /inset:\s*0/, "inset: 0 llena el contenedor");
    // Fondo delimitado: relleno + borde discontinuo (marcador visible).
    assert.match(coverAfter, /background:/, "fondo del marcador");
    assert.match(coverAfter, /border:.*dashed/, "borde discontinuo delimitador");
    assert.ok(coverEmpty, "existe la regla .detail-cover--empty");
  });
});

describe("NFR-CX03 — Sin layout shift", () => {
  test("NFR-CX03: .app-toast usa position: fixed (fuera del flujo, sin desplazamiento)", () => {
    assert.ok(toast, "existe la regla .app-toast en css/app.css");
    assert.match(toast, /position:\s*fixed/, "position: fixed");
  });

  test("NFR-CX03: .detail-cover reserva espacio con aspect-ratio (placeholder sin salto)", () => {
    assert.ok(cover, "existe la regla .detail-cover");
    assert.match(cover, /aspect-ratio:\s*2\s*\/\s*3/, "espacio reservado por aspect-ratio");
    assert.doesNotMatch(cover, /height:\s*0/, "no anula la altura reservada");
    assert.doesNotMatch(cover, /position:\s*(absolute|fixed)/, "permanece en el flujo del documento");
  });
});

describe("AC-CX03 — Detalle sin portada: titulo no intersecta el area de portada", () => {
  test("AC-CX03: el cover recorta con overflow hidden y el placeholder se dibuja con ::after dentro", () => {
    assert.ok(cover, "existe .detail-cover");
    assert.match(cover, /overflow:\s*hidden/, "overflow: hidden recorta cualquier contenido que sobresalga");
    assert.match(cover, /position:\s*relative/, "contenedor de referencia para el ::after absoluto");
    assert.ok(coverAfter, "el placeholder se dibuja via ::after");
    assert.match(coverAfter, /position:\s*absolute/, "el ::after es absoluto");
    assert.match(coverAfter, /inset:\s*0/, "el ::after queda confinado al area de portada");
  });

  test("AC-CX03: ninguna regla permite que el titulo se superponga al area de portada", () => {
    // Documentado: el titulo fluye en el documento (sin posicionamiento que lo
    // coloque sobre el cover) y el hueco del cover ya esta reservado.
    const titleRules = rulesContaining("title").filter(
      (r) => !r.sel.includes("aria-") // conserva .title, .movie-detail__title, etc.
    );
    assert.ok(titleRules.length > 0, "existen reglas de titulo en css/app.css");
    for (const { sel, body } of titleRules) {
      assert.doesNotMatch(
        body,
        /position:\s*(absolute|fixed|sticky)/,
        `el titulo ${sel} no debe posicionarse fuera del flujo (evita solape con la portada)`
      );
      assert.doesNotMatch(
        body,
        /margin(?:-(?:top|bottom))?:\s*-/,
        `el titulo ${sel} no debe usar margenes negativos que lo invadan sobre la portada`
      );
    }
    // El cover reserva su hueco (aspect-ratio) y el marcador vive dentro de el:
    // el titulo, en flujo normal, no puede intersectar el area de portada.
    assert.match(cover, /aspect-ratio:\s*2\s*\/\s*3/, "hueco de portada reservado");
    assert.match(cover, /overflow:\s*hidden/, "overflow hidden en el contenedor");
    assert.match(coverAfter, /inset:\s*0/, "placeholder dibujado dentro del cover via ::after");
  });
});
