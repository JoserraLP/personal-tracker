// =============================================================
// T-L13 — `js/admin/allowlistRepository.js` (REQ-L08, AC-L02,
// AC-L03, AC-L04, AC-L06, NFR-L01, ALG-L05, ALG-L08, ALG-L09,
// SEC-V03, DB-L01, DB-L02, D-L04).
//
// Suite against the real repository with the in-memory Firestore
// double of `helpers.mjs` (`mock.module` of `js/firebase.js`, the
// pattern of `tests/wishlist/wishlistRepository.test.mjs`). NO
// Firestore rules are simulated: AC-L05, AC-L09 and AC-L10 are
// static checks of `firestore.rules` executed only by T-L17(b).
//
// Covered here:
//   AC-L02  Valid add with the exact `hasOnly` field set
//           (`email`, `addedBy`, `addedAt`) and its appearance in
//           the list; invalid add (`no-es-correo`) with a Spanish
//           warning and ZERO writes (ALG-L08).
//   AC-L03  A forced `removeAllowedUser(ADMIN_EMAIL, …)` writes
//           nothing (client side; the rules deny it in T-L17(b)).
//   AC-L04  A valid admin removal deletes the doc and it disappears
//           from `listAllowedUsers()`.
//   AC-L06  `emailVerified !== true` ⇒ `false` even with the doc in
//           the list or being `ADMIN_EMAIL`, plus the whole
//           fail-closed matrix of ALG-L05 (admin without network,
//           doc exists, missing, rejection, no session, no static
//           fallback — D-L04).
//   ALG-L08 The read-back fallback `addedAt` equals the literal
//           declared in the spec (`"—"`, U+2014), never `""`.
//
// No network: every Firestore call is served by the double.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { beforeEach } from "node:test";

import {
  AC_L02_INVALID,
  AC_L02_VALID,
  ADMIN_EMAIL,
  SERVER_TIME_ISO,
  UID,
  countEntries,
  failGetDocOnCall,
  getDocCalls,
  getEntry,
  hasEntry,
  loadRepository,
  resetStore,
  seedEntry,
  setUser,
  writeCount,
  writes,
} from "./helpers.mjs";

const repo = await loadRepository();

beforeEach(() => {
  resetStore();
  setUser(UID);
});

// -------------------------------------------------------------
// AC-L02 — alta válida / alta inválida
// -------------------------------------------------------------

test("AC-L02 · alta válida: doc con hasOnly exacto (email, addedBy, addedAt) y aparece en el listado", async () => {
  const entry = await repo.addAllowedUser(AC_L02_VALID, "Admin@Example.COM");

  // Contrato 4.1 / DB-L01: id del doc == campo `email` normalizado.
  assert.equal(entry.email, "nuevo@example.com", "id y campo email coinciden");
  assert.equal(entry.addedBy, "admin@example.com", "addedBy normalizado (ALG-L08)");
  assert.equal(entry.addedAt, SERVER_TIME_ISO, "addedAt leído de vuelta como ISO real");

  // DB-L02: `data.hasOnly(["email", "addedBy", "addedAt"])`.
  assert.equal(hasEntry("nuevo@example.com"), true, "existe allowedUsers/nuevo@example.com");
  const stored = getEntry("nuevo@example.com");
  assert.deepEqual(
    Object.keys(stored).sort(),
    ["addedAt", "addedBy", "email"],
    "campos exactos: ni uno más ni uno menos (hasOnly)"
  );
  assert.equal(stored.email, "nuevo@example.com");

  // Cero sobrescrituras: una sola escritura, un solo `setDoc`.
  assert.equal(writeCount(), 1, "una única escritura");
  assert.equal(writes[0].type, "set");

  // AC-L02: «aparece en el listado».
  const list = await repo.listAllowedUsers();
  assert.deepEqual(
    list.map((e) => e.email),
    ["nuevo@example.com"],
    "el alta aparece en listAllowedUsers()"
  );
});

test("AC-L02 · alta inválida («no-es-correo»): aviso en español y cero escrituras", async () => {
  await assert.rejects(
    () => repo.addAllowedUser(AC_L02_INVALID, ADMIN_EMAIL),
    (error) =>
      error.name === "AllowlistRepositoryError" &&
      error.code === "VALIDATION" &&
      /formato válido/.test(error.message),
    "aviso en español con código VALIDATION"
  );

  // Non-strings caen igual en la validación previa (ALG-L08).
  await assert.rejects(
    () => repo.addAllowedUser(null, ADMIN_EMAIL),
    (error) => error.code === "VALIDATION"
  );

  assert.equal(writeCount(), 0, "cero escrituras");
  assert.equal(getDocCalls.length, 0, "la validación ocurre antes de tocar Firestore");
  assert.equal(countEntries(), 0, "ningún doc en la colección");
});

// -------------------------------------------------------------
// ALG-L08 — doc existente y lectura de vuelta
// -------------------------------------------------------------

test("ALG-L08 · doc existente: aviso «Ese correo ya está autorizado.» sin sobrescribir ni escribir", async () => {
  seedEntry(AC_L02_VALID, {
    addedBy: "origen@example.com",
    addedAt: "2024-01-01T00:00:00.000Z",
  });
  const before = getEntry("nuevo@example.com");

  await assert.rejects(
    () => repo.addAllowedUser(AC_L02_VALID, ADMIN_EMAIL),
    (error) =>
      error.code === "VALIDATION" &&
      error.message === "Ese correo ya está autorizado.",
    "aviso en español exacto de ALG-L08"
  );

  assert.deepEqual(getEntry("nuevo@example.com"), before, "el doc original queda intacto");
  assert.equal(writeCount(), 0, "cero escrituras en el camino de aviso");
});

test("ALG-L08 · lectura de vuelta fallida ⇒ addedAt es el literal «—» de la spec (U+2014), nunca \"\"", async () => {
  // El literal se extrae del propio spec para no divergir.
  const spec = readFileSync(
    new URL("../../openspec/changes/admin-allowlist-and-docs/specs-delta.md", import.meta.url),
    "utf8"
  );
  const match = spec.match(/el valor de `addedAt` es el literal `"([^"]+)"` \(nunca/);
  assert.ok(match, "ALG-L08 debe declarar el literal en specs-delta.md");
  const specLiteral = match[1];

  // 1ª getDoc (¿existe?) correcta; 2ª getDoc (lectura de vuelta) falla.
  failGetDocOnCall(2);
  const entry = await repo.addAllowedUser(AC_L02_VALID, ADMIN_EMAIL);

  assert.equal(entry.addedAt, specLiteral, "literal idéntico al de ALG-L08");
  assert.equal(entry.addedAt, "—");
  assert.equal(entry.addedAt.codePointAt(0), 0x2014, "em dash U+2014");
  assert.notEqual(entry.addedAt, "", "nunca cadena vacía");
  assert.notEqual(entry.addedAt, SERVER_TIME_ISO, "no devuelve el timestamp pendiente");
  assert.equal(writeCount(), 1, "el setDoc sí se ejecutó");
});

// -------------------------------------------------------------
// AC-L03 / AC-L04 — baja protegida y baja válida
// -------------------------------------------------------------

test("AC-L03 · removeAllowedUser con ADMIN_EMAIL (llamada forzada): cero escrituras", async () => {
  await assert.rejects(
    () => repo.removeAllowedUser(ADMIN_EMAIL, ADMIN_EMAIL),
    (error) =>
      error.code === "VALIDATION" &&
      error.message === "No puedes eliminar al administrador principal.",
    "guard de ALG-L09 en español"
  );

  assert.equal(writeCount(), 0, "el cliente no escribe (AC-L03)");
  assert.equal(getDocCalls.length, 0, "ni siquiera se lee el doc");
});

test("ALG-L04 · actor no admin tampoco puede dar de baja (defensa en profundidad)", async () => {
  seedEntry(AC_L02_VALID);

  await assert.rejects(
    () => repo.removeAllowedUser(AC_L02_VALID, "admin@admin.es"),
    (error) => error.code === "VALIDATION"
  );

  assert.equal(writeCount(), 0, "cero escrituras con actor no admin");
  assert.equal(hasEntry("nuevo@example.com"), true, "el doc sigue en la colección");
});

test("AC-L04 · baja válida por el admin: el doc desaparece del almacén y del listado", async () => {
  seedEntry(AC_L02_VALID);

  await repo.removeAllowedUser(AC_L02_VALID, ADMIN_EMAIL);

  assert.equal(hasEntry("nuevo@example.com"), false, "doc eliminado");
  assert.equal(writeCount(), 1, "una única escritura");
  assert.equal(writes[0].type, "delete");
  assert.deepEqual(await repo.listAllowedUsers(), [], "desaparece del listado (AC-L04)");
});

test("ALG-L09 · doc inexistente ⇒ no-op sin excepción ni escritura", async () => {
  await repo.removeAllowedUser("falta@example.com", ADMIN_EMAIL);

  assert.equal(writeCount(), 0, "no-op: nada que borrar");
  assert.equal(countEntries(), 0);
});

// -------------------------------------------------------------
// SEC-V03 / contrato 4.3 — sesión
// -------------------------------------------------------------

test("SEC-V03 · sin sesión el CRUD completo rechaza con SESSION_EXPIRED", async () => {
  setUser(null);

  await assert.rejects(() => repo.listAllowedUsers(), (e) => e.code === "SESSION_EXPIRED");
  await assert.rejects(
    () => repo.getAllowlistEntry(AC_L02_VALID),
    (e) => e.code === "SESSION_EXPIRED"
  );
  await assert.rejects(
    () => repo.addAllowedUser(AC_L02_VALID, ADMIN_EMAIL),
    (e) => e.code === "SESSION_EXPIRED"
  );
  await assert.rejects(
    () => repo.removeAllowedUser(AC_L02_VALID, ADMIN_EMAIL),
    (e) => e.code === "SESSION_EXPIRED"
  );

  assert.equal(writeCount(), 0, "cero escrituras sin sesión");
});

// -------------------------------------------------------------
// AC-L06 / ALG-L05 — puerta fail-closed
// -------------------------------------------------------------

test("AC-L06 · emailVerified !== true ⇒ false incluso con doc en la lista o siendo ADMIN_EMAIL, y sin red", async () => {
  seedEntry(AC_L02_VALID);

  for (const value of [false, undefined, null, 0, "true", "TRUE"]) {
    assert.equal(
      await repo.checkEmailAllowed(AC_L02_VALID, value),
      false,
      `doc existente + emailVerified=${String(value)} ⇒ false`
    );
    assert.equal(
      await repo.checkEmailAllowed(ADMIN_EMAIL, value),
      false,
      `admin + emailVerified=${String(value)} ⇒ false (AC-L06)`
    );
  }

  assert.equal(getDocCalls.length, 0, "cero consultas cuando emailVerified no es `true`");
});

test("ALG-L05 · matriz fail-closed: admin sin red ⇒ true; existe ⇒ true; falta ⇒ false; rechazo ⇒ false", async () => {
  // Admin embebido: se autoriza sin ninguna consulta (sin red).
  assert.equal(await repo.checkEmailAllowed(ADMIN_EMAIL, true), true, "admin sin red ⇒ true");
  assert.equal(getDocCalls.length, 0, "el admin no genera ninguna consulta");

  // Doc presente en `allowedUsers` ⇒ true.
  seedEntry(AC_L02_VALID);
  assert.equal(await repo.checkEmailAllowed(AC_L02_VALID, true), true, "existe ⇒ true");

  // Doc ausente ⇒ false.
  assert.equal(
    await repo.checkEmailAllowed("otro@example.com", true),
    false,
    "falta ⇒ false"
  );

  // Rechazo de Firestore (red caída) ⇒ false, nunca degrada.
  failGetDocOnCall(1);
  assert.equal(
    await repo.checkEmailAllowed(AC_L02_VALID, true),
    false,
    "rechazo ⇒ false (fail-closed)"
  );

  // D-L04: `admin@admin.es` vive en la lista estática deprecada pero
  // sin doc en allowedUsers ⇒ false (sin fallback).
  assert.equal(
    await repo.checkEmailAllowed("admin@admin.es", true),
    false,
    "sin fallback a la lista estática"
  );

  // Correo vacío ⇒ false.
  assert.equal(await repo.checkEmailAllowed("", true), false, "vacío ⇒ false");
  assert.equal(await repo.checkEmailAllowed("   ", true), false, "blancos ⇒ false");

  // Sin sesión ⇒ false (ni siquiera se consulta Firestore).
  const beforeNoSession = getDocCalls.length;
  setUser(null);
  assert.equal(
    await repo.checkEmailAllowed(AC_L02_VALID, true),
    false,
    "sin sesión ⇒ false"
  );
  assert.equal(getDocCalls.length, beforeNoSession, "sin sesión no se consulta nada");
});

// -------------------------------------------------------------
// REQ-L08 — listado completo
// -------------------------------------------------------------

test("REQ-L08 · listAllowedUsers: más recientes primero, «—» al final y addedBy normalizado", async () => {
  seedEntry("viejo@example.com", {
    addedAt: "2024-01-01T00:00:00.000Z",
    addedBy: " Admin@Example.COM ",
  });
  seedEntry("nuevo@example.com", { addedAt: "2024-06-01T00:00:00.000Z" });
  seedEntry("sin-fecha@example.com", { addedAt: undefined, addedBy: "" });

  const list = await repo.listAllowedUsers();

  assert.deepEqual(
    list.map((e) => e.email),
    ["nuevo@example.com", "viejo@example.com", "sin-fecha@example.com"],
    "orden descendente por addedAt, los «—» al final"
  );
  assert.equal(list[0].addedAt, "2024-06-01T00:00:00.000Z");
  assert.equal(list[1].addedBy, "admin@example.com", "addedBy normalizado");
  assert.equal(list[2].addedAt, "—", "fecha ausente ⇒ literal «—», nunca \"\"");
  assert.equal(list[2].addedBy, "system", "addedBy vacío ⇒ «system» (DB-L01)");
});
