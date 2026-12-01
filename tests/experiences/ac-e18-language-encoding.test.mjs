// =============================================================
// AC-E18 / NFR-E01 — language & encoding audit of the experiences
// delta (REQ-E11, T-E20 / issue #232). Criteria:
//
//   AC-E18 — every file of the delta decodes as strict UTF-8 with
//   no BOM and no U+FFFD, the Spanish UI/doc strings keep their
//   accents and enes («Gastronomía», «Modo Ruleta»,
//   «¿Qué hacemos hoy?» and the DB-E01 seed `name` values exactly
//   as D-E02 demands), while identifiers, fields and internal
//   values stay English (`experiences`, `cat_travel`,
//   `pending_ticket`, `startDate`) with no mojibake sequences
//   (U+00C3 trails, U+00E2 U+20AC curly quotes, U+00C2, U+FFFD …)
//   anywhere.
//
//   NFR-E01 — `index.html` declares UTF-8 early, `package.json`
//   gains no dependency and no build step, the suite imports only
//   `node:` builtins / relative modules, and the documented runner
//   (`node --test --experimental-test-module-mocks`) keeps the
//   experiences suite green.
//
// This is a read-only verification suite: it inspects the repo
// files as bytes/text and never imports application code (the
// repository module needs the Firebase graph), so no source file
// is modified and no dependency is added.
// =============================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = new URL("../../", import.meta.url);
const REPO_ROOT_PATH = fileURLToPath(REPO_ROOT);
const OWN_FILE = "ac-e18-language-encoding.test.mjs";

// -------------------------------------------------------------
// Delta file inventory (experiences change, T-E01..T-E19)
// -------------------------------------------------------------

/** Pre-existing files touched by the change (proposal.md §archivos). */
const DELTA_FILES = [
  "css/experiences.css",
  "firestore.indexes.json",
  "firestore.rules",
  "index.html",
  "js/app.js",
  "tasks.md",
];

/** Directories created/owned by the change (audited file by file). */
const DELTA_DIRS = [
  "js/experiences",
  "openspec/changes/experiences",
  "tests/experiences",
];

const SOURCE_EXT = /\.(?:css|html|js|json|md|mjs)$/;

/** Every delta file, sorted and deduplicated (includes this suite). */
function deltaFiles() {
  const files = new Set(DELTA_FILES);
  for (const dir of DELTA_DIRS) {
    for (const name of readdirSync(new URL(`${dir}/`, REPO_ROOT))) {
      if (SOURCE_EXT.test(name)) files.add(`${dir}/${name}`);
    }
  }
  return [...files].sort();
}

/** Raw bytes of a repo-relative path (no decoding, no BOM stripping). */
function readBytes(relativePath) {
  return readFileSync(new URL(relativePath, REPO_ROOT));
}

/**
 * Strict UTF-8 decode of a repo-relative path: reports the BOM and
 * throws nothing — invalid sequences are returned as `errors` so the
 * tests can assert the whole inventory at once.
 */
function inspect(relativePath) {
  const bytes = readBytes(relativePath);
  const hasBom =
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf;
  const body = hasBom ? bytes.subarray(3) : bytes;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(body);
    return { relativePath, bytes, hasBom, text, error: null };
  } catch (error) {
    return { relativePath, bytes, hasBom, text: null, error: String(error) };
  }
}

/** UTF-8 text of a file that must already be valid (no error path). */
function readText(relativePath) {
  const file = inspect(relativePath);
  assert.equal(file.error, null, `${relativePath} must be valid UTF-8`);
  return file.text;
}

// -------------------------------------------------------------
// Tests — AC-E18 (encoding + accents + English identifiers)
// -------------------------------------------------------------

test("AC-E18 · every experiences-delta file is UTF-8 without BOM and without U+FFFD", () => {
  const files = deltaFiles();
  // 6 touched files + 3 docs + 5 js modules + 8+ tests → a real inventory.
  assert.ok(files.length >= 22, `inventory looks too small: ${files.length}`);
  assert.ok(files.includes(`tests/experiences/${OWN_FILE}`), "this suite audits itself");
  assert.ok(files.includes("js/experiences/experiencesRepository.js"));
  assert.ok(files.includes("openspec/changes/experiences/specs-delta.md"));

  const problems = [];
  for (const relativePath of files) {
    const file = inspect(relativePath);
    if (file.hasBom) problems.push(`${relativePath}: UTF-8 BOM present`);
    if (file.error) {
      problems.push(`${relativePath}: not valid UTF-8 (${file.error})`);
      continue;
    }
    if (file.text.includes("\uFFFD")) {
      problems.push(`${relativePath}: U+FFFD replacement character`);
    }
  }
  assert.deepEqual(problems, []);
});

test("AC-E18 · no mojibake sequence (U+00C3 trails, U+00E2 U+20AC, U+00C2, U+FFFD …) leaks into any delta file", () => {
  // Patterns AND labels are built from code points only, so this
  // audit file itself never contains the sequences it rejects.
  const mojibake = [
    ["UTF-8 read as Latin-1: U+00C3 + trail", /\u00C3[\u0080-\u00BF\u00C2-\u00FF]/],
    ["curly-quote mojibake: U+00E2 U+20AC", /\u00E2\u20AC/],
    ["stray U+00C2 (acute read as U+00C2)", /\u00C2/],
    ["BOM rendered as text: U+00EF U+00BF U+00BD", /\u00EF\u00BF\u00BD/],
    ["replacement character: U+FFFD", /\uFFFD/],
    ["double-encoded enes: U+00C3 U+00B1", /\u00C3\u00B1/],
  ];

  const hits = [];
  for (const relativePath of deltaFiles()) {
    const file = inspect(relativePath);
    if (file.error) continue; // reported by the encoding test
    for (const [label, pattern] of mojibake) {
      const match = file.text.match(pattern);
      if (match) hits.push(`${relativePath}: ${label} → ${JSON.stringify(match[0])}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("AC-E18 · Spanish UI strings keep their accents: «Gastronomía», «Modo Ruleta», «¿Qué hacemos hoy?»", () => {
  const repository = readText("js/experiences/experiencesRepository.js");
  const view = readText("js/experiences/experiencesView.js");
  const app = readText("js/app.js");
  const html = readText("index.html");
  const proposal = readText("openspec/changes/experiences/proposal.md");
  const specs = readText("openspec/changes/experiences/specs-delta.md");

  // Seed accent (D-E02) lives in the repository and in the docs.
  assert.ok(repository.includes('name: "Gastronomía"'), "seed «Gastronomía» in repository");
  assert.ok(proposal.includes("«Gastronomía»"), "«Gastronomía» in proposal.md");
  assert.ok(specs.includes("«Gastronomía»"), "«Gastronomía» in specs-delta.md");

  // Topbar button (UI-E02) in markup, orchestrator and view.
  assert.ok(html.includes(">Modo Ruleta</button>"), "«Modo Ruleta» button in index.html");
  assert.ok(app.includes("«Modo Ruleta»"), "«Modo Ruleta» in js/app.js");
  assert.ok(view.includes("«Modo Ruleta»"), "«Modo Ruleta» in experiencesView.js");

  // Roulette dialog title (UI-E09 / REQ-E08).
  assert.ok(
    html.includes('<h2 id="experiences-roulette-dialog-title"') &&
      html.includes(">¿Qué hacemos hoy?</h2>"),
    "«¿Qué hacemos hoy?» is the roulette dialog title in index.html",
  );
  assert.ok(proposal.includes("«¿Qué hacemos hoy?»"), "«¿Qué hacemos hoy?» in proposal.md");
  assert.ok(specs.includes("«¿Qué hacemos hoy?»"), "«¿Qué hacemos hoy?» in specs-delta.md");
});

test("AC-E18 · DB-E01 seed `name` values carry the exact D-E02 accents while ids stay ASCII", () => {
  const expected = [
    ["cat_travel", "Viajes"],
    ["cat_concerts", "Conciertos y Festivales"],
    ["cat_routes", "Rutas y Aventuras"],
    ["cat_gastronomy", "Gastronomía"],
    ["cat_sports_shows", "Deporte y Espectáculos"],
    ["cat_challenges_other", "Retos y Otros"],
  ];

  const repository = readText("js/experiences/experiencesRepository.js");
  const seedAt = repository.indexOf("EXPERIENCE_CATEGORY_SEED");
  const orderAt = repository.indexOf("SEED_CATEGORY_ORDER");
  assert.ok(seedAt >= 0, "EXPERIENCE_CATEGORY_SEED must exist");
  assert.ok(orderAt > seedAt, "the seed table must be closed before SEED_CATEGORY_ORDER");

  const block = repository.slice(seedAt, orderAt);
  const pairs = [...block.matchAll(/id:\s*"([^"]+)"\s*,\s*name:\s*"([^"]+)"/g)].map((match) => [
    match[1],
    match[2],
  ]);
  assert.deepEqual(pairs, expected, "six DB-E01 rows with exact accents, in display order");

  for (const [id] of pairs) {
    assert.match(id, /^cat_[a-z0-9_]+$/, "ids are ASCII slugs (no accents)");
  }

  // The specs table repeats the same accented names (DB-E01 + D-E02).
  const specs = readText("openspec/changes/experiences/specs-delta.md");
  for (const [id, name] of expected) {
    assert.ok(specs.includes(`\`${id}\` «${name}»`), `specs-delta DB-E01: ${id} «${name}»`);
  }
  assert.ok(specs.includes("«Deporte y Espectáculos»"), "D-E02 accent in specs-delta.md");
});

test("AC-E18 · identifiers, fields and internal values stay English (experiences, cat_travel, pending_ticket, startDate)", () => {
  const dir = new URL("js/experiences/", REPO_ROOT);
  const sources = readdirSync(dir)
    .filter((name) => name.endsWith(".js"))
    .map((name) => ({ name, text: readText(`js/experiences/${name}`) }));
  assert.ok(sources.length >= 5, "the five experiences modules are audited");

  const joined = sources.map((file) => file.text).join("\n");

  // Literals required by AC-E18, asserted in source.
  assert.ok(
    joined.includes('collection(db, "users", uid, "experiences")'),
    'the collection literal stays "experiences"',
  );
  assert.ok(joined.includes('id: "cat_travel"'), 'the category id literal stays "cat_travel"');
  assert.ok(joined.includes('"pending_ticket"'), 'the ticket status stays "pending_ticket"');
  assert.ok(joined.includes('"startDate"'), 'the date field stays "startDate"');
  assert.ok(
    joined.includes('orderBy("startDate", "desc")'),
    "startDate is the server orderBy field (ALG-E05)",
  );

  // Spanish spellings must not be used as identifiers/fields.
  const spanishIdentifiers = /fechaInicio|fecha_inicio|fechaFin|fecha_fin|pendiente_ticket|categoriaId|categoria_id|experienciasId/;
  for (const file of sources) {
    const match = file.text.match(spanishIdentifiers);
    assert.equal(match, null, `${file.name}: Spanish identifier ${JSON.stringify(match?.[0])}`);
  }

  // User-facing messages remain Spanish (es-ES): the accent is on
  // the text, never on the identifier (both spellings coexist in the
  // same line of source).
  const repository = readText("js/experiences/experiencesRepository.js");
  assert.ok(
    repository.includes(
      'normalizeOptionalDate(payload.startDate, "La fecha de inicio no es válida.")',
    ),
    "Spanish message bound to the English `startDate` field",
  );
});

// -------------------------------------------------------------
// Tests — NFR-E01 (charset, no deps, no build step, runner)
// -------------------------------------------------------------

test("NFR-E01 · index.html declares UTF-8 early and the document language is es", () => {
  const html = readText("index.html");
  const charsetAt = html.indexOf('<meta charset="UTF-8">');
  assert.ok(charsetAt >= 0, "<meta charset=\"UTF-8\"> exists");
  assert.ok(charsetAt < 512, "the charset meta is declared at the very top");
  assert.ok(charsetAt < html.indexOf("<body"), "before any body content");
  assert.ok(html.includes('<html lang="es">'), "the document language is Spanish (es-ES)");
});

test("NFR-E01 · package.json adds no dependency and no build step, and the documented runner stays", () => {
  const pkg = JSON.parse(readText("package.json"));

  assert.equal(pkg.dependencies, undefined, "no runtime dependencies added");
  assert.equal(pkg.devDependencies, undefined, "no dev dependencies added");
  assert.equal(pkg.type, "module", "ESM stays the module type (no build step)");

  const scripts = pkg.scripts ?? {};
  for (const name of Object.keys(scripts)) {
    assert.doesNotMatch(
      name,
      /^(?:build|prebuild|postbuild|prepare|prepublish|prepack|bundle|compile)$/i,
      `no build step script (found scripts.${name})`,
    );
  }
  // WAIVER (out of scope for T-E20): package.json is not modified by
  // this task, so `npm test` is not runnable — there is no
  // scripts.test at all. Asserting that explicitly instead of
  // silently skipping keeps the absence visible, and the effective
  // test entry is the runner REQ-E11 documents (below).
  assert.equal(
    scripts.test,
    undefined,
    "package.json keeps having no scripts.test (npm test not runnable; REQ-E11 command is the entry)",
  );

  // REQ-E11 documents the exact command the repo runs (T-E20 runs it
  // below, excluding this file to avoid recursing into itself).
  const specs = readText("openspec/changes/experiences/specs-delta.md");
  assert.ok(
    specs.includes('node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"'),
    "REQ-E11 keeps the documented runner command",
  );
});

test("NFR-E01 · the suites import only node: builtins and relative modules (no new dependency)", () => {
  const dir = new URL("tests/experiences/", REPO_ROOT);
  const importers = readdirSync(dir).filter((name) => name.endsWith(".mjs"));
  assert.ok(importers.length >= 8, "every experiences test file is audited");

  const specifiers = new Set();
  for (const name of importers) {
    const text = readText(`tests/experiences/${name}`);
    for (const match of text.matchAll(/(?:from|import)\s+"([^"]+)"/g)) {
      specifiers.add(match[1]);
    }
    for (const match of text.matchAll(/import\(\s*"([^"]+)"\s*\)/g)) {
      specifiers.add(match[1]);
    }
  }

  const thirdParty = [...specifiers].filter(
    (specifier) => !specifier.startsWith("node:") && !specifier.startsWith("."),
  );
  assert.deepEqual(thirdParty, [], "only node: builtins and relative paths");
  assert.ok(specifiers.has("node:test"), "node:test is the runner");
  assert.ok(specifiers.has("node:assert/strict"), "node:assert is the assertion library");
});

test("NFR-E01 · the documented `node --test --experimental-test-module-mocks` runner keeps the experiences suite green", () => {
  // Inventory of the glob, self-excluded: this AC's own suite must
  // never be spawned again (infinite recursion).
  const testsDir = new URL("tests/experiences/", REPO_ROOT);
  const files = readdirSync(testsDir)
    .filter((name) => name.endsWith(".test.mjs"))
    .map((name) => `tests/experiences/${name}`)
    .sort();
  assert.ok(files.includes(`tests/experiences/${OWN_FILE}`), "the inventory contains this suite");
  const others = files.filter((path) => path !== `tests/experiences/${OWN_FILE}`);
  assert.ok(others.length >= 6, `glob must cover the other suites (${others.length})`);

  // Cost control: only ONE representative sibling suite (the largest)
  // is spawned, not the whole glob — the nested run just has to prove
  // the documented runner works; the full glob is executed by the
  // T-E20 handoff command outside this file.
  const testCount = (path) => (readText(path).match(/^\s*test\(/gm) ?? []).length;
  const target = others.reduce((best, path) => (testCount(path) > testCount(best) ? path : best));
  assert.ok(testCount(target) >= 10, `representative suite ${target} is non-trivial`);

  // `node --test` marks its children with NODE_TEST_CONTEXT=child-v8;
  // the nested runner would inherit it and emit v8-serialized events
  // instead of the human-readable spec reporter, so the variable is
  // dropped for the spawned suite.
  const childEnv = { ...process.env, NO_COLOR: "1" };
  delete childEnv.NODE_TEST_CONTEXT;

  const result = spawnSync(
    process.execPath,
    ["--test", "--experimental-test-module-mocks", target],
    {
      cwd: REPO_ROOT_PATH,
      encoding: "utf8",
      timeout: 120000,
      env: childEnv,
    },
  );

  const tail = (text) => (text ?? "").split(/\r?\n/).slice(-35).join("\n");
  assert.equal(
    result.status,
    0,
    `${target} must stay green:\n${tail(result.stdout)}\n${tail(result.stderr)}`,
  );
  assert.ok(
    /pass\s+\d+/.test(result.stdout ?? ""),
    "the runner reports passing tests",
  );
});
