// T-V17 · Pure-state suite for the Vinilos section.
// REQ-V17, NFR-V07, AC-V10, AC-V12, AC-V13, AC-V16, AC-V26, AC-V27,
// AC-V28, AC-V29, AC-V33, AC-V36 and AC-V41.
// No network and no mocks: only node:test and node:assert.

import assert from "node:assert/strict";
import test from "node:test";

import {
  OWNERSHIP_LABELS,
  VINYL_FORMAT_LABELS,
  CONDITION_LABELS,
  NOTE_CATEGORY_LABELS,
  SORT_OPTIONS,
  parsePrice,
  parseUserRating,
  findDuplicateVinyl,
  filterVinyls,
  sortVinyls,
  computeVinylsStats,
  normalizeVinylDoc,
} from "../../js/vinyls/vinylsState.js";

const RATING_ERROR_MESSAGE =
  "Introduce una nota entre 0 y 10, en medios puntos.";
const PRICE_ERROR_MESSAGE =
  "Introduce un precio válido, mayor o igual a 0.";

// AC-V13 — status, format, Goldmine and note-category labels are Spanish.
test("AC-V13 · status, format and Goldmine labels are Spanish", () => {
  assert.deepEqual({ ...OWNERSHIP_LABELS }, {
    owned: "En colección",
    wishlist: "Lista de deseos",
    ordered: "Pedido / En camino",
    sold: "Vendido",
  });

  assert.deepEqual({ ...VINYL_FORMAT_LABELS }, {
    null: "Sin especificar",
    LP: "LP",
    "2xLP": "2×LP",
    '12"': '12" (maxi)',
    '7"': '7" (single)',
    EP: "EP",
  });
  assert.equal(VINYL_FORMAT_LABELS[null], "Sin especificar");

  assert.deepEqual({ ...CONDITION_LABELS }, {
    "": "Sin especificar",
    M: "Mint (M)",
    NM: "Near Mint (NM)",
    "VG+": "Very Good Plus (VG+)",
    VG: "Very Good (VG)",
    "G+": "Good Plus (G+)",
    G: "Good (G)",
    F: "Fair (F)",
    P: "Poor (P)",
  });

  assert.equal(CONDITION_LABELS[""], "Sin especificar");

  assert.deepEqual({ ...NOTE_CATEGORY_LABELS }, {
    pressing: "Sonido / Prensaje",
    purchase: "Compra / Origen",
    listening: "Escucha / General",
  });
});

// AC-V12 — price accepts a decimal comma; negatives, text and bad decimals throw.
test("AC-V12 · parsePrice accepts comma decimals and empty input as null", () => {
  assert.equal(parsePrice("20,50"), 20.5);
  assert.equal(parsePrice("20.50"), 20.5);
  assert.equal(parsePrice("0"), 0);
  assert.equal(parsePrice(20.5), 20.5);
  assert.equal(parsePrice(""), null);
  assert.equal(parsePrice("   "), null);
  assert.equal(parsePrice(null), null);
  assert.equal(parsePrice(undefined), null);
});

test("AC-V12 · negative, text and over-precise prices throw the exact message", () => {
  for (const invalid of ["-3", "abc", "20,505", -3, 1.234]) {
    assert.throws(
      () => parsePrice(invalid),
      (error) =>
        error.name === "PriceError" &&
        error.code === "INVALID_PRICE" &&
        error.message === PRICE_ERROR_MESSAGE &&
        error.message ===
          "Introduce un precio válido, mayor o igual a 0."
    );
  }
});

// AC-V16 — personal rating accepts half points in 0–10, empty is null.
test("AC-V16 · parseUserRating accepts half points and comma decimals", () => {
  assert.equal(parseUserRating("7,5"), 7.5);
  assert.equal(parseUserRating("7.5"), 7.5);
  assert.equal(parseUserRating("0"), 0);
  assert.equal(parseUserRating("0,5"), 0.5);
  assert.equal(parseUserRating("10"), 10);
  assert.equal(parseUserRating(7.5), 7.5);
  assert.equal(parseUserRating(""), null);
  assert.equal(parseUserRating(null), null);
  assert.equal(parseUserRating(undefined), null);
});

test("AC-V16 · invalid ratings throw the exact Spanish message", () => {
  for (const invalid of ["11", "7,3", "0,3", "abc", -1]) {
    assert.throws(
      () => parseUserRating(invalid),
      (error) =>
        error.name === "UserRatingError" &&
        error.code === "INVALID_USER_RATING" &&
        error.message === RATING_ERROR_MESSAGE &&
        error.message ===
          "Introduce una nota entre 0 y 10, en medios puntos."
    );
  }
});

// AC-V10 — strict dedupe order: barcode, discogsReleaseId, mbid, artist+title.
test("AC-V10 · findDuplicateVinyl resolves in barcode → discogs → mbid → text order", () => {
  const snapshot = [
    {
      id: "barcode",
      barcode: "123-456",
      discogsReleaseId: "111",
      mbid: "mbid-a",
      artist: "Artist A",
      title: "A",
    },
    {
      id: "discogs",
      barcode: "999",
      discogsReleaseId: "222",
      mbid: "mbid-b",
      artist: "Artist B",
      title: "B",
    },
    {
      id: "mbid",
      mbid: "MBID-C",
      artist: "Artist C",
      title: "C",
    },
    {
      id: "text",
      artist: "Björk",
      title: "Homogenic",
    },
  ];

  // Barcode wins even when every other criterion matches another document.
  assert.equal(
    findDuplicateVinyl(snapshot, {
      barcode: "123 456",
      discogsReleaseId: "222",
      mbid: "mbid-c",
      artist: "Björk",
      title: "Homogenic",
    }).id,
    "barcode"
  );

  // Without a barcode match, discogsReleaseId wins over mbid and text.
  assert.equal(
    findDuplicateVinyl(snapshot, {
      barcode: "000",
      discogsReleaseId: "222",
      mbid: "mbid-c",
      artist: "Björk",
      title: "Homogenic",
    }).id,
    "discogs"
  );

  // Without barcode or discogs match, mbid wins (case-insensitive).
  assert.equal(
    findDuplicateVinyl(snapshot, {
      barcode: "000",
      discogsReleaseId: "999",
      mbid: "mbid-c",
      artist: "Björk",
      title: "Homogenic",
    }).id,
    "mbid"
  );

  // Last resort: accents, case and extra spaces are ignored in artist+title.
  assert.equal(
    findDuplicateVinyl(snapshot, {
      barcode: "000",
      discogsReleaseId: "999",
      mbid: "missing",
      artist: "  BJORK ",
      title: "HOMOGENIC",
    }).id,
    "text"
  );

  // Stored normalized keys are honored too, and no criteria means no match.
  assert.equal(
    findDuplicateVinyl(
      [
        {
          id: "stored",
          artistNormalized: "pink floyd",
          titleNormalized: "meddle",
        },
      ],
      { artist: "Pink Floyd", title: "Meddle" }
    ).id,
    "stored"
  );
  assert.equal(findDuplicateVinyl(snapshot, { artist: "Unknown" }), null);
  assert.equal(findDuplicateVinyl(snapshot, {}), null);
  assert.equal(findDuplicateVinyl([], { title: "A" }), null);
});

// AC-V26 — status, format, decade and collection combine with AND; clear resets.
test("AC-V26 · combined filters require all criteria and clear restores all", () => {
  const collection = [
    {
      title: "Match",
      ownershipStatus: "owned",
      vinylFormat: "LP",
      releaseYear: 1975,
      collectionIds: ["crate"],
      isFavorite: true,
    },
    {
      title: "Wrong format",
      ownershipStatus: "owned",
      vinylFormat: "EP",
      releaseYear: 1975,
      collectionIds: ["crate"],
    },
    {
      title: "Wrong decade",
      ownershipStatus: "owned",
      vinylFormat: "LP",
      releaseYear: 1990,
      collectionIds: ["crate"],
    },
    {
      title: "Wrong collection",
      ownershipStatus: "owned",
      vinylFormat: "LP",
      releaseYear: 1975,
      collectionIds: ["other"],
    },
    {
      title: "Wrong status",
      ownershipStatus: "wishlist",
      vinylFormat: "LP",
      releaseYear: 1975,
      collectionIds: ["crate"],
    },
  ];

  const filters = {
    status: "owned",
    vinylFormat: "LP",
    decadeId: "1970s",
    collection: "crate",
  };

  assert.deepEqual(
    filterVinyls(collection, filters).map((vinyl) => vinyl.title),
    ["Match"]
  );

  // Favorites is a pseudo-filter combinable with the rest.
  assert.deepEqual(
    filterVinyls(collection, { ...filters, favorite: true }).map(
      (vinyl) => vinyl.title
    ),
    ["Match"]
  );

  // Clearing filters ("Limpiar filtros") restores every item in order.
  assert.deepEqual(
    filterVinyls(collection, {}).map((vinyl) => vinyl.title),
    collection.map((vinyl) => vinyl.title)
  );
  assert.deepEqual(
    filterVinyls(collection, {
      status: "all",
      vinylFormat: "all",
      decadeId: "all",
      collection: "all",
    }).map((vinyl) => vinyl.title),
    collection.map((vinyl) => vinyl.title)
  );
});

// AC-V27 — search matches label, catalog number, barcode and tracklist songs.
test("AC-V27 · search finds label, catno, barcode and tracklist song", () => {
  const collection = [
    {
      title: "Meddle",
      artist: "Pink Floyd",
      label: "Harvest",
      catalogNumber: "SHVL 804",
      barcode: "0 12345 67890 1",
      tracklist: [
        { position: "A1", title: "One of These Days" },
        { position: "B1", title: "Echoes" },
      ],
    },
    {
      title: "Unrelated",
      artist: "Other Artist",
      label: "Other Label",
      catalogNumber: "OTHER 1",
      barcode: "9999999999999",
      tracklist: [{ position: "A1", title: "Different Song" }],
    },
  ];

  for (const query of [
    "Harvest",
    "SHVL 804",
    "0-12345-67890-1",
    "012345678901",
    "Echoes",
    "echoes",
  ]) {
    assert.deepEqual(
      filterVinyls(collection, { query }).map((vinyl) => vinyl.title),
      ["Meddle"],
      query
    );
  }

  assert.deepEqual(
    filterVinyls(collection, { query: "" }).map((vinyl) => vinyl.title),
    ["Meddle", "Unrelated"]
  );
});

// AC-V28 — exactly 7 sort keys, nulls last, es-ES collation, default addedAt.
test("AC-V28 · seven sorts keep every vinyl with nulls last", () => {
  assert.equal(SORT_OPTIONS.length, 7);
  assert.deepEqual(
    SORT_OPTIONS.map((option) => option.value),
    [
      "addedAt",
      "releaseYear",
      "purchasePrice",
      "estimatedValue",
      "userRating",
      "artist",
      "title",
    ]
  );

  const collection = [
    {
      title: "Zapata",
      artist: "Ana",
      addedAt: 1000,
      releaseYear: 2000,
      purchasePrice: 20,
      estimatedValue: 50,
      userRating: 5,
    },
    {
      title: "Ámbar",
      artist: "",
      addedAt: null,
      releaseYear: null,
      purchasePrice: null,
      estimatedValue: null,
      userRating: null,
    },
    {
      title: "dark",
      artist: "Bob",
      addedAt: 3000,
      releaseYear: 2020,
      purchasePrice: 30,
      estimatedValue: 70,
      userRating: 9,
    },
    {
      title: "Árbol",
      artist: "Carla",
      addedAt: 2000,
      releaseYear: 2010,
      purchasePrice: 10,
      estimatedValue: 60,
      userRating: 7,
    },
  ];

  const byTitle = (vinyls) => vinyls.map((vinyl) => vinyl.title);
  const numericDesc = ["dark", "Árbol", "Zapata", "Ámbar"];

  const expected = {
    addedAt: numericDesc,
    releaseYear: numericDesc,
    purchasePrice: ["dark", "Zapata", "Árbol", "Ámbar"],
    estimatedValue: numericDesc,
    userRating: numericDesc,
    artist: ["Zapata", "dark", "Árbol", "Ámbar"],
    title: ["Ámbar", "Árbol", "dark", "Zapata"],
  };

  for (const option of SORT_OPTIONS) {
    const sorted = sortVinyls(collection, option.value);
    assert.equal(sorted.length, collection.length, option.value);
    assert.deepEqual(byTitle(sorted), expected[option.value], option.value);
  }

  // Default sort is "Fecha de añadido" (addedAt desc, nulls last).
  assert.deepEqual(byTitle(sortVinyls(collection)), expected.addedAt);
});

// AC-V29 — exact figures for the documented package (3 owned + 1 wishlist).
test("AC-V29 · computeVinylsStats returns the exact AC-V29 values", () => {
  const collection = [
    {
      title: "A",
      ownershipStatus: "owned",
      purchasePrice: 20,
      tracklist: Array.from({ length: 8 }, (_, index) => ({
        title: `A${index + 1}`,
      })),
      userRating: 8,
    },
    {
      title: "B",
      ownershipStatus: "owned",
      purchasePrice: 35.5,
      tracklist: Array.from({ length: 12 }, (_, index) => ({
        title: `B${index + 1}`,
      })),
      userRating: 7,
    },
    {
      title: "C",
      ownershipStatus: "owned",
      purchasePrice: null,
      tracklist: Array.from({ length: 4 }, (_, index) => ({
        title: `C${index + 1}`,
      })),
      userRating: null,
    },
    {
      title: "D",
      ownershipStatus: "wishlist",
      purchasePrice: 99,
      tracklist: [{ title: "Ignored" }],
      userRating: 10,
    },
  ];

  const stats = computeVinylsStats(collection);

  assert.equal(stats.ownedCount, 3);
  assert.equal(stats.wishlistCount, 1);
  assert.equal(stats.totalInvested, "55,50 €");
  assert.equal(stats.avgPurchasePrice, "27,75 €");
  assert.equal(stats.mostExpensive, "B · 35,50 €");
  assert.equal(stats.totalTracks, 24);
  assert.equal(stats.avgUserRating, "7,5");
});

// AC-V33 — es-ES currency: thousands dot, decimal comma and euro symbol.
test("AC-V33 · currency stats use es-ES formatting", () => {
  const stats = computeVinylsStats([
    {
      title: "Box set",
      ownershipStatus: "owned",
      purchasePrice: 12345.5,
      tracklist: [],
      userRating: 6.5,
    },
  ]);

  assert.equal(stats.totalInvested, "12.345,50 €");
  assert.equal(stats.avgPurchasePrice, "12.345,50 €");
  assert.equal(stats.mostExpensive, "Box set · 12.345,50 €");
  assert.equal(stats.avgUserRating, "6,5");

  for (const value of Object.values(stats)) {
    assert.equal(String(value).includes("NaN"), false);
    assert.equal(String(value).includes("undefined"), false);
  }
});

// AC-V41 — an empty collection shows a dash in every statistic, never NaN.
test("AC-V41 · empty collection yields a dash for every statistic", () => {
  for (const collection of [[], [null, undefined, "x"]]) {
    const stats = computeVinylsStats(collection);
    for (const value of Object.values(stats)) {
      assert.equal(value, "—");
    }
  }

  const stats = computeVinylsStats(null);
  for (const value of Object.values(stats)) {
    assert.equal(value, "—");
  }

  assert.deepEqual(filterVinyls([]), []);
  assert.deepEqual(sortVinyls([]), []);
});

// AC-V36 — legacy docs are filled in memory; stats never produce NaN.
test("AC-V36 · normalizeVinylDoc fills legacy defaults and stats stay NaN-free", () => {
  const legacy = {
    title: "  Dark Side of the Moon  ",
    artist: "Pink Floyd",
    releaseYear: 1973,
    purchasePrice: "not-a-number",
    estimatedValue: undefined,
  };

  const normalized = normalizeVinylDoc(legacy);

  assert.equal(normalized.ownershipStatus, "owned");
  assert.equal(normalized.currency, "EUR");
  assert.equal(normalized.conditionMedia, "");
  assert.equal(normalized.conditionSleeve, "");
  assert.equal(normalized.vinylFormat, null);
  assert.equal(normalized.rpm, null);
  assert.equal(normalized.decadeId, "1970s");
  assert.deepEqual(normalized.tracklist, []);
  assert.deepEqual(normalized.genres, []);
  assert.deepEqual(normalized.tags, []);
  assert.deepEqual(normalized.collectionIds, []);
  assert.equal(normalized.isFavorite, false);
  assert.equal(normalized.purchasePrice, null);
  assert.equal(normalized.estimatedValue, null);
  assert.equal(normalized.userRating, null);
  assert.equal(normalized.barcode, null);
  assert.equal(normalized.discogsReleaseId, null);
  assert.equal(normalized.mbid, null);
  assert.equal(normalized.title, "Dark Side of the Moon");
  assert.equal(normalized.titleNormalized, "dark side of the moon");
  assert.equal(normalized.artist, "Pink Floyd");
  assert.equal(normalized.artistNormalized, "pink floyd");

  // Read-only normalization: the original document is untouched.
  assert.equal(Object.hasOwn(legacy, "ownershipStatus"), false);
  assert.equal(Object.hasOwn(legacy, "tracklist"), false);
  assert.equal(Object.hasOwn(legacy, "currency"), false);
  assert.equal(legacy.title, "  Dark Side of the Moon  ");

  // A missing release year leaves decadeId null instead of NaN.
  assert.equal(normalizeVinylDoc({ title: "No year" }).decadeId, null);

  const stats = computeVinylsStats([legacy]);
  assert.equal(stats.ownedCount, 1);
  assert.equal(stats.wishlistCount, 0);
  assert.equal(stats.totalInvested, "0,00 €");
  assert.equal(stats.avgPurchasePrice, "—");
  assert.equal(stats.mostExpensive, "—");
  assert.equal(stats.totalTracks, 0);
  assert.equal(stats.avgUserRating, "—");

  for (const key of [
    "ownedCount",
    "wishlistCount",
    "totalTracks",
  ]) {
    assert.equal(typeof stats[key], "number");
    assert.equal(Number.isNaN(stats[key]), false);
  }
  for (const value of Object.values(stats)) {
    assert.equal(String(value).includes("NaN"), false);
    assert.equal(String(value).includes("undefined"), false);
  }

  // Filters and sorting also see the normalized defaults.
  assert.equal(filterVinyls([legacy], { query: "pink floyd" }).length, 1);
  assert.equal(filterVinyls([legacy], { status: "owned" }).length, 1);
  assert.equal(sortVinyls([legacy], "userRating").length, 1);
});
