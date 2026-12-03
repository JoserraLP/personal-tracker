// =============================================================
// Personal Tracker — view of the allowlist administration panel.
//
// Scope (T-L07, REQ-L03, UI-L01…UI-L03, D-L08, ALG-L04, ALG-L08,
// ALG-L09, AC-L01…AC-L05):
//
//   - `initAdminView(actorEmail)`: shows `#admin-users-open` only for
//     the main administrator (decision by email, never by claims —
//     D-L08) and binds the panel handlers.
//   - `openAdminUsersDialog()` / `closeAdminUsersDialog()`: native
//     `<dialog>` with `showModal()` (UI-L03).
//   - `renderAdminUsers(entries)`: renders the allowlist rows plus
//     the synthetic `ADMIN_EMAIL` row (D-L01) with the "—" literals.
//   - `refreshAdminUsers()`: re-reads the collection after every
//     write.
//
// Markup contract (see the header of `css/admin.css`):
//
//   <li class="admin-user" data-allowed-email="user@example.com">
//     <span class="admin-user__email">user@example.com</span>
//     <span class="admin-user__meta">
//       <span class="admin-user__added-by">Añadido por …</span>
//       <span class="admin-user__date">3 de enero de 2026</span>
//     </span>
//     <span class="admin-user__badge">Administrador principal</span>
//     <button class="admin-user__remove" data-admin-remove="…">
//   </li>
//
// The embedded administrator has no document in `allowedUsers`
// (D-L01): his row is injected in memory with the literal text
// `addedBy: "—"` and `addedAt: "—"`. Those literals are painted
// directly and never go through `formatAddedAt()`, which only
// formats real ISO timestamps of real documents.
//
// UI text is Spanish; code and comments are English (REQ-L09).
// =============================================================

import {
  AllowlistRepositoryError,
  addAllowedUser,
  listAllowedUsers,
  removeAllowedUser,
} from "./allowlistRepository.js";

import {
  ADMIN_EMAIL,
  canRemoveAllowedEmail,
  formatAddedAt,
  isAdminEmail,
  isValidEmail,
  normalizeEmail,
} from "./allowlistState.js";

// -------------------------------------------------------------
// DOM references
// -------------------------------------------------------------

/** Button of the top bar that opens the panel (UI-L01). */
const openButton = document.getElementById("admin-users-open");

/** Native modal dialog (UI-L02). */
const dialog = document.getElementById("admin-users-dialog");

/** Dialog title; receives the initial focus. */
const title = document.getElementById("admin-users-title");

/** List of authorized emails. */
const list = document.getElementById("admin-users-list");

/** Form that adds a new authorized email. */
const form = document.getElementById("admin-users-form");

/** Email input of the form. */
const emailInput = document.getElementById("admin-users-email");

/** Submit button of the form. */
const addButton = document.getElementById("admin-users-add");

/** Error box (`role="alert"`) with the Spanish warnings. */
const errorBox = document.getElementById("admin-users-error");

/** Button that closes the dialog. */
const closeButton = document.getElementById("admin-users-close");

/**
 * Confirmation box (`role="status"`) created on demand: the markup of
 * `index.html` is stable (T-L04) and only defines the error box, so
 * the success confirmations need an element of their own.
 * @type {HTMLElement | null}
 */
let statusBox = null;

/**
 * Email of the signed-in administrator. `null` means "no session".
 * @type {string}
 */
let currentActorEmail = "";

/** Handlers are bound once, no matter how many sessions are opened. */
let handlersBound = false;

// -------------------------------------------------------------
// Messages
// -------------------------------------------------------------

/**
 * Show a Spanish warning in the error box.
 * @param {string} message
 * @returns {void}
 */
function showError(message) {
  if (statusBox) {
    statusBox.textContent = "";
    statusBox.hidden = true;
  }
  if (!errorBox) return;
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

/**
 * Clear the error box.
 * @returns {void}
 */
function clearError() {
  if (errorBox) {
    errorBox.textContent = "";
    errorBox.hidden = true;
  }
}

/**
 * Show a Spanish confirmation of a successful write.
 * @param {string} message
 * @returns {void}
 */
function showStatus(message) {
  if (errorBox) {
    errorBox.textContent = "";
    errorBox.hidden = true;
  }
  const box = ensureStatusBox();
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

/**
 * Return the confirmation box, creating it the first time.
 * @returns {HTMLElement | null}
 */
function ensureStatusBox() {
  if (statusBox) return statusBox;
  const box = document.createElement("p");
  box.className = "admin-status";
  box.setAttribute("role", "status");
  box.hidden = true;
  statusBox = box;

  const host = errorBox && errorBox.parentElement ? errorBox.parentElement : dialog;
  if (!host) return box;
  if (errorBox && errorBox.parentElement === host) {
    host.insertBefore(box, errorBox);
  } else {
    host.appendChild(box);
  }
  return box;
}

/**
 * Spanish message for an error of the repository.
 * @param {unknown} error
 * @param {string} fallback Generic Spanish message for network errors.
 * @returns {string}
 */
function toSpanishMessage(error, fallback) {
  if (error instanceof AllowlistRepositoryError && error.message) {
    return error.message;
  }
  return fallback;
}

// -------------------------------------------------------------
// Rows
// -------------------------------------------------------------

/**
 * Build the synthetic row of the main administrator (D-L01). It has
 * no document in `allowedUsers`, no remove button, and its `addedBy`
 * and `addedAt` are the literal "—" (never formatted).
 * @returns {HTMLLIElement}
 */
function createAdminRow() {
  const row = document.createElement("li");
  row.className = "admin-user";
  row.setAttribute("data-allowed-email", ADMIN_EMAIL);
  row.setAttribute("data-admin-primary", "true");

  const email = document.createElement("span");
  email.className = "admin-user__email";
  email.textContent = ADMIN_EMAIL;

  const badge = document.createElement("span");
  badge.className = "admin-user__badge";
  badge.textContent = "Administrador principal";

  const meta = document.createElement("span");
  meta.className = "admin-user__meta";

  const addedBy = document.createElement("span");
  addedBy.className = "admin-user__added-by";
  addedBy.textContent = "Añadido por —";

  const addedAt = document.createElement("span");
  addedAt.className = "admin-user__date";
  addedAt.textContent = "—";

  meta.append(addedBy, document.createElement("br"), addedAt);
  row.append(email, badge, meta);
  return row;
}

/**
 * Build the row of a real allowlist document.
 * @param {{ email: string, addedBy: string, addedAt: string }} entry
 * @returns {HTMLLIElement}
 */
function createUserRow(entry) {
  const email = normalizeEmail(entry.email);
  const row = document.createElement("li");
  row.className = "admin-user";
  row.setAttribute("data-allowed-email", email);

  const emailNode = document.createElement("span");
  emailNode.className = "admin-user__email";
  emailNode.textContent = email;

  const meta = document.createElement("span");
  meta.className = "admin-user__meta";

  const addedBy = document.createElement("span");
  addedBy.className = "admin-user__added-by";
  addedBy.textContent = `Añadido por ${normalizeEmail(entry.addedBy) || "—"}`;

  const addedAt = document.createElement("span");
  addedAt.className = "admin-user__date";
  // Only real documents go through `formatAddedAt()`: the "—"
  // fallback of a failed read-back is painted as is (ALG-L08).
  addedAt.textContent =
    typeof entry.addedAt === "string" && entry.addedAt.trim() !== ""
      ? formatAddedAt(entry.addedAt)
      : "—";

  meta.append(addedBy, document.createElement("br"), addedAt);
  row.append(emailNode, meta);

  // The remove button is only rendered when the guard allows it
  // (ALG-L04); the repository checks it again before writing.
  if (canRemoveAllowedEmail(currentActorEmail, email)) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "admin-user__remove";
    remove.setAttribute("data-admin-remove", email);
    remove.textContent = "Eliminar";
    row.append(remove);
  }

  return row;
}

/**
 * Build the empty state of the list (UI-L03).
 * @returns {HTMLLIElement}
 */
function createEmptyRow() {
  const row = document.createElement("li");
  row.className = "admin-users-list__empty";
  row.textContent = "Todavía no hay usuarios autorizados.";
  return row;
}

// -------------------------------------------------------------
// Public API
// -------------------------------------------------------------

/**
 * Prepare the panel for the signed-in user. The button is shown only
 * for the main administrator: the decision is taken by email, never
 * by claims (D-L08).
 *
 * @param {string | null} actorEmail Email of the signed-in user.
 * @returns {void}
 */
export function initAdminView(actorEmail) {
  currentActorEmail = normalizeEmail(actorEmail);
  const isAdmin = isAdminEmail(actorEmail);

  if (openButton) openButton.hidden = !isAdmin;

  // Every session starts with an empty list: the rows of a previous
  // session must not survive.
  if (list) list.replaceChildren();

  if (!isAdmin) {
    closeAdminUsersDialog();
    return;
  }

  bindHandlers();
}

/**
 * Open the panel as a modal dialog and load the allowlist.
 * @returns {void}
 */
export function openAdminUsersDialog() {
  if (!dialog) return;
  if (typeof dialog.showModal === "function" && !dialog.open) {
    dialog.showModal();
  }
  if (title && typeof title.focus === "function") title.focus();
  void refreshAdminUsers();
}

/**
 * Close the panel.
 * @returns {void}
 */
export function closeAdminUsersDialog() {
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
}

/**
 * Render the allowlist: the synthetic administrator row plus one row
 * per document of the collection.
 *
 * @param {Array<{ email: string, addedBy: string, addedAt: string }>} entries
 * @returns {void}
 */
export function renderAdminUsers(entries) {
  if (!list) return;

  const safeEntries = Array.isArray(entries) ? entries : [];
  const userEntries = safeEntries.filter(
    (entry) =>
      entry &&
      normalizeEmail(entry.email) !== ADMIN_EMAIL &&
      normalizeEmail(entry.email) !== ""
  );

  const rows = [createAdminRow()];
  for (const entry of userEntries) rows.push(createUserRow(entry));

  // The main administrator does not live in the collection (D-L01),
  // but their synthetic row is always painted (AC-L01). The empty
  // state must therefore only appear when the list has no rows at all:
  // the administrator row alone is not "no users" (UI-L03). The CSS
  // `:empty::before` fallback covers a genuinely empty list.
  if (rows.length === 0) rows.push(createEmptyRow());

  list.replaceChildren(...rows);
}

/**
 * Re-read the allowlist and render it. Network errors are shown in
 * Spanish (UI-L03).
 * @returns {Promise<void>}
 */
export async function refreshAdminUsers() {
  if (!list) return;
  try {
    const entries = await listAllowedUsers();
    renderAdminUsers(entries);
  } catch (error) {
    console.error("admin-users: list failed", error);
    showError("No se pudo consultar la lista. Inténtalo de nuevo.");
  }
}

// -------------------------------------------------------------
// Handlers
// -------------------------------------------------------------

/**
 * Bind the panel handlers. They are bound once per page load.
 * @returns {void}
 */
function bindHandlers() {
  if (handlersBound) return;
  handlersBound = true;

  openButton?.addEventListener("click", () => {
    openAdminUsersDialog();
  });

  closeButton?.addEventListener("click", () => {
    closeAdminUsersDialog();
  });

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void handleAdd();
  });

  // The remove buttons are delegated: `data-admin-remove` is a
  // repeatable attribute, not an id (UI-L02).
  list?.addEventListener("click", (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;
    const button = target.closest("[data-admin-remove]");
    if (!button) return;
    const email = button.getAttribute("data-admin-remove");
    if (email) void handleRemove(email);
  });

  dialog?.addEventListener("close", () => {
    clearError();
    if (statusBox) {
      statusBox.textContent = "";
      statusBox.hidden = true;
    }
  });
}

/**
 * Add a new authorized email. Invalid emails never reach Firestore
 * (ALG-L08, AC-L02).
 * @returns {Promise<void>}
 */
async function handleAdd() {
  clearError();

  const normalized = normalizeEmail(emailInput ? emailInput.value : "");
  if (!isValidEmail(normalized)) {
    showError("El correo no tiene un formato válido.");
    return;
  }

  if (!currentActorEmail) {
    showError("La sesión ha caducado. Vuelve a iniciar sesión.");
    return;
  }

  setBusy(true);
  try {
    await addAllowedUser(normalized, currentActorEmail);
    if (emailInput) emailInput.value = "";
    showStatus("Usuario autorizado correctamente.");
    await refreshAdminUsers();
  } catch (error) {
    console.error("admin-users: add failed", error);
    showError(
      toSpanishMessage(error, "No se pudo guardar el usuario. Inténtalo de nuevo.")
    );
  } finally {
    setBusy(false);
  }
}

/**
 * Remove an authorized email after a confirmation.
 * @param {string} email Email of the row to remove.
 * @returns {Promise<void>}
 */
async function handleRemove(email) {
  clearError();

  const normalized = normalizeEmail(email);
  if (!canRemoveAllowedEmail(currentActorEmail, normalized)) {
    showError("No puedes eliminar al administrador principal.");
    return;
  }

  const confirmed =
    typeof window !== "undefined" && typeof window.confirm === "function"
      ? window.confirm(
          `¿Eliminar ${normalized} de la lista de usuarios autorizados?`
        )
      : true;
  if (!confirmed) return;

  setBusy(true);
  try {
    await removeAllowedUser(normalized, currentActorEmail);
    showStatus("Usuario eliminado correctamente.");
    await refreshAdminUsers();
  } catch (error) {
    console.error("admin-users: remove failed", error);
    showError(
      toSpanishMessage(error, "No se pudo eliminar el usuario. Inténtalo de nuevo.")
    );
  } finally {
    setBusy(false);
  }
}

/**
 * Disable the submit button while a write is in flight.
 * @param {boolean} busy
 * @returns {void}
 */
function setBusy(busy) {
  if (addButton) addButton.disabled = busy;
}
