# Tasks: catalog-ux-and-pending-filters

- **Formato de estado:** `PENDING` / `DOING` / `DONE` / `BLOCKED`
- **Regla de concurrencia:** un unico Owner por fichero. `index.html` se edita en **cadena serializada** (`T-CX-idx-01..05`, mismo Owner secuencial).
- **Ejecucion de tests:** al cierre de cada bloque se corrige su test; la suite completa (`Q-CX`/`AC-CX08`) se ejecuta en `T-CX-90`.

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea | Estado |
|---|---|---|---|---|---|---|
| T-CX-01 | dev-series | `js/series/seriesState.js` | REQ-CX01, ALG-CX01, Q-CX01 | — | Exportar `isPlaceholderEpisode`, `filteredEpisodeRows`, `validSeasonNumbers` como funciones puras (reglas `ALG-CX01-R1..R4`) | DONE |
| T-CX-02 | dev-series | `js/series/seriesView.js` | REQ-CX01, ALG-CX01, UI-CX01 | T-CX-01 | Adaptar `buildEpisodeRows` / `filteredEpisodeRows` / `renderSeasonOptions` (~linea 3812) para ocultar temporadas con 0 episodios validos | DONE |
| T-CX-03 | dev-tests | `tests/series-episodes.test.mjs` | REQ-CX01, AC-CX01, Q-CX02, NFR-CX01 | T-CX-01 | Tests unitarios: casos positivos/negativos por regla de descarte, temporadas vacias, rendimiento <= 500 eps < 50 ms | DONE |
| T-CX-04 | dev-ui | `js/ui/toast.js` | REQ-CX02, UI-CX03, NFR-CX02 | — | Crear componente toast compartido (`position: fixed`, `aria-live="polite"`, auto-cierre 2800 ms, boton cerrar, `showToast`) | DONE |
| T-CX-05 | dev-ui | `css/app.css` | REQ-CX02, REQ-CX03, REQ-CX05, UI-CX03, UI-CX04, UI-CX06, NFR-CX03 | T-CX-04 | Anadir `.app-toast` flotante, `.detail-cover` estanco (`aspect-ratio` + `overflow: hidden`) y `.chip--pending` (>= 44px) | DONE |
| T-CX-06 | dev-ui | `js/views/movieView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover `#movie-detail-add` a `.movie-detail__header` y migrar avisos a `showToast` | DONE |
| T-CX-07 | dev-ui | `js/series/seriesView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-02, T-CX-04 | Mover `#series-detail-add` a `.series-detail__header` y migrar avisos a `showToast` | DONE |
| T-CX-08 | dev-ui | `js/views/gameView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover `#game-detail-add` a `.game-detail__header` y migrar avisos a `showToast` | DONE |
| T-CX-09 | dev-ui | `js/views/bookView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover `#book-detail-add` a `.book-detail__header` y migrar avisos a `showToast` | DONE |
| T-CX-10 | dev-ui | `js/views/vinylView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover hint de vinilos a `.vinyl-detail__header` y migrar avisos a `showToast` | DONE |
| T-CX-11 | dev-ui | `js/ui/` (urlCover) | REQ-CX04, ALG-CX03, D-CX03, Q-CX01 | — | Implementar `validateCoverUrl` (solo `https:`, <= 1000, rechaza `javascript:`/`data:`/`http:`) + resolucion `posterUrl`→`posterPath` fallback | DONE |
| T-CX-12 | dev-ui | `js/views/movieView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-06, T-CX-11 | Integrar input URL + vista previa + manejo de error en detalle/edicion de `movies` | DONE |
| T-CX-13 | dev-ui | `js/series/seriesView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-07, T-CX-02, T-CX-11 | Integrar input URL + vista previa + manejo de error en `series` | DONE |
| T-CX-14 | dev-ui | `js/views/gameView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-08, T-CX-11 | Integrar input URL + vista previa + manejo de error en `games` | DONE |
| T-CX-15 | dev-ui | `js/views/bookView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-09, T-CX-11 | Integrar input URL + vista previa + manejo de error en `books` | DONE |
| T-CX-16 | dev-ui | `js/views/vinylView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-10, T-CX-11 | Unificar `#vinyl-edit-cover-url` con `validateCoverUrl` + vista previa compartida | DONE |
| T-CX-17 | dev-state | `js/state/movieState.js`, `js/state/seriesState.js` | REQ-CX05, ALG-CX02, D-CX02 | — | Exponer `pendingFilter`/`togglePendingFilter` y predicado `isPending` (`watchlist`) | DONE |
| T-CX-18 | dev-state | `js/state/gameState.js`, `js/state/bookState.js` | REQ-CX05, ALG-CX02, D-CX02 | — | Exponer `pendingFilter`/`togglePendingFilter` (`backlog`, `to_read`) | DONE |
| T-CX-19 | dev-state | `js/state/vinylState.js`, `js/state/wishlistState.js` | REQ-CX05, ALG-CX02, D-CX02, D-CX04 | — | Exponer `pendingFilter` (`wishlist`/`ordered` segun D-CX04, sin estado nuevo) y `pending` para wishlist | DONE |
| T-CX-20 | dev-tests | `tests/toast.test.mjs` | REQ-CX02, AC-CX02, Q-CX02 | T-CX-04 | Tests de toast: montaje `position: fixed`, `aria-live`, auto-cierre 2.5-3 s, boton cerrar | DONE |
| T-CX-21 | dev-tests | `tests/cover-placeholder.test.mjs` | REQ-CX03, AC-CX03, NFR-CX03 | T-CX-05 | Test DOM + inspeccion estatica: `aspect-ratio`, `overflow: hidden`, sin interseccion con titulo | DONE |
| T-CX-22 | dev-tests | `tests/cover-url.test.mjs` | REQ-CX04, SEC-CX01, AC-CX04, AC-CX05, Q-CX02 | T-CX-11, T-CX-31 | Tests de `validateCoverUrl` (positivo/negativo) + casos del simulador de `firestore.rules` | DONE |
| T-CX-23 | dev-tests | `tests/pending-filters.test.mjs` | REQ-CX05, ALG-CX02, AC-CX06 | T-CX-17, T-CX-18, T-CX-19 | Tests de `isPending` por seccion (6 casos), toggle y objetivo tactil >= 44px | DONE |
| T-CX-24 | dev-tests | `tests/firestore-rules.test.mjs` | SEC-CX01, AC-CX04, AC-CX05 | T-CX-31 | Tests de reglas: `posterUrl`/`coverUrl` validos/invalidos en `series`, `games`, `books`, `vinyls`, `wishlist_items`; `posterPath` intangible | DONE |
| T-CX-idx-01 | dev-html | `index.html` | REQ-CX02, UI-CX02 | T-CX-06..T-CX-10 | Anadir botones "Anadir a biblioteca" en cabeceras de detalle (5 secciones) — **serializado** | DONE |
| T-CX-idx-02 | dev-html | `index.html` | REQ-CX04, UI-CX05 | T-CX-idx-01, T-CX-12..T-CX-16, T-CX-30 | Anadir inputs `type="url"` de portada (patron `#vinyl-edit-cover-url`) en formularios/detalles de las 6 secciones (incluida `wishlist`) — **serializado** | DONE |
| T-CX-idx-03 | dev-html | `index.html` | REQ-CX05, UI-CX06, D-CX01 | T-CX-idx-02, T-CX-17..T-CX-19 | Anadir chips `"Pendientes"` (`data-pending-filter`) en las 6 secciones — **serializado** | DONE |
| T-CX-idx-04 | dev-html | `index.html` | REQ-CX03, UI-CX04 | T-CX-idx-03, T-CX-05 | Aplicar estructura de contenedor de portada estanca en detalles — **serializado** | DONE |
| T-CX-idx-05 | dev-html | `index.html` | SEC-CX02, AC-CX07, Q-CX03 | T-CX-idx-04 | Ampliar `img-src` con `https:` en la CSP (linea 9); verificar `script-src`/`connect-src`/`default-src` intactos — **serializado** | DONE |
| T-CX-25 | dev-ui | `js/views/movieView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-06, T-CX-12, T-CX-17, T-CX-idx-03 | Wiring chip Pendientes: click → `togglePendingFilter` → suscripcion `pendingFilter` (fijada en render) → re-render del listado | DONE |
| T-CX-26 | dev-ui | `js/series/seriesView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-07, T-CX-13, T-CX-17, T-CX-idx-03 | Wiring chip Pendientes (estado en `js/state/seriesState.js`): click → toggle → re-render | DONE |
| T-CX-27 | dev-ui | `js/views/gameView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-08, T-CX-14, T-CX-18, T-CX-idx-03 | Wiring chip Pendientes: click → toggle → re-render | DONE |
| T-CX-28 | dev-ui | `js/views/bookView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-09, T-CX-15, T-CX-18, T-CX-idx-03 | Wiring chip Pendientes: click → toggle → re-render | DONE |
| T-CX-29 | dev-ui | `js/views/vinylView.js` | REQ-CX05, UI-CX06, D-CX02, D-CX04 | T-CX-10, T-CX-16, T-CX-19, T-CX-idx-03 | Wiring chip Pendientes (`wishlist`/`ordered`): click → toggle → re-render | DONE |
| T-CX-30 | dev-ui | `js/views/wishlistView.js` | REQ-CX04, REQ-CX05, UI-CX05, UI-CX06, D-CX02, D-CX03 | T-CX-11, T-CX-19, T-CX-idx-03 | Integrar input URL + vista previa + wiring chip Pendientes (`pending`) en `wishlist` | DONE |
| T-CX-31 | dev-sec | `firestore.rules` | SEC-CX01, AC-CX04, AC-CX05 | T-CX-11 | MODIFIED reglas `series`/`games`/`books`/`vinyls`/`wishlist_items`: validacion condicional `isValidHttpsCoverUrl` (sustituye "sin validacion de esquema") | DONE |
| T-CX-90 | qa-lead | `tests/**` | AC-CX08, Q-CX01..03 | T-CX-03, T-CX-20, T-CX-21, T-CX-22, T-CX-23, T-CX-24, T-CX-25, T-CX-26, T-CX-27, T-CX-28, T-CX-29, T-CX-30, T-CX-idx-05, T-CX-31 | Ejecutar `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` y dejar la suite en verde | DONE |
| T-CX-99 | reviewer | `openspec/changes/catalog-ux-and-pending-filters/*` | Todos | T-CX-90 | Auditoria final `code-reviewer` (solo lectura) → `VEREDICTO: APPROVED` | DONE |
