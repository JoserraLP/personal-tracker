// =============================================================
// T-V18 — `js/vinyls/vinylsRepository.js` (REQ-V17, NFR-V06).
//
// Suite against the real repository with an in-memory Firestore
// double and a mocked vinyls API client (`repository-helpers.mjs`).
// Covered acceptance criteria:
//   AC-V08  Manual add with zero network calls.
//   AC-V09  `dg-…`/`mb-…` ids and the default inventory fields.
//   AC-V10  Dedup merge that never touches personal fields.
//   AC-V11  Idempotent `acquiredAt` transition and preservation.
//   AC-V15  Immediate writes vs the Save block.
//   AC-V20  Note add with `createdAt = serverTimestamp()`.
//   AC-V23  Shelf multi-assignment and batch cleanup.
//   AC-V32  `metadataCachedAt` cache without a second network call.
//   AC-V36  Legacy document backfill on the first write.
//   AC-V39  Lazy notes: zero notes queries when only listing vinyls.
//   AC-V42  Local cover Data URL size guard at the repository boundary.
//   NFR-V06 Cascade delete of notes in batches of ≤400 operations.
//   SESSION_EXPIRED without an authenticated session.
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  UID,
  batches,
  getDocsCalls,
  loadRepository,
  resetStore,
  setUser,
  seedVinyl,
  getStoredVinyl,
  countVinylDocs,
  seedNote,
  getStoredNote,
  countNoteDocs,
  countCollectionDocs,
  getStoredCollection,
  baseVinylDoc,
  fakeTimestamp,
  isServerTimestamp,
  installFetchCounter,
  setDiscogsDetailResponse,
  setMusicBrainzDetailResponse,
  getDiscogsDetailCalls,
  getMusicBrainzDetailCalls,
} from "./repository-helpers.mjs";

const repo = await loadRepository();

beforeEach(() => {
  resetStore();
  setUser(UID);
});

const ids = (list) => list.map((vinyl) => vinyl.id).sort();

function todayLocalIso(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// -------------------------------------------------------------
// AC-V08 — manual add without network
// -------------------------------------------------------------

test("AC-V08 · addManual writes source:manual with an auto id and zero network calls", async () => {
  const network = installFetchCounter();

  try {
    const id = await repo.addManual({
      artist: "Artista local",
      title: "Disco local",
    });

    assert.equal(countVinylDocs(), 1);
    assert.ok(id.length > 0, "an auto id is returned");

    const doc = getStoredVinyl(id);
    assert.equal(doc.source, "manual");
    assert.equal(doc.discogsReleaseId, null);
    assert.equal(doc.mbid, null);
    assert.equal(doc.artist, "Artista local");
    assert.equal(doc.title, "Disco local");
    assert.equal(doc.ownershipStatus, "owned");
    assert.equal(doc.acquiredAt, todayLocalIso());
    assert.equal(doc.currency, "EUR");
    assert.deepEqual(doc.collectionIds, []);
    assert.ok(isServerTimestamp(doc.addedAt), "addedAt is serverTimestamp()");
    assert.ok(
      isServerTimestamp(doc.updatedAt),
      "updatedAt is serverTimestamp()"
    );

    assert.equal(network.calls.length, 0, "0 fetch calls");
    assert.equal(getDiscogsDetailCalls().length, 0);
    assert.equal(getMusicBrainzDetailCalls().length, 0);
  } finally {
    network.restore();
  }
});

// -------------------------------------------------------------
// AC-V09 — dg-/mb- ids and default document fields
// -------------------------------------------------------------

test("AC-V09 · addFromCatalog derives dg-/mb- ids and applies the inventory defaults", async () => {
  const discogsItem = {
    source: "discogs",
    discogsReleaseId: "12345",
    barcode: "0 12345 67890 1",
    artist: "Pink Floyd",
    title: "The Dark Side of the Moon",
    releaseYear: 1973,
    label: "Harvest",
    catalogNumber: "SHVL 804",
    vinylFormat: "LP",
    rpm: 33,
    country: "UK",
    genres: ["Rock", "Psychedelic Rock"],
    coverUrl: "https://img.discogs.com/cover.jpg",
    tracklist: [
      { position: "A1", title: "Speak to Me", duration: "1:30" },
      { position: "A2", title: "Breathe", duration: "2:43" },
    ],
  };

  const dgId = await repo.addFromCatalog(discogsItem);

  assert.equal(dgId, "dg-12345", "discogs id uses dg-<releaseId>");
  assert.equal(countVinylDocs(), 1);

  const dgDoc = getStoredVinyl(dgId);
  assert.equal(dgDoc.source, "discogs");
  assert.equal(dgDoc.discogsReleaseId, "12345");
  assert.equal(dgDoc.barcode, "012345678901", "barcode is normalized");
  assert.equal(dgDoc.ownershipStatus, "owned");
  assert.equal(dgDoc.acquiredAt, todayLocalIso(), "acquiredAt is today");
  assert.equal(dgDoc.currency, "EUR");
  assert.equal(dgDoc.purchasePrice, null);
  assert.equal(dgDoc.estimatedValue, null);
  assert.equal(dgDoc.conditionMedia, "");
  assert.equal(dgDoc.conditionSleeve, "");
  assert.equal(dgDoc.isFavorite, false);
  assert.deepEqual(dgDoc.collectionIds, []);
  assert.equal(dgDoc.decadeId, "1970s");
  assert.deepEqual(
    dgDoc.tracklist.map((entry) => entry.title),
    ["Speak to Me", "Breathe"],
    "the tracklist is imported"
  );
  assert.ok(isServerTimestamp(dgDoc.addedAt));
  assert.ok(isServerTimestamp(dgDoc.updatedAt));

  const mbId = await repo.addFromCatalog({
    source: "musicbrainz",
    mbid: "uuid-1",
    artist: "Massive Attack",
    title: "Mezzanine",
    releaseYear: 1998,
    tracklist: [{ position: "1", title: "Angel", duration: "6:18" }],
  });

  assert.equal(mbId, "mb-uuid-1", "musicbrainz id uses mb-<mbid>");
  assert.equal(countVinylDocs(), 2);

  const mbDoc = getStoredVinyl(mbId);
  assert.equal(mbDoc.source, "musicbrainz");
  assert.equal(mbDoc.mbid, "uuid-1");
  assert.equal(mbDoc.ownershipStatus, "owned");
  assert.equal(mbDoc.currency, "EUR");
  assert.equal(mbDoc.purchasePrice, null);
  assert.equal(mbDoc.isFavorite, false);
  assert.deepEqual(mbDoc.collectionIds, []);
  assert.deepEqual(
    mbDoc.tracklist.map((entry) => entry.title),
    ["Angel"]
  );
});

// -------------------------------------------------------------
// AC-V10 — dedup merge without touching personal fields
// -------------------------------------------------------------

test("AC-V10 · addFromCatalog merges metadata into the barcode match and preserves personal fields", async () => {
  seedVinyl(
    "existing",
    baseVinylDoc({
      source: "discogs",
      discogsReleaseId: "111",
      barcode: "012345678901",
      artist: "Pink Floyd",
      artistNormalized: "pink floyd",
      title: "The Dark Side of the Moon",
      titleNormalized: "the dark side of the moon",
      releaseYear: 1973,
      decadeId: "1970s",
      label: "Harvest",
      ownershipStatus: "wishlist",
      acquiredAt: null,
      purchasePrice: 20.5,
      currency: "EUR",
      estimatedValue: 30,
      conditionMedia: "VG+",
      conditionSleeve: "VG",
      isFavorite: true,
      userRating: 9,
      userReview: "Mi copia de siempre",
      tags: ["clásico"],
      collectionIds: ["shelf-a"],
    })
  );

  const snapshot = await repo.listVinyls();

  const mergedId = await repo.addFromCatalog(
    {
      source: "discogs",
      discogsReleaseId: "222",
      barcode: "0-12345-67890-1",
      artist: "Pink Floyd",
      title: "The Dark Side of the Moon (remaster)",
      releaseYear: 1973,
      label: "Harvest remaster",
      catalogNumber: "NEW-1",
      conditionMedia: "M",
      purchasePrice: 99,
      isFavorite: false,
    },
    snapshot
  );

  assert.equal(mergedId, "existing", "the existing document is updated");
  assert.equal(countVinylDocs(), 1, "no new document is created");

  const doc = getStoredVinyl("existing");
  assert.equal(doc.ownershipStatus, "wishlist", "ownership preserved");
  assert.equal(doc.acquiredAt, null, "acquiredAt preserved");
  assert.equal(doc.purchasePrice, 20.5, "purchasePrice preserved");
  assert.equal(doc.estimatedValue, 30, "estimatedValue preserved");
  assert.equal(doc.conditionMedia, "VG+", "conditionMedia preserved");
  assert.equal(doc.conditionSleeve, "VG", "conditionSleeve preserved");
  assert.equal(doc.isFavorite, true, "favorite preserved");
  assert.equal(doc.userRating, 9, "userRating preserved");
  assert.equal(doc.userReview, "Mi copia de siempre");
  assert.deepEqual(doc.tags, ["clásico"]);
  assert.deepEqual(doc.collectionIds, ["shelf-a"]);

  assert.equal(doc.label, "Harvest remaster", "metadata label merged");
  assert.equal(doc.catalogNumber, "NEW-1", "metadata catalogNumber merged");
  assert.equal(doc.title, "The Dark Side of the Moon (remaster)");
  assert.equal(doc.source, "discogs", "source stays immutable");
});

// -------------------------------------------------------------
// AC-V11 — acquiredAt transition
// -------------------------------------------------------------

test("AC-V11 · entering owned stamps today, repeating is idempotent and leaving owned keeps the date", async () => {
  seedVinyl(
    "v1",
    baseVinylDoc({
      ownershipStatus: "wishlist",
      acquiredAt: null,
      purchasePrice: 15.5,
    })
  );

  await repo.setOwnershipStatus("v1", "owned");
  const acquiredAt = getStoredVinyl("v1").acquiredAt;
  assert.equal(acquiredAt, todayLocalIso(), "today is stamped on entering owned");

  await new Promise((resolve) => setTimeout(resolve, 5));
  await repo.setOwnershipStatus("v1", "owned");
  assert.equal(
    getStoredVinyl("v1").acquiredAt,
    acquiredAt,
    "repeating owned does not change acquiredAt"
  );

  await repo.setOwnershipStatus("v1", "sold");
  assert.equal(
    getStoredVinyl("v1").acquiredAt,
    acquiredAt,
    "leaving owned preserves acquiredAt"
  );
  assert.equal(
    getStoredVinyl("v1").purchasePrice,
    15.5,
    "leaving owned preserves purchasePrice"
  );

  await repo.setOwnershipStatus("v1", "wishlist");
  assert.equal(getStoredVinyl("v1").acquiredAt, acquiredAt);
  assert.equal(getStoredVinyl("v1").purchasePrice, 15.5);
});

// -------------------------------------------------------------
// AC-V15 — immediate writes vs Save block
// -------------------------------------------------------------

test("AC-V15 · status/favorite/conditions/shelves write immediately while dates/prices/rating wait for Save", async () => {
  seedVinyl(
    "v1",
    baseVinylDoc({
      ownershipStatus: "wishlist",
      acquiredAt: null,
      purchasePrice: null,
      userRating: null,
      userReview: null,
      tags: [],
    })
  );

  await repo.setOwnershipStatus("v1", "owned");
  await repo.setFavorite("v1", true);
  await repo.setCondition("v1", {
    conditionMedia: "NM",
    conditionSleeve: "VG+",
  });
  await repo.setCollections("v1", ["shelf-a"]);

  let doc = getStoredVinyl("v1");
  assert.equal(doc.ownershipStatus, "owned", "status written immediately");
  assert.equal(doc.isFavorite, true, "favorite written immediately");
  assert.equal(doc.conditionMedia, "NM", "media condition written immediately");
  assert.equal(
    doc.conditionSleeve,
    "VG+",
    "sleeve condition written immediately"
  );
  assert.deepEqual(doc.collectionIds, ["shelf-a"]);
  assert.equal(doc.purchasePrice, null, "price still waits for Save");
  assert.equal(doc.userRating, null, "rating still waits for Save");
  assert.equal(doc.userReview, null, "review still waits for Save");
  assert.deepEqual(doc.tags, [], "tags still wait for Save");

  await repo.updatePersonal("v1", {
    acquiredAt: "2024-05-01",
    purchasePrice: "20,50",
    currency: "USD",
    estimatedValue: "30",
    userRating: "7,5",
    userReview: "Gran disco",
    tags: "jazz, soul",
  });

  doc = getStoredVinyl("v1");
  assert.equal(doc.acquiredAt, "2024-05-01");
  assert.equal(doc.purchasePrice, 20.5);
  assert.equal(doc.currency, "USD");
  assert.equal(doc.estimatedValue, 30);
  assert.equal(doc.userRating, 7.5);
  assert.equal(doc.userReview, "Gran disco");
  assert.deepEqual(doc.tags, ["jazz", "soul"]);

  await assert.rejects(repo.updatePersonal("v1", {}), (error) => {
    assert.equal(error.name, "VinylsRepositoryError");
    assert.equal(error.code, "VALIDATION");
    assert.equal(error.message, "No hay cambios que guardar.");
    return true;
  });
});

// -------------------------------------------------------------
// AC-V20 — note add with serverTimestamp createdAt
// -------------------------------------------------------------

test("AC-V20 · addNote stores category/trackRef and createdAt as serverTimestamp()", async () => {
  seedVinyl("v1", baseVinylDoc({ title: "Dune" }));

  const noteId = await repo.addNote("v1", {
    content: "Sonido distorsionado en el B2.",
    category: "pressing",
    trackRef: "B2",
  });

  assert.equal(countNoteDocs("v1"), 1);
  const note = getStoredNote("v1", noteId);
  assert.equal(note.category, "pressing");
  assert.equal(note.trackRef, "B2");
  assert.equal(note.content, "Sonido distorsionado en el B2.");
  assert.equal(note.isPinned, false);
  assert.ok(
    isServerTimestamp(note.createdAt),
    "createdAt is serverTimestamp()"
  );

  const listeningId = await repo.addNote("v1", { content: "Primera escucha." });
  assert.equal(getStoredNote("v1", listeningId).category, "listening");
  assert.equal(countNoteDocs("v1"), 2);

  await assert.rejects(
    repo.addNote("v1", { content: "   ", category: "pressing" }),
    (error) => {
      assert.equal(error.name, "VinylsRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.equal(error.message, "Escribe la nota.");
      return true;
    }
  );
  assert.equal(countNoteDocs("v1"), 2, "invalid note is not written");
});

// -------------------------------------------------------------
// AC-V23 — multi-shelf assignment and batch cleanup
// -------------------------------------------------------------

test("AC-V23 · a vinyl may belong to several shelves and deleting one cleans collectionIds in a batch", async () => {
  const classicsId = await repo.createCollection({
    name: "Clásicos pendientes",
  });
  const scifiId = await repo.createCollection({ name: "Ciencia ficción" });

  await assert.rejects(
    repo.createCollection({ name: "  CLÁSICOS   PENDIENTES " }),
    (error) => {
      assert.equal(error.name, "VinylsRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.match(error.message, /Ya existe una estantería/);
      return true;
    }
  );
  assert.equal(countCollectionDocs(), 2, "duplicate name is not created");

  seedVinyl("v1", baseVinylDoc({ title: "Dune" }));
  seedVinyl("v2", baseVinylDoc({ title: "Fundación" }));
  seedVinyl("v3", baseVinylDoc({ title: "Sin estantería" }));

  await repo.setCollections("v1", [classicsId, scifiId]);
  await repo.setCollections("v2", [classicsId]);

  assert.deepEqual(
    ids(await repo.listVinyls({ status: "owned", collectionId: classicsId })),
    ["v1", "v2"],
    "the shelf filter lists exactly its vinyls"
  );
  assert.deepEqual(
    ids(await repo.listVinyls({ status: "owned", collectionId: scifiId })),
    ["v1"],
    "a vinyl in both shelves appears in each filter"
  );
  assert.deepEqual(getStoredVinyl("v1").collectionIds, [classicsId, scifiId]);

  const toggled = await repo.toggleVinylCollection("v3", scifiId);
  assert.deepEqual(toggled.collectionIds, [scifiId]);
  assert.deepEqual(getStoredVinyl("v3").collectionIds, [scifiId]);

  const affected = await repo.deleteCollection(classicsId);

  assert.equal(affected, 2);
  assert.equal(countCollectionDocs(), 1, "the shelf disappears");
  assert.deepEqual(getStoredVinyl("v1").collectionIds, [scifiId]);
  assert.deepEqual(getStoredVinyl("v2").collectionIds, []);
  assert.deepEqual(getStoredVinyl("v3").collectionIds, [scifiId]);

  const lastBatch = batches[batches.length - 1];
  assert.equal(lastBatch.updates.length, 2, "both vinyls are cleaned");
  assert.equal(lastBatch.deletes.length, 1, "the shelf is deleted too");
  const operations =
    lastBatch.sets.length + lastBatch.updates.length + lastBatch.deletes.length;
  assert.ok(operations <= 400, `batch has ${operations} operations`);
});

test("AC-V23 · rename/update a shelf succeeds and a duplicate rename is rejected", async () => {
  const classicsId = await repo.createCollection({ name: "Clásicos" });
  const jazzId = await repo.createCollection({ name: "Jazz" });

  const renamedId = await repo.renameCollection(
    classicsId,
    "Clásicos remasterizados"
  );
  assert.equal(renamedId, classicsId, "the shelf id is preserved");
  assert.equal(
    getStoredCollection(classicsId).name,
    "Clásicos remasterizados",
    "renameCollection updates the name"
  );

  const updatedId = await repo.updateCollection(jazzId, {
    name: "Jazz nuevo",
    description: "Swing y bebop",
  });
  assert.equal(updatedId, jazzId, "updateCollection returns the shelf id");
  assert.equal(getStoredCollection(jazzId).name, "Jazz nuevo");
  assert.equal(getStoredCollection(jazzId).description, "Swing y bebop");

  await assert.rejects(
    repo.renameCollection(jazzId, "  CLÁSICOS   REMASTERIZADOS "),
    (error) => {
      assert.equal(error.name, "VinylsRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.match(error.message, /Ya existe una estantería/);
      return true;
    }
  );
  assert.equal(
    getStoredCollection(jazzId).name,
    "Jazz nuevo",
    "a duplicate rename leaves the original name untouched"
  );
  assert.equal(countCollectionDocs(), 2, "the duplicate rename creates nothing");

  seedVinyl("v1", baseVinylDoc({ collectionIds: [classicsId] }));
  await repo.deleteCollection(classicsId);

  assert.deepEqual(
    getStoredVinyl("v1").collectionIds,
    [],
    "deleting a shelf cleans collectionIds in writeBatch"
  );
  const lastBatch = batches[batches.length - 1];
  assert.equal(lastBatch.updates.length, 1);
  assert.equal(lastBatch.deletes.length, 1);
  const operations =
    lastBatch.sets.length + lastBatch.updates.length + lastBatch.deletes.length;
  assert.ok(operations <= 400, `batch has ${operations} operations`);
});

// -------------------------------------------------------------
// AC-V32 — metadataCachedAt cache without a second call
// -------------------------------------------------------------

test("AC-V32 · ensureDetailCached stores metadataCachedAt and skips the second network call", async () => {
  seedVinyl(
    "dg-1",
    baseVinylDoc({
      source: "discogs",
      discogsReleaseId: "1",
      artist: "Pink Floyd",
      title: "The Dark Side of the Moon",
      label: null,
      tracklist: [],
      metadataCachedAt: null,
    })
  );

  setDiscogsDetailResponse({
    artist: "Pink Floyd",
    title: "The Dark Side of the Moon",
    releaseYear: 1973,
    label: "Harvest",
    catalogNumber: "SHVL 804",
    barcode: "012345678901",
    vinylFormat: "LP",
    rpm: 33,
    country: "UK",
    genres: ["Rock"],
    tracklist: [{ position: "A1", title: "Speak to Me", duration: "1:30" }],
    coverUrl: "https://img.discogs.com/cover.jpg",
    catalogUrl: "https://www.discogs.com/release/1",
  });

  const first = await repo.ensureDetailCached("dg-1");

  assert.equal(first.refreshed, true);
  assert.equal(first.fromCache, false);
  assert.equal(getDiscogsDetailCalls().length, 1);

  const cached = getStoredVinyl("dg-1");
  assert.ok(cached.metadataCachedAt, "metadataCachedAt is persisted");
  assert.equal(cached.label, "Harvest");
  assert.equal(cached.tracklist.length, 1);

  const second = await repo.ensureDetailCached("dg-1");

  assert.equal(second.fromCache, true);
  assert.equal(second.refreshed, false);
  assert.equal(
    getDiscogsDetailCalls().length,
    1,
    "a fresh cache performs 0 new detail requests"
  );

  for (let open = 0; open < 10; open += 1) {
    const reopened = await repo.ensureDetailCached("dg-1");
    assert.equal(reopened.fromCache, true);
    assert.equal(reopened.refreshed, false);
  }
  assert.equal(
    getDiscogsDetailCalls().length,
    1,
    "reopening 10 cached details performs 0 additional detail requests"
  );

  const forced = await repo.ensureDetailCached("dg-1", { force: true });

  assert.equal(forced.refreshed, true);
  assert.equal(
    getDiscogsDetailCalls().length,
    2,
    "force:true refreshes exactly once"
  );
});

test("AC-V32 · a fresh metadataCachedAt with incomplete metadata performs 0 network calls", async () => {
  seedVinyl(
    "dg-2",
    baseVinylDoc({
      source: "discogs",
      discogsReleaseId: "2",
      label: null,
      tracklist: [],
      metadataCachedAt: fakeTimestamp(Date.now() - 1000),
    })
  );

  const result = await repo.ensureDetailCached("dg-2");

  assert.equal(result.fromCache, true);
  assert.equal(result.refreshed, false);
  assert.equal(getDiscogsDetailCalls().length, 0);
});

// -------------------------------------------------------------
// AC-V36 — legacy document backfill on the first write
// -------------------------------------------------------------

test("AC-V36 · the first write backfills a legacy document with the ALG-V11 defaults", async () => {
  seedVinyl("legacy", {
    source: "manual",
    artist: "Artista heredado",
    title: "Vinilo heredado",
    artistNormalized: "artista heredado",
    titleNormalized: "vinilo heredado",
    releaseYear: 1973,
    purchasePrice: 12.5,
    userRating: 6,
  });

  await repo.setFavorite("legacy", true);

  const doc = getStoredVinyl("legacy");
  assert.equal(doc.isFavorite, true, "the explicit change is applied");
  assert.equal(doc.purchasePrice, 12.5, "existing personal fields preserved");
  assert.equal(doc.userRating, 6, "existing rating preserved");
  assert.equal(doc.ownershipStatus, "owned");
  assert.deepEqual(doc.tracklist, []);
  assert.deepEqual(doc.collectionIds, []);
  assert.deepEqual(doc.genres, []);
  assert.deepEqual(doc.tags, []);
  assert.equal(doc.currency, "EUR");
  assert.equal(doc.decadeId, "1970s", "decadeId is recalculated");
  assert.equal(doc.conditionMedia, "");
  assert.equal(doc.conditionSleeve, "");
  assert.equal(doc.metadataCachedAt, null);
  assert.ok(isServerTimestamp(doc.updatedAt), "updatedAt is rewritten");
});

// -------------------------------------------------------------
// AC-V39 — lazy notes: zero notes queries while listing
// -------------------------------------------------------------

test("AC-V39 · listing 50 vinyls performs 0 notes queries and loadNotes runs one lazy query", async () => {
  for (let index = 1; index <= 50; index += 1) {
    seedVinyl(`v${index}`, baseVinylDoc({ title: `Vinilo ${index}` }));
  }
  seedNote("v1", "n1", {
    category: "listening",
    trackRef: null,
    content: "Primera escucha.",
    isPinned: false,
    createdAt: null,
  });

  const vinyls = await repo.listVinyls();

  assert.equal(vinyls.length, 50);
  assert.equal(
    getDocsCalls.filter((call) => call.path.endsWith("/notes")).length,
    0,
    "listing the collection issues 0 notes queries"
  );
  assert.equal(getDocsCalls.length, 1, "only the vinyls collection is read");

  const notes = await repo.loadNotes("v1");

  assert.equal(notes.length, 1);
  assert.equal(notes[0].content, "Primera escucha.");
  assert.equal(
    getDocsCalls.filter((call) => call.path.endsWith("/notes")).length,
    1,
    "loadNotes issues exactly one notes query"
  );
});

// -------------------------------------------------------------
// AC-V42 — local cover Data URL size guard
// -------------------------------------------------------------

test("AC-V42 · addManual rejects an oversized coverDataUrl and stores one under the limit", async () => {
  const limit = 900 * 1024;
  const oversized = "a".repeat(limit + 1);
  const allowed = "a".repeat(limit - 10);

  await assert.rejects(
    repo.addManual({
      artist: "Artista",
      title: "Portada enorme",
      coverDataUrl: oversized,
    }),
    (error) => {
      assert.equal(error.name, "VinylsRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.equal(
        error.message,
        "La imagen es demasiado grande. Usa una de menos de 900 KB."
      );
      return true;
    }
  );
  assert.equal(countVinylDocs(), 0, "the oversized document is not written");

  const id = await repo.addManual({
    artist: "Artista",
    title: "Portada válida",
    coverDataUrl: allowed,
  });
  assert.equal(getStoredVinyl(id).coverDataUrl, allowed);
});

// -------------------------------------------------------------
// NFR-V06 — notes cascade deleted in batches of ≤400 ops
// -------------------------------------------------------------

test("NFR-V06 · deleteVinyl cascades 5 notes in exactly one batch", async () => {
  seedVinyl("v5", baseVinylDoc({ title: "Cinco notas" }));
  for (let index = 1; index <= 5; index += 1) {
    seedNote("v5", `n${index}`, {
      category: "listening",
      trackRef: null,
      content: `Nota ${index}`,
      isPinned: false,
      createdAt: null,
    });
  }

  await repo.deleteVinyl("v5");

  assert.equal(countVinylDocs(), 0, "the vinyl document is deleted");
  assert.equal(countNoteDocs("v5"), 0, "all five notes are deleted");
  assert.equal(batches.length, 1, "the cascade fits in exactly one batch");
  assert.equal(
    batches[0].deletes.length,
    6,
    "five notes + the parent vinyl in a single commit"
  );
  const operations =
    batches[0].sets.length +
    batches[0].updates.length +
    batches[0].deletes.length;
  assert.ok(operations <= 400, `batch has ${operations} operations`);
});

test("NFR-V06 · deleteVinyl cascades 405 notes in batches of at most 400 operations", async () => {
  seedVinyl("v405", baseVinylDoc({ title: "Muchas notas" }));
  for (let index = 1; index <= 405; index += 1) {
    seedNote("v405", `n${index}`, {
      category: "listening",
      trackRef: null,
      content: `Nota ${index}`,
      isPinned: false,
      createdAt: null,
    });
  }

  await repo.deleteVinyl("v405");

  assert.equal(countVinylDocs(), 0, "the vinyl document is deleted");
  assert.equal(countNoteDocs("v405"), 0, "all notes are deleted");
  assert.equal(batches.length, 2, "the cascade needs two commits");
  assert.equal(batches[0].deletes.length, 399);
  assert.equal(
    batches[1].deletes.length,
    7,
    "6 remaining notes + the parent vinyl"
  );
  for (const batch of batches) {
    const operations =
      batch.sets.length + batch.updates.length + batch.deletes.length;
    assert.ok(operations <= 400, `batch has ${operations} operations`);
  }
});

// -------------------------------------------------------------
// SESSION_EXPIRED without an authenticated session
// -------------------------------------------------------------

test("SESSION_EXPIRED · every entry point rejects without auth.currentUser", async () => {
  setUser(null);

  const isSessionExpired = (error) => {
    assert.equal(error.name, "VinylsRepositoryError");
    assert.equal(error.code, "SESSION_EXPIRED");
    return true;
  };

  // Reads and subscriptions.
  await assert.rejects(repo.listVinyls(), isSessionExpired);
  await assert.rejects(repo.getVinyl("v1"), isSessionExpired);
  assert.throws(() => repo.subscribeVinyls(() => {}), isSessionExpired);
  assert.throws(
    () => repo.subscribeVinyl("v1", () => {}),
    isSessionExpired
  );
  await assert.rejects(repo.loadNotes("v1"), isSessionExpired);
  await assert.rejects(repo.listCollections(), isSessionExpired);
  assert.throws(() => repo.subscribeCollections(() => {}), isSessionExpired);

  // Adds and the detail cache.
  await assert.rejects(
    repo.addManual({ artist: "Artista", title: "Vinilo" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.addFromCatalog({ source: "discogs", discogsReleaseId: "1" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.addNote("v1", { content: "Nota" }),
    isSessionExpired
  );
  await assert.rejects(repo.ensureDetailCached("v1"), isSessionExpired);
  await assert.rejects(repo.deleteVinyl("v1"), isSessionExpired);

  // Immediate vinyl mutations.
  await assert.rejects(
    repo.setOwnershipStatus("v1", "owned"),
    isSessionExpired
  );
  await assert.rejects(repo.setFavorite("v1", true), isSessionExpired);
  await assert.rejects(repo.setCondition("v1", "NM"), isSessionExpired);
  await assert.rejects(repo.setConditionMedia("v1", "NM"), isSessionExpired);
  await assert.rejects(repo.setConditionSleeve("v1", "VG"), isSessionExpired);
  await assert.rejects(repo.toggleTrackFavorite("v1", 0), isSessionExpired);
  await assert.rejects(repo.removeTrack("v1", 0), isSessionExpired);
  await assert.rejects(
    repo.updatePersonal("v1", { userRating: 8 }),
    isSessionExpired
  );
  await assert.rejects(
    repo.updateVinyl("v1", { artist: "Otro" }),
    isSessionExpired
  );
  await assert.rejects(repo.setCollections("v1", []), isSessionExpired);
  await assert.rejects(
    repo.toggleVinylCollection("v1", "c1"),
    isSessionExpired
  );

  // Notes and shelves mutations.
  await assert.rejects(repo.toggleNotePin("v1", "n1"), isSessionExpired);
  await assert.rejects(repo.deleteNote("v1", "n1"), isSessionExpired);
  await assert.rejects(
    repo.createCollection({ name: "Estantería" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.updateCollection("c1", { name: "Estantería" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.renameCollection("c1", "Estantería"),
    isSessionExpired
  );
  await assert.rejects(repo.deleteCollection("c1"), isSessionExpired);

  assert.equal(batches.length, 0, "no batch may commit without a session");
  assert.equal(countVinylDocs(), 0, "no vinyl writes without a session");
  assert.equal(countNoteDocs("v1"), 0, "no note writes without a session");
  assert.equal(
    countCollectionDocs(),
    0,
    "no collection writes without a session"
  );
});
