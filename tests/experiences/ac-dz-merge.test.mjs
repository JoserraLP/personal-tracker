// =============================================================
// DZ-T5a — ALG-DEDUP-01 · pure fusion of cached + remote artists
// (openspec/changes/experiences-deezer-artists-cache/specs-delta.md §4).
//
// AC-DEDUP-01-a: cache `[{artistId:"13",…}]` + remote
//   `[{13 Eminem},{117 Dr. Dre}]` → 2 artists, `"13"` exactly once and
//   the cached version wins.
// AC-DEDUP-01-b: `limit: 1` → only the cached head (`"Eminem"`).
// Plus the contract of ALG-DEDUP-01: cache-first on an `imageUrl`
// conflict, `source:"manual"` cache entries participate and the inputs
// are never mutated.
//
// Harness: the view module is imported for real with `mock.module`
// doubles of the repository and the API client (Q-E03: no network, no
// Firebase), so `mergeArtists` runs as a pure function. Flag
// `--experimental-test-module-mocks`. UTF-8 without BOM.
// =============================================================

import assert from "node:assert/strict";
import test, { mock } from "node:test";

const REPO_URL = new URL(
  "../../js/experiences/experiencesRepository.js",
  import.meta.url
).href;

const API_URL = new URL(
  "../../js/experiences/experiencesApiClient.js",
  import.meta.url
).href;

// Both collaborators of the view are replaced wholesale: `js/firebase.js`
// and the network are never reached (Q-E03).
mock.module(REPO_URL, {
  namedExports: {
    OTHER_CATEGORY_ID: "cat_challenges_other",
    seedExperienceCategories: async () => {},
    migrateLegacyExperiences: async () => ({ migrated: 0 }),
    listExperienceCategories: async () => [],
    listExperiences: async () => [],
    addExperience: async () => {},
    updateExperience: async () => {},
    deleteExperience: async () => {},
    setExperienceStatus: async () => {},
    upsertExperienceCategory: async (input) => input,
    renameExperienceCategory: async () => {},
    deleteExperienceCategory: async () => ({ reassigned: 0 }),
    getRecentArtists: async () => [],
    upsertRecentArtist: async () => {},
  },
});

mock.module(API_URL, {
  namedExports: {
    GEOCODING_UNAVAILABLE: "GEOCODING_UNAVAILABLE",
    searchCities: async () => [],
    searchArtists: async () => ({ ok: true, kind: "success", artists: [] }),
    isGeocodingUnavailable: () => false,
    buildManualArtist: (name) => ({
      id: null,
      name,
      source: "manual",
      imageUrl: null,
    }),
    toTravelData: () => ({}),
  },
});

const { mergeArtists } = await import("../../js/experiences/experiencesView.js");

/* ------------------------------------------------------------------ */
/* Fixtures (spec §4)                                                  */
/* ------------------------------------------------------------------ */

const T1 = 1_700_000_000_000;

const CACHED_EMINEM = {
  artistId: "13",
  name: "Eminem",
  normalizedName: "eminem",
  usedAt: T1,
  source: "remote",
};

const REMOTE = [
  { artistId: "13", name: "Eminem", normalizedName: "eminem", source: "remote" },
  { artistId: "117", name: "Dr. Dre", normalizedName: "dr. dre", source: "remote" },
];

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

test("AC-DEDUP-01-a · cache + remoto → 2 artistas, el id 13 una sola vez y gana la versión cacheada", () => {
  const merged = mergeArtists([CACHED_EMINEM], REMOTE, 10);

  assert.equal(merged.length, 2, "Eminem (cache) + Dr. Dre (remoto)");
  assert.equal(
    merged.filter((artist) => artist.artistId === "13").length,
    1,
    'artistId:"13" aparece exactamente una vez'
  );

  const eminem = merged.find((artist) => artist.artistId === "13");
  assert.equal(eminem.usedAt, T1, "gana la versión cacheada");
  assert.equal(eminem.name, "Eminem");

  assert.deepEqual(
    merged.map((artist) => artist.artistId),
    ["13", "117"],
    "el cacheado encabeza, el remoto sigue en orden de llegada"
  );
});

test("AC-DEDUP-01-b · limit 1 → solo el artista cacheado (Eminem) encabeza la lista", () => {
  const merged = mergeArtists([CACHED_EMINEM], REMOTE, 1);

  assert.equal(merged.length, 1, "el límite recorta a uno");
  assert.equal(merged[0].artistId, "13");
  assert.equal(merged[0].name, "Eminem");
  assert.equal(merged[0].usedAt, T1, "el cacheado, no el remoto");
});

test("ALG-DEDUP-01 · cache-first en imageUrl: el remoto completa la imagen que falta", () => {
  const cache = [{ ...CACHED_EMINEM }];
  delete cache[0].imageUrl;

  const merged = mergeArtists(
    cache,
    [{ artistId: "13", name: "Eminem", imageUrl: "https://img/eminem.jpg", source: "remote" }],
    10
  );

  assert.equal(merged.length, 1, "sin duplicados por artistId");
  assert.equal(
    merged[0].imageUrl,
    "https://img/eminem.jpg",
    "la cacheada sin imagen se completa con la del remoto"
  );
  assert.equal(merged[0].usedAt, T1, "sigue siendo la entrada cacheada");

  // La inversa: la cacheada con imagen no la pisa la remota.
  const withImage = mergeArtists(
    [{ ...CACHED_EMINEM, imageUrl: "https://img/cache.jpg" }],
    [{ artistId: "13", name: "Eminem", imageUrl: "https://img/remote.jpg", source: "remote" }],
    10
  );
  assert.equal(withImage[0].imageUrl, "https://img/cache.jpg", "la cacheada gana");
});

test("ALG-DEDUP-01 · las entradas cacheadas source:'manual' participan y se devuelven como NormalizedArtist", () => {
  const manual = {
    artistId: "33",
    name: "Radio Árbol",
    normalizedName: "radio arbol",
    usedAt: T1 + 1000,
    source: "manual",
  };

  const merged = mergeArtists([manual, CACHED_EMINEM], REMOTE, 10);

  assert.equal(merged.length, 3, "manual + Eminem + Dr. Dre");
  assert.equal(merged[0].artistId, "33", "el más reciente primero");
  assert.equal(merged[0].source, "manual", "la fuente manual se conserva");
  assert.equal(merged[0].name, "Radio Árbol");
});

test("ALG-DEDUP-01 · mergeArtists es puro: no muta ni la cache ni el remoto", () => {
  const cache = [{ ...CACHED_EMINEM }];
  const remote = REMOTE.map((artist) => ({ ...artist }));
  const cacheSnapshot = JSON.stringify(cache);
  const remoteSnapshot = JSON.stringify(remote);

  const merged = mergeArtists(cache, remote, 10);

  assert.equal(JSON.stringify(cache), cacheSnapshot, "la cache no cambia");
  assert.equal(JSON.stringify(remote), remoteSnapshot, "el remoto no cambia");
  assert.notEqual(merged[0], cache[0], "las entradas son copias");

  merged[0].name = "mutado";
  assert.equal(cache[0].name, "Eminem", "mutar el resultado no toca la entrada");
});
