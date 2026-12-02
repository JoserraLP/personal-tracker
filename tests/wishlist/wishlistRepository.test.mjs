// =============================================================
// T-W12 — `js/wishlist/wishlistRepository.js` (REQ-W01, REQ-W02,
// REQ-W04, REQ-W05, DB-W01, SEC-W03, ALG-W02, ALG-W03, ALG-W06,
// ALG-W07, D-W02).
//
// Suite against the real repository with an in-memory Firestore
// double (`helpers.mjs`, `mock.module` of `js/firebase.js`).
// Covered acceptance criteria:
//   AC-W01  Seed of the 10 DB-W01 categories in Spanish and second
//           pass with 0 writes (idempotent seed / ALG-W06).
//   AC-W02  Slug validation: `cat_fotografia` stored, `Fotografía 2`
//           rejected with a Spanish message and zero writes (ALG-W07).
//   AC-W03  Legacy rename `cat_juegos` → `cat_games` migrating the 3
//           items, deleting the old doc, second run is a no-op (D-W02).
//   AC-W04  CRUD with the DB-W01 defaults, patch on edit, delete and
//           summary recalculation.
//   AC-W07  Reverse import: 6 created / 0 skipped on the first run
//           (ALG-W02), 0 created / 6 skipped on the second run.
//   AC-W08  Vinyl promotion with the exact ALG-W03 fields and the item
//           marked `purchased` (also the import idempotency required
//           by the T-W12 coverage list "AC-W07/W08").
//   AC-W09  Second mark is a no-op with zero writes; games/books get
//           `owned:true` + `backlog`/`to_read` + `coverUrl`.
//   AC-W13  Promotion across the 3 libraries writes exactly the
//           ALG-W03 fields; every write path stays under
//           `users/{uid}/…` and a missing session rejects with
//           SESSION_EXPIRED (SEC-W03).
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  UID,
  writes,
  batches,
  writeCount,
  loadRepository,
  resetStore,
  setUser,
  seedCategory,
  getCategory,
  hasCategory,
  countCategoryDocs,
  seedItem,
  getItem,
  hasItem,
  countItemDocs,
  seedLibraryDoc,
  getLibraryDoc,
  changedKeys,
  todayLocalIso,
  baseItemDoc,
  baseCategoryDoc,
  baseVinylDoc,
  baseGameDoc,
  baseBookDoc,
} from "./helpers.mjs";

import { computeWishlistStats } from "../../js/wishlist/wishlistState.js";

const repo = await loadRepository();

beforeEach(() => {
  resetStore();
  setUser(UID);
});

const EXPECTED_SEED_IDS = [
  "cat_clothing",
  "cat_motorcycle",
  "cat_travel",
  "cat_tech",
  "cat_home",
  "cat_other",
  "cat_multimedia",
  "cat_vinyls",
  "cat_games",
  "cat_books",
];

const EXPECTED_SEED_NAMES = [
  "Ropa y calzado",
  "Moto",
  "Viajes",
  "Tecnología",
  "Hogar",
  "Otros",
  "Multimedia",
  "Vinilos",
  "Videojuegos",
  "Libros",
];

// -------------------------------------------------------------
// AC-W01 — idempotent seed of the 10 system categories (DB-W01)
// -------------------------------------------------------------

test("AC-W01 · seed creates the 10 DB-W01 categories in Spanish and the second pass performs 0 writes", async () => {
  await repo.seedWishlistCategories();

  const categories = await repo.listWishlistCategories();
  assert.equal(categories.length, 10, "ten system categories");
  assert.deepEqual(
    categories.map((category) => category.id),
    EXPECTED_SEED_IDS,
    "DB-W01 ids in display order"
  );
  assert.deepEqual(
    categories.map((category) => category.nameEs),
    EXPECTED_SEED_NAMES,
    "Spanish visible names (AC-W01)"
  );
  assert.ok(
    categories.every((category) => category.isSystem === true),
    "every seeded category is isSystem:true"
  );
  assert.ok(
    categories.every(
      (category) => category.createdAt === todayLocalIso()
    ),
    "createdAt is today's YYYY-MM-DD"
  );
  assert.ok(
    categories.every(
      (category) => category.updatedAt === category.createdAt
    ),
    "updatedAt = createdAt on the seed (DB-W01)"
  );
  assert.equal(countCategoryDocs(), 10);
  assert.equal(writeCount(), 10, "one setDoc per missing category");

  // A custom category must never be touched by a later seed run.
  seedCategory(
    "cat_custom",
    baseCategoryDoc({
      id: "cat_custom",
      nameEs: "Mía",
      color: "",
      icon: "",
      isSystem: false,
      createdAt: "2020-01-01",
      updatedAt: "2020-01-02",
    })
  );
  const beforeSecondRun = writeCount();

  // Second entry: zero writes (ALG-W06 / AC-W01).
  await repo.seedWishlistCategories();

  assert.equal(
    writeCount(),
    beforeSecondRun,
    "second pass performs 0 writes (seed idempotent, DB-W01)"
  );
  assert.equal(countCategoryDocs(), 11, "no category is created twice");

  const custom = getCategory("cat_custom");
  assert.equal(custom.nameEs, "Mía");
  assert.equal(custom.isSystem, false);
  assert.equal(custom.updatedAt, "2020-01-02", "existing docs are not modified");

  const afterSecondRun = await repo.listWishlistCategories();
  assert.equal(afterSecondRun.length, 11);
  assert.deepEqual(
    afterSecondRun.slice(0, 10).map((category) => category.id),
    EXPECTED_SEED_IDS,
    "system categories keep their order, customs come last"
  );
});

// -------------------------------------------------------------
// AC-W02 — slug validation without writes (ALG-W07)
// -------------------------------------------------------------

test("AC-W02 · upsertWishlistCategory stores cat_fotografia and rejects «Fotografía 2» with zero writes", async () => {
  await repo.seedWishlistCategories();
  const baselineWrites = writeCount();

  const created = await repo.upsertWishlistCategory({
    id: "cat_fotografia",
    nameEs: "Fotografía",
    color: "#123456",
    icon: "📷",
  });

  assert.equal(created.id, "cat_fotografia");
  assert.equal(created.nameEs, "Fotografía");
  assert.equal(created.color, "#123456");
  assert.equal(created.icon, "📷");
  assert.equal(created.isSystem, false, "created from the web ⇒ custom");
  assert.equal(getCategory("cat_fotografia").nameEs, "Fotografía");
  assert.equal(writeCount(), baselineWrites + 1, "exactly one create");

  const afterValidWrite = writeCount();

  await assert.rejects(
    repo.upsertWishlistCategory({ id: "Fotografía 2", nameEs: "Otra" }),
    (error) => {
      assert.equal(error.name, "WishlistRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.match(
        error.message,
        /identificador/,
        `Spanish message, got: ${error.message}`
      );
      assert.match(error.message, /cat_/);
      return true;
    }
  );
  assert.equal(
    writeCount(),
    afterValidWrite,
    "invalid slug ⇒ zero writes (AC-W02 / ALG-W07)"
  );
  assert.equal(hasCategory("Fotografía 2"), false, "nothing was stored");

  // Other non-English/uppercase slugs are rejected the same way.
  for (const invalidId of ["cat_Fotografia", "fotografia", "cat-foto", ""]) {
    await assert.rejects(
      repo.upsertWishlistCategory({ id: invalidId, nameEs: "Otra" }),
      (error) => error.code === "VALIDATION"
    );
  }
  assert.equal(
    writeCount(),
    afterValidWrite,
    "no invalid slug reaches the database"
  );

  // System ids are protected (ALG-W07).
  await assert.rejects(
    repo.upsertWishlistCategory({ id: "cat_tech", nameEs: "Tecnología" }),
    (error) => {
      assert.equal(error.code, "VALIDATION");
      assert.match(error.message, /categoría del sistema/);
      return true;
    }
  );
  assert.equal(writeCount(), afterValidWrite, "system ids are never written");
  assert.equal(getCategory("cat_tech").nameEs, "Tecnología");
});

// -------------------------------------------------------------
// AC-W03 — legacy rename cat_juegos → cat_games (D-W02)
// -------------------------------------------------------------

test("AC-W03 · renameLegacyGamesCategory migrates the 3 items and the second run changes nothing", async () => {
  seedCategory(
    "cat_juegos",
    baseCategoryDoc({
      id: "cat_juegos",
      nameEs: "Videojuegos",
      color: "#2a9d8f",
      icon: "🎮",
      isSystem: true,
      createdAt: "2019-01-01",
      updatedAt: "2019-01-01",
    })
  );
  seedItem("i1", baseItemDoc({ title: "Juego 1", categoryId: "cat_juegos" }));
  seedItem("i2", baseItemDoc({ title: "Juego 2", categoryId: "cat_juegos" }));
  seedItem("i3", baseItemDoc({ title: "Juego 3", categoryId: "cat_juegos" }));
  seedItem("i4", baseItemDoc({ title: "Otro", categoryId: "cat_other" }));

  await repo.renameLegacyGamesCategory();

  assert.ok(hasCategory("cat_games"), "`cat_games` exists");
  assert.equal(getCategory("cat_games").nameEs, "Videojuegos");
  assert.equal(getCategory("cat_games").isSystem, true);
  assert.ok(!hasCategory("cat_juegos"), "`cat_juegos` is deleted");

  assert.equal(getItem("i1").categoryId, "cat_games");
  assert.equal(getItem("i2").categoryId, "cat_games");
  assert.equal(getItem("i3").categoryId, "cat_games", "the 3 items migrate");
  assert.equal(getItem("i4").categoryId, "cat_other", "other items untouched");
  assert.equal(countCategoryDocs(), 1, "one category document after rename");

  assert.equal(batches.length, 1, "a single writeBatch (D-W02)");
  assert.deepEqual(batches[0].sets, [
    `users/${UID}/wishlist_categories/cat_games`,
  ]);
  assert.deepEqual(batches[0].deletes, [
    `users/${UID}/wishlist_categories/cat_juegos`,
  ]);
  assert.equal(batches[0].updates.length, 3);

  const writesAfterFirstRun = writeCount();

  // Second execution: nothing changes (AC-W03).
  await repo.renameLegacyGamesCategory();

  assert.equal(writeCount(), writesAfterFirstRun, "second run ⇒ 0 writes");
  assert.equal(batches.length, 1, "no new batch is committed");
  assert.ok(hasCategory("cat_games"));
  assert.ok(!hasCategory("cat_juegos"));
  assert.equal(getItem("i1").categoryId, "cat_games");
});

// -------------------------------------------------------------
// AC-W04 — CRUD with the DB-W01 defaults
// -------------------------------------------------------------

test("AC-W04 · add/update/delete apply the DB-W01 defaults and the summary recalculates", async () => {
  const created = await repo.addWishlistItem({
    title: "Auriculares X",
    price: 199.99,
    priority: "high",
  });

  // Explicit DB-W01 defaults (contract 4.1 / DB-W01).
  assert.equal(created.title, "Auriculares X");
  assert.equal(created.price, 199.99);
  assert.equal(created.priority, "high");
  assert.equal(created.currency, "EUR", "D-W05 default currency");
  assert.equal(created.categoryId, "cat_other", "default category");
  assert.equal(created.status, "pending", "default status");
  assert.equal(created.description, null);
  assert.equal(created.url, null);
  assert.equal(created.coverUrl, null);
  assert.equal(created.sourceLibrary, null, "manual add");
  assert.equal(created.sourceId, null);
  assert.equal(created.catalogUrl, null);
  assert.equal(created.purchasedAt, null);
  assert.equal(created.addedAt, todayLocalIso());
  assert.equal(created.updatedAt, todayLocalIso());

  const stored = getItem(created.id);
  assert.equal(stored.title, "Auriculares X");
  assert.equal(stored.currency, "EUR");
  assert.equal(stored.priority, "high");
  assert.equal(stored.status, "pending");

  const other = await repo.addWishlistItem({ title: "Ratón inalámbrico" });
  assert.equal(other.priority, "normal", "default priority (D-W07)");
  assert.equal(other.price, null);
  assert.equal(countItemDocs(), 2);

  // Edit: only the patch travels and `updatedAt` is renewed.
  await repo.updateWishlistItem(created.id, { price: 179.99 });
  assert.equal(getItem(created.id).price, 179.99);
  assert.equal(getItem(created.id).title, "Auriculares X");
  assert.equal(getItem(created.id).addedAt, todayLocalIso());
  assert.equal(getItem(other.id).price, null, "other docs are untouched");

  await repo.updateWishlistItem(created.id, { status: "purchased" });
  assert.equal(getItem(created.id).status, "purchased");

  // Delete: it disappears from the listing.
  await repo.deleteWishlistItem(other.id);
  assert.equal(hasItem(other.id), false, "deleted doc is gone");
  assert.equal(countItemDocs(), 1);

  const items = await repo.listWishlistItems();
  assert.deepEqual(
    items.map((item) => item.id),
    [created.id]
  );

  // The summary is recalculated from the stored documents (AC-W04).
  const stats = computeWishlistStats(items);
  assert.equal(stats.pendingCount, 0, "the edited item is purchased");
  assert.equal(stats.pendingValue, 0);
  assert.equal(stats.purchasedCount, 1);
  assert.equal(stats.purchasedValue, 179.99);

  // Deleting a missing item does not throw (idempotent `deleteDoc`).
  const writesBeforeMissingDelete = writeCount();
  await repo.deleteWishlistItem(other.id);
  assert.equal(hasItem(other.id), false);
  assert.equal(writeCount(), writesBeforeMissingDelete + 1);
  assert.equal(countItemDocs(), 1, "still one document");
});

// -------------------------------------------------------------
// AC-W07 / AC-W08 — reverse import from the 3 libraries (ALG-W02)
// -------------------------------------------------------------

test("AC-W07/AC-W08 · importPendingFromLibraries creates 6 linked items and 0 on the second run", async () => {
  seedLibraryDoc("vinyls", "v1", baseVinylDoc({ title: "Vinilo wishlist 1" }));
  seedLibraryDoc("vinyls", "v2", baseVinylDoc({ title: "Vinilo wishlist 2" }));
  seedLibraryDoc("games", "g1", baseGameDoc({ title: "Juego wishlist 1" }));
  seedLibraryDoc("games", "g2", baseGameDoc({ title: "Juego wishlist 2" }));
  seedLibraryDoc("games", "g3", baseGameDoc({ title: "Juego wishlist 3" }));
  seedLibraryDoc("books", "b1", baseBookDoc({ title: "Libro wishlist 1" }));
  // Noise: already owned docs must never be imported.
  seedLibraryDoc(
    "vinyls",
    "v9",
    baseVinylDoc({ title: "Vinilo comprado", ownershipStatus: "owned" })
  );
  seedLibraryDoc(
    "games",
    "g9",
    baseGameDoc({ title: "Juego comprado", owned: true })
  );

  const first = await repo.importPendingFromLibraries();

  assert.equal(first.created, 6, "2 vinyls + 3 games + 1 book (AC-W07)");
  assert.equal(first.skipped, 0);
  assert.deepEqual(first.perLibrary, {
    vinyls: { created: 2, skipped: 0 },
    games: { created: 3, skipped: 0 },
    books: { created: 1, skipped: 0 },
  });
  assert.equal(countItemDocs(), 6);

  const items = await repo.listWishlistItems();
  assert.deepEqual(
    items.map((item) => `${item.sourceLibrary}:${item.sourceId}`).sort(),
    ["books:b1", "games:g1", "games:g2", "games:g3", "vinyls:v1", "vinyls:v2"],
    "every item is linked by (sourceLibrary, sourceId)"
  );

  const imported = items.find((item) => item.sourceLibrary === "vinyls");
  assert.equal(imported.title, "Vinilo wishlist 1");
  assert.equal(imported.coverUrl, "https://img.test/vinyl.jpg");
  assert.equal(imported.price, null, "ALG-W02 never invents a price");
  assert.equal(imported.categoryId, "cat_other");
  assert.equal(imported.status, "pending");
  assert.equal(imported.currency, "EUR");
  assert.equal(imported.purchasedAt, null);

  const writesAfterFirstRun = writeCount();

  // Second execution ⇒ 0 created, 6 skipped, no duplicates (AC-W07/W08).
  const second = await repo.importPendingFromLibraries();

  assert.equal(second.created, 0, "idempotent import (ALG-W02)");
  assert.equal(second.skipped, 6, "all 6 pairs already exist");
  assert.deepEqual(second.perLibrary, {
    vinyls: { created: 0, skipped: 2 },
    games: { created: 0, skipped: 3 },
    books: { created: 0, skipped: 1 },
  });
  assert.equal(countItemDocs(), 6, "no duplicates after the second run");
  assert.equal(writeCount(), writesAfterFirstRun, "0 writes on the second run");

  const itemIds = (await repo.listWishlistItems()).map((item) => item.id);
  assert.equal(new Set(itemIds).size, 6, "6 distinct ids");
});

// -------------------------------------------------------------
// AC-W08 — vinyl promotion with the exact ALG-W03 fields
// -------------------------------------------------------------

test("AC-W08 · marking a vinyl source item as purchased updates the real vinyl with the exact ALG-W03 fields", async () => {
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({
      title: "Wish You Were Here",
      ownershipStatus: "wishlist",
      acquiredAt: null,
      purchasePrice: null,
      coverUrl: "https://img.test/original.jpg",
    })
  );

  const item = await repo.addWishlistItem({
    title: "Wish You Were Here",
    price: 20.5,
    coverUrl: "https://img.test/wishlist-cover.jpg",
    sourceLibrary: "vinyls",
    sourceId: "v1",
    catalogUrl: "https://catalog.test/v1",
  });

  const before = getLibraryDoc("vinyls", "v1");
  const result = await repo.markWishlistItemPurchased(item.id);

  assert.deepEqual(result, {
    promoted: true,
    library: "vinyls",
    targetAlreadyOwned: false,
  });

  const after = getLibraryDoc("vinyls", "v1");
  assert.deepEqual(
    changedKeys(before, after),
    ["acquiredAt", "coverUrl", "ownershipStatus", "purchasePrice", "updatedAt"],
    "exactly the ALG-W03 vinyl fields change"
  );
  assert.equal(after.ownershipStatus, "owned");
  assert.equal(after.acquiredAt, todayLocalIso(), "acquiredAt = today");
  assert.equal(after.purchasePrice, 20.5, "price copied from the item");
  assert.equal(after.coverUrl, "https://img.test/wishlist-cover.jpg");
  assert.equal(after.title, before.title, "other fields are never touched");
  assert.equal(after.source, before.source);

  const storedItem = getItem(item.id);
  assert.equal(storedItem.status, "purchased");
  assert.equal(storedItem.purchasedAt, todayLocalIso());
  assert.equal(storedItem.updatedAt, todayLocalIso());
  assert.equal(storedItem.price, 20.5, "the price is kept on the item");
});

// -------------------------------------------------------------
// AC-W09 — idempotent promotion and the games/books statuses
// -------------------------------------------------------------

test("AC-W09 · marking the same item again returns promoted:false with zero writes", async () => {
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({ ownershipStatus: "wishlist", acquiredAt: null })
  );
  const item = await repo.addWishlistItem({
    title: "Vinilo repetido",
    price: 15,
    coverUrl: "https://img.test/cover.jpg",
    sourceLibrary: "vinyls",
    sourceId: "v1",
  });

  const first = await repo.markWishlistItemPurchased(item.id);
  assert.equal(first.promoted, true);

  const writesAfterFirstMark = writeCount();
  const vinylAfterFirstMark = getLibraryDoc("vinyls", "v1");

  const second = await repo.markWishlistItemPurchased(item.id);

  assert.deepEqual(
    second,
    { promoted: false, library: "vinyls", targetAlreadyOwned: false },
    "already purchased ⇒ promoted:false (ALG-W03)"
  );
  assert.equal(
    writeCount(),
    writesAfterFirstMark,
    "no write in the item nor in the library"
  );
  assert.deepEqual(
    getLibraryDoc("vinyls", "v1"),
    vinylAfterFirstMark,
    "the library document is byte for byte unchanged"
  );
  assert.equal(getItem(item.id).purchasedAt, todayLocalIso());
});

test("AC-W09 · games become owned+backlog and books owned+to_read with coverUrl", async () => {
  seedLibraryDoc(
    "games",
    "g1",
    baseGameDoc({ owned: false, status: "playing", coverUrl: null })
  );
  seedLibraryDoc(
    "books",
    "b1",
    baseBookDoc({ owned: false, status: "none", coverUrl: null })
  );

  const gameItem = await repo.addWishlistItem({
    title: "Juego deseado",
    coverUrl: "https://img.test/game-cover.jpg",
    sourceLibrary: "games",
    sourceId: "g1",
  });
  const bookItem = await repo.addWishlistItem({
    title: "Libro deseado",
    coverUrl: "https://img.test/book-cover.jpg",
    sourceLibrary: "books",
    sourceId: "b1",
  });

  const gameBefore = getLibraryDoc("games", "g1");
  const gameResult = await repo.markWishlistItemPurchased(gameItem.id);
  assert.deepEqual(gameResult, {
    promoted: true,
    library: "games",
    targetAlreadyOwned: false,
  });
  const gameAfter = getLibraryDoc("games", "g1");
  assert.deepEqual(
    changedKeys(gameBefore, gameAfter),
    ["coverUrl", "owned", "status", "updatedAt"],
    "exact ALG-W03 game fields"
  );
  assert.equal(gameAfter.owned, true);
  assert.equal(gameAfter.status, "backlog");
  assert.equal(gameAfter.coverUrl, "https://img.test/game-cover.jpg");
  assert.equal(gameAfter.title, gameBefore.title, "only ALG-W03 fields");

  const bookBefore = getLibraryDoc("books", "b1");
  const bookResult = await repo.markWishlistItemPurchased(bookItem.id);
  assert.deepEqual(bookResult, {
    promoted: true,
    library: "books",
    targetAlreadyOwned: false,
  });
  const bookAfter = getLibraryDoc("books", "b1");
  assert.deepEqual(
    changedKeys(bookBefore, bookAfter),
    ["coverUrl", "owned", "status", "updatedAt"],
    "exact ALG-W03 book fields"
  );
  assert.equal(bookAfter.owned, true);
  assert.equal(bookAfter.status, "to_read");
  assert.equal(bookAfter.coverUrl, "https://img.test/book-cover.jpg");

  assert.equal(getItem(gameItem.id).status, "purchased");
  assert.equal(getItem(bookItem.id).status, "purchased");

  // Second mark on both: zero writes (AC-W09).
  const writesBeforeSecondMark = writeCount();
  assert.equal((await repo.markWishlistItemPurchased(gameItem.id)).promoted, false);
  assert.equal((await repo.markWishlistItemPurchased(bookItem.id)).promoted, false);
  assert.equal(writeCount(), writesBeforeSecondMark, "second mark ⇒ 0 writes");
});

// -------------------------------------------------------------
// AC-W13 — promotion across the 3 libraries (ALG-W03 exact fields)
// -------------------------------------------------------------

test("AC-W13 · promotion across the three libraries writes exactly the ALG-W03 fields and is idempotent", async () => {
  seedLibraryDoc(
    "vinyls",
    "v1",
    baseVinylDoc({
      ownershipStatus: "wishlist",
      acquiredAt: "2020-05-05",
      coverUrl: null,
    })
  );
  seedLibraryDoc(
    "games",
    "g1",
    baseGameDoc({ owned: false, status: "playing", coverUrl: null })
  );
  seedLibraryDoc(
    "books",
    "b1",
    baseBookDoc({ owned: false, status: "none", coverUrl: null })
  );

  const vinylItem = await repo.addWishlistItem({
    title: "Vinilo",
    price: 12.34,
    coverUrl: "https://img.test/v-cover.jpg",
    sourceLibrary: "vinyls",
    sourceId: "v1",
  });
  const gameItem = await repo.addWishlistItem({
    title: "Juego",
    coverUrl: "https://img.test/g-cover.jpg",
    sourceLibrary: "games",
    sourceId: "g1",
  });
  const bookItem = await repo.addWishlistItem({
    title: "Libro",
    coverUrl: "https://img.test/b-cover.jpg",
    sourceLibrary: "books",
    sourceId: "b1",
  });

  // Vinyl: the existing acquiredAt is preserved (ALG-W03).
  const vinylBefore = getLibraryDoc("vinyls", "v1");
  assert.deepEqual(await repo.markWishlistItemPurchased(vinylItem.id), {
    promoted: true,
    library: "vinyls",
    targetAlreadyOwned: false,
  });
  const vinylAfter = getLibraryDoc("vinyls", "v1");
  assert.deepEqual(
    changedKeys(vinylBefore, vinylAfter),
    ["coverUrl", "ownershipStatus", "purchasePrice", "updatedAt"],
    "vinyl: exactly ALG-W03 (acquiredAt untouched)"
  );
  assert.equal(vinylAfter.acquiredAt, "2020-05-05", "existing acquiredAt wins");
  assert.equal(vinylAfter.ownershipStatus, "owned");
  assert.equal(vinylAfter.purchasePrice, 12.34);

  const gameBefore = getLibraryDoc("games", "g1");
  assert.deepEqual(await repo.markWishlistItemPurchased(gameItem.id), {
    promoted: true,
    library: "games",
    targetAlreadyOwned: false,
  });
  const gameAfter = getLibraryDoc("games", "g1");
  assert.deepEqual(
    changedKeys(gameBefore, gameAfter),
    ["coverUrl", "owned", "status", "updatedAt"],
    "game: exactly ALG-W03"
  );
  assert.equal(gameAfter.status, "backlog");

  const bookBefore = getLibraryDoc("books", "b1");
  assert.deepEqual(await repo.markWishlistItemPurchased(bookItem.id), {
    promoted: true,
    library: "books",
    targetAlreadyOwned: false,
  });
  const bookAfter = getLibraryDoc("books", "b1");
  assert.deepEqual(
    changedKeys(bookBefore, bookAfter),
    ["coverUrl", "owned", "status", "updatedAt"],
    "book: exactly ALG-W03"
  );
  assert.equal(bookAfter.status, "to_read");

  // Idempotency: the second call changes anything nowhere.
  const writesBeforeSecondPass = writeCount();
  const librariesAfterFirstPass = [
    getLibraryDoc("vinyls", "v1"),
    getLibraryDoc("games", "g1"),
    getLibraryDoc("books", "b1"),
  ];
  const expectedSecondPass = [
    [vinylItem.id, "vinyls"],
    [gameItem.id, "games"],
    [bookItem.id, "books"],
  ];
  for (const [itemId, library] of expectedSecondPass) {
    const again = await repo.markWishlistItemPurchased(itemId);
    assert.deepEqual(
      again,
      { promoted: false, library, targetAlreadyOwned: false },
      "second mark ⇒ promoted:false (ALG-W03)"
    );
  }
  assert.equal(writeCount(), writesBeforeSecondPass, "0 writes on pass two");
  assert.deepEqual(
    [
      getLibraryDoc("vinyls", "v1"),
      getLibraryDoc("games", "g1"),
      getLibraryDoc("books", "b1"),
    ],
    librariesAfterFirstPass,
    "the three library documents are unchanged"
  );
});

// -------------------------------------------------------------
// AC-W13 / SEC-W03 — owner-only paths and SESSION_EXPIRED
// -------------------------------------------------------------

test("AC-W13 · SEC-W03 every write path stays under users/{uid}/ and no session rejects with SESSION_EXPIRED", async () => {
  await repo.seedWishlistCategories();
  await repo.addWishlistItem({ title: "Deseo con sesión" });
  await repo.importPendingFromLibraries();

  assert.ok(writes.length > 0, "some writes happened with a session");
  for (const entry of writes) {
    assert.ok(
      entry.path.startsWith(`users/${UID}/`),
      `path out of the owner scope: ${entry.path}`
    );
    assert.ok(
      !entry.path.includes("wishlist/"),
      "the legacy `wishlist` collection is never written (D-W01)"
    );
  }

  setUser(null);
  const isSessionExpired = (error) => {
    assert.equal(error.name, "WishlistRepositoryError");
    assert.equal(error.code, "SESSION_EXPIRED");
    assert.match(error.message, /sesión/, `Spanish message: ${error.message}`);
    return true;
  };

  const writesWithoutSession = writeCount();

  await assert.rejects(repo.listWishlistCategories(), isSessionExpired);
  await assert.rejects(repo.seedWishlistCategories(), isSessionExpired);
  await assert.rejects(repo.renameLegacyGamesCategory(), isSessionExpired);
  await assert.rejects(
    repo.upsertWishlistCategory({ id: "cat_prueba", nameEs: "Prueba" }),
    isSessionExpired
  );
  await assert.rejects(repo.listWishlistItems(), isSessionExpired);
  await assert.rejects(
    repo.addWishlistItem({ title: "Sin sesión" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.updateWishlistItem("i1", { price: 1 }),
    isSessionExpired
  );
  await assert.rejects(repo.deleteWishlistItem("i1"), isSessionExpired);
  await assert.rejects(
    repo.markWishlistItemPurchased("i1"),
    isSessionExpired
  );
  await assert.rejects(repo.importPendingFromLibraries(), isSessionExpired);

  assert.equal(
    writeCount(),
    writesWithoutSession,
    "no writes without a session (SEC-W03)"
  );
  assert.equal(countItemDocs(), 1, "the stored item is still the seeded one");
});
