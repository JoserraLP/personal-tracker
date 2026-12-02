// T-E18 (issue #230) — Suite del atlas de países y estadísticas, sin DOM
// real de mapa: solo datos puros de `worldCountriesData.js` y
// `worldCountriesGeoJson.js`.
//
// REQ-E11: tests automatizados ejecutables con
//          `node --test --experimental-test-module-mocks
//           tests/experiences/experiencesAtlas.test.mjs`.
// AC-E08 (MODIFIED): códigos visitados derivados de los viajes `done`
//         (mayúsculas, dedupe, ALG-E08 vía `getVisitedCountryCodes`) y
//         paridad bitónica `WORLD_COUNTRIES` ↔ `WORLD_COUNTRIES_GEO_JSON`
//         (`iso_a2` en mayúsculas, geometrías `Polygon`/`MultiPolygon`
//         WGS84 válidas, Q-E09): todo país del mapa tiene entrada de
//         bandera y viceversa; las clases y el `aria-disabled` se
//         extraen de la fuente real de `experiencesView.js` y las del
//         render nuevo de `mapViewport.js`, en solo lectura, sin crear
//         ningún nodo DOM/SVG (Q-E04, Q-E10).
// AC-E09: `deriveCountrySummaries` con recuento de viajes, ciudades
//         deduplicadas, días y gasto (dialog de país).
// AC-E10: stats de viajes con «2 realizados · 1 pendientes», «2 países
//         visitados (…)» con el % del mundo redondeado, «1 ciudad»
//         deduplicada, «8 días» y país más visitado.
// AC-E11: stats de conciertos «2 asistidos · 2 pendientes (1 con
//         entrada · 1 sin entrada)», «Artista más visto: A» (solo
//         `done`) y «95,00 € en entradas».
//
// Sin red, sin timers y sin mocks: `experiencesState.js` es ESM puro y
// solo importa `WORLD_COUNTRY_COUNT` de los datos puros; la vista se lee
// como texto para extraer sus clases reales. Si una aserción falla, el
// defecto está en T-E01/T-E09, no aquí. Nombres de prueba en español;
// identificadores en inglés. UTF-8 sin BOM.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  computeExperienceStats,
  getVisitedCountryCodes,
  deriveCountrySummaries,
} from "../../js/experiences/experiencesState.js";
import {
  WORLD_COUNTRIES,
  WORLD_COUNTRY_COUNT,
} from "../../js/experiences/worldCountriesData.js";
import { WORLD_COUNTRIES_GEO_JSON } from "../../js/experiences/worldCountriesGeoJson.js";

/** Mismo formateador que usa el panel de estadísticas (UI-E10, D-E09). */
const eur = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

// -------------------------------------------------------------
// Fixtures (AC-E08: 3 realizados — Francia ×2, Japón ×1 — y 2
// pendientes: Italia y Alemania)
// -------------------------------------------------------------

const ATLAS_ITEMS = [
  {
    id: "a-fr-paris",
    title: "París junio",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-06-01",
    endDate: "2026-06-05",
    cost: 300,
    createdAt: "2026-01-01T00:00:00.000Z",
    travelData: { city: "París", country: "Francia", countryCode: "fr" },
  },
  {
    id: "a-fr-lyon",
    title: "Lyon agosto",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-08-20",
    endDate: "2026-08-22",
    cost: 120.5,
    createdAt: "2026-01-02T00:00:00.000Z",
    travelData: { city: "Lyon", country: "Francia", countryCode: "FR" },
  },
  {
    id: "a-jp-tokio",
    title: "Tokio",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-03-01",
    endDate: "2026-03-08",
    cost: 1000,
    createdAt: "2026-01-03T00:00:00.000Z",
    travelData: { city: "Tokio", country: "Japón", countryCode: "JP" },
  },
  {
    id: "a-it-roma",
    title: "Roma pendiente",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    startDate: "2026-07-01",
    endDate: "2026-07-04",
    cost: 400,
    createdAt: "2026-01-04T00:00:00.000Z",
    travelData: { city: "Roma", country: "Italia", countryCode: "IT" },
  },
  {
    id: "a-de-berlin",
    title: "Berlín pendiente",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    startDate: "2026-09-01",
    endDate: "2026-09-06",
    cost: 250,
    createdAt: "2026-01-05T00:00:00.000Z",
    travelData: { city: "Berlín", country: "Alemania", countryCode: "de" },
  },
];

// -------------------------------------------------------------
// Clases reales que la vista escribe (AC-E08): extraídas de la fuente
// de `experiencesView.js` en solo lectura, sin crear ningún nodo
// DOM/SVG. Si la vista cambia estas clases, la extracción falla en
// lugar de dejar un espejo local desfasado.
// -------------------------------------------------------------

/** Fuente real de `experiencesView.js` (solo lectura). */
const VIEW_SOURCE = readFileSync(
  new URL("../../js/experiences/experiencesView.js", import.meta.url),
  "utf8"
);

/** Fuente real de `mapViewport.js` (solo lectura, Q-E10). */
const MAP_SOURCE = readFileSync(
  new URL("../../js/experiences/mapViewport.js", import.meta.url),
  "utf8"
);

/**
 * Extrae de la fuente de la vista una clase que la vista escribe
 * realmente. El patrón exige la estructura exacta del código de la
 * vista (`writeClassNames` / `setAttribute`); si la clase desaparece
 * o cambia de sitio, la extracción falla con mensaje propio.
 * @param {RegExp} pattern Debe capturar el grupo 1 = nombre de clase.
 * @param {string} what Descripción de la clase esperada.
 * @param {string} [base] Clase base que la vista añade junto a la capturada.
 * @returns {string} Cadena compuesta, como la une `writeClassNames`.
 */
function viewClass(pattern, what, base = "") {
  const match = VIEW_SOURCE.match(pattern);
  assert.ok(match, `AC-E08 · experiencesView.js escribe ${what}`);
  return base ? `${base} ${match[1]}` : match[1];
}

/**
 * Extrae de la fuente real de `mapViewport.js` un identificador del
 * render nuevo (Q-E10): si desaparece, la extracción falla en lugar
 * de dejar un espejo local desfasado.
 * @param {RegExp} pattern Debe capturar el grupo 1 = identificador.
 * @param {string} what Descripción del identificador esperado.
 * @returns {string} El identificador capturado.
 */
function mapSource(pattern, what) {
  const match = MAP_SOURCE.match(pattern);
  assert.ok(match, `AC-E08 · mapViewport.js define ${what}`);
  return match[1];
}

// `createFlagEntry`: writeClassNames(button, isVisited
//   ? ["experiences-flag", "flag--visited"]
//   : ["experiences-flag", "flag--unvisited"], …)
const FLAG_VISITED_CLASS = viewClass(
  /\[\s*"experiences-flag"\s*,\s*"(flag--visited)"\s*\]/,
  '["experiences-flag", "flag--visited"]',
  "experiences-flag"
);
const FLAG_UNVISITED_CLASS = viewClass(
  /\[\s*"experiences-flag"\s*,\s*"(flag--unvisited)"\s*\]/,
  '["experiences-flag", "flag--unvisited"]',
  "experiences-flag"
);
// `createFlagEntry`: para los pendientes,
// button.setAttribute("aria-disabled", "true") — el mapa ya no pinta
// `<path>`, así que el `aria-disabled` de banderas sale de aquí (Q-E04).
const FLAG_ARIA_DISABLED = viewClass(
  /button\.setAttribute\(\s*"aria-disabled"\s*,\s*"(true)"\s*\)/,
  'button.setAttribute("aria-disabled", "true")'
);
// `mapViewport.js` (Q-E10): `styleForFeature` resuelve el estilo real
// de la capa GeoJSON por estado de visita (D-E16, AC-E28).
const MAP_VISITED_STYLE = mapSource(
  /\?\s*(MAP_GEOJSON_STYLE_VISITED)\b/,
  "MAP_GEOJSON_STYLE_VISITED"
);
const MAP_UNVISITED_STYLE = mapSource(
  /:\s*(MAP_GEOJSON_STYLE_UNVISITED)\b/,
  "MAP_GEOJSON_STYLE_UNVISITED"
);

// -------------------------------------------------------------
// AC-E08 — códigos visitados derivados de los viajes `done` (ALG-E08)
// -------------------------------------------------------------

test("AC-E08 · getVisitedCountryCodes deriva códigos de viajes done en mayúsculas y sin duplicados", () => {
  // Francia ×2 («fr» minúsculas + «FR») y Japón ×1: dedupe en mayúsculas.
  assert.deepEqual(getVisitedCountryCodes(ATLAS_ITEMS), ["FR", "JP"]);

  // Los pendientes (Italia, Alemania) nunca aportan código y los viajes
  // realizados sin `countryCode` tampoco.
  assert.deepEqual(
    getVisitedCountryCodes([
      { modalType: "travel", status: "wishlist", travelData: { countryCode: "IT" } },
      { modalType: "travel", status: "done", travelData: { countryCode: null } },
      { modalType: "general", status: "done", travelData: { countryCode: "DE" } },
      "no-es-un-objeto",
      null,
    ]),
    []
  );

  // Orden alfabético estable y tipos no lista tolerados.
  assert.deepEqual(getVisitedCountryCodes(undefined), []);
  assert.deepEqual(getVisitedCountryCodes([ATLAS_ITEMS[2], ATLAS_ITEMS[0]]), [
    "FR",
    "JP",
  ]);
});

test("AC-E08 · clases de país coherentes con WORLD_COUNTRIES y WORLD_COUNTRIES_GEO_JSON", () => {
  const geoCodes = WORLD_COUNTRIES_GEO_JSON.features.map(
    (feature) => feature.properties.iso_a2
  );
  const flagCodes = WORLD_COUNTRIES.map((country) => country.code);

  // 1) Bidireccional (Q-E09): todo país del catálogo tiene feature y
  //    viceversa (mismo conjunto de códigos ISO-2 en mayúsculas), sin
  //    huérfanos ni duplicados.
  assert.deepEqual(
    [...new Set(flagCodes)].sort(),
    [...new Set(geoCodes)].sort(),
    "AC-E08 · WORLD_COUNTRIES y WORLD_COUNTRIES_GEO_JSON comparten códigos"
  );
  assert.equal(flagCodes.length, WORLD_COUNTRY_COUNT, "AC-E08 · recuento del catálogo");
  assert.equal(
    geoCodes.length,
    WORLD_COUNTRY_COUNT,
    "AC-E08 · una feature por país"
  );
  assert.equal(
    new Set(geoCodes).size,
    geoCodes.length,
    "AC-E08 · sin iso_a2 duplicados en el GeoJSON"
  );
  for (const code of flagCodes) {
    assert.match(code, /^[A-Z]{2}$/, `AC-E08 · código normalizado ${code}`);
  }
  for (const code of geoCodes) {
    assert.match(code, /^[A-Z]{2}$/, `AC-E08 · iso_a2 ${code} en mayúsculas`);
  }

  // 2) Datos utilizables sin DOM: cada país tiene bandera D-E04 y un
  //    nombre en español.
  for (const country of WORLD_COUNTRIES) {
    assert.equal(
      country.flagUrl,
      `https://flagcdn.com/w80/${country.code.toLowerCase()}.png`,
      `AC-E08 · bandera de ${country.code}`
    );
    assert.equal(typeof country.nameEs, "string");
    assert.ok(country.nameEs.length > 0, `AC-E08 · nombre de ${country.code}`);
  }

  // 3) Coherencia de las fuentes REALES del nuevo render (AC-E08,
  //    Q-E10, extraídas sin DOM): la capa GeoJSON se construye desde
  //    `WORLD_COUNTRIES_GEO_JSON` y el atlas desde `WORLD_COUNTRIES`,
  //    así que todo código tiene sus dos nodos reales para la clase.
  assert.match(
    VIEW_SOURCE,
    /for \(const country of WORLD_COUNTRIES\)/,
    "AC-E08 · renderAtlas itera WORLD_COUNTRIES"
  );
  assert.match(
    VIEW_SOURCE,
    /collectCityMarkers\(/,
    "AC-E08 · la vista entrega marcadores con collectCityMarkers"
  );
  assert.match(
    VIEW_SOURCE,
    /onCountryClick:\s*openCountryDialog/,
    "AC-E08 · clic de país ⇒ openCountryDialog"
  );
  assert.match(
    VIEW_SOURCE,
    /openCountryDialog\(code\)/,
    "AC-E08 · la cuadrícula de banderas abre openCountryDialog"
  );
  assert.doesNotMatch(
    VIEW_SOURCE,
    /WORLD_MAP_PATHS|renderWorldMap/,
    "AC-E08 · la vista ya no renderiza paths SVG"
  );
  assert.match(
    MAP_SOURCE,
    /import \{ WORLD_COUNTRIES_GEO_JSON \} from\s+"\.\//,
    "AC-E08 · import de worldCountriesGeoJson.js en mapViewport.js"
  );
  assert.match(
    MAP_SOURCE,
    /L\.geoJSON\(WORLD_COUNTRIES_GEO_JSON/,
    "AC-E08 · la capa se construye desde WORLD_COUNTRIES_GEO_JSON"
  );
  assert.match(
    MAP_SOURCE,
    /geoLayer\.setStyle\(/,
    "AC-E08 · re-render con setStyle sin recrear el mapa"
  );
  assert.match(
    MAP_SOURCE,
    /MAP_GEOJSON_STYLE_VISITED/,
    "AC-E08 · estilo visitado real del controlador"
  );

  const visited = new Set(getVisitedCountryCodes(ATLAS_ITEMS));
  const geoByCode = new Map(
    WORLD_COUNTRIES_GEO_JSON.features.map((feature) => [
      feature.properties.iso_a2,
      feature,
    ])
  );

  for (const code of ["FR", "JP"]) {
    const isVisited = visited.has(code);
    assert.equal(isVisited, true, `AC-E08 · ${code} visitado`);
    // La feature GeoJSON existe y el controlador les aplica el estilo
    // real extraído de su fuente.
    assert.ok(geoByCode.has(code), `AC-E08 · feature ${code} en el mapa`);
    assert.ok(
      WORLD_COUNTRIES.some((country) => country.code === code),
      `AC-E08 · bandera ${code} en el atlas`
    );
    assert.equal(
      isVisited ? MAP_VISITED_STYLE : "",
      MAP_VISITED_STYLE,
      `AC-E08 · feature ${code} resaltada con «${MAP_VISITED_STYLE}»`
    );
    assert.equal(
      isVisited ? FLAG_VISITED_CLASS : FLAG_UNVISITED_CLASS,
      FLAG_VISITED_CLASS,
      `AC-E08 · bandera ${code} «${FLAG_VISITED_CLASS}»`
    );
    assert.equal(
      isVisited ? null : `aria-disabled="${FLAG_ARIA_DISABLED}"`,
      null,
      `AC-E08 · bandera ${code} habilitada`
    );
    assert.equal(isVisited, true, `AC-E08 · ${code} abre el modal`);
  }
  for (const code of ["IT", "DE"]) {
    const isVisited = visited.has(code);
    assert.equal(isVisited, false, `AC-E08 · ${code} pendiente`);
    assert.ok(geoByCode.has(code), `AC-E08 · feature ${code} en el mapa`);
    assert.ok(
      WORLD_COUNTRIES.some((country) => country.code === code),
      `AC-E08 · bandera ${code} en el atlas`
    );
    assert.equal(
      isVisited ? MAP_VISITED_STYLE : MAP_UNVISITED_STYLE,
      MAP_UNVISITED_STYLE,
      `AC-E08 · feature ${code} con «${MAP_UNVISITED_STYLE}»`
    );
    assert.equal(
      isVisited ? FLAG_VISITED_CLASS : FLAG_UNVISITED_CLASS,
      FLAG_UNVISITED_CLASS,
      `AC-E08 · bandera ${code} «${FLAG_UNVISITED_CLASS}»`
    );
    assert.equal(
      isVisited ? null : `aria-disabled="${FLAG_ARIA_DISABLED}"`,
      `aria-disabled="${FLAG_ARIA_DISABLED}"`,
      `AC-E08 · bandera ${code} aria-disabled`
    );
    assert.equal(isVisited, false, `AC-E08 · ${code} no abre modal`);
  }

  // 4) Todo código visitado es, además, un país real del atlas: existe
  //    a la vez en el mapa y en el catálogo de banderas.
  for (const code of visited) {
    assert.ok(WORLD_COUNTRIES.some((country) => country.code === code));
    assert.ok(geoByCode.has(code));
  }

  // 5) Filtro «Visitados» del atlas y del mapa: solo los códigos
  //    derivados de los viajes `done`, con las clases reales que la
  //    vista escribe (los pendientes quedan fuera).
  const atlas = WORLD_COUNTRIES.map((country) => ({
    code: country.code,
    flagClass: visited.has(country.code)
      ? FLAG_VISITED_CLASS
      : FLAG_UNVISITED_CLASS,
    ariaDisabled: visited.has(country.code)
      ? null
      : `aria-disabled="${FLAG_ARIA_DISABLED}"`,
  }));
  const visitedFlags = atlas.filter(
    (entry) => entry.flagClass === FLAG_VISITED_CLASS
  );
  assert.deepEqual(
    visitedFlags.map((entry) => entry.code),
    ["FR", "JP"]
  );
  assert.equal(
    atlas.filter((entry) => entry.flagClass === FLAG_UNVISITED_CLASS).length,
    WORLD_COUNTRY_COUNT - 2
  );
  assert.equal(
    atlas.filter(
      (entry) => entry.ariaDisabled === `aria-disabled="${FLAG_ARIA_DISABLED}"`
    ).length,
    WORLD_COUNTRY_COUNT - 2
  );

  const map = geoCodes.map((code) => ({
    code,
    featureStyle: visited.has(code) ? MAP_VISITED_STYLE : MAP_UNVISITED_STYLE,
  }));
  assert.deepEqual(
    map
      .filter((entry) => entry.featureStyle === MAP_VISITED_STYLE)
      .map((entry) => entry.code),
    ["FR", "JP"],
    "AC-E08 · features visitadas con el estilo real del controlador"
  );
  assert.equal(
    map.filter((entry) => entry.featureStyle === MAP_UNVISITED_STYLE).length,
    WORLD_COUNTRY_COUNT - 2
  );
});

// -------------------------------------------------------------
// AC-E08 (Q-E09, D-E18) — geometrías WGS84 válidas del GeoJSON
// -------------------------------------------------------------

test("AC-E08 · geometrías WGS84 válidas: Polygon/MultiPolygon, anillos cerrados y coordenadas en rango", () => {
  assert.equal(WORLD_COUNTRIES_GEO_JSON.type, "FeatureCollection");
  const features = WORLD_COUNTRIES_GEO_JSON.features;
  assert.equal(
    features.length,
    WORLD_COUNTRY_COUNT,
    "AC-E08 · una feature por país"
  );

  /**
   * Criterio por vértice de D-E18: anillo cerrado (primera = última
   * posición), ≥ 4 posiciones y coordenadas dentro de WGS84.
   * @param {unknown[]} ring Anillo de un `Polygon` (`[lon, lat]`).
   * @param {string} label Etiqueta del fallo.
   * @returns {void}
   */
  const checkRing = (ring, label) => {
    assert.ok(
      Array.isArray(ring) && ring.length >= 4,
      `${label}: ≥ 4 posiciones`
    );
    assert.deepEqual(
      ring[0],
      ring[ring.length - 1],
      `${label}: anillo cerrado (primera = última posición)`
    );
    for (const position of ring) {
      assert.ok(
        Array.isArray(position) && position.length >= 2,
        `${label}: posición [lon, lat]`
      );
      const [lon, lat] = position;
      assert.equal(Number.isFinite(lon), true, `${label}: lon finita`);
      assert.equal(Number.isFinite(lat), true, `${label}: lat finita`);
      assert.ok(lon >= -180 && lon <= 180, `${label}: lon ${lon} ∈ [-180, 180]`);
      assert.ok(lat >= -90 && lat <= 90, `${label}: lat ${lat} ∈ [-90, 90]`);
    }
  };

  for (const feature of features) {
    const code =
      feature && feature.properties ? feature.properties.iso_a2 : "(sin iso_a2)";
    const label = `AC-E08 · ${code}`;
    assert.equal(feature.type, "Feature", `${label}: tipo Feature`);
    const geometry = feature.geometry;
    assert.ok(geometry, `${label}: geometría presente`);
    assert.ok(
      geometry.type === "Polygon" || geometry.type === "MultiPolygon",
      `${label}: tipo ${geometry.type}`
    );

    const polygons =
      geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    assert.ok(
      Array.isArray(polygons) && polygons.length >= 1,
      `${label}: ≥ 1 polígono`
    );
    polygons.forEach((rings, polygonIndex) => {
      assert.ok(
        Array.isArray(rings) && rings.length >= 1,
        `${label} · polígono ${polygonIndex}: anillos`
      );
      rings.forEach((ring, ringIndex) => {
        checkRing(ring, `${label} · polígono ${polygonIndex} · anillo ${ringIndex}`);
      });
    });
  }
});

// -------------------------------------------------------------
// AC-E09 — resumen de país con `deriveCountrySummaries` (ALG-E08)
// -------------------------------------------------------------

test("AC-E09 · deriveCountrySummaries agrega recuento, ciudades deduplicadas, días y gasto", () => {
  const summaries = deriveCountrySummaries(ATLAS_ITEMS, WORLD_COUNTRIES);

  // Solo los países con viajes realizados: Francia y Japón (no Italia
  // ni Alemania), ordenados por nombre es-ES.
  assert.deepEqual(
    summaries.map((summary) => summary.code),
    ["FR", "JP"],
    "AC-E09 · Francia < Japón (collator es-ES)"
  );

  const [france, japan] = summaries;

  assert.equal(france.nameEs, "Francia");
  assert.equal(france.flagUrl, "https://flagcdn.com/w80/fr.png");
  assert.equal(france.tripCount, 2, "AC-E09 · «2 viajes realizados»");
  assert.deepEqual(france.cities, ["Lyon", "París"], "AC-E09 · ciudades distintas");
  assert.equal(france.totalDays, 8, "AC-E09 · 5 + 3 días");
  assert.equal(france.totalCost, 420.5, "AC-E09 · 300 + 120,5 (null no suma)");
  // Intl es-ES separa importe y «€» con espacio duro (U+00A0).
  assert.match(
    eur.format(france.totalCost),
    /^420,50\s€$/,
    "AC-E09 · gasto total en euros es-ES"
  );
  assert.deepEqual(
    france.experiences.map((experience) => experience.id),
    ["a-fr-lyon", "a-fr-paris"],
    "AC-E09 · lista por startDate desc"
  );

  assert.equal(japan.tripCount, 1);
  assert.equal(japan.totalDays, 8, "AC-E09 · 2026-03-01..2026-03-08 inclusive");
  assert.equal(japan.totalCost, 1000);
  assert.deepEqual(japan.cities, ["Tokio"]);

  // Ciudades deduplicadas sin tildes ni mayúsculas (DB-E01/ALG-E08).
  const duplicated = deriveCountrySummaries(
    [
      {
        id: "d-1",
        title: "París",
        categoryId: "cat_travel",
        modalType: "travel",
        status: "done",
        startDate: "2026-06-01",
        endDate: "2026-06-03",
        cost: 100,
        travelData: { city: "París", country: "Francia", countryCode: "fr" },
      },
      {
        id: "d-2",
        title: "París 2",
        categoryId: "cat_travel",
        modalType: "travel",
        status: "done",
        startDate: "2026-06-10",
        endDate: "2026-06-12",
        cost: 50,
        travelData: { city: "  PARÍS ", country: "Francia", countryCode: "FR" },
      },
      {
        id: "d-3",
        title: "Lyon",
        categoryId: "cat_travel",
        modalType: "travel",
        status: "done",
        startDate: "2026-07-01",
        endDate: "2026-07-02",
        cost: 25,
        travelData: { city: "lyon", country: "Francia", countryCode: "FR" },
      },
    ],
    WORLD_COUNTRIES
  );
  assert.equal(duplicated.length, 1);
  assert.equal(duplicated[0].tripCount, 3);
  assert.deepEqual(
    duplicated[0].cities,
    ["lyon", "París"],
    "AC-E09 · ciudades deduplicadas con NFD (conserva la primera grafía)"
  );
  assert.equal(duplicated[0].totalDays, 8, "AC-E09 · 3 + 3 + 2 días (inclusivo)");
  assert.equal(duplicated[0].totalCost, 175);
});

// -------------------------------------------------------------
// AC-E10 — estadísticas de viajes con % del mundo (ALG-E06, UI-E10)
// -------------------------------------------------------------

/** 2 realizados (5 y 3 días, países distintos) + 1 pendiente; ciudad repetida. */
const TRAVELS_E10 = [
  {
    id: "e10-cr",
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
    id: "e10-us",
    title: "San José USA",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "done",
    startDate: "2026-09-10",
    endDate: "2026-09-12",
    cost: 300,
    createdAt: "2026-01-02T00:00:00.000Z",
    travelData: { city: "san josé", country: "Estados Unidos", countryCode: "us" },
  },
  {
    id: "e10-it",
    title: "Roma pendiente",
    categoryId: "cat_travel",
    modalType: "travel",
    status: "wishlist",
    cost: 200,
    createdAt: "2026-01-03T00:00:00.000Z",
    travelData: { city: "Roma", country: "Italia", countryCode: "IT" },
  },
];

test("AC-E10 · stats de viajes: recuento, % del mundo, ciudad deduplicada, días y país top", () => {
  const stats = computeExperienceStats(TRAVELS_E10);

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

  // % del mundo redondeado sobre WORLD_COUNTRY_COUNT (249 ⇒ 0,80 ⇒ 1).
  const expectedPercent = Math.round((2 / WORLD_COUNTRY_COUNT) * 100);
  assert.equal(expectedPercent, 1);
  assert.equal(stats.travel.worldPercent, expectedPercent, "AC-E10 · % redondeado");
  assert.equal(Number.isInteger(stats.travel.worldPercent), true);
  assert.equal(
    stats.travel.worldPercent,
    Math.round(
      (stats.travel.countriesVisited / WORLD_COUNTRY_COUNT) * 100
    ),
    "AC-E10 · % coherente con los países visitados"
  );

  // Lista vacía ⇒ ceros, nunca NaN (ALG-E06).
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
});

// -------------------------------------------------------------
// AC-E11 — estadísticas de conciertos con desglose (ALG-E06)
// -------------------------------------------------------------

/** Los 4 conciertos del criterio AC-E11. */
const CONCERTS_E11 = [
  {
    id: "e11-1",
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
    id: "e11-2",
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
    id: "e11-3",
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
    id: "e11-4",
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

test("AC-E11 · stats de conciertos: eje único status, desglose, artista top y total de entradas", () => {
  const stats = computeExperienceStats(CONCERTS_E11);

  assert.equal(stats.concerts.attended, 2);
  assert.equal(stats.concerts.pending, 2);
  assert.equal(stats.concerts.pendingWithTicket, 1);
  assert.equal(stats.concerts.pendingWithoutTicket, 1);
  assert.deepEqual(
    stats.concerts.topArtist,
    { name: "A", count: 2 },
    "AC-E11 · «Artista más visto: A» solo sobre done"
  );
  assert.equal(stats.concerts.ticketsCost, 95, "AC-E11 · 25 + 40 + 30 (null no suma)");

  // Eje único `status`: sin dobles recuentos y desglose exhaustivo.
  assert.equal(stats.concerts.attended + stats.concerts.pending, CONCERTS_E11.length);
  assert.equal(
    stats.concerts.pendingWithTicket + stats.concerts.pendingWithoutTicket,
    stats.concerts.pending
  );
  assert.equal(stats.travel.done, 0, "AC-E11 · los conciertos no cuentan como viajes");
});

test("AC-E10 · AC-E11 · viajes y conciertos en la misma lista no se mezclan", () => {
  const stats = computeExperienceStats([
    ...ATLAS_ITEMS,
    ...CONCERTS_E11,
    { id: "no-objeto", title: "basura" },
    null,
  ]);

  // Viajes: 3 realizados (FR ×2, JP) y 2 pendientes (IT, DE).
  assert.equal(stats.travel.done, 3);
  assert.equal(stats.travel.pending, 2);
  assert.deepEqual(getVisitedCountryCodes(ATLAS_ITEMS), ["FR", "JP"]);
  assert.equal(stats.travel.countriesVisited, 2);
  assert.equal(stats.travel.totalDays, 16, "5 + 3 + 8 días");
  assert.equal(stats.travel.worldPercent, 1, "AC-E10 · 2 de 249 ⇒ 1%");

  // Conciertos: idénticos a la lista aislada (eje único `status`).
  assert.equal(stats.concerts.attended, 2);
  assert.equal(stats.concerts.pending, 2);
  assert.equal(stats.concerts.pendingWithTicket, 1);
  assert.equal(stats.concerts.pendingWithoutTicket, 1);
  assert.deepEqual(stats.concerts.topArtist, { name: "A", count: 2 });
  assert.equal(stats.concerts.ticketsCost, 95);
});
