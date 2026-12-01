// =============================================================
// Experiences repository — categories (REQ-E01, REQ-E10, DB-E01,
// SEC-E03, ALG-E04, D-E01, D-E02).
//
// Module rules:
//   - Every path is built from `auth.currentUser.uid`; no public
//     function accepts a caller supplied uid (SEC-E03). Without a
//     session an ExperiencesRepositoryError with code SESSION_EXPIRED
//     is thrown (same pattern as SEC-V03).
//   - Category documents live at
//     `users/{uid}/experience_categories/{categoryId}` (D-E01).
//   - `seedExperienceCategories` reads the collection and creates only
//     the missing DB-E01 rows with `setDoc`. Existing documents are
//     never updated or deleted, so a second run performs zero writes
//     (ALG-E04). The names keep their exact Spanish accents (D-E02).
//   - `upsertExperienceCategory` validates every field and the slug
//     before any read/write; invalid input produces zero writes and
//     system ids are rejected (ALG-E04).
//   - `renameExperienceCategory` works for any category and only
//     changes `name` + `updatedAt`.
//   - `deleteExperienceCategory` only removes `isSystem:false` rows.
//     Affected experiences are reassigned to `cat_challenges_other` in
//     a `writeBatch` and the count is returned as `reassigned`.
//   - Dates use the DB-E01 `YYYY-MM-DD` ISO shape and `updatedAt` is
//     renewed on every write.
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
  writeBatch,
} from "../firebase.js";

import {
  isValidCategorySlug,
  normalizeExperienceCategory,
} from "./experiencesState.js";

// -------------------------------------------------------------
// Model constants (DB-E01, D-E02)
// -------------------------------------------------------------

/** Destination for reassigned experiences when a category is deleted. */
export const OTHER_CATEGORY_ID = "cat_challenges_other";

/**
 * Maximum operations per batch. Firestore admits 500; 400 is the spec
 * ceiling (ALG-E04).
 */
export const MAX_BATCH_OPERATIONS = 400;

/** Delete chunks leave one slot for the category document itself. */
const DELETE_BATCH_SIZE = MAX_BATCH_OPERATIONS - 1;

const MODAL_TYPE_VALUES = new Set(["travel", "concert", "general"]);

const MAX_CATEGORY_ID = 60;
const MAX_CATEGORY_NAME = 60;

/**
 * The six DB-E01 seed categories in display order. `name` values carry
 * their exact Spanish accents while the ids stay ASCII (D-E02).
 */
export const EXPERIENCE_CATEGORY_SEED = Object.freeze(
  [
    {
      id: "cat_travel",
      name: "Viajes",
      modalType: "travel",
      isSystem: true,
    },
    {
      id: "cat_concerts",
      name: "Conciertos y Festivales",
      modalType: "concert",
      isSystem: true,
    },
    {
      id: "cat_routes",
      name: "Rutas y Aventuras",
      modalType: "general",
      isSystem: false,
    },
    {
      id: "cat_gastronomy",
      name: "Gastronomía",
      modalType: "general",
      isSystem: false,
    },
    {
      id: "cat_sports_shows",
      name: "Deporte y Espectáculos",
      modalType: "general",
      isSystem: false,
    },
    {
      id: "cat_challenges_other",
      name: "Retos y Otros",
      modalType: "general",
      isSystem: false,
    },
  ].map((category) => Object.freeze(category))
);

const SEED_CATEGORY_ORDER = new Map(
  EXPERIENCE_CATEGORY_SEED.map((category, index) => [category.id, index])
);

/** Seed ids protected from upsert because they are system categories. */
const SYSTEM_CATEGORY_IDS = new Set(
  EXPERIENCE_CATEGORY_SEED.filter((category) => category.isSystem).map(
    (category) => category.id
  )
);

const nameCollator = new Intl.Collator("es-ES");

// -------------------------------------------------------------
// Repository error
// -------------------------------------------------------------

/** Stable error type for the UI: session, validation and missing docs. */
export class ExperiencesRepositoryError extends Error {
  /**
   * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
   * @param {string} message Spanish message ready for the UI.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "ExperiencesRepositoryError";
    this.code = code;
  }
}

// -------------------------------------------------------------
// Session and paths (SEC-E03)
// -------------------------------------------------------------

/**
 * Returns the authenticated uid. There is no `uid` parameter: the only
 * valid source is `auth.currentUser` (SEC-E03, SEC-V03).
 *
 * @returns {string}
 * @throws {ExperiencesRepositoryError} SESSION_EXPIRED without a session.
 */
function requireSession() {
  const user = auth.currentUser;
  if (!user || typeof user.uid !== "string" || user.uid.trim() === "") {
    throw new ExperiencesRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return user.uid;
}

/** @param {string} uid */
function categoriesCollectionRef(uid) {
  return collection(db, "users", uid, "experience_categories");
}

/**
 * @param {string} uid
 * @param {string} categoryId
 */
function categoryRef(uid, categoryId) {
  return doc(db, "users", uid, "experience_categories", categoryId);
}

/** @param {string} uid */
function experiencesCollectionRef(uid) {
  return collection(db, "users", uid, "experiences");
}

// -------------------------------------------------------------
// Generic helpers
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value, message) {
  if (!isPlainObject(value)) {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  return value;
}

function todayLocalDate(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// -------------------------------------------------------------
// Category validation (ALG-E04)
// -------------------------------------------------------------

/**
 * Strict slug validation for `upsertExperienceCategory` (ALG-E04):
 * English, lowercase, no accents or spaces.
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireCategorySlug(value) {
  const message =
    "El identificador debe empezar por «cat_» y usar minúsculas, números o guiones bajos.";
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  const id = value.trim();
  if (id.length > MAX_CATEGORY_ID || !isValidCategorySlug(id)) {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  return id;
}

/**
 * General category id validation for reads, renames and deletes.
 *
 * @param {unknown} value
 * @returns {string}
 */
function requireCategoryId(value) {
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador de la categoría no es válido."
    );
  }
  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_CATEGORY_ID) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador de la categoría no es válido."
    );
  }
  return id;
}

/**
 * Rejects the DB-E01 system ids before any read/write (ALG-E04).
 *
 * @param {string} id
 */
function requireNonSystemCategory(id) {
  if (SYSTEM_CATEGORY_IDS.has(id)) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "Ese identificador pertenece a una categoría del sistema."
    );
  }
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function requireCategoryName(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El nombre de la categoría es obligatorio."
    );
  }
  const name = value.trim();
  if (name.length > MAX_CATEGORY_NAME) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      `El nombre no puede superar los ${MAX_CATEGORY_NAME} caracteres.`
    );
  }
  return name;
}

/**
 * @param {unknown} value
 * @returns {"travel"|"concert"|"general"}
 */
function requireModalType(value) {
  if (typeof value !== "string" || !MODAL_TYPE_VALUES.has(value.trim())) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El tipo de formulario de la categoría no es válido."
    );
  }
  return value.trim();
}

// -------------------------------------------------------------
// Category document builders and ordering (DB-E01, D-E02)
// -------------------------------------------------------------

function buildSeedCategoryDoc(category, date) {
  return {
    id: category.id,
    name: category.name,
    modalType: category.modalType,
    isSystem: category.isSystem,
    createdAt: date,
    updatedAt: date,
  };
}

function compareCategories(first, second) {
  const firstIndex = SEED_CATEGORY_ORDER.get(first.id);
  const secondIndex = SEED_CATEGORY_ORDER.get(second.id);
  const firstRank =
    firstIndex === undefined ? Number.POSITIVE_INFINITY : firstIndex;
  const secondRank =
    secondIndex === undefined ? Number.POSITIVE_INFINITY : secondIndex;

  if (firstRank !== secondRank) return firstRank - secondRank;
  return (
    nameCollator.compare(first.name, second.name) ||
    first.id.localeCompare(second.id)
  );
}

// -------------------------------------------------------------
// Categories — reads and seed (REQ-E01, DB-E01, ALG-E04)
// -------------------------------------------------------------

/**
 * Lists the user's categories: the DB-E01 seed rows in table order and
 * custom categories after them, alphabetically with the es-ES collator.
 *
 * @returns {Promise<Array<ReturnType<typeof normalizeExperienceCategory>>>}
 */
export async function listExperienceCategories() {
  const uid = requireSession();
  const snapshot = await getDocs(categoriesCollectionRef(uid));
  return snapshot.docs
    .map((item) => normalizeExperienceCategory({ ...item.data(), id: item.id }))
    .sort(compareCategories);
}

/**
 * Idempotent seed of the six DB-E01 categories. Existing documents
 * (seed or custom) are never modified or deleted, so a second run
 * performs zero writes (ALG-E04).
 *
 * @returns {Promise<void>}
 */
export async function seedExperienceCategories() {
  const uid = requireSession();
  const snapshot = await getDocs(categoriesCollectionRef(uid));
  const existingIds = new Set(snapshot.docs.map((item) => item.id));
  const date = todayLocalDate();

  for (const category of EXPERIENCE_CATEGORY_SEED) {
    if (existingIds.has(category.id)) continue;
    await setDoc(
      categoryRef(uid, category.id),
      buildSeedCategoryDoc(category, date)
    );
  }
}

// -------------------------------------------------------------
// Categories — upsert, rename and delete (ALG-E04)
// -------------------------------------------------------------

/**
 * Creates or updates a category (ALG-E04). Every field, including the
 * slug, is validated before any read/write; invalid input performs zero
 * writes. System ids are rejected. An existing custom document only
 * receives `name`, `modalType` and `updatedAt`.
 *
 * @param {{ id: string, name: string, modalType: "travel"|"concert"|"general" }} input
 * @returns {Promise<ReturnType<typeof normalizeExperienceCategory>>}
 */
export async function upsertExperienceCategory(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos de la categoría no son válidos."
  );

  const id = requireCategorySlug(payload.id);
  requireNonSystemCategory(id);
  const name = requireCategoryName(payload.name);
  const modalType = requireModalType(payload.modalType);

  const ref = categoryRef(uid, id);
  const snapshot = await getDoc(ref);
  const date = todayLocalDate();

  if (snapshot.exists()) {
    const data = snapshot.data() || {};
    if (data.isSystem === true) {
      throw new ExperiencesRepositoryError(
        "VALIDATION",
        "Ese identificador pertenece a una categoría del sistema."
      );
    }

    const patch = { name, modalType, updatedAt: date };
    await updateDoc(ref, patch);
    return normalizeExperienceCategory({ ...data, ...patch, id });
  }

  const categoryData = {
    id,
    name,
    modalType,
    isSystem: false,
    createdAt: date,
    updatedAt: date,
  };

  await setDoc(ref, categoryData);
  return normalizeExperienceCategory(categoryData);
}

/**
 * Renames any category, system or custom; only `name` and `updatedAt`
 * change (ALG-E04).
 *
 * @param {string} categoryId
 * @param {string} name
 * @returns {Promise<void>}
 */
export async function renameExperienceCategory(categoryId, name) {
  const uid = requireSession();
  const id = requireCategoryId(categoryId);
  const nextName = requireCategoryName(name);

  const ref = categoryRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new ExperiencesRepositoryError(
      "NOT_FOUND",
      "La categoría ya no existe."
    );
  }

  await updateDoc(ref, { name: nextName, updatedAt: todayLocalDate() });
}

/**
 * Deletes a custom (`isSystem:false`) category. Affected experiences are
 * reassigned to `cat_challenges_other` in `writeBatch` chunks of at most
 * 400 operations per commit (ALG-E04); the reassigned count across all
 * chunks is returned. System categories are rejected without writing.
 *
 * @param {string} categoryId
 * @returns {Promise<{ reassigned: number }>}
 */
export async function deleteExperienceCategory(categoryId) {
  const uid = requireSession();
  const id = requireCategoryId(categoryId);

  const ref = categoryRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new ExperiencesRepositoryError(
      "NOT_FOUND",
      "La categoría ya no existe."
    );
  }

  if ((snapshot.data() || {}).isSystem === true) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "No se puede borrar una categoría del sistema."
    );
  }

  const affected = await getDocs(
    query(experiencesCollectionRef(uid), where("categoryId", "==", id))
  );

  const date = todayLocalDate();
  const operations = affected.docs.map((experience) => ({
    type: "update",
    ref: experience.ref,
    patch: { categoryId: OTHER_CATEGORY_ID, updatedAt: date },
  }));

  await commitOperations(operations, DELETE_BATCH_SIZE, [
    { type: "delete", ref },
  ]);

  return { reassigned: affected.docs.length };
}

/** @typedef {{ type: "update"|"delete", ref: unknown, patch?: Record<string, unknown> }} BatchOperation */

function applyOperation(batch, operation) {
  if (operation.type === "update") {
    batch.update(operation.ref, operation.patch);
  } else {
    batch.delete(operation.ref);
  }
}

/**
 * Commits operations in chunks of at most `chunkSize`. `finalOperations`
 * travel in the last batch so the category delete stays inside the same
 * commit (ALG-E04).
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
