// =============================================================
// T-G18 — `js/games/gamesRepository.js` (REQ-G16, NFR-G06).
//
// Suite against the real repository with an in-memory Firestore
// double and a mocked games API client (`repository-helpers.mjs`).
// Covered acceptance criteria:
//   AC-G07  RAWG upsert without duplicates.
//   AC-G10  Steam sync: max merges, no duplicates.
//   AC-G11  Title-based dedup and personal-field preservation.
//   AC-G19  Multi-collection assignment and batch cleanup.
//   AC-G20  DLC import in one batch with exact counters + retry.
//   AC-G21  Owned toggle recalculates parent counters.
//   AC-G23  Manual DLC notes stored in `userReview`.
//   AC-G34  Cascade delete of the game and its DLCs.
//   AC-SP4  Single-game Steam sync: max merge, personal fields kept.
//   AC-SP5  Never downgrade, title match, no-match/no-write, errors.
//   AC-SP6  Bulk sync counters count created and updated apart.
//   SESSION_EXPIRED without an authenticated session.
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  UID,
  batches,
  loadRepository,
  resetStore,
  setUser,
  seedGame,
  getStoredGame,
  countGameDocs,
  seedDlc,
  getStoredDlc,
  countDlcDocs,
  countCollectionDocs,
  baseGameDoc,
  baseDlcDoc,
  fakeTimestamp,
  isServerTimestamp,
  setOwnedSteamResponse,
  getOwnedSteamCalls,
  setRawgAdditionsResponse,
  setRawgConfigured,
  getRawgAdditionsCalls,
  FakeGamesApiError,
} from "./repository-helpers.mjs";

const repo = await loadRepository();

const STEAM_ID = "76561198000000000";

beforeEach(() => {
  resetStore();
  setUser(UID);
});

// -------------------------------------------------------------
// AC-G07 — RAWG upsert without duplicates
// -------------------------------------------------------------

test("AC-G07 · addFromRawg creates the doc with defaults and re-adding does not duplicate it", async () => {
  const input = {
    id: 5286,
    title: "The Witcher 3: Wild Hunt",
    releaseDate: "2015-05-19",
    genres: ["RPG"],
    platformNames: ["PC"],
    rating: 4.5,
    overview: "Un brujo en busca de Ciri.",
  };

  const id = await repo.addFromRawg(input);
  assert.equal(id, "5286", "the document id is String(rawgId)");
  assert.equal(countGameDocs(), 1);

  const created = getStoredGame("5286");
  assert.equal(created.source, "rawg");
  assert.equal(created.rawgId, 5286);
  assert.equal(created.title, "The Witcher 3: Wild Hunt");
  assert.equal(created.status, "backlog");
  assert.equal(created.owned, false);
  assert.equal(created.isFavorite, false);
  assert.equal(created.playtimeMinutes, 0);
  assert.equal(created.completionCount, 0);
  assert.equal(created.dlcCount, 0);
  assert.equal(created.ownedDlcCount, 0);
  assert.deepEqual(created.collectionIds, []);
  assert.ok(isServerTimestamp(created.addedAt), "addedAt is serverTimestamp()");
  assert.ok(
    isServerTimestamp(created.updatedAt),
    "updatedAt is serverTimestamp()"
  );

  // Simulate a personalised document, then upsert the same RAWG game.
  seedGame("5286", {
    ...created,
    status: "playing",
    userRating: 8.5,
    userReview: "Obra maestra.",
  });

  const again = await repo.addFromRawg({
    ...input,
    title: "The Witcher 3: Wild Hunt — Complete Edition",
    rating: 4.7,
  });

  assert.equal(again, "5286", "returns the existing id");
  assert.equal(countGameDocs(), 1, "no second document");

  const updated = getStoredGame("5286");
  assert.equal(
    updated.status,
    "playing",
    "metadata refresh never overwrites the personal status"
  );
  assert.equal(updated.userRating, 8.5, "personal rating preserved");
  assert.equal(updated.userReview, "Obra maestra.");
  assert.equal(
    updated.title,
    "The Witcher 3: Wild Hunt — Complete Edition",
    "metadata is refreshed"
  );
  assert.equal(updated.rawgRating, 4.7);
});

// -------------------------------------------------------------
// AC-G10 — Steam sync with max merges and 0 duplicates
// -------------------------------------------------------------

test("AC-G10 · syncSteamLibrary merges playtime/lastPlayed with max and imports only the new game", async () => {
  seedGame(
    "steam-730",
    baseGameDoc({
      source: "steam",
      steamAppId: 730,
      title: "Counter-Strike 2",
      titleNormalized: "counter-strike 2",
      owned: true,
      platform: "Steam",
      store: "Steam",
      playtimeMinutes: 100,
      lastPlayedAt: fakeTimestamp(1_600_000_000_000),
    })
  );
  seedGame(
    "manual-celeste",
    baseGameDoc({
      title: "Celeste",
      titleNormalized: "celeste",
      status: "completed",
      userRating: 9,
      playtimeMinutes: 50,
      lastPlayedAt: fakeTimestamp(1_500_000_000_000),
    })
  );

  const snapshot = await repo.listGames();
  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 730,
        name: "Counter-Strike 2",
        playtimeMinutes: 600,
        lastPlayedAt: 1_700_000_000, // epoch seconds
      },
      {
        steamAppId: 504230,
        name: "Celeste",
        playtimeMinutes: 120,
        lastPlayedAt: 1_650_000_000,
      },
      {
        steamAppId: 367520,
        name: "Hollow Knight",
        playtimeMinutes: 30,
        lastPlayedAt: 1_600_000_000,
      },
    ],
  });

  const result = await repo.syncSteamLibrary(STEAM_ID, snapshot);

  assert.deepEqual(result, {
    created: 1,
    updated: 2,
    duplicates: 0,
    failed: 0,
  });
  assert.equal(countGameDocs(), 3, "no duplicate documents were created");

  const cs = getStoredGame("steam-730");
  assert.equal(cs.owned, true);
  assert.equal(cs.playtimeMinutes, 600, "playtime uses max(current, incoming)");
  assert.equal(
    cs.lastPlayedAt.toMillis(),
    1_700_000_000_000,
    "lastPlayedAt uses max(current, incoming)"
  );

  const celeste = getStoredGame("manual-celeste");
  assert.equal(celeste.steamAppId, 504230);
  assert.equal(celeste.owned, true);
  assert.equal(celeste.playtimeMinutes, 120);
  assert.equal(celeste.status, "completed", "personal status preserved");
  assert.equal(celeste.userRating, 9, "personal rating preserved");
  assert.equal(celeste.source, "manual", "source stays intact");
  assert.throws(
    () => getStoredGame("steam-504230"),
    "no steam-504230 duplicate is created"
  );

  const hollow = getStoredGame("steam-367520");
  assert.equal(hollow.source, "steam");
  assert.equal(hollow.steamAppId, 367520);
  assert.equal(hollow.status, "backlog");
  assert.equal(hollow.owned, true);
  assert.equal(hollow.platform, "Steam");
  assert.equal(hollow.store, "Steam");
});

// -------------------------------------------------------------
// AC-G11 — title dedup and immutable identity/personal fields
// -------------------------------------------------------------

test("AC-G11 · a Steam game matching by title updates the manual doc and keeps its id/source", async () => {
  seedGame(
    "manual-celeste",
    baseGameDoc({
      title: "Celeste",
      titleNormalized: "celeste",
      status: "playing",
      userRating: 8,
    })
  );

  const snapshot = await repo.listGames();
  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 504230,
        name: "Celeste",
        playtimeMinutes: 90,
        lastPlayedAt: 1_650_000_000,
      },
    ],
  });

  const result = await repo.syncSteamLibrary(STEAM_ID, snapshot);

  assert.deepEqual(result, {
    created: 0,
    updated: 1,
    duplicates: 0,
    failed: 0,
  });
  assert.equal(countGameDocs(), 1, "the manual doc is reused");
  assert.throws(
    () => getStoredGame("steam-504230"),
    "no steam-<appId> doc is created"
  );

  const doc = getStoredGame("manual-celeste");
  assert.equal(doc.steamAppId, 504230, "identity is consolidated in steamAppId");
  assert.equal(doc.owned, true);
  assert.equal(doc.source, "manual", "source remains untouched");
  assert.equal(doc.status, "playing", "personal status preserved");
  assert.equal(doc.userRating, 8, "personal rating preserved");
});

test("AC-G11 · re-adding by rawgId preserves the id, source and personal fields", async () => {
  await repo.addFromRawg({ id: 5286, title: "The Witcher 3" });
  const original = getStoredGame("5286");
  seedGame("5286", {
    ...original,
    status: "completed",
    userRating: 9,
  });

  const id = await repo.addFromRawg({
    id: 5286,
    title: "The Witcher 3: Wild Hunt",
    overview: "Detalle actualizado.",
  });

  assert.equal(id, "5286", "the document id is immutable");
  assert.equal(countGameDocs(), 1);
  const doc = getStoredGame("5286");
  assert.equal(doc.source, "rawg", "source stays intact");
  assert.equal(doc.status, "completed", "status is not overwritten");
  assert.equal(doc.userRating, 9, "userRating is not overwritten");
  assert.equal(doc.title, "The Witcher 3: Wild Hunt");
  assert.equal(doc.overview, "Detalle actualizado.");
});

// -------------------------------------------------------------
// AC-G19 — multi-collection assignment and batch cleanup
// -------------------------------------------------------------

test("AC-G19 · a game can belong to several collections and deleting one cleans collectionIds", async () => {
  const soulsId = await repo.createCollection({ name: "Saga Souls" });
  const coopId = await repo.createCollection({ name: "Cooperativo local" });

  seedGame("g1", baseGameDoc({ title: "Dark Souls" }));
  seedGame("g2", baseGameDoc({ title: "It Takes Two" }));
  seedGame("g3", baseGameDoc({ title: "Hollow Knight" }));

  await repo.setCollections("g1", [soulsId, coopId]);
  await repo.setCollections("g2", [soulsId]);

  const ids = (list) => list.map((game) => game.id).sort();

  assert.deepEqual(
    ids(await repo.listGames({ collectionId: soulsId })),
    ["g1", "g2"],
    "the collection filter lists exactly its games"
  );
  assert.deepEqual(
    ids(await repo.listGames({ collectionId: coopId })),
    ["g1"],
    "the game in both collections appears in each filter"
  );
  assert.deepEqual(
    getStoredGame("g1").collectionIds,
    [soulsId, coopId],
    "multi-assignment is persisted"
  );

  const affected = await repo.deleteCollection(soulsId);
  assert.equal(affected, 2);

  assert.equal(countCollectionDocs(), 1, "the collection disappears");
  assert.deepEqual(
    getStoredGame("g1").collectionIds,
    [coopId],
    "only the deleted id is removed"
  );
  assert.deepEqual(
    getStoredGame("g2").collectionIds,
    [],
    "the other assignment is cleaned up"
  );
  assert.deepEqual(
    getStoredGame("g3").collectionIds,
    [],
    "unrelated games are untouched"
  );
});

// -------------------------------------------------------------
// AC-G20 — DLC import in one batch with exact counters
// -------------------------------------------------------------

function additionsFixture() {
  return {
    results: [
      { id: 1001, title: "Hearts of Stone", releaseDate: "2015-10-13" },
      { id: 1002, title: "Blood and Wine", releaseDate: "2016-05-31" },
      { id: 1003, title: "Expansión 3" },
      { id: 1004, title: "Expansión 4" },
    ],
  };
}

test("AC-G20 · importing 4 DLCs uses exactly one batch and sets dlcCount/ownedDlcCount/dlcsSyncedAt", async () => {
  seedGame(
    "5286",
    baseGameDoc({
      source: "rawg",
      rawgId: 5286,
      title: "The Witcher 3",
      titleNormalized: "the witcher 3",
      dlcCount: 0,
      ownedDlcCount: 0,
      dlcsSyncedAt: null,
    })
  );
  setRawgAdditionsResponse(additionsFixture());

  const first = await repo.ensureDlcsLoaded("5286");

  assert.equal(first.imported, true);
  assert.equal(first.added, 4);
  assert.equal(first.dlcs.length, 4);
  assert.equal(countDlcDocs("5286"), 4);

  for (const dlc of first.dlcs) {
    assert.equal(dlc.owned, false);
    assert.equal(dlc.status, "pending");
  }

  const parent = getStoredGame("5286");
  assert.equal(parent.dlcCount, 4);
  assert.equal(parent.ownedDlcCount, 0);
  assert.ok(
    isServerTimestamp(parent.dlcsSyncedAt),
    "dlcsSyncedAt is written after a successful import"
  );

  assert.equal(batches.length, 1, "all four DLCs plus the parent in one batch");
  assert.equal(batches[0].sets.length, 4);
  assert.equal(batches[0].updates.length, 1);

  const callsAfterFirst = getRawgAdditionsCalls().length;
  const second = await repo.ensureDlcsLoaded("5286");

  assert.equal(second.imported, false);
  assert.equal(second.added, 0);
  assert.equal(
    getRawgAdditionsCalls().length,
    callsAfterFirst,
    "reopening the dialog performs 0 new /additions requests"
  );
  assert.equal(countDlcDocs("5286"), 4, "no duplicates on reopen");
});

test("AC-G20 · a failed import writes nothing and importAdditions retries without duplicates", async () => {
  seedGame(
    "5286",
    baseGameDoc({
      source: "rawg",
      rawgId: 5286,
      title: "The Witcher 3",
      titleNormalized: "the witcher 3",
      dlcCount: 0,
      ownedDlcCount: 0,
      dlcsSyncedAt: null,
    })
  );

  let attempt = 0;
  setRawgAdditionsResponse(() => {
    attempt += 1;
    if (attempt === 1) throw new Error("NETWORK");
    return additionsFixture();
  });

  await assert.rejects(repo.ensureDlcsLoaded("5286"), /NETWORK/);

  assert.equal(countDlcDocs("5286"), 0, "failure creates no DLC docs");
  let parent = getStoredGame("5286");
  assert.equal(parent.dlcCount, 0, "dlcCount is not updated on failure");
  assert.equal(parent.ownedDlcCount, 0);
  assert.equal(
    parent.dlcsSyncedAt,
    null,
    "dlcsSyncedAt is not written on failure"
  );

  const retry = await repo.importAdditions("5286");

  assert.equal(retry.imported, true);
  assert.equal(retry.added, 4);
  assert.equal(getRawgAdditionsCalls().length, 2, "exactly one retry request");
  assert.equal(countDlcDocs("5286"), 4, "retry creates the 4 docs once");

  parent = getStoredGame("5286");
  assert.equal(parent.dlcCount, 4);
  assert.equal(parent.ownedDlcCount, 0);
  assert.ok(isServerTimestamp(parent.dlcsSyncedAt));
});

test("AC-G20 · manual games and an unconfigured RAWG client issue 0 /additions requests", async () => {
  seedGame("manual", baseGameDoc({ title: "Juego local", rawgId: null }));
  seedGame(
    "5286",
    baseGameDoc({
      source: "rawg",
      rawgId: 5286,
      title: "The Witcher 3",
      dlcsSyncedAt: null,
    })
  );

  const manual = await repo.ensureDlcsLoaded("manual");

  assert.equal(manual.imported, false);
  assert.equal(manual.added, 0);
  assert.equal(
    getRawgAdditionsCalls().length,
    0,
    "rawgId:null performs 0 /additions requests"
  );

  setRawgConfigured(false);
  const unconfigured = await repo.ensureDlcsLoaded("5286");

  assert.equal(unconfigured.imported, false);
  assert.equal(unconfigured.added, 0);
  assert.equal(
    getRawgAdditionsCalls().length,
    0,
    "isRawgConfigured()===false performs 0 /additions requests"
  );
  assert.equal(countDlcDocs("5286"), 0, "no DLC docs without a RAWG client");
});

// -------------------------------------------------------------
// AC-G21 / NFR-G06 — owned toggle recalculates parent counters
// -------------------------------------------------------------

test("AC-G21 · setDlcOwned recalculates ownedDlcCount in the same batch", async () => {
  seedGame(
    "g1",
    baseGameDoc({
      title: "Horizon Zero Dawn",
      dlcCount: 4,
      ownedDlcCount: 0,
    })
  );
  seedDlc("g1", "d1", baseDlcDoc({ title: "The Frozen Wilds" }));
  seedDlc("g1", "d2", baseDlcDoc({ title: "DLC 2" }));
  seedDlc("g1", "d3", baseDlcDoc({ title: "DLC 3" }));
  seedDlc("g1", "d4", baseDlcDoc({ title: "DLC 4" }));

  const on = await repo.setDlcOwned("g1", "d1", true);

  assert.equal(on.dlcCount, 4);
  assert.equal(on.ownedDlcCount, 1);
  assert.equal(getStoredDlc("g1", "d1").owned, true);
  assert.equal(getStoredGame("g1").ownedDlcCount, 1);
  assert.equal(batches.length, 1, "DLC + parent counters in one batch");
  assert.equal(batches[0].updates.length, 2);

  const off = await repo.setDlcOwned("g1", "d1", false);

  assert.equal(off.ownedDlcCount, 0);
  assert.equal(getStoredDlc("g1", "d1").owned, false);
  assert.equal(getStoredGame("g1").ownedDlcCount, 0);
  assert.equal(
    batches.length,
    2,
    "each toggle commits its own single batch"
  );
});

// -------------------------------------------------------------
// AC-G23 — manual DLC with notes into userReview
// -------------------------------------------------------------

test("AC-G23 · addDlcManual stores notes in userReview with the documented defaults", async () => {
  seedGame("g1", baseGameDoc({ title: "Horizon Zero Dawn" }));

  const dlcId = await repo.addDlcManual("g1", {
    title: "Edición de coleccionista",
    releaseDate: "2025-03-01",
    notes: "Regalo de cumpleaños",
  });

  const doc = getStoredDlc("g1", dlcId);
  assert.equal(doc.title, "Edición de coleccionista");
  assert.equal(doc.releaseDate, "2025-03-01");
  assert.equal(doc.userReview, "Regalo de cumpleaños");
  assert.equal(doc.owned, false);
  assert.equal(doc.status, "pending");
  assert.equal(doc.rawgId, null);

  const parent = getStoredGame("g1");
  assert.equal(parent.dlcCount, 1, "parent counter updated in the same batch");
  assert.equal(parent.ownedDlcCount, 0);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].sets.length, 1);
  assert.equal(batches[0].updates.length, 1);
});

// -------------------------------------------------------------
// AC-G34 — cascade delete of the game and its DLCs
// -------------------------------------------------------------

test("AC-G34 · deleteGame cascades the game and its 4 DLC docs", async () => {
  seedGame("g1", baseGameDoc({ title: "Horizon Zero Dawn" }));
  for (let index = 1; index <= 4; index += 1) {
    seedDlc("g1", `d${index}`, baseDlcDoc({ title: `DLC ${index}` }));
  }

  await repo.deleteGame("g1");

  assert.equal(countGameDocs(), 0, "the game document is deleted");
  assert.equal(countDlcDocs("g1"), 0, "all 4 DLC documents are deleted");
  assert.deepEqual(await repo.listGames(), [], "the library no longer lists it");

  assert.equal(batches.length, 1, "≤400 operations per batch");
  assert.equal(batches[0].deletes.length, 5, "4 DLCs + parent in one batch");
});

// -------------------------------------------------------------
// SESSION_EXPIRED without an authenticated session
// -------------------------------------------------------------

test("SESSION_EXPIRED · every entry point rejects without auth.currentUser", async () => {
  setUser(null);

  const isSessionExpired = (error) =>
    error.name === "GamesRepositoryError" &&
    error.code === "SESSION_EXPIRED";

  // Reads and subscriptions.
  await assert.rejects(repo.listGames(), isSessionExpired);
  await assert.rejects(repo.getGame("g1"), isSessionExpired);
  assert.throws(() => repo.subscribeGames(() => {}), isSessionExpired);
  assert.throws(() => repo.subscribeGame("g1", () => {}), isSessionExpired);
  await assert.rejects(repo.listDlcs("g1"), isSessionExpired);
  assert.throws(() => repo.subscribeDlcs("g1", () => {}), isSessionExpired);
  await assert.rejects(repo.listCollections(), isSessionExpired);
  assert.throws(() => repo.subscribeCollections(() => {}), isSessionExpired);

  // Adds.
  await assert.rejects(
    repo.addManual({ title: "Juego local" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.addFromRawg({ id: 1, title: "The Witcher 3" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.syncSteamLibrary(STEAM_ID, []),
    isSessionExpired
  );
  await assert.rejects(repo.ensureDetailCached("g1"), isSessionExpired);
  await assert.rejects(repo.deleteGame("g1"), isSessionExpired);

  // Game mutations.
  await assert.rejects(repo.setStatus("g1", "playing"), isSessionExpired);
  await assert.rejects(repo.setPlaytime("g1", 10), isSessionExpired);
  await assert.rejects(
    repo.updatePersonal("g1", { userRating: 8 }),
    isSessionExpired
  );
  await assert.rejects(repo.setFavorite("g1", true), isSessionExpired);
  await assert.rejects(repo.setOwned("g1", true), isSessionExpired);
  await assert.rejects(repo.setPlatform("g1", "Steam"), isSessionExpired);
  await assert.rejects(repo.setStore("g1", "Steam"), isSessionExpired);
  await assert.rejects(repo.incrementCompletion("g1"), isSessionExpired);
  await assert.rejects(repo.decrementCompletion("g1"), isSessionExpired);
  await assert.rejects(repo.setCollections("g1", []), isSessionExpired);

  // DLC entry points.
  await assert.rejects(
    repo.ensureDlcsLoaded("g1"),
    isSessionExpired
  );
  await assert.rejects(repo.importAdditions("g1"), isSessionExpired);
  await assert.rejects(
    repo.addDlcManual("g1", { title: "DLC local" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.setDlcOwned("g1", "d1", true),
    isSessionExpired
  );
  await assert.rejects(
    repo.setDlcStatus("g1", "d1", "completed"),
    isSessionExpired
  );
  await assert.rejects(
    repo.setDlcFavorite("g1", "d1", true),
    isSessionExpired
  );
  await assert.rejects(
    repo.updateDlcPersonal("g1", "d1", { userRating: 8 }),
    isSessionExpired
  );
  await assert.rejects(repo.deleteDlc("g1", "d1"), isSessionExpired);

  // Collections entry points.
  await assert.rejects(
    repo.createCollection({ name: "Souls" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.updateCollection("c1", { name: "Souls" }),
    isSessionExpired
  );
  await assert.rejects(repo.deleteCollection("c1"), isSessionExpired);

  assert.equal(batches.length, 0, "no batch may commit without a session");
  assert.equal(countGameDocs(), 0, "no writes without a session");
  assert.equal(countDlcDocs("g1"), 0, "no DLC writes without a session");
  assert.equal(
    countCollectionDocs(),
    0,
    "no collection writes without a session"
  );
});

// -------------------------------------------------------------
// AC-G13 — Steam sync stays atomic when the proxy is offline
// -------------------------------------------------------------

test("AC-G13 · syncSteamLibrary propagates NETWORK and leaves stored docs untouched", async () => {
  const existing = baseGameDoc({
    source: "steam",
    steamAppId: 730,
    title: "Counter-Strike 2",
    owned: true,
    playtimeMinutes: 120,
  });
  seedGame("steam-730", existing);

  setOwnedSteamResponse(() => {
    throw new FakeGamesApiError("NETWORK", "No se pudo conectar.");
  });

  await assert.rejects(
    repo.syncSteamLibrary(STEAM_ID, [existing]),
    (error) => {
      assert.equal(error.name, "GamesApiError");
      assert.equal(error.code, "NETWORK");
      return true;
    }
  );

  assert.equal(batches.length, 0, "an offline sync commits no batch");
  assert.equal(countGameDocs(), 1, "the library keeps its documents");
  assert.deepEqual(
    getStoredGame("steam-730"),
    existing,
    "the stored document is unchanged"
  );
});

// -------------------------------------------------------------
// AC-SP4 — single-game Steam sync: max merge, personal fields kept
// -------------------------------------------------------------

test("AC-SP4 · syncSteamPlaytime merges with max and preserves the personal fields", async () => {
  seedGame(
    "steam-730",
    baseGameDoc({
      source: "steam",
      steamAppId: 730,
      title: "Counter-Strike 2",
      titleNormalized: "counter-strike 2",
      owned: true,
      platform: "Steam",
      store: "Steam",
      playtimeMinutes: 60,
      lastPlayedAt: fakeTimestamp(1_600_000_000_000),
      status: "playing",
      userRating: 8,
      userReview: "Genial",
      isFavorite: true,
      collectionIds: ["favs"],
    })
  );

  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 730,
        name: "Counter-Strike 2",
        playtimeMinutes: 750,
        lastPlayedAt: 1_700_000_000, // epoch seconds
      },
    ],
  });

  const result = await repo.syncSteamPlaytime("steam-730", STEAM_ID);

  assert.deepEqual(result, { updated: true, playtimeMinutes: 750 });

  const doc = getStoredGame("steam-730");
  assert.equal(doc.playtimeMinutes, 750, "max(60, 750) wins");
  assert.equal(doc.owned, true);
  assert.equal(doc.steamAppId, 730);
  assert.equal(
    doc.lastPlayedAt.toMillis(),
    1_700_000_000_000,
    "lastPlayedAt moves to the newer proxy value"
  );
  assert.equal(doc.status, "playing", "personal status preserved");
  assert.equal(doc.userRating, 8, "personal rating preserved");
  assert.equal(doc.userReview, "Genial", "personal review preserved");
  assert.equal(doc.isFavorite, true, "favorite preserved");
  assert.deepEqual(doc.collectionIds, ["favs"], "collections preserved");
  assert.equal(doc.platform, "Steam", "platform untouched");
  assert.equal(doc.store, "Steam", "store untouched");
  assert.ok(
    isServerTimestamp(doc.updatedAt),
    "updatedAt is serverTimestamp()"
  );
});

// -------------------------------------------------------------
// AC-SP5 — never downgrade, title match, no-match/no-write, errors
// -------------------------------------------------------------

test("AC-SP5 · syncSteamPlaytime never downgrades playtime or lastPlayedAt", async () => {
  seedGame(
    "steam-730",
    baseGameDoc({
      source: "steam",
      steamAppId: 730,
      title: "Counter-Strike 2",
      titleNormalized: "counter-strike 2",
      owned: true,
      platform: "Steam",
      store: "Steam",
      playtimeMinutes: 60,
      lastPlayedAt: fakeTimestamp(1_600_000_000_000),
    })
  );

  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 730,
        name: "Counter-Strike 2",
        playtimeMinutes: 30,
        lastPlayedAt: 1_500_000_000, // older than the stored value
      },
    ],
  });

  const result = await repo.syncSteamPlaytime("steam-730", STEAM_ID);

  assert.deepEqual(
    result,
    { updated: true, playtimeMinutes: 60 },
    "max(60, 30) keeps the stored 60"
  );

  const doc = getStoredGame("steam-730");
  assert.equal(doc.playtimeMinutes, 60, "a smaller proxy value never downgrades");
  assert.equal(
    doc.lastPlayedAt.toMillis(),
    1_600_000_000_000,
    "lastPlayedAt does not regress"
  );
});

test("AC-SP5 · syncSteamPlaytime locates a manual game by normalized title", async () => {
  seedGame(
    "manual-celeste",
    baseGameDoc({
      title: "Celeste",
      titleNormalized: "celeste",
      steamAppId: null,
      playtimeMinutes: 0,
    })
  );

  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 504230,
        name: "Celeste",
        playtimeMinutes: 90,
        lastPlayedAt: 1_650_000_000,
      },
    ],
  });

  const result = await repo.syncSteamPlaytime("manual-celeste", STEAM_ID);

  assert.deepEqual(result, { updated: true, playtimeMinutes: 90 });

  const doc = getStoredGame("manual-celeste");
  assert.equal(doc.steamAppId, 504230, "identity is consolidated");
  assert.equal(doc.playtimeMinutes, 90);
  assert.equal(doc.owned, true);
  assert.equal(doc.source, "manual", "source stays intact");
  assert.equal(countGameDocs(), 1, "no steam-504230 duplicate is created");
});

test("AC-SP5 · syncSteamPlaytime without a match returns updated:false and writes nothing", async () => {
  const existing = baseGameDoc({
    source: "steam",
    steamAppId: 730,
    title: "Counter-Strike 2",
    titleNormalized: "counter-strike 2",
    owned: true,
    playtimeMinutes: 60,
  });
  seedGame("steam-730", existing);
  const before = getStoredGame("steam-730");

  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 999,
        name: "Otro juego",
        playtimeMinutes: 10,
        lastPlayedAt: 1_700_000_000,
      },
    ],
  });

  const result = await repo.syncSteamPlaytime("steam-730", STEAM_ID);

  assert.deepEqual(result, { updated: false });
  assert.deepEqual(
    getStoredGame("steam-730"),
    before,
    "the stored document is untouched"
  );
  assert.equal(batches.length, 0, "no writeBatch was committed");
  assert.equal(getOwnedSteamCalls().length, 1, "exactly one /owned request");
});

test("AC-SP5 · syncSteamPlaytime rejects an invalid SteamID, an expired session and a missing game", async () => {
  seedGame(
    "steam-730",
    baseGameDoc({
      source: "steam",
      steamAppId: 730,
      title: "Counter-Strike 2",
      titleNormalized: "counter-strike 2",
      owned: true,
      playtimeMinutes: 60,
    })
  );

  const isApiError = (code) => (error) => {
    assert.equal(error.name, "GamesApiError");
    assert.equal(error.code, code);
    return true;
  };
  const isRepoError = (code) => (error) => {
    assert.equal(error.name, "GamesRepositoryError");
    assert.equal(error.code, code);
    return true;
  };

  await assert.rejects(
    repo.syncSteamPlaytime("steam-730", "abc"),
    isApiError("STEAM_ID_INVALID")
  );
  assert.equal(
    getOwnedSteamCalls().length,
    0,
    "an invalid SteamID never reaches the proxy"
  );

  try {
    setUser(null);
    await assert.rejects(
      repo.syncSteamPlaytime("steam-730", STEAM_ID),
      isRepoError("SESSION_EXPIRED")
    );
  } finally {
    setUser(UID);
  }

  setOwnedSteamResponse({ games: [] });
  await assert.rejects(
    repo.syncSteamPlaytime("ghost", STEAM_ID),
    isRepoError("NOT_FOUND")
  );
  assert.equal(batches.length, 0, "the error paths commit no batch");
  assert.equal(countGameDocs(), 1, "the library keeps its single document");
});

// -------------------------------------------------------------
// AC-SP6 — bulk sync counters count created and updated apart
// -------------------------------------------------------------

test("AC-SP6 · syncSteamLibrary counts created and updated apart in a single batch", async () => {
  seedGame(
    "steam-730",
    baseGameDoc({
      source: "steam",
      steamAppId: 730,
      title: "Counter-Strike 2",
      titleNormalized: "counter-strike 2",
      owned: true,
      platform: "Steam",
      store: "Steam",
      playtimeMinutes: 120,
      lastPlayedAt: fakeTimestamp(1_600_000_000_000),
    })
  );

  const snapshot = await repo.listGames();
  setOwnedSteamResponse({
    games: [
      {
        steamAppId: 730,
        name: "Counter-Strike 2",
        playtimeMinutes: 180,
        lastPlayedAt: 1_700_000_000,
      },
      {
        steamAppId: 620,
        name: "Portal 2",
        playtimeMinutes: 620,
        lastPlayedAt: 1_690_000_000,
      },
    ],
  });

  const result = await repo.syncSteamLibrary(STEAM_ID, snapshot);

  assert.deepEqual(result, {
    created: 1,
    updated: 1,
    duplicates: 0,
    failed: 0,
  });
  assert.equal(countGameDocs(), 2, "the new game joins the existing one");

  const cs = getStoredGame("steam-730");
  assert.equal(cs.playtimeMinutes, 180, "max(120, 180) on the matched doc");

  const portal = getStoredGame("steam-620");
  assert.equal(portal.playtimeMinutes, 620, "the created doc keeps the proxy value");
  assert.equal(portal.owned, true);
  assert.equal(portal.steamAppId, 620);

  assert.equal(batches.length, 1, "update + create travel in one batch");
});
