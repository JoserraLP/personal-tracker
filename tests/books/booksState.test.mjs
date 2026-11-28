// T-B17 · Pure-state suite for the Libros section.
// AC-B11, AC-B12, AC-B13, AC-B14, AC-B16, AC-B19, AC-B26, AC-B27,
// AC-B28, AC-B29, AC-B36, AC-B40 and AC-B41 (REQ-B16, NFR-B07).
// No network and no mocks: only node:test and node:assert.

import assert from "node:assert/strict";
import test from "node:test";

import {
  STATUS_LABELS,
  FORMAT_LABELS,
  OWNED_LABELS,
  SORT_OPTIONS,
  DEFAULT_SORT_KEY,
  CURRENT_PAGE_ERROR_MESSAGE,
  PAGE_NUMBER_ERROR_MESSAGE,
  USER_RATING_ERROR_MESSAGE,
  CurrentPageError,
  PageNumberError,
  UserRatingError,
  computeProgressPercent,
  setCurrentPage,
  setStatus,
  incrementReread,
  parseUserRating,
  parsePageNumber,
  filterBooks,
  sortBooks,
  computeBooksStats,
  normalizeBookDoc,
} from "../../js/books/booksState.js";

// AC-B11 — visible labels are Spanish, never the internal English value.
test("AC-B11 · status, format and owned labels are Spanish", () => {
  assert.deepEqual(
    { ...STATUS_LABELS },
    {
      to_read: "Pendiente",
      reading: "Leyendo",
      read: "Leído",
      abandoned: "Abandonado",
      wishlist: "Lista de deseos",
    }
  );

  for (const [value, label] of Object.entries(STATUS_LABELS)) {
    assert.notEqual(label, value);
  }

  assert.deepEqual(
    { ...FORMAT_LABELS },
    {
      null: "Sin especificar",
      physical: "Físico",
      ebook: "Digital / Ebook",
      audiobook: "Audiolibro",
    }
  );
  assert.equal(FORMAT_LABELS[null], "Sin especificar");

  assert.deepEqual(
    { ...OWNED_LABELS },
    { true: "Lo tengo", false: "No lo tengo" }
  );
  assert.equal(OWNED_LABELS[true], "Lo tengo");
  assert.equal(OWNED_LABELS[false], "No lo tengo");
});

// AC-B12 — progress is a percentage bounded to 0–100; null total gives no NaN.
test("AC-B12 · progressPercent is 40 for 120/300 and null without pages", () => {
  assert.equal(computeProgressPercent(120, 300), 40);
  assert.equal(computeProgressPercent(0, 300), 0);
  assert.equal(computeProgressPercent(300, 300), 100);
  assert.equal(computeProgressPercent(500, 300), 100);
  assert.equal(computeProgressPercent(undefined, 300), 0);

  const noTotal = computeProgressPercent(120, null);
  assert.equal(noTotal, null);
  assert.equal(Number.isNaN(noTotal), false);
});

// AC-B13 — moving to read fills the page and stamps now; repeating is idempotent.
test("AC-B13 · transition to read completes the book and stamps finishedAt", () => {
  const now = { seconds: 1_700_000_000, nanoseconds: 0 };

  assert.deepEqual(
    setStatus(
      { status: "reading", currentPage: 150, totalPages: 300 },
      "read",
      now
    ),
    {
      status: "read",
      currentPage: 300,
      progressPercent: 100,
      finishedAt: now,
    }
  );
});

test("AC-B13 · choosing read while already read is idempotent", () => {
  const finishedAt = { seconds: 1_600_000_000, nanoseconds: 0 };
  const later = { seconds: 1_700_000_000, nanoseconds: 0 };

  assert.deepEqual(
    setStatus(
      {
        status: "read",
        finishedAt,
        currentPage: 300,
        rereadCount: 0,
      },
      "read",
      later
    ),
    { status: "read" }
  );
});

// AC-B14 — unknown total pages yield null progress; overflow is rejected.
test("AC-B14 · totalPages 0 or null gives null progress, never NaN", () => {
  for (const total of [0, null]) {
    const percent = computeProgressPercent(50, total);
    assert.equal(percent, null, String(total));
    assert.equal(Number.isNaN(percent), false);
  }
});

test("AC-B14 · currentPage above totalPages is rejected with the exact message", () => {
  assert.throws(
    () => setCurrentPage({ currentPage: 500, totalPages: 300 }, 500),
    (error) =>
      error instanceof CurrentPageError &&
      error.code === "PAGE_EXCEEDS_TOTAL" &&
      error.message === CURRENT_PAGE_ERROR_MESSAGE &&
      error.message ===
        "La página actual no puede superar las páginas totales."
  );
});

// AC-B16 — personal rating accepts half points; invalid input throws.
test("AC-B16 · parseUserRating accepts comma decimals and empty as null", () => {
  assert.equal(parseUserRating("7,5"), 7.5);
  assert.equal(parseUserRating("7.5"), 7.5);
  assert.equal(parseUserRating("0"), 0);
  assert.equal(parseUserRating("10"), 10);
  assert.equal(parseUserRating(""), null);
  assert.equal(parseUserRating(null), null);
  assert.equal(parseUserRating(undefined), null);
});

test("AC-B16 · invalid rating throws the exact Spanish message", () => {
  for (const invalid of ["11", "0,3", "abc"]) {
    assert.throws(
      () => parseUserRating(invalid),
      (error) =>
        error instanceof UserRatingError &&
        error.code === "INVALID_USER_RATING" &&
        error.message === USER_RATING_ERROR_MESSAGE &&
        error.message ===
          "Introduce una nota entre 0 y 10, en medios puntos."
    );
  }
});

test("AC-B16 · parsePageNumber validates integers with the exact message", () => {
  assert.equal(parsePageNumber("150", 300), 150);
  assert.equal(parsePageNumber(0), 0);
  assert.equal(parsePageNumber(""), null);
  assert.equal(parsePageNumber(null), null);

  for (const invalid of ["-1", "1,5", "abc"]) {
    assert.throws(
      () => parsePageNumber(invalid),
      (error) =>
        error instanceof PageNumberError &&
        error.code === "INVALID_PAGE_NUMBER" &&
        error.message === PAGE_NUMBER_ERROR_MESSAGE &&
        error.message === "Introduce un número de página válido."
    );
  }
});

// AC-B19 — one reread increment with the 999 ceiling, dates untouched.
test("AC-B19 · incrementReread adds one and caps at 999", () => {
  assert.deepEqual(incrementReread({ rereadCount: 0 }), { rereadCount: 1 });
  assert.deepEqual(incrementReread({}), { rereadCount: 1 });
  assert.deepEqual(incrementReread({ rereadCount: 999 }), {
    rereadCount: 999,
  });

  const startedAt = { seconds: 1, nanoseconds: 0 };
  const finishedAt = { seconds: 2, nanoseconds: 0 };
  const patch = incrementReread({ rereadCount: 4, startedAt, finishedAt });

  assert.deepEqual(patch, { rereadCount: 5 });
  assert.equal(Object.hasOwn(patch, "startedAt"), false);
  assert.equal(Object.hasOwn(patch, "finishedAt"), false);
});

// AC-B26 — combined filters AND-ed together; clearing restores the library.
test("AC-B26 · combined filters narrow the library and Clear restores all", () => {
  const library = [
    {
      title: "Destino",
      status: "reading",
      format: "ebook",
      owned: true,
      genres: ["Science fiction"],
      collectionIds: ["lecturas-2026"],
    },
    {
      title: "Estado distinto",
      status: "to_read",
      format: "ebook",
      owned: true,
      genres: ["Science fiction"],
      collectionIds: ["lecturas-2026"],
    },
    {
      title: "Formato distinto",
      status: "reading",
      format: "physical",
      owned: true,
      genres: ["Science fiction"],
      collectionIds: ["lecturas-2026"],
    },
    {
      title: "Propiedad distinta",
      status: "reading",
      format: "ebook",
      owned: false,
      genres: ["Science fiction"],
      collectionIds: ["lecturas-2026"],
    },
    {
      title: "Género distinto",
      status: "reading",
      format: "ebook",
      owned: true,
      genres: ["Fantasy"],
      collectionIds: ["lecturas-2026"],
    },
    {
      title: "Estantería distinta",
      status: "reading",
      format: "ebook",
      owned: true,
      genres: ["Science fiction"],
      collectionIds: ["otra"],
    },
  ];

  const filters = {
    status: "reading",
    format: "ebook",
    owned: "true",
    genre: "science-fiction",
    collection: "lecturas-2026",
  };

  assert.deepEqual(
    filterBooks(library, filters).map((book) => book.title),
    ["Destino"]
  );

  // "Limpiar filtros" = no criteria: the full list comes back in order.
  assert.deepEqual(
    filterBooks(library, {}).map((book) => book.title),
    library.map((book) => book.title)
  );
});

// AC-B27 — search by saga and ISBN (hyphens ignored); empty restores all.
test("AC-B27 · search matches series name and normalized ISBN", () => {
  const library = [
    {
      title: "El errante",
      seriesName: "Saga de los Errantes",
      isbn13: "1111111111111",
    },
    {
      title: "La sombra del viento",
      seriesName: "El cementerio de los libros olvidados",
      isbn13: "9788497592550",
    },
  ];

  assert.deepEqual(
    filterBooks(library, { query: "Errantes" }).map((book) => book.title),
    ["El errante"]
  );

  assert.deepEqual(
    filterBooks(library, { query: "978-84-9759-255-0" }).map(
      (book) => book.title
    ),
    ["La sombra del viento"]
  );

  assert.deepEqual(
    filterBooks(library, { query: "" }).map((book) => book.title),
    ["El errante", "La sombra del viento"]
  );
});

// AC-B28 — exactly 8 sort keys, nulls last and es-ES collation.
test("AC-B28 · eight sort keys keep every book with nulls last", () => {
  assert.equal(SORT_OPTIONS.length, 8);
  assert.deepEqual(
    SORT_OPTIONS.map((option) => option.value),
    [
      "addedAt",
      "finishedAt",
      "progress",
      "userRating",
      "externalRating",
      "publishYear",
      "author",
      "title",
    ]
  );
  assert.equal(DEFAULT_SORT_KEY, "addedAt");

  const library = [
    {
      id: "b1",
      title: "Cien años de soledad",
      authors: ["Gabriel García Márquez"],
      addedAt: 1000,
      finishedAt: null,
      totalPages: 100,
      currentPage: 90,
      userRating: 9,
      externalRating: 4.5,
      publishYear: 1967,
    },
    {
      id: "b2",
      title: "Ámbar",
      authors: ["Ana"],
      addedAt: 3000,
      finishedAt: 3000,
      totalPages: 100,
      currentPage: 50,
      userRating: null,
      externalRating: null,
      publishYear: null,
    },
    {
      id: "b3",
      title: "dark",
      authors: ["Zoe"],
      addedAt: 2000,
      finishedAt: 2000,
      totalPages: 100,
      currentPage: 10,
      userRating: 7,
      externalRating: 3,
      publishYear: 2020,
    },
    {
      id: "b4",
      title: "",
      authors: [],
      addedAt: null,
      finishedAt: null,
      totalPages: null,
      currentPage: 0,
      userRating: null,
      externalRating: null,
      publishYear: null,
    },
  ];

  const expected = {
    addedAt: ["b2", "b3", "b1", "b4"],
    finishedAt: ["b2", "b3", "b1", "b4"],
    progress: ["b1", "b2", "b3", "b4"],
    userRating: ["b1", "b3", "b2", "b4"],
    externalRating: ["b1", "b3", "b2", "b4"],
    publishYear: ["b3", "b1", "b2", "b4"],
    author: ["b2", "b1", "b3", "b4"],
    title: ["b2", "b1", "b3", "b4"],
  };

  for (const key of Object.keys(expected)) {
    const sorted = sortBooks(library, key);
    assert.equal(sorted.length, library.length, key);
    assert.deepEqual(
      sorted.map((book) => book.id),
      expected[key],
      key
    );
  }
});

// AC-B29 — exact figures for fixtures A, B and C.
test("AC-B29 · computeBooksStats returns the exact AC-B29 values", () => {
  const library = [
    {
      title: "A",
      status: "read",
      totalPages: 400,
      owned: true,
      userRating: 9.0,
      externalRating: 4.5,
    },
    {
      title: "B",
      status: "reading",
      currentPage: 120,
      totalPages: 300,
      owned: false,
      userRating: null,
      externalRating: null,
    },
    { title: "C", status: "to_read", totalPages: null },
  ];

  const stats = computeBooksStats(library);

  assert.equal(stats.readCount, 1);
  assert.equal(stats.readingCount, 1);
  assert.equal(stats.ownedCount, 1);
  assert.equal(stats.totalPagesRead, 520);
  assert.equal(stats.avgUserRating, "9,0");
  assert.equal(stats.avgExternalRating, "9,0");
});

// AC-B41 — empty library shows dashes everywhere, never broken zeros or NaN.
test("AC-B41 · empty library yields a dash for every statistic", () => {
  const stats = computeBooksStats([]);
  for (const value of Object.values(stats)) {
    assert.equal(value, "—");
  }

  const ignored = computeBooksStats([null, undefined, "x"]);
  for (const value of Object.values(ignored)) {
    assert.equal(value, "—");
  }
});

// AC-B40 — card page change recalculates progress; invalid page is rejected.
test("AC-B40 · setCurrentPage updates page and progress for the card", () => {
  const patch = setCurrentPage(
    { currentPage: 20, totalPages: 300 },
    "150"
  );

  assert.equal(patch.currentPage, 150);
  assert.equal(patch.progressPercent, 50);

  assert.throws(
    () => setCurrentPage({ currentPage: 20, totalPages: 300 }, "-1"),
    (error) =>
      error instanceof PageNumberError &&
      error.message === "Introduce un número de página válido."
  );

  // Empty input is stored as page 0 and never produces NaN.
  const cleared = setCurrentPage({ currentPage: 20, totalPages: 300 }, "");
  assert.equal(cleared.currentPage, 0);
  assert.equal(cleared.progressPercent, 0);
});

// AC-B36 — legacy docs get defaults in memory; stats stay free of NaN.
test("AC-B36 · normalizeBookDoc fills legacy defaults without writing", () => {
  const legacy = {
    title: "  El Quijote  ",
    authors: ["Miguel de Cervantes"],
  };

  const normalized = normalizeBookDoc(legacy);

  assert.equal(normalized.status, "to_read");
  assert.equal(normalized.owned, false);
  assert.equal(normalized.format, null);
  assert.equal(normalized.currentPage, 0);
  assert.equal(normalized.totalPages, null);
  assert.equal(normalized.progressPercent, null);
  assert.equal(normalized.rereadCount, 0);
  assert.equal(normalized.isFavorite, false);
  assert.deepEqual(normalized.collectionIds, []);
  assert.deepEqual(normalized.genreIds, []);
  assert.deepEqual(normalized.genres, []);
  assert.equal(normalized.title, "El Quijote");
  assert.equal(normalized.titleNormalized, "el quijote");
  assert.equal(normalized.authorNormalized, "miguel de cervantes");

  // Read-only normalization: the original document is untouched.
  assert.equal(Object.hasOwn(legacy, "status"), false);
  assert.equal(Object.hasOwn(legacy, "currentPage"), false);

  const stats = computeBooksStats([legacy]);
  for (const key of ["readCount", "readingCount", "ownedCount", "totalPagesRead"]) {
    assert.equal(typeof stats[key], "number");
    assert.equal(Number.isNaN(stats[key]), false);
  }
  assert.equal(stats.totalPagesRead, 0);
  assert.equal(stats.avgUserRating, "—");
  assert.equal(stats.avgExternalRating, "—");

  // Filters and sorting also see the normalized defaults.
  assert.equal(filterBooks([legacy], { query: "quijote" }).length, 1);
  assert.equal(filterBooks([legacy], { status: "to_read" }).length, 1);
  assert.equal(sortBooks([legacy], "userRating").length, 1);
});
