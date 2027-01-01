// =============================================================
// T-E15 (issue #227) — Suite for `js/experiences/experiencesRepository.js`.
//
// REQ-E11: automated tests in `tests/experiences/*.test.mjs` runnable with
//          `node --test --experimental-test-module-mocks` (pattern of
//          `tests/wishlist/`), against the real repository with the
//          in-memory Firestore double of `tests/experiences/helpers.mjs`
//          (T-E13) which mocks only `js/firebase.js`.
//
// Covered acceptance criteria (specs-delta.md §11):
//   AC-E01  Idempotent seed of the 6 DB-E01 categories with the exact
//           accented Spanish names and 0 writes on the second pass;
//           experience CRUD applies the DB-E01 defaults.
//   AC-E02  Valid slug stored, invalid slug rejected in Spanish with
//           zero writes; system ids rejected without writes; deleting
//           `cat_routes` reassigns the 2 affected experiences to
//           `cat_challenges_other` in one `writeBatch`.
//   AC-E07  Missing title / `rating: 12` rejected in Spanish with zero
//           writes; `imageUrl` accepts a Data URL of exactly
//           120 * 1024 bytes (boundary included) and rejects 130 KB;
//           `setExperienceStatus` rating clearing per `isRepeatable`
//           (D-E05), `done ⇒ attended` and `attended → ticket_bought`
//           invariants (D-E06) and the idempotent same-status no-op.
//   AC-E15  Every read/write path stays under `users/{uid}/…` (owner
//           scope, SEC-E03) and every entry point rejects with
//           SESSION_EXPIRED when the session is missing.
//   AC-E19  `migrateLegacyExperiences` backfills a legacy doc without
//           `status` keeping `done`/`date`/`description`; the second
//           run returns `migrated: 0` with 0 writes; `normalizeExperience`
//           derives `status` from the legacy doc without migrating.
//
// If an assertion fails, the defect is in T-E04/T-E05
// (`js/experiences/experiencesRepository.js`), not here. English
// identifiers/comments; Spanish user-facing messages come from the
// repository itself. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  UID,
  writes,
  batches,
  writeCount,
  writeCountOf,
  batchCount,
  loadRepository,
  resetStore,
  setUser,
  simulateMissingSession,
  seedCategory,
  getCategory,
  hasCategory,
  seedExperience,
  getExperience,
  hasExperience,
  countCategoryDocs,
  countExperienceDocs,
  countUserDocs,
  countRootDocs,
  getRootDoc,
  hasRootDoc,
  isServerTimestamp,
  getDocCalls,
  getDocsCalls,
} from "./helpers.mjs";

import { normalizeExperience } from "../../js/experiences/experiencesState.js";

const repo = await loadRepository();

beforeEach(() => {
  resetStore();
  setUser(UID);
});

/** Local `YYYY-MM-DD` (the same stamp the repository uses for seeds). */
function todayLocalDate(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Fixed local instant used to freeze `Date` in the tests that compare a
 * stored date-only stamp against `todayLocalDate()` at assert time, so a
 * run crossing midnight can never flake (AC-E01). `node:test` restores
 * the real clock automatically when the test finishes.
 */
const FROZEN_NOW = new Date(2026, 5, 15, 12, 0, 0);

/**
 * Asserts a rejected `ExperiencesRepositoryError` with the given code
 * and a Spanish, UI-ready message.
 *
 * @param {"SESSION_EXPIRED"|"VALIDATION"|"NOT_FOUND"} code
 * @param {RegExp} pattern
 */
function isRepoError(code, pattern) {
  return (error) => {
    assert.equal(error.name, "ExperiencesRepositoryError");
    assert.equal(error.code, code);
    assert.match(error.message, pattern, `Spanish message: ${error.message}`);
    return true;
  };
}

// -------------------------------------------------------------
// AC-E01 — idempotent seed of the 6 DB-E01 categories (ALG-E04, D-E02)
// -------------------------------------------------------------

test("AC-E01 · seedExperienceCategories creates the 6 DB-E01 categories with exact accented names and the second pass writes 0 docs", async (t) => {
  // Freeze `Date` so the seed stamps and the assertions share one
  // calendar day even if the run straddles midnight (AC-E01).
  t.mock.timers.enable({ apis: ["Date"], now: FROZEN_NOW });
  await repo.seedExperienceCategories();

  assert.equal(writeCount(), 6, "one setDoc per missing DB-E01 category");
  assert.equal(countCategoryDocs(), 6);

  const categories = await repo.listExperienceCategories();
  assert.equal(categories.length, 6, "the view lists the 6 seed rows");
  assert.deepEqual(
    categories.map((category) => category.id),
    [
      "cat_travel",
      "cat_concerts",
      "cat_routes",
      "cat_gastronomy",
      "cat_sports_shows",
      "cat_challenges_other",
    ],
    "exact DB-E01 ids in display order"
  );
  assert.deepEqual(
    categories.map((category) => category.name),
    [
      "Viajes",
      "Conciertos y Festivales",
      "Rutas y Aventuras",
      "Gastronomía",
      "Deporte y Espectáculos",
      "Retos y Otros",
    ],
    "exact accented Spanish names (D-E02)"
  );
  assert.deepEqual(
    categories.map((category) => category.modalType),
    ["travel", "concert", "general", "general", "general", "general"]
  );
  assert.deepEqual(
    categories.map((category) => category.isSystem),
    [true, true, false, false, false, false],
    "DB-E01 isSystem flags"
  );
  assert.ok(
    categories.every((category) => category.createdAt === todayLocalDate()),
    "createdAt is today's YYYY-MM-DD"
  );
  assert.ok(
    categories.every((category) => typeof category.updatedAt === "string"),
    "updatedAt is a string per the contract (DB-E01)"
  );
  assert.ok(
    categories.every((category) => category.updatedAt === category.createdAt),
    "updatedAt = createdAt on the seed (DB-E01)"
  );

  // A custom category must never be touched by a later seed run.
  seedCategory("cat_custom", {
    id: "cat_custom",
    name: "Mía",
    modalType: "general",
    isSystem: false,
    createdAt: "2020-01-01",
    updatedAt: "2020-01-02",
  });

  await repo.seedExperienceCategories();

  assert.equal(
    writeCount(),
    6,
    "second pass performs 0 writes (seed idempotent, ALG-E04)"
  );
  assert.equal(countCategoryDocs(), 7, "no category is created twice");
  const custom = getCategory("cat_custom");
  assert.equal(custom.name, "Mía");
  assert.equal(custom.updatedAt, "2020-01-02", "existing docs are never modified");
  assert.equal((await repo.listExperienceCategories()).length, 7);
});

// -------------------------------------------------------------
// AC-E01 — experience CRUD with the DB-E01 defaults (D-E03, D-E09)
// -------------------------------------------------------------

test("AC-E01 · add/update/delete experiences apply the DB-E01 defaults", async () => {
  const created = await repo.addExperience({ title: "Escapada a Lisboa" });

  assert.equal(created.title, "Escapada a Lisboa");
  assert.equal(created.categoryId, "cat_challenges_other", "default category");
  assert.equal(created.modalType, "general", "default modal type");
  assert.equal(created.status, "wishlist", "default status");
  assert.equal(created.currency, "EUR", "D-E09 default currency");
  assert.equal(created.isRepeatable, false, "default isRepeatable");
  assert.equal(created.rating, null);
  assert.equal(created.cost, null);
  assert.equal(created.startDate, null);
  assert.equal(created.endDate, null);
  assert.equal(created.daysCount, null);
  assert.equal(created.companions, null);
  assert.equal(created.notes, null);
  assert.equal(created.imageUrl, null);
  assert.equal(created.travelData, null);
  assert.equal(created.concertData, null);
  assert.ok(isServerTimestamp(created.createdAt), "createdAt = serverTimestamp()");
  assert.ok(isServerTimestamp(created.updatedAt), "updatedAt = serverTimestamp()");
  assert.ok(typeof created.id === "string" && created.id !== "", "auto id");
  assert.equal(countExperienceDocs(), 1);
  assert.equal(writeCount(), 1, "exactly one addDoc");

  // D-E03: `modalType` is denormalized from the category on create.
  seedCategory("cat_travel", {
    id: "cat_travel",
    name: "Viajes",
    modalType: "travel",
    isSystem: true,
    createdAt: "2020-01-01",
    updatedAt: "2020-01-01",
  });
  const travel = await repo.addExperience({
    title: "Roma",
    categoryId: "cat_travel",
    travelData: { city: "Roma", countryCode: "it" },
  });
  assert.equal(travel.modalType, "travel", "copied from the category (D-E03)");
  assert.equal(travel.travelData.city, "Roma");
  assert.equal(travel.travelData.countryCode, "IT", "ISO code in uppercase");
  assert.equal(travel.travelData.lat, null);
  assert.equal(countExperienceDocs(), 2);

  // Update: only the patch travels and `updatedAt` is renewed.
  await repo.updateExperience(created.id, { cost: 45.5, notes: "Puente" });
  const updated = getExperience(created.id);
  assert.equal(updated.cost, 45.5);
  assert.equal(updated.notes, "Puente");
  assert.equal(updated.title, "Escapada a Lisboa", "untouched fields stay");
  assert.ok(isServerTimestamp(updated.updatedAt));
  assert.equal(getExperience(travel.id).cost, null, "other docs are untouched");

  const listed = await repo.listExperiences();
  assert.equal(listed.length, 2);

  await repo.deleteExperience(created.id);
  assert.equal(hasExperience(created.id), false, "deleted doc is gone");
  assert.equal(countExperienceDocs(), 1);
});

// -------------------------------------------------------------
// AC-E02 — slug validation without writes (ALG-E04)
// -------------------------------------------------------------

test("AC-E02 · upsertExperienceCategory stores cat_photography and rejects «Fotografía 2» with zero writes", async (t) => {
  // Freeze `Date` so the stored `createdAt` and the assertion share one
  // calendar day even if the run straddles midnight (AC-E01).
  t.mock.timers.enable({ apis: ["Date"], now: FROZEN_NOW });
  const created = await repo.upsertExperienceCategory({
    id: "cat_photography",
    name: "Fotografía",
    modalType: "general",
  });

  assert.equal(created.id, "cat_photography");
  assert.equal(created.name, "Fotografía");
  assert.equal(created.modalType, "general");
  assert.equal(created.isSystem, false, "created from the web ⇒ custom");
  const stored = getCategory("cat_photography");
  assert.equal(stored.name, "Fotografía");
  assert.equal(stored.createdAt, todayLocalDate());
  assert.equal(writeCount(), 1, "exactly one create");

  const afterValidWrite = writeCount();

  // Non-slug id ⇒ Spanish warning and zero writes.
  await assert.rejects(
    repo.upsertExperienceCategory({
      id: "Fotografía 2",
      name: "Otra",
      modalType: "general",
    }),
    isRepoError("VALIDATION", /identificador/)
  );

  // Other non-English/uppercase slugs are rejected the same way.
  for (const invalidId of ["cat_Fotografia", "fotografia", "cat-foto", "cat_", ""]) {
    await assert.rejects(
      repo.upsertExperienceCategory({
        id: invalidId,
        name: "Otra",
        modalType: "general",
      }),
      isRepoError("VALIDATION", /cat_/)
    );
  }

  assert.equal(
    writeCount(),
    afterValidWrite,
    "invalid slug ⇒ zero writes (ALG-E04)"
  );
  assert.equal(hasCategory("Fotografía 2"), false, "nothing was stored");
  assert.equal(countCategoryDocs(), 1, "only the valid category exists");
});

// -------------------------------------------------------------
// AC-E02 — system categories are protected from deletion (ALG-E04)
// -------------------------------------------------------------

test("AC-E02 · deleteExperienceCategory rejects system ids without writes", async () => {
  await repo.seedExperienceCategories();
  const baselineWrites = writeCount();

  await assert.rejects(
    repo.deleteExperienceCategory("cat_travel"),
    isRepoError("VALIDATION", /sistema/)
  );
  await assert.rejects(
    repo.deleteExperienceCategory("cat_concerts"),
    isRepoError("VALIDATION", /sistema/)
  );
  // The upsert path rejects system ids before any read or write.
  await assert.rejects(
    repo.upsertExperienceCategory({
      id: "cat_travel",
      name: "Viajes",
      modalType: "travel",
    }),
    isRepoError("VALIDATION", /sistema/)
  );

  assert.equal(
    writeCount(),
    baselineWrites,
    "zero writes on every system rejection (ALG-E04)"
  );
  assert.ok(hasCategory("cat_travel"), "the system doc is still there");
  assert.ok(hasCategory("cat_concerts"));
  assert.equal(getCategory("cat_travel").name, "Viajes");
  assert.equal(countCategoryDocs(), 6, "no category disappeared");
});

// -------------------------------------------------------------
// AC-E02 — deleting `cat_routes` reassigns its experiences (ALG-E04)
// -------------------------------------------------------------

test("AC-E02 · deleteExperienceCategory reassigns the 2 cat_routes experiences to cat_challenges_other in one batch", async (t) => {
  // Freeze `Date` so the batched `updatedAt` and the assertion share one
  // calendar day even if the run straddles midnight (AC-E01).
  t.mock.timers.enable({ apis: ["Date"], now: FROZEN_NOW });
  await repo.seedExperienceCategories();
  seedExperience("route-1", {
    title: "Ruta del río",
    categoryId: "cat_routes",
    modalType: "general",
    status: "wishlist",
  });
  seedExperience("route-2", {
    title: "Ruta de la sal",
    categoryId: "cat_routes",
    modalType: "general",
    status: "wishlist",
  });
  seedExperience("other-1", {
    title: "Cena de gastronomía",
    categoryId: "cat_gastronomy",
    modalType: "general",
    status: "wishlist",
  });
  const baselineWrites = writeCount();

  const result = await repo.deleteExperienceCategory("cat_routes");

  assert.deepEqual(result, { reassigned: 2 });
  assert.equal(hasCategory("cat_routes"), false, "the category doc disappears");
  assert.equal(getExperience("route-1").categoryId, "cat_challenges_other");
  assert.equal(getExperience("route-2").categoryId, "cat_challenges_other");
  assert.equal(getExperience("route-1").updatedAt, todayLocalDate());
  assert.equal(
    getExperience("other-1").categoryId,
    "cat_gastronomy",
    "unaffected docs keep their category"
  );

  assert.equal(batchCount(), 1, "a single writeBatch holds reassignment + delete");
  assert.deepEqual(batches[0].updates, [
    `users/${UID}/experiences/route-1`,
    `users/${UID}/experiences/route-2`,
  ]);
  assert.deepEqual(batches[0].deletes, [
    `users/${UID}/experience_categories/cat_routes`,
  ]);
  assert.equal(
    writeCount(),
    baselineWrites + 3,
    "2 batched updates + 1 batched delete"
  );
  assert.equal(countCategoryDocs(), 5, "the other 5 seed categories remain");
});

// -------------------------------------------------------------
// AC-E07 — title and rating validation without writes (D-E10, ALG-E07)
// -------------------------------------------------------------

test("AC-E07 · a missing title and rating 12 are rejected in Spanish with zero writes", async () => {
  // Create path.
  await assert.rejects(
    repo.addExperience({ rating: 12 }),
    isRepoError("VALIDATION", /título/)
  );
  await assert.rejects(
    repo.addExperience({ title: "Sin valorar", rating: 12 }),
    isRepoError("VALIDATION", /valoración/)
  );
  assert.equal(writeCount(), 0, "invalid create ⇒ zero writes");
  assert.equal(countExperienceDocs(), 0, "nothing was stored");

  // Edit path (AC-E07: the modal stays open because nothing is written).
  seedExperience("exp-edit", {
    title: "Existente",
    categoryId: "cat_challenges_other",
    modalType: "general",
    status: "wishlist",
  });
  const baselineWrites = writeCount();

  await assert.rejects(
    repo.updateExperience("exp-edit", { title: "" }),
    isRepoError("VALIDATION", /título/)
  );
  await assert.rejects(
    repo.updateExperience("exp-edit", { rating: 12 }),
    isRepoError("VALIDATION", /valoración/)
  );
  await assert.rejects(
    repo.updateExperience("exp-edit", { rating: 0 }),
    isRepoError("VALIDATION", /valoración/)
  );

  assert.equal(
    writeCount(),
    baselineWrites,
    "invalid edit ⇒ zero writes (ALG-E04)"
  );
  assert.equal(getExperience("exp-edit").title, "Existente");
  assert.equal(
    Object.hasOwn(getExperience("exp-edit"), "rating"),
    false,
    "stored doc has no rating field at all after the rejected edits"
  );
  assert.equal(
    writeCountOf("update"),
    0,
    "no update write was recorded for the rejected edits"
  );
});

// -------------------------------------------------------------
// AC-E07 — Data URL ceiling of 120 * 1024 bytes, boundary included
// -------------------------------------------------------------

test("AC-E07 · imageUrl accepts a Data URL of exactly 120*1024 bytes and rejects 130 KB with zero writes", async () => {
  seedExperience("exp-image", {
    title: "Con imagen",
    categoryId: "cat_challenges_other",
    modalType: "general",
    status: "wishlist",
    imageUrl: null,
  });

  const boundaryDataUrl = `data:image/png,${"a".repeat(120 * 1024)}`;
  const oversizedDataUrl = `data:image/png,${"a".repeat(130 * 1024)}`;

  await repo.updateExperience("exp-image", { imageUrl: boundaryDataUrl });
  assert.equal(
    getExperience("exp-image").imageUrl,
    boundaryDataUrl,
    "exactly 120 * 1024 bytes is accepted (boundary included, D-E10)"
  );
  const afterAccept = writeCount();

  await assert.rejects(
    repo.updateExperience("exp-image", { imageUrl: oversizedDataUrl }),
    isRepoError("VALIDATION", /120 KB/)
  );
  assert.equal(
    writeCount(),
    afterAccept,
    "oversized Data URL ⇒ zero writes"
  );
  assert.equal(
    getExperience("exp-image").imageUrl,
    boundaryDataUrl,
    "the stored image is untouched"
  );

  // The same ceiling applies on create.
  await assert.rejects(
    repo.addExperience({ title: "Nueva", imageUrl: oversizedDataUrl }),
    isRepoError("VALIDATION", /120 KB/)
  );
  assert.equal(writeCount(), afterAccept, "invalid create ⇒ zero writes");
  assert.equal(countExperienceDocs(), 1, "only the directly seeded doc exists");
});

// -------------------------------------------------------------
// AC-E07 — base64 Data URL ceiling of 120 * 1024 decoded bytes
// -------------------------------------------------------------

test("AC-E07 · a base64 Data URL of exactly 120*1024 decoded bytes is accepted; oversized or malformed base64 is rejected with zero writes", async () => {
  seedExperience("exp-base64", {
    title: "Con imagen base64",
    categoryId: "cat_challenges_other",
    modalType: "general",
    status: "wishlist",
    imageUrl: null,
  });

  // 163840 base64 chars decode to exactly 163840 * 3 / 4 = 122880 bytes.
  const boundaryBase64 = `data:image/png;base64,${"A".repeat(163840)}`;
  // 163844 base64 chars decode to 122883 bytes, one quantum above the ceiling.
  const oversizedBase64 = `data:image/png;base64,${"A".repeat(163844)}`;
  // 163841 chars is not a multiple of four ⇒ malformed base64 (D-E10).
  const malformedBase64 = `data:image/png;base64,${"A".repeat(163841)}`;

  await repo.updateExperience("exp-base64", { imageUrl: boundaryBase64 });
  assert.equal(
    getExperience("exp-base64").imageUrl,
    boundaryBase64,
    "decoded length exactly 120 * 1024 bytes is accepted (boundary included, D-E10)"
  );
  const afterAccept = writeCount();

  await assert.rejects(
    repo.updateExperience("exp-base64", { imageUrl: oversizedBase64 }),
    isRepoError("VALIDATION", /120 KB/)
  );
  assert.equal(
    writeCount(),
    afterAccept,
    "oversized base64 payload ⇒ zero writes"
  );

  await assert.rejects(
    repo.updateExperience("exp-base64", { imageUrl: malformedBase64 }),
    isRepoError("VALIDATION", /Data URL/)
  );
  assert.equal(
    writeCount(),
    afterAccept,
    "malformed base64 (length % 4 !== 0) ⇒ zero writes"
  );

  assert.equal(
    getExperience("exp-base64").imageUrl,
    boundaryBase64,
    "the stored image is untouched"
  );

  // The same ceiling and the same malformed check apply on create.
  await assert.rejects(
    repo.addExperience({ title: "Nueva grande", imageUrl: oversizedBase64 }),
    isRepoError("VALIDATION", /120 KB/)
  );
  await assert.rejects(
    repo.addExperience({ title: "Nueva malformada", imageUrl: malformedBase64 }),
    isRepoError("VALIDATION", /Data URL/)
  );
  assert.equal(writeCount(), afterAccept, "invalid creates ⇒ zero writes");
  assert.equal(countExperienceDocs(), 1, "only the directly seeded doc exists");
});

// -------------------------------------------------------------
// AC-E07 — setExperienceStatus (ALG-E07, D-E05, D-E06)
// -------------------------------------------------------------

test("AC-E07 · setExperienceStatus clears rating by isRepeatable, forces done⇒attended, downgrades attended→ticket_bought and repeats are no-ops", async () => {
  // D-E05: a non-repeatable experience loses its rating on revert.
  seedExperience("non-repeatable", {
    title: "Clase de cerámica",
    categoryId: "cat_challenges_other",
    modalType: "general",
    status: "done",
    rating: 9,
    isRepeatable: false,
    startDate: "2026-03-10",
    endDate: "2026-03-15",
    daysCount: 6,
  });
  await repo.setExperienceStatus("non-repeatable", "wishlist");
  const reverted = getExperience("non-repeatable");
  assert.equal(reverted.status, "wishlist");
  assert.equal(reverted.rating, null, "D-E05 rating cleared when not repeatable");
  assert.equal(reverted.startDate, "2026-03-10", "dates are kept");
  assert.equal(reverted.daysCount, 6);

  // D-E05: a repeatable experience keeps its rating.
  seedExperience("repeatable", {
    title: "Yoga",
    categoryId: "cat_challenges_other",
    modalType: "general",
    status: "done",
    rating: 8,
    isRepeatable: true,
    startDate: "2026-03-10",
    endDate: "2026-03-15",
    daysCount: 6,
  });
  await repo.setExperienceStatus("repeatable", "wishlist");
  const kept = getExperience("repeatable");
  assert.equal(kept.status, "wishlist");
  assert.equal(kept.rating, 8, "D-E05 rating preserved when repeatable");
  assert.equal(kept.daysCount, 6);

  // D-E06 invariant: marking done forces the concert to attended.
  seedExperience("pending-concert", {
    title: "Concierto pendiente",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    cost: 30,
    concertData: {
      artists: [{ name: "A" }],
      venue: "Sala",
      ticketStatus: "pending_ticket",
    },
  });
  await repo.setExperienceStatus("pending-concert", "done");
  const finished = getExperience("pending-concert");
  assert.equal(finished.status, "done");
  assert.equal(
    finished.concertData.ticketStatus,
    "attended",
    "D-E06 done ⇒ attended"
  );
  assert.equal(finished.daysCount, null, "daysCount recalculated (ALG-E07)");

  // D-E06 reverse: attended downgrades to ticket_bought on wishlist.
  seedExperience("attended-concert", {
    title: "Concierto asistido",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    cost: 30,
    concertData: {
      artists: [{ name: "A" }],
      venue: "Sala",
      ticketStatus: "attended",
    },
  });
  await repo.setExperienceStatus("attended-concert", "wishlist");
  const backToWishlist = getExperience("attended-concert");
  assert.equal(backToWishlist.status, "wishlist");
  assert.equal(
    backToWishlist.concertData.ticketStatus,
    "ticket_bought",
    "D-E06 attended ⇒ ticket_bought"
  );

  // Repeating the current status is a data no-op: only `updatedAt` renews.
  const beforeRepeat = getExperience("pending-concert");
  const writesBeforeRepeat = writeCount();
  await repo.setExperienceStatus("pending-concert", "done");
  const afterRepeat = getExperience("pending-concert");
  const stripUpdatedAt = ({ updatedAt, ...rest }) => rest;
  assert.deepEqual(
    stripUpdatedAt(afterRepeat),
    stripUpdatedAt(beforeRepeat),
    "same status ⇒ no data change"
  );
  assert.equal(
    writeCount(),
    writesBeforeRepeat + 1,
    "only updatedAt is renewed on the no-op"
  );
  assert.ok(isServerTimestamp(afterRepeat.updatedAt));
});

// -------------------------------------------------------------
// AC-E19 — idempotent legacy migration (ALG-E10, D-E11)
// -------------------------------------------------------------

test("AC-E19 · migrateLegacyExperiences backfills the legacy doc keeping done/date/description and the second run migrates 0 with 0 writes", async () => {
  seedExperience("legacy-1", {
    title: "Viaje a Lisboa",
    description: "Puente en mayo",
    date: "2024-05-01",
    done: true,
  });

  const first = await repo.migrateLegacyExperiences();

  assert.deepEqual(first, { migrated: 1 });
  const migrated = getExperience("legacy-1");
  assert.equal(migrated.status, "done");
  assert.equal(migrated.startDate, "2024-05-01", "backfilled from `date`");
  assert.equal(migrated.notes, "Puente en mayo", "backfilled from `description`");
  // Non-destructive: the legacy fields are preserved (D-E11).
  assert.equal(migrated.done, true);
  assert.equal(migrated.date, "2024-05-01");
  assert.equal(migrated.description, "Puente en mayo");
  // Backfilled DB-E01 defaults.
  assert.equal(migrated.modalType, "general");
  assert.equal(migrated.categoryId, "cat_challenges_other");
  assert.ok(isServerTimestamp(migrated.updatedAt));

  assert.equal(batchCount(), 1, "a single writeBatch chunk (ALG-E10)");
  assert.deepEqual(batches[0].updates, [
    `users/${UID}/experiences/legacy-1`,
  ]);
  assert.equal(writeCount(), 1, "exactly one batched update");

  const writesAfterFirstRun = writeCount();
  const second = await repo.migrateLegacyExperiences();

  assert.deepEqual(second, { migrated: 0 }, "second run migrates nothing");
  assert.equal(
    writeCount(),
    writesAfterFirstRun,
    "second run ⇒ 0 writes (idempotent, ALG-E10)"
  );
  assert.equal(batchCount(), 1, "no new batch is committed");
  assert.equal(getExperience("legacy-1").status, "done");
});

// -------------------------------------------------------------
// AC-E19 — normalization derives the legacy status without migrating
// -------------------------------------------------------------

test("AC-E19 · normalizeExperience derives status from the legacy doc without migrating", async () => {
  // A real repository read first, so the traffic counters below start
  // non-zero and the purity check proves `normalizeExperience` adds none.
  await repo.listExperienceCategories();
  const writesBefore = writeCount();
  const batchesBefore = batchCount();
  const getDocsBefore = getDocsCalls.length;
  const getDocBefore = getDocCalls.length;
  assert.ok(getDocsBefore > 0, "baseline read traffic exists");

  const legacy = {
    id: "legacy-2",
    title: "Viaje a Lisboa",
    description: "Puente en mayo",
    date: "2024-05-01",
    done: true,
  };

  const derived = normalizeExperience(legacy);

  assert.equal(derived.status, "done", "the list never shows it as pending");
  assert.equal(derived.startDate, "2024-05-01");
  assert.equal(derived.notes, "Puente en mayo");
  assert.equal(derived.daysCount, 1);
  // Non-destructive: the legacy fields survive normalization (D-E11).
  assert.equal(derived.done, true);
  assert.equal(derived.date, "2024-05-01");
  assert.equal(derived.description, "Puente en mayo");
  // Pure read path: normalization adds no migration and no Firestore traffic.
  assert.equal(writeCount(), writesBefore, "normalization never writes");
  assert.equal(batchCount(), batchesBefore, "normalization never batches");
  assert.equal(getDocsCalls.length, getDocsBefore, "no extra queries");
  assert.equal(getDocCalls.length, getDocBefore, "no extra document reads");
});

// -------------------------------------------------------------
// AC-E15 — owner-scoped routes and SESSION_EXPIRED (SEC-E03)
// -------------------------------------------------------------

test("AC-E15 · every route stays under users/{uid}/ and all entry points reject with SESSION_EXPIRED without a session", async () => {
  await repo.seedExperienceCategories();
  await repo.upsertExperienceCategory({
    id: "cat_photography",
    name: "Fotografía",
    modalType: "general",
  });
  await repo.renameExperienceCategory("cat_photography", "Fotos");
  await repo.deleteExperienceCategory("cat_gastronomy");
  const experience = await repo.addExperience({
    title: "Experiencia owner",
    categoryId: "cat_travel",
  });
  await repo.updateExperience(experience.id, { cost: 12.5 });
  await repo.setExperienceStatus(experience.id, "done");
  seedExperience("legacy-owner", {
    title: "Legacy",
    description: "d",
    date: "2024-01-01",
    done: false,
  });
  await repo.migrateLegacyExperiences();
  await repo.listExperienceCategories();
  await repo.listExperiences({ status: "done" });
  await repo.deleteExperience(experience.id);

  assert.ok(writes.length > 0, "some writes happened with a session");
  for (const entry of writes) {
    assert.ok(
      entry.path.startsWith(`users/${UID}/`),
      `write outside the owner scope: ${entry.path}`
    );
  }
  for (const path of getDocCalls) {
    assert.ok(
      path.startsWith(`users/${UID}/`),
      `read outside the owner scope: ${path}`
    );
  }
  for (const call of getDocsCalls) {
    assert.ok(
      call.path.startsWith(`users/${UID}/`),
      `query outside the owner scope: ${call.path}`
    );
  }

  // Another user's bucket is isolated: no data leaks and no writes.
  const ownerExperienceDocs = countUserDocs(UID, "experiences");
  const ownerCategoryDocs = countUserDocs(UID, "experience_categories");
  const writesBeforeForeignRead = writeCount();
  setUser("another-uid");
  assert.deepEqual(await repo.listExperienceCategories(), []);
  assert.deepEqual(await repo.listExperiences(), []);
  assert.equal(
    writeCount(),
    writesBeforeForeignRead,
    "listing as another user writes nothing"
  );
  assert.equal(countUserDocs(UID, "experiences"), ownerExperienceDocs);
  assert.equal(countUserDocs(UID, "experience_categories"), ownerCategoryDocs);
  assert.equal(
    countUserDocs("another-uid", "experiences"),
    0,
    "the foreign experiences bucket holds 0 docs"
  );
  assert.equal(
    countUserDocs("another-uid", "experience_categories"),
    0,
    "the foreign categories bucket holds 0 docs"
  );

  // Every entry point rejects with SESSION_EXPIRED (SEC-E03).
  const entryPoints = [
    ["listExperienceCategories", () => repo.listExperienceCategories()],
    ["seedExperienceCategories", () => repo.seedExperienceCategories()],
    [
      "upsertExperienceCategory",
      () =>
        repo.upsertExperienceCategory({
          id: "cat_prueba",
          name: "Prueba",
          modalType: "general",
        }),
    ],
    [
      "renameExperienceCategory",
      () => repo.renameExperienceCategory("cat_prueba", "Prueba 2"),
    ],
    ["deleteExperienceCategory", () => repo.deleteExperienceCategory("cat_prueba")],
    ["listExperiences", () => repo.listExperiences()],
    ["addExperience", () => repo.addExperience({ title: "Sin sesión" })],
    ["updateExperience", () => repo.updateExperience("exp", { cost: 1 })],
    ["deleteExperience", () => repo.deleteExperience("exp")],
    ["setExperienceStatus", () => repo.setExperienceStatus("exp", "done")],
    ["migrateLegacyExperiences", () => repo.migrateLegacyExperiences()],
  ];

  for (const kind of ["no-user", "no-uid", "blank-uid"]) {
    simulateMissingSession(kind);
    const writesBefore = writeCount();

    for (const [name, run] of entryPoints) {
      await assert.rejects(
        run(),
        isRepoError("SESSION_EXPIRED", /sesión/),
        `${name} must reject with SESSION_EXPIRED (${kind})`
      );
    }

    assert.equal(
      writeCount(),
      writesBefore,
      `no writes without a session (${kind})`
    );
  }
});

// -------------------------------------------------------------
// Recent artists cache — REQ-REPO-01, DB-CACHE-01
// -------------------------------------------------------------

/** Fixed millisecond instants standing in for Firestore Timestamps. */
function ts(millis) {
  return { toMillis: () => millis };
}

const T1 = 1_700_000_000_000;
const T2 = 1_700_000_600_000;
const T3 = 1_700_001_200_000;

/** `NormalizedArtist`-shaped payload (experiencesApiClient contract). */
function cachedArtist(overrides = {}) {
  return {
    artistId: "13",
    name: "Beyoncé",
    normalizedName: "beyonce",
    source: "remote",
    ...overrides,
  };
}

/** The constraint of `kind` issued by the latest `getDocs` call. */
function lastQueryConstraint(kind) {
  const call = getDocsCalls[getDocsCalls.length - 1];
  assert.ok(call, "no getDocs query was recorded");
  const found = call.constraints.find((entry) => entry.kind === kind);
  assert.ok(found, `the query has no ${kind} constraint`);
  return found;
}

// -------------------------------------------------------------
// AC-REPO-01-a — ownerId filter + usedAt desc + limit
// -------------------------------------------------------------

test("AC-REPO-01-a · getRecentArtists queries ownerId, orders usedAt desc and applies the limit", async () => {
  await repo.upsertRecentArtist(UID, cachedArtist({ artistId: "101" }), ts(T1));
  await repo.upsertRecentArtist(UID, cachedArtist({ artistId: "202" }), ts(T2));
  await repo.upsertRecentArtist(UID, cachedArtist({ artistId: "303" }), ts(T3));

  const all = await repo.getRecentArtists(UID);

  // Exact server query: ownerId filter, usedAt desc, default limit 10.
  assert.equal(getDocsCalls[getDocsCalls.length - 1].path, "recent_artists");
  const ownerFilter = lastQueryConstraint("where");
  assert.deepEqual(
    { field: ownerFilter.field, op: ownerFilter.op, value: ownerFilter.value },
    { field: "ownerId", op: "==", value: UID },
    "every cache read is scoped by ownerId"
  );
  const order = lastQueryConstraint("orderBy");
  assert.deepEqual(
    { field: order.field, direction: order.direction },
    { field: "usedAt", direction: "desc" }
  );
  assert.equal(lastQueryConstraint("limit").count, 10, "default limit 10");

  assert.deepEqual(
    all.map((row) => row.artistId),
    ["303", "202", "101"],
    "newest usedAt first"
  );
  assert.deepEqual(
    all.map((row) => row.usedAt.toMillis()),
    [T3, T2, T1]
  );

  // Explicit limit slices the newest rows only.
  const two = await repo.getRecentArtists(UID, 2);
  assert.equal(lastQueryConstraint("limit").count, 2);
  assert.deepEqual(
    two.map((row) => row.artistId),
    ["303", "202"],
    "limit applied after the desc ordering"
  );

  // Another owner never sees this cache: the filter, not the session,
  // is what empties the result (the flat store holds all owners).
  setUser("other-uid");
  assert.deepEqual(await repo.getRecentArtists("other-uid"), []);
  assert.equal(countRootDocs("recent_artists"), 3, "foreign docs are still there");
  setUser(UID);
});

// -------------------------------------------------------------
// AC-REPO-01-b — upsert refreshes the same document (set merge)
// -------------------------------------------------------------

test("AC-REPO-01-b · a later upsert refreshes usedAt and identity fields in the SAME doc without duplicating", async () => {
  await repo.upsertRecentArtist(
    UID,
    cachedArtist({ artistId: "13", imageUrl: "https://img.test/beyonce.jpg" }),
    ts(T1)
  );

  assert.equal(countRootDocs("recent_artists"), 1, "one document after the first write");
  const first = getRootDoc("recent_artists", "13");
  assert.equal(first.ownerId, UID, "the owner travels as a field");
  assert.equal(first.usedAt.toMillis(), T1);
  assert.equal(first.name, "Beyoncé");
  assert.equal(first.imageUrl, "https://img.test/beyonce.jpg");
  assert.equal(writes[writes.length - 1].merge, true, "set(..., { merge: true })");

  await repo.upsertRecentArtist(
    UID,
    cachedArtist({ artistId: "13", name: "Beyoncé feat. Jay-Z", normalizedName: "beyonce feat. jay-z" }),
    ts(T2)
  );

  assert.equal(countRootDocs("recent_artists"), 1, "no duplicate document (AC-REPO-01-b)");
  const second = getRootDoc("recent_artists", "13");
  assert.equal(second.usedAt.toMillis(), T2, "usedAt advanced T1 → T2");
  assert.equal(second.name, "Beyoncé feat. Jay-Z", "identity fields refreshed");
  assert.equal(second.normalizedName, "beyonce feat. jay-z");
  assert.equal(second.ownerId, UID);
  assert.equal(
    second.imageUrl,
    "https://img.test/beyonce.jpg",
    "merge keeps the fields the second payload omits"
  );

  const rows = await repo.getRecentArtists(UID);
  assert.equal(rows.length, 1, "the read still returns a single row");
  assert.equal(rows[0].usedAt.toMillis(), T2);
});

// -------------------------------------------------------------
// AC-REPO-01-c — delete removes the document
// -------------------------------------------------------------

test("AC-REPO-01-c · deleteRecentArtist removes the doc and later reads no longer include it", async () => {
  await repo.upsertRecentArtist(UID, cachedArtist({ artistId: "13" }), ts(T1));
  await repo.upsertRecentArtist(UID, cachedArtist({ artistId: "202" }), ts(T2));
  assert.equal(countRootDocs("recent_artists"), 2);

  await repo.deleteRecentArtist(UID, "13");

  assert.equal(hasRootDoc("recent_artists", "13"), false, "the doc is gone");
  assert.equal(countRootDocs("recent_artists"), 1, "only the sibling doc remains");
  assert.equal(writeCountOf("delete"), 1, "exactly one delete write");

  const rows = await repo.getRecentArtists(UID);
  assert.deepEqual(
    rows.map((row) => row.artistId),
    ["202"],
    "the deleted artist disappears from subsequent reads"
  );

  // The owner scope still holds for the remaining doc.
  setUser("other-uid");
  assert.deepEqual(await repo.getRecentArtists("other-uid"), []);
  setUser(UID);
});

// -------------------------------------------------------------
// AC-REPO-01-a/b/c — SESSION_EXPIRED without a session (SEC-E03)
// -------------------------------------------------------------

test("AC-REPO-01-a/b/c · getRecentArtists, upsertRecentArtist and deleteRecentArtist reject with SESSION_EXPIRED without a session", async () => {
  for (const kind of ["no-user", "no-uid", "blank-uid"]) {
    simulateMissingSession(kind);
    const writesBefore = writeCount();

    await assert.rejects(
      repo.getRecentArtists(UID, 10),
      isRepoError("SESSION_EXPIRED", /sesión/),
      `getRecentArtists must reject with SESSION_EXPIRED (${kind})`
    );
    await assert.rejects(
      repo.upsertRecentArtist(UID, cachedArtist(), ts(T1)),
      isRepoError("SESSION_EXPIRED", /sesión/),
      `upsertRecentArtist must reject with SESSION_EXPIRED (${kind})`
    );
    await assert.rejects(
      repo.deleteRecentArtist(UID, "13"),
      isRepoError("SESSION_EXPIRED", /sesión/),
      `deleteRecentArtist must reject with SESSION_EXPIRED (${kind})`
    );

    assert.equal(writeCount(), writesBefore, `no cache writes without a session (${kind})`);
    assert.equal(countRootDocs("recent_artists"), 0, `nothing cached without a session (${kind})`);
  }
});
