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
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
} from "../firebase.js";

import {
  computeDaysCount,
  isValidCategorySlug,
  normalizeExperience,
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

/**
 * @param {string} uid
 * @param {string} expId
 */
function experienceRef(uid, expId) {
  return doc(db, "users", uid, "experiences", expId);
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

// =============================================================
// Experiences
// =============================================================
//
// Rules for this block (REQ-E02..REQ-E05, DB-E01..DB-E03, ALG-E01,
// ALG-E05, ALG-E07, ALG-E10, D-E03, D-E05, D-E06, D-E08, D-E09,
// D-E10, D-E11):
//   - Every document lives at `users/{uid}/experiences/{expId}` and is
//     built from `auth.currentUser.uid` (SEC-E03): no public function
//     accepts a `uid` parameter.
//   - `listExperiences` uses only the three DB-E02 server queries of
//     ALG-E05; text search, `ticketStatus` and the `rating`/`cost`/
//     `recent` orders stay in the client (D-E08).
//   - Writes apply the DB-E01 defaults, denormalize `modalType` from
//     the category (D-E03) and renew `updatedAt` with
//     `serverTimestamp()` on every write.
//   - `rating` is validated in 1..10 and `imageUrl` accepts only an
//     `http(s)` URL or a Data URL whose decoded size is at most
//     120 * 1024 bytes (boundary included, D-E10). Invalid input
//     produces zero writes and a Spanish message.
//   - `setExperienceStatus` implements ALG-E07 in both directions:
//     concerts force `attended` when `done` and fall back from
//     `attended` to `ticket_bought` when returning to `wishlist`
//     (D-E06); `rating` is cleared only when `isRepeatable` is false
//     (D-E05). Setting the same status is a data no-op.
//   - `migrateLegacyExperiences` backfills documents without `status`
//     from the legacy `done`/`date`/`description` fields in
//     `writeBatch` chunks, keeping the legacy fields intact and doing
//     zero writes on its second run (ALG-E10, D-E11).

const EXPERIENCE_STATUS_VALUES = new Set(["wishlist", "done"]);

const TICKET_STATUS_VALUES = new Set([
  "pending_ticket",
  "ticket_bought",
  "attended",
]);

/** Unified image ceiling: 120 KB = 120 * 1024 bytes, boundary included. */
const MAX_IMAGE_DATA_URL_BYTES = 120 * 1024;

const MAX_EXPERIENCE_ID = 1500;
const MAX_EXPERIENCE_TITLE = 200;
const MAX_EXPERIENCE_TEXT = 4000;
const MAX_EXPERIENCE_URL = 2048;

const DEFAULT_EXPERIENCE_STATUS = "wishlist";
const DEFAULT_EXPERIENCE_MODAL_TYPE = "general";
const DEFAULT_TICKET_STATUS = "pending_ticket";

// -------------------------------------------------------------
// Experience helpers
// -------------------------------------------------------------

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function isValidYmd(year, month, day) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1
  ) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function millisToDateOnly(millis) {
  const date = new Date(millis);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate()
  )}`;
}

/**
 * Date to `YYYY-MM-DD` or null; accepts ISO strings, `Date` and
 * Firestore timestamps (ALG-E01, DB-E03).
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function toDateOnly(value) {
  if (value === null || value === undefined) return null;

  if (typeof value === "string") {
    const text = value.trim();
    if (text === "") return null;

    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(text);
    if (match !== null) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (!isValidYmd(year, month, day)) return null;
      return `${match[1]}-${match[2]}-${match[3]}`;
    }

    const millis = Date.parse(text);
    return Number.isFinite(millis) ? millisToDateOnly(millis) : null;
  }

  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millisToDateOnly(millis) : null;
  }

  if (isPlainObject(value)) {
    if (typeof value.toDate === "function") {
      try {
        const date = value.toDate();
        return date instanceof Date && Number.isFinite(date.getTime())
          ? millisToDateOnly(date.getTime())
          : null;
      } catch {
        return null;
      }
    }
    if (typeof value.toMillis === "function") {
      try {
        const millis = value.toMillis();
        return Number.isFinite(millis) ? millisToDateOnly(millis) : null;
      } catch {
        return null;
      }
    }
    if (Number.isFinite(value.seconds)) {
      const fraction = Number.isFinite(value.nanoseconds)
        ? value.nanoseconds / 1e6
        : 0;
      return millisToDateOnly(value.seconds * 1000 + fraction);
    }
  }

  return null;
}

function normalizeOptionalDate(value, message) {
  if (value === null || value === undefined || value === "") return null;
  const date = toDateOnly(value);
  if (date === null) {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  return date;
}

function normalizeOptionalText(value, maxLength, message) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  const text = value.trim();
  if (text === "") return null;
  if (text.length > maxLength) {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  return text;
}

function normalizeOptionalNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (text === "") return null;
    const parsed = Number(text.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeOptionalNumberInRange(value, min, max) {
  const parsed = normalizeOptionalNumber(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

function requireExperienceTitle(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El título de la experiencia es obligatorio."
    );
  }
  const title = value.trim();
  if (title.length > MAX_EXPERIENCE_TITLE) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      `El título no puede superar los ${MAX_EXPERIENCE_TITLE} caracteres.`
    );
  }
  return title;
}

function requireExperienceId(value) {
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador de la experiencia no es válido."
    );
  }
  const id = value.trim();
  if (id === "" || id.includes("/") || id.length > MAX_EXPERIENCE_ID) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador de la experiencia no es válido."
    );
  }
  return id;
}

function requireExperienceStatus(value) {
  if (
    typeof value !== "string" ||
    !EXPERIENCE_STATUS_VALUES.has(value.trim())
  ) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El estado de la experiencia no es válido."
    );
  }
  return value.trim();
}

function normalizeStatusFilter(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El filtro de estado no es válido."
    );
  }
  const status = value.trim();
  if (status === "" || status === "all") return null;
  if (!EXPERIENCE_STATUS_VALUES.has(status)) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El filtro de estado no es válido."
    );
  }
  return status;
}

function normalizeCategoryFilter(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El filtro de categoría no es válido."
    );
  }
  const id = value.trim();
  if (id === "" || id === "all") return null;
  return requireCategoryId(id);
}

function normalizeOptionalModalType(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !MODAL_TYPE_VALUES.has(value.trim())) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El tipo de formulario de la experiencia no es válido."
    );
  }
  return value.trim();
}

function normalizeTicketStatus(value) {
  if (value === null || value === undefined || value === "") {
    return DEFAULT_TICKET_STATUS;
  }
  if (typeof value !== "string" || !TICKET_STATUS_VALUES.has(value.trim())) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El estado de la entrada no es válido."
    );
  }
  return value.trim();
}

function normalizeBooleanValue(value, message) {
  if (typeof value !== "boolean") {
    throw new ExperiencesRepositoryError("VALIDATION", message);
  }
  return value;
}

function normalizeRating(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = normalizeOptionalNumber(value);
  if (parsed === null || parsed < 1 || parsed > 10) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "La valoración debe ser un número entre 1 y 10."
    );
  }
  return parsed;
}

function normalizeCost(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = normalizeOptionalNumber(value);
  if (parsed === null || parsed < 0) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El coste no es válido."
    );
  }
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

function normalizeCountryCode(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(text) ? text : null;
}

function utf8ByteLength(text) {
  if (typeof TextEncoder === "function") {
    return new TextEncoder().encode(text).length;
  }
  try {
    return unescape(encodeURIComponent(text)).length;
  } catch {
    return text.length;
  }
}

function base64ByteLength(payload) {
  const clean = payload.replace(/\s+/g, "");
  if (clean === "") return 0;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;

  // Standard base64 is always a multiple of four characters; a wrong
  // length would undercount the decoded bytes (D-E10).
  if (clean.length % 4 !== 0) return null;

  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}

/** Decoded byte size of a Data URL or null when it is malformed. */
function dataUrlByteLength(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma < 5) return null;

  const metadata = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  if (/;base64(?:;|$)/i.test(metadata)) {
    return base64ByteLength(payload);
  }

  try {
    return utf8ByteLength(decodeURIComponent(payload));
  } catch {
    return utf8ByteLength(payload);
  }
}

/**
 * `imageUrl` accepts an `http(s)` URL or a Data URL up to
 * 120 * 1024 bytes (D-E10). The boundary is inclusive.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizeImageUrl(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "La imagen debe ser una URL http(s) o un Data URL válido."
    );
  }

  const text = value.trim();
  if (text === "") return null;

  if (/^data:/i.test(text)) {
    const bytes = dataUrlByteLength(text);
    if (bytes === null) {
      throw new ExperiencesRepositoryError(
        "VALIDATION",
        "La imagen debe ser una URL http(s) o un Data URL válido."
      );
    }
    if (bytes > MAX_IMAGE_DATA_URL_BYTES) {
      throw new ExperiencesRepositoryError(
        "VALIDATION",
        "La imagen no puede superar los 120 KB."
      );
    }
    return text;
  }

  if (/^https?:\/\/\S+$/i.test(text)) return text;

  throw new ExperiencesRepositoryError(
    "VALIDATION",
    "La imagen debe ser una URL http(s) o un Data URL válido."
  );
}

// -------------------------------------------------------------
// Experience document builders (DB-E01, D-E03, D-E09)
// -------------------------------------------------------------

function buildTravelData(value) {
  if (value === null || value === undefined) return null;
  const source = requireObject(value, "Los datos del viaje no son válidos.");

  return {
    city:
      normalizeOptionalText(
        source.city,
        MAX_EXPERIENCE_TEXT,
        "La ciudad no es válida."
      ) ?? "",
    country:
      normalizeOptionalText(
        source.country,
        MAX_EXPERIENCE_TEXT,
        "El país no es válido."
      ) ?? "",
    countryCode: normalizeCountryCode(source.countryCode),
    lat: normalizeOptionalNumberInRange(source.lat, -90, 90),
    lon: normalizeOptionalNumberInRange(source.lon, -180, 180),
    transport: normalizeOptionalText(
      source.transport,
      MAX_EXPERIENCE_TEXT,
      "El transporte no es válido."
    ),
  };
}

function buildArtist(value) {
  if (!isPlainObject(value)) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "Los artistas no son válidos."
    );
  }

  const name = normalizeOptionalText(
    value.name,
    MAX_EXPERIENCE_TEXT,
    "El nombre del artista no es válido."
  );
  if (name === null) return null;

  return {
    id: normalizeOptionalText(
      value.id,
      MAX_EXPERIENCE_URL,
      "El identificador del artista no es válido."
    ),
    name,
    source: value.source === "discogs" ? "discogs" : "manual",
    imageUrl: normalizeOptionalText(
      value.imageUrl,
      MAX_EXPERIENCE_URL,
      "La imagen del artista no es válida."
    ),
  };
}

function buildConcertData(value) {
  if (value === null || value === undefined) return null;
  const source = requireObject(
    value,
    "Los datos del concierto no son válidos."
  );

  const artists = Array.isArray(source.artists)
    ? source.artists.map(buildArtist).filter((artist) => artist !== null)
    : [];

  return {
    artists,
    venue: normalizeOptionalText(
      source.venue,
      MAX_EXPERIENCE_TEXT,
      "El recinto no es válido."
    ),
    city: normalizeOptionalText(
      source.city,
      MAX_EXPERIENCE_TEXT,
      "La ciudad no es válida."
    ),
    tourName: normalizeOptionalText(
      source.tourName,
      MAX_EXPERIENCE_TEXT,
      "La gira no es válida."
    ),
    ticketStatus: normalizeTicketStatus(source.ticketStatus),
    favoriteSong: normalizeOptionalText(
      source.favoriteSong,
      MAX_EXPERIENCE_TEXT,
      "La canción favorita no es válida."
    ),
    setlistUrl: normalizeOptionalText(
      source.setlistUrl,
      MAX_EXPERIENCE_URL,
      "El enlace del setlist no es válido."
    ),
  };
}

function buildExperienceDoc(payload, context) {
  const status = context.status;
  const startDate = hasOwn(payload, "startDate")
    ? normalizeOptionalDate(payload.startDate, "La fecha de inicio no es válida.")
    : null;
  const endDate = hasOwn(payload, "endDate")
    ? normalizeOptionalDate(payload.endDate, "La fecha de fin no es válida.")
    : null;

  const travelData =
    context.modalType === "travel" ? buildTravelData(payload.travelData) : null;
  let concertData =
    context.modalType === "concert"
      ? buildConcertData(payload.concertData)
      : null;

  // D-E06: done implies attended; pending never keeps "attended".
  if (concertData !== null) {
    if (status === "done") {
      concertData = { ...concertData, ticketStatus: "attended" };
    } else if (concertData.ticketStatus === "attended") {
      concertData = { ...concertData, ticketStatus: "ticket_bought" };
    }
  }

  const isRepeatable = hasOwn(payload, "isRepeatable")
    ? normalizeBooleanValue(
        payload.isRepeatable,
        "El valor de repetible no es válido."
      )
    : false;

  // The rating is validated whenever provided but only persisted when
  // the experience is done (ALG-E07); a new wishlist entry has no prior
  // realization to inherit from (D-E05).
  const rating = normalizeRating(payload.rating);

  return {
    title: context.title,
    categoryId: context.categoryId,
    modalType: context.modalType,
    status,
    startDate,
    endDate,
    daysCount: computeDaysCount(startDate, endDate),
    cost: normalizeCost(payload.cost),
    currency: "EUR",
    rating: status === "done" ? rating : null,
    companions: normalizeOptionalText(
      payload.companions,
      MAX_EXPERIENCE_TEXT,
      "Los compañeros no son válidos."
    ),
    notes: normalizeOptionalText(
      hasOwn(payload, "notes") ? payload.notes : payload.description,
      MAX_EXPERIENCE_TEXT,
      "Las notas no son válidas."
    ),
    imageUrl: normalizeImageUrl(payload.imageUrl),
    isRepeatable,
    travelData,
    concertData,
  };
}

// -------------------------------------------------------------
// Modal type denormalization (D-E03)
// -------------------------------------------------------------

/**
 * Reads the category and returns its `modalType`, falling back to the
 * supplied value or `general` when the category is missing (D-E03).
 *
 * @param {string} uid
 * @param {string} categoryId
 * @param {unknown} fallback
 * @returns {Promise<"travel"|"concert"|"general">}
 */
async function resolveExperienceModalType(uid, categoryId, fallback) {
  const snapshot = await getDoc(categoryRef(uid, categoryId));
  if (snapshot.exists()) {
    const data = snapshot.data() || {};
    if (
      typeof data.modalType === "string" &&
      MODAL_TYPE_VALUES.has(data.modalType.trim())
    ) {
      return data.modalType.trim();
    }
  }

  return (
    normalizeOptionalModalType(fallback) ?? DEFAULT_EXPERIENCE_MODAL_TYPE
  );
}

// -------------------------------------------------------------
// Experiences — reads (ALG-E05, DB-E02, D-E08)
// -------------------------------------------------------------

/**
 * Lists the user's experiences. Only the three DB-E02 server queries
 * are used (ALG-E05, D-E08):
 *
 * - no filter ⇒ whole collection;
 * - status only ⇒ `where(status)` + `orderBy(startDate desc)`;
 * - category only ⇒ `where(categoryId)` + `orderBy(startDate desc)`;
 * - both ⇒ the two equality filters without `orderBy`, sorted in the
 *   client afterwards.
 *
 * @param {{ status?: "wishlist"|"done"|"all", categoryId?: string }} [filters]
 * @returns {Promise<Array<ReturnType<typeof normalizeExperience>>>}
 */
export async function listExperiences(filters = {}) {
  const uid = requireSession();
  const input = requireObject(
    filters,
    "Los filtros de experiencias no son válidos."
  );

  const status = normalizeStatusFilter(input.status);
  const categoryId = normalizeCategoryFilter(input.categoryId);

  const constraints = [];

  if (status !== null && categoryId !== null) {
    constraints.push(where("status", "==", status));
    constraints.push(where("categoryId", "==", categoryId));
  } else if (status !== null) {
    constraints.push(where("status", "==", status));
    constraints.push(orderBy("startDate", "desc"));
  } else if (categoryId !== null) {
    constraints.push(where("categoryId", "==", categoryId));
    constraints.push(orderBy("startDate", "desc"));
  }

  const target =
    constraints.length === 0
      ? experiencesCollectionRef(uid)
      : query(experiencesCollectionRef(uid), ...constraints);

  const snapshot = await getDocs(target);
  return snapshot.docs.map((item) =>
    normalizeExperience({ ...(item.data() || {}), id: item.id })
  );
}

// -------------------------------------------------------------
// Experiences — create, update and delete (DB-E01, DB-E03)
// -------------------------------------------------------------

/**
 * Creates an experience with the DB-E01 defaults. `modalType` is
 * denormalized from the category (D-E03) and `createdAt`/`updatedAt`
 * use `serverTimestamp()`.
 *
 * @param {Record<string, unknown>} input
 * @returns {Promise<ReturnType<typeof normalizeExperience>>}
 */
export async function addExperience(input) {
  const uid = requireSession();
  const payload = requireObject(
    input,
    "Los datos de la experiencia no son válidos."
  );

  const title = requireExperienceTitle(payload.title);
  const categoryId =
    payload.categoryId === null || payload.categoryId === undefined
      ? OTHER_CATEGORY_ID
      : requireCategoryId(payload.categoryId);
  const status =
    payload.status === null || payload.status === undefined
      ? DEFAULT_EXPERIENCE_STATUS
      : requireExperienceStatus(payload.status);
  const modalType = await resolveExperienceModalType(
    uid,
    categoryId,
    payload.modalType
  );

  const data = buildExperienceDoc(payload, {
    title,
    categoryId,
    modalType,
    status,
  });

  data.createdAt = serverTimestamp();
  data.updatedAt = serverTimestamp();

  const ref = await addDoc(experiencesCollectionRef(uid), data);
  return normalizeExperience({ ...data, id: ref.id });
}

/**
 * Applies a partial update. Only the documented DB-E01 fields are
 * accepted; `modalType` is refreshed from the category when the
 * category changes (D-E03) and `updatedAt` is renewed.
 *
 * @param {string} expId
 * @param {Record<string, unknown>} input
 * @returns {Promise<void>}
 */
export async function updateExperience(expId, input) {
  const uid = requireSession();
  const id = requireExperienceId(expId);
  const payload = requireObject(
    input,
    "Los cambios de la experiencia no son válidos."
  );

  const ref = experienceRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new ExperiencesRepositoryError(
      "NOT_FOUND",
      "La experiencia ya no existe."
    );
  }

  const current = normalizeExperience({ ...(snapshot.data() || {}), id });
  const patch = {};

  if (hasOwn(payload, "title")) {
    patch.title = requireExperienceTitle(payload.title);
  }

  let categoryId = current.categoryId;
  if (hasOwn(payload, "categoryId")) {
    categoryId = requireCategoryId(payload.categoryId);
    patch.categoryId = categoryId;
  }

  let modalType = current.modalType;
  if (hasOwn(payload, "categoryId")) {
    modalType = await resolveExperienceModalType(uid, categoryId, modalType);
  } else if (hasOwn(payload, "modalType")) {
    modalType = normalizeOptionalModalType(payload.modalType) ?? modalType;
  }
  if (hasOwn(payload, "categoryId") || hasOwn(payload, "modalType")) {
    patch.modalType = modalType;
  }

  const startDate = hasOwn(payload, "startDate")
    ? normalizeOptionalDate(payload.startDate, "La fecha de inicio no es válida.")
    : current.startDate;
  const endDate = hasOwn(payload, "endDate")
    ? normalizeOptionalDate(payload.endDate, "La fecha de fin no es válida.")
    : current.endDate;

  if (hasOwn(payload, "startDate")) patch.startDate = startDate;
  if (hasOwn(payload, "endDate")) patch.endDate = endDate;
  if (hasOwn(payload, "startDate") || hasOwn(payload, "endDate")) {
    patch.daysCount = computeDaysCount(startDate, endDate);
  }

  if (hasOwn(payload, "cost")) patch.cost = normalizeCost(payload.cost);
  if (hasOwn(payload, "companions")) {
    patch.companions = normalizeOptionalText(
      payload.companions,
      MAX_EXPERIENCE_TEXT,
      "Los compañeros no son válidos."
    );
  }
  if (hasOwn(payload, "notes")) {
    patch.notes = normalizeOptionalText(
      payload.notes,
      MAX_EXPERIENCE_TEXT,
      "Las notas no son válidas."
    );
  }
  if (hasOwn(payload, "imageUrl")) {
    patch.imageUrl = normalizeImageUrl(payload.imageUrl);
  }
  if (hasOwn(payload, "isRepeatable")) {
    patch.isRepeatable = normalizeBooleanValue(
      payload.isRepeatable,
      "El valor de repetible no es válido."
    );
  }

  const typeTouched =
    hasOwn(payload, "categoryId") || hasOwn(payload, "modalType");

  let travelData = current.travelData;
  if (hasOwn(payload, "travelData") || typeTouched) {
    travelData =
      modalType === "travel"
        ? buildTravelData(
            hasOwn(payload, "travelData")
              ? payload.travelData
              : current.travelData
          )
        : null;
  }

  let concertData = current.concertData;
  if (hasOwn(payload, "concertData") || typeTouched) {
    concertData =
      modalType === "concert"
        ? buildConcertData(
            hasOwn(payload, "concertData")
              ? payload.concertData
              : current.concertData
          )
        : null;
  }

  if (hasOwn(payload, "travelData") || typeTouched) {
    patch.travelData = travelData;
  }
  if (hasOwn(payload, "concertData") || typeTouched) {
    patch.concertData = concertData;
  }

  if (hasOwn(payload, "status")) {
    const nextStatus = requireExperienceStatus(payload.status);
    const statusPatch = buildStatusTransitionPatch(
      {
        ...current,
        startDate,
        endDate,
        isRepeatable: hasOwn(payload, "isRepeatable")
          ? patch.isRepeatable
          : current.isRepeatable,
        concertData,
      },
      nextStatus
    );
    Object.assign(patch, statusPatch);
  }

  const finalStatus = hasOwn(payload, "status")
    ? requireExperienceStatus(payload.status)
    : current.status;
  if (
    patch.concertData !== undefined &&
    patch.concertData !== null &&
    finalStatus !== "done" &&
    patch.concertData.ticketStatus === "attended"
  ) {
    // D-E06: pending concerts are always ticket_bought or pending_ticket.
    patch.concertData = {
      ...patch.concertData,
      ticketStatus: "ticket_bought",
    };
  }

  if (hasOwn(payload, "rating")) {
    // The rating is validated whenever provided but only fixed when the
    // experience is done (ALG-E07). On a repeatable wishlist entry the
    // inherited rating is preserved (D-E05); a non-repeatable one drops
    // it, matching the status transition behaviour.
    const nextRating = normalizeRating(payload.rating);
    const finalIsRepeatable = hasOwn(payload, "isRepeatable")
      ? patch.isRepeatable
      : current.isRepeatable;
    if (finalStatus === "done") {
      patch.rating = nextRating;
    } else if (finalIsRepeatable === false) {
      patch.rating = null;
    }
  }

  if (Object.keys(patch).length === 0) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "No hay cambios que guardar."
    );
  }

  patch.updatedAt = serverTimestamp();
  await updateDoc(ref, patch);
}

/**
 * Deletes an experience document.
 *
 * @param {string} expId
 * @returns {Promise<void>}
 */
export async function deleteExperience(expId) {
  const uid = requireSession();
  const id = requireExperienceId(expId);
  await deleteDoc(experienceRef(uid, id));
}

// -------------------------------------------------------------
// Status transitions (ALG-E07, D-E05, D-E06)
// -------------------------------------------------------------

function buildConcertStatusTransition(concertData, nextStatus) {
  if (concertData === null) return null;

  const currentTicketStatus =
    typeof concertData.ticketStatus === "string" &&
    TICKET_STATUS_VALUES.has(concertData.ticketStatus)
      ? concertData.ticketStatus
      : DEFAULT_TICKET_STATUS;

  if (nextStatus === "done") {
    return { ...concertData, ticketStatus: "attended" };
  }

  // D-E06: a pending concert can never stay "attended".
  return {
    ...concertData,
    ticketStatus:
      currentTicketStatus === "attended"
        ? "ticket_bought"
        : currentTicketStatus,
  };
}

/**
 * Computes the ALG-E07 patch for a status transition. Setting the same
 * status is a data no-op; the caller still renews `updatedAt`.
 *
 * @param {ReturnType<typeof normalizeExperience>} current
 * @param {"wishlist"|"done"} nextStatus
 * @returns {Record<string, unknown>}
 */
function buildStatusTransitionPatch(current, nextStatus) {
  const concertData = current.concertData;

  if (current.status === nextStatus) {
    const patch = {};
    if (
      nextStatus === "done" &&
      concertData !== null &&
      concertData.ticketStatus !== "attended"
    ) {
      patch.concertData = { ...concertData, ticketStatus: "attended" };
    }
    return patch;
  }

  const patch = { status: nextStatus };

  if (nextStatus === "done") {
    // Recalculate inclusive days when finishing (ALG-E01).
    patch.daysCount = computeDaysCount(current.startDate, current.endDate);
  } else if (current.isRepeatable === false) {
    // D-E05: non-repeatable experiences lose their rating only.
    patch.rating = null;
  }

  if (concertData !== null) {
    patch.concertData = buildConcertStatusTransition(concertData, nextStatus);
  }

  return patch;
}

/**
 * Moves an experience between `wishlist` and `done` (ALG-E07).
 *
 * - `done` recalculates `daysCount` and forces concerts to `attended`
 *   (D-E06).
 * - `wishlist` clears `rating` only when `isRepeatable` is false (D-E05)
 *   and downgrades an attended concert to `ticket_bought` (D-E06).
 * - Repeating the current status keeps all data untouched.
 * - Every call renews `updatedAt`.
 *
 * @param {string} expId
 * @param {"wishlist"|"done"} status
 * @returns {Promise<void>}
 */
export async function setExperienceStatus(expId, status) {
  const uid = requireSession();
  const id = requireExperienceId(expId);
  const nextStatus = requireExperienceStatus(status);

  const ref = experienceRef(uid, id);
  const snapshot = await getDoc(ref);
  if (!snapshot.exists()) {
    throw new ExperiencesRepositoryError(
      "NOT_FOUND",
      "La experiencia ya no existe."
    );
  }

  const current = normalizeExperience({ ...(snapshot.data() || {}), id });
  const patch = buildStatusTransitionPatch(current, nextStatus);
  patch.updatedAt = serverTimestamp();

  await updateDoc(ref, patch);
}

// -------------------------------------------------------------
// Legacy migration (ALG-E10, D-E11)
// -------------------------------------------------------------

/**
 * Builds the ALG-E10 patch for a legacy document that has no `status`
 * but carries the legacy boolean `done`. Returns null when the document
 * already has a status (or lacks the legacy flag), so a second run does
 * zero writes.
 *
 * @param {Record<string, unknown>} data
 * @returns {Record<string, unknown>|null}
 */
function buildLegacyMigrationPatch(data) {
  const hasStatus =
    typeof data.status === "string" && data.status.trim() !== "";
  if (hasStatus) return null;
  if (typeof data.done !== "boolean") return null;

  const patch = {
    status: data.done ? "done" : "wishlist",
    updatedAt: serverTimestamp(),
  };

  const legacyStartDate =
    toDateOnly(data.startDate) ?? toDateOnly(data.date) ?? null;
  if (!hasOwn(data, "startDate") || data.startDate === null) {
    patch.startDate = legacyStartDate;
  }

  if (
    (!hasOwn(data, "notes") || data.notes === null) &&
    typeof data.description === "string" &&
    data.description.trim() !== ""
  ) {
    patch.notes = data.description.trim();
  }

  if (
    !hasOwn(data, "modalType") ||
    typeof data.modalType !== "string" ||
    !MODAL_TYPE_VALUES.has(data.modalType.trim())
  ) {
    patch.modalType = DEFAULT_EXPERIENCE_MODAL_TYPE;
  }

  if (
    !hasOwn(data, "categoryId") ||
    typeof data.categoryId !== "string" ||
    data.categoryId.trim() === ""
  ) {
    patch.categoryId = OTHER_CATEGORY_ID;
  }

  return patch;
}

/**
 * Idempotent, non-destructive migration of legacy `experiences`
 * documents (ALG-E10, D-E11): documents without `status` and with a
 * boolean `done` receive `status`, `startDate` from `date`, `notes`
 * from `description`, `modalType`, `categoryId` and `updatedAt`. The
 * legacy `done`/`date`/`description` fields are preserved and
 * documents that already have a status are skipped.
 *
 * @returns {Promise<{ migrated: number }>}
 */
export async function migrateLegacyExperiences() {
  const uid = requireSession();
  const snapshot = await getDocs(experiencesCollectionRef(uid));

  const operations = [];

  for (const item of snapshot.docs) {
    const data = item.data() || {};
    const patch = buildLegacyMigrationPatch(data);
    if (patch === null) continue;

    operations.push({
      type: "update",
      ref: item.ref,
      patch,
    });
  }

  await commitOperations(operations, MAX_BATCH_OPERATIONS);
  return { migrated: operations.length };
}

// =============================================================
// Recent artists cache (DB-CACHE-01, REQ-REPO-01)
// =============================================================
//
// Rules for this block:
//   - The collection is flat: `recent_artists` with one document per
//     artist (`artistId` as document id) and `ownerId` as a field.
//   - Every query is scoped with `where("ownerId", "==", uid)` and the
//     writes carry `ownerId`; without a session the repository throws
//     SESSION_EXPIRED (SEC-V03 pattern).
//   - `upsertRecentArtist` uses `set(..., { merge: true })` on the
//     `artistId` document so a repeated artist refreshes `usedAt` and
//     the identity fields without creating a second document.

const MAX_RECENT_ARTISTS_LIMIT = 100;

/**
 * @typedef {object} RecentArtistRecord
 * @property {string} artistId
 * @property {string} name
 * @property {string} normalizedName
 * @property {string} [imageUrl]
 * @property {unknown} usedAt Firestore Timestamp
 * @property {"remote"|"manual"} source
 */

const RECENT_ARTIST_SOURCE_VALUES = new Set(["remote", "manual"]);

function recentArtistsCollectionRef() {
  return collection(db, "recent_artists");
}

/**
 * @param {unknown} artistId
 * @returns {string}
 */
function requireArtistId(artistId) {
  if (typeof artistId !== "string" && typeof artistId !== "number") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador del artista no es válido."
    );
  }
  const id = String(artistId).trim();
  if (id === "" || id.includes("/")) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador del artista no es válido."
    );
  }
  return id;
}

/**
 * @param {string} uid
 * @param {unknown} rawLimit
 * @returns {number}
 */
function requireRecentArtistsLimit(rawLimit) {
  if (rawLimit === null || rawLimit === undefined) return 10;
  if (
    typeof rawLimit !== "number" ||
    !Number.isInteger(rawLimit) ||
    rawLimit < 1
  ) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El límite de artistas recientes no es válido."
    );
  }
  return Math.min(rawLimit, MAX_RECENT_ARTISTS_LIMIT);
}

/**
 * Ensures the requested uid matches the authenticated session so no
 * caller can read or write another owner's cache (SEC-E03, SEC-V03).
 *
 * @param {unknown} uid
 * @returns {string}
 */
function requireCacheOwner(uid) {
  const sessionUid = requireSession();
  if (typeof uid !== "string" || uid.trim() === "") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El identificador del usuario no es válido."
    );
  }
  if (uid.trim() !== sessionUid) {
    throw new ExperiencesRepositoryError(
      "SESSION_EXPIRED",
      "La sesión ha caducado. Vuelve a iniciar sesión."
    );
  }
  return sessionUid;
}

/**
 * Lists the most recently used artists for the owner, newest first
 * (DB-CACHE-01, REQ-REPO-01, AC-REPO-01-a).
 *
 * @param {string} uid
 * @param {number} [maxResults]
 * @returns {Promise<RecentArtistRecord[]>}
 */
export async function getRecentArtists(uid, maxResults = 10) {
  const ownerId = requireCacheOwner(uid);
  const count = requireRecentArtistsLimit(maxResults);

  const snapshot = await getDocs(
    query(
      recentArtistsCollectionRef(),
      where("ownerId", "==", ownerId),
      orderBy("usedAt", "desc"),
      limit(count)
    )
  );

  return snapshot.docs.map((item) => {
    const data = item.data() || {};
    /** @type {RecentArtistRecord} */
    const record = {
      artistId:
        typeof data.artistId === "string" && data.artistId.trim() !== ""
          ? data.artistId
          : item.id,
      name: typeof data.name === "string" ? data.name : "",
      normalizedName:
        typeof data.normalizedName === "string" ? data.normalizedName : "",
      usedAt: data.usedAt,
      source: data.source === "manual" ? "manual" : "remote",
    };
    if (typeof data.imageUrl === "string" && data.imageUrl.trim() !== "") {
      record.imageUrl = data.imageUrl;
    }
    return record;
  });
}

/**
 * Creates or refreshes a cached artist at `recent_artists/{artistId}`
 * with `set(..., { merge: true })`. `usedAt` and the identity fields
 * (`name`, `normalizedName`, `imageUrl` when present) are refreshed on
 * every call without duplicating documents (AC-REPO-01-b).
 *
 * @param {string} uid
 * @param {{ artistId: string|number, name: string, normalizedName: string, imageUrl?: string|null, source?: "remote"|"manual" }} artist
 * @param {unknown} now Firestore Timestamp or compatible value.
 * @returns {Promise<void>}
 */
export async function upsertRecentArtist(uid, artist, now) {
  const ownerId = requireCacheOwner(uid);
  const payload = requireObject(
    artist,
    "Los datos del artista no son válidos."
  );

  const artistId = requireArtistId(payload.artistId);
  if (typeof payload.name !== "string" || payload.name.trim() === "") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El nombre del artista es obligatorio."
    );
  }
  if (typeof payload.normalizedName !== "string") {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "El nombre normalizado del artista no es válido."
    );
  }
  if (now === null || now === undefined) {
    throw new ExperiencesRepositoryError(
      "VALIDATION",
      "La fecha de uso del artista no es válida."
    );
  }

  const source =
    typeof payload.source === "string" &&
    RECENT_ARTIST_SOURCE_VALUES.has(payload.source)
      ? payload.source
      : "remote";

  /** @type {Record<string, unknown>} */
  const data = {
    ownerId,
    artistId,
    name: payload.name,
    normalizedName: payload.normalizedName,
    usedAt: now,
    source,
  };

  if (
    typeof payload.imageUrl === "string" &&
    payload.imageUrl.trim() !== ""
  ) {
    data.imageUrl = payload.imageUrl.trim();
  }

  await setDoc(doc(db, "recent_artists", artistId), data, { merge: true });
}

/**
 * Deletes a cached artist document by its id (AC-REPO-01-c).
 *
 * @param {string} uid
 * @param {string|number} artistId
 * @returns {Promise<void>}
 */
export async function deleteRecentArtist(uid, artistId) {
  requireCacheOwner(uid);
  const id = requireArtistId(artistId);
  await deleteDoc(doc(db, "recent_artists", id));
}
