# specs-delta — Cambio «experiences-osm-map»

Delta sobre los cambios «experiences» (`openspec/changes/experiences/`) y
«experiences-map-pan-zoom» (`openspec/changes/experiences-map-pan-zoom/`),
ambos ya aplicados. Idioma del documento: español (`es-ES`), UTF-8 sin BOM;
código, identificadores, campos y valores internos en inglés.

## 1. Formato del cambio

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-E16` … `REQ-E20`, `UI-E13`, `UI-E14`, `ALG-E12`, `ALG-E13`, `D-E16` … `D-E19`, `NFR-E03`, `Q-E07` … `Q-E10`, `AC-E26` … `AC-E31` |
| MODIFIED | `REQ-E06`, `REQ-E13`, `REQ-E15`, `UI-E06`, `UI-E11`, `ALG-E08`, `ALG-E11`, `AC-E08`, `AC-E20`, `AC-E21`, `AC-E22`, `AC-E24`, `AC-E25`, `NFR-E02`, `Q-E04` … `Q-E06`, `D-E12` … `D-E15` (AC-E23 intacto) |
| REMOVED | Ninguno (el render SVG y la matemática de viewport se sustituyen, no se retira funcionalidad) |

## 2. Requisitos ADDED

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-E16 | Carga de Leaflet en `index.html`: `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha384-…" crossorigin="anonymous">` en `<head>` tras los CSS de sección y `<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha384-…" crossorigin="anonymous"></script>` (clásico, sin `defer`) justo antes de `<script type="module" src="./js/app.js">` (línea 3238), de modo que `window.L` existe antes de que los módulos ESM se ejecuten; versión **fijada** `1.9.4` (sin rangos ni `@latest`), hashes `integrity` sha384 verificados contra el CDN en la tarea de implementación (Q-E07); sin npm ni build step (REQ-E12). **Degradación segura:** si `window.L` es `undefined` (CDN caído/bloqueado/offline), la vista no lanza excepción alguna, muestra en `#experiences-map` el aviso en español «El mapa no está disponible en este momento» (UI-E13) y el atlas de banderas, las estadísticas y `#experiences-country-dialog` siguen plenamente operativos (AC-E26) | must |
| REQ-E17 | Inicialización del mapa: `L.map(container, MAP_INIT_OPTIONS)` sobre `#experiences-map` con `maxBounds: [[-85, -180], [85, 180]]`, `maxBoundsViscosity: 1.0`, `minZoom: 2`, `maxZoom: 12`, `worldCopyJump: false` y `zoomControl: false`; **vista inicial exacta** `map.setView([20, 0], 2)` (constante `MAP_INITIAL_VIEW`, centro `[20, 0]`, zoom `2`, dentro de `maxBounds`; sin `setView` Leaflet no pinta teselas); capa `L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, attribution: "© OpenStreetMap contributors" })` (REQ-E16 no añade API key); control nativo `L.control.zoom({ position: "topright", zoomInTitle: "Acercar", zoomOutTitle: "Alejar" })` (UI-E13); `setView` **solo** en `mount()` (jamás en `render()`/`activateTab`, que no resetean la vista). Init **idempotente** por montaje (un solo `L.map` aunque `render()` se llame N veces); el mapa se crea en el primer `activateTab("map")` y `activateTab(key)` llama a `map.invalidateSize()` tras hacer visible el panel (Q-E08); `unmountExperiences` llama a `map.remove()` y deja el controlador desmontado (cero estado residual, remontaje limpio) | must |
| REQ-E18 | Capa GeoJSON de fronteras desde el módulo nuevo `js/experiences/worldCountriesGeoJson.js` (contrato §3.2): `properties.iso_a2` en **mayúsculas** (`^[A-Z]{2}$`) en paridad bitónica con `WORLD_COUNTRIES` (Q-E09). Estados por `visitedCountryCodes()` (viajes `status === "done"`, ALG-E08): **visitado** ⇒ relleno resaltado (`MAP_GEOJSON_STYLE_VISITED`) y clic ⇒ `openCountryDialog(code)` (experiencesView.js:2052, mayúsculas ya); **no visitado** ⇒ relleno tenue (`MAP_GEOJSON_STYLE_UNVISITED`) y clic ⇒ popup ligero de Leaflet con el nombre en español (`getCountry(code).nameEs`) que **no** abre `#experiences-country-dialog`; los handlers de clic resuelven la rama visitado/no visitado **en el momento del clic** contra el último `visited` entregado por `mount()`/`render()` (referencia mutable en el controlador, no una instantánea del montaje). Re-render de datos ⇒ `setStyle` sobre la capa existente sin recrear el mapa ni resetear la vista; sin `window.L` ⇒ la capa no se crea (degradación REQ-E16) | must |
| REQ-E19 | Marcadores de ciudades visitadas: uno por ciudad distinta de viajes `status === "done"` con `travelData.lat`/`lon` finitos en rango (ALG-E01 ya normaliza), dedupe por clave local `markerCityKey` (NFD/minúsculas/escolapsadas) + `countryCode` conservando la primera ocurrencia (ALG-E13; mismo criterio que el `normalizeText` privado de `experiencesState.js:135`, **reimplementado localmente**); `L.marker([lat, lon])` con tooltip `bindTooltip(city)` y clic ⇒ `openCountryDialog(countryCode)`; viajes sin coordenadas, fuera de rango o `wishlist` no generan marcador; los marcadores viven en una `L.layerGroup` que se limpia y reconstruye en cada `render()` sin recrear el mapa | must |
| REQ-E20 | Tests automatizados en `tests/experiences/*.test.mjs` ejecutables con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`: el controlador se prueba con un **doble observable de `window.L`** (`L.map`/`L.tileLayer`/`L.geoJSON`/`L.marker`/`L.layerGroup`/`L.control` con spies de `setStyle`/`bindTooltip`/`invalidateSize`/`remove`), `collectCityMarkers` puro sin DOM, degradación con `window.L === undefined`, aserciones actualizadas del atlas (AC-E08 MODIFIED) y bloques de vista sustituidos (AC-E21/AC-E22 → AC-E27); batería en verde y sin diffs en `js/vinyls/`, `js/movies/`, `js/series/`, `js/games/`, `js/books/`, `js/wishlist/`, `firestore.rules` ni `firestore.indexes.json` (AC-E30) | must |

## 3. Requisitos MODIFIED

| ID | Redacción modificada |
|---|---|
| REQ-E06 | La cláusula de mapa pasa de «mapa mundial SVG interactivo … paths empaquetados en `worldCountriesData.js`» a: **mapa mundial real con Leaflet + teselas OpenStreetMap + capa GeoJSON** (`worldCountriesGeoJson.js`) con selección por `iso_a2` (REQ-E16…REQ-E19); `WORLD_MAP_PATHS` deja de consumirse en la vista. **Inalterados:** cuadrícula de banderas con búsqueda y filtro «Todos / Visitados / Pendientes», estados grises/color de ALG-E08 y el modal de detalle de país |
| REQ-E13 | Sustituido por REQ-E17: la navegación (rueda, arrastre, pinch, límites y controles) la proporciona Leaflet con `minZoom: 2`, `maxZoom: 12`, `maxBounds` y `maxBoundsViscosity: 1.0`; se **eliminan** los listeners propios de rueda/punteros (`wheel` `{ passive: false }`, `setPointerCapture`, umbral `MAP_DRAG_THRESHOLD_PX`, pinch manual), los controles `#experiences-map-zoom-in`/`-out`/`-reset` y la supresión de clic tras arrastre (`suppressNextMapClick`) |
| REQ-E15 | Redactado a: batería de `tests/experiences/*.test.mjs` ejecutable con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"` que verifica el controlador Leaflet con doble de `window.L` (opciones exactas, `invalidateSize`, `map.remove`, capa GeoJSON, marcadores, degradación), la paridad GeoJSON ↔ `WORLD_COUNTRIES` y el orden de fechas del modal de viaje (AC-E23, intacto); sin diffs en las demás bibliotecas ni en `firestore.*`; `index.html` **sí** tiene diff (etiquetas CDN de REQ-E16) |
| UI-E06 | `#experiences-map` es el contenedor de Leaflet (sin `<svg id="experiences-map-svg">` en `index.html`); la vista no inyecta `<path data-country>`: la capa la construye el controlador desde el GeoJSON. Pestañas, `role="tablist"`/`aria-selected` y `activateTab` intactos (más `invalidateSize()` en `key === "map"`) |
| UI-E11 | Sustituido por UI-E13: los controles `#experiences-map-zoom-in`/`-out`/`-reset` y las clases `.experiences-map--panning`/`.experiences-map__controls` se **eliminan** (DOM creado por la vista, CSS y tests); el zoom lo aporta el control nativo de Leaflet localizado («Acercar»/«Alejar», `+`/`−`, `position: "topright"`, `type` gestionado por Leaflet). Se conserva el principio «re-render nunca resetea la vista» (REQ-E17) |
| ALG-E08 | La parte de mapa se redacta así: el estado visitado/no visitado se aplica a la capa GeoJSON con `MAP_GEOJSON_STYLE_VISITED`/`MAP_GEOJSON_STYLE_UNVISITED` (ALG-E12) y los clics enlazan `openCountryDialog`; desaparecen la clase `.is-visited` y `aria-disabled` sobre los `<path>` SVG. **Invariantes intactos:** `getVisitedCountryCodes` (códigos de viajes `done` en mayúsculas, dedupe) y `deriveCountrySummaries` (recuento, ciudades, días, gasto) |
| ALG-E11 | Sustituido por ALG-E12: la matemática pura de viewport (`MapTransform`, `clampMapScale`, `zoomAtPoint`, `panBy`, `clampMapTranslation`, `initialMapTransform`, constantes `MAP_ZOOM_*`/`MAP_WHEEL_FACTOR`/`MAP_DRAG_THRESHOLD_PX`) se **elimina** de `mapViewport.js` junto con sus tests; el módulo pasa a ser el controlador Leaflet (D-E13) |
| AC-E08 | Las aserciones del atlas cambian de fuente: paridad `WORLD_COUNTRIES` ↔ `WORLD_COUNTRIES_GEO_JSON` (`iso_a2` mayúsculas, geometrías `Polygon`/`MultiPolygon` en WGS84) en lugar de ↔ `WORLD_MAP_PATHS` (`d` empezando por «M»); las regex de fuente `Object.keys(WORLD_MAP_PATHS)`, `isVisited ? ["is-visited"]` y `path.setAttribute("aria-disabled", "true")` se sustituyen por las del nuevo render (import de `worldCountriesGeoJson.js`, `MAP_GEOJSON_STYLE_*`/`setStyle`, `collectCityMarkers`, clics → `openCountryDialog`); el `aria-disabled` de banderas se extrae de `createFlagEntry`. **Intactas byte a byte:** todas las aserciones de la cuadrícula de banderas (`FLAG_VISITED_CLASS`/`FLAG_UNVISITED_CLASS`, escala de grises/color) y AC-E09/AC-E10/AC-E11 |
| AC-E20, AC-E21, AC-E22, AC-E24, AC-E25 | **Sin vigencia (AC-E23 NO se modifica: sigue intacto):** la rueda anclada, el umbral de arrastre, los controles propios y el pinch propio quedan sustituidos por el comportamiento nativo de Leaflet verificado con el doble de `window.L` (AC-E27, AC-E28, AC-E29) y por verificación manual del render real (waiver Q-E07). AC-E24 se redacta como AC-E30 (con `index.html` con diff esperado) |
| NFR-E02 | Se conserva «listeners de la vista con `on()` y liberados por `unmountExperiences`»; el reset de `mapTransform`/`mapDragging`/`mapPinch`/`mapPointers`/`suppressNextMapClick`/`mapViewportBound`/`mapControlsBound` se sustituye por `map.remove()` + controlador desmontado (REQ-E17); el resto de su redacción (UTF-8 sin BOM, sin dependencias, identificadores en inglés) se mantiene |
| Q-E04 | La aserción de fuente `isVisited ? ["is-visited"]` de `renderWorldMap` (`experiencesAtlas.test.mjs:162`) **desaparece con el render SVG**: se sustituye por las aserciones de fuente del controlador (Q-E08). Su espíritu se mantiene como Q-E10 sobre la cuadrícula de banderas |
| Q-E05 | Sin vigencia: no hay `wheel` `{ passive: false }`, ni `setPointerCapture`, ni controles creados una vez por montaje (ya no existen). Lo equivalente nuevo: init idempotente de `L.map` y `invalidateSize()` en `activateTab("map")` (Q-E08) |
| Q-E06 | Sustituido por Q-E07: waiver nuevo — el arnés no implementa DOM real de Leaflet; la geometría/zoom/arrastre reales se cubren con el doble de `window.L` + verificación manual anotada en `tasks.md` |
| D-E12 | Deja de ser vigente: `index.html` **sí** se toca en este cambio (etiquetas CDN con SRI de REQ-E16 y retirada del `<svg id="experiences-map-svg">`); el esqueleto UI-E01 y el resto del HTML siguen intactos |
| D-E13 | Redactado: `mapViewport.js` deja de ser un módulo puro sin DOM y pasa a controlador Leaflet (D-E13 nuevo); la testabilidad se conserva inyectando/duplicando `window.L` (Q-E07) |
| D-E14 | Sin vigencia: no hay transformación CSS ni `viewBox` que manipular; Leaflet gestiona sus paneles. Los estilos de la capa viajan en las constantes `MAP_GEOJSON_STYLE_*` |
| D-E15 | Sin vigencia: el pinch lo gestiona Leaflet de forma nativa sobre `#experiences-map`; no se mantiene código de punteros propio |

## 4. Contratos TypeScript

### 4.1 `js/experiences/mapViewport.js` (refactorizado: controlador Leaflet)

```ts
// Se eliminan: MapTransform, MAP_ZOOM_MIN/MAX, MAP_DRAG_THRESHOLD_PX,
// MAP_WHEEL_FACTOR, initialMapTransform, clampMapScale, zoomAtPoint,
// panBy, clampMapTranslation (ALG-E11 sustituido).

export const MAP_INIT_OPTIONS: {
  maxBounds: [[-85, -180], [85, 180]];
  maxBoundsViscosity: 1.0;
  minZoom: 2;
  maxZoom: 12;
  worldCopyJump: false;
  zoomControl: false;             // el control se añade aparte, en español
};
export const MAP_INITIAL_VIEW: { center: [20, 0]; zoom: 2 };  // map.setView(...) solo en mount()
export const MAP_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const MAP_TILE_ATTRIBUTION = "© OpenStreetMap contributors";
export const MAP_FALLBACK_MESSAGE = "El mapa no está disponible en este momento";

// Estilos de la capa: valores espejo de los tokens CSS actuales, fijados
// (D-E16): fillColor = --accent de app.css, stroke = --experiences-map-stroke,
// muted = --experiences-map-fill-muted. Las pruebas asertan igualdad con
// estas constantes, no con los tokens (que se retiran del CSS).
export const MAP_GEOJSON_STYLE_VISITED: {
  fillColor: "#8ab4f8"; fillOpacity: 0.9; color: "#f2efe9"; weight: 1; fillRule: "evenodd";
};
export const MAP_GEOJSON_STYLE_UNVISITED: {
  fillColor: "#201c16"; fillOpacity: 0.85; color: "#756d61"; weight: 0.5; fillRule: "evenodd";
};

export interface CityMarker {
  lat: number; lon: number; city: string; countryCode: string;
}

export function isLeafletAvailable(): boolean;
  // typeof window !== "undefined" && window.L !== undefined && typeof window.L.map === "function"

export function collectCityMarkers(experiences: readonly Experience[]): CityMarker[];
  // ALG-E13, puro: solo status === "done", countryCode ISO-2 no nulo,
  // travelData.lat/lon finitos en rango; dedupe por clave local (ver ALG-E13)

export interface MapController {
  mount(visited: ReadonlySet<string>, markers: readonly CityMarker[]): boolean;
                                   // false si !isLeafletAvailable(); idempotente;
                                   // recibe los datos iniciales (setView + capa + marcadores)
  render(visited: ReadonlySet<string>, markers: readonly CityMarker[]): void;
                                   // setStyle por feature + rebuild de la layerGroup;
                                   // no-op si no está montado; nunca L.map ni setView
  invalidateSize(): void;          // guard: solo si montado
  destroy(): void;                 // map.remove(); refs a null; idempotente
  isMounted(): boolean;
}

export function createMapController(opts: {
  container: HTMLElement;          // #experiences-map
  onCountryClick: (code: string) => void;   // la vista pasa openCountryDialog
  onCityClick: (code: string) => void;
}): MapController;
```

### 4.2 `js/experiences/worldCountriesGeoJson.js` (nuevo, datos puros)

```ts
export interface WorldCountryFeature {
  type: "Feature";
  properties: { iso_a2: string };  // MAYÚSCULAS, /^[A-Z]{2}$/, paridad con WORLD_COUNTRIES
  geometry:
    | { type: "Polygon"; coordinates: number[][][] }        // anillos [lon, lat]
    | { type: "MultiPolygon"; coordinates: number[][][][] };
}
export interface WorldCountryFeatureCollection {
  type: "FeatureCollection";
  features: WorldCountryFeature[]; // exactamente WORLD_COUNTRY_COUNT entradas
}
export const WORLD_COUNTRIES_GEO_JSON: WorldCountryFeatureCollection;
// WGS84 (EPSG:4326), lon ∈ [-180, 180], lat ∈ [-90, 90], alineado con
// las teselas OSM; sin imports de red; microterritorios con polígono
// mínimo (precedente T-E02); UTF-8 sin BOM.
```

### 4.3 Cambios de wiring en `js/experiences/experiencesView.js` (firma)

```ts
// Import nuevo:
//   import { createMapController, collectCityMarkers,
//            MAP_FALLBACK_MESSAGE } from "./mapViewport.js";
//   import { WORLD_COUNTRIES_GEO_JSON } from "./worldCountriesGeoJson.js";
// Import eliminado: WORLD_MAP_PATHS (REQ-E06 MODIFIED)

// Estado del módulo: se eliminan mapPaths, mapTransform, mapDragging,
// mapPinch, mapPointers, suppressNextMapClick, mapViewportBound,
// mapControlsBound; se añade:
//   let mapController: MapController | null = null;

// activateTab(key): tras setVisible ⇒ renderMapTab() siempre; si
//   key === "map" ⇒ ensureMapMounted(); invalidateMapSize(). Orden
//   único en el arranque: renderMapTab() → ensureMapMounted() →
//   invalidateMapSize(); como mount() recibe los datos iniciales,
//   no hay una 2ª llamada a render() al montar (Q-E08)
// ensureMapMounted(): si mapController === null y isLeafletAvailable() ⇒
//   createMapController(...) + mount(visitedCountryCodes(),
//   collectCityMarkers(experiences)) — mount() recibe ya los datos iniciales
//   (REQ-E17/ALG-E12); si no hay window.L ⇒ <p role="status"> con
//   MAP_FALLBACK_MESSAGE dentro de #experiences-map, sin excepción.
// renderMapTab(): atlas + stats siempre; si el controlador está montado ⇒
//   mapController.render(visitedCountryCodes(), collectCityMarkers(experiences))
//   (nunca monta ni llama a L.map: el montaje es responsabilidad exclusiva
//   de ensureMapMounted() desde activateTab("map"))
// setupMapTab(): se eliminan los handlers de click/keydown sobre els.mapSvg;
//   los clics de país/ciudad llegan por los callbacks de createMapController
// unmountExperiences(): mapController?.destroy(); mapController = null;
// openCountryDialog(code) (línea 2052) queda intacta: la llaman los callbacks
```

## 5. Algoritmos

| ID | Función | Especificación |
|---|---|---|
| ALG-E12 | `mapViewport.js` (controlador) | `isLeafletAvailable()` = `typeof window !== "undefined" && window.L !== undefined && typeof window.L.map === "function"`. `mount(visited, markers)`: si no disponible ⇒ `false` sin excepción (la vista muestra `MAP_FALLBACK_MESSAGE`); si ya montado ⇒ no-op (no acepta datos nuevos, usar `render`); si no ⇒ `L.map(container, MAP_INIT_OPTIONS)` + **`map.setView(MAP_INITIAL_VIEW.center, MAP_INITIAL_VIEW.zoom)`** (sin esto no se pintan teselas; único punto del módulo donde hay `setView`) + `L.tileLayer(MAP_TILE_URL, { maxZoom: 12, attribution: MAP_TILE_ATTRIBUTION }).addTo(map)` + `L.control.zoom({ position: "topright", zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(map)` + `L.geoJSON(WORLD_COUNTRIES_GEO_JSON, { style })` con `style(feature)` = `MAP_GEOJSON_STYLE_VISITED` si `feature.properties.iso_a2 ∈ visited` si no `MAP_GEOJSON_STYLE_UNVISITED`, y markers en `L.layerGroup`. El controlador guarda `currentVisited`/`currentMarkers` (referencia mutable) en `mount()` y `render()`; **cada layer registra `click` que resuelve en el momento**: `currentVisited.has(iso_a2)` ⇒ `onCountryClick(iso_a2)` si no ⇒ `layer.bindPopup(getCountry(iso_a2)?.nameEs ?? iso_a2).openPopup()` (popup ligero, no abre el modal) — así el clic nunca queda congelado al estado inicial. `render(visited, markers)`: no montado ⇒ no-op; si no ⇒ actualiza `currentVisited`/`currentMarkers`, `setStyle` por feature con el mismo criterio `style` (sin `L.map` ni `setView`) y `layerGroup.clearLayers()` + `L.marker([lat, lon]).bindTooltip(city).on("click", () => onCityClick(countryCode))` por marcador. `invalidateSize()`: montado ⇒ `map.invalidateSize()`; si no ⇒ no-op. `destroy()`: montado ⇒ `map.remove()` + refs `null` + `currentVisited` vacío; idempotente |
| ALG-E13 | `collectCityMarkers(items)` (puro) | Recorre `items`; filtro: `travelData !== null`, `status === "done"`, `countryCode` **no nulo** y `^[A-Z]{2}$` (ALG-E01 ya lo normaliza a ISO-2 o `null`; los `null` se excluyen para no crear marcadores sin país destino), `lat`/`lon` `Number.isFinite` y en `[-90, 90]`/`[-180, 180]` (ya normalizados por ALG-E01); clave de dedupe **local al módulo** `markerCityKey(city)` = `String(city).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-ES").replace(/\s+/g, " ").trim() + "|" + countryCode` (mismo criterio de normalización que `normalizeText` de `experiencesState.js:135`, **reimplementado localmente** porque es privado: `mapViewport.js` no importa de ese módulo); primera ocurrencia gana, orden estable de entrada; devuelve `{ lat, lon, city, countryCode }` con `city` y `countryCode` tal cual. Sin DOM, sin red, sin `L` |

## 6. UI

| ID | Especificación |
|---|---|
| UI-E13 | `#experiences-map` (`index.html:3093`, `role="group"`, `aria-label="Mapa de países visitados"` intactos) deja de envolver `<svg id="experiences-map-svg">` (retirado junto con el comentario UI-E06 de `index.html:3090`) y pasa a alojar el contenedor de Leaflet con **altura explícita** en `css/experiences.css` (`height: 60vh; min-height: 320px;` sobre `.experiences-map`/`.leaflet-container`, sustituyendo el `height: auto; max-height: 60vh` del `.experiences-map__svg`); control de zoom nativo de Leaflet en `position: "topright"` con títulos «Acercar»/«Alejar» y textos «+»/«−`; atribución `© OpenStreetMap contributors` visible (esquina inferior, control por defecto de Leaflet); popups/tooltip de la capa en español; **estado de degradación** (REQ-E16): si `isLeafletAvailable()` es `false`, el contenedor muestra un `<p role="status">` con `MAP_FALLBACK_MESSAGE` («El mapa no está disponible en este momento») y la pestaña sigue mostrando el atlas y las stats. Se **retiran** de la hoja las reglas `.experiences-map__svg*`, `.experiences-map__controls*`, `.experiences-map--panning` y el bloque de desplazamiento/zoom propio (líneas 676-707 y 1105-1175); se **conservan intactas** todas las reglas del atlas `.experiences-flags*`/`.experiences-flag*` (escala de grises/color, UI-E07) |
| UI-E14 | Interacción de la capa y marcadores: país **visitado** ⇒ relleno de acento (`MAP_GEOJSON_STYLE_VISITED`, mismo tono que el `.is-visited` actual) y clic ⇒ `#experiences-country-dialog` vía `openCountryDialog(code)`; país **no visitado** ⇒ relleno tenue (`MAP_GEOJSON_STYLE_UNVISITED`) y clic ⇒ popup ligero de Leaflet con `getCountry(code).nameEs` (solo el nombre, sin botones) que **no** abre el modal; marcador de ciudad ⇒ tooltip con el nombre de la ciudad al pasar el puntero y clic ⇒ `openCountryDialog(countryCode)`. Textos de UI en español; identificadores en inglés; sin tabulación propia en la capa (acceso por teclado al modal: atlas de banderas, waiver Q-E07) |

## 7. Decisiones

| ID | Decisión |
|---|---|
| D-E16 | Leaflet **1.9.4 por CDN con SRI** en `index.html` (script clásico no-module para que `window.L` exista antes de los ESM), sin npm ni build step (REQ-C1/REQ-E12): precedente — ninguna librería JS externa hasta ahora, pero el mapa esquemático propio ya no justifica mantener pan/zoom casero. Estilos de la capa **fijados** en constantes (valores espejo de la hoja actual): `MAP_GEOJSON_STYLE_VISITED = { fillColor: "#8ab4f8" (= --accent de app.css:18), fillOpacity: 0.9, color: "#f2efe9", weight: 1, fillRule: "evenodd" }` y `MAP_GEOJSON_STYLE_UNVISITED = { fillColor: "#201c16" (= --experiences-map-fill-muted), fillOpacity: 0.85, color: "#756d61" (= --experiences-map-stroke), weight: 0.5, fillRule: "evenodd" }`; los tokens `--experiences-map-fill`, `--experiences-map-fill-muted` y `--experiences-map-stroke` quedan sin uso y **se retiran** de `css/experiences.css` (tarea OSM-T04); `--accent` sigue vivo porque lo usan otros componentes |
| D-E17 | `mapViewport.js` se **refactoriza en el mismo fichero** a controlador Leaflet (mismo nombre, un único módulo del mapa, imports de la vista sin renombrar); sus exports de matemática pura se eliminan junto con `tests/experiences/mapViewport.test.mjs` (que se reescribe con doble de `window.L`) |
| D-E18 | La capa GeoJSON es **datos puros empaquetados** en `worldCountriesGeoJson.js` (patrón `worldCountriesData.js`, sin red ni build) cuya **fuente única y fijada** es la **conversión determinista de `WORLD_MAP_PATHS`** (viewBox equirectangular 1000×500 ⇒ `lon = x·0.36 − 180`, `lat = 90 − y·0.36`, conversión exacta de cada vértice del path `d`): no se usa ningún dataset externo (evita elegir dataset/versión y garantiza por construcción la paridad de códigos de Q-E09 y la misma alineación que el mapa previo). Criterio medible por vértice (tarea OSM-T01): anillo cerrado (primera posición = última), ≥ 4 posiciones, `lon ∈ [-180, 180]`, `lat ∈ [-90, 90]`; los paths que no sean cerrados (aperturas/esquemas) se completan cerrando el anillo. Alineación visual con las teselas: verificación manual (waiver Q-E07/AC-E31) |
| D-E19 | `worldCountriesData.js` permanece **byte-idéntico**: `WORLD_COUNTRIES`/`flagUrl`/`getCountry`/`WORLD_COUNTRY_COUNT` siguen alimentando atlas, resúmenes y stats; `WORLD_MAP_PATHS` queda exportado pero **sin consumidores en la vista** (deprecado, retirada futura opcional) para no romper el contrato 4.5 ni a otros consumidores |

## 8. Criterios de aceptación (Given-When-Then)

| ID | Criterio |
|---|---|
| AC-E26 | **Given** `index.html` tras implementar, **when** se inspeccionan las etiquetas, **then** existen `<link>` de `leaflet.css` y `<script>` de `leaflet.js` de la versión fijada `1.9.4` con `integrity` sha384 no vacío y `crossorigin="anonymous"`, el script clásico precede a `js/app.js` y `window.L` está definido al ejecutar los módulos; **given** `window.L === undefined` (CDN bloqueado), **when** se monta la vista y se abre «Mapa y Países», **then** no se lanza ninguna excepción, `#experiences-map` muestra «El mapa no está disponible en este momento», y el atlas de banderas y las estadísticas siguen operativos (abrir el modal desde una bandera visitada funciona) — verificable con `node --test` usando el doble de `window.L` |
| AC-E27 | **Given** el doble de `window.L` con `L.map`/`setView`/`L.control`/`invalidateSize` espiables, **when** se activa la pestaña «Mapa y Países» la primera vez, **then** `L.map` se invoca **exactamente una vez** sobre `#experiences-map` con `maxBounds: [[-85, -180], [85, 180]]`, `maxBoundsViscosity: 1.0`, `minZoom: 2`, `maxZoom: 12`, `worldCopyJump: false` y seguido de `setView([20, 0], 2)` (única llamada a `setView` de todo el módulo), se añade `L.tileLayer` con `MAP_TILE_URL` y atribución OSM, y `map.invalidateSize()` se llama **después** de que el panel sea visible (≥ 1 vez); **when** se vuelve a llamar `activateTab("map")` o `render()`, **then** `L.map` y `setView` no se invocan otra vez y la vista no se resetea; **when** se ejecuta `unmountExperiences`, **then** se llama `map.remove()` y un montaje posterior crea un mapa nuevo (cero estado residual) |
| AC-E28 | **Given** viajes `done` en Francia (×2) y Japón (×1) e Italia/Alemania `wishlist`, **when** se renderiza la capa GeoJSON, **then** las features con `iso_a2` `FR`/`JP` reciben `MAP_GEOJSON_STYLE_VISITED` y su `click` invoca `openCountryDialog("FR")`/`openCountryDialog("JP")`, mientras `IT`/`DE` reciben `MAP_GEOJSON_STYLE_UNVISITED` y su clic abre un popup ligero con «Italia»/«Alemania» **sin** abrir `#experiences-country-dialog`; todos los `iso_a2` son mayúsculas `^[A-Z]{2}$` en paridad bidireccional con `WORLD_COUNTRIES`; **when** cambia el estado de un país y se llama `render()`, **then** cambian los estilos vía `setStyle` sin invocar `L.map` de nuevo; **given** un país cuyo estado cambió de visitado a no visitado (o al revés) tras el montaje, **when** se hace clic en su feature, **then** el handler resuelve contra el `visited` vigente (último entregado a `render()`, no la instantánea de `mount()`): abre `openCountryDialog` si ahora está visitado y el popup ligero si no — nunca el comportamiento congelado del montaje |
| AC-E29 | **Given** un viaje `done` con `travelData { city: "París", lat: 48.8566, lon: 2.3522, countryCode: "FR" }` y otro `done` en la misma ciudad, **when** se llama `collectCityMarkers` y se renderiza la capa, **then** devuelve **un** marcador en `[48.8566, 2.3522]` (dedupe, ALG-E13), hay `L.marker` con `bindTooltip("París")` y su clic invoca `openCountryDialog("FR")`; **given** un viaje sin `lat`/`lon`, con valores no finitos o fuera de rango, o con `status: "wishlist"`, **then** no genera marcador |
| AC-E30 | **Given** el repo tras implementar, **when** se ejecuta `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`, **then** toda la batería pasa en verde —incluidos el controlador con doble de `window.L` (AC-E27…AC-E29), la degradación (AC-E26), las aserciones actualizadas del atlas (AC-E08 MODIFIED) y el orden de fechas del viaje (AC-E23)—, las aserciones de la cuadrícula de banderas (`flag--visited`/`flag--unvisited`, escala de grises/color) permanecen intactas, y ningún fichero de `js/vinyls/`, `js/movies/`, `js/series/`, `js/games/`, `js/books/`, `js/wishlist/`, `js/app.js`, `firestore.rules` ni `firestore.indexes.json` tiene diff (`worldCountriesData.js` byte-idéntico, D-E19) |
| AC-E31 | *(should)* **Given** la app en un navegador real con red, **when** se abre «Mapa y Países», **then** se ven teselas OSM con atribución, el zoom nativo en español responde a rueda/dedo y respeta `minZoom: 2`/`maxZoom: 12` sin salirse de `maxBounds`, los países visitados aparecen resaltados y al hacer clic se abre `#experiences-country-dialog`, los no visitados muestran su popup en español, los marcadores de ciudades abren el modal de su país y los controles «+»/«−» funcionan; si el CDN se bloquea en DevTools, aparece el aviso de degradación sin errores en consola — verificación manual anotada en `tasks.md` (waiver Q-E07) |

## 9. Calidad y riesgos técnicos

| ID | Especificación |
|---|---|
| NFR-E03 | Ficheros tocados en UTF-8 sin BOM con tildes/enes correctas en toda la UI («Acercar», «El mapa no está disponible en este momento», «© OpenStreetMap contributors»); identificadores y comentarios en inglés; **sin dependencias npm nuevas ni build step** (CDN con SRI, REQ-E16); sin API key; listeners de la vista con `on()` y liberados por `unmountExperiences`; `map.remove()` en unmount (cero estado residual, remontaje limpio); sin tocar `firestore.*` ni las demás bibliotecas; suite `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"` en verde |
| Q-E07 | **Waiver de arnés:** no existe DOM real de Leaflet en Node; el doble de `window.L` debe exponer `map()`/`tileLayer()`/`geoJSON()`/`marker()`/`layerGroup()`/`control.zoom()` con captura de argumentos y spies de `setStyle`/`bindTooltip`/`invalidateSize`/`remove`, de modo que AC-E26…AC-E29 sean observables; lo que el doble no cubre (alineación de teselas, gestos reales, popup nativo) queda para la verificación manual de AC-E31, anotada en `tasks.md`. La accesibilidad por teclado del mapa se declara cubierta por el atlas de banderas (botones que abren el mismo modal) |
| Q-E08 | `invalidateSize()` es obligatorio en `activateTab("map")` **después** de `setVisible(panel, true)` (el panel arranca `hidden`, línea 3089 de `index.html`): sin él Leaflet calcula tamaño 0. Init idempotente: `L.map` solo desde `mount()` con guard `isMounted()`; `render()` jamás llama a `L.map` ni a `setView` |
| Q-E09 | Paridad GeoJSON ↔ catálogo, **criterio medible**: (1) `features.length === WORLD_COUNTRY_COUNT`; (2) `Set(features.map(f => f.properties.iso_a2))` igual por valor a `Set(WORLD_COUNTRIES.map(c => c.code))` (mayúsculas, `^[A-Z]{2}$`, sin huérfanos ni duplicados); (3) cada geometría `Polygon`/`MultiPolygon` satisface el criterio por vértice de D-E18 (anillo cerrado, ≥ 4 posiciones, coordenadas en rango); (4) sin datos externos: la fuente es solo la conversión de D-E18 (la paridad la hereda por construcción de `WORLD_MAP_PATHS`, que ya tiene los 249 códigos con fallback de microterritorios T-E02). Cualquier incumplimiento rompe la aserción del atlas (`experiencesAtlas.test.mjs`) y el cambio está mal enfocado |
| Q-E10 | Fuentes verificables: las regex del atlas sobre `experiencesView.js`/`mapViewport.js` deben apuntar a los identificadores reales del nuevo render (`WORLD_COUNTRIES_GEO_JSON`, `MAP_GEOJSON_STYLE_VISITED`, `collectCityMarkers`, `openCountryDialog`); las aserciones de `createFlagEntry` (`experiences-flag`, `flag--visited`/`flag--unvisited`) permanecen **byte idénticas** — si la cuadrícula de banderas cambia de clases, el cambio está mal enfocado (espíritu del Q-E04 original) |
