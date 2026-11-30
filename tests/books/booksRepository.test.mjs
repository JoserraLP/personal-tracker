// =============================================================
// T-B18 — `js/books/booksRepository.js` (REQ-B16, NFR-B06).
//
// Suite against the real repository with an in-memory Firestore
// double and a mocked books API client (`repository-helpers.mjs`).
// Covered acceptance criteria:
//   AC-B08  Manual add with zero network calls.
//   AC-B09  `ol-…`/`gb-…` ids and default fields, no duplicates.
//   AC-B10  Dedup by isbn13 → openLibraryKey → googleBooksId →
//           title+author with a metadata-only merge.
//   AC-B20  Note add with `createdAt = serverTimestamp()`.
//   AC-B23  Shelf multi-assignment and batch cleanup.
//   AC-B32  `metadataCachedAt` cache without a second network call.
//   AC-B36  Legacy document backfill on the first write.
//   AC-B38  Catalog metadata merge never touches personal fields.
//   AC-B39  Lazy notes: zero notes queries when only listing books.
//   NFR-B06 Cascade delete of notes in batches of ≤400 operations.
//   SESSION_EXPIRED without an authenticated session.
// =============================================================

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  UID,
  DAY_MS,
  batches,
  getDocsCalls,
  loadRepository,
  resetStore,
  setUser,
  seedBook,
  getStoredBook,
  countBookDocs,
  seedNote,
  getStoredNote,
  countNoteDocs,
  countCollectionDocs,
  baseBookDoc,
  fakeTimestamp,
  isServerTimestamp,
  installFetchCounter,
  setWorkDetailResponse,
  setEditionResponse,
  getWorkDetailCalls,
  getEditionCalls,
  getVolumeCalls,
} from "./repository-helpers.mjs";

const repo = await loadRepository();

beforeEach(() => {
  resetStore();
  setUser(UID);
});

const ids = (list) => list.map((book) => book.id).sort();

// -------------------------------------------------------------
// AC-B08 — manual add without network
// -------------------------------------------------------------

test("AC-B08 · addManual writes source:manual with defaults and zero network calls", async () => {
  const network = installFetchCounter();

  try {
    const id = await repo.addManual({
      title: "Libro local",
      author: "Anónimo",
      pages: 300,
    });

    assert.equal(countBookDocs(), 1);

    const doc = getStoredBook(id);
    assert.equal(doc.source, "manual");
    assert.equal(doc.openLibraryKey, null);
    assert.equal(doc.googleBooksId, null);
    assert.equal(doc.totalPages, 300);
    assert.equal(doc.status, "to_read");
    assert.equal(doc.format, null);
    assert.equal(doc.owned, false);
    assert.equal(doc.currentPage, 0);
    assert.equal(doc.rereadCount, 0);
    assert.equal(doc.isFavorite, false);
    assert.equal(doc.externalRating, null);
    assert.deepEqual(doc.collectionIds, []);
    assert.ok(isServerTimestamp(doc.addedAt), "addedAt is serverTimestamp()");
    assert.ok(
      isServerTimestamp(doc.updatedAt),
      "updatedAt is serverTimestamp()"
    );

    assert.equal(network.calls.length, 0, "0 fetch calls");
    assert.equal(getWorkDetailCalls().length, 0);
    assert.equal(getEditionCalls().length, 0);
    assert.equal(getVolumeCalls().length, 0);
  } finally {
    network.restore();
  }
});

// -------------------------------------------------------------
// AC-B09 — ol-/gb- document ids and default fields
// -------------------------------------------------------------

test("AC-B09 · addFromCatalog derives ol-/gb- ids, normalizes keys and never duplicates", async () => {
  const openLibraryItem = {
    source: "openlibrary",
    openLibraryKey: "/works/OL27448W",
    key: "/works/OL27448W",
    title: "Dune",
    authors: ["Frank Herbert"],
    isbn13: "9780441172719",
    publishYear: 1965,
    publisher: "Chilton",
    totalPages: 412,
    genres: ["Science fiction"],
    coverUrl: "https://covers.openlibrary.org/b/id/8231856-L.jpg?default=false",
    description: "Un planeta desértico y su especia.",
    externalRating: 4.2,
    ratingsCount: 1000,
  };

  const olId = await repo.addFromCatalog(openLibraryItem);

  assert.equal(olId, "ol-OL27448W", "doc id uses the bare work key");
  assert.equal(countBookDocs(), 1);

  const olDoc = getStoredBook(olId);
  assert.equal(olDoc.source, "openlibrary");
  assert.equal(olDoc.openLibraryKey, "OL27448W", "key has no /works/ prefix");
  assert.equal(olDoc.googleBooksId, null);
  assert.equal(olDoc.isbn13, "9780441172719");
  assert.equal(olDoc.status, "to_read");
  assert.equal(olDoc.owned, false);
  assert.equal(olDoc.format, null);
  assert.equal(olDoc.currentPage, 0);
  assert.equal(olDoc.progressPercent, 0);
  assert.equal(olDoc.rereadCount, 0);
  assert.equal(olDoc.isFavorite, false);
  assert.deepEqual(olDoc.collectionIds, []);
  assert.equal(olDoc.metadataCachedAt, null);
  assert.equal(
    olDoc.catalogUrl,
    "https://openlibrary.org/works/OL27448W",
    "catalogUrl is derived from the Open Library key"
  );
  assert.ok(isServerTimestamp(olDoc.addedAt));
  assert.ok(isServerTimestamp(olDoc.updatedAt));

  const again = await repo.addFromCatalog(openLibraryItem);
  assert.equal(again, "ol-OL27448W", "the existing id is returned");
  assert.equal(countBookDocs(), 1, "re-adding creates no second document");

  const gbId = await repo.addFromCatalog({
    source: "googlebooks",
    googleBooksId: "abc123",
    title: "Google Book",
    authors: ["Someone"],
    totalPages: 200,
  });

  assert.equal(gbId, "gb-abc123");
  const gbDoc = getStoredBook(gbId);
  assert.equal(gbDoc.source, "googlebooks");
  assert.equal(gbDoc.googleBooksId, "abc123");
  assert.equal(gbDoc.openLibraryKey, null);
  assert.equal(gbDoc.status, "to_read");
  assert.equal(gbDoc.progressPercent, 0);
  assert.equal(countBookDocs(), 2);
});

// -------------------------------------------------------------
// AC-B10 / AC-B38 — strict dedup order and metadata-only merge
// -------------------------------------------------------------

test("AC-B10 · dedup by isbn13 → openLibraryKey → googleBooksId → title+author preserves personal fields", async () => {
  seedBook(
    "a",
    baseBookDoc({
      title: "1984",
      titleNormalized: "1984",
      authors: ["George Orwell"],
      authorNormalized: "george orwell",
      isbn13: "9780451524935",
      status: "reading",
      userRating: 9,
      collectionIds: ["favorites"],
    })
  );
  seedBook(
    "b",
    baseBookDoc({
      title: "B",
      titleNormalized: "b",
      authors: ["Autor B"],
      authorNormalized: "autor b",
      openLibraryKey: "OL123W",
      googleBooksId: "gb-b",
      status: "read",
      userRating: 8,
    })
  );
  seedBook(
    "c",
    baseBookDoc({
      title: "El nombre de la rosa",
      titleNormalized: "el nombre de la rosa",
      authors: ["Umberto Eco"],
      authorNormalized: "umberto eco",
      status: "abandoned",
      userRating: 7,
    })
  );

  const snapshot = await repo.listBooks();

  // (1) isbn13 wins. `findDuplicateBook` strips hyphens with the
  // ALG-B10 ISBN normalization, so "978-0-451-52493-5" matches A's
  // stored "9780451524935".
  const byIsbn = await repo.addFromCatalog(
    {
      source: "openlibrary",
      isbn13: "978-0-451-52493-5",
      openLibraryKey: "OLNEWW",
      title: "1984 (edición nueva)",
      authors: ["George Orwell"],
      publisher: "Secker",
      externalRating: 4.1,
    },
    snapshot
  );
  assert.equal(byIsbn, "a", "the isbn13 match updates A");
  assert.equal(countBookDocs(), 3, "no new document");
  assert.equal(getStoredBook("a").status, "reading", "status preserved");
  assert.equal(getStoredBook("a").userRating, 9, "userRating preserved");
  assert.deepEqual(getStoredBook("a").collectionIds, ["favorites"]);
  assert.equal(getStoredBook("a").publisher, "Secker", "metadata merged");
  assert.equal(getStoredBook("a").externalRating, 4.1);

  // (2) a different isbn13 falls through to openLibraryKey.
  const byOlKey = await repo.addFromCatalog(
    {
      source: "openlibrary",
      isbn13: "9780000000001",
      openLibraryKey: "/works/OL123W",
      title: "B actualizado",
      authors: ["Autor B"],
      publisher: "Editorial B",
    },
    snapshot
  );
  assert.equal(byOlKey, "b", "the openLibraryKey match updates B");
  assert.equal(countBookDocs(), 3);
  assert.equal(getStoredBook("b").status, "read", "status preserved");
  assert.equal(getStoredBook("b").userRating, 8, "userRating preserved");
  assert.equal(getStoredBook("b").title, "B actualizado");

  // (3) unknown openLibraryKey falls through to googleBooksId.
  const byGbId = await repo.addFromCatalog(
    {
      source: "googlebooks",
      isbn13: "9780000000002",
      openLibraryKey: "OL_UNKNOWN",
      googleBooksId: "gb-b",
      title: "B desde Google",
      authors: ["Autor B"],
      externalRating: 4.6,
    },
    snapshot
  );
  assert.equal(byGbId, "b", "the googleBooksId match updates B");
  assert.equal(countBookDocs(), 3);
  assert.equal(getStoredBook("b").status, "read");
  assert.equal(getStoredBook("b").userRating, 8);
  assert.equal(getStoredBook("b").externalRating, 4.6);

  // (4) no ids at all → normalized title + author.
  const byTitleAuthor = await repo.addFromCatalog(
    {
      source: "manual",
      title: "El nombre de la rosa",
      authors: ["umberto eco"],
      publisher: "Nueva editorial",
    },
    snapshot
  );
  assert.equal(byTitleAuthor, "c", "the title+author match updates C");
  assert.equal(countBookDocs(), 3);
  const c = getStoredBook("c");
  assert.equal(c.source, "manual", "source is immutable after a merge");
  assert.equal(c.status, "abandoned");
  assert.equal(c.userRating, 7);
  assert.equal(c.publisher, "Nueva editorial");
});

// -------------------------------------------------------------
// AC-B20 — note add with serverTimestamp createdAt
// -------------------------------------------------------------

test("AC-B20 · addNote stores page/chapter/quote/comment and createdAt as serverTimestamp()", async () => {
  seedBook("b1", baseBookDoc({ title: "Dune", totalPages: 412 }));

  const noteId = await repo.addNote("b1", {
    pageNumber: "42",
    chapter: "Capítulo 3",
    quote: "El miedo es el asesino de la mente.",
    comment: "Comentario personal",
  });

  assert.equal(countNoteDocs("b1"), 1);
  const note = getStoredNote("b1", noteId);
  assert.equal(note.pageNumber, 42);
  assert.equal(note.chapter, "Capítulo 3");
  assert.equal(note.quote, "El miedo es el asesino de la mente.");
  assert.equal(note.comment, "Comentario personal");
  assert.equal(note.isFavorite, false);
  assert.ok(
    isServerTimestamp(note.createdAt),
    "createdAt is serverTimestamp()"
  );

  await assert.rejects(
    repo.addNote("b1", { quote: "   ", comment: "" }),
    (error) => {
      assert.equal(error.name, "BooksRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.equal(error.message, "Escribe una cita o un comentario.");
      return true;
    }
  );
  assert.equal(countNoteDocs("b1"), 1, "invalid note is not written");
});

// -------------------------------------------------------------
// AC-B23 — multi-shelf assignment and batch cleanup
// -------------------------------------------------------------

test("AC-B23 · a book may belong to several shelves and deleting one cleans collectionIds in a batch", async () => {
  const classicsId = await repo.createCollection({ name: "Clásicos pendientes" });
  const scifiId = await repo.createCollection({ name: "Ciencia ficción" });

  await assert.rejects(
    repo.createCollection({ name: "  CLÁSICOS   PENDIENTES " }),
    (error) => {
      assert.equal(error.name, "BooksRepositoryError");
      assert.equal(error.code, "VALIDATION");
      assert.match(error.message, /Ya existe una estantería/);
      return true;
    }
  );
  assert.equal(countCollectionDocs(), 2, "duplicate name is not created");

  seedBook("g1", baseBookDoc({ title: "Dune" }));
  seedBook("g2", baseBookDoc({ title: "Fundación" }));
  seedBook("g3", baseBookDoc({ title: "Sin estantería" }));

  await repo.setCollections("g1", [classicsId, scifiId]);
  await repo.setCollections("g2", [classicsId]);

  assert.deepEqual(
    ids(await repo.listBooks({ status: "to_read", collectionId: classicsId })),
    ["g1", "g2"],
    "the shelf filter lists exactly its books"
  );
  assert.deepEqual(
    ids(await repo.listBooks({ status: "to_read", collectionId: scifiId })),
    ["g1"],
    "a book in both shelves appears in each filter"
  );
  assert.deepEqual(getStoredBook("g1").collectionIds, [classicsId, scifiId]);

  const affected = await repo.deleteCollection(classicsId);

  assert.equal(affected, 2);
  assert.equal(countCollectionDocs(), 1, "the shelf disappears");
  assert.deepEqual(getStoredBook("g1").collectionIds, [scifiId]);
  assert.deepEqual(getStoredBook("g2").collectionIds, []);
  assert.deepEqual(getStoredBook("g3").collectionIds, []);

  const lastBatch = batches[batches.length - 1];
  assert.equal(lastBatch.updates.length, 2, "both books are cleaned");
  assert.equal(lastBatch.deletes.length, 1, "the shelf is deleted too");
});

// -------------------------------------------------------------
// AC-B32 — metadataCachedAt prevents a second network call
// -------------------------------------------------------------

test("AC-B32 · ensureDetailCached stores metadataCachedAt and skips the second network call", async () => {
  seedBook(
    "ol-OL1W",
    baseBookDoc({
      source: "openlibrary",
      openLibraryKey: "OL1W",
      title: "Dune",
      description: "",
      externalRating: null,
      metadataCachedAt: null,
      editionKey: "OL1M",
    })
  );

  setWorkDetailResponse({
    key: "OL1W",
    title: "Dune",
    subtitle: null,
    description: "Sinopsis completa.",
    authors: ["Frank Herbert"],
    publishYear: 1965,
    genres: ["Science fiction"],
    genreIds: ["science-fiction"],
    coverId: null,
    coverUrl: null,
  });
  setEditionResponse({
    editionKey: "OL1M",
    publisher: "Chilton",
    totalPages: 412,
    publishYear: 1965,
    isbn10: null,
    isbn13: "9780441172719",
    language: "en",
    seriesName: null,
    seriesIndex: null,
  });

  const first = await repo.ensureDetailCached("ol-OL1W");

  assert.equal(first.refreshed, true);
  assert.equal(first.fromCache, false);
  assert.equal(getWorkDetailCalls().length, 1);
  assert.equal(getEditionCalls().length, 1);

  const cached = getStoredBook("ol-OL1W");
  assert.ok(cached.metadataCachedAt, "metadataCachedAt is persisted");
  assert.equal(cached.description, "Sinopsis completa.");
  assert.equal(cached.publisher, "Chilton");
  assert.equal(cached.totalPages, 412);
  assert.equal(cached.isbn13, "9780441172719");

  const second = await repo.ensureDetailCached("ol-OL1W");

  assert.equal(second.fromCache, true);
  assert.equal(second.refreshed, false);
  assert.equal(
    getWorkDetailCalls().length,
    1,
    "a fresh cache performs 0 new work-detail requests"
  );
  assert.equal(getEditionCalls().length, 1, "and 0 new edition requests");

  const forced = await repo.ensureDetailCached("ol-OL1W", { force: true });

  assert.equal(forced.refreshed, true);
  assert.equal(
    getWorkDetailCalls().length,
    2,
    "force:true refreshes exactly once"
  );
});

test("AC-B32 · a stale metadataCachedAt (older than 30 days) triggers a re-fetch", async () => {
  seedBook(
    "ol-OL2W",
    baseBookDoc({
      source: "openlibrary",
      openLibraryKey: "OL2W",
      title: "Dune",
      // Incomplete metadata so only the cache timestamp can skip the API.
      description: "",
      externalRating: null,
      metadataCachedAt: fakeTimestamp(Date.now() - 31 * DAY_MS),
    })
  );

  setWorkDetailResponse({
    key: "OL2W",
    title: "Dune",
    subtitle: null,
    description: "Sinopsis refrescada.",
    authors: ["Frank Herbert"],
    publishYear: 1965,
    genres: ["Science fiction"],
    genreIds: ["science-fiction"],
    coverId: null,
    coverUrl: null,
  });

  const result = await repo.ensureDetailCached("ol-OL2W");

  assert.equal(result.refreshed, true, "a stale cache is refreshed");
  assert.equal(result.fromCache, false);
  assert.equal(
    getWorkDetailCalls().length,
    1,
    "the stale cache triggers the work-detail request"
  );
  assert.equal(
    getStoredBook("ol-OL2W").description,
    "Sinopsis refrescada.",
    "the refreshed metadata is persisted"
  );
});

test("AC-B32 · a manual book with a stale metadataCachedAt performs 0 network calls", async () => {
  seedBook(
    "manual-1",
    baseBookDoc({
      source: "manual",
      metadataCachedAt: fakeTimestamp(Date.now() - 31 * DAY_MS),
    })
  );

  const result = await repo.ensureDetailCached("manual-1");

  assert.equal(result.fromCache, false);
  assert.equal(result.refreshed, false, "manual books are never refreshed");
  assert.equal(getWorkDetailCalls().length, 0);
  assert.equal(getEditionCalls().length, 0);
  assert.equal(getVolumeCalls().length, 0);
});

// -------------------------------------------------------------
// AC-B36 — legacy document backfill on the first write
// -------------------------------------------------------------

test("AC-B36 · the first write backfills a legacy document with the ALG-B11 defaults", async () => {
  seedBook("legacy", {
    source: "manual",
    title: "Libro heredado",
    authors: ["Autor heredado"],
    genres: ["Science fiction"],
    userRating: 6,
  });

  await repo.setFavorite("legacy", true);

  const doc = getStoredBook("legacy");
  assert.equal(doc.isFavorite, true, "the explicit change is applied");
  assert.equal(doc.userRating, 6, "existing personal fields are preserved");
  assert.equal(doc.status, "to_read");
  assert.equal(doc.owned, false);
  assert.equal(doc.format, null);
  assert.equal(doc.currentPage, 0);
  assert.equal(doc.progressPercent, null, "totalPages is still unknown");
  assert.equal(doc.rereadCount, 0);
  assert.deepEqual(doc.collectionIds, []);
  assert.deepEqual(doc.genreIds, ["science-fiction"], "genreIds backfilled");
  assert.equal(doc.titleNormalized, "libro heredado");
  assert.equal(doc.authorNormalized, "autor heredado");
  assert.equal(doc.hasSpoilers, false);
  assert.equal(doc.description, "");
  assert.ok(isServerTimestamp(doc.updatedAt), "updatedAt is rewritten");
});

// -------------------------------------------------------------
// AC-B39 — lazy notes: zero notes queries while listing
// -------------------------------------------------------------

test("AC-B39 · listBooks performs 0 notes queries and loadNotes runs one lazy query", async () => {
  seedBook("g1", baseBookDoc({ title: "Dune" }));
  seedNote("g1", "n1", {
    pageNumber: 42,
    chapter: "Capítulo 3",
    quote: "El miedo es el asesino de la mente.",
    comment: "",
    isFavorite: false,
    createdAt: null,
  });

  const books = await repo.listBooks();

  assert.equal(books.length, 1);
  assert.equal(
    getDocsCalls.filter((call) => call.path.endsWith("/notes")).length,
    0,
    "listing the library issues 0 notes queries"
  );
  assert.equal(getDocsCalls.length, 1, "only the books collection is read");

  const notes = await repo.loadNotes("g1");

  assert.equal(notes.length, 1);
  assert.equal(notes[0].pageNumber, 42);
  assert.equal(
    getDocsCalls.filter((call) => call.path.endsWith("/notes")).length,
    1,
    "loadNotes issues exactly one notes query"
  );
});

// -------------------------------------------------------------
// NFR-B06 — notes cascade deleted in batches of ≤400 ops
// -------------------------------------------------------------

test("NFR-B06 · deleteBook cascades 450 notes in batches of at most 400 operations", async () => {
  seedBook("g1", baseBookDoc({ title: "Dune" }));
  for (let index = 1; index <= 450; index += 1) {
    seedNote("g1", `n${index}`, {
      pageNumber: null,
      chapter: "",
      quote: `Cita ${index}`,
      comment: "",
      isFavorite: false,
      createdAt: null,
    });
  }

  await repo.deleteBook("g1");

  assert.equal(countBookDocs(), 0, "the book document is deleted");
  assert.equal(countNoteDocs("g1"), 0, "all notes are deleted");

  assert.equal(batches.length, 2, "the cascade needs two commits");
  assert.equal(batches[0].deletes.length, 399);
  assert.equal(
    batches[1].deletes.length,
    52,
    "51 remaining notes + the parent book"
  );
  for (const batch of batches) {
    const operations =
      batch.sets.length + batch.updates.length + batch.deletes.length;
    assert.ok(operations <= 400, `batch has ${operations} operations`);
  }
});

test("NFR-B06 · deleteBook cascades 5 notes in exactly one batch", async () => {
  seedBook("g5", baseBookDoc({ title: "Cinco notas" }));
  for (let index = 1; index <= 5; index += 1) {
    seedNote("g5", `n${index}`, {
      pageNumber: null,
      chapter: "",
      quote: `Cita ${index}`,
      comment: "",
      isFavorite: false,
      createdAt: null,
    });
  }

  await repo.deleteBook("g5");

  assert.equal(countBookDocs(), 0, "the book document is deleted");
  assert.equal(countNoteDocs("g5"), 0, "all five notes are deleted");
  assert.equal(batches.length, 1, "the cascade fits in exactly one batch");
  assert.equal(
    batches[0].deletes.length,
    6,
    "five notes + the parent book in a single commit"
  );
  const operations =
    batches[0].sets.length +
    batches[0].updates.length +
    batches[0].deletes.length;
  assert.ok(operations <= 400, `batch has ${operations} operations`);
});

// -------------------------------------------------------------
// SESSION_EXPIRED without an authenticated session
// -------------------------------------------------------------

test("SESSION_EXPIRED · every entry point rejects without auth.currentUser", async () => {
  setUser(null);

  const isSessionExpired = (error) => {
    assert.equal(error.name, "BooksRepositoryError");
    assert.equal(error.code, "SESSION_EXPIRED");
    return true;
  };

  // Reads and subscriptions.
  await assert.rejects(repo.listBooks(), isSessionExpired);
  await assert.rejects(repo.getBook("g1"), isSessionExpired);
  assert.throws(() => repo.subscribeBooks(() => {}), isSessionExpired);
  assert.throws(() => repo.subscribeBook("g1", () => {}), isSessionExpired);
  await assert.rejects(repo.loadNotes("g1"), isSessionExpired);
  await assert.rejects(repo.listCollections(), isSessionExpired);
  assert.throws(() => repo.subscribeCollections(() => {}), isSessionExpired);

  // Adds and the detail cache.
  await assert.rejects(
    repo.addManual({ title: "Libro local" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.addFromCatalog({ source: "manual", title: "Libro" }),
    isSessionExpired
  );
  await assert.rejects(
    repo.addNote("g1", { quote: "Cita" }),
    isSessionExpired
  );
  await assert.rejects(repo.ensureDetailCached("g1"), isSessionExpired);
  await assert.rejects(repo.deleteBook("g1"), isSessionExpired);

  // Immediate book mutations.
  await assert.rejects(repo.setBookStatus("g1", "reading"), isSessionExpired);
  await assert.rejects(repo.setFavorite("g1", true), isSessionExpired);
  await assert.rejects(repo.setOwned("g1", true), isSessionExpired);
  await assert.rejects(repo.setFormat("g1", "ebook"), isSessionExpired);
  await assert.rejects(repo.applyPage("g1", 10), isSessionExpired);
  await assert.rejects(repo.incrementReread("g1"), isSessionExpired);
  await assert.rejects(
    repo.updatePersonal("g1", { userRating: 8 }),
    isSessionExpired
  );
  await assert.rejects(repo.setCollections("g1", []), isSessionExpired);
  await assert.rejects(
    repo.toggleBookCollection("g1", "c1"),
    isSessionExpired
  );

  // Notes and shelves mutations.
  await assert.rejects(
    repo.toggleNoteFavorite("g1", "n1"),
    isSessionExpired
  );
  await assert.rejects(repo.deleteNote("g1", "n1"), isSessionExpired);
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
  assert.equal(countBookDocs(), 0, "no writes without a session");
  assert.equal(countNoteDocs("g1"), 0, "no note writes without a session");
  assert.equal(
    countCollectionDocs(),
    0,
    "no collection writes without a session"
  );
});
