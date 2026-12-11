# Proposal: catalog-ux-and-pending-filters

- **Change ID:** `catalog-ux-and-pending-filters`
- **Idioma:** es-ES (UTF-8 sin BOM). Identificadores y codigo en ingles.
- **Estado:** PROPOSED (solo especificacion; sin codigo de aplicacion todavia)

---

## 1. Por que

El catalogo actual presenta cinco fricciones de UX verificadas en la vista de detalle y listados:

1. **Episodios sin datos** (`js/series/`): temporadas con placeholders (`"TBA"`, `"To Be Announced"`, `"Episodio N"` generico) se renderizan como filas vacias y temporadas sin contenido valido ocupan huecos en el selector.
2. **Accion "Anadir a biblioteca" enterrada**: los hints `ensureDetailHintNode` (`#movie-detail-add`, `#series-detail-add`, `#game-detail-add`, `#book-detail-add`, equivalente en vinilos) no estan en la cabecera `.*-detail__header`, y los avisos de estado (`ensureDetailStatusNode`) desplazan el layout al insertarse en el flujo.
3. **Solapamiento titulo/portada**: cuando falta portada o falla la carga, el titulo atraviesa el area de la imagen al no existir un contenedor estanco.
4. **Portada por URL externa no soportada**: solo el patron de vinilos (`#vinyl-edit-cover-url`, `index.html:2670`) acepta URL; el resto de secciones no tiene input, no hay vista previa, ni validacion en cliente, ni regla en `firestore.rules`, y la CSP de `index.html:9` no permite cargar imagenes `https:` arbitrarias.
5. **Sin atajo "Pendientes"**: para ver la watchlist/backlog/to-read/wishlist/pending hay que combinar filtros manualmente en cada seccion.

## 2. Alcance

Incluye:

- **(a) Filtrado de episodios (series):** pipeline puro en `js/series/seriesState.js` + `js/series/seriesView.js:3812` (`buildEpisodeRows`, `filteredEpisodeRows`, `renderSeasonOptions`); descarte de episodios placeholder y ocultacion de temporadas con `0` episodios validos. Nota (F-06): el estado de pendientes del listado de series vive en `js/state/seriesState.js` (modulo `*State.js`, ver (e)); son ficheros distintos con roles distintos.
- **(b) Boton "Anadir a biblioteca" en cabecera + toast flotante:** mover el hint a `.*-detail__header` en `movies`, `series`, `games`, `books`, `vinyls`; unificar `ensureDetailStatusNode` y avisos de guardado en `js/ui/toast.js` + `css/app.css` (`position: fixed`, `aria-live="polite"`, auto-cierre 2.5-3 s, boton cerrar, sin desplazamiento de layout).
- **(c) Placeholder de portada estanco:** contenedor con `aspect-ratio` fijo, `overflow: hidden` y fondo delimitado cuando no hay portada o falla la carga; el titulo nunca se superpone.
- **(d) URL externa `https://` de portada:** input `type="url"` con vista previa, manejo de error, validacion en cliente + `firestore.rules` (URLs `https://` <= 1000 chars en `posterUrl`/`coverUrl`, conservando `posterPath` de TMDB) y ampliacion de `img-src` en la CSP de `index.html:9` con `https:`.
- **(e) Filtro "Pendientes":** chip de un solo toque en las 6 secciones — `movies` (`watchlist`), `series` (`watchlist`), `games` (`backlog`), `books` (`to_read`), `vinyls` (`wishlist`/`ordered`, decision cerrada en `D-CX04`, **sin** estado nuevo `pending`), `wishlist` (`pending`) — sincronizado con `*State.js`.

Excluye: migraciones de datos historicos, rediseño visual global, cambios de esquema TMDB, backend distinto de Firestore rules.

## 3. Impacto en ficheros

| Fichero | Cambio | Bloque |
|---|---|---|
| `js/series/seriesState.js` | MODIFIED: pipeline de filtrado de episodios | (a) |
| `js/series/seriesView.js` | MODIFIED: `buildEpisodeRows` / `filteredEpisodeRows` / `renderSeasonOptions` | (a) |
| `js/ui/toast.js` | ADDED: componente toast compartido | (b) |
| `css/app.css` | MODIFIED: toast flotante + placeholder estanco + chips | (b)(c)(e) |
| `js/views/movieView.js`, `js/series/seriesView.js`, `js/views/gameView.js`, `js/views/bookView.js`, `js/views/vinylView.js`, `js/views/wishlistView.js` | MODIFIED: mover hint a `.*-detail__header`, toast, URL portada, chip Pendientes + wiring vista↔estado | (b)(c)(d)(e) |
| `js/state/*State.js` (movie/series/game/book/vinyl/wishlist) | MODIFIED: predicado `pending` + chip sync | (e) |
| `index.html` | MODIFIED: inputs `type="url"` para portada, chips Pendientes, CSP `img-src https:` (linea 9) | (c)(d)(e) |
| `firestore.rules` | MODIFIED: validacion condicional de URLs `https://` en `series`, `games`, `books`, `vinyls`, `wishlist_items` (sustituye reglas previas sin validacion de esquema) | (d) |
| `tests/` | ADDED: tests unitarios por bloque | todos |

Nota de serializacion: **`index.html` es recurso compartido** — todas sus tareas se ejecutan como cadena serializada con propietario unico (ver `tasks.md`, filas `T-CX-idx-*`).

## 4. Artefactos y IDs

| Espacio | Rango | Descripcion |
|---|---|---|
| `REQ-CX01..05` | Requisitos funcionales (a)-(e) | `specs-delta.md` |
| `ALG-CX01..03` | Algoritmos: filtrado episodios, predicado pendiente, validacion URL | `specs-delta.md` |
| `UI-CX01..06` | Contratos de interfaz | `specs-delta.md` |
| `SEC-CX01..02` | Reglas Firestore + CSP | `specs-delta.md` |
| `D-CX01..04` | Contratos de datos (DOM/estado/decisiones) | `specs-delta.md` |
| `NFR-CX01..03` | Rendimiento, accesibilidad, estabilidad visual | `specs-delta.md` |
| `Q-CX01..03` | Atributos de calidad / testabilidad | `specs-delta.md` |
| `AC-CX01..08` | Criterios Given-When-Then | `specs-delta.md` |

## 5. Criterios de exito

1. `AC-CX01`: ninguna temporada vacia ni episodio placeholder visible en detalle de series (test unitario del pipeline).
2. `AC-CX02`: boton "Anadir a biblioteca" presente y activo en la cabecera de las 5 secciones; toast flotante sin `layout shift` (CLS local = 0; inspeccion estatica de `position: fixed`).
3. `AC-CX03`: con portada ausente/rota, el titulo no intersecta el area `aspect-ratio` (inspeccion estatica de CSS + test DOM).
4. `AC-CX04..05`: URL `https://` valida se previsualiza y persiste; `javascript:` / `data:` / `http:` rechazados en cliente y en `firestore.rules` (simulador de rules + test).
5. `AC-CX06`: chip "Pendientes" activo en 6 secciones, filtro aplicable en un toque, objetivo tactil >= 44px.
6. `AC-CX07`: `script-src`, `connect-src`, `default-src` de la CSP intactos; solo `img-src` ampliado.
7. `AC-CX08`: suite completa verde: `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`.

## 6. Riesgos

| Riesgo | Prob. | Impacto | Mitigacion |
|---|---|---|---|
| Regresion en renderizado de temporadas existentes | Media | Alto | Pipeline puro + snapshot de `buildEpisodeRows` en tests |
| Duplicacion de toast entre vistas | Media | Medio | Unico `js/ui/toast.js` consumido por las 5 vistas |
| `img-src https:` abre hotlinking | Baja | Bajo | Solo `https:` (nunca `*`), validacion <= 1000 chars, se conserva `posterPath` |
| Estados pendientes divergentes en vinilos (`wishlist`/`ordered` vs `pending`) | Baja | Medio | Decision cerrada en `D-CX04`: `pending = status ∈ {wishlist, ordered}`, sin estado nuevo |
| Conflicto de edicion en `index.html` | Media | Medio | Cadena serializada con propietario unico en `tasks.md` |
| Reglas Firestore rompen escrituras existentes | Baja | Alto | Validacion **condicional** (solo si el campo existe y es string) |
