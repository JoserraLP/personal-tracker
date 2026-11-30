// T-G09 (issue #124) - QA de `js/games/gamesView.js` para AC-G04, AC-G08,
// AC-G15, AC-G16, AC-G17, AC-G18, AC-G19, AC-G31, AC-G33, AC-SP8, AC-SP9,
// AC-SP10 y NFR-SP01.
//
// Como `gamesView.js` importa Firebase, se verifica su código fuente con
// `readFileSync` (patrón de `tests/series/ac-*.test.mjs`) y se comprueban las
// funciones puras de `js/games/gamesState.js` con Node. Sin red, sin mocks.
//
// WAIVER AC-SP8..AC-SP10 / NFR-SP01: esta suite no dispone de harness de
// navegador/DOM (no hay jsdom ni disparo de clicks reales), así que esos
// criterios se comprueban sobre el código fuente con `readFileSync` +
// `fnBody`/regex, el mismo patrón ya usado arriba para AC-G04..AC-G33: el
// cableado del botón, las guardas de ocupado, los mensajes es-ES escritos en
// `#game-detail-steam-sync-status` y el marcado de `index.html`.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  incrementCompletion,
  decrementCompletion,
  setStatus,
  parsePlaytimeHours,
  parseUserRating,
  PlaytimeError,
  UserRatingError,
  PLAYTIME_ERROR_MESSAGE,
  USER_RATING_ERROR_MESSAGE,
} from "../../js/games/gamesState.js";

const viewSrc = readFileSync(
  new URL("../../js/games/gamesView.js", import.meta.url),
  "utf8"
);
const repoSrc = readFileSync(
  new URL("../../js/games/gamesRepository.js", import.meta.url),
  "utf8"
);
const htmlSrc = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

/**
 * Body of a top-level function, from its signature to the closing `}` at
 * column 0.
 * @param {string} source
 * @param {string} signature
 * @returns {string}
 */
function fnBody(source, signature) {
  const start = source.indexOf(signature);
  assert.notEqual(start, -1, `falta la firma: ${signature}`);
  const end = source.indexOf("\n}", start);
  assert.notEqual(end, -1, `función sin cerrar: ${signature}`);
  return source.slice(start, end + 2);
}

/* ------------------------------------------------------------------ */
/* AC-G04 - Metadatos RAWG y enlaces ocultos con URL nula             */
/* ------------------------------------------------------------------ */

test("AC-G04 - RAWG metadata in dialog; links hidden when URL is null", () => {
  const meta = fnBody(viewSrc, "function renderDetailMeta(game)");

  // Metadatos completos en el diálogo (id en HTML + elemento cacheado y
  // pintado por renderDetailMeta).
  const metaFields = [
    ["game-detail-cover", "els.detailCover"],
    ["game-detail-background", "els.detailBackground"],
    ["game-detail-release", "els.detailRelease"],
    ["game-detail-platforms", "els.detailPlatforms"],
    ["game-detail-developers", "els.detailDevelopers"],
    ["game-detail-publishers", "els.detailPublishers"],
    ["game-detail-genres", "els.detailGenres"],
    ["game-detail-rawg-tags", "els.detailRawgTags"],
    ["game-detail-overview", "els.detailOverview"],
    ["game-detail-playtime-avg", "els.detailPlaytimeAvg"],
    ["game-detail-metacritic", "els.detailMetacritic"],
    ["game-detail-rawg-rating", "els.detailRawgRating"],
  ];
  for (const [id, el] of metaFields) {
    assert.ok(htmlSrc.includes(`id="${id}"`), `falta #${id} en index.html`);
    assert.ok(viewSrc.includes(`byId('${id}')`), `falta cacheElements de #${id}`);
    assert.ok(meta.includes(el), `renderDetailMeta no pinta ${el}`);
  }
  assert.ok(meta.includes("Metacritic "), "«Metacritic NN» separado de la nota personal");
  assert.ok(meta.includes("valoraciones"), "«RAWG 4,5 (12.345 valoraciones)»");

  // Ambos enlaces se pintan desde la ficha.
  assert.ok(
    meta.includes(
      "applyDetailLink(els.detailStoreLink, typeof data.storeUrl === 'string' ? data.storeUrl : '')"
    ),
    "«Ver en tienda» usa storeUrl"
  );
  assert.ok(
    meta.includes(
      "applyDetailLink(els.detailRawgLink, typeof data.rawgUrl === 'string' ? data.rawgUrl : '')"
    ),
    "«Ver en RAWG» usa rawgUrl (null ⇒ cadena vacía)"
  );

  // applyDetailLink oculta el enlace cuando no hay URL.
  const link = fnBody(viewSrc, "function applyDetailLink(link, url)");
  assert.match(link, /link\.removeAttribute\('href'\)/, "sin URL se retira href");
  assert.match(link, /link\.hidden = true/, "sin URL el enlace queda oculto");
  assert.match(link, /link\.setAttribute\('href', clean\)/, "con URL se fija href");
  assert.match(link, /link\.hidden = false/, "con URL el enlace se muestra");

  assert.ok(htmlSrc.includes('id="game-detail-store-link"'));
  assert.ok(htmlSrc.includes('id="game-detail-rawg-link"'));
});

/* ------------------------------------------------------------------ */
/* AC-G08 - Alta manual con avisos en español                         */
/* ------------------------------------------------------------------ */

test("AC-G08 - manual form calls addManual with Spanish notices and no network", () => {
  const manual = fnBody(viewSrc, "async function handleManualSubmit()");

  assert.ok(manual.includes("await addManual({"), "el alta delega en addManual");
  assert.match(manual, /title,/, "envía el título");
  assert.match(manual, /releaseYear/, "envía el año");
  assert.match(manual, /status,/, "envía el estado");

  // Avisos en español definidos y usados.
  for (const constant of [
    "MANUAL_TITLE_ERROR_MESSAGE",
    "MANUAL_YEAR_ERROR_MESSAGE",
    "MANUAL_SUCCESS_MESSAGE",
    "MANUAL_ERROR_MESSAGE",
  ]) {
    assert.match(
      viewSrc,
      new RegExp(`const ${constant} = '[^']+';`),
      `${constant} definido en español`
    );
    assert.ok(manual.includes(constant), `${constant} usado en el alta manual`);
  }
  assert.match(viewSrc, /const MANUAL_TOGGLE_LABEL = 'A\u00f1adir juego manualmente';/);
  assert.ok(viewSrc.includes("El t\u00edtulo es obligatorio."));
  assert.ok(viewSrc.includes("Juego a\u00f1adido a tu biblioteca."));

  // Sin llamadas a red: ni RAWG ni Steam.
  assert.doesNotMatch(
    manual,
    /fetch\(|searchGames|fetchPopular|fetchTopRated|fetchRecentReleases|fetchRawg|fetchOwned|api\.rawg|steam/i,
    "el alta manual no toca la red"
  );

  // Formulario y envío cableados.
  assert.ok(htmlSrc.includes('id="games-manual-form"'));
  const setup = fnBody(viewSrc, "function setupManualForm()");
  assert.match(setup, /on\(form, 'submit'/, "el formulario envía con preventDefault");
  assert.ok(setup.includes("handleManualSubmit()"));
});

/* ------------------------------------------------------------------ */
/* AC-G15 - «+1 partida»/«−1 partida» con transiciones e idempotencia */
/* ------------------------------------------------------------------ */

test("AC-G15 - +1/-1 wired to planIncrement/planDecrement, idempotent status", () => {
  // Cableado de la vista.
  const inc = fnBody(viewSrc, "async function handleDetailCompletionInc()");
  assert.ok(inc.includes("await incrementGameCompletion(docId)"));
  assert.ok(inc.includes("planIncrementCompletion(detail.game ?? {}, Date.now())"));

  const dec = fnBody(viewSrc, "async function handleDetailCompletionDec()");
  assert.ok(dec.includes("await decrementGameCompletion(docId)"));
  assert.ok(dec.includes("planDecrementCompletion(detail.game ?? {})"));

  const setup = fnBody(viewSrc, "function setupGameDetail()");
  assert.match(setup, /els\.detailCompletionInc/);
  assert.match(setup, /els\.detailCompletionDec/);

  const patch = fnBody(viewSrc, "function applyDetailPatch(patch)");
  assert.match(patch, /\.\.\.detail\.game, \.\.\.patch/, "el parche se aplica sobre el juego");

  assert.ok(htmlSrc.includes('id="game-detail-completion-inc"'));
  assert.ok(htmlSrc.includes('id="game-detail-completion-dec"'));
  assert.ok(htmlSrc.includes(">+1 partida<"), "etiqueta «+1 partida»");
  assert.ok(
    htmlSrc.includes(`>${String.fromCharCode(0x2212)}1 partida<`),
    "etiqueta «−1 partida» (U+2212)"
  );

  // Transiciones puras (ALG-G03).
  const now = 1700000000000;
  const up = incrementCompletion({ status: "playing", completionCount: 0 }, now);
  assert.equal(up.completionCount, 1);
  assert.equal(up.status, "completed");
  assert.equal(up.completedAt, now);
  assert.equal(up.lastPlayedAt, now);

  const down = decrementCompletion({
    status: "completed",
    completionCount: 1,
    startedAt: now,
  });
  assert.equal(down.completionCount, 0);
  assert.equal(down.completedAt, null);
  assert.equal(down.status, "playing");

  const dropped = incrementCompletion({ status: "dropped", completionCount: 0 }, now);
  assert.equal(dropped.completionCount, 1);
  assert.equal("status" in dropped, false, "«dropped» permanece");

  // Idempotencia: elegir «Completado» estando ya en «Completado» no suma.
  const idem = setStatus(
    { status: "completed", completionCount: 1, completedAt: 1, lastPlayedAt: 1 },
    "completed",
    now
  );
  assert.deepEqual(Object.keys(idem), ["status"]);
  assert.equal(idem.status, "completed");
  assert.equal(idem.completionCount, undefined);
  assert.equal(idem.completedAt, undefined);
  assert.equal(idem.lastPlayedAt, undefined);
});

/* ------------------------------------------------------------------ */
/* AC-G16 - Horas con coma decimal («12,5» → 750 min)                 */
/* ------------------------------------------------------------------ */

test("AC-G16 - parsePlaytimeHours accepts comma decimals in view and repository", () => {
  assert.equal(parsePlaytimeHours("12,5"), 750);
  assert.equal(parsePlaytimeHours("12.5"), 750);
  assert.equal(parsePlaytimeHours("1"), 60);

  for (const invalid of ["-5", "abc", ""]) {
    assert.throws(
      () => parsePlaytimeHours(invalid),
      (error) => error instanceof PlaytimeError,
      `«${invalid}» no se guarda`
    );
  }
  assert.equal(
    PLAYTIME_ERROR_MESSAGE,
    "Introduce las horas jugadas, en positivo (admite decimales)."
  );

  // Vista: valida antes de guardar y avisa.
  const playtime = fnBody(viewSrc, "async function handleDetailPlaytimeChange()");
  assert.ok(playtime.includes("parsePlaytimeHours(raw)"));
  assert.ok(playtime.includes("showDetailError(PLAYTIME_ERROR_MESSAGE)"));
  assert.ok(
    playtime.indexOf("showDetailError(PLAYTIME_ERROR_MESSAGE)") <
      playtime.indexOf("await setPlaytime("),
    "si el valor no es válido no se persiste nada"
  );

  // Repositorio: misma función pura y mismo mensaje.
  assert.match(repoSrc, /parsePlaytimeHours,/);
  const setPlaytime = fnBody(repoSrc, "export async function setPlaytime");
  assert.ok(setPlaytime.includes("parsePlaytimeHours(hours)"));
  assert.ok(
    setPlaytime.includes(
      "Introduce las horas jugadas, en positivo (admite decimales)."
    ),
    "error de validación en español"
  );

  // El campo admite coma y punto.
  assert.ok(htmlSrc.includes('id="game-detail-playtime-input"'));
  assert.match(htmlSrc, /pattern="\[0-9\]\+\(\[\.\,\]\[0-9\]\+\)\?"/);
});

/* ------------------------------------------------------------------ */
/* AC-G17 - Nota personal 0–10 con medios puntos                      */
/* ------------------------------------------------------------------ */

test("AC-G17 - parseUserRating half steps 0-10 with exact Spanish message", () => {
  assert.equal(parseUserRating("7,5"), 7.5);
  assert.equal(parseUserRating("7.5"), 7.5);
  assert.equal(parseUserRating("8"), 8);
  assert.equal(parseUserRating("0"), 0);
  assert.equal(parseUserRating("10"), 10);
  assert.equal(parseUserRating(""), null);
  assert.equal(parseUserRating(null), null);

  for (const invalid of ["11", "0,3", "abc"]) {
    assert.throws(
      () => parseUserRating(invalid),
      (error) => {
        assert.ok(error instanceof UserRatingError);
        assert.equal(
          error.message,
          "Introduce una nota entre 0 y 10, en medios puntos."
        );
        return true;
      },
      `«${invalid}» no se guarda`
    );
  }
  assert.equal(
    USER_RATING_ERROR_MESSAGE,
    "Introduce una nota entre 0 y 10, en medios puntos."
  );

  // Vista: valida con la misma función pura antes de persistir.
  const save = fnBody(viewSrc, "async function handleDetailSave()");
  assert.ok(save.includes("parseUserRating(raw === '' ? null : raw)"));
  assert.ok(save.includes("showDetailError(USER_RATING_ERROR_MESSAGE)"));
  assert.ok(save.includes("await updatePersonal(docId, {"));
  assert.ok(htmlSrc.includes('id="game-detail-user-rating"'));
});

/* ------------------------------------------------------------------ */
/* AC-G18 - Reseña con spoiler y revelado                             */
/* ------------------------------------------------------------------ */

test("AC-G18 - spoiler checkbox hides review until revealed, re-rendered after save", () => {
  const spoiler = fnBody(viewSrc, "function renderSpoilerState()");
  assert.match(
    spoiler,
    /hasSpoilers && review !== '' && !detail\.spoilerRevealed/,
    "oculta solo con spoilers, texto y sin revelar"
  );
  assert.match(spoiler, /els\.detailReview\.hidden = hidden/);
  assert.match(spoiler, /setVisible\(els\.detailSpoilerWarning, hidden\)/);
  assert.ok(viewSrc.includes("const DETAIL_SPOILER_MESSAGE = 'Contiene spoilers';"));

  // Revelado.
  const reveal = fnBody(viewSrc, "function handleDetailSpoilerReveal()");
  assert.ok(reveal.includes("detail.spoilerRevealed = true"));
  assert.ok(reveal.includes("renderSpoilerState();"));

  // Tras «Guardar» se recalcula con la reseña ya guardada.
  const save = fnBody(viewSrc, "async function handleDetailSave()");
  const afterSave = save.slice(save.indexOf("await updatePersonal"));
  assert.ok(
    afterSave.includes("renderSpoilerState();"),
    "renderSpoilerState() después de guardar"
  );
  assert.ok(save.includes("hasSpoilers,"), "persiste hasSpoilers");

  // Cableado y marcado.
  const setup = fnBody(viewSrc, "function setupGameDetail()");
  assert.match(setup, /on\(els\.detailSpoilerReveal, 'click', handleDetailSpoilerReveal\)/);
  assert.ok(htmlSrc.includes('id="game-detail-spoilers"'));
  assert.ok(htmlSrc.includes('id="game-detail-spoiler-warning"'));
  assert.ok(htmlSrc.includes('id="game-detail-spoiler-reveal"'));
  assert.ok(htmlSrc.includes("Contiene spoilers"));
  assert.ok(htmlSrc.includes("Mostrar rese\u00f1a"));
});

/* ------------------------------------------------------------------ */
/* AC-G19 - Selector de colecciones con setCollections                 */
/* ------------------------------------------------------------------ */

test("AC-G19 - collections selector wired to setCollections", () => {
  const change = fnBody(viewSrc, "async function handleDetailCollectionsChange()");
  assert.ok(change.includes("await setCollections(docId, ids)"));
  assert.ok(change.includes("collectionIds: ids"), "refleja la selección en la ficha");

  const render = fnBody(viewSrc, "function renderDetailCollections(game)");
  assert.match(render, /input\.type = 'checkbox'/);
  assert.match(render, /selected\.has\(id\)/, "marca las colecciones del juego");
  assert.match(render, /container\.appendChild\(label\)/);

  const setup = fnBody(viewSrc, "function setupGameDetail()");
  assert.match(setup, /els\.detailCollections/);
  assert.match(setup, /handleDetailCollectionsChange\(\)/);

  assert.ok(viewSrc.includes("setCollections,"), "importado del repositorio");
  assert.ok(htmlSrc.includes('id="game-detail-collections"'));
});

/* ------------------------------------------------------------------ */
/* AC-G31 - «Actualizar datos» con caché de 30 días                    */
/* ------------------------------------------------------------------ */

test("AC-G31 - refresh uses ensureDetailCached with a 30 day cache", () => {
  const refresh = fnBody(viewSrc, "async function handleDetailRefresh()");
  assert.ok(refresh.includes("await loadDetail(docId, true)"), "fuerza la recarga");

  const load = fnBody(viewSrc, "async function loadDetail(docId, force)");
  assert.ok(
    load.includes("await ensureDetailCached(docId, { force })"),
    "el diálogo delega en ensureDetailCached"
  );

  const setup = fnBody(viewSrc, "function setupGameDetail()");
  assert.match(setup, /els\.detailRefresh/);
  assert.match(setup, /handleDetailRefresh\(\)/);

  assert.ok(htmlSrc.includes('id="game-detail-refresh"'));
  assert.ok(htmlSrc.includes("Actualizar datos"));
  assert.ok(viewSrc.includes("ensureDetailCached,"), "importado del repositorio");

  // Repositorio: caché de 30 días, manuales sin llamadas.
  assert.match(
    repoSrc,
    /DETAIL_CACHE_MS = 30 \* 24 \* 60 \* 60 \* 1000/,
    "DETAIL_CACHE_MS = 30 días"
  );
  const cache = fnBody(repoSrc, "function isDetailCacheFresh");
  assert.match(cache, /Date\.now\(\) - millis < DETAIL_CACHE_MS/);

  const ensure = fnBody(repoSrc, "export async function ensureDetailCached");
  assert.ok(
    ensure.includes('game.source === "manual" || game.rawgId === null'),
    "un juego manual no consulta RAWG"
  );
  assert.match(
    ensure,
    /!force && isDetailCacheFresh\(game\.detailCachedAt\)/,
    "sin force reutiliza la caché"
  );
  assert.ok(ensure.includes("await fetchRawgGameDetail(game.rawgId)"));
});

/* ------------------------------------------------------------------ */
/* AC-G33 - «Cambios sin guardar» y cierre sin persistir              */
/* ------------------------------------------------------------------ */

test("AC-G33 - dirty warning shown on pending edits and discarded on close", () => {
  // Marcado.
  assert.ok(htmlSrc.includes('id="game-detail-dirty-warning"'));
  assert.match(htmlSrc, /id="game-detail-dirty-warning"[^>]*hidden>Cambios sin guardar</);

  const warn = fnBody(viewSrc, "function updateDirtyWarning()");
  assert.ok(warn.includes("node.textContent = 'Cambios sin guardar';"));
  assert.ok(warn.includes("node.hidden = !isDetailDirty();"));

  // Detección de cambios pendientes.
  const dirty = fnBody(viewSrc, "function isDetailDirty()");
  assert.ok(dirty.includes("current.userReview !== saved.userReview"));
  assert.ok(dirty.includes("current.hasSpoilers !== saved.hasSpoilers"));
  assert.match(dirty, /parseTagsInput\(current\.tags\)/);
  assert.match(dirty, /ratingValue\(current\.userRating\) !== ratingValue\(saved\.userRating\)/);

  // Se recalcula al editar y al renderizar.
  const input = fnBody(viewSrc, "function handleDetailPersonalInput()");
  assert.ok(input.includes("updateDirtyWarning();"));
  const personal = fnBody(viewSrc, "function renderDetailPersonal(game)");
  assert.ok(personal.includes("detail.saved = {"), "fija el punto de partida");

  // Cierre: los cambios no se persisten.
  const close = fnBody(viewSrc, "function onDetailDialogClose()");
  assert.ok(close.includes("detail = createDetailState();"), "descarta el estado");
  assert.doesNotMatch(
    close,
    /updatePersonal|await |save/,
    "el cierre no escribe en el repositorio"
  );
  const setup = fnBody(viewSrc, "function setupGameDetail()");
  assert.match(setup, /on\(els\.detail, 'close', onDetailDialogClose\)/);
  assert.ok(htmlSrc.includes('id="game-detail-close"'));
});

/* ------------------------------------------------------------------ */
/* AC-SP8 · AC-SP9 · AC-SP10 · NFR-SP01 — «Sincronizar horas con Steam» */
/* ------------------------------------------------------------------ */
//
// Verificación sobre fuente (waiver documentado en la cabecera): no hay
// harness de DOM en esta suite, así que se comprueban el cableado, las
// guardas, los mensajes es-ES y el marcado, no el evento de click real.

test("AC-SP10 · the sync button is wired to #game-detail-steam-sync and guarded by detailSteamBusy", () => {
  // Marcado: botón y línea de estado junto al campo de horas.
  assert.ok(htmlSrc.includes('id="game-detail-steam-sync"'));
  assert.ok(htmlSrc.includes('id="game-detail-steam-sync-status"'));
  assert.ok(htmlSrc.includes("Sincronizar horas con Steam"), "etiqueta en español");

  // Cableado del click en setupGameDetail.
  const setup = fnBody(viewSrc, "function setupGameDetail()");
  assert.match(
    setup,
    /on\(els\.detailSteamSync, 'click',/,
    "el botón de la ficha escucha 'click'"
  );
  assert.ok(setup.includes("handleDetailSteamSync()"), "el click llama al handler");

  // El elemento se cachea por su id.
  assert.ok(viewSrc.includes("byId('game-detail-steam-sync')"));
  assert.ok(viewSrc.includes("byId('game-detail-steam-sync-status')"));

  // Guarda de ocupado: una segunda pulsación no duplica la petición.
  const handler = fnBody(viewSrc, "async function handleDetailSteamSync()");
  assert.match(
    handler,
    /if \(detailSteamBusy\) return;/,
    "la segunda pulsación sale sin emitir nada"
  );
  assert.ok(
    handler.indexOf("if (detailSteamBusy) return;") <
      handler.indexOf("await syncSteamPlaytime("),
    "la guarda está antes de la petición"
  );

  // setDetailSteamBusy desactiva el botón y marca aria-busy (AC-SP10).
  const busy = fnBody(viewSrc, "function setDetailSteamBusy(busy)");
  assert.ok(busy.includes("detailSteamBusy = busy === true"));
  assert.ok(busy.includes("updateDetailControls();"));

  const controls = fnBody(viewSrc, "function updateDetailControls()");
  assert.match(
    controls,
    /els\.detailSteamSync\.disabled =\s*\n?\s*detailSteamBusy \|\| detail\.busy \|\| !detail\.inLibrary/,
    "el botón queda disabled mientras está en vuelo"
  );
  assert.match(
    controls,
    /els\.detailSteamSync\.setAttribute\('aria-busy', 'true'\)/
  );
  assert.match(controls, /els\.detailSteamSync\.removeAttribute\('aria-busy'\)/);
});

test("AC-SP9 · without a stored SteamID64 the status is Spanish and no repository call happens", () => {
  const missing =
    "Configura tu SteamID64 en «Mi biblioteca» para sincronizar las horas.";
  assert.match(
    viewSrc,
    /const DETAIL_STEAM_MISSING_ID_MESSAGE =\s*\n?\s*'Configura tu SteamID64 en «Mi biblioteca» para sincronizar las horas\.';/,
    "constante del aviso de id ausente"
  );
  assert.ok(viewSrc.includes(missing), "mensaje exacto en español");

  const handler = fnBody(viewSrc, "async function handleDetailSteamSync()");

  // El id se lee de localStorage, no se pide en el diálogo (D-G06).
  assert.ok(handler.includes("extractSteamId(readStoredSteamId())"));

  // Rama del id ausente: aviso en 'error' y salida temprana.
  const requestAt = handler.indexOf("setDetailSteamBusy(true)");
  assert.notEqual(requestAt, -1, "debe haber una fase de petición");
  const early = handler.slice(0, requestAt);
  assert.match(
    early,
    /if \(steamId === ''\) \{\s*\n[\s\S]*?showSteamSyncStatus\(DETAIL_STEAM_MISSING_ID_MESSAGE, 'error'\);/,
    "rama sin id: data-state 'error'"
  );
  assert.ok(
    handler.indexOf("showSteamSyncStatus(DETAIL_STEAM_MISSING_ID_MESSAGE, 'error')") <
      handler.indexOf("await syncSteamPlaytime("),
    "el aviso llega antes que cualquier llamada"
  );

  // Cero llamadas al repositorio en esa rama: ninguna función de sync.
  assert.doesNotMatch(
    early,
    /syncSteamPlaytime|syncSteamLibrary|fetchOwned|writeBatch|setPlaytime/,
    "sin id guardado no se toca el repositorio"
  );
  assert.equal(
    handler.split("await syncSteamPlaytime(").length - 1,
    1,
    "una sola petición en toda la función"
  );

  // El estado 'error' se escribe en la línea de estado.
  const show = fnBody(viewSrc, "function showSteamSyncStatus(message, state)");
  assert.match(show, /node\.setAttribute\('data-state', state === 'error' \? 'error' : 'success'\)/);
  assert.match(show, /node\.hidden = false/);
});

test("AC-SP8 · a successful sync patches playtime and re-renders dialog plus library", () => {
  assert.match(
    viewSrc,
    /const DETAIL_STEAM_UPDATED_PREFIX = 'Horas actualizadas: ';/,
    "prefijo exacto del aviso de éxito"
  );

  const handler = fnBody(viewSrc, "async function handleDetailSteamSync()");

  // Única llamada al repositorio, con el id guardado.
  assert.ok(handler.includes("await syncSteamPlaytime(docId, steamId)"));
  assert.equal(handler.split("await syncSteamPlaytime(").length - 1, 1);

  // Éxito: updated === true.
  assert.match(handler, /if \(source\.updated !== true\) \{/, "el éxito exige updated:true");

  // playtimeMinutes parcheado en la ficha y en la biblioteca.
  assert.ok(
    handler.includes("const playtimeMinutes = toNumber(source.playtimeMinutes) ?? 0;"),
    "minutos convertidos desde la respuesta"
  );
  assert.ok(
    handler.includes("detail.game = { ...detail.game, playtimeMinutes };"),
    "la ficha refleja las horas nuevas"
  );
  assert.ok(
    handler.includes("documentId(game) === docId ? { ...game, playtimeMinutes } : game"),
    "la biblioteca se actualiza en memoria"
  );

  // Re-dibujado sin recargar la página.
  assert.ok(handler.includes("renderDetailTracking(detail.game ?? {});"));
  assert.ok(handler.includes("renderLibrary();"));

  // Aviso de éxito con las horas formateadas en es-ES.
  const successBlock = handler.slice(handler.indexOf("renderLibrary();"));
  assert.match(
    successBlock,
    /\$\{DETAIL_STEAM_UPDATED_PREFIX\}\$\{formatHours\(playtimeMinutes \/ 60\)\}\./,
    "«Horas actualizadas: » + formatHours(minutos / 60) + «.»"
  );
  assert.match(successBlock, /'success'/, "estado 'success'");

  // La escritura en Firestore es responsabilidad del repositorio (AC-SP4/SP5).
  assert.ok(viewSrc.includes("syncSteamPlaytime,"), "importado del repositorio");
});

test("AC-SP10 · not-found and failures show Spanish notices through steamMessageFor", () => {
  assert.match(
    viewSrc,
    /const DETAIL_STEAM_NOT_FOUND_MESSAGE =\s*\n?\s*'No se encontró el juego en tu biblioteca de Steam\.';/,
    "constante «juego no encontrado» en español"
  );
  assert.ok(viewSrc.includes("No se encontró el juego en tu biblioteca de Steam."));

  const handler = fnBody(viewSrc, "async function handleDetailSteamSync()");

  // updated:false ⇒ aviso de error, sin escribir nada.
  assert.match(
    handler,
    /if \(source\.updated !== true\) \{\s*\n[\s\S]*?showSteamSyncStatus\(DETAIL_STEAM_NOT_FOUND_MESSAGE, 'error'\);/,
    "rama updated:false en data-state 'error'"
  );

  // Fallo de red o proxy ⇒ steamMessageFor y el botón se libera siempre.
  assert.ok(handler.includes("showSteamSyncStatus(steamMessageFor(error), 'error');"));
  assert.ok(handler.includes("setDetailSteamBusy(false);"), "el botón vuelve a operativo");
  assert.match(handler, /\} finally \{/, "la guarda se libera en finally");

  const mapper = fnBody(viewSrc, "function steamMessageFor(error)");
  assert.match(mapper, /STEAM_MESSAGES\[code\] \?\? STEAM_SYNC_ERROR_MESSAGE/);
  assert.ok(mapper.includes("SESSION_EXPIRED"), "códigos del repositorio traducidos");
  assert.ok(
    viewSrc.includes("No se pudo conectar con Steam. Inténtalo de nuevo más tarde."),
    "fallback de error en español"
  );

  // La línea de estado se oculta y se limpia también al fallar.
  const clear = fnBody(viewSrc, "function clearSteamSyncStatus()");
  assert.match(clear, /node\.removeAttribute\('data-state'\)/);
  assert.match(clear, /node\.hidden = true/);
});

test("AC-SP9 · the sync status is cleared on open and close, detailSteamBusy reset in mountGames", () => {
  const open = fnBody(viewSrc, "async function openGameDetail(doc, mode, trigger)");
  assert.ok(
    open.includes("clearSteamSyncStatus();"),
    "el aviso pertenece al juego abierto"
  );

  const close = fnBody(viewSrc, "function onDetailDialogClose()");
  assert.ok(close.includes("clearSteamSyncStatus();"), "el aviso se limpia al cerrar");

  const mount = fnBody(viewSrc, "export function mountGames()");
  assert.ok(
    mount.includes("detailSteamBusy = false;"),
    "la guarda de ocupado se reinicia al montar"
  );

  // También se limpia si el diálogo ya no está abierto al terminar.
  const handler = fnBody(viewSrc, "async function handleDetailSteamSync()");
  assert.ok(
    handler.includes("if (!els.detail?.open) clearSteamSyncStatus();"),
    "el estado no sobrevive al cierre"
  );
});

test("NFR-SP01 · gamesView.js es UTF-8 sin BOM y sus imports relativos existen", () => {
  const bytes = readFileSync(new URL("../../js/games/gamesView.js", import.meta.url));
  // Un BOM UTF-8 son los bytes EF BB BF: no deben encabezar el archivo.
  assert.ok(
    !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf),
    "gamesView.js no debe llevar BOM"
  );
  assert.equal(viewSrc.includes("\uFEFF"), false, "sin U+FEFF en el texto");
  assert.equal(
    readFileSync(new URL("./gamesView.test.mjs", import.meta.url), "utf8").includes("\uFEFF"),
    false,
    "el propio test va sin BOM"
  );

  // Cero imports rotos: todos los módulos relativos existen.
  const specs = [...viewSrc.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(specs.length > 0, "debe haber imports relativos");
  for (const spec of specs) {
    const resolved = fileURLToPath(new URL(spec, new URL("../../js/games/gamesView.js", import.meta.url)));
    assert.ok(existsSync(resolved), `import roto: ${spec}`);
  }
});

/* ------------------------------------------------------------------ */
/* UI-DR01 - estado vacío del bloque DLCs (fix MEDIUM, dlc-rawg-resolve) */
/* ------------------------------------------------------------------ */
//
// Con `total === 0` el bloque elige un aviso según el estado real: neutral
// si RAWG aún no respondió (`imported === false`), «RAWG no tiene
// expansiones» solo tras una respuesta real (`imported === true`) y el aviso
// de clave ausente si `rawgConfigured() === false` (AC-DR3, AC-DR4, AC-DR5).
// No hay harness de DOM (waiver de la cabecera): se ejecuta la lógica real
// `dlcEmptyMessage()` sobre el fuente con `new Function` y se comprueba el
// cableado de `renderDlcList()`.

/**
 * Declaration text of a top-level `const NAME = ...;` from the view source.
 * @param {string} name
 * @returns {string}
 */
function constDecl(name) {
  const start = viewSrc.indexOf(`const ${name} =`);
  assert.notEqual(start, -1, `falta const ${name}`);
  const end = viewSrc.indexOf(";", start);
  assert.notEqual(end, -1, `const ${name} sin terminar`);
  return viewSrc.slice(start, end + 1);
}

/**
 * Runs the real `dlcEmptyMessage()` from gamesView.js against a given
 * DLC state and RAWG configuration.
 * @param {{imported: boolean}} state
 * @param {boolean} configured
 * @returns {string}
 */
function emptyMessageFor(state, configured) {
  const source = [
    constDecl("DLC_EMPTY_MESSAGE"),
    constDecl("DLC_EMPTY_NEUTRAL_MESSAGE"),
    constDecl("DLC_NO_API_KEY_MESSAGE"),
    fnBody(viewSrc, "function dlcEmptyMessage()"),
    "return dlcEmptyMessage();",
  ].join("\n");
  return new Function("dlcState", "rawgConfigured", source)(
    state,
    () => configured
  );
}

test("UI-DR01 - empty DLC block shows the neutral, RAWG-without-expansions or missing-key notice", () => {
  const NEUTRAL = "Este juego no tiene DLCs registrados.";
  const RAWG_EMPTY =
    "RAWG no tiene expansiones registradas para este t\u00edtulo.";
  const NO_KEY = "Falta la clave RAWG_API_KEY";

  // 1) total === 0 + RAWG configurado + sin respuesta RAWG (imported:false,
  //    p. ej. sin candidato): mensaje neutro, no afirma que RAWG no registra
  //    expansiones (AC-DR3).
  assert.equal(
    emptyMessageFor({ imported: false }, true),
    NEUTRAL,
    "sin respuesta de RAWG el estado vacío es neutro"
  );

  // 2) total === 0 + imported === true (respuesta válida con lista vacía):
  //    RAWG no registra expansiones y recuerda el alta manual (AC-DR5).
  const imported = emptyMessageFor({ imported: true }, true);
  assert.equal(imported.slice(0, RAWG_EMPTY.length), RAWG_EMPTY, RAWG_EMPTY);
  assert.match(imported, /alta manual/, "recuerda el alta manual de DLC");

  // 3) total === 0 + rawgConfigured() === false: aviso de clave ausente que
  //    nombra RAWG_API_KEY y remite al alta manual, no el error genérico
  //    de red (AC-DR4).
  const noKey = emptyMessageFor({ imported: false }, false);
  assert.equal(noKey.slice(0, NO_KEY.length), NO_KEY, NO_KEY);
  assert.match(noKey, /A\u00f1adir DLC manualmente/, "alta manual recordada");
  assert.ok(
    !noKey.includes("No se pudieron cargar los DLCs"),
    "nunca el error genérico de red"
  );

  // `renderDlcList()` pinta ese mensaje solo cuando `total === 0`.
  const render = fnBody(viewSrc, "function renderDlcList()");
  assert.ok(
    render.includes("total === 0 ? dlcEmptyMessage() : DLC_EMPTY_FILTER_MESSAGE"),
    "con total 0 se usa dlcEmptyMessage(); con DLCs filtrados, el aviso de filtro"
  );
  assert.match(
    render,
    /setText\(\s*els\.detailDlcsEmpty,\s*total === 0 \? dlcEmptyMessage\(\) : DLC_EMPTY_FILTER_MESSAGE\s*\)/,
    "el aviso va a #game-detail-dlcs-empty"
  );
  assert.match(
    render,
    /setVisible\(\s*els\.detailDlcsEmpty,\s*visible\.length === 0 && !dlcState\.loading && dlcState\.error === ''\s*\)/,
    "el estado vacío se oculta si hay filas, carga o error"
  );

  // `imported` refleja la respuesta real del repositorio (AC-DR3/AC-DR5).
  const load = fnBody(viewSrc, "async function loadDlcs(options = {})");
  assert.ok(
    load.includes("dlcState.imported = result?.imported === true;"),
    "imported solo es true cuando RAWG respondió"
  );

  // Sin clave, el error NO_API_KEY también se muestra como aviso (AC-DR4).
  assert.match(
    load,
    /errorCode\(error\) === 'NO_API_KEY'\s*\n?\s*\? DLC_NO_API_KEY_MESSAGE\s*\n?\s*: DLC_LOAD_ERROR_MESSAGE/,
    "NO_API_KEY -> aviso de clave, resto -> error de red"
  );
});
