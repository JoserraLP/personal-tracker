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
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  where,
  serverTimestamp,
  writeBatch,
} from "../firebase.js";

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
