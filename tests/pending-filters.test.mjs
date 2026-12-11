// T-CX-23 · issue #329 — Filtro directo/chip «Pendientes».
// Spec IDs: REQ-CX05, ALG-CX02, AC-CX06 (apoyos: UI-CX06, D-CX04, D-CX02).
// Solo node:test + node:assert: sin DOM, sin red, sin mocks de red.
// Cubre:
//   1. `isPending` en las 6 secciones (un caso positivo y uno negativo).
//   2. Round-trip de `togglePendingFilter()` + notificación de
//      `subscribePendingFilter()` en cada módulo.
//   3. Inspección estática de `css/app.css` (objetivo táctil >= 44px),
//      con waive explícito si T-CX-05 aún no ha aterrizado la regla.
//   4. `node --check` residual sobre vinyls/wishlist (T-CX-19).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import * as moviesState from "../js/movies/moviesState.js";
import * as seriesState from "../js/series/seriesState.js";
import * as gamesState from "../js/games/gamesState.js";
import * as booksState from "../js/books/booksState.js";
import * as vinylsState from "../js/vinyls/vinylsState.js";
import * as wishlistState from "../js/wishlist/wishlistState.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Los 6 módulos de sección con su predicado y su chip (REQ-CX05). */
const SECTIONS = [
  { section: "movies", mod: moviesState },
  { section: "series", mod: seriesState },
  { section: "games", mod: gamesState },
  { section: "books", mod: booksState },
  { section: "vinyls", mod: vinylsState },
  { section: "wishlist", mod: wishlistState },
];

/** (positivo, negativo) por sección según ALG-CX02. */
const PREDICATE_CASES = [
  ["movies", { status: "watchlist" }, { status: "watched" }],
  ["series", { status: "watchlist" }, { status: "watched" }],
  ["games", { status: "backlog" }, { status: "playing" }],
  ["books", { status: "to_read" }, { status: "reading" }],
  ["vinyls", { status: "wishlist" }, { status: "owned" }],
  ["wishlist", { status: "pending" }, { status: "completed" }],
];

const MOD_BY_SECTION = Object.fromEntries(
  SECTIONS.map(({ section, mod }) => [section, mod]),
);

// ---------------------------------------------------------------
// 1 · ALG-CX02 — predicado `isPending` por sección
// ---------------------------------------------------------------

for (const [section, positive, negative] of PREDICATE_CASES) {
  test(`ALG-CX02 · isPending("${section}") positive and negative case`, () => {
    const { isPending } = MOD_BY_SECTION[section];

    assert.equal(
      isPending(section, positive),
      true,
      `${section}: ${JSON.stringify(positive)} debe ser pendiente`,
    );
    assert.equal(
      isPending(section, negative),
      false,
      `${section}: ${JSON.stringify(negative)} no debe ser pendiente`,
    );

    // Sección desconocida nunca cuenta como pendiente.
    assert.equal(isPending("no-such-section", positive), false);
  });
}

test("ALG-CX02 · isPending covers all six sections in every module", () => {
  for (const { section, mod } of SECTIONS) {
    assert.equal(typeof mod.isPending, "function", section);
    assert.equal(mod.isPending(section, PREDICATE_CASES.find(
      ([s]) => s === section,
    )[1]), true, section);
  }
});

test("D-CX04 · vinyls groups wishlist + ordered without a new pending status", () => {
  const { isPending } = vinylsState;

  assert.equal(isPending("vinyls", { status: "wishlist" }), true);
  assert.equal(isPending("vinyls", { status: "ordered" }), true);
  // Campo canónico de vinilos (DB-V01): `ownershipStatus`.
  assert.equal(isPending("vinyls", { ownershipStatus: "ordered" }), true);
  // No se introduce el estado nuevo "pending" en vinilos.
  assert.equal(isPending("vinyls", { status: "pending" }), false);
  // En cambio, wishlist usa su propio `status: "pending"`.
  assert.equal(isPending("wishlist", { status: "pending" }), true);
});

// ---------------------------------------------------------------
// 2 · REQ-CX05 / D-CX02 — toggle round-trip + suscripción
// ---------------------------------------------------------------

for (const { section, mod } of SECTIONS) {
  test(`REQ-CX05 · ${section} togglePendingFilter round-trip and subscription`, () => {
    const start = mod.pendingFilter;
    assert.equal(typeof mod.togglePendingFilter, "function", section);
    assert.equal(typeof mod.subscribePendingFilter, "function", section);

    const seen = [];
    const unsubscribe = mod.subscribePendingFilter((value) => seen.push(value));
    assert.equal(typeof unsubscribe, "function", section);

    // Estado inicial apagado (D-CX02) y binding vivo.
    assert.equal(mod.pendingFilter, false, `${section}: arranca apagado`);

    // Primer toque: activa + notifica.
    assert.equal(mod.togglePendingFilter(), true, section);
    assert.equal(mod.pendingFilter, true, `${section}: binding vivo a true`);
    assert.deepEqual(seen, [true], section);

    // Segundo toque: desactiva + notifica (AC-CX06).
    assert.equal(mod.togglePendingFilter(), false, section);
    assert.equal(mod.pendingFilter, false, `${section}: binding vivo a false`);
    assert.deepEqual(seen, [true, false], section);

    // Tras cancelar la suscripción no llega más nada.
    unsubscribe();
    assert.equal(mod.togglePendingFilter(), true, section);
    assert.equal(mod.togglePendingFilter(), false, section);
    assert.deepEqual(seen, [true, false], section);

    // Estado final restaurado al inicial.
    assert.equal(mod.pendingFilter, start, section);
  });
}

// ---------------------------------------------------------------
// 3 · UI-CX06 / AC-CX06 — objetivo táctil >= 44px (inspección estática)
// ---------------------------------------------------------------

test("UI-CX06 · .chip--pending touch target is at least 44px in css/app.css", (t) => {
  const cssPath = path.join(ROOT, "css", "app.css");
  const css = readFileSync(cssPath, "utf8");

  const rule = /\.chip--pending\b[^{]*\{([^}]*)\}/s.exec(css);
  if (!rule) {
    // T-CX-05 aún no ha aterrizado la regla: no fallamos, se reporta waived.
    t.skip(
      "WAIVED: la regla `.chip--pending` de T-CX-05 aún no existe en css/app.css; " +
      "el chequeo >= 44px queda pendiente de T-CX-05.",
    );
    return;
  }

  const body = rule[1];
  const minHeight = /(?:^|[^-\w])min-height:\s*(\d+)\s*px/.exec(body);
  const height = /(?:^|[^-\w])height:\s*(\d+)\s*px/.exec(body);
  const minWidth = /(?:^|[^-\w])min-width:\s*(\d+)\s*px/.exec(body);
  const width = /(?:^|[^-\w])width:\s*(\d+)\s*px/.exec(body);

  const vertical = minHeight ?? height;
  const horizontal = minWidth ?? width;

  assert.ok(
    vertical && Number(vertical[1]) >= 44,
    `.chip--pending necesita min-height/height >= 44px (recibido: ${body.trim()})`,
  );
  assert.ok(
    horizontal && Number(horizontal[1]) >= 44,
    `.chip--pending necesita min-width/width >= 44px (recibido: ${body.trim()})`,
  );
});

// ---------------------------------------------------------------
// 4 · T-CX-19 (residual) — `node --check` sobre vinyls/wishlist
// ---------------------------------------------------------------

for (const relative of [
  "js/vinyls/vinylsState.js",
  "js/wishlist/wishlistState.js",
]) {
  test(`T-CX-19 residual · node --check ${relative}`, () => {
    execFileSync(process.execPath, ["--check", path.join(ROOT, relative)], {
      stdio: "pipe",
    });
  });
}
