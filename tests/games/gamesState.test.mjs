// T-G17 · Pure-state suite for the Videojuegos section.
// AC-G09, AC-G11, AC-G15, AC-G16, AC-G17, AC-G24, AC-G26, AC-G27,
// AC-G28 and AC-G37 (REQ-G16, NFR-G07). No network and no mocks.

import assert from "node:assert/strict";
import test from "node:test";

import {
  STATUS_LABELS,
  DLC_STATUS_LABELS,
  OWNED_LABELS,
  GENRE_LABELS_ES,
  statusLabel,
  dlcStatusLabel,
  ownedLabel,
  genreLabelEs,
  findDuplicateGame,
  setStatus,
  incrementCompletion,
  decrementCompletion,
  parsePlaytimeHours,
  parseUserRating,
  PlaytimeError,
  UserRatingError,
  filterGames,
  DEFAULT_LIBRARY_FILTERS,
  sortGames,
  SORT_OPTIONS,
  computeGamesStats,
  normalizeGameDoc,
} from "../../js/games/gamesState.js";

// AC-G09 — visible status labels are Spanish, never the internal value.
test("AC-G09 · status labels are Spanish and never expose the internal value", () => {
  const expected = {
    backlog: "Pendiente",
    playing: "Jugando",
    completed: "Completado",
    dropped: "Abandonado",
    wishlist: "Lista de deseos",
  };

  assert.deepEqual({ ...STATUS_LABELS }, expected);

  for (const [value, label] of Object.entries(expected)) {
    assert.equal(statusLabel(value), label);
    assert.notEqual(statusLabel(value), value);
  }
});

// AC-G24 — DLC status selector options in Spanish; "Omitido" persists skipped.
test("AC-G24 · DLC labels are Pendiente/Jugando/Completado/Omitido", () => {
  assert.deepEqual(
    { ...DLC_STATUS_LABELS },
    {
      pending: "Pendiente",
      playing: "Jugando",
      completed: "Completado",
      skipped: "Omitido",
    }
  );

  assert.equal(dlcStatusLabel("pending"), "Pendiente");
  assert.equal(dlcStatusLabel("playing"), "Jugando");
  assert.equal(dlcStatusLabel("completed"), "Completado");
  assert.equal(dlcStatusLabel("skipped"), "Omitido");
  assert.equal(dlcStatusLabel("unknown"), "—");
});

test("AC-G09 · owned and genre labels are Spanish with literal fallback", () => {
  assert.equal(OWNED_LABELS.true, "Lo tengo");
  assert.equal(OWNED_LABELS.false, "No lo tengo");
  assert.equal(ownedLabel(true), "Lo tengo");
  assert.equal(ownedLabel(false), "No lo tengo");
  assert.equal(ownedLabel(undefined), "No lo tengo");

  assert.equal(GENRE_LABELS_ES.RPG, "Juego de rol");
  assert.equal(genreLabelEs("RPG"), "Juego de rol");
  assert.equal(genreLabelEs("Board Games"), "Juegos de mesa");
  assert.equal(genreLabelEs("Unknown Genre"), "Unknown Genre");
  assert.equal(genreLabelEs(""), "—");
});

// AC-G11 — dedupe order: steamAppId, then rawgId, then titleNormalized.
test("AC-G11 · findDuplicateGame matches by steamAppId, rawgId, then title", () => {
  const snapshot = [
    {
      id: "steam-730",
      title: "Counter-Strike",
      steamAppId: 730,
      rawgId: 1,
    },
    { id: "rawg-5286", title: "Celeste", rawgId: 5286 },
    {
      id: "manual-hk",
      title: "Hollow Knight",
      titleNormalized: "hollow knight",
    },
  ];

  // steamAppId wins even when rawgId and title match other documents.
  assert.equal(
    findDuplicateGame(snapshot, {
      steamAppId: 730,
      rawgId: 5286,
      title: "Hollow Knight",
    }).id,
    "steam-730"
  );

  // rawgId wins over a title match when the candidate has no Steam id.
  assert.equal(
    findDuplicateGame(snapshot, {
      steamAppId: 999,
      rawgId: 5286,
      title: "Hollow Knight",
    }).id,
    "rawg-5286"
  );

  // Normalized title fallback (case, accents and extra spaces collapsed).
  assert.equal(
    findDuplicateGame(snapshot, { title: " HÓLLOW   KNIGHT " }).id,
    "manual-hk"
  );

  assert.equal(findDuplicateGame(snapshot, { title: "Missing" }), null);
  assert.equal(findDuplicateGame(snapshot, {}), null);
});

// AC-G15 — completion count transitions, including idempotent completed.
test("AC-G15 · +1 partida completes a playing game and stamps now", () => {
  const now = { seconds: 1_700_000_000, nanoseconds: 0 };

  assert.deepEqual(
    incrementCompletion({ status: "playing", completionCount: 0 }, now),
    {
      completionCount: 1,
      completedAt: now,
      lastPlayedAt: now,
      status: "completed",
    }
  );
});

test("AC-G15 · -1 partida at one recovers playing or backlog", () => {
  const startedAt = { seconds: 1_700_000_000, nanoseconds: 0 };

  assert.deepEqual(
    decrementCompletion({
      status: "completed",
      completionCount: 1,
      completedAt: startedAt,
      startedAt,
    }),
    { completionCount: 0, completedAt: null, status: "playing" }
  );

  assert.deepEqual(
    decrementCompletion({
      status: "completed",
      completionCount: 1,
      completedAt: startedAt,
    }),
    { completionCount: 0, completedAt: null, status: "backlog" }
  );
});

test("AC-G15 · +1 partida on dropped raises the count but keeps dropped", () => {
  const now = { seconds: 1_700_000_000, nanoseconds: 0 };
  const patch = incrementCompletion(
    { status: "dropped", completionCount: 2 },
    now
  );

  assert.equal(patch.completionCount, 3);
  assert.equal(patch.completedAt, now);
  assert.equal(patch.lastPlayedAt, now);
  assert.equal(Object.hasOwn(patch, "status"), false);
});

test("AC-G15 · choosing Completado while already completed is idempotent", () => {
  const completedAt = { seconds: 1_600_000_000, nanoseconds: 0 };
  const later = { seconds: 1_700_000_000, nanoseconds: 0 };

  assert.deepEqual(
    setStatus(
      {
        status: "completed",
        completionCount: 1,
        completedAt,
        lastPlayedAt: completedAt,
      },
      "completed",
      later
    ),
    { status: "completed" }
  );
});

test("AC-G15 · selecting Completado from playing adds exactly one game", () => {
  const now = { seconds: 1_700_000_000, nanoseconds: 0 };

  assert.deepEqual(setStatus({ status: "playing", completionCount: 0 }, "completed", now), {
    status: "completed",
    completionCount: 1,
    completedAt: now,
    lastPlayedAt: now,
  });
});

// AC-G16 — hours parsing accepts comma decimals and rejects invalid input.
test("AC-G16 · parsePlaytimeHours converts hours to minutes with comma support", () => {
  assert.equal(parsePlaytimeHours("12,5"), 750);
  assert.equal(parsePlaytimeHours("12.5"), 750);
  assert.equal(parsePlaytimeHours(0), 0);
});

test("AC-G16 · invalid playtime throws the exact Spanish message", () => {
  for (const invalid of ["-5", "abc", "", null, undefined]) {
    assert.throws(
      () => parsePlaytimeHours(invalid),
      (error) =>
        error instanceof PlaytimeError &&
        error.code === "INVALID_PLAYTIME" &&
        error.message ===
          "Introduce las horas jugadas, en positivo (admite decimales)."
    );
  }
});

// AC-G17 — personal rating accepts half points in 0–10 with exact message.
test("AC-G17 · parseUserRating accepts comma decimals and empty as null", () => {
  assert.equal(parseUserRating("7,5"), 7.5);
  assert.equal(parseUserRating("7.5"), 7.5);
  assert.equal(parseUserRating(""), null);
  assert.equal(parseUserRating(null), null);
  assert.equal(parseUserRating("0"), 0);
  assert.equal(parseUserRating("10"), 10);
});

test("AC-G17 · invalid rating throws the exact Spanish message", () => {
  for (const invalid of ["11", "0,3", "abc"]) {
    assert.throws(
      () => parseUserRating(invalid),
      (error) =>
        error instanceof UserRatingError &&
        error.code === "INVALID_USER_RATING" &&
        error.message === "Introduce una nota entre 0 y 10, en medios puntos."
    );
  }
});

// AC-G26 — five combined filters narrow the library; clearing restores it.
test("AC-G26 · combined filters require all criteria and clear restores all", () => {
  const library = [
    {
      title: "Elden Ring",
      status: "playing",
      platform: "PS5",
      owned: true,
      genres: ["RPG"],
      collectionIds: ["saga-souls"],
    },
    {
      title: "Elden Ring decoy",
      status: "playing",
      platform: "PC",
      owned: true,
      genres: ["RPG"],
      collectionIds: ["saga-souls"],
    },
    {
      title: "Dark Souls",
      status: "completed",
      platform: "PS5",
      owned: true,
      genres: ["RPG"],
      collectionIds: ["saga-souls"],
    },
    {
      title: "Bloodborne",
      status: "playing",
      platform: "PS5",
      owned: false,
      genres: ["RPG"],
      collectionIds: ["saga-souls"],
    },
    {
      title: "Demon's Souls",
      status: "playing",
      platform: "PS5",
      owned: true,
      genres: ["Action"],
      collectionIds: ["saga-souls"],
    },
    {
      title: "Sekiro",
      status: "playing",
      platform: "PS5",
      owned: true,
      genres: ["RPG"],
      collectionIds: ["other"],
    },
  ];

  const filters = {
    status: "playing",
    platform: "PS5",
    owned: "true",
    genre: "RPG",
    collection: "saga-souls",
  };

  assert.deepEqual(
    filterGames(library, filters).map((game) => game.title),
    ["Elden Ring"]
  );

  assert.equal(library.length, 6);
  assert.equal(filterGames(library, DEFAULT_LIBRARY_FILTERS).length, 6);
  assert.deepEqual(
    filterGames(library, DEFAULT_LIBRARY_FILTERS).map((game) => game.title),
    library.map((game) => game.title)
  );
});

// AC-G27 — seven sort keys, nulls last, and es-ES title collation.
test("AC-G27 · all seven sorts keep every game and put nulls last", () => {
  const library = [
    {
      title: "Zapata",
      addedAt: 1000,
      lastPlayedAt: 1000,
      playtimeMinutes: 100,
      userRating: 5,
      metacritic: 50,
      releaseYear: 2000,
    },
    {
      title: "Ámbar",
      addedAt: null,
      lastPlayedAt: null,
      playtimeMinutes: null,
      userRating: null,
      metacritic: null,
      releaseYear: null,
    },
    {
      title: "dark",
      addedAt: 3000,
      lastPlayedAt: 3000,
      playtimeMinutes: 300,
      userRating: 9,
      metacritic: 90,
      releaseYear: 2020,
    },
    {
      title: "Árbol",
      addedAt: 2000,
      lastPlayedAt: 2000,
      playtimeMinutes: 200,
      userRating: 7,
      metacritic: 70,
      releaseYear: 2010,
    },
  ];

  assert.equal(SORT_OPTIONS.length, 7);
  assert.deepEqual(
    SORT_OPTIONS.map((option) => option.value),
    [
      "addedAt",
      "lastPlayedAt",
      "playtimeMinutes",
      "userRating",
      "metacritic",
      "releaseYear",
      "title",
    ]
  );

  const numericOrder = ["dark", "Árbol", "Zapata", "Ámbar"];

  for (const option of SORT_OPTIONS) {
    const sorted = sortGames(library, option.value);
    assert.equal(sorted.length, library.length, option.value);

    if (option.value === "title") {
      // es-ES collation: accented vowels sort as their base letters.
      assert.deepEqual(
        sorted.map((game) => game.title),
        ["Ámbar", "Árbol", "dark", "Zapata"]
      );
    } else {
      assert.deepEqual(
        sorted.map((game) => game.title),
        numericOrder,
        option.value
      );
    }
  }
});

// AC-G28 — exact stats for fixtures A, B and C.
test("AC-G28 · computeGamesStats returns the exact AC-G28 values", () => {
  const library = [
    {
      title: "A",
      status: "completed",
      playtimeMinutes: 1200,
      owned: true,
      ownedDlcCount: 1,
      userRating: 8.5,
      metacritic: 87,
    },
    {
      title: "B",
      status: "playing",
      playtimeMinutes: 600,
      owned: false,
      userRating: null,
      metacritic: null,
      rawgRating: 4.0,
    },
    { title: "C", status: "backlog", playtimeMinutes: 0 },
  ];

  const stats = computeGamesStats(library);

  assert.equal(stats.completedCount, 1);
  assert.equal(stats.playingCount, 1);
  assert.equal(stats.ownedGames, 1);
  assert.equal(stats.ownedDlcs, 1);
  assert.equal(stats.totalHours, "30,0");
  assert.equal(stats.avgUserRating, "8,5");
  assert.equal(stats.avgExternalRating, "8,4");
});

test("AC-G28 · empty library yields dashes for every statistic", () => {
  const stats = computeGamesStats([]);
  for (const value of Object.values(stats)) {
    assert.equal(value, "—");
  }
});

// AC-G37 — legacy documents are normalized in memory without a migration.
test("AC-G37 · normalizeGameDoc fills legacy defaults and stats stay numeric", () => {
  const legacy = {
    title: " Pokémon   Rojo ",
    rawgId: 123,
  };

  const normalized = normalizeGameDoc(legacy);

  assert.equal(normalized.status, "backlog");
  assert.equal(normalized.titleNormalized, "pokemon rojo");
  assert.equal(normalized.playtimeMinutes, 0);
  assert.equal(normalized.completionCount, 0);
  assert.equal(normalized.dlcCount, 0);
  assert.equal(normalized.ownedDlcCount, 0);
  assert.deepEqual(normalized.collectionIds, []);
  assert.deepEqual(normalized.genres, []);

  // Read-only normalization: the original document is untouched.
  assert.equal(Object.hasOwn(legacy, "status"), false);
  assert.equal(Object.hasOwn(legacy, "playtimeMinutes"), false);

  const stats = computeGamesStats([legacy]);
  for (const key of [
    "completedCount",
    "playingCount",
    "ownedGames",
    "ownedDlcs",
  ]) {
    assert.equal(typeof stats[key], "number");
    assert.equal(Number.isNaN(stats[key]), false);
  }
  assert.equal(stats.totalHours, "0,0");
  assert.equal(stats.avgUserRating, "—");
  assert.equal(stats.avgExternalRating, "—");

  // Filters and sorting also see the normalized defaults.
  assert.equal(filterGames([legacy], { query: "pokemon" }).length, 1);
  assert.equal(sortGames([legacy], "userRating").length, 1);
});
