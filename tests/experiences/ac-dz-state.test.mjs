// =============================================================
// DZ-T11 — Suite de estado del change experiences-deezer-artists-cache.
//
// Especificación: openspec/changes/experiences-deezer-artists-cache/
// specs-delta.md §3 (ALG-NORM-01, REQ-MATCH-01).
//
// AC-NORM-01-a: "Beyoncé", "beyonce" y "  BEYONCÉ  " → "beyonce".
// AC-NORM-01-b: "Måneskin" y "maneskin" → "maneskin".
// AC-MATCH-01-a: vinilo "MANESKIN " empareja con el artista "Måneskin".
// AC-MATCH-01-b: "Man eskin" colapsa a "man eskin" y NO empareja
//                "maneskin".
// AC-MATCH-01-c: vinilos sin campo `artist` o con `artist: ""` se
//                omiten sin lanzar error.
// AC-MATCH-01-d: emparejador puro — no muta la entrada, no escribe
//                `artistId` en vinilos ni invoca migración/backfill
//                (inspección de fuente de experiencesState.js).
// AC-MATCH-01-e: "AC/DC" empareja solo con "ac/dc": ni "acdc" ni
//                "ac dc".
// extra: `relatedExperiences` se resuelve por el vínculo `vinylId`
//        sobre los vinilos emparejados únicamente.
//
// Módulo ESM puro: sin red, sin timers y sin mocks de red. Nombres de
// prueba en español; identificadores en inglés. UTF-8 sin BOM.
// =============================================================

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  normalizeName,
  matchVinylsByArtistName,
} from "../../js/experiences/experiencesState.js";

const STATE_MODULE_URL = new URL(
  "../../js/experiences/experiencesState.js",
  import.meta.url
);

// -------------------------------------------------------------
// ALG-NORM-01 — normalización de nombre (AC-NORM-01-a/b)
// -------------------------------------------------------------

test("AC-NORM-01-a · Beyoncé, beyonce y  BEYONCÉ   normalizan a beyonce", () => {
  assert.equal(normalizeName("Beyoncé"), "beyonce");
  assert.equal(normalizeName("beyonce"), "beyonce");
  assert.equal(normalizeName("  BEYONCÉ  "), "beyonce");
});

test("AC-NORM-01-b · Måneskin (con anillo en la a) y maneskin producen maneskin", () => {
  assert.equal(normalizeName("Måneskin"), "maneskin");
  assert.equal(normalizeName("maneskin"), "maneskin");
});

test("ALG-NORM-01 · los espacios internos colapsan a uno solo, no se eliminan", () => {
  assert.equal(normalizeName("Man eskin"), "man eskin");
  assert.equal(normalizeName(" Man   eskin "), "man eskin");
  assert.equal(
    normalizeName("man eskin") === normalizeName("maneskin"),
    false,
    "colapsar no significa eliminar: man eskin != maneskin"
  );
});

test("ALG-NORM-01 · los símbolos se conservan (AC/DC → ac/dc)", () => {
  assert.equal(normalizeName("AC/DC"), "ac/dc");
  assert.equal(normalizeName("  Ac/Dc "), "ac/dc");
  assert.equal(normalizeName("acdc"), "acdc");
  assert.equal(normalizeName("ac dc"), "ac dc");
});

// -------------------------------------------------------------
// REQ-MATCH-01 — emparejamiento puro en tiempo de lectura
// -------------------------------------------------------------

test("AC-MATCH-01-a · el vinilo  MANESKIN  (mayúsculas + relleno) empareja con el artista Måneskin", () => {
  const artist = { name: "Måneskin" };
  const vinyls = [
    { id: "v-1", artist: "MANESKIN " },
    { id: "v-2", artist: "Radiohead" },
  ];

  const result = matchVinylsByArtistName(artist, vinyls, []);

  assert.equal(result.vinyls.length, 1, "solo el vinilo normalizado igual");
  assert.equal(result.vinyls[0].id, "v-1");
  assert.equal(result.artist, artist, "el artista se devuelve tal cual");
});

test("AC-MATCH-01-b · Man eskin no empareja con maneskin (espacio interior colapsado, no borrado)", () => {
  assert.equal(normalizeName("Man eskin"), "man eskin");

  const result = matchVinylsByArtistName(
    { name: "maneskin" },
    [
      { id: "v-spaced", artist: "Man eskin" },
      { id: "v-tight", artist: "Måneskin" },
    ],
    []
  );

  assert.deepEqual(
    result.vinyls.map((vinyl) => vinyl.id),
    ["v-tight"],
    "solo empareja el nombre sin espacio interior"
  );
});

test("AC-MATCH-01-c · los vinilos sin artista o con artist vacío se omiten sin error", () => {
  const vinyls = [
    { id: "v-legacy" },
    { id: "v-blank", artist: "" },
    { id: "v-spaces", artist: "   " },
    { id: "v-null", artist: null },
    { id: "v-ok", artist: "Maneskin" },
  ];

  const result = matchVinylsByArtistName({ name: "Måneskin" }, vinyls, []);

  assert.equal(result.vinyls.length, 1, "solo el vinilo con artista válido");
  assert.equal(result.vinyls[0].id, "v-ok");
});

test("AC-MATCH-01-e · AC/DC empareja solo con ac/dc: ni acdc ni ac dc", () => {
  const result = matchVinylsByArtistName(
    { name: "AC/DC" },
    [
      { id: "v-slash", artist: "ac/dc" },
      { id: "v-tight", artist: "acdc" },
      { id: "v-spaced", artist: "ac dc" },
    ],
    []
  );

  assert.deepEqual(
    result.vinyls.map((vinyl) => vinyl.id),
    ["v-slash"],
    "los símbolos no se normalizan y los espacios no se eliminan"
  );
  assert.equal(normalizeName("acdc"), "acdc");
  assert.equal(normalizeName("ac dc"), "ac dc");
  assert.equal(normalizeName("ac/dc"), "ac/dc");
});

test("REQ-MATCH-01 · relatedExperiences se resuelve por vinylId sobre los vinilos emparejados", () => {
  const vinyls = [
    { id: "v-match", artist: "Måneskin" },
    { id: "v-other", artist: "Radiohead" },
  ];
  const experiences = [
    { id: "e-1", vinylId: "v-match" },
    { id: "e-2", vinylId: "v-other" },
    { id: "e-3" },
    { id: "e-4", vinylId: "" },
  ];

  const result = matchVinylsByArtistName({ name: "Måneskin" }, vinyls, experiences);

  assert.deepEqual(
    result.relatedExperiences.map((experience) => experience.id),
    ["e-1"],
    "solo las experiencias enlazadas a un vinilo emparejado"
  );
});

test("AC-MATCH-01-d · el emparejador es puro: no muta vinilos ni experiencias de entrada", () => {
  const vinyls = [
    { id: "v-1", artist: "Måneskin" },
    { id: "v-2", artist: "" },
  ];
  const experiences = [{ id: "e-1", vinylId: "v-1" }];
  const snapshot = structuredClone({ vinyls, experiences });

  // Entrada congelada: cualquier escritura lanzaría en modo estricto (ESM).
  Object.freeze(vinyls[0]);
  Object.freeze(vinyls[1]);
  Object.freeze(vinyls);
  Object.freeze(experiences[0]);
  Object.freeze(experiences);

  const result = matchVinylsByArtistName({ name: "Måneskin" }, vinyls, experiences);

  assert.deepEqual(
    { vinyls, experiences },
    snapshot,
    "los argumentos no cambian tras el emparejamiento"
  );
  assert.equal(Object.hasOwn(result.vinyls[0], "artistId"), false, "el vinilo devuelto no gana artistId");
  assert.equal(
    vinyls.some((vinyl) => Object.hasOwn(vinyl, "artistId")),
    false,
    "ningún vinilo de entrada recibe artistId"
  );
});

test("AC-MATCH-01-d · la fuente no escribe artistId ni invoca migración/backfill", async () => {
  const source = await readFile(STATE_MODULE_URL, "utf8");
  const codeLines = source
    .split(/\r?\n/u)
    .map((line) => line.trim())
    // Solo se inspeccionan líneas de código: comentarios aparte.
    .filter((line) => line !== "" && !line.startsWith("//") && !line.startsWith("*") && !line.startsWith("/*"));

  assert.ok(codeLines.length > 0, "el archivo tiene código que inspeccionar");
  assert.equal(
    codeLines.some((line) => /artistId/u.test(line)),
    false,
    "no hay ninguna escritura (ni lectura) de artistId en el código"
  );
  assert.equal(
    codeLines.some((line) => /migrat|backfill/u.test(line)),
    false,
    "no se invoca ninguna función de migración o backfill"
  );
});
