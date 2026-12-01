// T-E14 (issue #226) — Suite del módulo puro `js/experiences/experiencesState.js`.
//
// REQ-E11: tests automatizados en `tests/experiences/*.test.mjs` ejecutables
//          con `node --test --experimental-test-module-mocks`.
// AC-E01: categorías seed DB-E01 intactas tras normalizar + defaults parciales.
// AC-E06: rating/fechas/daysCount conservados con `isRepeatable`, rating
//         fuera de 1-10 ⇒ null y `computeDaysCount` inclusive (`end < start`
//         ⇒ null).
// AC-E10: estadísticas de viajes («2 realizados · 1 pendientes», países,
//         ciudad deduplicada, 8 días, país más visitado).
// AC-E11: estadísticas de conciertos con desglose de entradas (eje único
//         `status`, topArtist solo sobre `done`, 95,00 €).
// AC-E12: pool de ruleta por presupuesto y `pickRandomExperience` con
//         `random` inyectable.
// AC-E14: filtros combinables + query NFD sin tildes y 4 órdenes con nulos
//         al final y colación `es-ES`.
// AC-E09 base: `deriveCountrySummaries` (agregados por país visitado).
//
// Sin red, sin timers y sin mocks: el módulo es ESM puro y solo importa
// datos puros de `worldCountriesData.js`. Si alguna aserción falla, el
// defecto está en T-E01 (`js/experiences/experiencesState.js`), no aquí.
// Nombres de prueba en español; identificadores en inglés. UTF-8 sin BOM.

import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeExperience,
  normalizeExperienceCategory,
  computeDaysCount,
  isValidCategorySlug,
  filterExperiences,
  sortExperiences,
  computeExperienceStats,
  getVisitedCountryCodes,
  deriveCountrySummaries,
  computeRoulettePool,
  pickRandomExperience,
} from "../../js/experiences/experiencesState.js";
import {
  WORLD_COUNTRIES,
  WORLD_COUNTRY_COUNT,
} from "../../js/experiences/worldCountriesData.js";

/** Mismo formateador que usa el panel de estadísticas (UI-E10, D-E09). */
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

// -------------------------------------------------------------
// REQ-E11 — normalización de documentos parciales (ALG-E01, DB-E01)
// -------------------------------------------------------------

test("REQ-E11 · normalización parcial sin undefined/NaN con defectos DB-E01", () => {
  const raw = {
    id: 42,
    title: undefined,
    categoryId: null,
    modalType: "vuelo",
    status: "hecho",
    startDate: "no-es-fecha",
    endDate: undefined,
    daysCount: 999,
    cost: NaN,
    currency: 42,
    rating: 12,
    companions: "",
    notes: 7,
    imageUrl: "  ",
    isRepeatable: "yes",
    travelData: "nope",
    concertData: 42,
    createdAt: undefined,
    updatedAt: undefined,
  };

  const experience = normalizeExperience(raw);
  const values = Object.values(experience);

  assert.equal(
    values.some((value) => value === undefined),
    false,
    "REQ-E11 · ningún valor undefined"
  );
  assert.equal(
    values.some((value) => typeof value === "number" && !Number.isFinite(value)),
    false,
    "REQ-E11 · ningún NaN"
  );
  assert.equal(
    /NaN|undefined/.test(JSON.stringify(experience)),
    false,
    "REQ-E11 · el JSON no contiene NaN ni undefined"
  );

  // Defectos exactos DB-E01 / ALG-E01.
  assert.equal(experience.id, "42");
  assert.equal(experience.title, "");
  assert.equal(experience.categoryId, "cat_challenges_other");
  assert.equal(experience.modalType, "general");
  assert.equal(experience.status, "wishlist");
  assert.equal(experience.startDate, null);
  assert.equal(experience.endDate, null);
  assert.equal(experience.daysCount, null);
  assert.equal(experience.cost, null);
  assert.equal(experience.currency, "EUR");
  assert.equal(experience.rating, null);
  assert.equal(experience.companions, null);
  assert.equal(experience.notes, null);
  assert.equal(experience.imageUrl, null);
  assert.equal(experience.isRepeatable, false);
  assert.equal(experience.travelData, null);
  assert.equal(experience.concertData, null);
  assert.equal(experience.createdAt, null);
  assert.equal(experience.updatedAt, null);
});

test("REQ-E11 · importes, coordenadas y subdocumentos nunca NaN ni fuera de rango", () => {
  const experience = normalizeExperience({
    title: "  Bicicleta eléctrica  ",
    cost: "12,50",
    travelData: { city: "  París ", countryCode: "fr", lat: "x", lon: 200 },
    concertData: { ticketStatus: "pagada", artists: [{}, { name: "   " }] },
  });

  assert.equal(experience.title, "Bicicleta eléctrica");
  assert.equal(experience.cost, 12.5);
  assert.equal(normalizeExperience({ cost: -3 }).cost, null);
  assert.equal(normalizeExperience({ cost: "abc" }).cost, null);

  assert.equal(experience.travelData.city, "París");
  assert.equal(experience.travelData.countryCode, "FR");
  assert.equal(experience.travelData.lat, null);
  assert.equal(experience.travelData.lon, null);

  assert.deepEqual(experience.concertData.artists, []);
  assert.equal(experience.concertData.ticketStatus, "pending_ticket");
  assert.equal(experience.concertData.venue, null);
});

test("REQ-E11 · documento legado deriva status/startDate/notes conservando campos", () => {
  const legacy = normalizeExperience({
    title: "Viaje a Lisboa",
    description: "Puente en mayo",
    date: "2024-05-01",
    done: true,
  });

  assert.equal(legacy.status, "done");
  assert.equal(legacy.startDate, "2024-05-01");
  assert.equal(legacy.notes, "Puente en mayo");
  assert.equal(legacy.daysCount, 1);
  // Los campos legados originales se conservan (D-E11, no destructivo).
  assert.equal(legacy.done, true);
  assert.equal(legacy.date, "2024-05-01");
  assert.equal(legacy.description, "Puente en mayo");

  const pending = normalizeExperience({ title: "Pendiente", done: false });
  assert.equal(pending.status, "wishlist");
});

test("REQ-E11 · colecciones no-array ⇒ resultados vacíos o ceros, sin lanzar", () => {
  assert.deepEqual(filterExperiences(null), []);
  assert.deepEqual(filterExperiences(undefined, null), []);
  assert.deepEqual(sortExperiences("nope"), []);
  assert.deepEqual(computeRoulettePool(undefined), []);
  assert.deepEqual(getVisitedCountryCodes(null), []);
  assert.deepEqual(deriveCountrySummaries(null, null), []);
  assert.equal(pickRandomExperience(undefined), null);

  const empty = computeExperienceStats([]);
  assert.deepEqual(empty.travel, {
    done: 0,
    pending: 0,
    countriesVisited: 0,
    worldPercent: 0,
    distinctCities: 0,
    totalDays: 0,
    topCountry: null,
  });
  assert.deepEqual(empty.concerts, {
    attended: 0,
    pending: 0,
    pendingWithTicket: 0,
    pendingWithoutTicket: 0,
    topArtist: null,
    ticketsCost: 0,
  });
});

// -------------------------------------------------------------
// AC-E01 — seed DB-E01 y defaults de categoría (ALG-E01)
// -------------------------------------------------------------

/** Las 6 categorías de seed exactas de DB-E01. */
const DB_E01_SEED = [
  { id: "cat_travel", name: "Viajes", modalType: "travel", isSystem: true },
  {
    id: "cat_concerts",
    name: "Conciertos y Festivales",
    modalType: "concert",
    isSystem: true,
  },
  { id: "cat_routes", name: "Rutas y Aventuras", modalType: "general", isSystem: false },
  { id: "cat_gastronomy", name: "Gastronomía", modalType: "general", isSystem: false },
  {
    id: "cat_sports_shows",
    name: "Deporte y Espectáculos",
    modalType: "general",
    isSystem: false,
  },
  { id: "cat_challenges_other", name: "Retos y Otros", modalType: "general", isSystem: false },
];

test("AC-E01 · las 6 categorías seed DB-E01 pasan por la normalización intactas", () => {
  assert.equal(DB_E01_SEED.length, 6);

  for (const seed of DB_E01_SEED) {
    const category = normalizeExperienceCategory({
      ...seed,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });

    assert.equal(category.id, seed.id, `AC-E01 · id de ${seed.id}`);
    assert.equal(category.name, seed.name, `AC-E01 · nombre de ${seed.id}`);
    assert.equal(category.modalType, seed.modalType, `AC-E01 · modalType de ${seed.id}`);
    assert.equal(category.isSystem, seed.isSystem, `AC-E01 · isSystem de ${seed.id}`);
    assert.equal(isValidCategorySlug(seed.id), true, `AC-E01 · slug válido ${seed.id}`);
    assert.equal(
      /NaN|undefined/.test(JSON.stringify(category)),
      false,
      `AC-E01 · sin NaN/undefined en ${seed.id}`
    );
  }

  // Nombres en español acentuado (REQ-E12, D-E02).
  assert.equal(normalizeExperienceCategory(DB_E01_SEED[3]).name, "Gastronomía");
  assert.equal(normalizeExperienceCategory(DB_E01_SEED[4]).name, "Deporte y Espectáculos");
});

test("AC-E01 · normalizeExperienceCategory parcial usa los defectos DB-E01", () => {
  assert.deepEqual(normalizeExperienceCategory({}), {
    id: "",
    name: "",
    modalType: "general",
    isSystem: false,
    createdAt: null,
    updatedAt: null,
  });

  const custom = normalizeExperienceCategory({
    id: "cat_photography",
    name: "  Fotografía  ",
    modalType: "vuelo",
    isSystem: "yes",
  });
  assert.equal(custom.id, "cat_photography");
  assert.equal(custom.name, "Fotografía");
  assert.equal(custom.modalType, "general");
  assert.equal(custom.isSystem, false);

  // Slugs: `^cat_[a-z0-9_]+$`.
  assert.equal(isValidCategorySlug("cat_photography"), true);
  assert.equal(isValidCategorySlug("cat_1"), true);
  assert.equal(isValidCategorySlug("cat_Fotografia"), false);
  assert.equal(isValidCategorySlug("cat-viajes"), false);
  assert.equal(isValidCategorySlug("viajes"), false);
  assert.equal(isValidCategorySlug("cat_"), false);
  assert.equal(isValidCategorySlug(null), false);
});

// -------------------------------------------------------------
// AC-E06 — rating, isRepeatable y fechas (D-E05, ALG-E01/ALG-E07)
// -------------------------------------------------------------

test("AC-E06 · rating 9, fechas y daysCount se conservan con isRepeatable:true", () => {
  const done = normalizeExperience({
    title: "Clase de cerámica",
    cost: 30,
    rating: 9,
    isRepeatable: true,
    startDate: "2026-03-10",
    endDate: "2026-03-15",
    status: "done",
  });

  assert.equal(done.rating, 9);
  assert.equal(done.cost, 30);
  assert.equal(done.daysCount, 6);
  assert.equal(done.isRepeatable, true);

  // Vuelve a «Por hacer»: el documento conserva rating/fechas/daysCount.
  const reverted = normalizeExperience({ ...done, status: "wishlist" });
  assert.equal(reverted.rating, 9);
  assert.equal(reverted.startDate, "2026-03-10");
  assert.equal(reverted.endDate, "2026-03-15");
  assert.equal(reverted.daysCount, 6);

  // Se vuelve a marcar realizada con fecha nueva: se recalcula sin perder
  // el documento (la transición completa vive en el repo, T-E05).
  const again = normalizeExperience({
    ...reverted,
    status: "done",
    startDate: "2026-04-01",
    endDate: "2026-04-02",
  });
  assert.equal(again.daysCount, 2);
  assert.equal(again.rating, 9);
  assert.equal(again.title, "Clase de cerámica");
  assert.equal(again.cost, 30);
});

test("AC-E06 · rating fuera de 1-10 ⇒ null y isRepeatable defensivo (false)", () => {
  assert.equal(normalizeExperience({ rating: 12 }).rating, null);
  assert.equal(normalizeExperience({ rating: 0 }).rating, null);
  assert.equal(normalizeExperience({ rating: "abc" }).rating, null);
  assert.equal(normalizeExperience({ rating: "9" }).rating, 9);
  assert.equal(normalizeExperience({ rating: 9 }).rating, 9);

  assert.equal(normalizeExperience({}).isRepeatable, false);
  assert.equal(normalizeExperience({ isRepeatable: "true" }).isRepeatable, false);
  assert.equal(normalizeExperience({ isRepeatable: false }).isRepeatable, false);
  assert.equal(normalizeExperience({ isRepeatable: true }).isRepeatable, true);
});

test("AC-E06 · computeDaysCount es inclusivo (mismo día = 1, rango = 6)", () => {
  assert.equal(computeDaysCount("2026-03-10", "2026-03-10"), 1);
  assert.equal(computeDaysCount("2026-03-10", "2026-03-15"), 6);
  assert.equal(computeDaysCount("2026-03-10", null), 1);
  assert.equal(computeDaysCount("2026-03-10", ""), 1);
  // Inclusivo frente al cambio de hora (cálculo en días de calendario).
  assert.equal(computeDaysCount("2026-03-28", "2026-03-30"), 3);
});

test("AC-E06 · computeDaysCount con fin anterior al inicio ⇒ null", () => {
  assert.equal(computeDaysCount("2026-03-15", "2026-03-10"), null);
  assert.equal(computeDaysCount("2026-03-10", "2026-03-09"), null);
  assert.equal(computeDaysCount(null, null), null);
  assert.equal(computeDaysCount(null, "2026-03-10"), null);
  assert.equal(computeDaysCount("2026-03-10", "no-fecha"), null);
  assert.equal(computeDaysCount("no-fecha", "2026-03-10"), null);
});

// -------------------------------------------------------------
// AC-E14 — filtros combinables + query NFD y 4 órdenes (ALG-E05)
// -------------------------------------------------------------

/** 6 experiencias mezcladas: viaje/país, conciertos y general con notas. */
const MIXED = [
  {
    id: "e-travel-done",
    title: "Viaje a París",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-05-01",
    endDate: "2026-05-05",
    cost: 400,
    rating: 9,
    createdAt: "2026-01-05T10:00:00.000Z",
    travelData: { city: "París", country: "Francia", countryCode: "fr" },
  },
  {
    id: "e-concert-estadio",
    title: "Rosalía en el estadio",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    cost: 60,
    rating: 8,
    createdAt: "2026-02-10T10:00:00.000Z",
    concertData: {
      artists: [{ id: "1", name: "Rosalía", source: "discogs", imageUrl: null }],
      venue: "Estadio Metropolitano",
      ticketStatus: "attended",
    },
  },
  {
    id: "e-general-done",
    title: "Apuntarse a maratón",
    categoryId: "cat_challenges_other",
    modalType: "general",
    status: "done",
    cost: 25,
    notes: "Correr junto al estadio por la mañana",
    createdAt: "2026-03-01T10:00:00.000Z",
  },
  {
    id: "e-concert-sala",
    title: "Concierto en la Sala Apolo",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    cost: 35,
    createdAt: "2026-01-20T10:00:00.000Z",
    concertData: {
      artists: [{ id: "2", name: "Los Planetas", source: "manual", imageUrl: null }],
      venue: "Sala Apolo",
      ticketStatus: "attended",
    },
  },
  {
    id: "e-travel-pending",
    title: "Ruta por Japón",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    cost: 1200,
    createdAt: "2026-04-02T10:00:00.000Z",
    travelData: { city: "Tokio", country: "Japón", countryCode: "jp" },
  },
  {
    id: "e-concert-pending",
    title: "Entradas pendientes",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    cost: null,
    createdAt: "2026-03-15T10:00:00.000Z",
    concertData: {
      artists: [{ id: "3", name: "Bad Bunny", source: "discogs", imageUrl: null }],
      venue: "Estadio Santiago Bernabéu",
      ticketStatus: "pending_ticket",
    },
  },
];

test("AC-E14 · filtros combinables: done + cat_concerts + attended + «estadio»", () => {
  const result = filterExperiences(MIXED, {
    status: "done",
    categoryId: "cat_concerts",
    ticketStatus: "attended",
    query: "estadio",
  });

  assert.deepEqual(
    result.map((experience) => experience.id),
    ["e-concert-estadio"],
    "AC-E14 · solo se cumple todo a la vez"
  );

  // Quitando criterios aparecen más resultados (AND real, no OR).
  const byStatusCategory = filterExperiences(MIXED, {
    status: "done",
    categoryId: "cat_concerts",
    ticketStatus: "all",
    query: "",
  });
  assert.deepEqual(
    byStatusCategory.map((experience) => experience.id),
    ["e-concert-estadio", "e-concert-sala"],
    "AC-E14 · sin query/ticket pasan los conciertos realizados"
  );

  const byQueryOnly = filterExperiences(MIXED, { query: "estadio" });
  assert.deepEqual(
    byQueryOnly.map((experience) => experience.id),
    ["e-concert-estadio", "e-general-done", "e-concert-pending"],
    "AC-E14 · la query sola cruza viaje, concierto y notas"
  );

  const all = filterExperiences(MIXED, {});
  assert.equal(all.length, 6, "AC-E14 · sin criterios pasan las 6");
});

test("AC-E14 · query NFD sin tildes ni mayúsculas sobre los 7 campos", () => {
  const docs = [
    { id: "q-title", title: "Clase de cerámica" },
    {
      id: "q-city",
      title: "Escapada",
      travelData: { city: "París", country: "Francia", countryCode: "FR" },
    },
    {
      id: "q-artist",
      title: "Concierto",
      concertData: { artists: [{ name: "Rosalía" }], ticketStatus: "attended" },
    },
    {
      id: "q-venue",
      title: "Noche",
      concertData: {
        venue: "Estadio Santiago Bernabéu",
        ticketStatus: "pending_ticket",
      },
    },
    { id: "q-companions", title: "Ruta", companions: "María y José" },
    { id: "q-notes", title: "Diario", notes: "Subida dura al monte" },
    { id: "q-none", title: "Otra cosa", notes: "sin relación" },
  ];

  const idsFor = (query) =>
    filterExperiences(docs, { query }).map((experience) => experience.id);

  // Título sin tilde en la query y con tilde en el dato (NFD en ambos lados).
  assert.deepEqual(idsFor("ceramica"), ["q-title"]);
  assert.deepEqual(idsFor("cerámica"), ["q-title"]);
  assert.deepEqual(idsFor("CERÁMICA"), ["q-title"]);
  // Ciudad y país del viaje.
  assert.deepEqual(idsFor("paris"), ["q-city"]);
  assert.deepEqual(idsFor("PARIS"), ["q-city"]);
  // Artista, recinto, compañeros y notas.
  assert.deepEqual(idsFor("rosalia"), ["q-artist"]);
  assert.deepEqual(idsFor("bernabeu"), ["q-venue"]);
  assert.deepEqual(idsFor("bernabéu"), ["q-venue"]);
  assert.deepEqual(idsFor("maria"), ["q-companions"]);
  assert.deepEqual(idsFor("monte"), ["q-notes"]);
  // Sin coincidencias ⇒ []; query vacía ⇒ todo.
  assert.deepEqual(idsFor("zzz"), []);
  assert.equal(idsFor("").length, 7);
});

test("AC-E14 · orden por cost con null al final (desc y asc) y «reciente» por createdAt", () => {
  // Orden por defecto: `cost` descendente, nulos al final, nada se pierde.
  const byCostDesc = sortExperiences(MIXED, "cost");
  assert.deepEqual(
    byCostDesc.map((experience) => experience.id),
    [
      "e-travel-pending",
      "e-travel-done",
      "e-concert-estadio",
      "e-concert-sala",
      "e-general-done",
      "e-concert-pending",
    ],
    "AC-E14 · cost null al final en desc"
  );
  assert.equal(byCostDesc.length, 6);

  const byCostAsc = sortExperiences(MIXED, "cost", "asc");
  assert.equal(byCostAsc[byCostAsc.length - 1].id, "e-concert-pending");
  assert.deepEqual(
    byCostAsc.slice(0, 5).map((experience) => experience.cost),
    [25, 35, 60, 400, 1200],
    "AC-E14 · asc también con nulos al final"
  );

  // Cambiar a «reciente» reordena por createdAt descendente.
  const byRecent = sortExperiences(MIXED, "recent");
  assert.deepEqual(
    byRecent.map((experience) => experience.id),
    [
      "e-travel-pending",
      "e-concert-pending",
      "e-general-done",
      "e-concert-estadio",
      "e-concert-sala",
      "e-travel-done",
    ],
    "AC-E14 · createdAt desc"
  );

  // Sin clave ⇒ `recent` (clave por defecto) y clave desconocida ⇒ la misma.
  assert.deepEqual(
    sortExperiences(MIXED).map((experience) => experience.id),
    byRecent.map((experience) => experience.id)
  );
  assert.deepEqual(
    sortExperiences(MIXED, "titulo").map((experience) => experience.id),
    byRecent.map((experience) => experience.id)
  );
});

test("AC-E14 · claves date y rating con nulls al final en ambos sentidos", () => {
  const byDate = [
    { id: "d-old", title: "Antiguo", startDate: "2026-01-01" },
    { id: "d-none", title: "Sin fecha" },
    { id: "d-new", title: "Nuevo", startDate: "2026-06-01" },
  ];
  assert.deepEqual(
    sortExperiences(byDate, "date").map((experience) => experience.id),
    ["d-new", "d-old", "d-none"],
    "AC-E14 · date desc con null al final"
  );
  assert.deepEqual(
    sortExperiences(byDate, "date", "asc").map((experience) => experience.id),
    ["d-old", "d-new", "d-none"],
    "AC-E14 · date asc con null al final"
  );

  const byRating = [
    { id: "r-mid", title: "Regular", rating: 7 },
    { id: "r-none", title: "Sin nota" },
    { id: "r-top", title: "Top", rating: 10 },
  ];
  assert.deepEqual(
    sortExperiences(byRating, "rating").map((experience) => experience.id),
    ["r-top", "r-mid", "r-none"],
    "AC-E14 · rating desc con null al final"
  );
  assert.deepEqual(
    sortExperiences(byRating, "rating", "asc").map((experience) => experience.id),
    ["r-mid", "r-top", "r-none"],
    "AC-E14 · rating asc con null al final"
  );
});

test("AC-E14 · desempate por título con Intl.Collator es-ES (ñ y mayúsculas)", () => {
  const ties = [
    { id: "z", title: "Zapatos", cost: 50 },
    { id: "a", title: "abeja", cost: 50 },
    { id: "n", title: "ñandú", cost: 50 },
  ];

  const sorted = sortExperiences(ties, "cost");
  assert.deepEqual(
    sorted.map((experience) => experience.id),
    ["a", "n", "z"],
    "AC-E14 · abeja < ñandú < Zapatos según es-ES (no por código de código de punto)"
  );

  // Colación es-ES real: ñ después de n y «a» antes de «Z».
  const collator = new Intl.Collator("es-ES");
  assert.ok(collator.compare("abeja", "ñandú") < 0);
  assert.ok(collator.compare("ñandú", "Zapatos") < 0);
});

// -------------------------------------------------------------
// AC-E10 — estadísticas de viajes (ALG-E06, UI-E10)
// -------------------------------------------------------------

/** 2 realizados (5 y 3 días, países distintos) + 1 pendiente; ciudad repetida. */
const TRAVELS = [
  {
    id: "t-cr",
    title: "San José 2026",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-05-01",
    endDate: "2026-05-05",
    cost: 480.25,
    createdAt: "2026-01-01T00:00:00.000Z",
    travelData: { city: "San José", country: "Costa Rica", countryCode: "CR" },
  },
  {
    id: "t-us",
    title: "San José USA",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-09-10",
    endDate: "2026-09-12",
    cost: 300,
    createdAt: "2026-01-02T00:00:00.000Z",
    // Minúsculas y tilde: la ciudad se deduplica con NFD.
    travelData: { city: "san josé", country: "Estados Unidos", countryCode: "us" },
  },
  {
    id: "t-it",
    title: "Roma pendiente",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    cost: 200,
    createdAt: "2026-01-03T00:00:00.000Z",
    travelData: { city: "Roma", country: "Italia", countryCode: "IT" },
  },
];

test("AC-E10 · stats de viajes: 2 realizados · 1 pendientes, 1 ciudad, 8 días", () => {
  const stats = computeExperienceStats(TRAVELS);

  assert.equal(stats.travel.done, 2);
  assert.equal(stats.travel.pending, 1);
  assert.equal(stats.travel.countriesVisited, 2);
  assert.equal(stats.travel.distinctCities, 1, "AC-E10 · «San José» deduplicada");
  assert.equal(stats.travel.totalDays, 8, "AC-E10 · 5 + 3 días");
  assert.deepEqual(stats.travel.topCountry, {
    code: "CR",
    nameEs: "Costa Rica",
    count: 1,
  });

  const expectedPercent = Math.round((2 / WORLD_COUNTRY_COUNT) * 100);
  assert.equal(stats.travel.worldPercent, expectedPercent);
  assert.equal(Number.isInteger(stats.travel.worldPercent), true);

  // Cadenas exactas del panel UI-E10.
  assert.equal(
    `${stats.travel.done} realizados · ${stats.travel.pending} pendientes`,
    "2 realizados · 1 pendientes"
  );
  assert.equal(
    `${stats.travel.countriesVisited} países visitados (${stats.travel.worldPercent}%)`,
    `2 países visitados (${expectedPercent}%)`
  );
  assert.equal(`${stats.travel.distinctCities} ciudad`, "1 ciudad");
  assert.equal(`${stats.travel.totalDays} días`, "8 días");
  assert.equal(`País más visitado: ${stats.travel.topCountry.nameEs}`, "País más visitado: Costa Rica");
});

test("AC-E10 · getVisitedCountryCodes deduplica en mayúsculas y ordena", () => {
  assert.deepEqual(getVisitedCountryCodes(TRAVELS), ["CR", "US"]);
  // El viaje pendiente no aporta código; el realizado con «fr» minúsculo
  // se normaliza a mayúsculas (único visitado de MIXED).
  assert.deepEqual(getVisitedCountryCodes(MIXED), ["FR"]);
  assert.deepEqual(
    getVisitedCountryCodes([
      { modalType: "travel", status: "done", travelData: { countryCode: null } },
      { modalType: "general", status: "done", travelData: { countryCode: "DE" } },
    ]),
    []
  );
});

// -------------------------------------------------------------
// AC-E11 — estadísticas de conciertos con desglose (ALG-E06)
// -------------------------------------------------------------

/** Los 4 conciertos del criterio AC-E11. */
const CONCERTS = [
  {
    id: "c-1",
    title: "Concierto 1",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    cost: 25,
    concertData: {
      artists: [{ id: "a", name: "A", source: "discogs", imageUrl: null }],
      venue: "Estadio 1",
      ticketStatus: "attended",
    },
  },
  {
    id: "c-2",
    title: "Concierto 2",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "done",
    cost: 40,
    concertData: {
      artists: [{ id: "a", name: "A", source: "discogs", imageUrl: null }],
      venue: "Estadio 2",
      ticketStatus: "attended",
    },
  },
  {
    id: "c-3",
    title: "Concierto 3",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    cost: 30,
    concertData: {
      artists: [{ id: "b", name: "B", source: "discogs", imageUrl: null }],
      venue: "Sala B",
      ticketStatus: "ticket_bought",
    },
  },
  {
    id: "c-4",
    title: "Concierto 4",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    cost: null,
    concertData: {
      artists: [{ id: "b", name: "B", source: "discogs", imageUrl: null }],
      venue: "Sala B2",
      ticketStatus: "pending_ticket",
    },
  },
];

test("AC-E11 · stats de conciertos: eje único status y desglose de entradas", () => {
  const stats = computeExperienceStats(CONCERTS);

  assert.equal(stats.concerts.attended, 2);
  assert.equal(stats.concerts.pending, 2);
  assert.equal(stats.concerts.pendingWithTicket, 1);
  assert.equal(stats.concerts.pendingWithoutTicket, 1);
  assert.deepEqual(stats.concerts.topArtist, { name: "A", count: 2 });
  assert.equal(stats.concerts.ticketsCost, 95, "AC-E11 · 25 + 40 + 30 (null no suma)");

  // Sin dobles recuentos: 2 + 2 = 4 conciertos, la suma de los desgloses
  // de pendientes es exhaustiva.
  assert.equal(
    stats.concerts.attended + stats.concerts.pending,
    CONCERTS.length
  );
  assert.equal(
    stats.concerts.pendingWithTicket + stats.concerts.pendingWithoutTicket,
    stats.concerts.pending
  );
  // Los pendientes no entran en los totales de realizados (eje único status).
  assert.equal(stats.travel.done, 0);

  // Cadenas exactas del panel UI-E10.
  assert.equal(
    `${stats.concerts.attended} asistidos · ${stats.concerts.pending} pendientes (${stats.concerts.pendingWithTicket} con entrada · ${stats.concerts.pendingWithoutTicket} sin entrada)`,
    "2 asistidos · 2 pendientes (1 con entrada · 1 sin entrada)"
  );
  assert.equal(`Artista más visto: ${stats.concerts.topArtist.name}`, "Artista más visto: A");
  assert.match(
    `${eur.format(stats.concerts.ticketsCost)} en entradas`,
    /^95,00\s€ en entradas$/
  );
});

test("AC-E11 · topArtist solo cuenta conciertos done (no los pendientes)", () => {
  const stats = computeExperienceStats([
    {
      id: "d-1",
      title: "Único done",
      categoryId: "cat_concerts",
      modalType: "concert",
      status: "done",
      cost: 10,
      concertData: {
        artists: [{ id: "a", name: "A", source: "manual", imageUrl: null }],
        ticketStatus: "attended",
      },
    },
    {
      id: "w-1",
      title: "Pendiente 1",
      categoryId: "cat_concerts",
      modalType: "concert",
      status: "wishlist",
      cost: null,
      concertData: {
        artists: [{ id: "z", name: "Zoe", source: "manual", imageUrl: null }],
        ticketStatus: "pending_ticket",
      },
    },
    {
      id: "w-2",
      title: "Pendiente 2",
      categoryId: "cat_concerts",
      modalType: "concert",
      status: "wishlist",
      cost: null,
      concertData: {
        artists: [
          { id: "z", name: "Zoe", source: "manual", imageUrl: null },
          { id: "y", name: "Zoe", source: "manual", imageUrl: null },
        ],
        ticketStatus: "ticket_bought",
      },
    },
  ]);

  // Si los pendientes contaran, «Zoe» (3) ganaría a «A» (1).
  assert.deepEqual(stats.concerts.topArtist, { name: "A", count: 1 });
  assert.equal(stats.concerts.attended, 1);
  assert.equal(stats.concerts.pending, 2);
});

// -------------------------------------------------------------
// AC-E12 — Modo Ruleta: pool por presupuesto y pick con random
// -------------------------------------------------------------

/** 4 pendientes (80, 120, 500 y sin coste) + 1 realizado. */
const ROULETTE_ITEMS = [
  {
    id: "r-80",
    title: "Cata de vinos",
    categoryId: "cat_gastronomy",
    modalType: "general",
    status: "wishlist",
    cost: 80,
  },
  {
    id: "r-120",
    title: "Museo",
    categoryId: "cat_routes",
    modalType: "general",
    status: "wishlist",
    cost: 120,
  },
  {
    id: "r-500",
    title: "Fin de semana largo",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    cost: 500,
    travelData: { city: "Roma", country: "Italia", countryCode: "IT" },
  },
  {
    id: "r-null",
    title: "Concierto sin coste",
    categoryId: "cat_concerts",
    modalType: "concert",
    status: "wishlist",
    cost: null,
    concertData: {
      artists: [{ id: "b", name: "B", source: "manual", imageUrl: null }],
      ticketStatus: "pending_ticket",
    },
  },
  {
    id: "r-done",
    title: "Ya realizado",
    categoryId: "cat_gastronomy",
    modalType: "general",
    status: "done",
    cost: 100,
  },
];

test("AC-E12 · pool por presupuesto 150 € ⇒ exactamente [80, 120]", () => {
  const pool = computeRoulettePool(ROULETTE_ITEMS, {
    categoryId: "all",
    maxBudget: 150,
  });

  assert.deepEqual(
    pool.map((experience) => experience.cost),
    [80, 120],
    "AC-E12 · 500 € y cost null excluidos"
  );
  assert.deepEqual(
    pool.map((experience) => experience.id),
    ["r-80", "r-120"]
  );

  // Sin presupuesto: todos los pendientes (el cost null solo se excluye
  // cuando hay límite) y nunca los realizados.
  const unlimited = computeRoulettePool(ROULETTE_ITEMS, {
    categoryId: "all",
    maxBudget: null,
  });
  assert.deepEqual(
    unlimited.map((experience) => experience.id),
    ["r-80", "r-120", "r-500", "r-null"]
  );

  // Filtro de categoría combinado con presupuesto.
  assert.deepEqual(
    computeRoulettePool(ROULETTE_ITEMS, {
      categoryId: "cat_concerts",
      maxBudget: null,
    }).map((experience) => experience.id),
    ["r-null"]
  );
  assert.deepEqual(
    computeRoulettePool(ROULETTE_ITEMS, {
      categoryId: "cat_travel",
      maxBudget: 150,
    }),
    [],
    "AC-E12 · 500 € no entra con presupuesto 150"
  );
});

test("AC-E12 · pickRandomExperience usa el random inyectado (sin azar real)", () => {
  const pool = computeRoulettePool(ROULETTE_ITEMS, {
    categoryId: "all",
    maxBudget: null,
  });

  assert.equal(pickRandomExperience(pool, () => 0).id, "r-80");
  assert.equal(pickRandomExperience(pool, () => 0.25).id, "r-120");
  assert.equal(pickRandomExperience(pool, () => 0.5).id, "r-500");
  assert.equal(pickRandomExperience(pool, () => 0.75).id, "r-null");
  assert.equal(pickRandomExperience(pool, () => 0.99999).id, "r-null");
  // Fuera de rango ⇒ acotado al último índice (nunca undefined).
  assert.equal(pickRandomExperience(pool, () => 1).id, "r-null");
  assert.equal(pickRandomExperience(pool, () => -1).id, "r-80");
  assert.equal(pickRandomExperience(pool, () => Number.NaN).id, "r-80");

  // Pool vacío o entrada inválida ⇒ null (la vista muestra su mensaje).
  assert.equal(pickRandomExperience([], () => 0), null);
  assert.equal(pickRandomExperience(null, () => 0), null);
  assert.equal(pickRandomExperience(undefined), null);

  // Sin random explícito usa Math.random: el resultado sigue siendo del pool.
  const fallback = pickRandomExperience(pool);
  assert.equal(
    pool.some((experience) => experience.id === fallback.id),
    true
  );
});

// -------------------------------------------------------------
// AC-E09 base — deriveCountrySummaries (ALG-E08)
// -------------------------------------------------------------

/** Viajes realizados para el agregado por país (AC-E09). */
const SUMMARY_ITEMS = [
  {
    id: "s-nl-rot",
    title: "Rotterdam",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-04-01",
    endDate: "2026-04-03",
    cost: 200,
    travelData: { city: "Rotterdam", country: "Países Bajos", countryCode: "NL" },
  },
  {
    id: "s-nl-ams",
    title: "Ámsterdam",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-04-10",
    endDate: "2026-04-12",
    cost: 150,
    travelData: { city: "Ámsterdam", country: "Países Bajos", countryCode: "nl" },
  },
  {
    id: "s-fr-paris",
    title: "París junio",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-06-01",
    endDate: "2026-06-05",
    cost: null,
    travelData: { city: "París", country: "Francia", countryCode: "FR" },
  },
  {
    id: "s-fr-lyon",
    title: "Lyon agosto",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-08-20",
    endDate: "2026-08-22",
    cost: 90.5,
    travelData: { city: "Lyon", country: "Francia", countryCode: "FR" },
  },
  {
    id: "s-jp-tokio",
    title: "Tokio",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-03-01",
    endDate: "2026-03-08",
    cost: 1000,
    travelData: { city: "Tokio", country: "Japón", countryCode: "JP" },
  },
  {
    id: "s-it-pending",
    title: "Roma pendiente",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    startDate: "2026-07-01",
    endDate: "2026-07-04",
    cost: 400,
    travelData: { city: "Roma", country: "Italia", countryCode: "IT" },
  },
];

test("AC-E09 base · deriveCountrySummaries agrega viajes done por país", () => {
  const summaries = deriveCountrySummaries(SUMMARY_ITEMS, WORLD_COUNTRIES);

  // Solo países con viajes realizados, ordenados por nombre es-ES.
  assert.deepEqual(
    summaries.map((summary) => summary.code),
    ["FR", "JP", "NL"],
    "AC-E09 base · Francia < Japón < Países Bajos (collator es-ES)"
  );

  const [france, japan, netherlands] = summaries;

  // Francia: 2 viajes, ciudades distintas, días y gasto (null no suma).
  assert.equal(france.nameEs, "Francia");
  assert.equal(france.flagUrl, "https://flagcdn.com/w80/fr.png");
  assert.equal(france.tripCount, 2);
  assert.deepEqual(france.cities, ["Lyon", "París"]);
  assert.equal(france.totalDays, 8, "AC-E09 base · 5 + 3 días");
  assert.equal(france.totalCost, 90.5, "AC-E09 base · solo cost no nulo");
  assert.deepEqual(
    france.experiences.map((experience) => experience.id),
    ["s-fr-lyon", "s-fr-paris"],
    "AC-E09 base · experiences por startDate desc"
  );

  assert.equal(japan.tripCount, 1);
  assert.equal(japan.totalDays, 8, "AC-E09 base · 2026-03-01..2026-03-08 inclusive");
  assert.equal(japan.totalCost, 1000);

  // Ciudades de Países Bajos ordenadas con collator es-ES:
  // «Ámsterdam» antes que «Rotterdam» (por código de código sería al revés).
  assert.equal(netherlands.tripCount, 2);
  assert.deepEqual(netherlands.cities, ["Ámsterdam", "Rotterdam"]);
  assert.equal(netherlands.totalDays, 6);
  assert.equal(netherlands.totalCost, 350);
  assert.equal(netherlands.flagUrl, "https://flagcdn.com/w80/nl.png");
});

test("AC-E09 base · países sin viajes done no generan entrada y hay fallback", () => {
  // Italia solo tiene un viaje pendiente ⇒ sin resumen.
  const codes = deriveCountrySummaries(SUMMARY_ITEMS, WORLD_COUNTRIES).map(
    (summary) => summary.code
  );
  assert.equal(codes.includes("IT"), false);
  assert.equal(codes.length, 3);

  // Sin ref de país en el catálogo: nombre desde el viaje y bandera D-E04.
  const [fallback] = deriveCountrySummaries(
    [
      {
        id: "s-pt",
        title: "Oporto",
        categoryId: "cat_travel",
        modalType: "travel",
        status: "done",
        startDate: "2026-05-01",
        endDate: "2026-05-03",
        cost: 120,
        travelData: { city: "Oporto", country: "Portugal", countryCode: "PT" },
      },
    ],
    []
  );
  assert.equal(fallback.code, "PT");
  assert.equal(fallback.nameEs, "Portugal");
  assert.equal(fallback.flagUrl, "https://flagcdn.com/w80/pt.png");
  assert.equal(fallback.tripCount, 1);
  assert.equal(fallback.totalDays, 3);
  assert.equal(fallback.totalCost, 120);
});
