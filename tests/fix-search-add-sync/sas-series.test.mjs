// QA for seriesView of delta openspec/changes/fix-search-add-sync/ (AC-SAS-*).
// Source-inspection + behavioral extraction of the real implementation.
// No network, no timers (NFR-SAS-01).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SERIES_FILE = path.join(ROOT, 'js', 'series', 'seriesView.js');
const seriesSource = readFileSync(SERIES_FILE, 'utf8');

const TMDB_ID = 98765;
const SERIES = Object.freeze({
  id: TMDB_ID,
  tmdbId: TMDB_ID,
  name: 'QA Series',
  title: 'QA Series',
  overview: 'QA overview',
  poster_path: '/qa.jpg',
  first_air_date: '2019-05-01',
  vote_average: 8.1,
  tmdbRating: 8.1,
  tmdbVoteCount: 100,
});

/* ------------------------------------------------------------------ *
 * source scanning helpers (string/comment/template aware, fnBody-style)
 * ------------------------------------------------------------------ */

function scanBalanced(src, start, open, close) {
  let i = start;
  let depth = 0;
  const stack = ['code'];
  while (i < src.length) {
    const mode = stack[stack.length - 1];
    const c = src[i];
    const n = i + 1 < src.length ? src[i + 1] : '';
    if (mode === 'code') {
      if (c === "'" || c === '"') { stack.push(c); i += 1; continue; }
      if (c === '`') { stack.push('tpl'); i += 1; continue; }
      if (c === '/' && n === '/') { stack.push('line'); i += 2; continue; }
      if (c === '/' && n === '*') { stack.push('block'); i += 2; continue; }
      if (c === '$' && n === '{') { stack.push({ expr: depth }); depth += 1; stack.push('code'); i += 2; continue; }
      if (c === open) { depth += 1; i += 1; continue; }
      if (c === close) {
        depth -= 1;
        const below = stack[stack.length - 2];
        if (below && typeof below === 'object' && depth === below.expr) {
          stack.pop(); stack.pop(); i += 1; continue;
        }
        if (depth === 0) return i + 1;
      }
      i += 1; continue;
    }
    if (mode === "'" || mode === '"') {
      if (c === '\\') { i += 2; continue; }
      if (c === mode || c === '\n') stack.pop();
      i += 1; continue;
    }
    if (mode === 'tpl') {
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { stack.pop(); i += 1; continue; }
      if (c === '$' && n === '{') { stack.push({ expr: depth }); depth += 1; stack.push('code'); i += 2; continue; }
      i += 1; continue;
    }
    if (mode === 'line') { if (c === '\n') stack.pop(); i += 1; continue; }
    if (mode === 'block') { if (c === '*' && n === '/') { stack.pop(); i += 2; continue; } i += 1; continue; }
    i += 1;
  }
  throw new Error(`unbalanced ${open}${close} starting at ${start}`);
}

function extractFunction(src, name) {
  const patterns = [
    { re: new RegExp('(?:async\\s+)?function\\s*\\*?\\s*' + name + '\\s*\\('), kind: 'paren' },
    { re: new RegExp('(?:const|let|var)\\s+' + name + '\\s*=\\s*(?:async\\s+)?function\\b'), kind: 'paren-fn' },
    { re: new RegExp('(?:const|let|var)\\s+' + name + '\\s*=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*=>'), kind: 'arrow' },
  ];
  let m = null;
  let kind = null;
  for (const p of patterns) {
    const mm = p.re.exec(src);
    if (mm) { m = mm; kind = p.kind; break; }
  }
  assert.ok(m, `could not locate function "${name}" in ${SERIES_FILE}`);
  let bodyStart;
  if (kind === 'paren' || kind === 'paren-fn') {
    const headEnd = m.index + m[0].length;
    let parenStart;
    if (src[headEnd - 1] === '(') {
      parenStart = headEnd - 1;
    } else {
      parenStart = headEnd;
      while (parenStart < src.length && src[parenStart] !== '(') parenStart += 1;
      assert.ok(parenStart < src.length, `no parameter list found for ${name}`);
    }
    const afterParams = scanBalanced(src, parenStart, '(', ')');
    let k = afterParams;
    while (k < src.length && /\s/.test(src[k])) k += 1;
    assert.equal(src[k], '{', `expected body "{" for ${name}`);
    bodyStart = k;
  } else {
    let k = m.index + m[0].length;
    while (k < src.length && /[ \t\r\n]/.test(src[k])) k += 1;
    assert.equal(src[k], '{', `expected block body for arrow "${name}"`);
    bodyStart = k;
  }
  const end = scanBalanced(src, bodyStart, '{', '}');
  return { text: src.slice(m.index, end), body: src.slice(bodyStart, end), start: m.index, end };
}

function constString(name) {
  const m = new RegExp('(?:const|let|var)\\s+' + name + '\\s*=\\s*').exec(seriesSource);
  if (!m) return null;
  let i = m.index + m[0].length;
  while (i < seriesSource.length && /\s/.test(seriesSource[i])) i += 1;
  const q = seriesSource[i];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  let out = '';
  for (i += 1; i < seriesSource.length; i += 1) {
    const c = seriesSource[i];
    if (c === '\\') { out += seriesSource[i + 1] ?? ''; i += 1; continue; }
    if (c === q) break;
    out += c;
  }
  return out;
}

const LABELS = {
  ADD_BUTTON_LABEL: constString('ADD_BUTTON_LABEL'),
  IN_LIBRARY_BUTTON_LABEL: constString('IN_LIBRARY_BUTTON_LABEL'),
  ADDING_BUTTON_LABEL: constString('ADDING_BUTTON_LABEL'),
  DETAIL_ADD_BUTTON_LABEL: constString('DETAIL_ADD_BUTTON_LABEL'),
  DETAIL_UNKNOWN_SERIES_MESSAGE: constString('DETAIL_UNKNOWN_SERIES_MESSAGE'),
};

function compile(name) {
  const { text } = extractFunction(seriesSource, name);
  const factory = new Function('sandbox', 'with (sandbox) {\n' + text + '\nreturn ' + name + ';\n}');
  return factory;
}

async function invoke(name, fn, ...args) {
  try {
    return await fn(...args);
  } catch (err) {
    try {
      err.message += `\n--- extracted ${name} ---\n` + extractFunction(seriesSource, name).text;
    } catch { /* keep original */ }
    throw err;
  }
}

function src(name) { return extractFunction(seriesSource, name).text; }

/* ------------------------------------------------------------------ *
 * fakes
 * ------------------------------------------------------------------ */

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function toAttr(key) {
  return 'data-' + String(key).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

function makeElement(textContent, data = {}) {
  const attrs = new Map();
  const dataset = new Proxy({}, {
    get(_t, k) {
      if (typeof k !== 'string') return undefined;
      const a = toAttr(k);
      return attrs.has(a) ? attrs.get(a) : undefined;
    },
    set(_t, k, v) { attrs.set(toAttr(k), String(v)); return true; },
    has(_t, k) { return typeof k === 'string' && attrs.has(toAttr(k)); },
    deleteProperty(_t, k) { return typeof k === 'string' ? attrs.delete(toAttr(k)) : true; },
    ownKeys() {
      return [...attrs.keys()]
        .filter((k) => k.startsWith('data-'))
        .map((k) => k.slice(5).replace(/-([a-z])/g, (_m, c) => c.toUpperCase()));
    },
    getOwnPropertyDescriptor(_t, k) {
      if (typeof k !== 'string') return undefined;
      const a = toAttr(k);
      if (!attrs.has(a)) return undefined;
      return { configurable: true, enumerable: true, value: attrs.get(a) };
    },
  });
  const el = {
    disabled: false,
    textContent,
    dataset,
    parent: null,
    setAttribute(n, v) { attrs.set(n, String(v)); },
    getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
    hasAttribute(n) { return attrs.has(n); },
    removeAttribute(n) { attrs.delete(n); },
    toggleAttribute(n, force) {
      const has = attrs.has(n);
      const want = force === undefined ? !has : Boolean(force);
      if (want) attrs.set(n, '');
      else attrs.delete(n);
      return want;
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    focus() {},
    blur() {},
    click() {},
    closest() { return el.parent; },
    matches() { return false; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: {},
  };
  for (const [k, v] of Object.entries(data)) el.dataset[k] = v;
  return el;
}

/* ------------------------------------------------------------------ *
 * environment: real implementation functions extracted from source and
 * compiled against an injected sandbox (no network, no timers)
 * ------------------------------------------------------------------ */

const SEARCH_SPY_NAMES = [
  'ensureLibrarySnapshot', 'loadLibrarySnapshot',
  'runSearch', 'performSearch', 'executeSearch', 'refreshSearch',
  'reSearch', 'searchNow', 'searchSeries',
];
const UI_SPY_NAMES = [
  'setMessage', 'showNotice', 'showDetailError',
  'updateDetailHint', 'updateDetailControls', 'initEpisodeBlock',
];

function createEnv(options = {}) {
  const mode = options.mode || 'success';
  const state = { libraryByTmdbId: new Map() };
  const calls = {};
  const record = (name) => {
    if (!calls[name]) calls[name] = [];
    return (...args) => { calls[name].push(args); };
  };
  const sectionButtons = [];
  const errorEl = makeElement('');
  const cardModels = new WeakMap();
  const detailState = {
    series: { ...SERIES },
    tmdbId: TMDB_ID,
    inLibrary: false,
    docId: null,
  };
  const detailDialog = {
    open: false,
    querySelector: (sel) => (sel === '#series-detail-add' ? env.sandbox?.detailAddButton ?? null : null),
    showModal() { this.open = true; },
    setAttribute() {},
  };
  const fakeSection = {
    querySelectorAll: () => sectionButtons.slice(),
    querySelector: (sel) => sectionButtons[0] ?? null,
  };
  const fakeDocument = {
    querySelectorAll: () => sectionButtons.slice(),
    querySelector: () => errorEl,
    getElementById: () => null,
    createElement: () => makeElement(''),
    activeElement: null,
    body: makeElement(''),
    addEventListener() {},
  };
  const saveDeferred = deferred();
  const env = {
    state, calls, sectionButtons, errorEl, cardModels, detailState, saveDeferred,
    onSave: options.onSave || null,
  };
  function addFromTmdb(payload) {
    if (!calls.addFromTmdb) calls.addFromTmdb = [];
    calls.addFromTmdb.push([payload]);
    if (env.onSave) env.onSave(payload);
    const p = (async () => {
      if (mode === 'reject') throw new Error('save failed');
      if (mode === 'deferred') await saveDeferred.promise;
      const id = payload && (payload.id ?? payload.tmdbId);
      return String(id ?? TMDB_ID);
    })();
    p.catch(() => {});
    return p;
  }
  const sandbox = {
    state,
    dom: { section: fakeSection, messages: { error: errorEl }, detail: { dialog: detailDialog } },
    document: fakeDocument,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    cardModels,
    detailState,
    detailAddPending: false,
    detailAddButton: null,
    ADD_BUTTON_LABEL: LABELS.ADD_BUTTON_LABEL ?? 'Añadir',
    IN_LIBRARY_BUTTON_LABEL: LABELS.IN_LIBRARY_BUTTON_LABEL ?? 'En biblioteca',
    ADDING_BUTTON_LABEL: LABELS.ADDING_BUTTON_LABEL ?? 'Añadiendo…',
    DETAIL_ADD_BUTTON_LABEL: LABELS.DETAIL_ADD_BUTTON_LABEL ?? 'Añadir a biblioteca',
    DETAIL_UNKNOWN_SERIES_MESSAGE: LABELS.DETAIL_UNKNOWN_SERIES_MESSAGE ?? 'serie desconocida',
    addFromTmdb,
    describeRepositoryError: (error) => (error && error.message) || String(error),
  };
  for (const n of SEARCH_SPY_NAMES) sandbox[n] = record(n);
  for (const n of UI_SPY_NAMES) sandbox[n] = record(n);
  for (const n of [
    'addButtonLabel', 'isSeriesInLibrary', 'commitSeriesInLibrary', 'updateAddButton',
    'syncCatalogAddButtons', 'addSeriesToLibrary', 'buildDetailAddPayload',
    'handleAddSeries', 'handleDetailAddSeries',
  ]) {
    sandbox[n] = compile(n)(sandbox);
  }
  env.sandbox = sandbox;
  return env;
}

function noSearchOrSnapshot(env) {
  for (const n of SEARCH_SPY_NAMES) {
    const list = env.calls[n] || [];
    assert.equal(list.length, 0, `${n} must not be called on the success path, got ${list.length}`);
  }
}

function assertErrorSurfaced(env, label) {
  const setMessageCalls = (env.calls.setMessage || []).filter((a) => a[1]);
  const detailErrorCalls = (env.calls.showDetailError || []).filter((a) => a[0]);
  assert.ok(
    setMessageCalls.length > 0 || detailErrorCalls.length > 0,
    `${label}: expected an error message to be shown; setMessage=${JSON.stringify(env.calls.setMessage)} showDetailError=${JSON.stringify(env.calls.showDetailError)}`,
  );
  assert.ok(
    setMessageCalls.every((a) => typeof a[1] === 'string' && a[1].trim() !== ''),
    `${label}: error message must be a non-empty string`,
  );
}

function assertNoLibraryTruth(env, label) {
  const idx = env.state.libraryByTmdbId;
  assert.equal(idx.size, 0, `${label}: libraryByTmdbId must stay empty, size=${idx.size}`);
  assert.equal(env.sandbox.isSeriesInLibrary(String(TMDB_ID)), false, `${label}: truth must not be marked`);
  assert.equal(env.sandbox.isSeriesInLibrary(TMDB_ID), false, `${label}: truth must not be marked (number probe)`);
}

function addCardButton(env) {
  const card = makeElement(null, { seriesRole: 'card' });
  const button = makeElement(env.sandbox.ADD_BUTTON_LABEL, {
    tmdbId: String(TMDB_ID),
    addLabel: env.sandbox.ADD_BUTTON_LABEL,
    series: JSON.stringify(SERIES),
  });
  button.parent = card;
  const model = {
    context: 'catalog',
    title: 'QA Series',
    tmdbId: TMDB_ID,
    raw: { id: TMDB_ID, tmdbId: TMDB_ID, name: 'QA Series' },
  };
  env.cardModels.set(card, model);
  env.sectionButtons.push(button);
  return { button, card, model };
}

function addModalButton(env) {
  const button = makeElement(env.sandbox.DETAIL_ADD_BUTTON_LABEL, {
    tmdbId: String(TMDB_ID),
    addLabel: env.sandbox.DETAIL_ADD_BUTTON_LABEL,
  });
  button.parent = makeElement(null, { seriesRole: 'dialog' });
  env.sectionButtons.push(button);
  env.sandbox.detailAddButton = button;
  return button;
}

/* ------------------------------------------------------------------ *
 * tests
 * ------------------------------------------------------------------ */

test('AC-SAS-01a success releases the captured button (disabled=false, "En biblioteca") with no extra search/snapshot', async () => {
  const hsrc = src('handleAddSeries');
  assert.ok(!/setTimeout|setInterval|requestAnimationFrame/.test(hsrc), 'no timers allowed (NFR-SAS-01)');
  const env = createEnv({ mode: 'success' });
  const { button } = addCardButton(env);
  await invoke('handleAddSeries', env.sandbox.handleAddSeries, button);
  assert.equal(button.disabled, false, `captured button must be re-enabled; src:\n${hsrc}`);
  assert.equal(button.textContent, 'En biblioteca', `captured button must read "En biblioteca"; src:\n${hsrc}`);
  assert.notEqual(button.textContent, env.sandbox.ADDING_BUTTON_LABEL, '"Añadiendo…" must be gone');
  assert.notEqual(button.dataset.busy, 'true', 'data-busy must be released');
  noSearchOrSnapshot(env);
});

test('AC-SAS-01b save rejects: button re-enabled with the label captured pre-await, error shown, "Añidiendo…" gone', async () => {
  const hsrc = src('handleAddSeries');
  const midFlight = {};
  const env = createEnv({
    mode: 'reject',
    onSave: (payload) => {
      // repaint while the save is in flight: only the pre-await capture survives
      assert.ok(payload, 'save must receive the TMDB payload');
      const btn = env.sectionButtons[0];
      midFlight.text = btn.textContent;
      midFlight.disabled = btn.disabled;
      midFlight.busy = btn.getAttribute('data-busy');
      btn.textContent = 'REPINTADO';
      btn.disabled = false;
    },
  });
  const { button } = addCardButton(env);
  await invoke('handleAddSeries', env.sandbox.handleAddSeries, button); // must not throw
  assert.equal(midFlight.text, env.sandbox.ADDING_BUTTON_LABEL, 'precondition: pending state shows "Añadiendo…"');
  assert.equal(midFlight.disabled, true, 'precondition: pending state is disabled');
  assert.equal(midFlight.busy, 'true', 'precondition: data-busy="true" while pending');
  assert.equal(button.textContent, 'Añadir', `the button was repainted mid-flight to "REPINTADO"; src:\n${hsrc}`);
  assert.equal(button.disabled, false, `re-enabled after rejection; src:\n${hsrc}`);
  assert.equal(button.textContent, 'Añadir', `label captured pre-await must be restored (not "REPINTADO"); src:\n${hsrc}`);
  assert.ok(
    !String(button.textContent).includes('Añadiendo') && !String(button.textContent).includes('Añidiendo'),
    `"Añidiendo…" must be gone, got ${JSON.stringify(button.textContent)}`,
  );
  assert.notEqual(button.dataset.busy, 'true', 'data-busy must be released on error');
  assertErrorSurfaced(env, 'AC-SAS-01b');
});

test('AC-SAS-02a state.libraryByTmdbId holds String(series.tmdbId) keys and String lookup is true', async () => {
  const env = createEnv({ mode: 'success' });
  const { button } = addCardButton(env);
  await invoke('handleAddSeries', env.sandbox.handleAddSeries, button);
  const idx = env.state.libraryByTmdbId;
  assert.ok(idx instanceof Map, 'libraryByTmdbId must be the Map index');
  assert.equal(idx.size, 1, `exactly one entry expected, got ${idx.size}`);
  assert.ok(idx.has('98765'), `index must contain the String key "98765", keys=${JSON.stringify([...idx.keys()])}`);
  assert.equal(typeof [...idx.keys()][0], 'string', 'the stored key must be a string');
  assert.ok(!idx.has(TMDB_ID), 'a raw number key must not exist (String(...) keying discipline)');
  assert.ok(idx.get('98765'), 'entry must be retrievable by String key');
  assert.equal(env.sandbox.isSeriesInLibrary('98765'), true, 'String lookup must be true');
  assert.equal(env.sandbox.isSeriesInLibrary(TMDB_ID), true, 'number lookup must be true (defensive String probe)');

  // existing keying discipline, independent of the handlers
  const env2 = createEnv();
  assert.equal(env2.sandbox.commitSeriesInLibrary(4242, { tmdbId: 4242, name: 'Other' }), true);
  assert.ok(env2.state.libraryByTmdbId.has('4242'), 'commit must key by String(...)');
  assert.ok(!env2.state.libraryByTmdbId.has(4242), 'commit must not store a raw number key');
  assert.equal(env2.state.libraryByTmdbId.size, 1);
  assert.equal(env2.sandbox.isSeriesInLibrary(4242), true, 'defensive String-based lookup');
  assert.equal(env2.sandbox.isSeriesInLibrary(null), false, 'defensive: null is never in library');
  assert.equal(env2.sandbox.isSeriesInLibrary(undefined), false, 'defensive: undefined is never in library');
  assert.equal(env2.sandbox.isSeriesInLibrary(''), false, 'defensive: empty key is never in library');
});

test('AC-SAS-02c repeated add does not duplicate', async () => {
  const env = createEnv({ mode: 'success' });
  const first = addCardButton(env);
  const second = addCardButton(env);
  const modal = addModalButton(env);
  await invoke('handleAddSeries', env.sandbox.handleAddSeries, first.button);
  await invoke('handleAddSeries', env.sandbox.handleAddSeries, second.button);
  await invoke('handleDetailAddSeries', env.sandbox.handleDetailAddSeries);
  const idx = env.state.libraryByTmdbId;
  assert.equal(idx.size, 1, `repeated add must not duplicate, size=${idx.size} keys=${JSON.stringify([...idx.keys()])}`);
  assert.deepEqual([...idx.keys()], ['98765'], 'the single key must stay String("98765")');
  assert.ok(idx.get('98765'), 'entry must remain present');
  assert.equal(modal.disabled, false, 'modal button still usable after repeated add');
});

test('AC-SAS-02d success path triggers no ensureLibrarySnapshot/re-search call (source inspection)', () => {
  for (const name of ['handleAddSeries', 'handleDetailAddSeries']) {
    const { body } = extractFunction(seriesSource, name);
    assert.ok(!/ensureLibrarySnapshot/.test(body), `${name} must not call ensureLibrarySnapshot`);
    assert.ok(!/loadLibrarySnapshot/.test(body), `${name} must not load a library snapshot`);
    assert.ok(
      !/(?:run|perform|execute|refresh|re|start|repeat)Search\b|searchNow|searchSeries\s*\(/.test(body),
      `${name} must not re-run the search`,
    );
    assert.ok(!/\bfetch\s*\(/.test(body), `${name} must not fetch (no network / no re-search)`);
  }
});

test('AC-SAS-02d preserves detail-dialog literal call sites `await addFromTmdb(payload);` and `addSeriesToLibrary(payload, title)`', () => {
  const SKIP = new Set(['node_modules', '.git', 'tests', 'openspec', 'dist', 'build', 'coverage', '.next']);
  const files = [];
  const walk = (dir) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && /\.(js|mjs|cjs)$/.test(e.name)) files.push(full);
    }
  };
  walk(ROOT);
  const withAddFromTmdb = files.filter((f) => readFileSync(f, 'utf8').includes('await addFromTmdb(payload);'));
  const withAddSeries = files.filter((f) => readFileSync(f, 'utf8').includes('addSeriesToLibrary(payload, title)'));
  assert.ok(withAddFromTmdb.length > 0, 'literal `await addFromTmdb(payload);` must remain present in sources');
  assert.ok(withAddSeries.length > 0, 'literal `addSeriesToLibrary(payload, title)` must remain present in sources');
});

test('AC-SAS-03a card + modal both read "En biblioteca" in the same tick', async () => {
  const env = createEnv({ mode: 'success' });
  const { button: cardBtn } = addCardButton(env);
  const modalBtn = addModalButton(env);
  await invoke('handleDetailAddSeries', env.sandbox.handleDetailAddSeries);
  assert.equal(modalBtn.textContent, 'En biblioteca', `modal button after add; src:\n${src('handleDetailAddSeries')}`);
  assert.equal(cardBtn.textContent, 'En biblioteca', `card button must sync in the same tick; src:\n${src('syncCatalogAddButtons')}`);
  assert.equal(modalBtn.disabled, false);
  assert.equal(cardBtn.disabled, false);
  assert.notEqual(modalBtn.dataset.busy, 'true');
  noSearchOrSnapshot(env);
});

test('AC-SAS-03b openSeriesDetailDialog calls syncDetailAddButton before showModal (source ordering)', () => {
  const { text } = extractFunction(seriesSource, 'openSeriesDetailDialog');
  const syncIdx = text.indexOf('syncDetailAddButton');
  const showIdx = text.indexOf('showModal');
  assert.ok(syncIdx !== -1, `syncDetailAddButton must appear in openSeriesDetailDialog;\n${text}`);
  assert.ok(showIdx !== -1, `showModal must appear in openSeriesDetailDialog;\n${text}`);
  assert.ok(
    syncIdx < showIdx,
    `syncDetailAddButton (index ${syncIdx}) must be called BEFORE showModal (index ${showIdx});\n${text}`,
  );
});

test('AC-SAS-03c on error the truth is NOT marked', async () => {
  const env = createEnv({ mode: 'reject' });
  const { button } = addCardButton(env);
  await invoke('handleAddSeries', env.sandbox.handleAddSeries, button);
  assertNoLibraryTruth(env, 'AC-SAS-03c (handleAddSeries)');
  assertErrorSurfaced(env, 'AC-SAS-03c (handleAddSeries)');

  const env2 = createEnv({ mode: 'reject' });
  addModalButton(env2);
  await invoke('handleDetailAddSeries', env2.sandbox.handleDetailAddSeries);
  assertNoLibraryTruth(env2, 'AC-SAS-03c (handleDetailAddSeries)');
  assert.equal(env2.detailState.inLibrary, false, 'detail truth must not be marked on error');
  assertErrorSurfaced(env2, 'AC-SAS-03c (handleDetailAddSeries)');
});

test('AC-SAS-03e while data-busy="true" updateAddButton/syncCatalogAddButtons do not release or retitle; only finally restores', async () => {
  const env = createEnv({ mode: 'deferred' });
  const { button, model } = addCardButton(env);
  const pending = invoke('handleAddSeries', env.sandbox.handleAddSeries, button);
  assert.equal(button.disabled, true, `button must be disabled while pending; src:\n${src('handleAddSeries')}`);
  assert.equal(button.dataset.busy, 'true', 'data-busy="true" while pending');
  assert.equal(button.textContent, env.sandbox.ADDING_BUTTON_LABEL, `button reads "Añadiendo…" while pending; src:\n${src('handleAddSeries')}`);

  // concurrent sync paths must leave the busy button alone
  env.sandbox.syncCatalogAddButtons();
  env.sandbox.updateAddButton(button, model, true);
  assert.equal(button.disabled, true, 'syncCatalogAddButtons/updateAddButton must not release a busy button');
  assert.equal(button.textContent, env.sandbox.ADDING_BUTTON_LABEL, 'syncCatalogAddButtons/updateAddButton must not retitle a busy button');
  assert.equal(button.dataset.busy, 'true', 'busy flag must survive concurrent sync');

  env.saveDeferred.resolve();
  await pending;
  assert.equal(button.disabled, false, `only the finally releases the button; src:\n${src('handleAddSeries')}`);
  assert.equal(button.textContent, 'En biblioteca', 'finally restores "En biblioteca" when in truth');
  assert.notEqual(button.dataset.busy, 'true', 'finally clears data-busy');
});
