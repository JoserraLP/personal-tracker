// =============================================================
// T-SAS-06 (fix-search-add-sync) — QA de `moviesView` de
// `js/movies/moviesView.js`: AC-SAS-01a, AC-SAS-01b, AC-SAS-02a,
// AC-SAS-02c, AC-SAS-02d, AC-SAS-03a, AC-SAS-03b, AC-SAS-03c y
// AC-SAS-03e.
//
// `moviesView.js` importa `js/config.js` y el repositorio de
// Firebase, así que no se puede cargar tal cual en Node. Sigue el
// patrón de `tests/vinyls/vinylsDetail.test.mjs`: se extraen del
// fuente (solo lectura) las funciones implicadas en el alta y se
// ejecutan con `new Function` sobre un DOM falso (sin jsdom, sin
// red, sin timers — NFR-SAS-01). Los identificadores externos
// (`state`, `cardModels`, `dom`, `addCatalogMovie`, …) se inyectan
// como parámetros de la sandbox.
//
// Cobertura por AC:
//  - AC-SAS-01a/01b: liberación determinista del botón en éxito y
//    en error (try/catch/finally, sin temporizadores).
//  - AC-SAS-02a/02c: verdad en memoria `state.libraryByTmdbId` con
//    claves `String(tmdbId)` y commit sin duplicados.
//  - AC-SAS-02d: el alta no dispara snapshot/búsqueda remota (stub
//    de repositorio + inspección del cuerpo de `handleAddMovie`).
//  - AC-SAS-03a: tarjeta y modal, ambos «En biblioteca» en el mismo
//    tick tras el éxito.
//  - AC-SAS-03b: orden de fuente en `openMovieDetailDialog`
//    (`syncModalAddButtonOnOpen` antes de `showModal`).
//  - AC-SAS-03c: en error la verdad en memoria NO se marca.
//  - AC-SAS-03e: el refresh no toca un botón con `data-busy="true"`;
//    solo el `finally` lo restaura.
// =============================================================

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viewSrc = readFileSync(
  new URL("../../js/movies/moviesView.js", import.meta.url),
  "utf8"
);

/* ------------------------------------------------------------------ */
/* Extractores del fuente (solo lectura)                                */
/* ------------------------------------------------------------------ */

function extractFunction(name) {
  let start = viewSrc.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `función ausente en moviesView.js: ${name}`);
  // Conserva el prefijo `async` de las funciones asíncronas.
  if (viewSrc.slice(start - 6, start) === "async ") start -= 6;
  const end = viewSrc.indexOf("\n}", start);
  assert.notEqual(end, -1, `función sin cerrar: ${name}`);
  return viewSrc.slice(start, end + 2);
}

const FN_NAMES = [
  "handleAddMovie",
  "syncCatalogAddButtons",
  "updateAddButton",
  "isTmdbIdInLibrary",
  "buildLibraryEntry",
];

// Cuerpo de `handleAddMovie` para los checks de fuente (AC-SAS-02d,
// NFR-SAS-01). `handleAddCode` es el mismo cuerpo sin comentarios:
// los `//` no deben confundir el contador de `await` ni los
// identificadores prohibidos.
const handleAddMovieSrc = extractFunction("handleAddMovie");
const handleAddCode = handleAddMovieSrc.replace(/\/\/[^\n]*/g, "");

// Identificadores de red/búsqueda que el alta NO debe invocar
// (NFR-SAS-02): si `handleAddMovie` volviera a llamar a la búsqueda o
// a un snapshot, aparecerían aquí.
const ROUND_TRIP_IDENTIFIERS = [
  "loadCatalog",
  "loadCatalogList",
  "loadCatalogDetail",
  "runCatalogSearch",
  "onCatalogSearchInput",
  "subscribeLibraryData",
  "subscribeLibrarySources",
  "onLibrarySnapshot",
  "onLibraryStatsSnapshot",
  "ensureDetailCached",
  "renderCards",
];

/* ------------------------------------------------------------------ */
/* DOM falso mínimo                                                     */
/* ------------------------------------------------------------------ */

/** `addLabel` -> `data-add-label` (camelCase a kebab-case). */
function dataAttrOf(key) {
  return `data-${String(key).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

/**
 * `DOMStringMap` falso sincronizado con los atributos: leer
 * `dataset.busy` refleja `data-busy` y viceversa (AC-SAS-03e).
 */
function makeDataset(attrs) {
  return new Proxy(Object.create(null), {
    set(_target, key, value) {
      attrs[dataAttrOf(key)] = String(value);
      return true;
    },
    get(_target, key) {
      return attrs[dataAttrOf(key)];
    },
    deleteProperty(_target, key) {
      delete attrs[dataAttrOf(key)];
      return true;
    },
    has(_target, key) {
      return dataAttrOf(key) in attrs;
    },
  });
}

/**
 * Botón falso con `dataset` espejo de atributos, `disabled`,
 * `textContent`, `closest` y `toggleAttribute`/`setAttribute`.
 *
 * @param {{ text?: string, card?: object|null }} [options]
 * @returns {object}
 */
function makeButton(options = {}) {
  const attrs = Object.create(null);
  const card = options.card ?? null;
  return {
    tagName: "BUTTON",
    disabled: false,
    textContent: options.text ?? "",
    attrs,
    dataset: makeDataset(attrs),
    closest(selector) {
      if (selector === '[data-movie-role="card"]') return card;
      return null;
    },
    setAttribute(key, value) {
      attrs[key] = String(value);
    },
    getAttribute(key) {
      return key in attrs ? attrs[key] : null;
    },
    removeAttribute(key) {
      delete attrs[key];
    },
    toggleAttribute(key, force) {
      if (force === undefined) {
        const had = key in attrs;
        delete attrs[key];
        return !had;
      }
      if (force) {
        if (!(key in attrs)) attrs[key] = "";
        return true;
      }
      const had = key in attrs;
      delete attrs[key];
      return had;
    },
  };
}

/**
 * Raíz de sección falso: `querySelectorAll("[data-add-button]")`
 * devuelve los botones marcados con `data-add-button` (como hace
 * `syncCatalogAddButtons`, moviesView.js:1226).
 *
 * @param {object[]} buttons
 * @returns {{ querySelectorAll: (selector: string) => object[] }}
 */
function makeSection(buttons) {
  return {
    querySelectorAll(selector) {
      if (selector === "[data-add-button]") {
        return buttons.filter((button) => "data-add-button" in button.attrs);
      }
      return [];
    },
  };
}

/** Réplica exacta de `setMessage` (moviesView.js:665). */
function setMessage(node, message) {
  if (!node) return;
  const text = typeof message === "string" ? message : "";
  node.textContent = text;
  node.hidden = text === "";
}

/** Doble en español de `describeRepositoryError` para la sandbox. */
function describeRepositoryError(error) {
  const text = error && error.message ? error.message : String(error);
  return `No se pudo añadir la película. ${text}`;
}

/* ------------------------------------------------------------------ */
/* Sandbox                                                             */
/* ------------------------------------------------------------------ */

/**
 * Monta el flujo de alta con un DOM falso y dobles de repositorio.
 *
 * `options.add(raw, callCount)` devuelve la promesa del alta (por
 * defecto resuelve con un docId incremental); permite inyectar un
 * gate diferido para AC-SAS-03e o un rechazo para AC-SAS-01b/03c.
 *
 * @param {{ add?: (raw: object, n: number) => Promise<string>|string, tmdbId?: number }} [options]
 */
function buildSandbox(options = {}) {
  const calls = { add: [], search: [], snapshot: [], subscribe: [] };

  // Verdad en memoria y modelos de tarjeta (mismos nombres que en la
  // vista): se inyectan a la sandbox tal cual.
  const state = { libraryByTmdbId: new Map() };
  const cardModels = new Map();

  const errorNode = { textContent: "", hidden: true };
  const dom = { section: null, messages: { error: errorNode } };

  // --- Tarjeta de catálogo (createMovieCard, L1050-1067) -----------
  const card = { movieKey: "tmdb-603" };
  const tmdbId = options.tmdbId ?? 603;
  const model = {
    context: "catalog",
    tmdbId,
    title: "The Matrix",
    raw: { id: 603, title: "The Matrix" },
  };

  const cardButton = makeButton({ text: "Añadir", card });
  cardButton.dataset.addButton = "";
  cardButton.dataset.addLabel = cardButton.textContent.trim(); // captura al pintar
  cardButton.dataset.busy = "false";
  cardButton.dataset.tmdbId = String(tmdbId);
  cardModels.set(card, model);

  // --- Botón de la cabecera del modal (ensureDetailHeaderAddButton,
  // L2679, + syncModalAddButtonOnOpen, L3680: dataset.tmdbId) -------
  const modalButton = makeButton({ text: "Añadir a biblioteca" });
  modalButton.dataset.addButton = "";
  modalButton.dataset.addLabel = modalButton.textContent;
  modalButton.dataset.busy = "false";
  modalButton.dataset.tmdbId = String(tmdbId);

  dom.section = makeSection([cardButton, modalButton]);

  // --- Doble del alta (addCatalogMovie -> addFromTmdb) -------------
  const addCatalogMovie = (raw) => {
    calls.add.push(raw);
    if (options.add) return options.add(raw, calls.add.length);
    return Promise.resolve(`doc-${calls.add.length}`);
  };

  // --- Doble de la capa de búsqueda/snapshot (AC-SAS-02d) ----------
  const stubs = {
    search: () => {
      calls.search.push("search");
      return { results: [] };
    },
    snapshot: () => {
      calls.snapshot.push("snapshot");
    },
    subscribe: () => {
      calls.subscribe.push("subscribe");
      return () => {};
    },
  };

  const body = [
    ...FN_NAMES.map(extractFunction),
    "return {",
    ...FN_NAMES.map((name) => `  ${name},`),
    "};",
  ].join("\n");

  const factory = new Function(
    "state",
    "cardModels",
    "dom",
    "addCatalogMovie",
    "setMessage",
    "describeRepositoryError",
    "DEFAULT_LIBRARY_STATUS",
    body
  );

  const fns = factory(
    state,
    cardModels,
    dom,
    addCatalogMovie,
    setMessage,
    describeRepositoryError,
    "watchlist"
  );

  return {
    calls,
    state,
    cardModels,
    dom,
    card,
    model,
    cardButton,
    modalButton,
    stubs,
    fns,
  };
}

/* ------------------------------------------------------------------ */
/* AC-SAS-01a — éxito: liberación del botón sin recargar la búsqueda    */
/* ------------------------------------------------------------------ */

test("AC-SAS-01a · el alta exitoso libera el botón capturado a «En biblioteca» sin nueva búsqueda/snapshot", async () => {
  const sb = buildSandbox();

  // Búsqueda inicial simulada: ocurre UNA vez, antes del alta.
  sb.stubs.search();
  assert.equal(sb.calls.search.length, 1);

  await sb.fns.handleAddMovie(sb.cardButton);

  assert.equal(sb.cardButton.disabled, false, "botón desbloqueado");
  assert.equal(sb.cardButton.textContent, "En biblioteca");
  assert.equal(sb.cardButton.dataset.busy, "false");
  assert.equal(sb.calls.add.length, 1, "una sola escritura");

  // Sin recarga de búsqueda ni snapshot tras el alta (NFR-SAS-02).
  assert.equal(sb.calls.search.length, 1, "la búsqueda no se repite");
  assert.equal(sb.calls.snapshot.length, 0, "sin snapshot remoto");
  assert.equal(sb.calls.subscribe.length, 0, "sin nueva suscripción");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-01b — error: liberación + etiqueta original + aviso           */
/* ------------------------------------------------------------------ */

test("AC-SAS-01b · si el guardado rechaza, el botón se libera con su etiqueta original y la sección muestra el error", async () => {
  const sb = buildSandbox({
    add: () => Promise.reject(new Error("HTTP 500")),
  });

  const promise = sb.fns.handleAddMovie(sb.cardButton);

  // Estado busy síncrono, antes del primer await (D-SAS-01).
  assert.equal(sb.cardButton.disabled, true);
  assert.equal(sb.cardButton.textContent, "Añadiendo…");
  assert.equal(sb.cardButton.dataset.busy, "true");

  await promise;

  assert.equal(sb.cardButton.disabled, false, "liberado en el finally");
  assert.equal(sb.cardButton.textContent, "Añadir", "etiqueta original");
  assert.ok(
    !sb.cardButton.textContent.includes("Añadiendo…"),
    "«Añadiendo…» no persiste"
  );
  assert.equal(sb.cardButton.dataset.busy, "false");

  // La sección muestra el error en español.
  assert.equal(sb.dom.messages.error.hidden, false, "error visible");
  assert.ok(
    sb.dom.messages.error.textContent.includes("HTTP 500"),
    `mensaje de error: ${sb.dom.messages.error.textContent}`
  );

  // NFR-SAS-01: el flujo no usa temporizadores para desbloquear.
  assert.ok(
    !/\bsetTimeout\s*\(|\bsetInterval\s*\(/.test(handleAddMovieSrc),
    "handleAddMovie no debe usar timers"
  );
});

/* ------------------------------------------------------------------ */
/* AC-SAS-02a — claves String(...) en la verdad en memoria             */
/* ------------------------------------------------------------------ */

test("AC-SAS-02a · state.libraryByTmdbId guarda la clave String(tmdbId) y el lookup String la encuentra", async () => {
  const sb = buildSandbox();

  await sb.fns.handleAddMovie(sb.cardButton);

  const map = sb.state.libraryByTmdbId;
  assert.equal(map.has(String(sb.model.tmdbId)), true);
  assert.deepEqual([...map.keys()], ["603"], "clave en forma de string");
  assert.equal(map.has(603), false, "sin clave numérica");

  // Lookup de la vista con la normalización String (L1097/L1166).
  assert.equal(sb.fns.isTmdbIdInLibrary(String(sb.model.tmdbId)), true);
  assert.equal(sb.fns.isTmdbIdInLibrary(603), true, "entrada numérica normalizada");
  assert.equal(sb.fns.isTmdbIdInLibrary(null), false);
  assert.equal(sb.fns.isTmdbIdInLibrary(undefined), false);

  // La entrada es la del alta (buildLibraryEntry + DEFAULT_LIBRARY_STATUS).
  const entry = map.get("603");
  assert.equal(entry.id, "doc-1");
  assert.equal(entry.tmdbId, 603);
  assert.equal(entry.status, "watchlist");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-02c — alta repetida sin duplicados                           */
/* ------------------------------------------------------------------ */

test("AC-SAS-02c · repetir el alta del mismo movie no duplica la entrada en memoria", async () => {
  const sb = buildSandbox();

  await sb.fns.handleAddMovie(sb.cardButton);
  await sb.fns.handleAddMovie(sb.cardButton);

  assert.equal(sb.calls.add.length, 2, "el alta se intentó dos veces");
  assert.equal(
    sb.state.libraryByTmdbId.size,
    1,
    "una sola entrada para String(id)"
  );
  assert.deepEqual([...sb.state.libraryByTmdbId.keys()], ["603"]);
  assert.equal(sb.fns.isTmdbIdInLibrary("603"), true);
  assert.equal(sb.cardButton.textContent, "En biblioteca");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-02d — sin snapshot/búsqueda remota tras el alta              */
/* ------------------------------------------------------------------ */

test("AC-SAS-02d · el alta no vuelve a llamar a snapshot/búsqueda (stub de repositorio intacto + cuerpo sin round-trip)", async () => {
  const sb = buildSandbox();

  // Estado previo: la búsqueda del catálogo ya corrió una vez.
  sb.stubs.search();
  sb.stubs.subscribe();
  assert.equal(sb.calls.search.length, 1);
  assert.equal(sb.calls.subscribe.length, 1);

  await sb.fns.handleAddMovie(sb.cardButton);

  // El stub del repositorio/búsqueda NO se invoca de nuevo.
  assert.equal(sb.calls.add.length, 1, "solo el alta, sin round-trip");
  assert.equal(sb.calls.search.length, 1, "búsqueda sin nueva llamada");
  assert.equal(sb.calls.snapshot.length, 0, "sin snapshot remoto");
  assert.equal(sb.calls.subscribe.length, 1, "sin re-suscripción");

  // Inspección del cuerpo: `handleAddMovie` no referencia funciones
  // de carga/búsqueda/snapshot de la vista.
  for (const identifier of ROUND_TRIP_IDENTIFIERS) {
    assert.ok(
      !handleAddCode.includes(identifier),
      `handleAddMovie no debe invocar ${identifier}`
    );
  }
  // Único await del flujo: el alta en sí.
  assert.equal(
    (handleAddCode.match(/\bawait\b/g) || []).length,
    1,
    "un solo await (el alta)"
  );
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03a — paridad tarjeta/modal en el mismo tick                 */
/* ------------------------------------------------------------------ */

test("AC-SAS-03a · tras el éxito, tarjeta y modal muestran «En biblioteca» en el mismo tick", async () => {
  const sb = buildSandbox();

  // El modal está abierto y sincronizado (syncModalAddButtonOnOpen ya
  // fijó dataset.tmdbId): su botón muestra la etiqueta de alta.
  assert.equal(sb.modalButton.textContent, "Añadir a biblioteca");
  assert.equal(sb.cardButton.textContent, "Añadir");

  // Un solo await: el `finally` pinta el trigger y refresca la
  // sección (que incluye el modal) sin ticks ni timers extra.
  await sb.fns.handleAddMovie(sb.cardButton);

  assert.equal(sb.cardButton.textContent, "En biblioteca", "tarjeta");
  assert.equal(sb.modalButton.textContent, "En biblioteca", "modal");
  assert.equal(sb.cardButton.disabled, false);
  assert.equal(sb.modalButton.disabled, false);
  assert.equal(sb.modalButton.dataset.busy, "false");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03b — orden de fuente al abrir el modal                      */
/* ------------------------------------------------------------------ */

test("AC-SAS-03b · en openMovieDetailDialog, syncModalAddButtonOnOpen se invoca antes de showModal", () => {
  const openBody = extractFunction("openMovieDetailDialog");

  const syncIndex = openBody.indexOf("syncModalAddButtonOnOpen()");
  const showIndex = openBody.indexOf(".showModal()");
  assert.notEqual(syncIndex, -1, "falta la llamada a syncModalAddButtonOnOpen");
  assert.notEqual(showIndex, -1, "falta la llamada a showModal");
  assert.ok(
    syncIndex < showIndex,
    "la sincronización debe ir antes del primer paint (showModal)"
  );

  // La función de sincronización deriva el botón de la verdad en
  // memoria: fija dataset.tmdbId con String(...) y refresca la
  // sección completa.
  const syncBody = extractFunction("syncModalAddButtonOnOpen");
  assert.ok(
    syncBody.includes("String(tmdbId)"),
    "syncModalAddButtonOnOpen normaliza con String(tmdbId)"
  );
  assert.ok(
    syncBody.includes("syncCatalogAddButtons(dom?.section)"),
    "syncModalAddButtonOnOpen delega en syncCatalogAddButtons"
  );
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03c — en error la verdad NO se marca en biblioteca           */
/* ------------------------------------------------------------------ */

test("AC-SAS-03c · con un fallo de guardado, el refresh no marca la película como «En biblioteca»", async () => {
  const sb = buildSandbox({
    add: () => Promise.reject(new Error("boom")),
  });

  await sb.fns.handleAddMovie(sb.cardButton);

  // La verdad en memoria no se tocó en el catch.
  assert.equal(sb.state.libraryByTmdbId.size, 0);
  assert.equal(sb.state.libraryByTmdbId.has("603"), false);
  assert.equal(sb.fns.isTmdbIdInLibrary("603"), false);

  // Ni la tarjeta ni el modal quedan como «En biblioteca».
  assert.equal(sb.cardButton.textContent, "Añadir");
  assert.equal(sb.modalButton.textContent, "Añadir a biblioteca");
  assert.equal(sb.cardButton.getAttribute("data-in-library"), null);
  assert.equal(sb.cardButton.disabled, false, "botón liberado igualmente");
});

/* ------------------------------------------------------------------ */
/* AC-SAS-03e — el refresh no toca un botón en busy                    */
/* ------------------------------------------------------------------ */

test("AC-SAS-03e · con el alta en curso (data-busy=true) el refresh no libera el botón; solo lo hace el finally", async () => {
  let resolveSave;
  const gate = new Promise((resolve) => {
    resolveSave = resolve;
  });
  const sb = buildSandbox({ add: () => gate });

  const promise = sb.fns.handleAddMovie(sb.cardButton);
  assert.equal(sb.cardButton.disabled, true);
  assert.equal(sb.cardButton.textContent, "Añadiendo…");
  assert.equal(sb.cardButton.dataset.busy, "true");

  // Refresh concurrente por cualquier motivo (D-SAS-08): el botón en
  // busy no se libera ni cambia de texto.
  sb.fns.syncCatalogAddButtons(sb.dom.section);
  assert.equal(sb.cardButton.disabled, true, "sigue bloqueado");
  assert.equal(sb.cardButton.textContent, "Añadiendo…", "etiqueta intacta");
  assert.equal(sb.cardButton.dataset.busy, "true", "busy intacto");
  // El modal, que no está en busy, sí se refresca sin tocar al trigger.
  assert.equal(sb.modalButton.textContent, "Añadir a biblioteca");

  // Solo el finally (tras resolver el alta) restaura el botón.
  resolveSave("doc-7");
  await promise;

  assert.equal(sb.cardButton.disabled, false);
  assert.equal(sb.cardButton.textContent, "En biblioteca");
  assert.equal(sb.cardButton.dataset.busy, "false");
  assert.equal(sb.state.libraryByTmdbId.has("603"), true);
});
