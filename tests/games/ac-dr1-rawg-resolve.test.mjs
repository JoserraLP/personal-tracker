// =============================================================
// DR-T04 — `js/games/gamesRepository.js` DLC rawgId resolution
// (specs-delta `dlc-rawg-resolve`).
//
// Suite against the real repository with an in-memory Firestore
// double and a mocked games API client (`repository-helpers.mjs`).
// Covered acceptance criteria:
//   AC-DR1  Steam game with `rawgId:null` resolves by title (exact
//           match or single result) and imports the DLCs.
//   AC-DR2  Resolved `rawgId`/`rawgUrl` persisted, personal fields
//           untouched.
//   AC-DR3  No candidate ⇒ zero writes, `imported:false`.
//   AC-DR4  `rawgConfigured=false` ⇒ zero requests, `imported:false`.
//   AC-DR5  Search OK + empty /additions ⇒ import OK with
//           `dlcsSyncedAt` and 0 additions.
//   AC-DR6  `force:true` (importAdditions) also resolves by title.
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
  baseGameDoc,
  baseDlcDoc,
  fakeTimestamp,
  isServerTimestamp,
  setRawgSearchResponse,
  setRawgAdditionsResponse,
  getRawgSearchCalls,
  getRawgAdditionsCalls,
  setRawgConfigured,
  installFetchCounter,
} from "./repository-helpers.mjs";

const repo = await loadRepository();

beforeEach(() => {
  resetStore();
  setUser(UID);
});

// -------------------------------------------------------------
// Fixtures
// -------------------------------------------------------------

/** Steam-imported game without a RAWG id (AC-DR1 precondition). */
function seedSteamGame(overrides = {}) {
  seedGame(
    "steam-730",
    baseGameDoc({
      source: "steam",
      rawgId: null,
      steamAppId: 730,
      title: "Counter-Strike 2",
      titleNormalized: "counter-strike 2",
      rawgUrl: null,
      status: "playing",
      owned: true,
      userRating: 9,
      userReview: "Imprescindible.",
      isFavorite: true,
      collectionIds: ["fps"],
      ...overrides,
    })
  );
}

/** Search page with several results; the exact match is not first. */
function searchPageExactMatch() {
  return {
    page: 1,
    totalPages: 1,
    results: [
      { id: 9999, title: "Counter-Strike: Source" },
      { id: 730, title: "Counter-Strike 2", rawgUrl: "https://rawg.io/games/counter-strike-2" },
      { id: 8888, title: "Counter-Strike 1.6" },
    ],
  };
}

function additionsFixture() {
  return {
    results: [
      { id: 1001, title: "First Expansion", releaseDate: "2023-01-10" },
      { id: 1002, title: "Second Expansion", releaseDate: "2024-03-20" },
    ],
  };
}

// -------------------------------------------------------------
// AC-DR1 — title resolution (exact match, single result), import
// -------------------------------------------------------------

test("AC-DR1 · a Steam game with rawgId:null resolves the exact title match and imports its DLCs", async () => {
  seedSteamGame();
  setRawgSearchResponse(searchPageExactMatch());
  setRawgAdditionsResponse(additionsFixture());

  const result = await repo.ensureDlcsLoaded("steam-730");

  assert.equal(result.imported, true);
  assert.equal(result.added, 2);
  assert.equal(getRawgSearchCalls().length, 1, "exactly one /games search");
  assert.equal(getRawgAdditionsCalls().length, 1);
  assert.equal(
    getRawgAdditionsCalls()[0],
    730,
    "additions are fetched with the resolved rawgId"
  );

  assert.equal(countDlcDocs("steam-730"), 2);
  for (const dlc of result.dlcs) {
    assert.equal(dlc.owned, false, "DLCs default to owned:false");
    assert.equal(dlc.status, "pending");
  }
  assert.equal(getStoredDlc("steam-730", "1001").title, "First Expansion");
  assert.equal(getStoredDlc("steam-730", "1002").title, "Second Expansion");

  const parent = getStoredGame("steam-730");
  assert.equal(parent.dlcCount, 2);
  assert.equal(parent.ownedDlcCount, 0);
  assert.ok(isServerTimestamp(parent.dlcsSyncedAt));
});

test("AC-DR1 · a single unambiguous search result is used as the candidate", async () => {
  seedSteamGame();
  setRawgSearchResponse({
    page: 1,
    totalPages: 1,
    results: [{ id: 4242, title: "CS2 Community Pack", rawgUrl: "https://rawg.io/games/cs2" }],
  });
  setRawgAdditionsResponse(additionsFixture());

  const result = await repo.ensureDlcsLoaded("steam-730");

  assert.equal(result.imported, true);
  assert.equal(result.added, 2);
  assert.equal(getRawgAdditionsCalls()[0], 4242);
  assert.equal(getStoredGame("steam-730").rawgId, 4242);
});

test("AC-DR1 · existing DLCs are never duplicated by a re-import", async () => {
  seedSteamGame();
  seedDlc(
    "steam-730",
    "1001",
    baseDlcDoc({ title: "First Expansion", rawgId: 1001, owned: true })
  );
  setRawgSearchResponse(searchPageExactMatch());
  setRawgAdditionsResponse(additionsFixture());

  const result = await repo.importAdditions("steam-730");

  assert.equal(result.imported, true);
  assert.equal(result.added, 1, "only the missing DLC is created");
  assert.equal(countDlcDocs("steam-730"), 2);

  const kept = getStoredDlc("steam-730", "1001");
  assert.equal(kept.owned, true, "the existing document is preserved");

  const parent = getStoredGame("steam-730");
  assert.equal(parent.dlcCount, 2);
  assert.equal(parent.ownedDlcCount, 1);
});

// -------------------------------------------------------------
// AC-DR2 — resolved rawgId/rawgUrl persisted, personal fields kept
// -------------------------------------------------------------

test("AC-DR2 · the resolved rawgId and rawgUrl are persisted without touching personal fields", async () => {
  seedSteamGame();
  setRawgSearchResponse(searchPageExactMatch());
  setRawgAdditionsResponse(additionsFixture());

  const before = getStoredGame("steam-730");
  await repo.ensureDlcsLoaded("steam-730");

  const after = getStoredGame("steam-730");
  assert.equal(after.rawgId, 730);
  assert.equal(after.rawgUrl, "https://rawg.io/games/counter-strike-2");
  assert.ok(isServerTimestamp(after.updatedAt), "updatedAt is stamped");

  assert.equal(after.status, before.status, "status untouched");
  assert.equal(after.userRating, before.userRating, "userRating untouched");
  assert.equal(after.userReview, before.userReview, "userReview untouched");
  assert.equal(after.isFavorite, before.isFavorite, "isFavorite untouched");
  assert.equal(after.owned, before.owned, "owned untouched");
  assert.deepEqual(after.collectionIds, before.collectionIds);
  assert.equal(countGameDocs(), 1, "no extra game documents");
});

test("AC-DR2 · a candidate without rawgUrl never writes the field", async () => {
  seedSteamGame();
  setRawgSearchResponse({
    page: 1,
    totalPages: 1,
    results: [{ id: 4242, title: "Counter-Strike 2" }],
  });
  setRawgAdditionsResponse({ results: [] });

  await repo.ensureDlcsLoaded("steam-730");

  const after = getStoredGame("steam-730");
  assert.equal(after.rawgId, 4242);
  assert.equal(
    after.rawgUrl,
    null,
    "rawgUrl stays untouched when the candidate has no slug"
  );
});

// -------------------------------------------------------------
// AC-DR3 — no candidate ⇒ zero writes
// -------------------------------------------------------------

test("AC-DR3 · a search with zero results writes nothing and returns imported:false", async () => {
  seedSteamGame();
  setRawgSearchResponse({ page: 1, totalPages: 0, results: [] });
  setRawgAdditionsResponse(additionsFixture());

  const result = await repo.ensureDlcsLoaded("steam-730");

  assert.equal(result.imported, false);
  assert.equal(result.added, 0);
  assert.equal(countDlcDocs("steam-730"), 0);
  assert.equal(batches.length, 0, "zero committed batches");
  assert.equal(getRawgAdditionsCalls().length, 0, "no /additions request");

  const parent = getStoredGame("steam-730");
  assert.equal(parent.rawgId, null, "rawgId is not persisted");
  assert.equal(parent.dlcsSyncedAt, null, "dlcsSyncedAt stays unset");
  assert.equal(parent.dlcCount, 0);
});

test("AC-DR3 · several results without a title match resolve to no candidate", async () => {
  seedSteamGame();
  setRawgSearchResponse({
    page: 1,
    totalPages: 1,
    results: [
      { id: 9001, title: "Counter-Strike: Source" },
      { id: 9002, title: "Counter Strike Online" },
    ],
  });
  setRawgAdditionsResponse(additionsFixture());

  const result = await repo.ensureDlcsLoaded("steam-730");

  assert.equal(result.imported, false);
  assert.equal(result.added, 0);
  assert.equal(countDlcDocs("steam-730"), 0);
  assert.equal(batches.length, 0, "zero committed batches");
  assert.equal(getRawgAdditionsCalls().length, 0);

  const parent = getStoredGame("steam-730");
  assert.equal(parent.rawgId, null);
  assert.equal(parent.dlcsSyncedAt, null);
});

// -------------------------------------------------------------
// AC-DR4 — unconfigured RAWG ⇒ zero requests
// -------------------------------------------------------------

test("AC-DR4 · with rawgConfigured=false a rawgId:null game performs zero requests", async () => {
  const fetchCounter = installFetchCounter();
  try {
    seedSteamGame();
    setRawgConfigured(false);
    setRawgSearchResponse(searchPageExactMatch());
    setRawgAdditionsResponse(additionsFixture());

    const result = await repo.ensureDlcsLoaded("steam-730");

    assert.equal(result.imported, false);
    assert.equal(result.added, 0);
    assert.equal(getRawgSearchCalls().length, 0, "no search request");
    assert.equal(getRawgAdditionsCalls().length, 0, "no additions request");
    assert.equal(fetchCounter.calls.length, 0, "no network fetch at all");
    assert.equal(countDlcDocs("steam-730"), 0);
    assert.equal(getStoredGame("steam-730").rawgId, null);
    assert.equal(getStoredGame("steam-730").dlcsSyncedAt, null);
  } finally {
    fetchCounter.restore();
  }
});

// -------------------------------------------------------------
// AC-DR5 — search OK but empty /additions
// -------------------------------------------------------------

test("AC-DR5 · a successful search with an empty /additions marks dlcsSyncedAt with 0 DLCs", async () => {
  seedSteamGame();
  setRawgSearchResponse(searchPageExactMatch());
  setRawgAdditionsResponse({ results: [] });

  const result = await repo.ensureDlcsLoaded("steam-730");

  assert.equal(result.imported, true);
  assert.equal(result.added, 0);
  assert.equal(result.dlcs.length, 0, "no DLC rows are returned");
  assert.equal(countDlcDocs("steam-730"), 0);

  const parent = getStoredGame("steam-730");
  assert.ok(isServerTimestamp(parent.dlcsSyncedAt), "dlcsSyncedAt is written");
  assert.equal(parent.rawgId, 730, "the resolved rawgId is still persisted");
  assert.equal(parent.dlcCount, 0);
  assert.equal(parent.ownedDlcCount, 0);
});

// -------------------------------------------------------------
// AC-DR6 — force:true also resolves by title
// -------------------------------------------------------------

test("AC-DR6 · importAdditions resolves a rawgId:null game even with dlcsSyncedAt set", async () => {
  seedSteamGame({
    dlcsSyncedAt: fakeTimestamp(1_700_000_000_000),
  });
  setRawgSearchResponse(searchPageExactMatch());
  setRawgAdditionsResponse(additionsFixture());

  const result = await repo.importAdditions("steam-730");

  assert.equal(result.imported, true);
  assert.equal(result.added, 2);
  assert.equal(getRawgSearchCalls().length, 1, "the search resolved the id");
  assert.equal(countDlcDocs("steam-730"), 2);

  const parent = getStoredGame("steam-730");
  assert.equal(parent.rawgId, 730);
  assert.ok(isServerTimestamp(parent.dlcsSyncedAt), "marker refreshed");
  assert.equal(parent.dlcCount, 2);
  assert.equal(parent.ownedDlcCount, 0);
});
