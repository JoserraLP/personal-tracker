// =============================================================
// DZ-T10 — Reglas del cache de artistas (SEC-CACHE-01,
// AC-SEC-01-a, AC-SEC-01-b, AC-SEC-01-c).
//
// Especificación: openspec/changes/experiences-deezer-artists-cache/
// specs-delta.md §SEC-CACHE-01.
//
// Patrón: `tests/quotes/quotes.rules.test.mjs` — inspección estática
// del texto fuente de `firestore.rules` (sin emulador de Firebase, sin
// red, sin mocks de módulos) más un mini-intérprete del subconjunto de
// lenguaje usado por el bloque `match /recent_artists/{artistId}`: las
// condiciones se extraen del propio fichero de reglas y los escenarios
// (uid, payload, doc existente) son los datos del test. Un error de
// evaluación deniega, como hace Firestore. Solo lectura: este test no
// toca ficheros de origen. UTF-8 sin BOM.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** @param {string} rel Ruta relativa de este fichero. @returns {string} */
function read(rel) {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

const RULES = read("../../firestore.rules");

/* ================================================================== */
/* Infra: enmascaramiento, extracción de bloques y rutas de match     */
/* ================================================================== */

/**
 * Enmascara comentarios (`//`, `/* *\/`) y contenidos de cadena
 * sustituyéndolos por espacios, preservando longitud y saltos de línea,
 * para que el recuento de llaves y la localización de `match` no se
 * confundan con llaves dentro de comentarios.
 *
 * @param {string} src
 * @returns {string}
 */
function mask(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      out += "  ";
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        out += src[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < src.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      out += " ";
      i += 1;
      while (i < src.length && src[i] !== q) {
        if (src[i] === "\\") {
          out += "  ";
          i += 2;
          continue;
        }
        out += src[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < src.length) {
        out += " ";
        i += 1;
      }
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/**
 * Extrae el contenido interior del bloque cuya cabecera casa con `sig`.
 *
 * @param {string} src fuente original
 * @param {RegExp} sig patrón con la `{` final en la última posición
 * @returns {string}
 */
function extractBlock(src, sig) {
  const masked = mask(src);
  const m = sig.exec(masked);
  assert.ok(m, `no se encontró: ${sig}`);
  const open = m.index + m[0].length - 1;
  assert.equal(masked[open], "{", `mal patrón: ${sig}`);
  let depth = 0;
  for (let i = open; i < masked.length; i += 1) {
    if (masked[i] === "{") depth += 1;
    else if (masked[i] === "}") {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  throw new Error(`bloque sin cerrar: ${sig}`);
}

/**
 * Rutas resueltas de TODOS los `match` del fichero (cada `match`
 * interior hereda el prefijo de su bloque padre), en orden de archivo.
 *
 * @param {string} src
 * @returns {string[]}
 */
function extractMatchPaths(src) {
  const m = mask(src);
  const depthAt = new Array(m.length + 1).fill(0);
  let depth = 0;
  for (let i = 0; i < m.length; i += 1) {
    depthAt[i] = depth;
    if (m[i] === "{") depth += 1;
    else if (m[i] === "}") depth -= 1;
  }
  const re = /match\s+(\/(?:\{[^}]*\}|[^\s{}])*)\s*\{/g;
  const stack = [];
  const out = [];
  let hit;
  while ((hit = re.exec(m)) !== null) {
    const openPos = hit.index + hit[0].length - 1;
    const d = depthAt[openPos];
    while (stack.length && stack[stack.length - 1].d >= d) stack.pop();
    const parent = stack.map((entry) => entry.seg).join("/");
    const seg = hit[1].replace(/^\//, "");
    out.push(parent ? `${parent}/${seg}` : seg);
    stack.push({ d, seg });
  }
  return out;
}

/* ================================================================== */
/* Bloque recent_artists y sentencias allow                            */
/* ================================================================== */

const BLOCK = extractBlock(RULES, /match\s+\/recent_artists\/\{artistId\}\s*\{/);

/** Sentencias `allow <ops>: if <cond>;` del bloque, en orden de fichero. */
function allowStmts() {
  const clean = BLOCK.replace(/\/\/[^\n]*/g, "");
  const out = [];
  const re = /allow\s+([a-z]+(?:\s*,\s*[a-z]+)*)\s*:\s*if\s+([\s\S]*?);/g;
  let m;
  while ((m = re.exec(clean)) !== null) {
    out.push({
      ops: m[1].split(",").map((entry) => entry.trim()),
      cond: m[2].replace(/\s+/g, " ").trim(),
    });
  }
  return out;
}

const ALLOWS = allowStmts();

/** Condición literal de una operación. @param {string} op */
function condText(op) {
  const stmt = ALLOWS.find((entry) => entry.ops.includes(op));
  assert.ok(stmt, `el bloque recent_artists no declara allow ${op}`);
  return stmt.cond;
}

/* ================================================================== */
/* Mini-intérprete del subconjunto usado por el bloque                */
/* ================================================================== */

/** @param {string} src @returns {{k: string, v?: *}[]} */
function lex(src) {
  const toks = [];
  let i = 0;
  const isIdStart = (c) => /[A-Za-z_]/.test(c);
  const isIdPart = (c) => /[A-Za-z0-9_]/.test(c);
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\n" || c === "\t" || c === "\r") {
      i += 1;
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== q) {
        if (src[j] === "\\") {
          s += src[j + 1];
          j += 2;
          continue;
        }
        s += src[j];
        j += 1;
      }
      assert.ok(j < src.length, `cadena sin cerrar: ${src.slice(i)}`);
      toks.push({ k: "str", v: s });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j += 1;
      toks.push({ k: "num", v: Number(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (isIdStart(c)) {
      let j = i;
      while (j < src.length && isIdPart(src[j])) j += 1;
      toks.push({ k: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["&&", "||", "==", "!=", "<=", ">="].includes(two)) {
      toks.push({ k: two });
      i += 2;
      continue;
    }
    if ("(),[].!<>=".includes(c)) {
      toks.push({ k: c });
      i += 1;
      continue;
    }
    throw new Error(`token inesperado: ${c} en ${src.slice(i, i + 20)}`);
  }
  return toks;
}

/**
 * AST: lit/var/member/call/not/and/or/bin.
 * Precedencia: || < && < (== != < <= > >= in is) < ! < acceso/miembro.
 *
 * @param {string} src
 * @returns {object}
 */
function parseExpr(src) {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const eat = (k) => {
    if (peek() && peek().k === k) {
      p += 1;
      return true;
    }
    return false;
  };
  const expect = (k) => {
    assert.ok(eat(k), `se esperaba ${k} en ${JSON.stringify(toks.slice(p))}`);
  };

  function parseArgs() {
    const args = [];
    if (eat(")")) return args;
    for (;;) {
      args.push(parseOr());
      if (eat(",")) continue;
      expect(")");
      break;
    }
    return args;
  }

  function parsePrimary() {
    const tk = next();
    assert.ok(tk, "expresión incompleta");
    if (tk.k === "str") return { t: "lit", v: tk.v };
    if (tk.k === "num") return { t: "lit", v: tk.v };
    if (tk.k === "id" && tk.v === "null") return { t: "lit", v: null };
    if (tk.k === "id" && tk.v === "true") return { t: "lit", v: true };
    if (tk.k === "id" && tk.v === "false") return { t: "lit", v: false };
    if (tk.k === "id") return { t: "var", name: tk.v };
    if (tk.k === "(") {
      const e = parseOr();
      expect(")");
      return e;
    }
    throw new Error(`token inesperado: ${tk.k}`);
  }

  function parsePostfix() {
    let node = parsePrimary();
    for (;;) {
      if (peek() && peek().k === ".") {
        next();
        const id = next();
        assert.ok(id && id.k === "id", "se esperaba identificador tras .");
        if (peek() && peek().k === "(") {
          next();
          node = {
            t: "call",
            fn: { t: "member", obj: node, name: id.v },
            args: parseArgs(),
          };
        } else {
          node = { t: "member", obj: node, name: id.v };
        }
      } else {
        break;
      }
    }
    return node;
  }

  function parseUnary() {
    if (peek() && peek().k === "!") {
      next();
      return { t: "not", a: parseUnary() };
    }
    return parsePostfix();
  }

  function parseCmp() {
    const left = parseUnary();
    const pk = peek();
    if (!pk) return left;
    if (["==", "!=", "<", "<=", ">", ">="].includes(pk.k)) {
      next();
      return { t: "bin", op: pk.k, a: left, b: parseUnary() };
    }
    if (pk.k === "id" && (pk.v === "in" || pk.v === "is")) {
      next();
      return { t: "bin", op: pk.v, a: left, b: parseUnary() };
    }
    return left;
  }

  function parseAnd() {
    let left = parseCmp();
    while (peek() && peek().k === "&&") {
      next();
      left = { t: "and", a: left, b: parseCmp() };
    }
    return left;
  }

  function parseOr() {
    let left = parseAnd();
    while (peek() && peek().k === "||") {
      next();
      left = { t: "or", a: left, b: parseAnd() };
    }
    return left;
  }

  const ast = parseOr();
  assert.equal(
    p,
    toks.length,
    `sobra sintaxis: ${JSON.stringify(toks.slice(p))}`
  );
  return ast;
}

/** Timestamp de reglas: `is timestamp` y comparación por valor. */
class TS {
  /** @param {number} v */
  constructor(v) {
    this.v = v;
  }
}

/** @param {*} v @returns {string} nombre de tipo del lenguaje de reglas. */
function typeOf(v) {
  if (v === null || v === undefined) return "null";
  if (v instanceof TS) return "timestamp";
  if (Array.isArray(v)) return "list";
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
  return "map";
}

/** Igualdad `==` de reglas (timestamps por valor, ausente == null). */
function eq(a, b) {
  const aTs = a instanceof TS;
  const bTs = b instanceof TS;
  if (aTs || bTs) return aTs && bTs && a.v === b.v;
  if ((a === null || a === undefined) && (b === null || b === undefined)) {
    return true;
  }
  if (typeof a !== typeof b) return false;
  return a === b;
}

/** @param {object} ast @param {{vars: object}} env @returns {*} */
function evaluate(ast, env) {
  switch (ast.t) {
    case "lit":
      return ast.v;
    case "var": {
      assert.ok(
        Object.prototype.hasOwnProperty.call(env.vars, ast.name),
        `variable desconocida: ${ast.name}`
      );
      return env.vars[ast.name];
    }
    case "member": {
      const o = evaluate(ast.obj, env);
      assert.ok(
        o !== null && o !== undefined,
        `miembro '${ast.name}' sobre ${o}`
      );
      return o[ast.name];
    }
    case "not":
      return !evaluate(ast.a, env);
    case "and":
      return evaluate(ast.a, env) ? Boolean(evaluate(ast.b, env)) : false;
    case "or":
      return evaluate(ast.a, env) ? true : Boolean(evaluate(ast.b, env));
    case "bin": {
      if (ast.op === "is") {
        const name =
          ast.b.t === "var" ? ast.b.name : String(evaluate(ast.b, env));
        return typeOf(evaluate(ast.a, env)) === name;
      }
      const a = evaluate(ast.a, env);
      const b = evaluate(ast.b, env);
      if (ast.op === "==") return eq(a, b);
      if (ast.op === "!=") return !eq(a, b);
      if (ast.op === "<") return a < b;
      if (ast.op === "<=") return a <= b;
      if (ast.op === ">") return a > b;
      return a >= b;
    }
    case "call": {
      const fn = ast.fn;
      assert.equal(fn.t, "member", "llamada a forma no soportada");
      const obj = evaluate(fn.obj, env);
      const args = ast.args.map((entry) => evaluate(entry, env));
      if (fn.name === "size") return obj.length;
      if (typeof obj[fn.name] === "function") return obj[fn.name](...args);
      throw new Error(`método no soportado: ${fn.name}`);
    }
    default:
      throw new Error(`nodo AST desconocido: ${ast.t}`);
  }
}

/** AST cacheado por operación. @param {string} op */
const ASTS = new Map();
function astFor(op) {
  if (!ASTS.has(op)) ASTS.set(op, parseExpr(condText(op)));
  return ASTS.get(op);
}

/* ================================================================== */
/* Escenarios y simulación                                             */
/* ================================================================== */

const UID_A = "uidA";
const UID_B = "uidB";
const T0 = new TS(1_000_000);
const T1 = new TS(1_000_001);

/** Doc existente `recent_artists/{x}` de uidA con artistId "13". */
function existingDoc(overrides = {}) {
  return {
    ownerId: UID_A,
    artistId: "13",
    name: "Beyoncé",
    normalizedName: "beyonce",
    usedAt: T0,
    source: "remote",
    ...overrides,
  };
}

/** Payload de escritura válido para la rama validada. */
function validWrite(overrides = {}) {
  return { ...existingDoc(), usedAt: T1, ...overrides };
}

/**
 * Evalúa la sentencia `allow` de una operación con un escenario.
 * Un error de evaluación deniega (semántica de Firestore).
 *
 * @param {string} op "read"|"create"|"update"|"delete"
 * @param {{auth: object|null, artistId?: string,
 *          resourceData?: object|null, requestData?: object}} s
 * @returns {boolean}
 */
function allows(op, s) {
  try {
    return Boolean(
      evaluate(astFor(op), {
        vars: {
          artistId: s.artistId ?? "13",
          request: {
            auth: s.auth,
            resource: { data: s.requestData ?? {} },
          },
          resource: { data: s.resourceData ?? {} },
        },
      })
    );
  } catch {
    return false;
  }
}

const OPS = ["read", "create", "update", "delete"];

/* ================================================================== */
/* AC-SEC-01-a — el owner puede leer, escribir y borrar                */
/* ================================================================== */

test("AC-SEC-01-a · el bloque recent_artists existe y permite al owner leer, crear, actualizar y borrar", () => {
  // Estático: la ruta plana declarada literalmente y resuelta en raíz.
  assert.ok(
    RULES.includes("match /recent_artists/{artistId}"),
    "falta la declaración literal 'match /recent_artists/{artistId}'"
  );
  // Rutas resueltas relativas al prefijo raíz del service, igual que la
  // notación de la spec en el patrón de quotes.
  const ROOT = "databases/{database}/documents/";
  const paths = extractMatchPaths(RULES).map((p) =>
    p.startsWith(ROOT) ? p.slice(ROOT.length) : p
  );
  assert.ok(
    paths.includes("recent_artists/{artistId}"),
    `la ruta resuelta debe ser la colección PLANA recent_artists/{artistId}: ${JSON.stringify(paths)}`
  );
  assert.ok(
    paths.every(
      (p) => p === "recent_artists/{artistId}" || !p.endsWith("/recent_artists/{artistId}")
    ),
    "recent_artists no debe anidarse bajo users/{userId}"
  );

  // Estático (SEC-CACHE-01): read/delete con la equivalencia de isOwner().
  assert.match(
    condText("read"),
    /request\.auth\.uid\s*==\s*resource\.data\.ownerId/,
    "read/delete exigen ownerId == request.auth.uid"
  );
  assert.match(condText("delete"), /resource\.data\.ownerId/);
  assert.match(condText("delete"), /request\.auth\.uid/);

  // Simulación: uidA sobre su propio doc.
  const owner = { auth: { uid: UID_A }, resourceData: existingDoc() };
  assert.equal(allows("read", owner), true, "el owner lee su doc");
  assert.equal(allows("delete", owner), true, "el owner borra su doc");

  const write = { ...owner, requestData: validWrite() };
  assert.equal(allows("create", write), true, "el owner crea con payload válido");
  assert.equal(allows("update", write), true, "el owner actualiza con payload válido");

  // Sin sesión nadie pasa el gate inicial.
  for (const op of OPS) {
    assert.equal(
      allows(op, { auth: null, resourceData: existingDoc(), requestData: validWrite() }),
      false,
      `${op}: sin auth debe denegar`
    );
  }
});

/* ================================================================== */
/* AC-SEC-01-b — otro uid queda denegado                               */
/* ================================================================== */

test("AC-SEC-01-b · uidB no puede leer ni escribir un doc con ownerId=uidA (permission-denied)", () => {
  // Estático: las dos sentencias arrancan con el gate de sesión y owner.
  for (const op of OPS) {
    assert.match(
      condText(op),
      /request\.auth\s*!=\s*null/,
      `${op}: falta el gate de sesión`
    );
    assert.match(
      condText(op),
      /request\.auth\.uid\s*==\s*(resource|request\.resource)\.data\.ownerId/,
      `${op}: falta el gate owner-only`
    );
  }

  // Simulación: uidB contra el doc de uidA. Toda operación sobre un doc
  // con ownerId=A (lectura/borrado sobre el doc existente, escritura con
  // ownerId=A en el payload) queda denegada: el gate exige
  // request.auth.uid == ownerId en las dos ramas.
  const attack = { auth: { uid: UID_B }, resourceData: existingDoc() };
  assert.equal(allows("read", attack), false, "read: uidB no lee el doc de uidA");
  assert.equal(allows("delete", attack), false, "delete: uidB no borra el doc de uidA");
  for (const op of ["create", "update"]) {
    assert.equal(
      allows(op, { ...attack, requestData: validWrite({ ownerId: UID_A }) }),
      false,
      `${op}: uidB escribiendo ownerId=A debe denegarse`
    );
    assert.equal(
      allows(op, { ...attack, requestData: validWrite() }),
      false,
      `${op}: uidB sobre el doc de uidA debe denegarse`
    );
  }
});

/* ================================================================== */
/* AC-SEC-01-c — artistId != docId denegado                            */
/* ================================================================== */

test("AC-SEC-01-c · una escritura con artistId=99 sobre el doc {artistId:13} queda denegada", () => {
  // Estático: la rama validada obliga a `request.resource.data.artistId == artistId`.
  const validated = condText("update");
  assert.match(
    validated,
    /request\.resource\.data\.artistId\s*==\s*artistId/,
    "create/update exigen artistId == identificador del documento"
  );
  assert.match(validated, /request\.resource\.data\.name is string/);
  assert.match(validated, /request\.resource\.data\.name\.size\(\)\s*>\s*0/);
  assert.match(validated, /request\.resource\.data\.normalizedName is string/);
  assert.match(validated, /request\.resource\.data\.usedAt is timestamp/);

  const base = {
    auth: { uid: UID_A },
    artistId: "13",
    resourceData: existingDoc(),
  };

  // Contraste primero: payload coincidente ⇒ permitido.
  assert.equal(
    allows("create", { ...base, requestData: validWrite({ artistId: "13" }) }),
    true,
    "artistId coincidente debe crear"
  );
  assert.equal(
    allows("update", { ...base, requestData: validWrite({ artistId: "13" }) }),
    true,
    "artistId coincidente debe actualizar"
  );

  // Escritura con artistId="99" sobre el doc {artistId:"13"} ⇒ denegada.
  for (const op of ["create", "update"]) {
    assert.equal(
      allows(op, { ...base, requestData: validWrite({ artistId: "99" }) }),
      false,
      `${op}: artistId=99 sobre el doc 13 debe denegarse`
    );
  }

  // El desajuste de tipos también deniega (name no string, usedAt no timestamp).
  assert.equal(
    allows("update", { ...base, requestData: validWrite({ artistId: "13", name: 42 }) }),
    false,
    "update: name que no es string debe denegarse"
  );
  assert.equal(
    allows("update", { ...base, requestData: validWrite({ artistId: "13", name: "" }) }),
    false,
    "update: name vacío debe denegarse"
  );
  assert.equal(
    allows("update", {
      ...base,
      requestData: validWrite({ artistId: "13", usedAt: "ayer" }),
    }),
    false,
    "update: usedAt que no es timestamp debe denegarse"
  );
});

/* ================================================================== */
/* SEC-CACHE-01 — 3 allows: read,delete / create / update (ronda 2)    */
/* ================================================================== */

test("SEC-CACHE-01 · tres allows: read,delete; create sin resource; update con preimagen al final", () => {
  assert.equal(ALLOWS.length, 3, "exactamente tres sentencias allow en el bloque (3-allow baseline)");
  assert.deepEqual(ALLOWS[0].ops, ["read", "delete"], "la primera allow es read, delete");
  assert.deepEqual(ALLOWS[1].ops, ["create"], "la segunda allow es create (sin resource)");
  assert.deepEqual(ALLOWS[2].ops, ["update"], "la tercera allow es update (solo rama validada)");
  assert.ok(
    !/(?<!request\.)\bresource\./.test(ALLOWS[1].cond),
    "la allow de create no debe referenciar resource (es NULL en create)"
  );

  // Ninguna condición usa || (un OR anularía la validación de campos).
  for (const [i, entry] of ALLOWS.entries()) {
    assert.ok(
      !entry.cond.includes("||"),
      `allow #${i + 1} no debe contener || (anularía la validación): ${entry.cond}`
    );
  }
  assert.ok(
    !/\bupdate\b/.test(ALLOWS[0].ops.join(",")),
    "update no puede figurar en la allow sin validar"
  );
  const bareBlock = BLOCK.replace(/\/\/[^\n]*/g, "");
  assert.equal(
    (bareBlock.match(/allow\s+update\b/g) || []).length,
    1,
    "exactamente una allow de update en el bloque (3-allow baseline)"
  );
  assert.ok(
    !ALLOWS.slice(0, 2).some((entry) => entry.ops.includes("update")),
    "update no puede figurar en allow anteriores a la rama validada"
  );

  // La rama que sí gestiona update lleva TODAS las validaciones de campo.
  const updateCond = condText("update");
  for (const check of [
    /request\.auth\.uid\s*==\s*request\.resource\.data\.ownerId/,
    /request\.resource\.data\.artistId\s*==\s*artistId/,
    /request\.resource\.data\.name is string/,
    /request\.resource\.data\.name\.size\(\)\s*>\s*0/,
    /request\.resource\.data\.normalizedName is string/,
    /request\.resource\.data\.usedAt is timestamp/,
  ]) {
    assert.match(updateCond, check, "falta una validación en la rama de update");
  }
  // La guarda de apropiación (preimagen) va UNIDA con && como ÚLTIMA
  // condición de la allow de update: no es un OR que anule la validación
  // y solo afecta a `update` (create no toca `resource`).
  assert.ok(
    updateCond.endsWith("resource.data.ownerId == request.auth.uid"),
    `la guarda de preimagen debe ser la última condición de update: ${updateCond}`
  );

  // Si update colara en la primera allow, un payload inválido pasaría:
  // la simulación lo demuestra con el payload roto del escenario roto.
  const broken = {
    auth: { uid: UID_A },
    artistId: "13",
    resourceData: existingDoc(),
    requestData: validWrite({ artistId: "99", name: "", usedAt: "ayer" }),
  };
  assert.equal(allows("update", broken), false, "payload roto ⇒ denegado");

  // Simulación de apropiación (preimagen): un SEGUNDO owner escribiendo
  // el MISMO artistId con un payload válido queda DENIED en update: el
  // doc preexistente es de uidA y resource.data.ownerId != uidB.
  const takeover = {
    auth: { uid: UID_B },
    artistId: "13",
    resourceData: existingDoc(), // preimagen: doc de uidA
    requestData: validWrite({ ownerId: UID_B }), // payload válido de B
  };
  assert.equal(
    allows("update", takeover),
    false,
    "update: uidB no puede apropiarse del doc de uidA (guarda de preimagen)"
  );
  assert.equal(allows("read", takeover), false, "read: uidB no lee el doc de uidA");
  assert.equal(allows("delete", takeover), false, "delete: uidB no borra el doc de uidA");
});

/* ================================================================== */
/* UTF-8 sin BOM (patrón AC-U13)                                      */
/* ================================================================== */

test("los ficheros leídos están en UTF-8 sin BOM", () => {
  const bytes = readFileSync(new URL("../../firestore.rules", import.meta.url));
  const decoder = new TextDecoder("utf-8", { fatal: true });
  assert.ok(
    !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf),
    "firestore.rules: contiene BOM UTF-8"
  );
  assert.doesNotThrow(() => decoder.decode(bytes), "firestore.rules: no es UTF-8 válido");
});
