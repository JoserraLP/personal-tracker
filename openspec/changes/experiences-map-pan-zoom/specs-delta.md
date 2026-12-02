# specs-delta — Cambio «experiences-map-pan-zoom»

Delta sobre el cambio «experiences» (`openspec/changes/experiences/`).
Idioma del documento: español (`es-ES`), UTF-8 sin BOM; código,
identificadores, campos y valores internos en inglés.

## 1. Formato del cambio

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-E13`, `REQ-E14`, `REQ-E15` |
| MODIFIED | Ninguno |
| REMOVED | Ninguno |

## 2. Requisitos ADDED

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-E13 | Mapa mundial interactivo con navegación tipo Google Maps sobre el contenedor `#experiences-map` (que envuelve a `#experiences-map-svg`, `viewBox="0 0 1000 500"`): **(a)** zoom con `wheel` centrado en la posición del cursor, factor por muesca `MAP_WHEEL_FACTOR = 1.2`, escala acotada `MAP_ZOOM_MIN = 1` … `MAP_ZOOM_MAX = 8` y `preventDefault()` (con listener `{ passive: false }`) para que el mapa no haga scroll de la página; **(b)** arrastre (pan) con Pointer Events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel` + `setPointerCapture`) que cubre ratón y táctil, con umbral de arrastre `MAP_DRAG_THRESHOLD_PX = 5`: por debajo del umbral es **clic** (abre `#experiences-country-dialog` del país visitado, igual que hoy, AC-E09) y por encima o igual es **pan** (el clic queda suprimido y no abre el modal); **(c)** controles flotantes creados por la vista dentro de `#experiences-map`: botones `#experiences-map-zoom-in` («Acercar», ×1.2), `#experiences-map-zoom-out` («Alejar», ÷1.2) y `#experiences-map-zoom-reset` («Restablecer vista» → escala `1x`, traslación `(0, 0)`) con `aria-label` en español y tipo `type="button"`; **(d)** pinch-to-zoom táctil básico con dos punteros activos (escala por el ratio de distancias, anclada al punto medio); **(e)** el zoom y el pan se limitan con `clampMapTranslation` para que el mapa escalado nunca quede fuera del contenedor | must |
| REQ-E14 | Orden cronológico en el modal de Viaje (`modalType === "travel"` de `#experience-dialog`): en el DOM del contenedor `#experience-fields`, el campo `#experience-start-date` («Fecha de inicio», `startDate`) debe aparecer **antes** que `#experience-end-date` («Fecha de fin», `endDate`) y ser adyacente a él, con el aviso `#experience-days-count` inmediatamente después de `#experience-end-date`; los formularios `concert` y `general` no cambian (siguen sin `#experience-end-date`); el cálculo en vivo de `daysCount` (ALG-E01) y todas las validaciones existentes (`endDate < startDate` ⇒ aviso en español, etc.) se conservan sin cambios | must |
| REQ-E15 | Tests automatizados actualizados en `tests/experiences/*.test.mjs`, ejecutables con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`: matemáticas puras de `mapViewport.js` (clamp de escala, zoom anclado al cursor, clamp de traslación), presencia/etiquetas de los controles del mapa, supresión de clic tras arrastre (si el arnés soporta eventos de puntero sintéticos) y orden de fechas del modal de viaje (`compareDocumentPosition`); toda la batería en verde y sin diffs en `js/vinyls/`, `js/movies/`, `js/series/`, `js/games/`, `js/books/`, `js/wishlist/` ni `index.html` | must |

## 3. Contratos TypeScript

### 3.1 `js/experiences/mapViewport.js` (nuevo, puro, sin DOM)

```ts
export const MAP_ZOOM_MIN = 1;          // escala mínima (vista completa)
export const MAP_ZOOM_MAX = 8;          // escala máxima
export const MAP_DRAG_THRESHOLD_PX = 5; // umbral pan vs clic
export const MAP_WHEEL_FACTOR = 1.2;    // zoom por muesca de rueda / botón

export interface MapTransform {
  scale: number;  // 1..8
  tx: number;     // traslación X en px del contenedor
  ty: number;     // traslación Y en px del contenedor
}

export function initialMapTransform(): MapTransform;                 // { scale: 1, tx: 0, ty: 0 }
export function clampMapScale(scale: number): number;                // acota a [MAP_ZOOM_MIN, MAP_ZOOM_MAX]
export function zoomAtPoint(
  t: MapTransform,
  originX: number, originY: number,  // punto anclado (coordenadas del contenedor)
  factor: number,                    // > 1 acerca, < 1 aleja
  viewportW: number, viewportH: number,
  mapW: number, mapH: number         // tamaño base del mapa a escala 1
): MapTransform;                     // ALG-E11
export function panBy(
  t: MapTransform, dx: number, dy: number,
  viewportW: number, viewportH: number, mapW: number, mapH: number
): MapTransform;                     // traslada y acota (ALG-E11)
export function clampMapTranslation(
  t: MapTransform,
  viewportW: number, viewportH: number, mapW: number, mapH: number
): MapTransform;                     // ALG-E11
```

### 3.2 Cambios en `js/experiences/experiencesView.js` (solo firma de wiring)

```ts
// Estado privado del viewport (módulo, reseteado por unmountExperiences):
// let mapTransform: MapTransform = initialMapTransform();
// let mapDragging: { pointerId: number; startX: number; startY: number;
//                    lastX: number; lastY: number; moved: boolean } | null = null;
// let mapPinch: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;

// Nuevos mensajes de MESSAGES (español):
// mapZoomIn: "Acercar", mapZoomOut: "Alejar", mapZoomReset: "Restablecer vista"

// applyMapTransform(): escribe en #experiences-map-svg el estilo inline
//   transform: translate(tx px, ty px) scale(scale);  transform-origin: 0 0;
// resetMapTransform(): mapTransform = initialMapTransform() + applyMapTransform().
```

No se exporta nada nuevo desde la vista; `mapViewport.js` es el módulo puro
testeable (patrón ALG-E09 con `random` inyectable).

## 4. Algoritmos

| ID | Función | Especificación |
|---|---|---|
| ALG-E11 | `mapViewport.js` (puro) | `clampMapScale(s)` = `Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, s))`, no `NaN` (entrada no finita ⇒ `MAP_ZOOM_MIN`). `zoomAtPoint(t, ox, oy, f, …)`: `s' = clampMapScale(t.scale * f)`; para mantener el punto `(ox, oy)` fijo en pantalla: `tx' = ox - (ox - t.tx) * (s' / t.scale)` (análogo en Y); después `clampMapTranslation`. `clampMapTranslation(t, …)`: con `w' = mapW * t.scale` y `h' = mapH * t.scale`, si `w' >= viewportW` ⇒ `tx ∈ [viewportW - w', 0]`; si `w' < viewportW` ⇒ `tx ∈ [0, viewportW - w']` (el mapa queda siempre solapado con el contenedor); análogo en Y. `panBy(t, dx, dy, …)` = `clampMapTranslation({ scale, tx: t.tx + dx, ty: t.ty + dy }, …)`. `initialMapTransform()` = `{ scale: 1, tx: 0, ty: 0 }` y **siempre** satisface su propio clamp (a escala 1 con `tx = ty = 0` el mapa es visible) |

## 5. UI

| ID | Especificación |
|---|---|
| UI-E11 | Contenedor `#experiences-map`: `position: relative; overflow: hidden; cursor: grab;` y `.experiences-map--panning { cursor: grabbing; }` mientras se arrastra. La vista crea dentro un bloque `.experiences-map__controls` (`position: absolute`) con los 3 botones `#experiences-map-zoom-in` (texto «+», `aria-label="Acercar"`), `#experiences-map-zoom-out` (texto «−», `aria-label="Alejar"`) y `#experiences-map-zoom-reset` (texto «Restablecer vista», `aria-label="Restablecer vista"`), todos `type="button"`, con estilos propios en `css/experiences.css` (sin dependencias). La transformación se aplica por estilo inline sobre `#experiences-map-svg` (`translate(tx, ty) scale(s)`); los `<path data-country>` y sus clases/estados (`.is-visited`, `aria-disabled`) **no cambian** y el render de visitados/no visitados se conserva byte a byte (Q-E04). Los listeners (`wheel` con `{ passive: false }`, `pointerdown/move/up/cancel`, clic y teclado existentes) se registran vía `on()` y se liberan con `unmountExperiences`; al desmontar, `mapTransform` vuelve a `initialMapTransform()`. Los re-render de `renderMapTab()` **no** resetean la vista (la transformación sobrevive a cambios de datos); el teclado existente del mapa (`Enter`/`Espacio` sobre un path visitado) sigue funcionando sin arrastre previo |
| UI-E12 | En `buildExperienceFields` con `modalType === "travel"`, el orden final de `#experience-fields` sitúa el campo «Fecha de inicio» (`#experience-start-date`, `type="date"`, `field: "startDate"`) inmediatamente antes del campo «Fecha de fin» (`#experience-end-date`, `type="date"`, `field: "endDate"`), y el aviso `#experience-days-count` inmediatamente después de la fecha de fin; etiquetas y `for` actuales («Fecha de inicio» / «Fecha de fin») sin cambios; `buildConcertFields` y `buildGeneralFields` intactos (sin `#experience-end-date`) |

## 6. Decisiones

| ID | Decisión |
|---|---|
| D-E12 | Los controles flotantes los **crea la vista** dentro de `#experiences-map` (patrón de los chips de artista y del toggle de ciudad manual): `index.html` no se toca y el esqueleto UI-E01 permanece intacto |
| D-E13 | Las matemáticas de zoom/pan viven en el módulo puro nuevo `js/experiences/mapViewport.js` (sin DOM, sin red): testeable con `node --test` sin arnés de DOM, mismo criterio que las funciones puras de `experiencesState.js` |
| D-E14 | La transformación es **CSS** (`transform` inline sobre `#experiences-map-svg`, `transform-origin: 0 0`, contenedor con `overflow: hidden`), no manipulación de `viewBox` ni de `d` de los paths: el render de países y el test de fuente del atlas (Q-E04) no se ven afectados y `renderWorldMap` solo sigue refrescando clases |
| D-E15 | El pinch táctil básico (REQ-E13.d) se implementa con el mismo estado de punteros del pan (segundo `pointerdown` activo ⇒ modo pinch); es soporte básico, no gestos de inercia ni rotación; `prefers-reduced-motion` no aplica (el zoom/pan es manipulación directa, no animación) |

## 7. Criterios de aceptación (Given-When-Then)

| ID | Criterio |
|---|---|
| AC-E20 | **Given** la pestaña «Mapa y Países» abierta, **when** se mueve la rueda del ratón sobre `#experiences-map`, **then** el mapa escala (muesca hacia arriba ×1.2, hacia abajo ÷1.2) manteniendo fijo el punto bajo el cursor, la escala queda acotada en `[1, 8]` (más rueda no pasa de `8x` ni baja de `1x`), la página **no** hace scroll (`preventDefault`, listener `{ passive: false }`) y los atributos de accesibilidad de los paths (`class` con/sin `.is-visited`, `aria-disabled`, `tabindex`, `aria-label`) son **idénticos antes y después** del zoom (testeable con `node --test`; el render visual queda implícito porque la transformación no toca los paths, D-E14) |
| AC-E21 | **Given** el mapa visible, **when** se pulsa sobre un país visitado y se suelta con desplazamiento `< MAP_DRAG_THRESHOLD_PX` (menos de 5 px), **then** se abre `#experiences-country-dialog` igual que hoy (AC-E09); **when** se arrastra con desplazamiento `>= 5 px` con ratón o dedo (`pointerdown` → `pointermove` → `pointerup`), **then** el mapa se traslada siguiendo el puntero con `cursor: grab`/`grabbing`, la traslación queda acotada (el mapa nunca desaparece del contenedor), y al soltar **no** se abre el modal aunque el puntero acabe sobre un país visitado; **when** se cancela el gesto (`pointercancel`), **then** el arrastre termina limpio sin estado residual. La geometría (umbral incluido, borde `5 px` = pan) se verifica con los tests puros de `mapViewport.js` y la supresión del clic con eventos sintéticos si el arnés lo soporta (waiver `Q-E06`) |
| AC-E22 | **Given** el mapa visible, **when** se inspecciona `#experiences-map`, **then** existen `#experiences-map-zoom-in` («+», `aria-label="Acercar"`), `#experiences-map-zoom-out` («−», `aria-label="Alejar"`) y `#experiences-map-zoom-reset` («Restablecer vista»), todos `type="button"`; **when** se pulsan, **then** «Acercar»/«Alejar» multiplican/dividen la escala por 1.2 (acotada) anclada al centro del contenedor y «Restablecer vista» devuelve exactamente `{ scale: 1, tx: 0, ty: 0 }`; la matemática se verifica con los tests puros de `mapViewport.js` y el efecto en el `style` inline del `<svg>` requiere el stub extendido (waiver `Q-E06`) |
| AC-E23 | **Given** el modal «Nueva experiencia» con categoría `cat_travel`, **when** se inspecciona `#experience-fields`, **then** `#experience-start-date` precede a `#experience-end-date` (`compareDocumentPosition` / orden de hijos) y son adyacentes, con `#experience-days-count` justo después; al fijar fechas `2026-03-10` → `2026-03-15` el aviso muestra «6 días» y `endDate < startDate` sigue avisando en español sin guardar; **given** las categorías `cat_concerts` y `cat_routes`, **then** el formulario no renderiza `#experience-end-date` (igual que hoy, AC-E03) |
| AC-E24 | **Given** el repo tras implementar, **when** se ejecuta `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`, **then** toda la batería pasa en verde (incluidos los nuevos tests de `mapViewport.js`, controles del mapa, supresión de clic tras arrastre si el arnés lo soporta, y orden de fechas) y ningún fichero de `js/vinyls/`, `js/movies/`, `js/series/`, `js/games/`, `js/books/`, `js/wishlist/` ni `index.html` tiene diff |
| AC-E25 | *(should)* **Given** el mapa visible en un dispositivo táctil, **when** se hace pinch con dos dedos, **then** la escala sigue el ratio de distancias entre los dos punteros anclada al punto medio, acotada en `[1, 8]`, y los países visitados/no visitados conservan su render; si el arnés de tests no soporta multitáctil sintético, este criterio se cubre con los tests puros de `mapViewport.js` y el wiring se verifica manualmente (waiver anotado en `tasks.md`) |

## 8. Calidad y riesgos técnicos

| ID | Especificación |
|---|---|
| NFR-E02 | Todos los ficheros tocados en UTF-8 sin BOM con tildes/enes correctas en la UI («Acercar», «Alejar», «Restablecer vista», «Fecha de inicio»); sin dependencias nuevas ni build step (REQ-C1, REQ-E12); identificadores y comentarios en inglés; todo listener nuevo registrado con `on()` y liberado por `unmountExperiences`; al desmontar se resetean **los tres** estados del módulo: `mapTransform` a `initialMapTransform()`, `mapDragging` a `null` y `mapPinch` a `null` (cero estado residual) |
| Q-E04 | `tests/experiences/experiencesAtlas.test.mjs:162` aserta sobre el fuente la expresión `isVisited ? ["is-visited"]`: `renderWorldMap` debe conservar esa expresión **tal cual** al tocar el fichero; si el test de fuente se rompe, el cambio está mal enfocado |
| Q-E05 | `wheel` debe registrarse con `{ passive: false }` (o el equivalente en el arnés) para que `preventDefault()` sea efectivo; los Pointer Events usan `setPointerCapture` sobre `#experiences-map` para no perder el `pointerup` fuera del contenedor; los re-render (`renderMapTab`, `render`) no deben recrear los controles ni resetear la transformación (los controles se crean una vez por montaje, patrón de `mapPaths`) |
| Q-E06 | El arnés de `tests/experiences/` (patrón `tests/experiences/experiencesView.test.mjs`, `FakeElement`) ignora las `options` de `addEventListener` (`{ passive: false }` inobservable), no implementa `setPointerCapture` ni expone `style` manipulable. **Waiver declarado**: la geometría del zoom/pan se cubre con los tests puros de `mapViewport.js`; para observar la transformación inline, el `passive: false` o la supresión de clic tras arrastre se extiende el stub de forma mínima (soporte de `style`, `setPointerCapture` y captura de `options`), extensión anotada en `tasks.md`; lo que no se extienda queda cubierto por el waiver y verificación manual |
