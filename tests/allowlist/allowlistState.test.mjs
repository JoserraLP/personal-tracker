// =============================================================
// Suite T-L12 — módulo puro `js/admin/allowlistState.js`.
//
// Spec IDs: REQ-L08 (suite de `tests/allowlist/*.test.mjs`),
//           AC-L02 (validación en cliente con cero escrituras para
//           `no-es-correo`; la parte Firestore/`hasOnly` es T-L13),
//           NFR-L01 (sin dependencias nuevas: solo `node:test` +
//           `node:assert`, sin red ni mocks).
//
// Sin red, sin mocks: el módulo es ESM puro y no importa nada.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  AC_L02_INVALID,
  AC_L02_VALID,
  ADMIN_EMAIL,
  EMAIL_PATTERN_SOURCE,
  ISO_CASES,
  INVALID_EMAILS,
  NON_STRING_VALUES,
  VALID_EMAILS,
  loadAllowlistState,
} from "./helpers.mjs";

const {
  ADMIN_EMAIL: MODULE_ADMIN_EMAIL,
  EMAIL_PATTERN,
  canRemoveAllowedEmail,
  formatAddedAt,
  isAdminEmail,
  isValidEmail,
  normalizeEmail,
} = await loadAllowlistState();

// -------------------------------------------------------------
// ALG-L01 · normalizeEmail
// -------------------------------------------------------------

test("REQ-L08 · normalizeEmail devuelve \"\" para null/undefined/no-string", () => {
  for (const value of NON_STRING_VALUES) {
    assert.equal(
      normalizeEmail(value),
      "",
      `REQ-L08 · ${String(value)} (typeof ${typeof value}) ⇒ ""`
    );
  }
  assert.equal(normalizeEmail(""), "");
  assert.equal(normalizeEmail("   "), "");
});

test("REQ-L08 · normalizeEmail recorta y pasa a minúsculas (idéntico a allowed-emails)", () => {
  assert.equal(normalizeEmail("  Nuevo@Example.COM  "), "nuevo@example.com");
  assert.equal(normalizeEmail("ADMIN@ADMIN.ES"), "admin@admin.es");
  assert.equal(normalizeEmail("\tDJOSERRALOZANOPINILLA@GMAIL.COM\n"), ADMIN_EMAIL);
});

// -------------------------------------------------------------
// ALG-L02 · isValidEmail (patrón exacto de DB-L02)
// -------------------------------------------------------------

test("AC-L02 · EMAIL_PATTERN es exactamente el patrón de DB-L02, sin flags", () => {
  assert.equal(
    EMAIL_PATTERN.source,
    EMAIL_PATTERN_SOURCE,
    "AC-L02 · fuente byte a byte igual que data.email.matches(...) en firestore.rules"
  );
  assert.equal(EMAIL_PATTERN.flags, "", "AC-L02 · sin flags (no global, sin estado)");
});

test("AC-L02 · isValidEmail acepta el correo válido y rechaza «no-es-correo»", () => {
  assert.equal(isValidEmail(AC_L02_VALID), true, "AC-L02 · nuevo@example.com ⇒ válido");
  assert.equal(
    isValidEmail(AC_L02_INVALID),
    false,
    "AC-L02 · no-es-correo ⇒ inválido (el cliente corta antes de escribir)"
  );

  // El patrón se aplica sobre el valor normalizado (trim + minúsculas).
  assert.equal(isValidEmail("  Nuevo@Example.COM  "), true);
  assert.equal(isValidEmail("no-es-correo"), false);

  for (const email of VALID_EMAILS) {
    assert.equal(isValidEmail(email), true, `AC-L02 · válido: ${email}`);
  }
  for (const email of INVALID_EMAILS) {
    assert.equal(isValidEmail(email), false, `AC-L02 · inválido: ${JSON.stringify(email)}`);
  }
  for (const value of NON_STRING_VALUES) {
    assert.equal(isValidEmail(value), false, `AC-L02 · no-string: ${String(value)}`);
  }
});

// -------------------------------------------------------------
// ALG-L03 · isAdminEmail
// -------------------------------------------------------------

test("REQ-L08 · isAdminEmail solo con ADMIN_EMAIL tras normalizar", () => {
  assert.equal(MODULE_ADMIN_EMAIL, ADMIN_EMAIL, "REQ-L08 · export idéntico al de las reglas");
  assert.equal(isAdminEmail(ADMIN_EMAIL), true);
  assert.equal(isAdminEmail(" DJOSERRALOZANOPINILLA@GMAIL.COM "), true, "normalizado primero");

  // Casi-iguales y otros correos no son admin.
  assert.equal(isAdminEmail("admin@admin.es"), false);
  assert.equal(isAdminEmail(`${ADMIN_EMAIL}.es`), false);
  assert.equal(isAdminEmail(`x${ADMIN_EMAIL}`), false);
  assert.equal(isAdminEmail(""), false);
  for (const value of NON_STRING_VALUES) {
    assert.equal(isAdminEmail(value), false, `REQ-L08 · no-string: ${String(value)}`);
  }
});

// -------------------------------------------------------------
// ALG-L04 · canRemoveAllowedEmail
// -------------------------------------------------------------

test("REQ-L08 · canRemoveAllowedEmail permite al admin borrar otro correo", () => {
  assert.equal(canRemoveAllowedEmail(ADMIN_EMAIL, AC_L02_VALID), true);
  assert.equal(canRemoveAllowedEmail(`  ${ADMIN_EMAIL.toUpperCase()} `, AC_L02_VALID), true);
});

test("REQ-L08 · canRemoveAllowedEmail deniega el auto-borrado del admin", () => {
  assert.equal(
    canRemoveAllowedEmail(ADMIN_EMAIL, ADMIN_EMAIL),
    false,
    "REQ-L08 · el admin nunca se elimina a sí mismo"
  );
  // También con suciedad de formato: la comparación es sobre el
  // valor normalizado en ambos lados.
  assert.equal(canRemoveAllowedEmail(ADMIN_EMAIL, ` ${ADMIN_EMAIL.toUpperCase()} `), false);
});

test("REQ-L08 · canRemoveAllowedEmail deniega a actores no admin", () => {
  const actors = ["admin@admin.es", AC_L02_VALID, "", ...NON_STRING_VALUES];
  for (const actor of actors) {
    assert.equal(
      canRemoveAllowedEmail(actor, AC_L02_VALID),
      false,
      `REQ-L08 · actor ${JSON.stringify(actor)} ⇒ denegado`
    );
    assert.equal(
      canRemoveAllowedEmail(actor, ADMIN_EMAIL),
      false,
      `REQ-L08 · actor ${JSON.stringify(actor)} contra el admin ⇒ denegado`
    );
  }
});

// -------------------------------------------------------------
// formatAddedAt · fecha es-ES (contrato 4.1)
// -------------------------------------------------------------

test("NFR-L01 · formatAddedAt renderiza los ISO en es-ES con día, mes largo y año (UTC)", () => {
  for (const { iso, expected } of ISO_CASES) {
    const rendered = formatAddedAt(iso);
    assert.equal(
      rendered,
      expected,
      `NFR-L01 · ${iso} ⇒ «${expected}» literal en es-ES`
    );
    // Meses en español, nunca en inglés, y sin abreviaturas.
    assert.doesNotMatch(rendered, /January|March|December/i);
    assert.match(rendered, /^\d{1,2} de [a-záéíóúñ]+ de \d{4}$/u);
  }

  // Un timestamp a medianoche UTC no se desplaza de día.
  assert.equal(formatAddedAt("2024-12-31T23:59:59.000Z"), "31 de diciembre de 2024");
});

test("NFR-L01 · formatAddedAt devuelve «—» ante un ISO inválido (nunca NaN)", () => {
  assert.equal(formatAddedAt("no-date"), "—");
  assert.equal(formatAddedAt(""), "—");
  assert.equal(formatAddedAt("not a timestamp"), "—");
});

// -------------------------------------------------------------
// NFR-L01 · sin dependencias nuevas ni efectos secundarios
// -------------------------------------------------------------

test("NFR-L01 · allowlistState.js no importa nada (módulo puro, sin red ni DOM)", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../../js/admin/allowlistState.js", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(
    source,
    /^\s*import\s/m,
    "NFR-L01 · sin declaraciones import: cero dependencias nuevas"
  );
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|indexedDB|localStorage/);
});
