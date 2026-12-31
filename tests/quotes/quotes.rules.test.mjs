// T-Q02 (section Quotes) - QA de `firestore.rules` para SEC-Q01..SEC-Q04,
// DB-Q01, AC-SECQ1-1, AC-SECQ1-2, AC-SECQ2-1, AC-SECQ2-2, AC-SECQ2-3,
// AC-SECQ3-1, AC-DBQ01-1, AC-DBQ01-2 y AC-F2-Q1
// (openspec/changes/quotes-section/specs-delta.md).
//
// Patron: `tests/ui/cards-uniformity.test.mjs` — aserciones sobre el texto
// fuente con `readFileSync` (sin emulador de Firebase, sin red, sin mocks
// de modulos). No hay infraestructura previa de evaluacion de reglas en el
// repo, asi que ademas de la verificacion estatica se monta aqui un
// mini-interprete del subconjunto de lenguaje de reglas usado por el bloque
// `match /quotes/{quoteId}`: las CONDICIONES se extraen del propio
// firestore.rules y los ESCENARIOS (uid, payload, timestamps) son los datos
// del test. Los gates preexistentes (isAdmin/isAllowedUser/isOwner, T-L01)
// se implementan en JS porque su cuerpo usa interpolacion `$(...)` fuera del
// subconjunto interpretado; el bloque quotes solo tiene que invocarlos.
// Solo lectura: este test no toca ficheros de origen.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** @param {string} rel Ruta relativa de este fichero. @returns {string} */
function read(rel) {
  return readFileSync(new URL(rel, import.meta.url), "utf8");
}

/** @param {string} rel @returns {Buffer} bytes crudos. */
function readBytes(rel) {
  return readFileSync(new URL(rel, import.meta.url));
}

const RULES = read("../../firestore.rules");

/* ================================================================== */
/* Infra: extraccion de bloques, matchs anidados y parseo de reglas    */
/* ================================================================== */

/**
 * Enmascara comentarios (`//`, `/* *\/`) y contenidos de cadena
 * sustituyendolos por espacios, preservando longitud y saltos de linea.
 * Asi el recuento de llaves y la localizacion de `match` no se confunden
 * con llaves dentro de comentarios o de la regex del allowlist.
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
 * Extrae el contenido entre la `{` que cierra `sig` y su llave de cierre
 * correspondiente. Indices identicos entre fuente enmascarada y original.
 * @param {string} src fuente original
 * @param {RegExp} sig patron con la `{` final en la ultima posicion
 * @returns {string} contenido interior del bloque
 */
function extractBlock(src, sig) {
  const masked = mask(src);
  const m = sig.exec(masked);
  assert.ok(m, `no se encontro: ${sig}`);
  const open = m.index + m[0].length - 1;
  assert.equal(masked[open], "{", `mal patron: ${sig}`);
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
 * Rutas de TODOS los `match` resolviendo el anidamiento (cada `match`
 * interior hereda el prefijo de su bloque padre), en orden de fichero.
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
    const parent = stack.map((e) => e.seg).join("/");
    const seg = hit[1].replace(/^\//, "");
    out.push(parent ? `${parent}/${seg}` : seg);
    stack.push({ d, seg });
  }
  return out;
}

/* --------------------------- lexer ------------------------------- */

/**
 * Tokeniza el subconjunto de lenguaje de reglas usado por las citas.
 * @param {string} src
 * @returns {{k: string, v?: *}[]}
 */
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

/* --------------------------- parser ------------------------------ */

/**
 * AST de la condicion: lit/list/var/member/call/not/and/or/bin.
 * Precedencia: || < && < (== != < <= > >= in is) < ! < acceso/miembro.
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
    assert.ok(tk, "expresion incompleta");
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
    if (tk.k === "[") {
      const items = [];
      if (eat("]")) return { t: "list", items };
      for (;;) {
        items.push(parseOr());
        if (eat(",")) continue;
        expect("]");
        break;
      }
      return { t: "list", items };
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
          node = { t: "call", fn: { t: "member", obj: node, name: id.v }, args: parseArgs() };
        } else {
          node = { t: "member", obj: node, name: id.v };
        }
      } else if (peek() && peek().k === "(") {
        next();
        node = { t: "call", fn: node, args: parseArgs() };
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
  assert.equal(p, toks.length, `sobra sintaxis: ${JSON.stringify(toks.slice(p))}`);
  return ast;
}

/* ------------------------- evaluador ----------------------------- */

/** Timestamp de reglas: igualdad por valor, `is timestamp`. */
class TS {
  /** @param {number} v */
  constructor(v) {
    this.v = v;
  }
}

/**
 * Igualdad `==` de reglas (timestamps por valor, ausente == null).
 * @param {*} a
 * @param {*} b
 * @returns {boolean}
 */
function eq(a, b) {
  const aTs = a instanceof TS;
  const bTs = b instanceof TS;
  if (aTs || bTs) return aTs && bTs && a.v === b.v;
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (typeof a !== typeof b) return false;
  return a === b;
}

/**
 * @param {*} v
 * @returns {string} nombre de tipo del lenguaje de reglas
 */
function typeOf(v) {
  if (v === null || v === undefined) return "null";
  if (v instanceof TS) return "timestamp";
  if (Array.isArray(v)) return "list";
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return Number.isInteger(v) ? "int" : "float";
  return "map";
}

/**
 * Llama a un metodo del subconjunto soportado.
 * @param {*} obj
 * @param {string} name
 * @param {*[]} args
 * @returns {*}
 */
function callMethod(obj, name, args) {
  if (name === "size") return obj.length;
  if (name === "keys") return Object.keys(obj);
  if (name === "hasOnly") {
    const allowed = args[0];
    return obj.every((k) => allowed.includes(k));
  }
  if (name === "trim") return obj.trim();
  if (name === "matches") return new RegExp(args[0]).test(obj);
  if (typeof obj[name] === "function") return obj[name](...args);
  throw new Error(`metodo no soportado: ${name}`);
}

/**
 * @param {object} ast
 * @param {{vars: object, funcs: object}} env
 * @returns {*}
 */
function evaluate(ast, env) {
  switch (ast.t) {
    case "lit":
      return ast.v;
    case "list":
      return ast.items.map((x) => evaluate(x, env));
    case "var": {
      assert.ok(
        Object.prototype.hasOwnProperty.call(env.vars, ast.name),
        `variable desconocida: ${ast.name}`
      );
      return env.vars[ast.name];
    }
    case "member": {
      const o = evaluate(ast.obj, env);
      assert.ok(o !== null && o !== undefined, `miembro '${ast.name}' sobre ${o}`);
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
        const name = ast.b.t === "var" ? ast.b.name : String(evaluate(ast.b, env));
        return typeOf(evaluate(ast.a, env)) === name;
      }
      const a = evaluate(ast.a, env);
      const b = evaluate(ast.b, env);
      if (ast.op === "==") return eq(a, b);
      if (ast.op === "!=") return !eq(a, b);
      if (ast.op === "in") {
        if (Array.isArray(b)) return b.some((x) => eq(x, a));
        if (b !== null && typeof b === "object") {
          return typeof a === "string" && Object.prototype.hasOwnProperty.call(b, a);
        }
        throw new Error("`in` sobre tipo no soportado");
      }
      if (ast.op === "<") return a < b;
      if (ast.op === "<=") return a <= b;
      if (ast.op === ">") return a > b;
      return a >= b;
    }
    case "call": {
      const fn = ast.fn;
      if (fn.t === "member") {
        const obj = evaluate(fn.obj, env);
        const args = ast.args.map((a) => evaluate(a, env));
        return callMethod(obj, fn.name, args);
      }
      assert.equal(fn.t, "var", "llamada a forma no soportada");
      const impl = env.funcs[fn.name];
      assert.ok(impl, `funcion de reglas no soportada: ${fn.name}`);
      return impl(ast.args.map((a) => evaluate(a, env)), env);
    }
    default:
      throw new Error(`nodo AST desconocido: ${ast.t}`);
  }
}

/* ------------------- bloque y funcion de citas ------------------- */

const QUOTES_BLOCK = extractBlock(RULES, /match\s+\/quotes\/\{quoteId\}\s*\{/);
const QUOTES_CLEAN = QUOTES_BLOCK.replace(/\/\/[^\n]*/g, "");
const QUOTE_DOC_FN = extractBlock(
  RULES,
  /function\s+isValidQuoteDoc\s*\(\s*\)\s*\{/
);

/** @returns {object} AST de `return` de isValidQuoteDoc(). */
function quoteDocAst() {
  const inner = QUOTE_DOC_FN;
  const r = inner.indexOf("return");
  assert.notEqual(r, -1, "isValidQuoteDoc sin return");
  const expr = inner.slice(r + "return".length, inner.lastIndexOf(";"));
  return parseExpr(expr.trim());
}
const QUOTE_DOC_AST = quoteDocAst();

/**
 * Sentencias `allow <ops>: if <cond>;` del bloque de citas.
 * @returns {{ops: string[], cond: string}[]}
 */
function allowStmts() {
  const out = [];
  const re = /allow\s+([a-z]+(?:\s*,\s*[a-z]+)*)\s*:\s*if\s+([\s\S]*?);/g;
  let m;
  while ((m = re.exec(QUOTES_CLEAN)) !== null) {
    out.push({ ops: m[1].split(",").map((s) => s.trim()), cond: m[2].trim() });
  }
  return out;
}
const ALLOWS = allowStmts();

/** AST cacheado por operacion. @param {string} op */
function condFor(op) {
  const stmt = ALLOWS.find((s) => s.ops.includes(op));
  assert.ok(stmt, `el bloque quotes no declara allow ${op}`);
  return parseExpr(stmt.cond);
}

/* ------------------------- escenarios ---------------------------- */

const UID_A = "uidA";
const UID_B = "uidB";
const EMAIL_A = "ana@example.com";
const EMAIL_B = "bruno@example.com";
const ALLOWED = new Set([EMAIL_A, EMAIL_B]);
const T0 = new TS(1000000);
const T1 = new TS(1000001);

/** Usuario autenticado y permitido (isAllowedUser() == true). */
const authA = { uid: UID_A, token: { email: EMAIL_A, email_verified: true } };

/** Payload valido con exactamente los 9 campos de DB-Q01. */
function validPayload(over = {}) {
  return {
    text: "El precio de la libertad",
    author: "Ana",
    sourceType: "book",
    sourceTitle: "Relato",
    sourceDetail: "p. 12",
    reflection: "Buena",
    favorite: false,
    createdAt: T0,
    updatedAt: T0,
    ...over,
  };
}

/**
 * Evalua una sentencia `allow` del bloque quotes con un escenario.
 * Un error de evaluacion deniega (semantica de Firestore).
 * @param {string} op "read" | "create" | "update" | "delete"
 * @param {{auth: object|null, userId: string, requestData?: object,
 *          resourceData?: object, time?: TS}} s
 * @returns {boolean}
 */
function envFor(s) {
  const request = {
    auth: s.auth,
    time: s.time ?? T0,
    resource: { data: s.requestData ?? {} },
  };
  const env = {
    vars: { request, resource: { data: s.resourceData ?? {} }, userId: s.userId },
    funcs: {
      isAdmin: () =>
        s.auth != null &&
        s.auth.token.email_verified === true &&
        s.auth.token.email === "djoserralozanopinilla@gmail.com",
      isAllowedUser: () =>
        s.auth != null &&
        s.auth.token.email_verified === true &&
        (env.funcs.isAdmin() || ALLOWED.has(s.auth.token.email)),
      isOwner: () => s.auth != null && s.auth.uid === s.userId,
      isValidQuoteDoc: (args, e) =>
        evaluate(QUOTE_DOC_AST, {
          ...e,
          vars: { ...e.vars, data: e.vars.request.resource.data },
        }),
    },
  };
  return env;
}

function allows(op, s) {
  try {
    return Boolean(evaluate(condFor(op), envFor(s)));
  } catch {
    return false;
  }
}

/** @param {string} op @returns {string} condicion literal de la operacion. */
function condText(op) {
  const stmt = ALLOWS.find((s) => s.ops.includes(op));
  assert.ok(stmt, `el bloque quotes no declara allow ${op}`);
  return stmt.cond;
}

/**
 * Extrae una lista literal de cadenas de una condicion.
 * @param {string} text
 * @param {RegExp} re patron con el grupo 1 entre corchetes
 * @returns {string[]}
 */
function stringList(text, re) {
  const m = re.exec(text);
  assert.ok(m, `no se encontro lista en: ${text.slice(0, 120)}`);
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]);
}

const NINE_FIELDS = [
  "text",
  "author",
  "sourceType",
  "sourceTitle",
  "sourceDetail",
  "reflection",
  "favorite",
  "createdAt",
  "updatedAt",
];

const SIX_TYPES = ["movie", "series", "book", "person", "music", "other"];

/* ================================================================== */
/* AC-SECQ1-1 - owner-only                                            */
/* ================================================================== */

test("AC-SECQ1-1 - uidA no puede leer ni escribir la cita de uidB (owner-only)", () => {
  // Estatico (SEC-Q01): las 4 operaciones exigen isAllowedUser() && isOwner(userId).
  for (const op of ["read", "create", "update", "delete"]) {
    assert.match(
      condText(op),
      /isAllowedUser\(\)\s*&&\s*isOwner\(userId\)/,
      `${op}: falta el gate owner-only`
    );
  }
  // Simulacion: uidA (permitido) contra la cita de uidB.
  const escenario = {
    auth: authA,
    userId: UID_B,
    requestData: validPayload(),
    resourceData: validPayload(),
    time: T0,
  };
  for (const op of ["read", "create", "update", "delete"]) {
    assert.equal(allows(op, escenario), false, `${op}: uidA no debe acceder a cita de uidB`);
  }
  // Contraste: el dueno si puede leer y borrar su propia cita.
  const dueno = { ...escenario, userId: UID_A };
  assert.equal(allows("read", dueno), true, "el dueno debe poder leer");
  assert.equal(allows("delete", dueno), true, "el dueno debe poder borrar");
});

/* ================================================================== */
/* AC-SECQ1-2 - no autenticado                                        */
/* ================================================================== */

test("AC-SECQ1-2 - sin sesion cualquier operacion sobre quotes/* esta denegada", () => {
  const escenario = {
    auth: null,
    userId: UID_A,
    requestData: validPayload(),
    resourceData: validPayload(),
    time: T0,
  };
  for (const op of ["read", "create", "update", "delete"]) {
    assert.equal(allows(op, escenario), false, `${op}: sin auth debe denegar`);
  }
  // SEC-Q01/SEC-Q02: el gate arranca en isAllowedUser(), que exige sesion.
  assert.match(
    QUOTES_CLEAN,
    /allow\s+read:\s*if\s+isAllowedUser\(\)/,
    "read debe exigir isAllowedUser()"
  );
});

/* ================================================================== */
/* AC-SECQ2-1 - hasOnly con la lista exacta de 9 campos               */
/* ================================================================== */

test("AC-SECQ2-1 - create con campo extra tags rechazado por hasOnly de los 9 campos", () => {
  // Estatico (SEC-Q02): lista exacta de DB-Q01, ni una mas ni una menos.
  const lista = stringList(condText("create"), /hasOnly\(\[([^\]]*)\]\)/);
  assert.deepEqual(lista, NINE_FIELDS, "hasOnly no coincide con los 9 campos de DB-Q01");

  const base = {
    auth: authA,
    userId: UID_A,
    resourceData: {},
    time: T0,
  };
  // Payload valido con los 9 campos: pasa hasOnly.
  assert.equal(
    allows("create", { ...base, requestData: validPayload() }),
    true,
    "payload de 9 campos debe crear"
  );
  // Mismo payload + tags: rechazado.
  assert.equal(
    allows("create", { ...base, requestData: validPayload({ tags: [] }) }),
    false,
    "campo extra 'tags' debe rechazarse"
  );
  assert.equal(
    allows("create", { ...base, requestData: validPayload({ id: "doc1" }) }),
    false,
    "campo extra 'id' debe rechazarse"
  );
});

/* ================================================================== */
/* AC-SECQ2-2 - author solo espacios rechazado                        */
/* ================================================================== */

test("AC-SECQ2-2 - create con author '   ' (solo espacios) rechazado", () => {
  assert.match(
    QUOTE_DOC_FN,
    /data\.author\.trim\(\)\s*!=\s*""/,
    "isValidQuoteDoc debe exigir author.trim() != \"\""
  );
  const create = allows("create", {
    auth: authA,
    userId: UID_A,
    requestData: validPayload({ author: "   " }),
    time: T0,
  });
  assert.equal(create, false, "author de solo espacios debe rechazarse");
  // Contraste: sin campo author (opcional) si se acepta.
  const { author, ...sinAuthor } = validPayload();
  assert.equal(
    allows("create", { auth: authA, userId: UID_A, requestData: sinAuthor, time: T0 }),
    true,
    "author ausente es valido (opcional)"
  );
});

/* ================================================================== */
/* AC-SECQ2-3 - text solo espacios rechazado                          */
/* ================================================================== */

test("AC-SECQ2-3 - create con text '   ' (solo espacios) rechazado", () => {
  assert.match(
    QUOTE_DOC_FN,
    /data\.text\.trim\(\)\s*!=\s*""/,
    "isValidQuoteDoc debe exigir text.trim() != \"\""
  );
  assert.equal(
    allows("create", {
      auth: authA,
      userId: UID_A,
      requestData: validPayload({ text: "   " }),
      time: T0,
    }),
    false,
    "text de solo espacios debe rechazarse"
  );
  assert.equal(
    allows("create", {
      auth: authA,
      userId: UID_A,
      requestData: validPayload({ text: "" }),
      time: T0,
    }),
    false,
    "text vacio debe rechazarse"
  );
});

/* ================================================================== */
/* AC-SECQ3-1 - createdAt inmutable en update                         */
/* ================================================================== */

test("AC-SECQ3-1 - update que cambia createdAt rechazado", () => {
  // Estatico (SEC-Q03).
  assert.match(
    condText("update"),
    /request\.resource\.data\.createdAt\s*==\s*resource\.data\.createdAt/,
    "update debe fijar createdAt == resource.data.createdAt"
  );
  assert.match(
    condText("update"),
    /request\.resource\.data\.updatedAt\s*==\s*request\.time/,
    "update debe recalcular updatedAt == request.time"
  );

  const existente = validPayload({ createdAt: T0, updatedAt: T0 });
  // Cambio de createdAt (T0 -> T1): rechazado.
  assert.equal(
    allows("update", {
      auth: authA,
      userId: UID_A,
      requestData: { favorite: true, createdAt: T1, updatedAt: T1 },
      resourceData: existente,
      time: T1,
    }),
    false,
    "cambiar createdAt debe rechazarse"
  );
  // Parche valido sin tocar createdAt: aceptado.
  assert.equal(
    allows("update", {
      auth: authA,
      userId: UID_A,
      requestData: { favorite: true, createdAt: T0, updatedAt: T1 },
      resourceData: existente,
      time: T1,
    }),
    true,
    "parche valido debe aceptarse"
  );
});

/* ================================================================== */
/* AC-DBQ01-1 - payload valido guarda exactamente los 9 campos        */
/* ================================================================== */

test("AC-DBQ01-1 - payload valido: create admitido con exactamente los 9 campos", () => {
  const payload = validPayload();
  assert.equal(Object.keys(payload).length, 9, "el payload de referencia tiene 9 campos");
  assert.deepEqual(Object.keys(payload).sort(), [...NINE_FIELDS].sort());

  assert.equal(
    allows("create", { auth: authA, userId: UID_A, requestData: payload, time: T0 }),
    true,
    "payload valido debe crear"
  );
  // Estatico: hasOnly lista exactamente esos 9 campos y los obligatorios presentes.
  const create = condText("create");
  assert.deepEqual(stringList(create, /hasOnly\(\[([^\]]*)\]\)/), NINE_FIELDS);
  for (const req of ["text", "sourceType", "favorite", "createdAt", "updatedAt"]) {
    assert.ok(
      create.includes(`"${req}" in request.resource.data`),
      `create debe exigir la presencia de ${req}`
    );
  }
  assert.match(
    create,
    /request\.resource\.data\.createdAt\s*==\s*request\.time/,
    "createdAt es serverTimestamp"
  );
  assert.match(
    create,
    /request\.resource\.data\.updatedAt\s*==\s*request\.time/,
    "updatedAt es serverTimestamp"
  );
});

/* ================================================================== */
/* AC-DBQ01-2 - sourceType fuera del enum                             */
/* ================================================================== */

test("AC-DBQ01-2 - payload con sourceType 'podcast' rechazado", () => {
  // Estatico (DB-Q01): enum exacto de 6 valores.
  const enumList = stringList(
    QUOTE_DOC_FN,
    /data\.sourceType\s+in\s+\[([^\]]*)\]/
  );
  assert.deepEqual(enumList, SIX_TYPES, "enum sourceType != los 6 valores de DB-Q01");

  assert.equal(
    allows("create", {
      auth: authA,
      userId: UID_A,
      requestData: validPayload({ sourceType: "podcast" }),
      time: T0,
    }),
    false,
    "sourceType 'podcast' debe rechazarse"
  );
  assert.equal(
    allows("update", {
      auth: authA,
      userId: UID_A,
      requestData: { favorite: true, sourceType: "podcast", createdAt: T0, updatedAt: T1 },
      resourceData: validPayload(),
      time: T1,
    }),
    false,
    "update con sourceType 'podcast' debe rechazarse"
  );
  assert.equal(
    allows("create", {
      auth: authA,
      userId: UID_A,
      requestData: validPayload({ sourceType: "book" }),
      time: T0,
    }),
    true,
    "sourceType 'book' del enum debe aceptarse"
  );
});

/* ================================================================== */
/* AC-F2-Q1 - baseline de 32 match previos + quotes anidado           */
/* ================================================================== */

/**
 * Baseline congelada: las 31 rutas resueltas de la especificacion (sin
 * quotes) + `recent_artists/{artistId}` (ruta plana raiz, ownerId como
 * campo) que anade change experiences-deezer-artists-cache por encima de
 * las 31 previas -> 32 rutas.
 */
const BASELINE = [
  "databases/{database}/documents",
  "databases/{database}/documents/allowedUsers/{allowedEmail}",
  "databases/{database}/documents/catalog/{mediaId}",
  "databases/{database}/documents/catalog/{document=**}",
  "users/{userId}",
  "users/{userId}/movies/{itemId}",
  "users/{userId}/movie_collections/{id}",
  "users/{userId}/series/{document=**}",
  "users/{userId}/series_collections/{id}",
  "users/{userId}/books/{document=**}",
  "users/{userId}/book_collections/{collectionId}",
  "users/{userId}/games/{document=**}",
  "users/{userId}/game_collections/{id}",
  "users/{userId}/vinyls/{document=**}",
  "users/{userId}/vinyl_collections/{collectionId}",
  "users/{userId}/anime/{itemId}",
  "users/{userId}/entries/{mediaId}",
  "users/{userId}/chapters/{itemId}",
  "users/{userId}/collections/{itemId}",
  "users/{userId}/recipes/{itemId}",
  "users/{userId}/ingredients/{itemId}",
  "users/{userId}/menus/{itemId}",
  "users/{userId}/tags/{itemId}",
  "users/{userId}/gym-workouts/{itemId}",
  "users/{userId}/gym-exercises/{itemId}",
  "users/{userId}/wishlist/{itemId}",
  "users/{userId}/wishlist_items/{itemId}",
  "users/{userId}/wishlist_categories/{categoryId}",
  "users/{userId}/experiences/{itemId}",
  "users/{userId}/experience_categories/{categoryId}",
  "users/{userId}/notifications/{notifId}",
  "databases/{database}/documents/recent_artists/{artistId}",
];

/**
 * Notacion de la especificacion: la rama `users/` se escribe relativa a
 * `databases/{database}/documents` (por eso la spec lista `users/{userId}`
 * y fija la nueva ruta resuelta como `users/{userId}/quotes/{quoteId}`),
 * mientras la raiz y sus hijos directos (allowedUsers, catalog) se listan
 * completos. `…` en la spec significa el bloque padre correspondiente.
 * Ademas la spec lista el wildcard anidado como `catalog/{document=**}`
 * (omite el segmento variable `{mediaId}` de `match /catalog/{mediaId}`),
 * unico caso del fichero en que el padre inmediato es una variable: aqui
 * se reproduce esa abreviatura para poder comparar con la baseline
 * congelada tal y como la enumera la especificacion.
 * @param {string} p ruta resuelta completa
 * @returns {string} ruta en notacion de la spec
 */
function specNotation(p) {
  const root = "databases/{database}/documents/";
  let out = p.startsWith(`${root}users/`) ? p.slice(root.length) : p;
  out = out.replace(/\/(\{[^}]+\})(?=\/\{[^}]+=\*\*})/g, "");
  return out;
}

test("AC-F2-Q1 - firestore.rules conserva la baseline de 32 match y anade quotes/{quoteId} anidado", () => {
  const paths = extractMatchPaths(RULES).map(specNotation);

  // Exactamente la baseline (orden y contenido) + la nueva: nada eliminado,
  // reordenado ni modificado. En firestore.rules el match anidado
  // /quotes/{quoteId} se declara antes que la ruta plana
  // /recent_artists/{artistId}, asi que quotes va justo antes que ella.
  assert.deepEqual(
    paths,
    [
      ...BASELINE.slice(0, -1),
      "users/{userId}/quotes/{quoteId}",
      ...BASELINE.slice(-1),
    ],
    "las rutas resueltas no coinciden con la baseline + quotes"
  );
  assert.equal(BASELINE.length, 32, "la baseline congelada tiene 32 rutas");
  assert.equal(paths.length, 33, "deben ser 32 previas + 1 nueva");

  // La literal de linea es el match anidado, nunca la ruta resuelta.
  assert.ok(
    RULES.includes("match /quotes/{quoteId}"),
    "falta la declaracion literal 'match /quotes/{quoteId}'"
  );
  assert.ok(
    !RULES.includes("match /users/{userId}/quotes/{quoteId}"),
    "quotes debe declararse anidado, no con la ruta completa"
  );
  // SEC-Q04: puramente aditivo — ninguna regla previa se toca.
  for (const p of BASELINE) {
    assert.ok(paths.includes(p), `regla previa eliminada: ${p}`);
  }
});

/* ================================================================== */
/* SEC-Q01/SEC-Q03 - anidamiento y sentencias del bloque              */
/* ================================================================== */

test("SEC-Q01/SEC-Q03 - bloque quotes anidado con read/create/update/delete correctos", () => {
  // Anidado dentro de match /users/{userId}.
  const usersBlock = extractBlock(RULES, /match\s+\/users\/\{userId\}\s*\{/);
  assert.ok(
    /match\s+\/quotes\/\{quoteId\}/.test(usersBlock),
    "quotes no esta anidado dentro de /users/{userId}"
  );
  assert.deepEqual(ALLOWS.map((s) => s.ops), [["read"], ["create"], ["update"], ["delete"]]);
  assert.match(condText("create"), /isValidQuoteDoc\(\)/, "create valida tipos y limites");
  assert.match(condText("update"), /isValidQuoteDoc\(\)/, "update valida tipos y limites");
  // SEC-Q04: el resto de bloques no usa un `allow write` pelado que anule quotes.
  assert.ok(!/allow\s+write\s*:\s*if\s+true/.test(RULES), "ninguna regla relajada a true");
});

/* ================================================================== */
/* UTF-8 sin BOM (patron AC-U13)                                      */
/* ================================================================== */

test("los ficheros leidos estan en UTF-8 sin BOM", () => {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (const rel of ["../../firestore.rules", "./quotes.rules.test.mjs"]) {
    const bytes = readBytes(rel);
    assert.ok(
      !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf),
      `${rel}: contiene BOM UTF-8`
    );
    assert.doesNotThrow(() => decoder.decode(bytes), `${rel}: no es UTF-8 valido`);
  }
});
