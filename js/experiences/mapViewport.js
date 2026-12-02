// =============================================================
// Leaflet controller for the Experiences world map.
//
// Replaces the former pure viewport maths (ALG-E11) with the real
// map: OpenStreetMap tiles, a GeoJSON borders layer and one marker
// per visited city (REQ-E13, REQ-E17, REQ-E18, REQ-E19).
//
// Contract: section 4.1 of
// openspec/changes/experiences-osm-map/specs-delta.md, plus ALG-E12
// (mount / render / invalidateSize / destroy), ALG-E13
// (collectCityMarkers) and D-E16 (layer style hexes).
//
// Leaflet is loaded from the CDN with a classic script (REQ-E16), so
// the library is read from `window.L` at mount time and is never
// imported. Without `window.L` the controller degrades safely:
// `mount()` returns false and the view shows MAP_FALLBACK_MESSAGE.
//
// Identifiers and comments are English; the user facing strings are
// es-ES. UTF-8 without BOM.
// =============================================================

import { getCountry } from "./worldCountriesData.js";
import { WORLD_COUNTRIES_GEO_JSON } from "./worldCountriesGeoJson.js";

/**
 * Options given to `L.map` (REQ-E17). The zoom control is added
 * separately, in Spanish (UI-E13).
 * @type {{
 *   maxBounds: [[number, number], [number, number]],
 *   maxBoundsViscosity: number,
 *   minZoom: number,
 *   maxZoom: number,
 *   worldCopyJump: boolean,
 *   zoomControl: boolean,
 * }}
 */
export const MAP_INIT_OPTIONS = {
  maxBounds: [
    [-85, -180],
    [85, 180],
  ],
  maxBoundsViscosity: 1.0,
  minZoom: 2,
  maxZoom: 12,
  worldCopyJump: false,
  zoomControl: false,
};

/**
 * Initial view of the map. `setView` is only called from `mount()`
 * (ALG-E12): without it Leaflet does not paint any tile.
 * @type {{ center: [number, number], zoom: number }}
 */
export const MAP_INITIAL_VIEW = { center: [20, 0], zoom: 2 };

/** Tile template of the OpenStreetMap standard layer (no API key). */
export const MAP_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

/** Attribution shown by the Leaflet attribution control (REQ-E17). */
export const MAP_TILE_ATTRIBUTION = "© OpenStreetMap contributors";

/** Notice shown when Leaflet is not available (REQ-E16, UI-E13). */
export const MAP_FALLBACK_MESSAGE = "El mapa no está disponible en este momento";

/**
 * Style of a visited country (D-E16): the accent fill of the app.
 * @type {{ fillColor: string, fillOpacity: number, color: string, weight: number, fillRule: string }}
 */
export const MAP_GEOJSON_STYLE_VISITED = {
  fillColor: "#8ab4f8",
  fillOpacity: 0.9,
  color: "#f2efe9",
  weight: 1,
  fillRule: "evenodd",
};

/**
 * Style of a country that has not been visited yet (D-E16).
 * @type {{ fillColor: string, fillOpacity: number, color: string, weight: number, fillRule: string }}
 */
export const MAP_GEOJSON_STYLE_UNVISITED = {
  fillColor: "#201c16",
  fillOpacity: 0.85,
  color: "#756d61",
  weight: 0.5,
  fillRule: "evenodd",
};

/**
 * A visited city drawn as a marker on the map.
 * @typedef {Object} CityMarker
 * @property {number} lat Latitude in degrees.
 * @property {number} lon Longitude in degrees.
 * @property {string} city City name, as stored.
 * @property {string} countryCode ISO-2 country code, uppercase.
 */

/**
 * A trip of the Experiences module.
 * @typedef {Object} TravelExperience
 * @property {string} status Status of the trip (`done`, `wishlist`, ...).
 * @property {{
 *   city?: string,
 *   lat?: number|null,
 *   lon?: number|null,
 *   countryCode?: string|null,
 * }|null} travelData Normalized travel data, or null.
 */

/**
 * `true` when the Leaflet library is available in the page.
 * The library is read from `window` because it is loaded with a
 * classic script from the CDN (REQ-E16); without it the view shows
 * MAP_FALLBACK_MESSAGE (REQ-E17).
 * @returns {boolean}
 */
export function isLeafletAvailable() {
  return (
    typeof window !== "undefined" &&
    window.L !== undefined &&
    window.L !== null &&
    typeof window.L.map === "function"
  );
}

/**
 * Normalized comparison key of a text: NFD, without diacritics,
 * lowercase es-ES and collapsed whitespace. It reimplements the
 * private `normalizeText` of `experiencesState.js` (ALG-E13): this
 * module never imports the state layer.
 * @param {unknown} value
 * @returns {string}
 */
function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Dedupe key of a city marker: normalized city name plus the country
 * code, so the same city in two countries keeps two markers (ALG-E13).
 * @param {unknown} city
 * @param {string} countryCode
 * @returns {string}
 */
function markerCityKey(city, countryCode) {
  return `${normalizeText(city)}|${countryCode}`;
}

/**
 * Collects the markers of the visited cities (ALG-E13, REQ-E19).
 *
 * Only trips with `status === "done"`, a non null ISO-2 country code
 * and finite coordinates inside the WGS84 ranges produce a marker.
 * Duplicated cities (same normalized name and country) keep the first
 * occurrence, in the order of the input. The function is pure: no
 * DOM, no network and no Leaflet.
 * @param {readonly TravelExperience[]} experiences
 * @returns {CityMarker[]}
 */
export function collectCityMarkers(experiences) {
  if (!Array.isArray(experiences)) return [];

  const markers = [];
  const seen = new Set();

  for (const experience of experiences) {
    if (!experience || experience.status !== "done") continue;

    const travel = experience.travelData;
    if (!travel) continue;

    const countryCode = travel.countryCode;
    if (typeof countryCode !== "string" || !/^[A-Z]{2}$/.test(countryCode)) continue;

    const lat = travel.lat;
    const lon = travel.lon;
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) continue;
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) continue;

    const key = markerCityKey(travel.city, countryCode);
    if (seen.has(key)) continue;
    seen.add(key);

    markers.push({ lat, lon, city: travel.city, countryCode });
  }

  return markers;
}

/**
 * Creates the Leaflet controller of the map (ALG-E12).
 *
 * The controller owns the map instance, the GeoJSON borders layer and
 * the layer group with the city markers. `mount()` creates them once
 * (idempotent), `render()` updates the data without touching the
 * current view and `destroy()` removes the map leaving no residual
 * state, so a later `mount()` starts from scratch.
 * @param {{
 *   container: HTMLElement,
 *   onCountryClick: (code: string) => void,
 *   onCityClick: (code: string) => void,
 * }} opts
 * @returns {{
 *   mount: (visited: ReadonlySet<string>, markers: readonly CityMarker[]) => boolean,
 *   render: (visited: ReadonlySet<string>, markers: readonly CityMarker[]) => void,
 *   invalidateSize: () => void,
 *   destroy: () => void,
 *   isMounted: () => boolean,
 * }}
 */
export function createMapController(opts) {
  const options = opts && typeof opts === "object" ? opts : {};
  const container = options.container ?? null;
  const onCountryClick =
    typeof options.onCountryClick === "function" ? options.onCountryClick : () => {};
  const onCityClick =
    typeof options.onCityClick === "function" ? options.onCityClick : () => {};

  /** @type {any} */
  let map = null;
  /** @type {any} */
  let geoLayer = null;
  /** @type {any} */
  let markerLayer = null;
  /** @type {Set<string>} */
  let currentVisited = new Set();
  /** @type {readonly CityMarker[]} */
  let currentMarkers = [];
  /** Layers with a click handler already registered. @type {WeakSet<object>} */
  const boundLayers = new WeakSet();

  /**
   * @returns {boolean} `true` while the map instance exists.
   */
  function isMounted() {
    return map !== null;
  }

  /**
   * Uppercase ISO-2 code of a GeoJSON feature, or "" when missing.
   * @param {any} feature
   * @returns {string}
   */
  function featureIsoCode(feature) {
    const properties =
      feature && typeof feature === "object" ? feature.properties : null;
    const raw = properties && typeof properties === "object" ? properties.iso_a2 : "";
    return typeof raw === "string" ? raw.trim().toUpperCase() : "";
  }

  /**
   * Style of a feature for the current visited set (D-E16).
   * @param {any} feature
   * @returns {typeof MAP_GEOJSON_STYLE_VISITED}
   */
  function styleForFeature(feature) {
    return currentVisited.has(featureIsoCode(feature))
      ? MAP_GEOJSON_STYLE_VISITED
      : MAP_GEOJSON_STYLE_UNVISITED;
  }

  /**
   * Normalizes the visited codes into a set of uppercase ISO-2 codes.
   * @param {ReadonlySet<string>|readonly string[]|null|undefined} visited
   * @returns {Set<string>}
   */
  function toVisitedSet(visited) {
    const codes = new Set();
    if (!visited) return codes;

    const add = (code) => {
      if (typeof code !== "string") return;
      const normalized = code.trim().toUpperCase();
      if (normalized) codes.add(normalized);
    };

    if (typeof visited.forEach === "function") {
      visited.forEach(add);
    } else if (typeof visited[Symbol.iterator] === "function") {
      for (const code of visited) add(code);
    }
    return codes;
  }

  /**
   * Resolves the click of a country against the *current* visited set:
   * a visited country opens the country modal, a pending one only
   * shows a light popup with its Spanish name (REQ-E18, UI-E14). The
   * lookup happens on click, so the handler is never frozen with the
   * state of the mount.
   * @param {any} feature
   * @param {any} layer
   * @returns {void}
   */
  function openCountryPopup(feature, layer) {
    const iso = featureIsoCode(feature);
    if (!iso) return;

    if (currentVisited.has(iso)) {
      onCountryClick(iso);
      return;
    }

    const country = getCountry(iso);
    const label = country && country.nameEs ? country.nameEs : iso;
    if (!layer || typeof layer.bindPopup !== "function") return;

    const bound = layer.bindPopup(label);
    const popup = bound && typeof bound.openPopup === "function" ? bound : layer;
    if (typeof popup.openPopup === "function") popup.openPopup();
  }

  /**
   * Registers the click handler of a feature layer, once per layer.
   * @param {any} feature
   * @param {any} layer
   * @returns {void}
   */
  function bindFeatureClick(feature, layer) {
    if (!layer || typeof layer !== "object") return;
    if (typeof layer.on !== "function") return;
    if (boundLayers.has(layer)) return;

    boundLayers.add(layer);
    layer.on("click", () => openCountryPopup(feature, layer));
  }

  /**
   * Fallback for hosts that do not call `onEachFeature`: binds the
   * click handler on every layer of the GeoJSON group.
   * @returns {void}
   */
  function bindAllFeatureClicks() {
    if (!geoLayer || typeof geoLayer.eachLayer !== "function") return;
    geoLayer.eachLayer((layer) => {
      if (!layer) return;
      bindFeatureClick(layer.feature, layer);
    });
  }

  /**
   * Applies the visited/pending styles to the existing layer, without
   * recreating the map nor resetting the view (REQ-E18).
   * @returns {void}
   */
  function applyStyles() {
    if (!geoLayer) return;

    if (typeof geoLayer.setStyle === "function") {
      // Leaflet resolves the function for every feature of the layer.
      geoLayer.setStyle((feature) => styleForFeature(feature));
      return;
    }

    if (typeof geoLayer.eachLayer === "function") {
      geoLayer.eachLayer((layer) => {
        if (layer && typeof layer.setStyle === "function") {
          layer.setStyle(styleForFeature(layer.feature));
        }
      });
    }
  }

  /**
   * Clears the marker group and rebuilds it with the current markers
   * (REQ-E19). The map is never recreated.
   * @returns {void}
   */
  function rebuildMarkers() {
    if (!markerLayer || !isLeafletAvailable()) return;
    if (typeof markerLayer.clearLayers === "function") markerLayer.clearLayers();

    const L = window.L;
    if (!L || typeof L.marker !== "function") return;

    for (const marker of currentMarkers) {
      if (!marker) continue;

      const layer = L.marker([marker.lat, marker.lon]);
      if (!layer) continue;

      if (typeof layer.bindTooltip === "function") layer.bindTooltip(marker.city);
      if (typeof layer.on === "function") {
        layer.on("click", () => onCityClick(marker.countryCode));
      }
      if (typeof markerLayer.addLayer === "function") markerLayer.addLayer(layer);
    }
  }

  /**
   * Creates the map, its layers and its controls (ALG-E12).
   * Returns false when Leaflet is not available; it is idempotent, so
   * a second call keeps the mounted map and ignores the new data
   * (`render()` is the way to update the data).
   * @param {ReadonlySet<string>|readonly string[]} visited
   * @param {readonly CityMarker[]} markers
   * @returns {boolean}
   */
  function mount(visited, markers) {
    if (!isLeafletAvailable()) return false;
    if (isMounted()) return true;
    if (!container) return false;

    const L = window.L;
    currentVisited = toVisitedSet(visited);
    currentMarkers = Array.isArray(markers) ? markers.slice() : [];

    map = L.map(container, MAP_INIT_OPTIONS);
    map.setView(MAP_INITIAL_VIEW.center, MAP_INITIAL_VIEW.zoom);

    const tiles = L.tileLayer(MAP_TILE_URL, {
      maxZoom: MAP_INIT_OPTIONS.maxZoom,
      attribution: MAP_TILE_ATTRIBUTION,
    });
    if (tiles && typeof tiles.addTo === "function") tiles.addTo(map);

    if (L.control && typeof L.control.zoom === "function") {
      const zoomControl = L.control.zoom({
        position: "topright",
        zoomInTitle: "Acercar",
        zoomOutTitle: "Alejar",
      });
      if (zoomControl && typeof zoomControl.addTo === "function") zoomControl.addTo(map);
    }

    geoLayer = L.geoJSON(WORLD_COUNTRIES_GEO_JSON, {
      style: (feature) => styleForFeature(feature),
      onEachFeature: (feature, layer) => bindFeatureClick(feature, layer),
    });
    if (geoLayer && typeof geoLayer.addTo === "function") geoLayer.addTo(map);
    bindAllFeatureClicks();

    markerLayer = L.layerGroup();
    if (markerLayer && typeof markerLayer.addTo === "function") markerLayer.addTo(map);
    rebuildMarkers();

    return true;
  }

  /**
   * Updates the data of the mounted map: visited styles and city
   * markers. It never creates a map nor resets the view (REQ-E17,
   * REQ-E18, Q-E08).
   * @param {ReadonlySet<string>|readonly string[]} visited
   * @param {readonly CityMarker[]} markers
   * @returns {void}
   */
  function render(visited, markers) {
    if (!isMounted()) return;

    currentVisited = toVisitedSet(visited);
    currentMarkers = Array.isArray(markers) ? markers.slice() : [];

    applyStyles();
    rebuildMarkers();
  }

  /**
   * Recalculates the size of the map, needed after the panel that
   * hosts it becomes visible (Q-E08).
   * @returns {void}
   */
  function invalidateSize() {
    if (!isMounted()) return;
    if (typeof map.invalidateSize === "function") map.invalidateSize();
  }

  /**
   * Removes the map and every reference to it (idempotent), so the
   * next mount starts from a clean state (REQ-E17, NFR-E02).
   * @returns {void}
   */
  function destroy() {
    if (!isMounted()) return;

    if (typeof map.remove === "function") map.remove();
    map = null;
    geoLayer = null;
    markerLayer = null;
    currentVisited = new Set();
    currentMarkers = [];
  }

  return {
    mount,
    render,
    invalidateSize,
    destroy,
    isMounted,
  };
}
