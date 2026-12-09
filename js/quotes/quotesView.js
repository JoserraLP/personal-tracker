// =============================================================
// Vista de la sección «Frases» (T-Q10, partes T-Q10a y T-Q10b).
//
// Orquestador del DOM de `#quotes-section` (UI-Q01..UI-Q10). La
// vista no escribe nunca en Firestore: delega todo en el
// repositorio y consume el estado puro de `quotesState.js`.
//
//   - `quotesState.js` (T-Q03): normalización, orden (`createdAt`
//     descendente), filtro excluyente por origen, búsqueda
//     combinable y contadores pre-filtro (REQ-Q01..REQ-Q07,
//     REQ-Q09, REQ-Q10, ALG-Q01..ALG-Q04).
//   - `quotesRepository.js` (T-Q04): lectura y escritura de
//     `users/{uid}/quotes` (REQ-Q01, REQ-Q02, REQ-Q03, REQ-Q04,
//     REQ-Q07).
//
// Alcance de esta parte (T-Q10a):
//   - UI-Q04: la tarjeta `<article class="quote-card">` con el
//     texto completo, el autor, el badge compacto de origen y la
//     fila de acciones (D-Q01, D-Q02).
//   - UI-Q05: la etiqueta es-ES de cada origen
//     (`SOURCE_TYPE_LABELS`).
//   - UI-Q06: los estados vacíos diferenciados (`#quotes-empty`,
//     `#quotes-filtered-empty`, `#quotes-favorites-empty`).
//   - UI-Q08: el buscador `#quotes-search` y los 8 chips de la
//     barra de filtros con su contador pre-filtro (AC-Q05-1,
//     AC-UIQ8-1).
//   - UI-Q09 / UI-Q10: los contadores pre-filtro no desaparecen al
//     filtrar y el texto del buscador se conserva entre
//     renders (AC-UIQ10-1, NFR-Q05).
//   - AC-REQQ03-1 / AC-REQQ03-2: el borrado pasa siempre por el
//     diálogo de confirmación.
//
// Alcance de T-Q10b (continuación):
//   - UI-Q04 / AC-UIQ4-1: el diálogo de detalle con el texto
//     completo, el autor, el origen, la fecha en es-ES, las
//     acciones por encima de la reflexión y el retorno del foco al
//     elemento que lo abrió.
//   - UI-Q07: el formulario de alta y edición (`#quotes-form`) con
//     los campos del contrato DB-Q01.
//   - REQ-Q01 / REQ-Q02: alta y edición contra el repositorio,
//     con los errores de validación en el aviso `.error` de la
//     sección.
//   - REQ-Q03 / AC-REQQ03-1 / AC-REQQ03-2: el borrado se confirma
//     en `#quotes-confirm` («Cancelar» no borra nunca).
//   - REQ-Q07 / AC-REQQ07-1: el marcador de favorita del detalle
//     refleja el estado real de la cita.
//
// Convenciones: módulo ESM sin build (REQ-C1), identificadores y
// comentarios en inglés, textos visibles en español (es-ES),
// UTF-8 sin BOM, `textContent` siempre (nunca `innerHTML`) y
// patrón `on()`/`disposeScope` de `js/wishlist/wishlistView.js`:
// cada listener registrado se elimina en `unmountSection()`.
// =============================================================

import * as state from "../quotes/quotesState.js";

import {
  listQuotes,
  createQuote,
  updateQuote,
  deleteQuote,
  setQuoteFavorite,
} from "../quotes/quotesRepository.js";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/**
 * @typedef {ReturnType<typeof state.normalizeQuoteDoc>} Quote
 */

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Spanish messages of the section. */
const MESSAGES = Object.freeze({
  loadError: "No se pudieron cargar las frases.",
  favoriteError: "No se pudo actualizar la frase favorita.",
  saveError: "No se pudo guardar la frase.",
  deleteError: "No se pudo eliminar la frase.",
  textRequired: "El texto de la cita es obligatorio.",
  confirmDelete: "¿Eliminar esta frase? Esta acción no se puede deshacer.",
  formTitleEdit: "Editar frase",
  formTitleNew: "Añadir frase",
  detailTitle: "Frase",
  favoriteOn: "Marcar como favorita",
  favoriteOff: "Quitar de favorita",
});

/** Id of the dynamic error notice of the section. */
const ERROR_NODE_ID = "quotes-error";

/** Date and time formatter of the detail dialog (es-ES, D-Q05). */
const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "long",
  timeStyle: "short",
});

/* ------------------------------------------------------------------ */
/* Module state                                                        */
/* ------------------------------------------------------------------ */

/** @type {ReturnType<typeof state.createQuotesState>} */
let quotesState = state.createQuotesState();

/** @type {string|null} Uid of the owner of the loaded quotes. */
let currentUserUid = null;

/** @type {Array<() => void>} Listeners registered by the view. */
let disposers = [];

/** @type {Record<string, HTMLElement|null>} Cached DOM nodes. */
let els = {};

/**
 * @type {HTMLElement|null} Element focused before opening the detail
 * dialog: it receives the focus back when the dialog closes
 * (AC-UIQ4-1).
 */
let detailReturnFocus = null;

/**
 * @type {boolean} When the detail dialog is closed to open another
 * one (edit or delete), the focus must not return to the trigger.
 */
let suppressDetailFocus = false;

/**
 * @type {HTMLElement|null} Notice of the section: it is created
 * dynamically (the skeleton of `index.html` has no error node for
 * this section) and it moves into the open dialog while it is shown.
 */
let errorNode = null;

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

/**
 * @param {string} id
 * @returns {HTMLElement|null}
 */
function byId(id) {
  return document.getElementById(id);
}

/**
 * Empties a container.
 * @param {Node|null} container
 * @returns {void}
 */
function clearNode(container) {
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);
}

/**
 * Registers a DOM listener and remembers how to remove it.
 * @param {EventTarget|null} target
 * @param {string} type
 * @param {EventListener} handler
 * @param {Array<() => void>} [scope]
 * @returns {void}
 */
function on(target, type, handler, scope = disposers) {
  if (!target) return;
  target.addEventListener(type, handler);
  scope.push(() => target.removeEventListener(type, handler));
}

/**
 * Runs and empties a list of cleanups. A failing cleanup never blocks
 * the rest.
 * @param {Array<() => void>|null} scope
 * @returns {void}
 */
function disposeScope(scope) {
  if (!scope) return;
  while (scope.length > 0) {
    const cleanup = scope.pop();
    try {
      cleanup();
    } catch (error) {
      // A failing cleanup never blocks the rest.
    }
  }
}

/**
 * Shows or hides a node.
 * @param {HTMLElement|null} node
 * @param {boolean} hidden
 * @returns {void}
 */
function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = hidden;
}

/* ------------------------------------------------------------------ */
/* Element cache                                                       */
/* ------------------------------------------------------------------ */

/**
 * Caches the nodes of the section. The ids are the stable ones of
 * `index.html`; none of them is renamed here.
 * @returns {void}
 */
function cacheElements() {
  els = {};

  els.root = byId("quotes-section");
  els.heading = byId("quotes-heading");
  els.grid = byId("quotes-grid");
  els.search = /** @type {HTMLInputElement|null} */ (byId("quotes-search"));
  els.filters = byId("quotes-filters");

  // The three empty states (UI-Q06).
  els.empty = byId("quotes-empty");
  els.filteredEmpty = byId("quotes-filtered-empty");
  els.favoritesEmpty = byId("quotes-favorites-empty");

  // Header action: new quote (REQ-Q01).
  els.addButton = byId("quotes-add");

  // Detail dialog (UI-Q04, UI-Q06).
  els.detailDialog = byId("quotes-detail");
  els.detailTitle = byId("quotes-detail-title");
  els.detailClose = byId("quotes-detail-close");
  els.detailText = byId("quotes-detail-text");
  els.detailAuthor = byId("quotes-detail-author");
  els.detailSource = byId("quotes-detail-source");
  els.detailDate = byId("quotes-detail-date");
  els.detailEdit = byId("quotes-detail-edit");
  els.detailFavorite = byId("quotes-detail-favorite");
  els.detailFavoriteLabel = byId("quotes-detail-favorite-label");
  els.detailFavoriteIcon = els.detailFavorite
    ? els.detailFavorite.querySelector("[aria-hidden='true']")
    : null;
  els.detailDelete = byId("quotes-detail-delete");
  els.detailReflection = byId("quotes-detail-reflection");
  els.detailReflectionDetails = els.detailDialog
    ? els.detailDialog.querySelector(".quotes-detail__reflection")
    : null;
  els.detailSummary = els.detailReflectionDetails
    ? els.detailReflectionDetails.querySelector("summary")
    : null;
  els.detailActions = els.detailDialog
    ? els.detailDialog.querySelector(".quotes-detail__actions")
    : null;

  // Form dialog (UI-Q07).
  els.formDialog = byId("quotes-form");
  els.form = byId("quotes-form-form");
  els.formTitle = byId("quotes-form-title");
  els.formText = /** @type {HTMLTextAreaElement|null} */ (
    byId("quotes-form-text")
  );
  els.formAuthor = /** @type {HTMLInputElement|null} */ (
    byId("quotes-form-author")
  );
  els.formSourceType = /** @type {HTMLSelectElement|null} */ (
    byId("quotes-form-source-type")
  );
  els.formSourceTitle = /** @type {HTMLInputElement|null} */ (
    byId("quotes-form-source-title")
  );
  els.formSourceDetail = /** @type {HTMLInputElement|null} */ (
    byId("quotes-form-source-detail")
  );
  els.formReflection = /** @type {HTMLTextAreaElement|null} */ (
    byId("quotes-form-reflection")
  );
  els.formSubmit = byId("quotes-form-submit");
  els.formCancel = byId("quotes-form-cancel");
  els.formActions = els.form ? els.form.querySelector(".quotes-form__actions") : null;

  // Confirmation dialog (REQ-Q03).
  els.confirmDialog = byId("quotes-confirm");
  els.confirmMessage = byId("quotes-confirm-message");
  els.confirmDelete = byId("quotes-confirm-delete");
  els.confirmCancel = byId("quotes-confirm-cancel");
}

/**
 * Returns the error notice of the section, creating it the first
 * time (the skeleton of `index.html` has no error node for this
 * section).
 * @returns {HTMLElement|null}
 */
function ensureErrorNode() {
  if (errorNode && errorNode.isConnected) {
    els.error = errorNode;
    return errorNode;
  }

  const section = els.root;
  if (!section) return null;

  const node = document.createElement("p");
  node.id = ERROR_NODE_ID;
  node.className = "error";
  node.setAttribute("role", "alert");
  node.hidden = true;

  const header = section.querySelector(".quotes-section__header");
  if (header && header.parentNode === section) {
    section.insertBefore(node, header.nextSibling);
  } else {
    section.insertBefore(node, section.firstChild);
  }

  errorNode = node;
  els.error = node;
  return node;
}

/**
 * Moves the error notice to the open dialog, so the message is never
 * hidden behind the modal backdrop. There is always a single notice
 * in the DOM (the one created dynamically by the view).
 * @returns {void}
 */
function syncErrorNodePlacement() {
  const node = errorNode;
  if (!node) return;

  const dialog = [els.formDialog, els.confirmDialog, els.detailDialog].find(
    (candidate) => candidate && candidate.open
  );

  if (dialog) {
    if (node.parentNode !== dialog) dialog.appendChild(node);
    return;
  }

  const section = els.root;
  if (!section) return;
  if (node.parentNode === section) return;

  const header = section.querySelector(".quotes-section__header");
  if (header && header.parentNode === section) {
    section.insertBefore(node, header.nextSibling);
    return;
  }
  section.insertBefore(node, section.firstChild);
}

/**
 * Shows an error message in the notice of the section (or in the
 * open dialog, which is where the user is looking).
 * @param {string} message
 * @returns {void}
 */
function showError(message) {
  const node = ensureErrorNode();
  if (!node) return;
  const text = typeof message === "string" ? message : "";
  node.textContent = text;
  node.hidden = text === "";
  syncErrorNodePlacement();
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

/**
 * Loads the quotes of the user into the state.
 *
 * The read is tolerant: every document goes through
 * `normalizeQuoteDoc`, so a malformed field never blocks the list.
 * A failure leaves the section empty and shows the Spanish message
 * of `MESSAGES.loadError` (REQ-Q04, AC-REQQ04-1).
 * @returns {Promise<void>}
 */
async function loadQuotes() {
  quotesState = state.setQuotesLoading(quotesState, true);
  quotesState = state.setQuotesError(quotesState, null);
  showError("");

  try {
    const loaded = await listQuotes(currentUserUid ?? "");
    const list = Array.isArray(loaded) ? loaded : [];
    quotesState = state.setQuotes(
      quotesState,
      list.map((raw) => state.normalizeQuoteDoc(raw))
    );
  } catch (error) {
    quotesState = state.setQuotes(quotesState, []);
    quotesState = state.setQuotesError(quotesState, MESSAGES.loadError);
    showError(MESSAGES.loadError);
  } finally {
    quotesState = state.setQuotesLoading(quotesState, false);
  }

  renderFilters();
  renderGrid();
}

/* ------------------------------------------------------------------ */
/* Filters (UI-Q08, UI-Q10, AC-Q05-1, AC-UIQ8-1, AC-UIQ10-1)         */
/* ------------------------------------------------------------------ */

/**
 * `true` when two filters are the same one.
 * @param {unknown} first
 * @param {unknown} second
 * @returns {boolean}
 */
function isSameFilter(first, second) {
  if (!first || !second) return false;
  const a = /** @type {{kind?: string, value?: string}} */ (first);
  const b = /** @type {{kind?: string, value?: string}} */ (second);
  if (a.kind !== b.kind) return false;
  if (a.kind === "sourceType") return a.value === b.value;
  return true;
}

/**
 * Option of the filter bar whose id matches a chip.
 * @param {string} id
 * @returns {Readonly<{id: string, label: string, filter: object}>|null}
 */
function findFilterOption(id) {
  const options = state.QUOTE_FILTER_OPTIONS;
  for (const option of options) {
    if (option.id === id) return option;
  }
  return null;
}

/**
 * Chips of the static filter bar.
 * @returns {HTMLElement[]}
 */
function filterChips() {
  const root = els.filters || els.root;
  if (!root) return [];
  return Array.from(root.querySelectorAll("[data-quote-filter]"));
}

/**
 * Writes the visible label of a chip without touching its counter
 * (the counter is a separate node).
 * @param {HTMLElement} chip
 * @param {string} label
 * @returns {void}
 */
function setChipLabel(chip, label) {
  const count = chip.querySelector(".quotes-filter__count");

  for (const node of Array.from(chip.childNodes)) {
    if (node.nodeType === 3) chip.removeChild(node);
  }

  const text = document.createTextNode(`${label} `);
  if (count) {
    chip.insertBefore(text, count);
    return;
  }
  chip.appendChild(text);
}

/**
 * Replaces the content of the counter of a chip (never appends a
 * second one).
 * @param {HTMLElement} chip
 * @param {number} count
 * @returns {void}
 */
function setChipCount(chip, count) {
  let node = chip.querySelector(".quotes-filter__count");
  if (!node) {
    node = document.createElement("span");
    node.className = "quotes-filter__count";
    chip.appendChild(node);
  }
  node.textContent = String(count);
}

/**
 * Paints the 8 chips of the static filter bar: the label comes from
 * `QUOTE_FILTER_OPTIONS` and the counter from `computeQuotesCounts`
 * over the **whole** list (pre-filtro), so the options never
 * disappear while filtering (UI-Q08, UI-Q10, AC-Q05-1,
 * AC-UIQ10-1).
 * @returns {void}
 */
function renderFilters() {
  const counts = state.computeQuotesCounts(quotesState.quotes);

  for (const chip of filterChips()) {
    const id = chip.getAttribute("data-quote-filter") ?? "";
    const option = findFilterOption(id);
    if (!option) continue;

    setChipLabel(chip, option.label);
    setChipCount(chip, counts[id] ?? 0);
  }

  updateActiveChip();
}

/**
 * Marks the chip of the active filter (the counters do not change
 * when the filter changes).
 * @returns {void}
 */
function updateActiveChip() {
  for (const chip of filterChips()) {
    const id = chip.getAttribute("data-quote-filter") ?? "";
    const option = findFilterOption(id);
    const active = option ? isSameFilter(option.filter, quotesState.filter) : false;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", active ? "true" : "false");
  }
}

/**
 * Wires the filter bar (UI-Q08). A single delegated listener keeps
 * the 8 chips in sync and is removed on unmount.
 * @returns {void}
 */
function wireFilters() {
  if (!els.filters) return;

  on(els.filters, "click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const chip = target.closest("[data-quote-filter]");
    if (!chip || !els.filters || !els.filters.contains(chip)) return;

    const id = chip.getAttribute("data-quote-filter") ?? "";
    const option = findFilterOption(id);
    if (!option) return;

    quotesState = state.setQuotesFilter(quotesState, option.filter);
    renderGrid();
    updateActiveChip();
  });
}

/* ------------------------------------------------------------------ */
/* Grid (UI-Q02, UI-Q04, UI-Q05, UI-Q06, D-Q01, D-Q02)                */
/* ------------------------------------------------------------------ */

/**
 * Visible label of the origin of a quote (UI-Q05).
 * @param {Quote} quote
 * @returns {string}
 */
function sourceTypeLabel(quote) {
  const labels = state.SOURCE_TYPE_LABELS;
  return labels[quote.sourceType] ?? labels.other;
}

/**
 * Compact badge of the origin (D-Q02): `"{Etiqueta} · {sourceTitle}"`
 * plus `" · {sourceDetail}"` when the detail exists. Without a title
 * the badge carries only the label.
 * @param {Quote} quote
 * @returns {string}
 */
function buildBadgeText(quote) {
  const parts = [sourceTypeLabel(quote)];

  if (quote.sourceTitle) parts.push(quote.sourceTitle);
  if (quote.sourceDetail) parts.push(quote.sourceDetail);

  return parts.join(" · ");
}

/**
 * Finds a quote of the in-memory list by its id.
 * @param {string|null} quoteId
 * @returns {Quote|null}
 */
function findQuote(quoteId) {
  if (typeof quoteId !== "string" || quoteId === "") return null;
  return quotesState.quotes.find((quote) => quote.id === quoteId) ?? null;
}

/**
 * Creates the card of a quote (UI-Q04, D-Q01, D-Q02).
 *
 * The text is rendered complete: the truncation to 4 lines is a
 * matter of the stylesheet (`.quote-card__text`), never of the DOM.
 * Every field is written with `textContent`.
 * @param {Quote} quote
 * @returns {HTMLElement}
 */
function createQuoteCard(quote) {
  const card = document.createElement("article");
  card.className = "quote-card";
  card.dataset.id = quote.id;

  // Favorite shortcut (REQ-Q07).
  const favorite = document.createElement("button");
  favorite.type = "button";
  favorite.className = "quotes-card-favorite quote-card__action";
  favorite.textContent = quote.favorite === true ? "★" : "☆";
  favorite.setAttribute(
    "aria-label",
    quote.favorite === true ? "Quitar de favorita" : "Marcar como favorita"
  );
  favorite.setAttribute("aria-pressed", quote.favorite === true ? "true" : "false");
  favorite.addEventListener("click", (event) => {
    event.stopPropagation();
    void toggleFavorite(quote);
  });
  card.appendChild(favorite);

  // Complete text of the quote (D-Q01).
  const text = document.createElement("div");
  text.className = "quote-card__text";
  text.textContent = quote.text ?? "";
  card.appendChild(text);

  // Author (optional).
  if (quote.author) {
    const author = document.createElement("div");
    author.className = "quote-card__author";
    author.textContent = quote.author;
    card.appendChild(author);
  }

  // Compact badge of the origin (D-Q02).
  const badge = document.createElement("span");
  badge.className = "quote-card__badge";
  badge.textContent = buildBadgeText(quote);
  card.appendChild(badge);

  // Actions of the card.
  const actions = document.createElement("div");
  actions.className = "quote-card__actions";

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "quote-card__action";
  edit.textContent = "Editar";
  edit.setAttribute("aria-label", "Editar la frase");
  edit.addEventListener("click", (event) => {
    event.stopPropagation();
    handleEditQuote(quote);
  });
  actions.appendChild(edit);

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "quote-card__action quote-card__action--danger";
  remove.textContent = "Eliminar";
  remove.setAttribute("aria-label", "Eliminar la frase");
  remove.addEventListener("click", (event) => {
    event.stopPropagation();
    handleDeleteQuote(quote);
  });
  actions.appendChild(remove);

  card.appendChild(actions);

  // The card opens the detail of the quote (UI-Q04).
  card.addEventListener("click", () => {
    openQuoteDetail(quote);
  });

  return card;
}

/**
 * Shows exactly one of the three empty states (UI-Q06, REQ-Q09).
 *
 * - `#quotes-empty`: the user has no quotes at all.
 * - `#quotes-favorites-empty`: the «Favoritas» filter is active and
 *   there is no favorite.
 * - `#quotes-filtered-empty`: the filter or the search leaves no
 *   quote.
 * @param {HTMLElement|null} visible
 * @returns {void}
 */
function showEmptyState(visible) {
  setHidden(els.empty, visible !== els.empty);
  setHidden(els.filteredEmpty, visible !== els.filteredEmpty);
  setHidden(els.favoritesEmpty, visible !== els.favoritesEmpty);
}

/**
 * `true` when the «Favoritas» filter is the active one.
 * @returns {boolean}
 */
function isFavoritesFilter() {
  return quotesState.filter.kind === "favorites";
}

/**
 * Paints the grid of quotes and the empty state (UI-Q02, UI-Q06).
 *
 * The list comes from `getVisibleQuotes` (orden → filtro →
 * búsqueda). With no quotes at all the section shows
 * `#quotes-empty`; with the «Favoritas» filter and no favorite it
 * shows `#quotes-favorites-empty`; with quotes but none visible it
 * shows `#quotes-filtered-empty`.
 * @returns {void}
 */
function renderGrid() {
  const visible = state.getVisibleQuotes(quotesState);
  const total = quotesState.quotes.length;

  if (visible.length === 0) {
    if (isFavoritesFilter()) {
      showEmptyState(els.favoritesEmpty);
    } else if (total === 0) {
      showEmptyState(els.empty);
    } else {
      showEmptyState(els.filteredEmpty);
    }
    clearNode(els.grid);
    return;
  }

  showEmptyState(null);
  clearNode(els.grid);
  if (!els.grid) return;

  for (const quote of visible) {
    els.grid.appendChild(createQuoteCard(quote));
  }
}

/* ------------------------------------------------------------------ */
/* Search (UI-Q08, AC-UIQ8-1)                                         */
/* ------------------------------------------------------------------ */

/**
 * Wires the search box (UI-Q08).
 *
 * The value of the input is never rewritten by a render, so the text
 * written by the user survives every repaint (AC-UIQ8-1).
 * @returns {void}
 */
function wireSearch() {
  if (!els.search) return;

  on(els.search, "input", () => {
    quotesState = state.setQuotesSearchText(
      quotesState,
      els.search ? els.search.value : ""
    );
    renderGrid();
  });
}

/* ------------------------------------------------------------------ */
/* Dialog helpers                                                      */
/* ------------------------------------------------------------------ */

/**
 * Opens a native `<dialog>` in modal mode.
 * @param {HTMLDialogElement|null} dialog
 * @returns {void}
 */
function openDialog(dialog) {
  if (!dialog) return;
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") {
    dialog.showModal();
    return;
  }
  dialog.setAttribute("open", "");
}

/**
 * Closes a native `<dialog>`.
 * @param {HTMLDialogElement|null} dialog
 * @returns {void}
 */
function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === "function") {
    if (dialog.open) dialog.close();
    return;
  }
  dialog.removeAttribute("open");
}

/**
 * Reads the value of a form control.
 * @param {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} control
 * @returns {string}
 */
function controlValue(control) {
  if (!control) return "";
  return String(control.value ?? "");
}

/**
 * Trimmed string of a value, or "" when it is missing.
 * @param {unknown} value
 * @returns {string}
 */
function trimmedText(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

/**
 * Writes a text without touching the visibility of the node.
 * @param {HTMLElement|null} node
 * @param {string} text
 * @returns {void}
 */
function setText(node, text) {
  if (!node) return;
  node.textContent = typeof text === "string" ? text : "";
}

/**
 * Spanish message of an error, with a fallback when the error does
 * not carry one.
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
function errorMessage(error, fallback) {
  if (error && typeof error.message === "string" && error.message.trim() !== "") {
    return error.message;
  }
  return fallback;
}

/**
 * Formats the creation date of a quote in `es-ES` (UI-Q06, D-Q05).
 * @param {unknown} value
 * @returns {string}
 */
function formatQuoteDate(value) {
  if (!(value instanceof Date)) return "";
  if (Number.isNaN(value.getTime())) return "";
  return DATE_TIME_FORMATTER.format(value);
}

/* ------------------------------------------------------------------ */
/* Favorite shortcut (REQ-Q07, AC-REQQ07-1)                            */
/* ------------------------------------------------------------------ */

/**
 * Applies a new favorite flag to the in-memory list, repaints the
 * counters and the grid, and updates the icon of the detail dialog
 * (AC-REQQ07-1).
 * @param {string} quoteId
 * @param {boolean} favorite
 * @returns {void}
 */
function applyFavorite(quoteId, favorite) {
  const updated = quotesState.quotes.map((quote) =>
    quote.id === quoteId ? { ...quote, favorite } : quote
  );

  quotesState = state.setQuotes(quotesState, updated);
  renderFilters();
  renderGrid();

  if (quotesState.detailQuoteId === quoteId) {
    updateDetailFavorite(favorite);
  }
}

/**
 * Toggles the favorite flag of a quote against the repository
 * (REQ-Q07).
 * @param {Quote} quote
 * @returns {Promise<void>}
 */
async function toggleFavorite(quote) {
  try {
    const next = quote.favorite !== true;
    await setQuoteFavorite(currentUserUid ?? "", quote.id, next);
    applyFavorite(quote.id, next);
  } catch (error) {
    showError(errorMessage(error, MESSAGES.favoriteError));
  }
}

/* ------------------------------------------------------------------ */
/* Detail dialog (UI-Q04, UI-Q06, AC-UIQ4-1)                          */
/* ------------------------------------------------------------------ */

/**
 * Prepares the static markup of the detail dialog: the actions come
 * before the reflection, the reflection is collapsed and its summary
 * is the accessible label of the block (UI-Q06, D-Q03).
 * @returns {void}
 */
function prepareDetailDialog() {
  if (els.detailActions) {
    for (const button of Array.from(els.detailActions.querySelectorAll("button"))) {
      button.classList.add("quote-card__action");
    }
  }

  if (els.detailReflectionDetails) {
    // The reflection never arrives expanded (D-Q03).
    els.detailReflectionDetails.removeAttribute("open");
  }

  if (els.detailSummary) {
    setText(els.detailSummary, "Mi reflexión");
  }

  // The actions are always above the reflection (AC-UIQ6-2).
  const details = els.detailReflectionDetails;
  const actions = els.detailActions;
  if (details && actions && details.parentNode === actions.parentNode) {
    if (details.previousElementSibling !== actions) {
      actions.parentNode.insertBefore(actions, details);
    }
  }
}

/**
 * Updates the favorite button of the detail dialog (AC-REQQ07-1).
 * @param {boolean} favorite
 * @returns {void}
 */
function updateDetailFavorite(favorite) {
  const isFavorite = favorite === true;

  if (els.detailFavoriteIcon) {
    setText(els.detailFavoriteIcon, isFavorite ? "★" : "☆");
  }
  setText(
    els.detailFavoriteLabel,
    isFavorite ? MESSAGES.favoriteOff : MESSAGES.favoriteOn
  );

  if (els.detailFavorite) {
    els.detailFavorite.setAttribute("aria-pressed", isFavorite ? "true" : "false");
    els.detailFavorite.setAttribute(
      "aria-label",
      isFavorite ? MESSAGES.favoriteOff : MESSAGES.favoriteOn
    );
  }
}

/**
 * Opens the detail of a quote (UI-Q04, UI-Q06).
 *
 * The element focused before the call receives the focus back when
 * the dialog closes (AC-UIQ4-1).
 * @param {Quote} quote
 * @returns {void}
 */
function openQuoteDetail(quote) {
  quotesState = state.openQuotesDetail(quotesState, quote.id);

  setText(els.detailTitle, MESSAGES.detailTitle);
  setText(els.detailText, quote.text ?? "");
  setText(els.detailAuthor, quote.author ?? "");
  setText(els.detailSource, buildBadgeText(quote));
  setText(els.detailDate, formatQuoteDate(quote.createdAt));
  setText(els.detailReflection, quote.reflection ?? "");
  updateDetailFavorite(quote.favorite === true);

  const active = document.activeElement;
  detailReturnFocus = active instanceof HTMLElement ? active : null;

  openDialog(els.detailDialog);

  if (els.detailTitle && typeof els.detailTitle.focus === "function") {
    els.detailTitle.focus();
  }
}

/**
 * Closes the detail dialog and clears its state (AC-REQQ03-2).
 * @returns {void}
 */
function closeQuoteDetail() {
  quotesState = state.closeQuotesDialog(quotesState, "#quotes-detail");
  closeDialog(els.detailDialog);
}

/**
 * Restores the focus to the element that opened the detail dialog
 * (AC-UIQ4-1).
 * @returns {void}
 */
function restoreDetailFocus() {
  const target = detailReturnFocus;
  detailReturnFocus = null;
  if (suppressDetailFocus) {
    suppressDetailFocus = false;
    return;
  }
  if (!target) return;
  if (!target.isConnected) return;
  if (typeof target.focus === "function") target.focus();
}

/* ------------------------------------------------------------------ */
/* Form dialog (UI-Q07, REQ-Q01, REQ-Q02)                             */
/* ------------------------------------------------------------------ */

/**
 * Opens the form for a new quote (`quote` is null) or for an
 * existing one (UI-Q07, REQ-Q01, REQ-Q02).
 * @param {Quote|null} quote
 * @returns {void}
 */
function openQuoteForm(quote) {
  const editingId = quote ? quote.id : null;
  quotesState = state.openQuotesForm(quotesState, editingId);

  setText(els.formTitle, quote ? MESSAGES.formTitleEdit : MESSAGES.formTitleNew);

  if (els.formText) els.formText.value = quote ? quote.text : "";
  if (els.formAuthor) els.formAuthor.value = quote?.author ?? "";
  if (els.formSourceType) els.formSourceType.value = quote ? quote.sourceType : "other";
  if (els.formSourceTitle) els.formSourceTitle.value = quote?.sourceTitle ?? "";
  if (els.formSourceDetail) els.formSourceDetail.value = quote?.sourceDetail ?? "";
  if (els.formReflection) els.formReflection.value = quote?.reflection ?? "";

  showError("");

  openDialog(els.formDialog);

  if (els.formTitle && typeof els.formTitle.focus === "function") {
    els.formTitle.focus();
  }
}

/**
 * Reads the fields of the form (DB-Q01, UI-Q07).
 * @returns {{
 *   text: string,
 *   author: string,
 *   sourceType: string,
 *   sourceTitle: string,
 *   sourceDetail: string,
 *   reflection: string
 * }}
 */
function readQuoteForm() {
  return {
    text: trimmedText(controlValue(els.formText)),
    author: trimmedText(controlValue(els.formAuthor)),
    sourceType: controlValue(els.formSourceType) || "other",
    sourceTitle: trimmedText(controlValue(els.formSourceTitle)),
    sourceDetail: trimmedText(controlValue(els.formSourceDetail)),
    reflection: trimmedText(controlValue(els.formReflection)),
  };
}

/**
 * Saves the form: create or update against the repository
 * (REQ-Q01, REQ-Q02, AC-REQQ01-1).
 *
 * The optional fields are trimmed and an empty one becomes an absent
 * field (DB-Q01). The dialog closes and the list is refreshed when
 * the write succeeds; a failure keeps the dialog open and shows the
 * Spanish message in the notice of the section.
 * @param {Event} [event]
 * @returns {Promise<void>}
 */
async function handleQuoteFormSubmit(event) {
  if (event) event.preventDefault();

  const values = readQuoteForm();
  if (values.text === "") {
    showError(MESSAGES.textRequired);
    return;
  }

  const editingId = quotesState.editingQuoteId;

  /** @type {Record<string, unknown>} */
  const draft = {
    text: values.text,
    sourceType: values.sourceType,
  };
  if (values.author !== "") draft.author = values.author;
  if (values.sourceTitle !== "") draft.sourceTitle = values.sourceTitle;
  if (values.sourceDetail !== "") draft.sourceDetail = values.sourceDetail;
  if (values.reflection !== "") draft.reflection = values.reflection;

  try {
    if (editingId) {
      // An empty optional field is sent as "": the repository drops it
      // from the stored document (DB-Q01).
      await updateQuote(currentUserUid ?? "", editingId, {
        text: values.text,
        author: values.author,
        sourceType: values.sourceType,
        sourceTitle: values.sourceTitle,
        sourceDetail: values.sourceDetail,
        reflection: values.reflection,
      });
    } else {
      await createQuote(currentUserUid ?? "", { ...draft, favorite: false });
    }

    closeDialog(els.formDialog);
    quotesState = state.closeQuotesForm(quotesState);
    showError("");
    await loadQuotes();
  } catch (error) {
    showError(errorMessage(error, MESSAGES.saveError));
  }
}

/**
 * Closes the form without writing and clears its state
 * (AC-REQQ03-2).
 * @returns {void}
 */
function closeQuoteForm() {
  quotesState = state.closeQuotesForm(quotesState);
  closeDialog(els.formDialog);
}

/* ------------------------------------------------------------------ */
/* Confirmation dialog (REQ-Q03, AC-REQQ03-1, AC-REQQ03-2)            */
/* ------------------------------------------------------------------ */

/**
 * Opens the confirmation dialog of a deletion (REQ-Q03,
 * AC-REQQ03-1).
 * @param {Quote} quote
 * @returns {void}
 */
function openDeleteConfirm(quote) {
  quotesState = state.requestQuoteDelete(quotesState, quote.id);
  setText(els.confirmMessage, MESSAGES.confirmDelete);
  openDialog(els.confirmDialog);
}

/**
 * Deletes the pending quote and refreshes the section (REQ-Q03).
 * @returns {Promise<void>}
 */
async function handleConfirmDelete() {
  const quoteId = quotesState.pendingDeleteQuoteId;
  if (!quoteId) {
    closeDialog(els.confirmDialog);
    return;
  }

  try {
    await deleteQuote(currentUserUid ?? "", quoteId);
    closeDialog(els.confirmDialog);
    quotesState = state.closeQuotesConfirm(quotesState);
    showError("");
    await loadQuotes();
  } catch (error) {
    showError(errorMessage(error, MESSAGES.deleteError));
  }
}

/**
 * Closes the confirmation dialog without deleting anything
 * (AC-REQQ03-1).
 * @returns {void}
 */
function closeDeleteConfirm() {
  quotesState = state.closeQuotesConfirm(quotesState);
  closeDialog(els.confirmDialog);
}

/* ------------------------------------------------------------------ */
/* Card actions                                                        */
/* ------------------------------------------------------------------ */

/**
 * Opens the form with the quote loaded for editing (REQ-Q02).
 * @param {Quote} quote
 * @returns {void}
 */
function handleEditQuote(quote) {
  openQuoteForm(quote);
}

/**
 * Opens the confirmation dialog of the quote (REQ-Q03,
 * AC-REQQ03-1).
 * @param {Quote} quote
 * @returns {void}
 */
function handleDeleteQuote(quote) {
  openDeleteConfirm(quote);
}

/* ------------------------------------------------------------------ */
/* Wiring of the dialogs (UI-Q04, UI-Q06, UI-Q07, REQ-Q03)             */
/* ------------------------------------------------------------------ */

/**
 * Wires the detail dialog (UI-Q04, AC-UIQ4-1).
 *
 * The dialog closes with its close button, with a click on the
 * backdrop (the click lands on the `<dialog>` itself) and with
 * `Escape` (the native `cancel` event). In the three cases the
 * focus returns to the element that opened it.
 * @returns {void}
 */
function wireDetailDialog() {
  prepareDetailDialog();

  if (els.detailClose) {
    on(els.detailClose, "click", () => closeQuoteDetail());
  }

  if (els.detailDialog) {
    on(els.detailDialog, "click", (event) => {
      // A click on the backdrop lands on the dialog itself.
      if (event.target !== els.detailDialog) return;
      closeQuoteDetail();
    });

    on(els.detailDialog, "close", () => {
      quotesState = state.closeQuotesDialog(quotesState, "#quotes-detail");
      restoreDetailFocus();
    });

    on(els.detailDialog, "cancel", (event) => {
      if (event instanceof Event) event.preventDefault();
      closeQuoteDetail();
    });
  }

  if (els.detailEdit) {
    on(els.detailEdit, "click", () => {
      const quote = findQuote(quotesState.detailQuoteId);
      if (!quote) return;
      // The focus belongs to the form that opens next.
      suppressDetailFocus = true;
      closeQuoteDetail();
      openQuoteForm(quote);
    });
  }

  if (els.detailFavorite) {
    on(els.detailFavorite, "click", () => {
      const quote = findQuote(quotesState.detailQuoteId);
      if (!quote) return;
      void toggleFavorite(quote);
    });
  }

  if (els.detailDelete) {
    on(els.detailDelete, "click", () => {
      const quote = findQuote(quotesState.detailQuoteId);
      if (!quote) return;
      // The focus belongs to the confirmation that opens next.
      suppressDetailFocus = true;
      closeQuoteDetail();
      openDeleteConfirm(quote);
    });
  }
}

/**
 * Wires the form dialog (UI-Q07, REQ-Q01, REQ-Q02).
 * @returns {void}
 */
function wireFormDialog() {
  if (els.form) {
    els.form.noValidate = true;
    on(els.form, "submit", (event) => {
      void handleQuoteFormSubmit(event);
    });
  }

  if (els.formCancel) {
    on(els.formCancel, "click", () => closeQuoteForm());
  }

  if (els.formDialog) {
    on(els.formDialog, "close", () => {
      quotesState = state.closeQuotesForm(quotesState);
    });
  }
}

/**
 * Wires the confirmation dialog (REQ-Q03, AC-REQQ03-1).
 * @returns {void}
 */
function wireConfirmDialog() {
  if (els.confirmDelete) {
    on(els.confirmDelete, "click", () => {
      void handleConfirmDelete();
    });
  }

  if (els.confirmCancel) {
    on(els.confirmCancel, "click", () => closeDeleteConfirm());
  }

  if (els.confirmDialog) {
    on(els.confirmDialog, "close", () => {
      quotesState = state.closeQuotesConfirm(quotesState);
    });
  }
}

/**
 * Wires the header action that opens the form for a new quote
 * (REQ-Q01).
 * @returns {void}
 */
function wireAddButton() {
  if (!els.addButton) return;
  on(els.addButton, "click", () => openQuoteForm(null));
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Mounts the quotes view and wires every internal listener.
 *
 * The shell (`js/app.js`) mounts the view when `#quotes-section`
 * becomes visible and unmounts it when it is hidden.
 * @param {string} uid Owner of the quotes collection.
 * @returns {Promise<void>}
 */
export async function mountSection(uid) {
  currentUserUid = typeof uid === "string" && uid !== "" ? uid : null;
  disposers = [];

  cacheElements();
  ensureErrorNode();

  quotesState = state.createQuotesState();
  // The text of the search box survives a remount (AC-UIQ8-1).
  if (els.search) {
    quotesState = state.setQuotesSearchText(quotesState, els.search.value);
  }

  wireSearch();
  wireFilters();
  wireAddButton();
  wireDetailDialog();
  wireFormDialog();
  wireConfirmDialog();
  renderFilters();
  renderGrid();

  await loadQuotes();
}

/**
 * Removes every listener created by `mountSection` and resets the
 * section to its initial state.
 * @returns {Promise<void>}
 */
export async function unmountSection() {
  disposeScope(disposers);
  disposers = [];

  closeDialog(els.formDialog);
  closeDialog(els.confirmDialog);
  closeDialog(els.detailDialog);

  quotesState = state.createQuotesState();
  currentUserUid = null;
  detailReturnFocus = null;

  clearNode(els.grid);
}
