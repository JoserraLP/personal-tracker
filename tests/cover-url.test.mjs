// tests/cover-url.test.mjs — Spec: REQ-CX04, ALG-CX03, SEC-CX01, AC-CX04,
// AC-CX05, Q-CX02 (openspec/changes/catalog-ux-and-pending-filters/specs-delta.md)
//
// Cobertura:
//  (1) validateCoverUrl: casos positivo/negativo por regla ALG-CX03-R1..R4 (Q-CX02).
//  (2) resolveCoverUrl: prefiere el posterUrl local y cae al posterPath (D-CX03).
//  (3) Simulador de reglas: inspección estática de firestore.rules (AC-CX04/AC-CX05).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  validateCoverUrl,
  resolveCoverUrl,
  MAX_COVER_URL_LENGTH,
  TMDB_IMAGE_BASE_URL,
  DEFAULT_COVER_SIZE,
} from "../js/ui/urlCover.js";

// ---------------------------------------------------------------
// Helpers de aserción
// ---------------------------------------------------------------

/** Reason descriptivo (ALG-CX03-R4): string no vacío y con contenido. */
function assertDescriptiveReason(result) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.reason, "string");
  assert.ok(
    result.reason.trim().length >= 10,
    `reason no descriptivo: "${result.reason}"`,
  );
}

// ---------------------------------------------------------------
// (1) validateCoverUrl — ALG-CX03-R1..R4
// ---------------------------------------------------------------

describe("validateCoverUrl (ALG-CX03-R1) — URL absoluta parseable", () => {
  it("R1 positivo: https parseable => { ok:true, url } con URL parseada", () => {
    const result = validateCoverUrl("https://example.com/poster.jpg");
    assert.equal(result.ok, true);
    assert.ok(result.url instanceof URL);
    assert.equal(result.url.href, "https://example.com/poster.jpg");
  });

  it("R1 negativo: valor no parseable como URL absoluta => ok:false con reason", () => {
    const result = validateCoverUrl("not a url");
    assert.equal(result.ok, false);
    assertDescriptiveReason(result);
  });

  it("R1 negativo: referencia relativa sin esquema => ok:false con reason", () => {
    const result = validateCoverUrl("/images/poster.jpg");
    assert.equal(result.ok, false);
    assertDescriptiveReason(result);
  });
});

describe("validateCoverUrl (ALG-CX03-R2) — solo protocolo https (case-insensitive)", () => {
  it("R2 positivo: https aceptado y protocolo normalizado", () => {
    const result = validateCoverUrl("https://image.tmdb.org/t/p/w500/abc.jpg");
    assert.equal(result.ok, true);
    assert.equal(result.url.protocol, "https:");
  });

  it("R2 negativo: javascript:alert(1) rechazado", () => {
    const result = validateCoverUrl("javascript:alert(1)");
    assert.equal(result.ok, false);
    assertDescriptiveReason(result);
  });

  it("R2 negativo: data:text/html rechazado", () => {
    const result = validateCoverUrl("data:text/html,<script>alert(1)</script>");
    assert.equal(result.ok, false);
    assertDescriptiveReason(result);
  });

  it("R2 negativo: http:// rechazado", () => {
    const result = validateCoverUrl("http://example.com/poster.jpg");
    assert.equal(result.ok, false);
    assertDescriptiveReason(result);
  });

  it("R2 negativo: variantes en mayúsculas rechazadas (case-insensitive)", () => {
    for (const value of [
      "JAVASCRIPT:alert(1)",
      "JavaScript:alert(1)",
      "DATA:text/html,x",
      "HTTP://example.com/poster.jpg",
      "Http://example.com/poster.jpg",
    ]) {
      const result = validateCoverUrl(value);
      assert.equal(result.ok, false, `debía rechazar: ${value}`);
      assertDescriptiveReason(result);
    }
  });
});

describe("validateCoverUrl (ALG-CX03-R3) — longitud máxima", () => {
  it(`R3 positivo: URL de exactamente ${MAX_COVER_URL_LENGTH} caracteres aceptada`, () => {
    const prefix = "https://example.com/";
    const value = prefix + "a".repeat(MAX_COVER_URL_LENGTH - prefix.length);
    assert.equal(value.length, MAX_COVER_URL_LENGTH);
    const result = validateCoverUrl(value);
    assert.equal(result.ok, true);
    assert.ok(result.url instanceof URL);
  });

  it(`R3 negativo: URL de ${MAX_COVER_URL_LENGTH + 1} caracteres rechazada con reason`, () => {
    const prefix = "https://example.com/";
    const value = prefix + "a".repeat(MAX_COVER_URL_LENGTH + 1 - prefix.length);
    assert.equal(value.length, MAX_COVER_URL_LENGTH + 1);
    const result = validateCoverUrl(value);
    assert.equal(result.ok, false);
    assertDescriptiveReason(result);
    assert.ok(
      result.reason.includes(String(MAX_COVER_URL_LENGTH)),
      `reason debe mencionar el límite: "${result.reason}"`,
    );
  });
});

describe("validateCoverUrl (ALG-CX03-R4) — reason descriptivo al rechazar", () => {
  it("R4: cada rechazo devuelve reason descriptivo (no vacío ni genérico)", () => {
    const rejected = [
      "",
      "   ",
      "not a url",
      "javascript:alert(1)",
      "data:text/html,x",
      "http://example.com/a.jpg",
      "https://", // sin dominio
      null,
      undefined,
      42,
    ];
    for (const value of rejected) {
      const result = validateCoverUrl(value);
      assert.equal(result.ok, false, `debía rechazar: ${String(value)}`);
      assertDescriptiveReason(result);
    }
  });

  it("R4: valor válido => ok:true sin reason", () => {
    const result = validateCoverUrl("https://example.com/ok.jpg");
    assert.equal(result.ok, true);
    assert.equal("reason" in result, false);
  });
});

// ---------------------------------------------------------------
// (2) resolveCoverUrl — fallback local -> posterPath (D-CX03)
// ---------------------------------------------------------------

describe("resolveCoverUrl — prioriza posterUrl local y cae a posterPath", () => {
  it("prefiere el posterUrl local válido sobre el posterPath", () => {
    const resolved = resolveCoverUrl(
      "https://cdn.example.com/custom.jpg",
      "/tmdb/poster.jpg",
    );
    assert.equal(resolved, "https://cdn.example.com/custom.jpg");
  });

  it("cae al posterPath cuando no hay posterUrl", () => {
    const resolved = resolveCoverUrl(null, "/tmdb/poster.jpg");
    assert.equal(
      resolved,
      `${TMDB_IMAGE_BASE_URL}/${DEFAULT_COVER_SIZE}/tmdb/poster.jpg`,
    );
  });

  it("cae al posterPath cuando el posterUrl local es inválido (javascript:)", () => {
    const resolved = resolveCoverUrl("javascript:alert(1)", "/tmdb/poster.jpg");
    assert.equal(
      resolved,
      `${TMDB_IMAGE_BASE_URL}/${DEFAULT_COVER_SIZE}/tmdb/poster.jpg`,
    );
  });

  it("devuelve null cuando no hay ninguna portada", () => {
    assert.equal(resolveCoverUrl(null, null), null);
    assert.equal(resolveCoverUrl("", ""), null);
    assert.equal(resolveCoverUrl(undefined, undefined), null);
  });

  it("acepta rutas TMDB relativas sin barra inicial", () => {
    const resolved = resolveCoverUrl("", "abc123.jpg");
    assert.equal(
      resolved,
      `${TMDB_IMAGE_BASE_URL}/${DEFAULT_COVER_SIZE}/abc123.jpg`,
    );
  });
});

// ---------------------------------------------------------------
// (3) Simulador de reglas — inspección estática de firestore.rules
//     (AC-CX04/AC-CX05 documentadas como checks a nivel de reglas)
// ---------------------------------------------------------------

const RULES_PATH = fileURLToPath(new URL("../firestore.rules", import.meta.url));
const RULES = readFileSync(RULES_PATH, "utf8");

/** Extrae el bloque `match ... { ... }` que empieza por `header`. */
function matchBlock(header) {
  const start = RULES.indexOf(header);
  assert.notEqual(start, -1, `no se encontró "${header}" en firestore.rules`);
  const open = RULES.indexOf("{", start + header.length);
  assert.notEqual(open, -1, `bloque sin apertura para "${header}"`);
  let depth = 1;
  for (let i = open + 1; i < RULES.length; i++) {
    if (RULES[i] === "{") depth++;
    else if (RULES[i] === "}") {
      depth--;
      if (depth === 0) return RULES.slice(start, i + 1);
    }
  }
  throw new Error(`bloque sin cerrar para "${header}"`);
}

describe("firestore.rules — SEC-CX01 / AC-CX04 (helper isValidHttpsCoverUrl)", () => {
  it("declara isValidHttpsCoverUrl con contrato string + size<=1000 + ^https://", () => {
    assert.match(RULES, /function\s+isValidHttpsCoverUrl\s*\(\s*value\s*\)/);
    const fnStart = RULES.indexOf("function isValidHttpsCoverUrl");
    const fnBody = RULES.slice(fnStart, RULES.indexOf("\n    }", fnStart));
    assert.match(fnBody, /value\s+is\s+string/);
    assert.match(fnBody, /value\.size\(\)\s*<=\s*1000/);
    assert.match(fnBody, /value\.matches\('\^https:\/\/\.\*'\)/);
  });

  it("los helpers condicionales invocan a isValidHttpsCoverUrl", () => {
    const coverHelper = RULES.slice(
      RULES.indexOf("function hasValidCoverUrls"),
      RULES.indexOf("function hasValidWishlistCover"),
    );
    assert.equal(coverHelper.includes("isValidHttpsCoverUrl("), true);

    const wishHelper = RULES.slice(
      RULES.indexOf("function hasValidWishlistCover"),
      RULES.indexOf("match /catalog/"),
    );
    assert.equal(wishHelper.includes("isValidHttpsCoverUrl("), true);
  });
});

describe("firestore.rules — AC-CX05 (wiring en colecciones)", () => {
  const coverCollections = [
    ["match /series/{document=**}", "hasValidCoverUrls()"],
    ["match /games/{document=**}", "hasValidCoverUrls()"],
    ["match /books/{document=**}", "hasValidCoverUrls()"],
    ["match /vinyls/{document=**}", "hasValidCoverUrls()"],
    ["match /wishlist_items/{itemId}", "hasValidWishlistCover()"],
  ];

  for (const [header, guard] of coverCollections) {
    it(`${header} aplica ${guard} en create/update`, () => {
      const block = matchBlock(header);
      assert.ok(
        block.includes(`&& ${guard};`),
        `${header} debe usar ${guard} en sus allow create/update`,
      );
    });
  }
});
