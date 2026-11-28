// T-G09 (issue #124) - QA de `js/games/gamesView.js` para AC-G04, AC-G08,
// AC-G15, AC-G16, AC-G17, AC-G18, AC-G19, AC-G31 y AC-G33.
//
// Como `gamesView.js` importa Firebase, se verifica su código fuente con
// `readFileSync` (patrón de `tests/series/ac-*.test.mjs`) y se comprueban las
// funciones puras de `js/games/gamesState.js` con Node. Sin red, sin mocks.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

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
