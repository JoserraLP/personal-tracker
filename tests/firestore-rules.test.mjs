// tests/firestore-rules.test.mjs — T-CX-24 (issue #330)
// Spec IDs: SEC-CX01, AC-CX04, AC-CX05.
//
// Estrategia: INSPECCION ESTATICA de firestore.rules (readFileSync). El
// emulador de Firebase y @firebase/rules-unit-testing NO estan disponibles en
// este entorno (node_modules no contiene ninguno de los dos paquetes), por lo
// que no se anaden casos de simulador vivo. AC-CX04/AC-CX05 se cubren parseando
// el contrato EXACTO del fichero de reglas (size y matches) y aplicandolo a las
// muestras de aceptacion/rechazo de la spec.
//
// Nunca se tocan ficheros fuente: este test solo lee.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES_PATH = path.join(ROOT, 'firestore.rules');

// ---------------------------------------------------------------------------
// Utilidades de inspeccion estatica
// ---------------------------------------------------------------------------

function readRules() {
  const buf = readFileSync(RULES_PATH);
  const text = buf.toString('utf8');
  assert.ok(!text.startsWith('\uFEFF'), 'firestore.rules no debe llevar BOM');
  return text;
}

/** Extrae el cuerpo de `function <name>(...) { ... }` contando llaves. */
function extractFunction(src, signature) {
  const start = src.indexOf(signature);
  assert.notEqual(start, -1, `falta la firma "${signature}"`);
  const open = src.indexOf('{', start + signature.length);
  assert.notEqual(open, -1, `falta "{" en "${signature}"`);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  throw new Error(`llaves desbalanceadas en "${signature}"`);
}

/** Extrae el bloque `match <ruta> { ... }` contando llaves. */
function extractMatch(src, route) {
  const header = `match ${route} {`;
  const start = src.indexOf(header);
  assert.notEqual(start, -1, `falta el bloque "${header}"`);
  const open = start + header.length - 1;
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  throw new Error(`llaves desbalanceadas en "${header}"`);
}

/** Minifica espacios para comparar patron exacto sin depender de formato. */
function compact(s) {
  return s.replace(/\s+/g, '');
}

/** Lineas no-comentario del cuerpo de una funcion. */
function codeLines(block) {
  return block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('//'));
}

const rules = readRules();

// Contrato extraido del propio fichero (no hardcodeado): size y matches.
const helperSignature = 'function isValidHttpsCoverUrl(value)';
const helperBody = extractFunction(rules, helperSignature);
const sizeMatch = helperBody.match(/value\.size\(\)\s*<=\s*(\d+)/);
const matchesMatch = helperBody.match(/value\.matches\('([^']+)'\)/);
assert.ok(sizeMatch, 'el helper debe declarar value.size() <= N');
assert.ok(matchesMatch, 'el helper debe declarar value.matches(...)');

const SIZE_CAP = Number(sizeMatch[1]);
const MATCHES_PATTERN = matchesMatch[1];

/** Espejo JS del predicado tal y como esta escrito en firestore.rules. */
function coverUrlAccepted(value) {
  return (
    typeof value === 'string' &&
    value.length <= SIZE_CAP &&
    new RegExp(MATCHES_PATTERN).test(value)
  );
}

const coverBody = extractFunction(rules, 'function hasValidCoverUrls()');
const wishlistBody = extractFunction(rules, 'function hasValidWishlistCover()');

const MEDIA_ROUTES = [
  '/series/{document=**}',
  '/games/{document=**}',
  '/books/{document=**}',
  '/vinyls/{document=**}',
];
const mediaBlocks = Object.fromEntries(
  MEDIA_ROUTES.map((r) => [r, extractMatch(rules, r)]),
);
const wishlistBlock = extractMatch(rules, '/wishlist_items/{itemId}');

// ---------------------------------------------------------------------------
// SEC-CX01 — firestore.rules: validacion condicional de portadas
// ---------------------------------------------------------------------------

describe('SEC-CX01 — firestore.rules: validacion condicional de portadas', () => {
  it('SEC-CX01: helper isValidHttpsCoverUrl con contrato exacto (string, size<=1000, ^https://)', () => {
    assert.ok(helperBody.length > 0, 'el helper existe');
    assert.match(
      compact(helperBody),
      /valueisstring/,
      'el helper exige que el valor sea string',
    );
    assert.equal(SIZE_CAP, 1000, 'el limite de size() debe ser exactamente 1000');
    assert.equal(
      MATCHES_PATTERN,
      '^https://.*',
      "el patron matches() debe ser exactamente '^https://.*'",
    );
    // Contrato completo, en el orden del delta de spec.
    assert.equal(
      compact(helperBody),
      compact(`return value is string
        && value.size() <= 1000
        && value.matches('^https://.*');`),
      'el cuerpo del helper debe coincidir con el esquema de SEC-CX01',
    );
  });

  it('SEC-CX01: series/games/books/vinyls referencian el helper para posterUrl y coverUrl', () => {
    for (const route of MEDIA_ROUTES) {
      const block = mediaBlocks[route];
      const allowLines = codeLines(block).filter((l) =>
        l.startsWith('allow create, update:'),
      );
      assert.equal(
        allowLines.length,
        1,
        `${route}: exactamente una sentencia allow create, update`,
      );
      assert.match(
        allowLines[0],
        /hasValidCoverUrls\(\)/,
        `${route}: create/update debe exigir hasValidCoverUrls()`,
      );
      assert.ok(
        !/allow\s+write:/.test(block),
        `${route}: sin "allow write" que bypasee la validacion`,
      );
    }
    // El helper se invoca SOLO sobre posterUrl/coverUrl (nunca otros campos).
    const calledFields = [...rules.matchAll(/isValidHttpsCoverUrl\(data\.(\w+)\)/g)].map(
      (m) => m[1],
    );
    assert.deepEqual(
      [...new Set(calledFields)].sort(),
      ['coverUrl', 'posterUrl'],
      'isValidHttpsCoverUrl solo se aplica a posterUrl/coverUrl',
    );
    // Las 4 colecciones de medios comparten el mismo cuerpo de validacion.
    assert.ok(coverBody.includes('isValidHttpsCoverUrl('), 'wrapper usa el helper');
  });

  it('SEC-CX01: wishlist_items referencia el helper solo para coverUrl', () => {
    const allowLines = codeLines(wishlistBlock).filter((l) =>
      l.startsWith('allow create, update:'),
    );
    assert.equal(allowLines.length, 1, 'exactamente una sentencia allow create, update');
    assert.match(
      allowLines[0],
      /hasValidWishlistCover\(\)/,
      'wishlist_items: create/update debe exigir hasValidWishlistCover()',
    );
    assert.ok(!/allow\s+write:/.test(wishlistBlock), 'sin "allow write" bypass');
    assert.ok(
      compact(wishlistBody).includes(
        compact(`(!("coverUrl" in data) || !(data.coverUrl is string)
          || isValidHttpsCoverUrl(data.coverUrl))`),
      ),
      'hasValidWishlistCover() valida condicionalmente coverUrl',
    );
    assert.ok(
      !wishlistBody.includes('posterPath') && !wishlistBody.includes('posterUrl'),
      'wishlist_items no valida posterUrl ni posterPath',
    );
    assert.ok(
      !coverBody.includes('posterPath'),
      'hasValidCoverUrls() no menciona posterPath',
    );
  });

  it('SEC-CX01: posterPath no es validado por este helper en ninguna parte', () => {
    // 1) El helper y sus wrappers jamas tocan posterPath.
    assert.ok(!helperBody.includes('posterPath'));
    assert.ok(!coverBody.includes('posterPath'));
    assert.ok(!wishlistBody.includes('posterPath'));

    // 2) Toda aparicion de posterPath en el fichero es comentario (intacto).
    const posterPathLines = rules
      .split('\n')
      .filter((l) => l.includes('posterPath'));
    assert.ok(posterPathLines.length > 0, 'posterPath sigue documentado en reglas');
    for (const line of posterPathLines) {
      assert.ok(
        line.trim().startsWith('//'),
        `posterPath solo puede aparecer en comentarios: ${line.trim()}`,
      );
      assert.ok(
        !/isValidHttpsCoverUrl|hasValid(CoverUrls|WishlistCover)/.test(line),
        `posterPath nunca se asocia al helper: ${line.trim()}`,
      );
    }

    // 3) Ningun bloque de las 5 colecciones condiciona nada sobre posterPath.
    for (const [route, block] of [
      ...Object.entries(mediaBlocks),
      ['/wishlist_items/{itemId}', wishlistBlock],
    ]) {
      const code = codeLines(block).join('\n');
      assert.ok(!code.includes('posterPath'), `${route}: posterPath intangible`);
    }
  });

  it('SEC-CX01: validacion condicional (solo si existe y es string; ausentes nunca se bloquean)', () => {
    // patron exacto: (!("X" in data) || !(data.X is string) || isValidHttpsCoverUrl(data.X))
    for (const field of ['posterUrl', 'coverUrl']) {
      assert.ok(
        compact(coverBody).includes(
          compact(`(!("${field}" in data) || !(data.${field} is string)
            || isValidHttpsCoverUrl(data.${field}))`),
        ),
        `hasValidCoverUrls(): ${field} condicionado a existir y ser string`,
      );
    }
    assert.ok(
      compact(wishlistBody).includes(
        compact(`(!("coverUrl" in data) || !(data.coverUrl is string)
          || isValidHttpsCoverUrl(data.coverUrl))`),
      ),
      'hasValidWishlistCover(): coverUrl condicionado a existir y ser string',
    );
    // Ausente => la clausula disyuntiva cortocircuita y el formato ni se
    // evalua: el guard de ausencia va PRIMERO en cada termino.
    assert.ok(
      compact(coverBody).includes(
        compact(`return (!("posterUrl" in data) || !(data.posterUrl is string)
          || isValidHttpsCoverUrl(data.posterUrl))
        && (!("coverUrl" in data) || !(data.coverUrl is string)
          || isValidHttpsCoverUrl(data.coverUrl));`),
      ),
      'el guard de ausencia precede a la validacion de formato',
    );
  });
});

// ---------------------------------------------------------------------------
// AC-CX04 — URL https valida aceptada por las reglas (simulador: no disponible)
// ---------------------------------------------------------------------------

describe('AC-CX04 — URL https valida aceptada por las reglas', () => {
  it('AC-CX04: el predicado extraido de firestore.rules acepta https://imgs.example/p.jpg (<=1000)', () => {
    assert.equal(SIZE_CAP, 1000);
    assert.equal(MATCHES_PATTERN, '^https://.*');
    const valid = 'https://imgs.example/p.jpg';
    assert.ok(valid.length <= 1000);
    assert.ok(coverUrlAccepted(valid), 'URL https corta aceptada');
    // Limite exacto: 1000 caracteres https:// -> acepta; 1001 -> rechaza.
    const atCap = `https://${'a'.repeat(SIZE_CAP - 'https://'.length)}`;
    assert.equal(atCap.length, 1000);
    assert.ok(coverUrlAccepted(atCap), 'URL https de exactamente 1000 chars aceptada');
    assert.ok(!coverUrlAccepted(`${atCap}a`), 'URL de 1001 chars rechazada');
    assert.ok(!coverUrlAccepted(12345), 'no-string rechazado');
  });

  it('AC-CX04: create/update de las 5 colecciones exigen el helper (sin bypass)', () => {
    for (const [route, block] of [
      ...Object.entries(mediaBlocks),
      ['/wishlist_items/{itemId}', wishlistBlock],
    ]) {
      const writes = codeLines(block).filter(
        (l) => l.startsWith('allow create') || l.startsWith('allow write'),
      );
      assert.ok(writes.length > 0, `${route}: tiene reglas de escritura`);
      for (const line of writes) {
        assert.match(
          line,
          /hasValidCoverUrls\(\)|hasValidWishlistCover\(\)/,
          `${route}: toda escritura pasa por la validacion de portada (${line})`,
        );
      }
    }
  });
});

// ---------------------------------------------------------------------------
// AC-CX05 — javascript:/data:/http:// rechazados por las reglas
// ---------------------------------------------------------------------------

describe('AC-CX05 — javascript:/data:/http:// rechazados por las reglas', () => {
  it('AC-CX05: el predicado rechaza javascript:, data: y http://', () => {
    const rejected = [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://insecure.example/p.jpg',
      '//protocol-relative.example/p.jpg',
      '',
    ];
    for (const value of rejected) {
      assert.equal(
        coverUrlAccepted(value),
        false,
        `debe rechazarse: ${JSON.stringify(value)}`,
      );
    }
  });

  it('AC-CX05: el patron regex de las reglas es exactamente ^https://.* (sin alternativas)', () => {
    assert.equal(MATCHES_PATTERN, '^https://.*');
    // Ningun esquema no-https puede satisfacer el patron.
    for (const scheme of ['javascript:', 'data:', 'http:', 'ftp:', 'file:']) {
      assert.equal(
        new RegExp(MATCHES_PATTERN).test(`${scheme}example`),
        false,
        `el patron no admite ${scheme}`,
      );
    }
    // No existe ninguna otra condicion de esquema alternativa en el fichero
    // (p. ej. 'https?://' o listas de esquemas permitidos).
    assert.ok(
      !rules.includes('https?://'),
      'no se admiten variantes de patron de esquema',
    );
  });
});

// ---------------------------------------------------------------------------
// Regresion: reglas y helpers preexistentes intactos (guard)
// ---------------------------------------------------------------------------

describe('regresion — reglas previas intactas tras SEC-CX01', () => {
  it('los helpers preexistentes siguen presentes', () => {
    for (const signature of [
      'rules_version',
      'function isAdmin()',
      'function isAllowedUser()',
      'function isOwner(userId)',
      'function isValidEntry()',
      'function isValidCollection()',
      'function isValidMovieCollection()',
      'function isValidMovieDoc()',
      'function isValidQuoteDoc()',
    ]) {
      assert.ok(rules.includes(signature), `helper/pre-condicion ausente: ${signature}`);
    }
  });

  it('los match blocks preexistentes siguen presentes', () => {
    for (const route of [
      '/allowedUsers/{allowedEmail}',
      '/catalog/{mediaId}',
      '/users/{userId}',
      '/movies/{itemId}',
      '/movie_collections/{id}',
      '/series_collections/{id}',
      '/books/{document=**}',
      '/games/{document=**}',
      '/vinyls/{document=**}',
      '/entries/{mediaId}',
      '/collections/{itemId}',
      '/quotes/{quoteId}',
      '/wishlist/{itemId}',
      '/anime/{itemId}',
    ]) {
      assert.ok(
        rules.includes(`match ${route}`),
        `match block ausente: match ${route}`,
      );
    }
    // quotes: el create conserva hasOnly de los 9 campos de DB-Q01.
    const quotes = extractMatch(rules, '/quotes/{quoteId}');
    assert.match(quotes, /hasOnly\(\["text", "author", "sourceType", "sourceTitle", "sourceDetail", "reflection", "favorite", "createdAt", "updatedAt"\]\)/);
    // Llaves balanceadas del fichero completo (chequeo local de sintaxis).
    const opens = (rules.match(/\{/g) || []).length;
    const closes = (rules.match(/\}/g) || []).length;
    assert.equal(opens, closes, 'llaves balanceadas en firestore.rules');
  });
});
