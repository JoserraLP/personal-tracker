// =============================================================
// T-Q06 — `js/quotes/quotesRepository.js` (DB-Q01, AC-ALGREPO-Q1,
// AC-REQQ02-1, AC-REQQ04-1, REQ-Q01, REQ-Q02, REQ-Q07, SEC-Q01).
//
// Suite against the real repository with an in-memory Firestore
// double (same pattern as `tests/wishlist/helpers.mjs`, but with the
// minimal doubles embedded in this file): only `js/firebase.js` is
// mocked via `mock.module` (flag `--experimental-test-module-mocks`).
//
// Covered acceptance criteria:
//   AC-ALGREPO-Q1  `createQuote` with a 2001-char `text` fails the
//                  client validation and emits ZERO Firestore writes.
//   AC-REQQ02-1    `updateQuote` with a valid patch keeps `createdAt`
//                  immutable and recalculates `updatedAt`
//                  (serverTimestamp), writing the whole DB-Q01 doc.
//   AC-REQQ04-1    `listQuotes` sorts `createdAt` desc with `id` asc
//                  as tie-breaker (ALG-Q01).
//   DB-Q01         A valid payload stores exactly the 9 DB-Q01 fields
//                  (and nothing else when optionals are absent).
//   REQ-Q02        Runtime guard: `createdAt`, `id` and unknown keys
//                  are rejected with an Error before any write.
//   REQ-Q07        `setQuoteFavorite` delegates on `updateQuote`,
//                  renewing `updatedAt`.
//   SEC-Q01        Missing session ⇒ SESSION_EXPIRED, 0 writes.
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach, mock } from "node:test";

// -------------------------------------------------------------
// In-memory Firestore double (minimal, wishlist pattern)
// -------------------------------------------------------------

const FIREBASE_URL = new URL("../../js/firebase.js", import.meta.url).href;

export const UID = "test-uid";

/** Document path → shallow document data. */
const store = new Map();

/** Every mutation in order: `{ type, path }`. */
const writes = [];

/** Every `getDocs` target: `{ path, constraints }`. */
const getDocsCalls = [];

/** Every `getDoc` target path. */
const getDocCalls = [];

const auth = { currentUser: { uid: UID } };
const db = Object.freeze({ __fake: "firestore" });

/** Changes (`null` means no session) or restores the current user. */
function setUser(uid) {
  auth.currentUser = uid === null ? null : { uid };
}

/** Clears the store, logs and counters. */
function resetStore() {
  store.clear();
  writes.length = 0;
  getDocsCalls.length = 0;
  getDocCalls.length = 0;
}

/** Number of mutations since the last `resetStore()`. */
function writeCount() {
  return writes.length;
}

/** `serverTimestamp()`: recognizable sentinel readable as "now". */
function serverTimestamp() {
  return {
    __serverTimestamp: true,
    toMillis: () => Date.now(),
  };
}

function isServerTimestamp(value) {
  return Boolean(value && value.__serverTimestamp === true);
}

function pathOf(segments) {
  return segments.join("/");
}

function collection(_db, ...segments) {
  return { kind: "collection", path: pathOf(segments), segments };
}

let autoId = 0;

function doc(_dbOrCollection, ...segments) {
  if (_dbOrCollection && _dbOrCollection.kind === "collection") {
    const base = _dbOrCollection;
    autoId += 1;
    const id = `auto-${autoId}`;
    return {
      kind: "doc",
      path: `${base.path}/${id}`,
      id,
      segments: [...base.segments, id],
    };
  }

  return {
    kind: "doc",
    path: pathOf(segments),
    id: segments[segments.length - 1],
    segments,
  };
}

function docSnapshot(ref) {
  getDocCalls.push(ref.path);
  const data = store.get(ref.path);
  return {
    id: ref.id,
    ref,
    exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : { ...data }),
  };
}

function collectionSnapshot(ref, constraints = []) {
  const prefix = `${ref.path}/`;
  const docs = [];

  for (const [path, data] of store) {
    if (!path.startsWith(prefix)) continue;
    const id = path.slice(prefix.length);
    if (id.includes("/")) continue; // subcollection
    docs.push({
      id,
      path,
      ref: { kind: "doc", path, id, segments: [...ref.segments, id] },
      exists: () => true,
      data: () => ({ ...data }),
    });
  }

  return { docs, size: docs.length, empty: docs.length === 0 };
}

async function getDoc(ref) {
  return docSnapshot(ref);
}

async function getDocs(target) {
  const source = target.kind === "query" ? target.source : target;
  const constraints = target.kind === "query" ? target.constraints : [];

  getDocsCalls.push({ path: source.path, constraints });

  return collectionSnapshot(source, constraints);
}

async function addDoc(collectionRef, data) {
  autoId += 1;
  const id = `auto-${autoId}`;
  const path = `${collectionRef.path}/${id}`;
  store.set(path, { ...data });
  writes.push({ type: "add", path });
  return { id, path, ref: { kind: "doc", path, id } };
}

async function setDoc(ref, data) {
  store.set(ref.path, { ...data });
  writes.push({ type: "set", path: ref.path });
}

async function deleteDoc(ref) {
  store.delete(ref.path);
  writes.push({ type: "delete", path: ref.path });
}

mock.module(FIREBASE_URL, {
  namedExports: {
    auth,
    db,
    collection,
    doc,
    addDoc,
    setDoc,
    getDoc,
    getDocs,
    deleteDoc,
    serverTimestamp,
  },
});

const repo = await import("../../js/quotes/quotesRepository.js");

// -------------------------------------------------------------
// Seeding and reading quotes
// -------------------------------------------------------------

function quotePath(quoteId) {
  return `users/${UID}/quotes/${quoteId}`;
}

function seedQuote(quoteId, overrides = {}) {
  store.set(quotePath(quoteId), baseQuoteDoc(overrides));
}

function getQuote(quoteId) {
  const data = store.get(quotePath(quoteId));
  if (data === undefined) {
    throw new Error(`Quote not found in the store: ${quoteId}`);
  }
  return { ...data };
}

/** DB-Q01 document shape (the 9 stored fields; `id` is not stored). */
const DB_Q01_FIELDS = [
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

function baseQuoteDoc(overrides = {}) {
  const date = new Date("2024-01-01T00:00:00.000Z");
  return {
    text: "Cita de prueba",
    sourceType: "other",
    favorite: false,
    createdAt: date,
    updatedAt: date,
    ...overrides,
  };
}

beforeEach(() => {
  resetStore();
  setUser(UID);
});

// -------------------------------------------------------------
// AC-ALGREPO-Q1 — 2001-char text fails client-side with 0 writes
// -------------------------------------------------------------

test("AC-ALGREPO-Q1 · createQuote con text de 2001 caracteres falla en cliente y emite CERO escrituras a Firestore", async () => {
  await assert.rejects(
    repo.createQuote({ text: "a".repeat(2001), sourceType: "book" }),
    (error) => {
      assert.equal(error.name, "QuotesRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.match(error.message, /2000/, `Spanish message: ${error.message}`);
      return true;
    }
  );

  assert.equal(writeCount(), 0, "0 escrituras a Firestore (AC-ALGREPO-Q1)");
  assert.equal(getDocCalls.length, 0, "ni siquiera una lectura");
  assert.equal(getDocsCalls.length, 0, "ni siquiera un listado");
  assert.equal(store.size, 0, "nada quedó almacenado");

  // Exact boundary: 2000 chars is valid and reaches Firestore once.
  const created = await repo.createQuote({
    text: "b".repeat(2000),
    sourceType: "book",
  });

  assert.equal(created.text.length, 2000);
  assert.equal(writeCount(), 1, "el límite exacto sí escribe");
});

// -------------------------------------------------------------
// DB-Q01 — a valid payload stores exactly the 9 fields
// -------------------------------------------------------------

test("DB-Q01 · payload válido guarda exactamente los 9 campos y nada más", async () => {
  const created = await repo.createQuote({
    text: "  Cita con espacios  ",
    author: "  Autor  ",
    sourceType: "movie",
    sourceTitle: " Título ",
    sourceDetail: "Capítulo 1",
    reflection: " Reflexión ",
    favorite: true,
  });

  const stored = getQuote(created.id);
  assert.deepEqual(
    Object.keys(stored).sort(),
    [...DB_Q01_FIELDS].sort(),
    "exactamente los 9 campos de DB-Q01"
  );
  assert.equal(stored.text, "Cita con espacios", "normalizado con trim");
  assert.equal(stored.author, "Autor");
  assert.equal(stored.sourceTitle, "Título");
  assert.equal(stored.sourceDetail, "Capítulo 1");
  assert.equal(stored.reflection, "Reflexión");
  assert.equal(stored.sourceType, "movie");
  assert.equal(stored.favorite, true);
  assert.ok(isServerTimestamp(stored.createdAt), "createdAt serverTimestamp");
  assert.ok(isServerTimestamp(stored.updatedAt), "updatedAt serverTimestamp");

  // Minimal payload: absent optionals stay absent, no extra keys.
  const minimal = await repo.createQuote({
    text: "Solo texto",
    sourceType: "series",
  });
  const minimalStored = getQuote(minimal.id);

  assert.deepEqual(
    Object.keys(minimalStored).sort(),
    ["text", "sourceType", "favorite", "createdAt", "updatedAt"].sort(),
    "sin campos opcionales vacíos ni claves extra"
  );
  assert.equal(minimalStored.favorite, false, "favorita por defecto");
  assert.equal(minimalStored.sourceType, "series");
  assert.equal(minimalStored.text, "Solo texto");
  assert.notEqual(minimal.id, created.id, "ids distintos por addDoc");
});

// -------------------------------------------------------------
// AC-REQQ02-1 — createdAt immutable, updatedAt recalculated
// -------------------------------------------------------------

test("AC-REQQ02-1 · updateQuote con patch válido conserva createdAt inmutable y recalcula updatedAt", async () => {
  const createdAt = new Date("2024-03-01T09:00:00.000Z");
  const updatedAt = new Date("2024-03-01T10:00:00.000Z");
  seedQuote("q1", {
    text: "Texto original",
    author: "Autor original",
    sourceType: "book",
    sourceTitle: "Obra",
    sourceDetail: "Cap. 1",
    reflection: "Reflexión guardada",
    favorite: false,
    createdAt,
    updatedAt,
  });

  const writesBefore = writeCount();
  const updated = await repo.updateQuote("q1", {
    text: "Texto editado",
    favorite: true,
  });

  const stored = getQuote("q1");

  // createdAt is immutable: the very same stored value comes back.
  assert.ok(stored.createdAt instanceof Date);
  assert.equal(stored.createdAt.getTime(), createdAt.getTime(), "createdAt inmutable");
  assert.equal(
    updated.createdAt.getTime(),
    createdAt.getTime(),
    "el resultado también lo conserva"
  );

  // updatedAt is always a fresh serverTimestamp, posterior a createdAt.
  assert.ok(
    isServerTimestamp(stored.updatedAt),
    "updatedAt recalculado con serverTimestamp"
  );
  assert.notEqual(stored.updatedAt, updatedAt, "updatedAt renovado");
  assert.ok(
    updated.updatedAt instanceof Date &&
      updated.updatedAt.getTime() > createdAt.getTime(),
    "updatedAt posterior a createdAt"
  );

  // The whole DB-Q01 document travels back (setDoc, sin deleteField).
  assert.equal(stored.text, "Texto editado");
  assert.equal(stored.favorite, true);
  assert.equal(stored.author, "Autor original", "los demás campos se conservan");
  assert.equal(stored.sourceType, "book");
  assert.equal(stored.sourceTitle, "Obra");
  assert.equal(stored.sourceDetail, "Cap. 1");
  assert.equal(stored.reflection, "Reflexión guardada");
  assert.deepEqual(
    Object.keys(stored).sort(),
    [...DB_Q01_FIELDS].sort(),
    "la escritura mantiene los 9 campos de DB-Q01"
  );
  assert.equal(writeCount(), writesBefore + 1, "exactamente una escritura");
});

// -------------------------------------------------------------
// REQ-Q02 — runtime guard rejects non-editable keys before writing
// -------------------------------------------------------------

test("REQ-Q02 · guardia de runtime rechaza con Error createdAt/id/claves desconocidas antes de escribir (0 escrituras)", async () => {
  const createdAt = new Date("2024-03-02T09:00:00.000Z");
  seedQuote("q1", { text: "Cita guardada", createdAt, updatedAt: createdAt });

  const writesBefore = writeCount();
  const readsBefore = getDocCalls.length;

  const invalidPatches = [
    { createdAt: new Date("2020-01-01T00:00:00.000Z") },
    { id: "otra-cita" },
    { unknownKey: "no-debería-pasar" },
    { text: "válido", createdAt: new Date() },
  ];

  for (const patch of invalidPatches) {
    await assert.rejects(
      repo.updateQuote("q1", patch),
      (error) => {
        assert.ok(error instanceof Error, "rechaza con Error");
        assert.equal(error.name, "QuotesRepositoryError");
        assert.equal(error.code, "VALIDATION");
        assert.match(error.message, /no editables/, error.message);
        return true;
      },
      `debería rechazar: ${Object.keys(patch).join(", ")}`
    );
  }

  assert.equal(
    writeCount(),
    writesBefore,
    "0 escrituras: la guardia actúa antes de tocar Firestore"
  );
  assert.equal(getDocCalls.length, readsBefore, "ni siquiera lee el documento");

  const stored = getQuote("q1");
  assert.equal(stored.text, "Cita guardada");
  assert.equal(stored.createdAt.getTime(), createdAt.getTime());
});

// -------------------------------------------------------------
// AC-REQQ04-1 — createdAt desc, id asc as tie-breaker (ALG-Q01)
// -------------------------------------------------------------

test("AC-REQQ04-1 · listQuotes ordena createdAt desc con desempate id ascendente", async () => {
  const t1 = new Date("2024-04-01T10:00:00.000Z");
  const t2 = new Date("2024-04-02T10:00:00.000Z");
  const t3 = new Date("2024-04-03T10:00:00.000Z");

  seedQuote("q1", { text: "t1", createdAt: t1, updatedAt: t1 });
  seedQuote("q-b", { text: "t2b", createdAt: t2, updatedAt: t2 });
  seedQuote("q-a", { text: "t2a", createdAt: t2, updatedAt: t2 });
  seedQuote("q3", { text: "t3", createdAt: t3, updatedAt: t3 });

  const list = await repo.listQuotes();

  assert.deepEqual(
    list.map((quote) => quote.id),
    ["q3", "q-a", "q-b", "q1"],
    "t3, t2 (id asc), t1 — ALG-Q01 / AC-REQQ04-1"
  );
  assert.deepEqual(
    list.map((quote) => quote.createdAt.getTime()),
    [t3.getTime(), t2.getTime(), t2.getTime(), t1.getTime()],
    "createdAt descendente"
  );
  assert.equal(getDocsCalls.length, 1, "una única lectura de colección");
  assert.equal(getDocsCalls[0].path, `users/${UID}/quotes`);
  assert.equal(writeCount(), 0, "listQuotes no escribe");
});

// -------------------------------------------------------------
// REQ-Q07 — setQuoteFavorite delegates on updateQuote
// -------------------------------------------------------------

test("REQ-Q07 · setQuoteFavorite delega en updateQuote con updatedAt renovado", async () => {
  const createdAt = new Date("2024-05-01T08:00:00.000Z");
  const updatedAt = new Date("2024-05-01T09:00:00.000Z");
  seedQuote("q1", {
    text: "Frase favoritable",
    sourceType: "music",
    author: "Autor",
    favorite: false,
    createdAt,
    updatedAt,
  });

  const writesBefore = writeCount();
  const toggled = await repo.setQuoteFavorite("q1", true);

  let stored = getQuote("q1");
  assert.equal(toggled.favorite, true);
  assert.equal(stored.favorite, true, "la favorita queda marcada");
  assert.equal(stored.createdAt.getTime(), createdAt.getTime(), "createdAt intacto");
  assert.ok(isServerTimestamp(stored.updatedAt), "updatedAt serverTimestamp");
  assert.equal(
    stored.text,
    "Frase favoritable",
    "el resto del documento no cambia (misma escritura que updateQuote)"
  );
  assert.equal(
    stored.sourceType,
    "music",
    "solo se toca favorite + updatedAt"
  );
  assert.equal(writeCount(), writesBefore + 1, "una única escritura (setDoc)");

  const updatedAtFirst = stored.updatedAt;

  // Toggle back: same delegation, renewed updatedAt again.
  const back = await repo.setQuoteFavorite("q1", false);
  stored = getQuote("q1");

  assert.equal(back.favorite, false);
  assert.equal(stored.favorite, false);
  assert.notEqual(
    stored.updatedAt,
    updatedAtFirst,
    "cada escritura recalcula updatedAt"
  );
  assert.equal(stored.createdAt.getTime(), createdAt.getTime());
  assert.equal(writeCount(), writesBefore + 2);
});

// -------------------------------------------------------------
// SEC-Q01 — missing session rejects with SESSION_EXPIRED
// -------------------------------------------------------------

test("SEC-Q01 · sin sesión todas las operaciones rechazan con SESSION_EXPIRED y 0 escrituras", async () => {
  seedQuote("q1", { text: "Cita con sesión" });

  const isSessionExpired = (error) => {
    assert.equal(error.name, "QuotesRepositoryError");
    assert.equal(error.code, "SESSION_EXPIRED");
    assert.match(error.message, /sesión/, `Spanish message: ${error.message}`);
    return true;
  };

  setUser(null);
  const writesWithoutSession = writeCount();

  await assert.rejects(repo.listQuotes(), isSessionExpired);
  await assert.rejects(
    repo.createQuote({ text: "Sin sesión", sourceType: "book" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.updateQuote("q1", { text: "Sin sesión" }),
    isSessionExpired
  );
  await assert.rejects(repo.deleteQuote("q1"), isSessionExpired);
  await assert.rejects(repo.setQuoteFavorite("q1", true), isSessionExpired);

  assert.equal(
    writeCount(),
    writesWithoutSession,
    "sin sesión no se escribe nada (SEC-Q01)"
  );
  assert.equal(getQuote("q1").text, "Cita con sesión", "el dato sigue intacto");
});
