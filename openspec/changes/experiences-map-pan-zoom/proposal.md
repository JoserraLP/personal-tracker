# Cambio «experiences-map-pan-zoom»

Delta sobre el cambio «experiences» (T-E01…T-E20, ya aplicado). Idioma: español
(`es-ES`), UTF-8 sin BOM; código e identificadores en inglés.

## 1. Por qué

1. **Mapa estático.** El mapa mundial de «Mapa y Países» (`#experiences-map` →
   `#experiences-map-svg`, `viewBox="0 0 1000 500"`) solo permite clic en países
   visitados. Para revisar zonas con muchos países pequeños (Europa, Sudeste
   Asiático) hace falta navegación fluida tipo Google Maps: zoom con rueda
   centrado en el cursor, arrastre (pan) con ratón y táctil, y controles
   flotantes accesibles.
2. **Orden cronológico roto en el modal de Viaje.** `buildExperienceFields`
   llama primero a `buildTravelFields` (que añade `#experience-end-date`
   «Fecha de fin» tras «Transporte») y después a `buildCommonFields` (que añade
   `#experience-start-date` «Fecha de inicio»). Resultado: en el DOM «Fecha de
   fin» aparece **antes** que «Fecha de inicio», contrario al orden cronológico
   natural. Se exige `startDate` → `endDate` adyacentes, conservando el cálculo
   en vivo de `daysCount` y todas las validaciones.

## 2. Qué cambia

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-E13` (pan/zoom del mapa), `REQ-E14` (orden de fechas del viaje), `REQ-E15` (tests), `UI-E11`, `UI-E12`, `ALG-E11`, `D-E12`…`D-E15`, `NFR-E02`, `Q-E04`…`Q-E06`, `AC-E20`…`AC-E25` |
| MODIFIED | Ninguno (los requisitos existentes `REQ-E*`, `UI-E*`, `ALG-E*` conservan su redacción; este cambio solo **añade** interacción y ajusta un orden de render) |
| REMOVED | Ninguno |

## 3. Impacto en ficheros

```text
js/experiences/experiencesView.js   # wiring pan/zoom + controles + orden fechas viaje
js/experiences/mapViewport.js       # NUEVO, puro: matemáticas de zoom/pan (ALG-E11)
css/experiences.css                 # controles flotantes, cursor grab/grabbing, overflow
tests/experiences/*.test.mjs        # nuevos tests + aserción de orden de fechas
```

**Intacto:** `index.html` (los controles los crea la vista, D-E12),
`worldCountriesData.js`, `experiencesState.js`, `experiencesRepository.js`,
`experiencesApiClient.js`, `firestore.rules`, `firestore.indexes.json` y las
secciones previas (wishlist, vinyls, movies, series, games, books).

## 4. Riesgos conocidos

- `tests/experiences/experiencesAtlas.test.mjs:162` aserta **sobre el fuente**
  la expresión `isVisited ? ["is-visited"]`: `renderWorldMap` debe conservarla
  tal cual (Q-E04).
- `wheel` necesita `addEventListener(..., { passive: false })` para que
  `preventDefault()` evite el scroll de la página (Q-E05).
- El arnés de DOM de `tests/experiences/` es propio: su `FakeElement` ignora
  las `options` de `addEventListener` (el `{ passive: false }` es
  inobservable), carece de `setPointerCapture` y de `style`. La matemática de
  zoom/pan se cubre con tests puros y el wiring con aserciones de
  presencia/etiquetas; observar la transformación inline, `passive: false` o
  suprimir el clic tras arrastre requiere extender el stub mínimo (waiver
  declarado en `Q-E06` y anotado en `tasks.md`).

## 5. Siguiente paso (compuerta humana)

Aprobado este delta, el **orquestador** rellena `tasks.md` (no se crea en la
fase de spec) y lanza `dev-frontend` sobre los 4 ficheros del §3 con un único
propietario por fichero. Verificación de cierre: `node --test
--experimental-test-module-mocks "tests/experiences/*.test.mjs"` en verde
(`AC-E24`).
