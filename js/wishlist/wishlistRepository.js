// =============================================================
// Wishlist repository — categories (REQ-W01, DB-W01, SEC-W03,
// ALG-W06, ALG-W07, D-W02).
//
// Module rules:
//   - Every path is built from `auth.currentUser.uid`; no public
//     function uses a caller supplied uid (SEC-W03). Without a
//     session a WishlistRepositoryError with code SESSION_EXPIRED is
//     thrown (same pattern as SEC-V03 in vinylsRepository.js).
//   - `users/{uid}/wishlist_categories/{categoryId}` is owner-only,
//     so slug and field validation live here (ALG-W07).
//   - `seedWishlistCategories` is idempotent: it reads the existing
//     categories and creates only the missing DB-W01 system rows
//     with `setDoc(doc(id), …)`. It never updates or deletes an
//     existing document (ALG-W06).
//   - The legacy `cat_juegos` category is renamed to `cat_games` on
//     the first seed run: create `cat_games`, reassign the affected
//     items and delete `cat_juegos`, all in one `writeBatch` (D-W02).
//   - Item documents belong to T-W04; only the `categoryId`
//     reassignment needed by category deletion/rename is touched
//     here.
//   - Dates use the DB-W01 `YYYY-MM-DD` ISO shape.
//   - Comments and identifiers are English; user-facing messages are
//     Spanish (es-ES).
// =============================================================

import {
  auth,
  db,
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
  writeBatch,
} from "../firebase.js";

import { normalizeWishlistItem } from "./wishlistState.js";

// -------------------------------------------------------------
// Model constants (DB-W01, D-W02)
// -------------------------------------------------------------

export const OTHER_CATEGORY_ID = "cat_other";

export const LEGACY_GAMES_CATEGORY_ID = "cat_juegos";

/** English slug accepted by the web category form (ALG-W07). */
export const CATEGORY_SLUG_PATTERN = /^cat_[a-z0-9_]+$/;

const MAX_CATEGORY_ID = 60;
const MAX_CATEGORY_NAME = 60;
const MAX_CATEGORY_COLOR = 32;
const MAX_CATEGORY_ICON = 16;

/** Maximum operations per batch, following the project pattern. */
const MAX_BATCH_OPERATIONS = 400;

// -------------------------------------------------------------
// Item constants (DB-W01, ALG-W02, ALG-W03)
// -------------------------------------------------------------

/** Libraries an item can be imported from or promoted to. */
export const WISHLIST_SOURCE_LIBRARIES = Object.freeze([
  "vinyls",
  "games",
  "books",
]);

const SOURCE_LIBRARY_VALUES = new Set(WISHLIST_SOURCE_LIBRARIES);
const ITEM_STATUS_VALUES = new Set(["pending", "purchased"]);
const ITEM_PRIORITY_VALUES = new Set(["low", "normal", "high"]);

const DEFAULT_CURRENCY = "EUR";
const DEFAULT_PRIORITY = "normal";
const DEFAULT_ITEM_STATUS = "pending";

const MAX_ITEM_ID = 128;
const MAX_ITEM_TITLE = 200;
const MAX_ITEM_DESCRIPTION = 2000;
const MAX_ITEM_URL = 2048;

/** Auto-ID prefix used for imported items committed through a batch. */
let itemIdSequence = 0;

/**
 * DB-W01 system categories in their display order. The `color` values
 * come from the fixed palette and `icon` is an emoji.
 */
export const WISHLIST_SYSTEM_CATEGORIES = Object.freeze(
  [
    {
      id: "cat_clothing",
      nameEs: "Ropa y calzado",
      color: "#4f7cac",
      icon: "👕",
    },
    { id: "cat_motorcycle", nameEs: "Moto", color: "#e07a5f", icon: "🏍️" },
    { id: "cat_travel", nameEs: "Viajes", color: "#3d9be9", icon: "✈️" },
    { id: "cat_tech", nameEs: "Tecnología", color: "#6c5ce7", icon: "💻" },
    { id: "cat_home", nameEs: "Hogar", color: "#8d6e63", icon: "🏠" },
    { id: "cat_other", nameEs: "Otros", color: "#90a4ae", icon: "📦" },
    {
      id: "cat_multimedia",
      nameEs: "Multimedia",
      color: "#e91e63",
      icon: "🎬",
    },
    { id: "cat_vinyls", nameEs: "Vinilos", color: "#f4a261", icon: "💿" },
    { id: "cat_games", nameEs: "Videojuegos", color: "#2a9d8f", icon: "🎮" },
    { id: "cat_books", nameEs: "Libros", color: "#457b9d", icon: "📚" },
  ].map((category) => Object.freeze(category))
);

const SYSTEM_CATEGORY_BY_ID = new Map(
  WISHLIST_SYSTEM_CATEGORIES.map((category) => [category.id, category])
);

const SYSTEM_CATEGORY_ORDER = new Map(
  WISHLIST_SYSTEM_CATEGORIES.map((category, index) => [category.id, index])
);

// -------------------------------------------------------------
// Repository error
// -------------------------------------------------------------

/** Stable error type for the UI: session, validation and missing docs. */
export class WishlistRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message ready for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "WishlistRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and paths (SEC-W03)
// -------------------------------------------------------------

/**
 * Returns the authenticated uid. There is no `uid` parameter: the only
 * valid source is `auth.currentUser` (SEC-W03, SEC-V03).
 *
 * @returns {string}
 * @throws {WishlistRepositoryError} SESSION_EXPIRED without a session.
 */
function requireSession() {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new WishlistRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return user.uid;
}

/** @param {string} uid */
function categoriesCollectionRef(uid) {
  return collection(db, "users", uid, "wishlist_categories");
}

/**
 * @param {string} uid
 * @param {string} categoryId
 */
function categoryRef(uid, categoryId) {
  return doc(db, "users", uid, "wishlist_categories", categoryId);
}

/** @param {string} uid */
function itemsCollectionRef(uid) {
  return collection(db, "users", uid, "wishlist_items");
}

/**
 * @param {string} uid
 * @param {string} itemId
 */
function itemRef(uid, itemId) {
  return doc(db, "users", uid, "wishlist_items", itemId);
}

/**
 * Reference to the real library document used by the promotion (D-W03).
 *
 * @param {string} uid
 * @param {"vinyls"|"games"|"books"} library
 * @param {string} sourceId
 */
function libraryRef(uid, library, sourceId) {
  return doc(db, "users", uid, library, sourceId);
}

/**
 * ID for imported items. `writeBatch` cannot rely on `addDoc`, so the
 * path is built explicitly with a collision-resistant local ID.
 *
 * @returns {string}
 */
function generateItemId() {
  itemIdSequence += 1;
  const random = Math.random().toString(36).slice(2, 10);
  return `wl_${Date.now().toString(36)}_${itemIdSequence}_${random}`;
}

// -------------------------------------------------------------
// Generic helpers
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value, message) {
  if (!isPlainObject(value)) {
    throw new WishlistRepositoryError("VALIDATION", message);
  }
  return value;
}

function optionalText(value, maxLength, message) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new WishlistRepositoryError("VALIDATION", message);
  }
  const text = value.trim();
  if (text === "") return "";
  if (text.length > maxLength) {
    throw new WishlistRepositoryError("VALIDATION", message);
  }
  return text;
}

function requireCategoryName(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El nombre de la categoría es obligatorio."
    );
  }
  const name = value.trim();
  if (name.length > MAX_CATEGORY_NAME) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      `El nombre no puede superar los ${MAX_CATEGORY_NAME} caracteres.`
    );
  }
  return name;
}

/**
 * Strict slug validation for `upsertWishlistCategory` (ALG-W07):
 * English, lowercase, no accents or spaces.
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireCategorySlug(value) {
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El identificador debe empezar por «cat_» y usar minúsculas, números o guiones bajos."
    );
  }
  const id = value.trim();
  if (id.length > MAX_CATEGORY_ID || !CATEGORY_SLUG_PATTERN.test(id)) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El identificador debe empezar por «cat_» y usar minúsculas, números o guiones bajos."
    );
  }
  return id;
}

/**
 * General category id validation for reads/deletes (the legacy
 * `cat_juegos` must also pass before being migrated).
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireCategoryId(value) {
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El identificador de la categoría no es válido."
    );
  }
  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_CATEGORY_ID) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El identificador de la categoría no es válido."
    );
  }
  return id;
}

function requireNonSystemCategory(id) {
  if (SYSTEM_CATEGORY_BY_ID.has(id)) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "Ese identificador pertenece a una categoría del sistema."
    );
  }
}

function todayLocalDate(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// -------------------------------------------------------------
// Item validation (DB-W01, DB-W03)
// -------------------------------------------------------------

function requireItemId(value) {
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El identificador del deseo no es válido."
    );
  }
  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_ITEM_ID) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El identificador del deseo no es válido."
    );
  }
  return id;
}

function requireItemTitle(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El título del deseo es obligatorio."
    );
  }
  const title = value.trim();
  if (title.length > MAX_ITEM_TITLE) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      `El título no puede superar los ${MAX_ITEM_TITLE} caracteres.`
    );
  }
  return title;
}

/** Optional text: undefined/null/"" become null; trims and validates size. */
function optionalItemText(value, maxLength, message) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new WishlistRepositoryError("VALIDATION", message);
  }
  const text = value.trim();
  if (text === "") return null;
  if (text.length > maxLength) {
    throw new WishlistRepositoryError("VALIDATION", message);
  }
  return text;
}

/** Optional price: finite number >= 0 (accepts a comma decimal string). */
function optionalItemPrice(value) {
  if (value === null || value === undefined) return null;
  let parsed;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && value.trim() !== "") {
    parsed = Number(value.trim().replace(",", "."));
  } else {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El precio debe ser un número mayor o igual que cero."
    );
  }

  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El precio debe ser un número mayor o igual que cero."
    );
  }
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

function normalizeItemCurrency(value) {
  if (value === null || value === undefined) return DEFAULT_CURRENCY;
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "La divisa del deseo no es válida."
    );
  }
  const currency = value.trim().toUpperCase();
  if (currency === "") return DEFAULT_CURRENCY;
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "La divisa del deseo no es válida."
    );
  }
  return currency;
}

function normalizeItemPriority(value) {
  if (value === null || value === undefined) return DEFAULT_PRIORITY;
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "La prioridad del deseo no es válida."
    );
  }
  const priority = value.trim();
  if (!ITEM_PRIORITY_VALUES.has(priority)) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "La prioridad del deseo no es válida."
    );
  }
  return priority;
}

function normalizeItemStatus(value) {
  if (value === null || value === undefined) return DEFAULT_ITEM_STATUS;
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El estado del deseo no es válido."
    );
  }
  const status = value.trim();
  if (!ITEM_STATUS_VALUES.has(status)) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "El estado del deseo no es válido."
    );
  }
  return status;
}

function normalizeItemCategoryId(value) {
  if (value === null || value === undefined) return OTHER_CATEGORY_ID;
  return requireCategoryId(value);
}

function normalizeItemSourceLibrary(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "La biblioteca de origen del deseo no es válida."
    );
  }
  const library = value.trim();
  if (library === "") return null;
  if (!SOURCE_LIBRARY_VALUES.has(library)) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "La biblioteca de origen del deseo no es válida."
    );
  }
  return library;
}

function normalizeItemSourceId(value) {
  return optionalItemText(
    value,
    MAX_ITEM_ID,
    "El identificador de origen del deseo no es válido."
  );
}

function normalizeItemPurchasedAt(value) {
  return optionalItemText(
    value,
    40,
    "La fecha de compra del deseo no es válida."
  );
}

/** Full DB-W01 item document built from user input (defaults applied). */
function buildWishlistItemDoc(input, date) {
  return {
    title: requireItemTitle(input.title),
    description: optionalItemText(
      input.description,
      MAX_ITEM_DESCRIPTION,
      "La descripción del deseo no es válida."
    ),
    url: optionalItemText(
      input.url,
      MAX_ITEM_URL,
      "La URL del deseo no es válida."
    ),
    coverUrl: optionalItemText(
      input.coverUrl,
      MAX_ITEM_URL,
      "La portada del deseo no es válida."
    ),
    price: optionalItemPrice(input.price),
    currency: normalizeItemCurrency(input.currency),
    priority: normalizeItemPriority(input.priority),
    categoryId: normalizeItemCategoryId(input.categoryId),
    status: normalizeItemStatus(input.status),
    sourceLibrary: normalizeItemSourceLibrary(input.sourceLibrary),
    sourceId: normalizeItemSourceId(input.sourceId),
    catalogUrl: optionalItemText(
      input.catalogUrl,
      MAX_ITEM_URL,
      "La URL del catálogo no es válida."
    ),
    purchasedAt: normalizeItemPurchasedAt(input.purchasedAt),
    addedAt: date,
    updatedAt: date,
  };
}

/** Patch with only the mutable, present DB-W01 fields. */
function buildWishlistItemPatch(input) {
  const patch = {};

  if (hasOwn(input, "title")) {
    patch.title = requireItemTitle(input.title);
  }
  if (hasOwn(input, "description")) {
    patch.description = optionalItemText(
      input.description,
      MAX_ITEM_DESCRIPTION,
      "La descripción del deseo no es válida."
    );
  }
  if (hasOwn(input, "url")) {
    patch.url = optionalItemText(
      input.url,
      MAX_ITEM_URL,
      "La URL del deseo no es válida."
    );
  }
  if (hasOwn(input, "coverUrl")) {
    patch.coverUrl = optionalItemText(
      input.coverUrl,
      MAX_ITEM_URL,
      "La portada del deseo no es válida."
    );
  }
  if (hasOwn(input, "price")) {
    patch.price = optionalItemPrice(input.price);
  }
  if (hasOwn(input, "currency")) {
    patch.currency = normalizeItemCurrency(input.currency);
  }
  if (hasOwn(input, "priority")) {
    patch.priority = normalizeItemPriority(input.priority);
  }
  if (hasOwn(input, "categoryId")) {
    patch.categoryId = normalizeItemCategoryId(input.categoryId);
  }
  if (hasOwn(input, "status")) {
    patch.status = normalizeItemStatus(input.status);
  }
  if (hasOwn(input, "sourceLibrary")) {
    patch.sourceLibrary = normalizeItemSourceLibrary(input.sourceLibrary);
  }
  if (hasOwn(input, "sourceId")) {
    patch.sourceId = normalizeItemSourceId(input.sourceId);
  }
  if (hasOwn(input, "catalogUrl")) {
    patch.catalogUrl = optionalItemText(
      input.catalogUrl,
      MAX_ITEM_URL,
      "La URL del catálogo no es válida."
    );
  }
  if (hasOwn(input, "purchasedAt")) {
    patch.purchasedAt = normalizeItemPurchasedAt(input.purchasedAt);
  }

  return patch;
}

// -------------------------------------------------------------
// Document normalization (DB-W01)
// -------------------------------------------------------------

function normalizeWishlistCategory(id, data) {
  return {
    id,
    nameEs: typeof data.nameEs === "string" ? data.nameEs : "",
    color: typeof data.color === "string" ? data.color : "",
    icon: typeof data.icon === "string" ? data.icon : "",
    isSystem: data.isSystem === true,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

function buildSystemCategoryDoc(category, date = todayLocalDate()) {
  return {
    id: category.id,
    nameEs: category.nameEs,
    color: category.color,
    icon: category.icon,
    isSystem: true,
    createdAt: date,
    updatedAt: date,
  };
}

function compareCategories(first, second) {
  const firstIndex = SYSTEM_CATEGORY_ORDER.get(first.id);
  const secondIndex = SYSTEM_CATEGORY_ORDER.get(second.id);
  const firstRank =
    firstIndex === undefined ? Number.POSITIVE_INFINITY : firstIndex;
  const secondRank =
    secondIndex === undefined ? Number.POSITIVE_INFINITY : secondIndex;

  if (firstRank !== secondRank) return firstRank - secondRank;
  return first.nameEs.localeCompare(second.nameEs, "es-ES");
}

// -------------------------------------------------------------
// Batch helpers (D-W02)
// -------------------------------------------------------------

/** @typedef {{ type: "set"|"update"|"delete", ref: unknown, data?: Record<string, unknown>, patch?: Record<string, unknown> }} BatchOperation */

function applyOperation(batch, operation) {
  if (operation.type === "set") {
    batch.set(operation.ref, operation.data);
  } else if (operation.type === "update") {
    batch.update(operation.ref, operation.patch);
  } else {
    batch.delete(operation.ref);
  }
}

/**
 * Commits operations in chunks. `finalOperations` travel in the last
 * batch so a parent delete stays inside the same commit.
 *
 * @param {Array<BatchOperation>} operations
 * @param {number} chunkSize
 * @param {Array<BatchOperation>} [finalOperations]
 */
async function commitOperations(operations, chunkSize, finalOperations = []) {
  const ops = Array.isArray(operations) ? operations : [];
  const finals = Array.isArray(finalOperations) ? finalOperations : [];

  if (ops.length === 0) {
    if (finals.length === 0) return;
    const batch = writeBatch(db);
    for (const operation of finals) applyOperation(batch, operation);
    await batch.commit();
    return;
  }

  let index = 0;
  do {
    const batch = writeBatch(db);
    const chunk = ops.slice(index, index + chunkSize);
    index += chunk.length;

    for (const operation of chunk) applyOperation(batch, operation);

    if (index >= ops.length) {
      for (const operation of finals) applyOperation(batch, operation);
    }

    await batch.commit();
  } while (index < ops.length);
}

// -------------------------------------------------------------
// Reads (REQ-W01)
// -------------------------------------------------------------

/**
 * Lists the user's categories with the system rows in DB-W01 order and
 * custom categories after them, alphabetically.
 *
 * @returns {Promise<Array<ReturnType<typeof normalizeWishlistCategory>>>}
 */
export async function listWishlistCategories() {
  const uid = requireSession();
  const snapshot = await getDocs(categoriesCollectionRef(uid));
  return snapshot.docs
    .map((item) => normalizeWishlistCategory(item.id, item.data() || {}))
    .sort(compareCategories);
}

// -------------------------------------------------------------
// Seed (ALG-W06, D-W02)
// -------------------------------------------------------------

/**
 * Idempotent seed of the ten DB-W01 system categories. Existing
 * documents (system or custom) are never modified or deleted, so a
 * second run performs zero writes. The legacy `cat_juegos` migration
 * runs first on every call and is itself a no-op when absent.
 *
 * @returns {Promise<void>}
 */
export async function seedWishlistCategories() {
  const uid = requireSession();

  await renameLegacyGamesCategory();

  const snapshot = await getDocs(categoriesCollectionRef(uid));
  const existingIds = new Set(snapshot.docs.map((item) => item.id));
  const date = todayLocalDate();

  for (const category of WISHLIST_SYSTEM_CATEGORIES) {
    if (existingIds.has(category.id)) continue;
    await setDoc(
      categoryRef(uid, category.id),
      buildSystemCategoryDoc(category, date)
    );
  }
}

// -------------------------------------------------------------
// Upsert (ALG-W07)
// -------------------------------------------------------------

/**
 * Creates or updates a custom category (ALG-W07). The slug is validated
 * before any read/write, system ids are rejected, and an existing
 * custom document only receives `nameEs`/`color`/`icon` plus
 * `updatedAt`.
 *
 * @param {{ id: string, nameEs: string, color?: string, icon?: string }} input
 * @returns {Promise<ReturnType<typeof normalizeWishlistCategory>>}
 */
export async function upsertWishlistCategory(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos de la categoría no son válidos."
  );

  const id = requireCategorySlug(payload.id);
  requireNonSystemCategory(id);

  const nameEs = requireCategoryName(payload.nameEs);
  const color = optionalText(
    payload.color,
    MAX_CATEGORY_COLOR,
    "El color de la categoría no es válido."
  );
  const icon = optionalText(
    payload.icon,
    MAX_CATEGORY_ICON,
    "El icono de la categoría no es válido."
  );

  const ref = categoryRef(uid, id);
  const snapshot = await getDoc(ref);
  const date = todayLocalDate();

  if (snapshot.exists()) {
    const data = snapshot.data() || {};
    if (data.isSystem === true) {
      throw new WishlistRepositoryError(
        "VALIDATION",
        "Ese identificador pertenece a una categoría del sistema."
      );
    }

    const patch = { nameEs, updatedAt: date };
    if (color !== null) patch.color = color;
    if (icon !== null) patch.icon = icon;

    await updateDoc(ref, patch);
    return normalizeWishlistCategory(id, { ...data, ...patch });
  }

  const categoryData = {
    id,
    nameEs,
    color: color ?? "",
    icon: icon ?? "",
    isSystem: false,
    createdAt: date,
    updatedAt: date,
  };

  await setDoc(ref, categoryData);
  return normalizeWishlistCategory(id, categoryData);
}

// -------------------------------------------------------------
// Delete (REQ-W01)
// -------------------------------------------------------------

/**
 * Deletes a custom category and reassigns its items to `cat_other`.
 * System categories are protected and a missing document raises
 * NOT_FOUND. The item updates and the category delete share a batch.
 *
 * @param {string} categoryId
 * @returns {Promise<void>}
 */
export async function deleteWishlistCategory(categoryId) {
  const uid = requireSession();
  const id = requireCategoryId(categoryId);

  const ref = categoryRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new WishlistRepositoryError(
      "NOT_FOUND",
      "La categoría ya no existe."
    );
  }

  if ((snapshot.data() || {}).isSystem === true) {
    throw new WishlistRepositoryError(
      "VALIDATION",
      "No se puede borrar una categoría del sistema."
    );
  }

  const affected = await getDocs(
    query(itemsCollectionRef(uid), where("categoryId", "==", id))
  );

  const operations = affected.docs.map((item) => ({
    type: "update",
    ref: item.ref,
    patch: { categoryId: OTHER_CATEGORY_ID, updatedAt: serverTimestamp() },
  }));

  await commitOperations(operations, MAX_BATCH_OPERATIONS, [
    { type: "delete", ref },
  ]);
}

// -------------------------------------------------------------
// Legacy migration (D-W02)
// -------------------------------------------------------------

/**
 * Migrates the legacy `cat_juegos` category to `cat_games` in one
 * `writeBatch`: creates `cat_games` when missing, reassigns every item
 * pointing to `cat_juegos` and deletes the old document. When there is
 * no legacy document it performs zero writes.
 *
 * @returns {Promise<void>}
 */
export async function renameLegacyGamesCategory() {
  const uid = requireSession();

  const legacyRef = categoryRef(uid, LEGACY_GAMES_CATEGORY_ID);
  const legacySnapshot = await getDoc(legacyRef);
  if (!legacySnapshot.exists()) return;

  const gamesRef = categoryRef(uid, "cat_games");
  const gamesSnapshot = await getDoc(gamesRef);
  const affected = await getDocs(
    query(
      itemsCollectionRef(uid),
      where("categoryId", "==", LEGACY_GAMES_CATEGORY_ID)
    )
  );

  const date = todayLocalDate();
  const operations = [];

  if (!gamesSnapshot.exists()) {
    operations.push({
      type: "set",
      ref: gamesRef,
      data: buildSystemCategoryDoc(
        SYSTEM_CATEGORY_BY_ID.get("cat_games"),
        date
      ),
    });
  }

  for (const item of affected.docs) {
    operations.push({
      type: "update",
      ref: item.ref,
      patch: { categoryId: "cat_games", updatedAt: serverTimestamp() },
    });
  }

  await commitOperations(operations, MAX_BATCH_OPERATIONS, [
    { type: "delete", ref: legacyRef },
  ]);
}

// -------------------------------------------------------------
// Items — reads (REQ-W02, DB-W03)
// -------------------------------------------------------------

/**
 * Lists every `wishlist_items` document with tolerant normalization
 * (DB-W03, ALG-W01). Partial or null fields never block the read; the
 * returned copies always carry the DB-W01 defaults.
 *
 * @returns {Promise<Array<ReturnType<typeof normalizeWishlistItem>>>}
 */
export async function listWishlistItems() {
  const uid = requireSession();
  const snapshot = await getDocs(itemsCollectionRef(uid));

  return snapshot.docs.map((item) =>
    normalizeWishlistItem({ ...(item.data() || {}), id: item.id })
  );
}

// -------------------------------------------------------------
// Items — create, update and delete (REQ-W02, DB-W01)
// -------------------------------------------------------------

/**
 * Creates a pending item applying the DB-W01 defaults (`currency:"EUR"`,
 * `priority:"normal"`, `categoryId:"cat_other"`, `status:"pending"`,
 * explicit nulls) and stamps `addedAt`/`updatedAt` with today's date.
 *
 * @param {Partial<{
 *   title: string,
 *   description?: string|null,
 *   url?: string|null,
 *   coverUrl?: string|null,
 *   price?: number|string|null,
 *   currency?: string,
 *   priority?: "low"|"normal"|"high",
 *   categoryId?: string,
 *   status?: "pending"|"purchased",
 *   sourceLibrary?: "vinyls"|"games"|"books"|null,
 *   sourceId?: string|null,
 *   catalogUrl?: string|null,
 *   purchasedAt?: string|null
 * }>} input
 * @returns {Promise<ReturnType<typeof normalizeWishlistItem>>}
 */
export async function addWishlistItem(input) {
  const uid = requireSession();
  const payload = requireObject(input, "Los datos del deseo no son válidos.");
  const date = todayLocalDate();
  const data = buildWishlistItemDoc(payload, date);

  const created = await addDoc(itemsCollectionRef(uid), data);
  return normalizeWishlistItem({ ...data, id: created.id });
}

/**
 * Updates only the mutable DB-W01 fields present in `patch` and always
 * renews `updatedAt`. `id`, `addedAt` and `titleNormalized` are read-only
 * and therefore ignored (addedAt is immutable).
 *
 * @param {string} itemId
 * @param {Record<string, unknown>} patch
 * @returns {Promise<void>}
 */
export async function updateWishlistItem(itemId, patch) {
  const uid = requireSession();
  const id = requireItemId(itemId);
  const payload = requireObject(
    patch,
    "Los cambios del deseo no son válidos."
  );

  const update = buildWishlistItemPatch(payload);
  if (Object.keys(update).length === 0) return;

  update.updatedAt = todayLocalDate();
  await updateDoc(itemRef(uid, id), update);
}

/**
 * Deletes an item. `deleteDoc` is idempotent, so a missing document is
 * not an error.
 *
 * @param {string} itemId
 * @returns {Promise<void>}
 */
export async function deleteWishlistItem(itemId) {
  const uid = requireSession();
  const id = requireItemId(itemId);
  await deleteDoc(itemRef(uid, id));
}

// -------------------------------------------------------------
// Import (ALG-W02, REQ-W04)
// -------------------------------------------------------------

/** Tolerant string read for imported library documents (DB-W03). */
function importedTextOrNull(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" ? null : text;
}

/** ALG-W02 payload for an item imported from a library document. */
function buildImportedItemDoc(library, sourceId, data, date) {
  return {
    title: typeof data.title === "string" ? data.title.trim() : "",
    description: null,
    url: null,
    coverUrl: importedTextOrNull(data.coverUrl),
    price: null,
    currency: DEFAULT_CURRENCY,
    priority: DEFAULT_PRIORITY,
    categoryId: OTHER_CATEGORY_ID,
    status: DEFAULT_ITEM_STATUS,
    sourceLibrary: library,
    sourceId,
    catalogUrl: importedTextOrNull(data.catalogUrl),
    purchasedAt: null,
    addedAt: date,
    updatedAt: date,
  };
}

function dedupeKey(library, sourceId) {
  return `${library}:${sourceId}`;
}

/**
 * Imports pending items from the three libraries (ALG-W02, REQ-W04):
 * vinyls with `ownershipStatus=="wishlist"`, games and books with
 * `owned==false`. Existing (`sourceLibrary`, `sourceId`) pairs are
 * skipped, including purchased ones, so a second run creates nothing.
 * Writes travel in `writeBatch` chunks of at most 400 operations.
 *
 * @returns {Promise<{
 *   created: number,
 *   skipped: number,
 *   perLibrary: Record<"vinyls"|"games"|"books", { created: number, skipped: number }>
 * }>}
 */
export async function importPendingFromLibraries() {
  const uid = requireSession();

  const [existingSnapshot, vinylsSnapshot, gamesSnapshot, booksSnapshot] =
    await Promise.all([
      getDocs(itemsCollectionRef(uid)),
      getDocs(
        query(
          collection(db, "users", uid, "vinyls"),
          where("ownershipStatus", "==", "wishlist")
        )
      ),
      getDocs(
        query(
          collection(db, "users", uid, "games"),
          where("owned", "==", false)
        )
      ),
      getDocs(
        query(
          collection(db, "users", uid, "books"),
          where("owned", "==", false)
        )
      ),
    ]);

  const seen = new Set();
  for (const item of existingSnapshot.docs) {
    const data = item.data() || {};
    // Tolerant scan: malformed legacy values are ignored, not thrown
    // (DB-W03), so an odd document never blocks the import.
    const library =
      typeof data.sourceLibrary === "string"
        ? data.sourceLibrary.trim()
        : "";
    const sourceId = importedTextOrNull(data.sourceId);
    if (SOURCE_LIBRARY_VALUES.has(library) && sourceId !== null) {
      seen.add(dedupeKey(library, sourceId));
    }
  }

  const perLibrary = {
    vinyls: { created: 0, skipped: 0 },
    games: { created: 0, skipped: 0 },
    books: { created: 0, skipped: 0 },
  };

  const date = todayLocalDate();
  const operations = [];
  const sources = [
    ["vinyls", vinylsSnapshot.docs],
    ["games", gamesSnapshot.docs],
    ["books", booksSnapshot.docs],
  ];

  for (const [library, docs] of sources) {
    for (const sourceDoc of docs) {
      const sourceId = sourceDoc.id;
      const key = dedupeKey(library, sourceId);

      if (seen.has(key)) {
        perLibrary[library].skipped += 1;
        continue;
      }

      const data = sourceDoc.data() || {};
      const title = typeof data.title === "string" ? data.title.trim() : "";
      if (title === "") {
        // Mandatory-title rule: do not write imported items without a
        // usable title, and never invent a placeholder.
        perLibrary[library].skipped += 1;
        continue;
      }

      seen.add(key);

      operations.push({
        type: "set",
        ref: itemRef(uid, generateItemId()),
        data: buildImportedItemDoc(library, sourceId, data, date),
      });
      perLibrary[library].created += 1;
    }
  }

  await commitOperations(operations, MAX_BATCH_OPERATIONS);

  return {
    created: operations.length,
    skipped:
      perLibrary.vinyls.skipped +
      perLibrary.games.skipped +
      perLibrary.books.skipped,
    perLibrary,
  };
}

// -------------------------------------------------------------
// Promotion (ALG-W03, REQ-W05, D-W03)
// -------------------------------------------------------------

/** True when the real library document is already owned. */
function isLibraryOwned(library, data) {
  if (library === "vinyls") return data.ownershipStatus === "owned";
  return data.owned === true;
}

/**
 * Exact ALG-W03 patch for the source library object: decided fields plus
 * `updatedAt`. Never creates documents and never touches other fields
 * (D-W03).
 */
function buildPromotionPatch(library, targetData, item, date) {
  const patch = {};

  if (library === "vinyls") {
    patch.ownershipStatus = "owned";
    patch.acquiredAt =
      typeof targetData.acquiredAt === "string" &&
      targetData.acquiredAt.trim() !== ""
        ? targetData.acquiredAt
        : date;
    if (item.price !== null) patch.purchasePrice = item.price;
    if (item.coverUrl !== null) patch.coverUrl = item.coverUrl;
  } else if (library === "games") {
    patch.owned = true;
    patch.status = "backlog";
    if (item.coverUrl !== null) patch.coverUrl = item.coverUrl;
  } else {
    patch.owned = true;
    patch.status = "to_read";
    if (item.coverUrl !== null) patch.coverUrl = item.coverUrl;
  }

  patch.updatedAt = serverTimestamp();
  return patch;
}

/**
 * Marks an item as purchased and idempotently promotes the linked real
 * library object (ALG-W03, REQ-W05).
 *
 * - Already purchased: `promoted:false` with zero writes.
 * - Otherwise the item receives `status`, `purchasedAt` and `updatedAt`.
 * - Without source: nothing else is written.
 * - Target already owned: `targetAlreadyOwned:true`, zero library writes.
 * - Target missing: never created, no library write.
 *
 * `promoted` is `true` only when the source library document is updated.
 *
 * @param {string} itemId
 * @returns {Promise<{
 *   promoted: boolean,
 *   library: "vinyls"|"games"|"books"|null,
 *   targetAlreadyOwned: boolean
 * }>}
 */
export async function markWishlistItemPurchased(itemId) {
  const uid = requireSession();
  const id = requireItemId(itemId);
  const ref = itemRef(uid, id);

  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new WishlistRepositoryError(
      "NOT_FOUND",
      "El deseo ya no existe."
    );
  }

  const item = normalizeWishlistItem({ ...(snapshot.data() || {}), id });
  const library = item.sourceLibrary;

  if (item.status === "purchased") {
    return { promoted: false, library, targetAlreadyOwned: false };
  }

  const date = todayLocalDate();
  await updateDoc(ref, {
    status: "purchased",
    purchasedAt: date,
    updatedAt: date,
  });

  if (library === null || item.sourceId === null) {
    return { promoted: false, library, targetAlreadyOwned: false };
  }

  const targetRef = libraryRef(uid, library, item.sourceId);
  const targetSnapshot = await getDoc(targetRef);
  if (!targetSnapshot.exists()) {
    return { promoted: false, library, targetAlreadyOwned: false };
  }

  const targetData = targetSnapshot.data() || {};
  if (isLibraryOwned(library, targetData)) {
    return { promoted: false, library, targetAlreadyOwned: true };
  }

  await updateDoc(targetRef, buildPromotionPatch(library, targetData, item, date));
  return { promoted: true, library, targetAlreadyOwned: false };
}
