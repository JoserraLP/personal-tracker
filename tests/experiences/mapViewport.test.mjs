// =============================================================
// OSM-T07 — Leaflet controller of `js/experiences/mapViewport.js`
// (REQ-E15, REQ-E20, ALG-E12, ALG-E13, contract §4.1, wiring §4.3).
//
// Waiver Q-E07: Node has no real Leaflet DOM, so the controller is
// driven through an observable `window.L` double (L.map / L.tileLayer /
// L.geoJSON / L.marker / L.layerGroup / L.control.zoom, with spies for
// setStyle, bindTooltip, invalidateSize and remove). The former
// AC-E20/AC-E21/AC-E22/AC-E24/AC-E25 (anchored wheel, drag threshold,
// own controls, scale(1.2), pinch) lost validity with ALG-E11: those
// behaviours are Leaflet's now and are covered here by AC-E26…AC-E29.
// Real tiles, gestures and the native popup remain manual (AC-E31).
//
// Q-E05/Q-E08: init idempotente — exactly one `L.map` and one
// `setView([20, 0], 2)` per mount, zero calls from `render()`,
// `invalidateSize()` and `destroy()`.
//
// Code and identifiers are English; every user-facing string asserted
// here is the Spanish (es-ES) text declared in the module. UTF-8
// without BOM. No application file is modified.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  MAP_INIT_OPTIONS,
  MAP_INITIAL_VIEW,
  MAP_TILE_URL,
  MAP_TILE_ATTRIBUTION,
  MAP_FALLBACK_MESSAGE,
  MAP_GEOJSON_STYLE_VISITED,
  MAP_GEOJSON_STYLE_UNVISITED,
  isLeafletAvailable,
  collectCityMarkers,
  createMapController,
} from "../../js/experiences/mapViewport.js";
import { WORLD_COUNTRIES_GEO_JSON } from "../../js/experiences/worldCountriesGeoJson.js";

/** Minimal host: the controller only reads `window.L` (waiver Q-E07). */
if (typeof globalThis.window === "undefined") globalThis.window = {};

/* ------------------------------------------------------------------ */
/* Observable `window.L` double (Q-E07)                                */
/* ------------------------------------------------------------------ */

/**
 * Builds a spy-laden Leaflet double: `L.map` / `L.tileLayer` /
 * `L.geoJSON` / `L.marker` / `L.layerGroup` / `L.control.zoom`, with
 * recorded `setView`, `setStyle`, `bindTooltip`, `invalidateSize` and
 * `remove` calls plus the feature/marker layers with their handlers.
 * @returns {{ state: any, L: any }}
 */
function createLeafletDouble() {
  const state = {
    mapCalls: [],
    setViewCalls: [],
    tileLayerCalls: [],
    zoomControlCalls: [],
    geoJSONCalls: [],
    markerCalls: [],
    bindTooltipCalls: [],
    layerGroupCalls: 0,
    setStyleCalls: [],
    clearLayersCalls: 0,
    invalidateSizeCalls: 0,
    removeCalls: 0,
    featureLayers: [],
    markerLayers: [],
    markerGroups: [],
  };

  /** Layer double of one GeoJSON feature: handlers + light popup. */
  const makeFeatureLayer = (feature) => {
    const handlers = new Map();
    const layer = {
      feature,
      appliedStyle: null,
      popupLabel: null,
      popupOpenCount: 0,
      on(type, handler) {
        if (!handlers.has(type)) handlers.set(type, []);
        handlers.get(type).push(handler);
      },
      bindPopup(label) {
        layer.popupLabel = label;
        return {
          openPopup() {
            layer.popupOpenCount += 1;
            return this;
          },
        };
      },
      setStyle(style) {
        layer.appliedStyle = style;
      },
      fire(type) {
        for (const handler of handlers.get(type) ?? []) handler();
      },
    };
    state.featureLayers.push(layer);
    return layer;
  };

  const L = {
    map(container, options) {
      state.mapCalls.push({ container, options });
      return {
        setView(center, zoom) {
          state.setViewCalls.push({ center: [...center], zoom });
          return this;
        },
        invalidateSize() {
          state.invalidateSizeCalls += 1;
          return this;
        },
        remove() {
          state.removeCalls += 1;
          return this;
        },
      };
    },
    tileLayer(url, options) {
      state.tileLayerCalls.push({ url, options });
      return { addTo: () => undefined };
    },
    control: {
      zoom(options) {
        state.zoomControlCalls.push(options);
        return { addTo: () => undefined };
      },
    },
    geoJSON(data, options = {}) {
      state.geoJSONCalls.push({ data, options });
      const layers = [];
      for (const feature of (data && data.features) || []) {
        const layer = makeFeatureLayer(feature);
        if (typeof options.style === "function") {
          layer.appliedStyle = options.style(feature);
        }
        layers.push(layer);
        if (typeof options.onEachFeature === "function") {
          options.onEachFeature(feature, layer);
        }
      }
      return {
        addTo: () => undefined,
        setStyle(styleFn) {
          state.setStyleCalls.push(styleFn);
          for (const layer of layers) layer.appliedStyle = styleFn(layer.feature);
        },
        eachLayer(callback) {
          for (const layer of layers) callback(layer);
        },
      };
    },
    marker(latlng) {
      state.markerCalls.push({ latlng: [...latlng] });
      const handlers = new Map();
      const layer = {
        latlng: [...latlng],
        tooltip: null,
        on(type, handler) {
          if (!handlers.has(type)) handlers.set(type, []);
          handlers.get(type).push(handler);
        },
        bindTooltip(label) {
          state.bindTooltipCalls.push(label);
          layer.tooltip = label;
          return layer;
        },
        fire(type) {
          for (const handler of handlers.get(type) ?? []) handler();
        },
      };
      state.markerLayers.push(layer);
      return layer;
    },
    layerGroup() {
      state.layerGroupCalls += 1;
      const group = {
        layers: [],
        addTo: () => group,
        addLayer(layer) {
          group.layers.push(layer);
        },
        clearLayers() {
          state.clearLayersCalls += 1;
          group.layers.length = 0;
        },
      };
      state.markerGroups.push(group);
      return group;
    },
  };

  return { state, L };
}

/**
 * Installs the double as `window.L` and restores the previous value
 * when the test finishes.
 * @param {import("node:test").TestContext} t
 * @returns {{ state: any, L: any }}
 */
function installLeaflet(t) {
  const double = createLeafletDouble();
  const previous = globalThis.window.L;
  globalThis.window.L = double.L;
  t.after(() => {
    if (previous === undefined) delete globalThis.window.L;
    else globalThis.window.L = previous;
  });
  return double;
}

/** Fresh controller over a plain container (no DOM needed). */
function makeController(onCountryClick, onCityClick) {
  return createMapController({
    container: { id: "experiences-map" },
    onCountryClick,
    onCityClick,
  });
}

/* ------------------------------------------------------------------ */
/* AC-E27 — declared constants                                         */
/* ------------------------------------------------------------------ */

test("AC-E27 · declared constants: MAP_INIT_OPTIONS, MAP_INITIAL_VIEW, tiles, attribution and styles", () => {
  assert.deepEqual(
    MAP_INIT_OPTIONS,
    {
      maxBounds: [
        [-85, -180],
        [85, 180],
      ],
      maxBoundsViscosity: 1.0,
      minZoom: 2,
      maxZoom: 12,
      worldCopyJump: false,
      zoomControl: false,
    },
    "las 6 opciones exactas de L.map (REQ-E17)"
  );
  assert.deepEqual(MAP_INITIAL_VIEW, { center: [20, 0], zoom: 2 });
  assert.equal(MAP_TILE_URL, "https://tile.openstreetmap.org/{z}/{x}/{y}.png");
  assert.equal(MAP_TILE_ATTRIBUTION, "© OpenStreetMap contributors");
  assert.equal(
    MAP_FALLBACK_MESSAGE,
    "El mapa no está disponible en este momento",
    "aviso de degradación en español (UI-E13)"
  );
  assert.deepEqual(
    MAP_GEOJSON_STYLE_VISITED,
    {
      fillColor: "#8ab4f8",
      fillOpacity: 0.9,
      color: "#f2efe9",
      weight: 1,
      fillRule: "evenodd",
    },
    "relleno de acento del visitado (D-E16)"
  );
  assert.deepEqual(
    MAP_GEOJSON_STYLE_UNVISITED,
    {
      fillColor: "#201c16",
      fillOpacity: 0.85,
      color: "#756d61",
      weight: 0.5,
      fillRule: "evenodd",
    },
    "relleno tenue del pendiente (D-E16)"
  );
});

/* ------------------------------------------------------------------ */
/* AC-E26 — isLeafletAvailable() and safe degradation                  */
/* ------------------------------------------------------------------ */

test("AC-E26 · isLeafletAvailable() y mount() degradan sin window.L y sin excepción", (t) => {
  installLeaflet(t);
  assert.equal(isLeafletAvailable(), true, "el doble expone L.map");

  const controller = makeController(
    () => assert.fail("sin L no puede haber clic de país"),
    () => assert.fail("sin L no puede haber clic de ciudad")
  );

  // CDN caído/bloqueado: `window.L === undefined`.
  delete globalThis.window.L;
  assert.equal(isLeafletAvailable(), false, "sin L la vista se degrada");
  assert.equal(
    controller.mount(new Set(["FR"]), []),
    false,
    "mount() devuelve false sin lanzar (REQ-E16)"
  );
  assert.equal(controller.isMounted(), false);
  assert.doesNotThrow(() => {
    controller.render(new Set(["FR"]), []);
    controller.invalidateSize();
    controller.destroy();
  }, "el resto de métodos son no-op sin excepción");

  // Objeto parcial sin `L.map` también cuenta como ausente.
  globalThis.window.L = {};
  assert.equal(isLeafletAvailable(), false, "L sin L.map no sirve");
  assert.equal(controller.mount(new Set(["FR"]), []), false);
});

/* ------------------------------------------------------------------ */
/* AC-E27 — idempotent mount, single setView                            */
/* ------------------------------------------------------------------ */

test("AC-E27 · mount() idempotente: L.map una vez con las 6 opciones y setView([20,0],2) exactamente una vez", (t) => {
  const double = installLeaflet(t);
  const controller = makeController(
    () => {},
    () => {}
  );
  const markers = [{ lat: 48.8566, lon: 2.3522, city: "París", countryCode: "FR" }];

  assert.equal(controller.mount(new Set(["FR"]), markers), true);
  assert.equal(double.state.mapCalls.length, 1, "un solo L.map por montaje");
  assert.equal(
    double.state.mapCalls[0].container.id,
    "experiences-map",
    "montado sobre #experiences-map"
  );
  assert.deepEqual(
    double.state.mapCalls[0].options,
    MAP_INIT_OPTIONS,
    "las 6 opciones exactas"
  );
  assert.equal(double.state.setViewCalls.length, 1, "setView exactamente una vez");
  assert.deepEqual(
    double.state.setViewCalls[0],
    { center: [20, 0], zoom: 2 },
    "vista inicial MAP_INITIAL_VIEW (dentro de maxBounds)"
  );
  assert.deepEqual(double.state.tileLayerCalls[0], {
    url: MAP_TILE_URL,
    options: { maxZoom: 12, attribution: MAP_TILE_ATTRIBUTION },
  });
  assert.deepEqual(double.state.zoomControlCalls[0], {
    position: "topright",
    zoomInTitle: "Acercar",
    zoomOutTitle: "Alejar",
  }, "control de zoom nativo en español (UI-E13)");
  assert.equal(
    double.state.geoJSONCalls[0].data,
    WORLD_COUNTRIES_GEO_JSON,
    "la capa usa los datos GeoJSON empaquetados (D-E18)"
  );
  assert.equal(double.state.layerGroupCalls, 1, "grupo de marcadores");

  // Segunda llamada: no-op; los datos nuevos entran por render().
  assert.equal(controller.mount(new Set(["DE"]), []), true);
  assert.equal(double.state.mapCalls.length, 1, "mount() idempotente");
  assert.equal(double.state.setViewCalls.length, 1, "sin segundo setView");
  assert.equal(double.state.layerGroupCalls, 1, "sin segundo grupo");
});

/* ------------------------------------------------------------------ */
/* AC-E27 / Q-E08 — render, invalidateSize and destroy guards           */
/* ------------------------------------------------------------------ */

test("AC-E27 · render() sin L.map/setView, invalidateSize() con guard y destroy() idempotente con remontaje limpio", (t) => {
  const double = installLeaflet(t);
  const controller = makeController(
    () => {},
    () => {}
  );

  // Sin montar: todo es no-op (sin mapa, sin vista, sin remove).
  controller.render(new Set(["FR"]), []);
  controller.invalidateSize();
  controller.destroy();
  assert.equal(double.state.mapCalls.length, 0, "sin montaje no hay L.map");
  assert.equal(double.state.setViewCalls.length, 0, "sin montaje no hay setView");
  assert.equal(double.state.invalidateSizeCalls, 0, "invalidateSize() con guard");
  assert.equal(double.state.removeCalls, 0);

  controller.mount(new Set(["FR"]), []);
  // `mount()` itself clears the empty group once: renders are counted
  // as a delta over this baseline (one clear per `render()`).
  const clearLayersAfterMount = double.state.clearLayersCalls;

  // render(): actualiza datos, jamás crea mapa ni resetea la vista.
  controller.render(new Set(["DE"]), [
    { lat: 35.6895, lon: 139.6917, city: "Tokio", countryCode: "JP" },
  ]);
  assert.equal(double.state.mapCalls.length, 1, "render() no llama a L.map");
  assert.equal(double.state.setViewCalls.length, 1, "render() no llama a setView");
  assert.equal(double.state.setStyleCalls.length, 1, "render() aplica setStyle");
  assert.equal(
    double.state.clearLayersCalls,
    clearLayersAfterMount + 1,
    "el grupo se limpia y reconstruye en cada render"
  );

  // invalidateSize(): solo tras montar.
  controller.invalidateSize();
  assert.equal(double.state.invalidateSizeCalls, 1, "invalidateSize() montado");
  assert.equal(double.state.setViewCalls.length, 1, "invalidateSize() no resetea la vista");

  // destroy(): exactamente un map.remove(), idempotente.
  controller.destroy();
  assert.equal(double.state.removeCalls, 1, "map.remove() una vez");
  assert.equal(double.state.invalidateSizeCalls, 1, "destroy() no toca invalidateSize");
  controller.destroy();
  assert.equal(double.state.removeCalls, 1, "destroy() idempotente");

  // Tras destruir: de nuevo no-op.
  controller.invalidateSize();
  controller.render(new Set(["FR"]), []);
  assert.equal(double.state.invalidateSizeCalls, 1, "invalidateSize() sin montar es no-op");
  assert.equal(double.state.setStyleCalls.length, 1, "render() sin montar es no-op");
  assert.equal(double.state.setViewCalls.length, 1, "setView sigue en 1");
  assert.equal(double.state.mapCalls.length, 1, "L.map sigue en 1");

  // Remontaje: mapa nuevo, cero estado residual (REQ-E17, NFR-E02).
  assert.equal(controller.mount(new Set(["JP"]), []), true);
  assert.equal(double.state.mapCalls.length, 2, "un mapa nuevo por montaje");
  assert.equal(double.state.setViewCalls.length, 2, "cada montaje pinta su vista");
  assert.equal(double.state.removeCalls, 1, "sin remove extra");
});

/* ------------------------------------------------------------------ */
/* AC-E29 / ALG-E13 — pure collectCityMarkers                          */
/* ------------------------------------------------------------------ */

test("AC-E29 · collectCityMarkers es puro: dedupe con ciudad acentuada, filtros y primera ocurrencia", () => {
  const trips = [
    // 1 · París (FR), done, coordenadas válidas ⇒ marcador.
    {
      status: "done",
      travelData: { city: "París", lat: 48.8566, lon: 2.3522, countryCode: "FR" },
    },
    // 2 · misma ciudad acentuada en otra forma (mayúsculas, sin tilde,
    //     espacios): la clave normalizada la deduplica y gana la 1.ª.
    {
      status: "done",
      travelData: { city: " PARIS ", lat: 48.8, lon: 2.4, countryCode: "FR" },
    },
    // 3 · misma ciudad en otro país ⇒ otra clave ⇒ sí marcador.
    {
      status: "done",
      travelData: { city: "París", lat: 45.0, lon: -75.0, countryCode: "CA" },
    },
    // 4 · wishlist ⇒ fuera.
    {
      status: "wishlist",
      travelData: { city: "Toledo", lat: 39.86, lon: -4.03, countryCode: "ES" },
    },
    // 5 · sin travelData ⇒ fuera.
    { status: "done", travelData: null },
    // 6 · countryCode null / no ISO-2 ⇒ fuera.
    { status: "done", travelData: { city: "Sin país", lat: 1, lon: 1, countryCode: null } },
    { status: "done", travelData: { city: "Tres letras", lat: 1, lon: 1, countryCode: "FRA" } },
    // 7 · coordenadas no finitas o fuera de rango ⇒ fuera.
    { status: "done", travelData: { city: "NaN", lat: NaN, lon: 2, countryCode: "FR" } },
    { status: "done", travelData: { city: "Lat 91", lat: 91, lon: 2, countryCode: "FR" } },
    { status: "done", travelData: { city: "Lon -181", lat: 1, lon: -181, countryCode: "FR" } },
    { status: "done", travelData: { city: "Lon Inf", lat: 1, lon: Infinity, countryCode: "FR" } },
    // 8 · Tokio (JP): conserva el orden estable de entrada.
    {
      status: "done",
      travelData: { city: "Tokio", lat: 35.6895, lon: 139.6917, countryCode: "JP" },
    },
  ];
  const snapshot = trips.map((trip) => ({
    ...trip,
    travelData: trip.travelData ? { ...trip.travelData } : trip.travelData,
  }));

  const expected = [
    { lat: 48.8566, lon: 2.3522, city: "París", countryCode: "FR" },
    { lat: 45.0, lon: -75.0, city: "París", countryCode: "CA" },
    { lat: 35.6895, lon: 139.6917, city: "Tokio", countryCode: "JP" },
  ];

  assert.deepEqual(
    collectCityMarkers(trips),
    expected,
    "dedupe con la 1.ª ocurrencia, filtros done/ISO-2/rango y orden estable"
  );
  assert.deepEqual(trips, snapshot, "no muta la entrada (pura)");

  // Pura de verdad: no lee `window.L` ni el DOM.
  const previousLeaflet = globalThis.window.L;
  delete globalThis.window.L;
  const withoutLeaflet = collectCityMarkers(trips);
  if (previousLeaflet === undefined) delete globalThis.window.L;
  else globalThis.window.L = previousLeaflet;
  assert.deepEqual(withoutLeaflet, expected, "el resultado no depende de L");

  assert.deepEqual(collectCityMarkers([]), [], "sin experiencias ⇒ []");
  assert.deepEqual(collectCityMarkers(null), [], "entrada no array ⇒ []");
});

/* ------------------------------------------------------------------ */
/* AC-E29 — markers inside the layer group                             */
/* ------------------------------------------------------------------ */

test("AC-E29 · los marcadores viven en L.layerGroup con bindTooltip y clic ⇒ onCityClick", (t) => {
  const double = installLeaflet(t);
  const cityClicks = [];
  const controller = makeController(
    () => assert.fail("el marcador no debe abrir el modal del país por sí solo"),
    (code) => cityClicks.push(code)
  );

  controller.mount(new Set(["FR"]), [
    { lat: 48.8566, lon: 2.3522, city: "París", countryCode: "FR" },
  ]);

  assert.equal(double.state.layerGroupCalls, 1, "un solo grupo de marcadores");
  // `mount()` clears the group once before filling it: renders below are
  // counted as a delta over this baseline (one clear per `render()`).
  const clearLayersAfterMount = double.state.clearLayersCalls;
  const group = double.state.markerGroups[0];
  assert.equal(group.layers.length, 1, "un marcador por ciudad visitada");
  assert.deepEqual(double.state.markerCalls[0].latlng, [48.8566, 2.3522]);
  assert.deepEqual(
    double.state.bindTooltipCalls,
    ["París"],
    "tooltip con el nombre de la ciudad (REQ-E19)"
  );

  group.layers[0].fire("click");
  assert.deepEqual(cityClicks, ["FR"], "el clic del marcador llama a onCityClick");

  // render() limpia y reconstruye el grupo sin recrear el mapa.
  controller.render(new Set(["FR"]), [
    { lat: 35.6895, lon: 139.6917, city: "Tokio", countryCode: "JP" },
    { lat: 48.8566, lon: 2.3522, city: "París", countryCode: "FR" },
  ]);
  assert.equal(double.state.mapCalls.length, 1, "sin mapa nuevo");
  assert.equal(double.state.setViewCalls.length, 1, "sin vista nueva");
  assert.equal(double.state.clearLayersCalls, clearLayersAfterMount + 1, "clearLayers en cada render");
  assert.equal(group.layers.length, 2, "el grupo se reconstruye");
  assert.deepEqual(double.state.bindTooltipCalls, ["París", "Tokio", "París"]);

  group.layers[0].fire("click");
  group.layers[1].fire("click");
  assert.deepEqual(cityClicks, ["FR", "JP", "FR"], "clic por marcador con su país");

  controller.render(new Set(["FR"]), []);
  assert.equal(group.layers.length, 0, "sin marcadores el grupo queda vacío");
});

/* ------------------------------------------------------------------ */
/* AC-E28 — styles and dynamic click against the live visited set      */
/* ------------------------------------------------------------------ */

test("AC-E28 · estilos por iso_a2 y clic dinámico contra el visited vigente (popup ligero solo en no visitados)", (t) => {
  const double = installLeaflet(t);
  const countryClicks = [];
  const controller = makeController(
    (code) => countryClicks.push(code),
    () => {}
  );

  const features = WORLD_COUNTRIES_GEO_JSON.features;
  const fr = features.find((feature) => feature.properties.iso_a2 === "FR");
  const de = features.find((feature) => feature.properties.iso_a2 === "DE");
  assert.ok(fr && de, "las features FR y DE existen en la capa");

  controller.mount(new Set(["FR"]), []);
  const layerOf = (feature) =>
    double.state.featureLayers.find((layer) => layer.feature === feature);
  const frLayer = layerOf(fr);
  const deLayer = layerOf(de);
  assert.ok(frLayer && deLayer, "onEachFeature registró las dos features");

  const styleFn = double.state.geoJSONCalls[0].options.style;
  assert.equal(styleFn(fr), MAP_GEOJSON_STYLE_VISITED, "visitado ⇒ relleno de acento");
  assert.equal(styleFn(de), MAP_GEOJSON_STYLE_UNVISITED, "pendiente ⇒ relleno tenue");
  assert.equal(frLayer.appliedStyle, MAP_GEOJSON_STYLE_VISITED, "estilo aplicado al montar");
  assert.equal(deLayer.appliedStyle, MAP_GEOJSON_STYLE_UNVISITED);

  // Estado montado: FR visitado, DE pendiente.
  frLayer.fire("click");
  assert.deepEqual(countryClicks, ["FR"], "el visitado llama a openCountryDialog");
  assert.equal(frLayer.popupLabel, null, "el visitado no abre popup");
  assert.equal(frLayer.popupOpenCount, 0);

  deLayer.fire("click");
  assert.deepEqual(countryClicks, ["FR"], "el pendiente NO abre el modal");
  assert.equal(deLayer.popupLabel, "Alemania", "popup ligero con el nombre en español");
  assert.equal(deLayer.popupOpenCount, 1, "el popup ligero se abre");

  // render() cambia el conjunto: ahora DE visitado y FR pendiente.
  controller.render(new Set(["DE"]), []);
  assert.equal(double.state.mapCalls.length, 1, "sin L.map nuevo");
  assert.equal(double.state.setViewCalls.length, 1, "sin setView nuevo");
  assert.equal(double.state.setStyleCalls.length, 1, "setStyle con el mismo criterio");
  assert.equal(frLayer.appliedStyle, MAP_GEOJSON_STYLE_UNVISITED, "FR deja de estar visitado");
  assert.equal(deLayer.appliedStyle, MAP_GEOJSON_STYLE_VISITED, "DE pasa a visitado");

  // El handler resuelve contra el estado vigente, no el de mount().
  frLayer.fire("click");
  assert.deepEqual(countryClicks, ["FR"], "ahora FR es pendiente: no abre el modal");
  assert.equal(frLayer.popupLabel, "Francia", "popup ligero para el recién pendiente");
  assert.equal(frLayer.popupOpenCount, 1);

  deLayer.fire("click");
  assert.deepEqual(
    countryClicks,
    ["FR", "DE"],
    "ahora DE abre el modal (estado vivo, nunca congelado)"
  );
});
