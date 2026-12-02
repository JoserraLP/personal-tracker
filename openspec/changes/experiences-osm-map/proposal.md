# Cambio «experiences-osm-map»

Delta sobre los cambios «experiences» (REQ-E01…REQ-E12) y «experiences-map-pan-zoom»
(REQ-E13…REQ-E15, ya aplicado). Idioma: español (`es-ES`), UTF-8 sin BOM;
código e identificadores en inglés.

## 1. Por qué

1. **Mapa esquemático.** «Mapa y Países» (`#experiences-map` →
   `#experiences-map-svg`, `viewBox="0 0 1000 500"`) dibuja fronteras
   simplificadas propias (`WORLD_MAP_PATHS`) sin teselas reales: carente de
   contexto geográfico (costas, relieve, ciudades) y con proyección
   equirectangular tosca que deforma zonas altas.
2. **Navegación casera frágil.** El pan/zoom propio de
   «experiences-map-pan-zoom» (rueda, punteros, pinch, clamps en
   `mapViewport.js`, ~500 líneas en la vista) reimplementa lo que Leaflet
   trae probado y accesible: zoom con límites, arrastre, pinch nativo,
   controles con `aria-label` y `invalidateSize()`. Mantenerlo duplica
   superficie de bugs y tests de matemática que no verifican el render real.
3. **Sin ciudades en el mapa.** `travelData.lat/lon` ya se guarda y
   normaliza (ALG-E01) pero nunca se muestra: los marcadores de ciudades
   visitadas dan valor inmediato al dato existente.

Leaflet.js + teselas OpenStreetMap (CDN con SRI, sin build step ni API key)
resuelve los tres con una dependencia externa única y degradación segura.

## 2. Qué cambia

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-E16` (CDN Leaflet + SRI + degradación), `REQ-E17` (`L.map` + teselas + `invalidateSize`), `REQ-E18` (capa GeoJSON de fronteras), `REQ-E19` (marcadores de ciudades), `REQ-E20` (tests con mock de `window.L`), `UI-E13`, `UI-E14`, `ALG-E12`, `ALG-E13`, `D-E16`…`D-E19`, `NFR-E03`, `Q-E07`…`Q-E10`, `AC-E26`…`AC-E31` |
| MODIFIED | `REQ-E06` (mapa SVG → Leaflet+GeoJSON), `REQ-E13` y `REQ-E15` (pan/zoom propio y sus tests → Leaflet), `UI-E06`, `UI-E11`, `ALG-E08` (clase `.is-visited` del `<path>` → estilo de la capa), `ALG-E11` (matemática del viewport → controlador Leaflet), `AC-E08`, `AC-E20`, `AC-E21`, `AC-E22`, `AC-E24`, `AC-E25` (AC-E23 intacto), `NFR-E02`, `Q-E04`…`Q-E06`, `D-E12`…`D-E15` |
| REMOVED | Ninguno (el render SVG y la matemática de viewport se **sustituyen**, no se eliminan requisitos funcionales: selección de país, atlas y stats quedan cubiertos por las versiones MODIFIED) |

**Intactos:** la cuadrícula inferior de banderas (`#experiences-flags`,
`.flag--visited`/`.flag--unvisited` en escala de grises/color, UI-E07),
el modal `#experiences-country-dialog`, `#experiences-stats`, la búsqueda
y el filtro «Todos / Visitados / Pendientes».

## 3. Impacto por fichero

```text
index.html                          # MOD: CDN Leaflet.js + CSS con SRI; #experiences-map deja de envolver <svg>
js/experiences/mapViewport.js       # MOD: de matemática pura a controlador Leaflet (init/render/invalidate/destroy)
js/experiences/worldCountriesGeoJson.js  # NUEVO: FeatureCollection con properties.iso_a2 en mayúsculas
js/experiences/experiencesView.js   # MOD: wiring del controlador, clics → openCountryDialog(code), activateTab → invalidateSize
css/experiences.css                 # MOD: alturas del contenedor Leaflet, estilos de capa/tooltip; se retiran reglas del <svg> y de los controles propios
tests/experiences/experiencesAtlas.test.mjs  # MOD: WORLD_MAP_PATHS / clases SVG → GeoJSON + controlador (banderas intactas)
tests/experiences/mapViewport.test.mjs       # MOD: matemática pura → controlador con window.L mockeado
tests/experiences/experiencesView.test.mjs   # MOD: bloques AC-E21/AC-E22 (controles propios) → init/invalidateSize/degradación
```

**Sin tocar:** `worldCountriesData.js` (salvo decisión D-E19 abajo),
`experiencesState.js`, `experiencesRepository.js`, `experiencesApiClient.js`,
`firestore.rules`, `firestore.indexes.json`, `js/app.js` y las secciones
wishlist/vinyls/movies/series/games/books.

## 4. Compatibilidad con `worldCountriesData.js`

- `WORLD_COUNTRIES`, `WORLD_COUNTRY_COUNT`, `getCountry` y `flagUrl` siguen
  siendo la fuente del atlas de banderas, de `deriveCountrySummaries` y del
  % de mundo de las stats: **byte a byte intactos** (REQ-E12, contrato 4.5).
- `WORLD_MAP_PATHS` deja de consumirse en la vista (REQ-E06 MODIFIED). Se
  **mantiene exportado** por compatibilidad con el contrato 4.5 existente y
  como fallback documentado (D-E19); los tests del atlas pasan a importar
  `worldCountriesGeoJson.js`. Retirarlo es una tarea futura opcional.
- **Paridad de códigos (Q-E09):** el conjunto de `properties.iso_a2` del
  GeoJSON debe ser exactamente igual al de `WORLD_COUNTRIES` (ISO-2 en
  mayúsculas, `^[A-Z]{2}$`), misma aserción bitónica que hoy une
  `WORLD_MAP_PATHS` y `WORLD_COUNTRIES` en `experiencesAtlas.test.mjs:205`.
  **Fuente única del GeoJSON (D-E18):** conversión determinista de
  `WORLD_MAP_PATHS` (viewBox 1000×500 ⇒ `lon = x·0.36 − 180`,
  `lat = 90 − y·0.36`), sin datasets externos: la paridad se hereda por
  construcción y los microterritorios ya incluidos en ese catálogo quedan
  cubiertos (sin build step, sin red).
- Nombres en español de los popups no visitados: se resuelven con
  `getCountry(code).nameEs`; el GeoJSON solo aporta geometría + `iso_a2`.

## 5. Riesgos conocidos

- **SRI (Q-E07):** hash de `leaflet@1.9.4` verificado contra el CDN en la
  tarea de implementación (nunca de memoria); versión fijada sin rangos.
  CDN caído o bloqueado ⇒ degradación segura REQ-E16/AC-E26.
- **Paridad GeoJSON ↔ `WORLD_COUNTRIES` (Q-E09):** al derivarse de
  `WORLD_MAP_PATHS` (D-E18) la paridad es por construcción; el test aserta
  las 4 condiciones medibles de Q-E09 (nº de features, conjunto de códigos,
  criterio por vértice, fuente única). Riesgo residual: conversión de paths
  abiertos (se cierran el anillo) y alineación visual con las teselas
  (verificación manual, waiver Q-E07).
- **Teselas OSM (Q-E10):** uso interactivo ligero conforme a la política de
  OpenStreetMap; atribución `© OpenStreetMap contributors` visible
  (obligatoria). Riesgo de disponibilidad/cuota ⇒ degradación segura.
- **`invalidateSize()` (Q-E08):** el panel arranca `hidden`; sin llamarlo al
  activar la pestaña el mapa calcula tamaño 0. Se llama en `activateTab("map")`
  tras hacer visible el panel (también en la primera activación, después de
  `ensureMapMounted()`).
- **Tamaño del GeoJSON empaquetado** en un `.js` sin build (mismo patrón
  que `WORLD_MAP_PATHS`): geometrías simplificadas, no datasets crudos.
- **Accesibilidad del mapa:** la capa Leaflet no expone tabulación propia;
  el modal de país sigue siendo accesible 100 % por el atlas de banderas
  (botones). Waiver declarado en `Q-E07`.
- **Arnés de tests sin DOM real de Leaflet:** el controlador se prueba con
  un doble de `window.L` observable; el render visual real es verificación
  manual (waiver Q-E07 anotado en `tasks.md`).

## 6. Siguiente paso (compuerta humana)

Aprobado este delta, el **orquestador** crea issues por tarea sobre
`tasks.md` (9 micro-tareas `OSM-T01`…`OSM-T09`, un propietario por fichero) y lanza
`dev-frontend`/`qa-engineer`. Verificación de cierre: `node --test
--experimental-test-module-mocks "tests/experiences/*.test.mjs"` en verde
(`AC-E30`) y auditoría final `code-reviewer` (`OSM-T07`).
