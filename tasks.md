# Tasks — Núcleo base personal-tracker (poda)

Fuente de verdad: `specs/00-overview.md` (núcleo base: Auth Google + dashboard
vacío + Firestore + configuración SDD). Sin issues de GitHub en esta fase. Sin
`git commit` ni `git push`.

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| BASE | tech-lead | `js/config.js`, `js/firebase.js`, `js/allowed-emails.js`, `js/app.js`, `index.html`, `css/app.css`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `opencode.jsonc`, `.opencode/` | REQ-A\*, REQ-D\*, REQ-F\* | — | Núcleo operativo: login Google con allowlist en dos copias, máquina `loading → {login\|allowed\|denied}`, barra superior con logout, nav placeholder vacía, estado vacío «Selecciona o añade una categoría para empezar» y Firestore/Auth inicializados con el SDK 10.13.0 sobre `js/config.js` | done |
| P-1 | tech-lead | (borrados) `js/catalog.js`, `js/api-*.js`, `js/seed/`, `js/repositories/`, `js/services/`, `js/ui/`, `cloudflare/`, `tests/`, `openspec/`, specs antiguas (`01..05`, `001..004`), `spec.md`, `more specs.txt` | `specs/00-overview.md` §1, §5 | — | Eliminados módulos, vistas, servicios, adaptadores, seeds y tests de funciones antiguas; conservados intactos `js/config.js`, `js/firebase.js`, `js/allowed-emails.js`, `index.html`, `css/app.css`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `opencode.jsonc`, `.opencode/`, `manifest.json`, `resources/` | done |
| P-2 | dev-frontend | `index.html`, `js/app.js`, `css/app.css` | REQ-A1..A4, REQ-D1..D3, REQ-C1..C3 | P-1 | Shell del núcleo: login Google con error en español, allowlist permite/deniega, logout y «Volver», barra superior con foto/nombre/email, nav vacía, estado vacío exacto, `<meta charset="UTF-8">` primera etiqueta de `<head>`, cero imports rotos | done |
| P-3 | devops | `package.json`, `manifest.json`, `README.md` | REQ-F2, REQ-C1 | P-2 | `package.json` mínimo sin scripts/devDependencies de tests obsoletos, `manifest.json` y `README.md` coherentes con el núcleo; ficheros tocados en UTF-8 sin BOM | done |
| P-3b | tech-lead | `specs/00-overview.md`, `tasks.md` | REQ-C4 | P-3 | `specs/` reducida a la especificación mínima del núcleo (REQ-A/D/F + AC + convenciones) y `tasks.md` reiniciado con BASE y este histórico; UTF-8 sin BOM | done |
| P-4 | code-reviewer | (read-only) | REQ-A\*, REQ-D\*, REQ-F\*, REQ-C\* | P-3b | Revisión sin imports rotos ni referencias muertas, sin restos de categorías/funciones antiguas, charset y codificación correctos, árbol listo para probar en `http://localhost:5500` | done |

## Cambio «movies» (Películas) — delta aprobado

Fuente de verdad: `openspec/changes/movies/specs-delta.md` (namespace `*-M*`).
Micro-tareas de 1–2 ficheros, un solo escritor por fichero, dependencias
explícitas. Reflejo de `openspec/changes/movies/tasks.md` (T-M01..T-M14,
pendientes). Specs citadas por ID (`rg "API-M01" openspec/changes/movies/`).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-M01 | dev-backend | `js/movies/tmdbClient.js` | API-M01..M08, ALG-M05, NFR-M04 | — | Cliente ESM con `searchMovies`, `fetchTrendingWeek/Popular/TopRated/Upcoming`, `getMovieDetail`, `isTmdbConfigured`, `posterUrl/backdropUrl/trailerUrl`; `language=es-ES` + `api_key`; errores como `TmdbError` con `code`; sin clave ⇒ `NO_API_KEY` sin red; timeout 10 s; AC-M01..AC-M06 | done |
| T-M02 | dev-backend | `js/firebase.js` | REQ-F1, DB-M01, ALG-M03 | — | Reexporta `Timestamp` y `writeBatch` (CDN solo aquí); sin cambios de comportamiento; UTF-8 sin BOM | done |
| T-M03 | dev-backend | `js/movies/moviesRepository.js` | DB-M01..M03, SEC-M02, SEC-M03, ALG-M03, ALG-M06 | T-M01, T-M02 | CRUD `users/{uid}/movies` y `movie_collections` vía `auth.currentUser`; upsert sin duplicados; `watch/unwatch/setStatus` (ALG-M03); `deleteCollection` por lotes; caché 30 días; `SESSION_EXPIRED` sin sesión; AC-M07, AC-M08, AC-M10, AC-M11, AC-M21 | done |
| T-M04 | tech-lead | `js/movies/moviesState.js` | ALG-M01, ALG-M02, ALG-M04, UI-M09, D-M08 | T-M03 | Funciones puras `computeStats`, `filterMovies`, `sortMovies`, `parseUserRating`, `STATUS_LABELS`, `SORT_OPTIONS`, `TMDB_GENRES_ES`; nulls al final, collación `es-ES`; AC-M09, AC-M12, AC-M18..AC-M20 | done |
| T-M05 | dev-frontend | `index.html` | UI-M01..M08, REQ-C2, D-M05 | — | `#nav-movies` y `#movies-section` con todos los IDs estables (stats, 3 pestañas, grids, filtros, formularios, `<dialog id="movie-detail">`) + `css/movies.css`; `#app-empty` intacto; AC-M25 | done |
| T-M06 | dev-frontend | `css/movies.css` | UI-M10, NFR-M02 | T-M05 | Estilos de sección, pestañas, stats, tarjetas, grids, estados vacío/error y diálogo; sin romper el shell | done |
| T-M07 | dev-frontend | `js/movies/moviesView.js` | UI-M01..M04, ALG-M01 | T-M04, T-M05 | `mountMovies()`: pestañas, stats en español (AC-M20), 4 listas + búsqueda con debounce 300 ms, tarjetas `w500` con estados error/vacío | done |
| T-M08 | dev-frontend | `js/movies/moviesView.js` | UI-M05, ALG-M02 | T-M07 | Mi biblioteca: filtros combinables, orden (7 claves), contador, estados vacíos; AC-M14, AC-M18, AC-M19 | done |
| T-M09 | dev-frontend | `js/movies/moviesView.js` | UI-M06, UI-M08, ALG-M03, ALG-M04, ALG-M06, D-M09 | T-M08 | Ficha `<dialog>` completa: metadatos, tráiler, «Dónde ver», estado/favorito/±1, nota 0–10, reseña spoiler, colecciones, caché, alta manual, avisos es; AC-M01, AC-M04, AC-M06, AC-M08, AC-M10..AC-M15, AC-M21, AC-M24, AC-M26, AC-M27 | done |
| T-M10 | dev-frontend | `js/movies/moviesView.js` | UI-M07, DB-M02 | T-M09 | Colecciones: crear/renombrar/describir/eliminar, recuento, filtrado; AC-M15, AC-M16 | done |
| T-M11 | dev-frontend | `js/app.js` | UI-M01, REQ-D2 (MOD), REQ-D3 (MOD) | T-M10 | `#nav-movies` alterna `#movies-section` con `aria-expanded` y `#app-empty` conservado; AC-M17 | done |
| T-M12 | devops | `firestore.rules` | SEC-M01..M03, REQ-F2 (MOD) | — | `match /movie_collections/{id}` owner-only + `isValidMovieDoc()` en `movies`; reglas previas intactas; AC-M22, AC-M23 | done |
| T-M13 | devops | `firestore.indexes.json` | DB-M04, REQ-F2 (MOD) | T-M12 | 6 índices compuestos de DB-M04 (`collectionGroup:"movies"`), estructura preservada | done |
| T-M14 | code-reviewer | (read-only) `openspec/changes/movies/*.md` + `git diff` | todos `*-M*` | T-M11, T-M13 | Auditoría sin hallazgos abiertos (2 rondas de fixes: REQ-C5 en `js/app.js`/`css/app.css`, AC-M26..M27, citas REQ-M, NFR-M01/M05 medibles, ALG-M03 unwatch→0, UI-M05/M09); cero inconsistencias de IDs entre specs-delta y tasks | done |

## Ops — App Check (#96)

App Check quedó en modo supervisión tras denegar escrituras por error (403
antes de evaluar reglas). T-AC01 prepara el modo depuración local para una
futura activación en firme (delta SEC-M pendiente de especificar). T-AC01 se
revirtió a petición del usuario; la causa real fue otra: `isValidMovieDoc()`
usaba `list.all(...)`, sintaxis inexistente en el lenguaje de reglas, que el
CLI publica con warnings y que en ejecución deniega todo create/update de
películas (issue #97, T-AC02).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-AC01 | dev-backend | `js/firebase.js` | petición usuario (#96) | — | En localhost/127.0.0.1 se define `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` antes de la inicialización de Firebase (coincidencia exacta de hostname); en producción nunca se asigna; `node --check` OK; UTF-8 sin BOM. Revisado y aprobado; seguimiento: el flag queda inerte hasta integrar el debug provider / `initializeAppCheck` con reCAPTCHA (futura delta SEC-\*) | done (revertida) |
| T-AC02 | devops | `firestore.rules` | SEC-M02/M03 (MOD, #97) | — | Sin `list.all(...)` en `firestore.rules` (las 3 cláusulas de tipo por elemento eliminadas); resto de validaciones intacto (owner-only, status, isFavorite, hasSpoilers, watchCount 0–1000, userRating 0–10, userReview ≤2000, tamaños ≤20/≤50/≤30, source); `firebase deploy --only firestore:rules --dry-run` compila sin warnings; UTF-8 sin BOM. Revisado y aprobado | done |

## Cambio «series» (Series) — delta aprobado

Fuente de verdad: `openspec/changes/series/specs-delta.md` (namespace `*-S*`).
Micro-tareas de 1–2 ficheros, un solo escritor por fichero, dependencias
explícitas. Reflejo de `openspec/changes/series/tasks.md` (T-S01..T-S15;
todas `done`). Specs citadas por ID
(`rg "API-S01" openspec/changes/series/`).
T-S06..T-S10 comparten `js/series/seriesView.js`: en cadena, no en paralelo.
T-S15 se lista antes de T-S14 porque la auditoría valida su benchmark (NFR-S01).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-S01 | dev-backend | `js/series/tmdbTvClient.js` | API-S01..S09, ALG-S05, ALG-S07, NFR-S04, REQ-S01 | — | Cliente ESM independiente de `js/movies/*`: exporta `searchSeries`, `fetchTrendingWeek`, `fetchPopularSeries`, `fetchTopRatedSeries`, `fetchOnTheAir`, `getSeriesDetail`, `getSeasonDetail`, `isTmdbConfigured`, `posterUrl/backdropUrl/stillUrl/trailerUrl`, `clearSeasonCache` con las firmas de specs-delta; `language=es-ES` + `api_key` en todas las llamadas; `TmdbError` con `code`; caché de temporada `Map` por `seriesId:seasonNumber`; sin clave ⇒ `NO_API_KEY` sin red; timeout 10 s; AC-S01..AC-S06, AC-S29 (parcial) verificables | done |
| T-S02 | dev-backend | `js/series/seriesRepository.js` | DB-S01..S04, SEC-S03, ALG-S03, ALG-S06, ALG-S08, ALG-S09, NFR-S06, REQ-S04, REQ-S06 | T-S01, T-S03 | CRUD de `users/{uid}/series`, `…/series/{id}/episodes` y `series_collections` sin parámetro `uid` (usa `auth.currentUser`); `addFromTmdb` upsert sin duplicados con inicialización de progreso (AC-S07); `addManual` sin red (AC-S08); `setEpisodeWatched`/`unmarkEpisode`/`markSeason`/`unmarkSeason` en `writeBatch` único con contadores recalculados y `applyStatusRules` (AC-S11, AC-S12, AC-S19, AC-S20); `ensureDetailCached` 30 días (AC-S29); `deleteCollection` limpia `collectionIds` por lotes; `SESSION_EXPIRED` sin sesión; UTF-8 sin BOM | done |
| T-S03 | tech-lead | `js/series/seriesState.js` | ALG-S01, ALG-S02, ALG-S03, ALG-S04, ALG-S09, UI-S12, D-S08 | — | Funciones puras `computeSeriesStats`, `filterSeries`, `sortSeries`, `computeCurrentEpisode`, `episodeKey`, `parseUserRating`, mapas `STATUS_LABELS`, `TMDB_STATUS_LABELS`, `SORT_OPTIONS`, `TV_GENRES_ES`; nulls al final, collación `es-ES`, progress con `numberOfEpisodes:null` al final; AC-S09, AC-S15, AC-S24, AC-S25, AC-S26, AC-S36 pasan con datos de prueba | done |
| T-S04 | dev-frontend | `index.html` | UI-S01..S11, REQ-C2, D-S05 | — | `#nav-series` en `#app-nav` y esqueleto completo de `#series-section` (stats, 3 pestañas con paneles, grids, filtros, formularios, `<dialog id="series-detail">` con el bloque de episodios, `<dialog id="series-episode-review">`) con todos los IDs estables de UI-S01..S11 y el `<link rel="stylesheet" href="./css/series.css">`; `#movies-section` y `#app-empty` intactos; `<meta charset>` primera etiqueta; UTF-8 sin BOM; AC-S30 | done |
| T-S05 | dev-frontend | `css/series.css` | UI-S13, NFR-S02 | T-S04 | Estilos de sección, pestañas, barra de stats, tarjetas, barras de progreso, filas de episodios, grids responsivos, estados vacíos/error y diálogos con foco visible y contraste AA ≥4,5:1 texto normal / ≥3:1 texto grande, iconos y anillo de foco (WCAG 2.1 AA); reglas de `css/app.css` y `css/movies.css` sin romper el shell; AC-S33 PASS (foco inicial en el título de ambos `<dialog>`, ESC cierra y devuelve el foco al disparador, 0 violaciones axe `color-contrast`/`label`/`focus-order`) | done |
| T-S06 | dev-frontend | `js/series/seriesView.js` | UI-S01..S04, ALG-S01, REQ-S12, REQ-S14 | T-S03, T-S04 | `mountSeries()` monta la sección: conmutación de pestañas, barra de estadísticas con labels es (AC-S26), catálogo con 4 listas + búsqueda instantánea (debounce 300 ms, ≥2 chars), tarjetas con imagen `w500`, barra «6/24 · 25%» y «+1 Episodio», estados de error/vacío en español (AC-S10); tarjeta con badge `series-card-rewatch` «×N» solo si `rewatchCount>1` (AC-S35) y `series-card-next` deshabilitado con «Completada» (AC-S36) | done |
| T-S07 | dev-frontend | `js/series/seriesView.js` | UI-S05, ALG-S02, REQ-S13 | T-S06 | Mi biblioteca: buscador, filtros combinables (estado/favoritos, género, colección, rango), «Limpiar filtros», selector de 7 órdenes, contador «1 serie»/«N series», estados vacíos; AC-S13 (favorito desde la tarjeta), AC-S24 y AC-S25 verificables en pantalla | done |
| T-S08 | dev-frontend | `js/series/seriesView.js` | UI-S06, ALG-S04, ALG-S06, D-S09, REQ-S03, REQ-S05, REQ-S07, REQ-S08 | T-S07 | Ficha: metadatos TMDB (AC-S04), voto TMDB separado de la nota personal (AC-S32), estado de emisión traducido, tráiler, «Dónde ver», estado/favorito/progreso/«+1 Episodio» (AC-S11), revisionados con fechas (AC-S14), nota 0–10 con medios puntos (AC-S15), reseña con spoiler (AC-S16), etiquetas, selector de colecciones (AC-S22), «Actualizar datos» con caché (AC-S29), alta manual con avisos en español (AC-S08, AC-S01, AC-S06), aviso de cambios sin guardar y borrado con confirmación (AC-S31) | done |
| T-S09 | dev-frontend | `js/series/seriesView.js` | UI-S07..S09, ALG-S03, ALG-S07, ALG-S08, REQ-S09, REQ-S10 | T-S08 | Bloque de episodios: selector de temporada con carga perezosa + caché de sesión, fila completa (nº, título, sinopsis, still, «TMDB 7,9», visto, favorito, puntuación, comentario con indicador), marcado/desmarcado masivo de temporada en lote, filtros «Todos los capítulos»/«Solo favoritos»/«Con comentario», diálogo de comentario con spoilers y borrado; degradación manual (D-S14); AC-S17, AC-S18, AC-S20, AC-S21, AC-S34 verificables | done |
| T-S10 | dev-frontend | `js/series/seriesView.js` | UI-S10, UI-S11, DB-S03, REQ-S02, REQ-S11 | T-S09 | Mis colecciones: crear/renombrar/describir/eliminar, recuento «N series», clic para filtrar la biblioteca; alta manual completa con validación en español; AC-S08 y AC-S22 verificables | done |
| T-S11 | dev-frontend | `js/app.js` | UI-S01, REQ-D2 (MOD), REQ-D3 (MOD) | T-S10 | `#nav-series` alterna `#series-section` de forma excluyente con `#movies-section`, mantiene `aria-expanded`, oculta/muestra `#app-empty` conservando su texto, importa `seriesView` sin errores de consola; AC-S23 | done |
| T-S12 | devops | `firestore.rules` | SEC-S01..S03, REQ-F2 (MOD) | — | `match /series/{document=**}` sustituye a `series/{itemId}` con el mismo owner-only (`isAllowedUser() && isOwner(userId)`) y **sin** funciones `isValid*`; `match /series_collections/{id}` con la misma regla limpia; el resto de matches y funciones previas intactos; AC-S27 y AC-S28 pasan con reglas desplegadas | done |
| T-S13 | devops | `firestore.indexes.json` | DB-S05, REQ-S15, REQ-F2 (MOD) | T-S12 | Los 6 índices compuestos de DB-S05 añadidos con `collectionGroup:"series"` y estructura existente preservada; sin índices redundantes; `firebase deploy --only firestore:indexes --dry-run` sin errores | done |
| T-S15 | tech-lead | `js/series/seriesState.js` (benchmark, sin cambios de API) | NFR-S01, ALG-S01, ALG-S02 | T-S03, T-S09 | Benchmark con 500 documentos sintéticos sobre `computeSeriesStats`, `filterSeries` y `sortSeries`: p95 ≤100 ms (`performance.now()`, 20 repeticiones) y render inicial de `#series-section` ≤1 s tras pulsar «Series»; ambos valores anotados en el PR; sin regresiones en AC-S24, AC-S25 ni AC-S26 | done |
| T-S14 | code-reviewer | (solo lectura) `openspec/changes/series/*.md` + `git diff` | todos los `*-S*` | T-S11, T-S13, T-S15 | Auditoría sin hallazgos abiertos de ambigüedad/testabilidad/cobertura AC (AC-S01..AC-S36 con tarea propietaria); cero inconsistencias de IDs entre specs-delta y tasks | done |

## Cambio «games» (Videojuegos) — delta aprobado

Fuente de verdad: `openspec/changes/games/specs-delta.md` (namespace `*-G*`).
Micro-tareas de 1–2 ficheros, un solo escritor por fichero, dependencias
explícitas. Reflejo de `openspec/changes/games/tasks.md` (T-G01..T-G19,
todas done). Specs citadas por ID (`rg "API-G01" openspec/changes/games/`).
T-G07..T-G11 comparten `js/games/gamesView.js`: en cadena, no en paralelo.
T-G15 se lista antes que las suites y la auditoría porque la validan
(NFR-G01).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-G01 | dev-backend | `js/games/gamesApiClient.js` | API-G01..G08, ALG-G05, ALG-G07, NFR-G04, REQ-G01 | — | Cliente ESM unificado RAWG+Steam: exporta las 13 funciones de specs-delta; `key=RAWG_API_KEY` y `dates` de 365 días en RAWG; `rawgUrl`/`storeUrl` (AC-G04); adaptador Steam defensivo (`appid\|appId`, `playtime_forever\|playtimeMinutes`, `rtime_last_played\|lastPlayedAt`); sin clave ⇒ `NO_API_KEY` sin red; 404 de additions ⇒ `[]`; `GamesApiError` con `code`; timeout 10 s; caché ≤50; AC-G01, AC-G02, AC-G05, AC-G06, AC-G12, AC-G13 | done |
| T-G02 | tech-lead | `js/config.js` | D-G01, REQ-G01 | — | Verificación sin cambios de lógica: `RAWG_API_KEY` ya existe en `js/config.js:36`; solo comentario de origen (rawg.io/apidocs) y de restricción por referrer junto a la degradación; resto de claves, `firebaseConfig` y `APP_VERSION` intactos; UTF-8 sin BOM; AC-G01 | done |
| T-G03 | dev-frontend | `index.html` | UI-G01..G10, REQ-C2 | — | `#nav-games` y esqueleto completo de `#games-section` (stats, 3 pestañas con paneles, catálogo, filtros + SteamID64, grids, colecciones, alta manual, `<dialog id="game-detail">` con bloque DLCs) con IDs estables + `css/games.css`; `#movies-section`, `#series-section` y `#app-empty` intactos; AC-G32 | done |
| T-G04 | dev-frontend | `css/games.css` | UI-G12, NFR-G02 | T-G03 | Estilos de sección, pestañas, stats, tarjetas, grids, filas `dlc-row` con interruptor, estados vacío/error y diálogo; contraste AA ≥4,5:1 texto normal / ≥3:1 texto grande; sin romper el shell; AC-G35 | done |
| T-G05 | tech-lead | `js/games/gamesState.js` | ALG-G01, ALG-G02, ALG-G03, ALG-G09, ALG-G10, ALG-G11, UI-G11, D-G08, D-G14, D-G15, REQ-G17 | — | Funciones puras `computeGamesStats`, `filterGames`, `sortGames`, `setStatus`, `incrementCompletion`, `decrementCompletion`, `parsePlaytimeHours`, `parseUserRating`, `findDuplicateGame`, `normalizeGameDoc` y mapas `STATUS_LABELS`, `DLC_STATUS_LABELS`, `OWNED_LABELS`, `GENRE_LABELS_ES`, `PLATFORM_OPTIONS`, `SORT_OPTIONS`; nulls al final, collación `es-ES`; AC-G09, AC-G11, AC-G15, AC-G16, AC-G17, AC-G24, AC-G26, AC-G27, AC-G28, AC-G37 | done |
| T-G06 | dev-backend | `js/games/gamesRepository.js` | DB-G01..G04, SEC-G03, ALG-G04, ALG-G06, ALG-G08, ALG-G11, NFR-G06, REQ-G04, REQ-G07, REQ-G09, REQ-G17, D-G15 | T-G01, T-G05 | CRUD de `users/{uid}/games`, `dlcs` y `game_collections` vía `auth.currentUser`; `addFromRawg` upsert (AC-G07); `addManual` sin red (AC-G08); `syncSteamLibrary` con `findDuplicateGame` y lotes ≤400 (AC-G10, AC-G11); contadores DLC recalculados en el mismo batch y `dlcsSyncedAt` solo si termina bien (AC-G20, AC-G21); `ensureDetailCached` 30 días (AC-G31); backfill docs heredados (AC-G37); cascada de borrado (AC-G19, AC-G34); `SESSION_EXPIRED`; UTF-8 sin BOM | done |
| T-G07 | dev-frontend | `js/games/gamesView.js` | UI-G01, UI-G02, UI-G03, UI-G04, ALG-G01, ALG-G05, REQ-G12, REQ-G14 | T-G03, T-G05 | `mountGames()`: 3 pestañas con `aria-selected`, stats en español (AC-G28), catálogo con búsqueda instantánea (debounce 300 ms, ≥2 chars) y avisos ALG-G05 (AC-G01, AC-G06), tarjetas (AC-G05), estados error/vacío (AC-G03) | done |
| T-G08 | dev-frontend | `js/games/gamesView.js` | UI-G05, ALG-G02, ALG-G04, REQ-G13, D-G06, D-G07 | T-G07 | Mi biblioteca: filtros combinables, 7 órdenes, contador, Steam sync con validación SteamID64 (AC-G12) y resumen (AC-G10, AC-G36), aviso sin red (AC-G13), favorito (AC-G14), filtros visibles (AC-G26, AC-G27) | done |
| T-G09 | dev-frontend | `js/games/gamesView.js` | UI-G06, ALG-G03, ALG-G06, ALG-G09, D-G13, REQ-G03, REQ-G05, REQ-G06, REQ-G07, REQ-G08 | T-G08 | Ficha `<dialog>`: metadatos (AC-G04), notas separadas, enlaces tienda/RAWG ocultos si null, guardado inmediato, horas con coma (AC-G16), partidas ±1 (AC-G15), fechas, nota 0–10 medios puntos (AC-G17), reseña spoiler (AC-G18), colecciones (AC-G19), caché 30 días (AC-G31), alta manual (AC-G08), aviso sin guardar (AC-G33) | done |
| T-G10 | dev-frontend | `js/games/gamesView.js` | UI-G07, UI-G08, ALG-G08, REQ-G09, REQ-G10, D-G04, D-G11 | T-G09 | Bloque DLCs: carga perezosa con `dlcsSyncedAt` y reintento si falla (AC-G20), contador «N de M» (AC-G21), filtros (AC-G22), fila completa, alta manual con notas → `userReview` (AC-G23), estados es | done |
| T-G11 | dev-frontend | `js/games/gamesView.js` | UI-G09, UI-G10, DB-G03, REQ-G02, REQ-G11 | T-G10 | Colecciones: crear/renombrar/describir/eliminar, recuento, filtrado; alta manual con validación es (AC-G08); AC-G19 | done |
| T-G12 | dev-frontend | `js/app.js` | UI-G01, REQ-D2 (MOD), REQ-D3 (MOD) | T-G11 | `#nav-games` alterna `#games-section` excluyente con películas y series, `aria-expanded`, `#app-empty` conservado; AC-G25 | done |
| T-G13 | devops | `firestore.rules` | SEC-G01, SEC-G02, SEC-G03, REQ-F2 (MOD) | — | `match /games/{document=**}` y `/game_collections` owner-only sin `isValid*`; resto intacto; dry-run sin errores; AC-G29, AC-G30 | done |
| T-G14 | devops | `firestore.indexes.json` | DB-G05, REQ-G15, REQ-F2 (MOD) | T-G13 | 6 índices compuestos de DB-G05 (`collectionGroup:"games"`), sin redundantes; dry-run sin errores | done (dry-run pendiente de proyecto activo; JSON validado) |
| T-G15 | tech-lead | `js/games/gamesState.js` (benchmark, sin cambios de API) | NFR-G01, ALG-G01, ALG-G02 | T-G05, T-G09 | Benchmark 500 docs: p95 ≤100 ms y render ≤1 s anotados en el PR; sin regresiones AC-G26, AC-G27, AC-G28 | done |
| T-G16 | dev-backend | `tests/games/gamesApiClient.test.mjs`, `tests/games/helpers.mjs` | REQ-G16, NFR-G07, AC-G01, AC-G02, AC-G05, AC-G06, AC-G12, AC-G13 | T-G01, T-G02 | Suite con `mock.module` y fetch falso: `NO_API_KEY` sin red, URLs con `key`/`dates`, mapeo de errores, additions 404 ⇒ `[]`, helpers Steam, `validateSteamId`; 14/14 en verde con `--experimental-test-module-mocks`; 2 rondas de fixes (guard `installFetchCounter` sin red, cero escrituras tras NETWORK en AC-G13) | done |
| T-G17 | tech-lead | `tests/games/gamesState.test.mjs` | REQ-G16, NFR-G07, AC-G09, AC-G11, AC-G15, AC-G16, AC-G17, AC-G24, AC-G26, AC-G27, AC-G28, AC-G37 | T-G05 | Suite sin red: etiquetas, `findDuplicateGame`, transiciones (idempotencia AC-G15), parsers con mensajes literales, filtros, 7 órdenes con nulls al final, stats exactas AC-G28, `normalizeGameDoc` (AC-G37) + límites «0»/«10»; 18/18 en verde | done |
| T-G18 | dev-backend | `tests/games/gamesRepository.test.mjs`, `tests/games/repository-helpers.mjs` | REQ-G16, NFR-G06, AC-G07, AC-G10, AC-G11, AC-G19, AC-G20, AC-G21, AC-G23, AC-G34 | T-G06 | Doble Firestore en memoria + `mock.module`: upsert, sync Steam, dedup, colecciones, import DLC en un lote, toggle, alta manual DLC, cascada, `SESSION_EXPIRED` en todos los puntos de entrada + cero lotes si NETWORK (AC-G13); 13/13 en verde; 2 rondas de fixes | done |
| T-G19 | code-reviewer | (solo lectura) `openspec/changes/games/*.md` + `git diff` | todos `*-G*` | T-G12, T-G14, T-G15, T-G16, T-G17, T-G18 | Auditoría sin hallazgos abiertos; cobertura AC-G01..AC-G37; cero inconsistencias de IDs; UTF-8 sin BOM | done |

## Cambio «steam-playtime» (horas Steam) — delta aprobado

Fuente de verdad: `openspec/changes/steam-playtime/specs-delta.md` (namespace
`SP`; MOD de API-G07 → API-SP01 y ALG-G04 → ALG-SP01). Micro-tareas de 1–2
ficheros, un solo escritor por fichero, dependencias explícitas. Reflejo de
`openspec/changes/steam-playtime/tasks.md` (SP-T01..SP-T06, pendientes). Specs
citadas por ID (`rg "API-SP01" openspec/changes/steam-playtime/`).
`syncSteamLibrary` no se modifica (su merge ya cumple ALG-SP01); el único
cambio de repositorio es el export nuevo `syncSteamPlaytime`.

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| SP-T01 | dev-backend | `js/games/gamesApiClient.js` | API-SP01, AC-SP1, AC-SP2, AC-SP3 | — | Adaptador lee `playtimeHours` y calcula `playtimeMinutes = Math.round(horas * 60)` (12,5 ⇒ 750; 0,1 ⇒ 6) con respaldo `playtime_forever` → `playtimeMinutes` sin reconvertir (90 ⇒ 90); sin fuente válida ⇒ 0, nunca `NaN`; mapeos `steamAppId`/`name`/`lastPlayedAt` ISO intactos | done |
| SP-T02 | dev-backend | `js/games/gamesRepository.js` | ALG-SP01, AC-SP4, AC-SP5, AC-SP6 | SP-T01 | Nuevo export `syncSteamPlaytime(gameId, steamId)`: sesión y ids validados, `fetchOwnedSteamGames`, coincidencia por `steamAppId` o `titleNormalized`, parche con `buildSteamMergePatch` (horas y última partida con máximo, `owned:true`, `steamAppId`) preservando `status`/`userRating`/`userReview`/`isFavorite`/`collectionIds`; devuelve `{ updated, playtimeMinutes }`; `syncSteamLibrary` intacto | done |
| SP-T03 | dev-frontend | `index.html`, `css/games.css` | UI-SP01 (AC-SP7) | — | Botón `game-detail-steam-sync` («Sincronizar horas con Steam») y área `game-detail-steam-sync-status` junto a `#game-detail-playtime-input` en `#game-detail`; estilos AA con foco visible | done |
| SP-T04 | dev-frontend | `js/games/gamesView.js` | UI-SP01 (AC-SP8..AC-SP10), D-G06 | SP-T02, SP-T03 | Cableado: SteamID64 de `localStorage` sin pedirlo; sin id ⇒ mensaje es-ES y cero peticiones; con id ⇒ `syncSteamPlaytime`, refresco del diálogo y biblioteca, horas con coma; guarda de ocupado y errores es-ES junto al campo | done |
| SP-T05 | qa-engineer | `tests/games/gamesApiClient.test.mjs`, `tests/games/gamesRepository.test.mjs`, `tests/games/gamesView.test.mjs` | AC-SP1..AC-SP6 | SP-T01..SP-T04 | Tests nuevos/actualizados de conversión, respaldo, mapeos, merge máximo, resumen y botón de la ficha; `node --test tests/games/*.test.mjs` en verde sin regresiones | done |
| SP-T06 | code-reviewer | (solo lectura) `openspec/changes/steam-playtime/*.md` + `git diff` | API-SP01, ALG-SP01, UI-SP01, NFR-SP01, AC-SP1..AC-SP10 | SP-T05 | Auditoría sin hallazgos abiertos, `AC-SP1..AC-SP10` con tarea propietaria, cero inconsistencias entre las dos tablas de tareas, UTF-8 sin BOM (APPROVED, 2 rondas: fixes LOW punto final/cap + patch en transacción; nota AC-SP7 cubierta en el test AC-SP10) | done |

## Estado

- BASE, P-1, P-2, P-3, P-3b y P-4 completados. Árbol podado y verificado.
- Delta `openspec/changes/movies/` auditado y aprobado (sin hallazgos
  residuales). T-M01..T-M14 completadas y sincronizadas en `tasks.md` raíz y en
  GitHub Issues (issues cerradas).
- Mapa de issues (cambio `movies`): T-M01=#81, T-M02=#80, T-M03=#84,
  T-M04=#88, T-M05=#85, T-M06=#87, T-M07=#90, T-M08=#91, T-M09=#92,
  T-M10=#93, T-M11=#94, T-M12=#86, T-M13=#89, T-M14=#95. Las issues bloqueadas
  llevan etiqueta `blocked` y se liberan cerrando su dependencia.
- Delta `openspec/changes/series/` completado: T-S01..T-S15 `done` en las tres
  tablas, mismas IDs de `specs-delta.md` citadas. Mapa de issues (cambio
  `series`): T-S01=#98, T-S02=#102, T-S03=#99, T-S04=#100, T-S05=#103,
  T-S06=#104, T-S07=#105, T-S08=#106, T-S09=#107, T-S10=#108, T-S11=#109,
  T-S12=#101, T-S13=#110, T-S14=#111, T-S15=#112. T-S04 (#100)
  completada, auditada (code-reviewer sin bloqueos, AC-S30 PASS) y cerrada;
  T-S05 (#103) y T-S06 (#104) liberadas con etiqueta `ready`. T-S12 (#101)
  completada (`match /series/{document=**}` + `series_collections`, dry-run
  compilado sin errores; code-reviewer sin bloqueos, AC-S27/S28 PASS) y
  cerrada; T-S13 (#110) liberada con etiqueta `ready`.
- T-S14 (#111) completada: auditoría final del delta `series` en 1 ronda de
  fixes (8 hallazgos: 4 MAJOR, 4 MINOR). Tech-lead añadió la tarea T-S15
  (NFR-S01, benchmark p95 ≤100 ms), AC-S33 (foco/ESC/AA en T-S05), AC-S34
  (selector manual de temporadas, ALG-S07/D-S14), AC-S35 (badge
  `series-card-rewatch`, UI-S04) y AC-S36 (computeCurrentEpisode más allá de
  la última temporada, ALG-S03); citó REQ-S01/S03-S11/S14 en sus tareas,
  sincronizó estados y corrigió la redacción del intro. Re-auditoría
  APPROVED sin hallazgos abiertos ni inconsistencias de IDs (AC-S01..AC-S36).
  Cerrada; T-S15 (#112) liberada con etiqueta `ready`.
- T-S15 (#112) completada: benchmark NFR-S01 en `js/series/seriesState.js`
  (sección interna no exportada: 500 docs sintéticos con LCG semillado,
  warmup + 20 reps, p95 nearest-rank, entrada `SERIES_BENCH=1`). Valores
  registrados: p95 = 1,63 ms (runs independientes 1,57-1,81 ms, presupuesto
  ≤100 ms) y render inicial de `#series-section` = 47,2 ms en Chrome
  headless con repository/tmdb stubbeados (presupuesto ≤1 s). Exported API
  intacta (20/20), import silencioso, suite completa 107/107 y
  AC-S24/S25/S26 12/12 PASS. 1 ronda de fixes (6 MINOR de code-reviewer:
  guard argv, muestras completas, sin fallback Date.now, géneros D-S08,
  comentario nearest-rank, cabecera de valores). Cerrada.
- T-S13 (#110) completada: 6 índices compuestos de DB-S05 con
  `collectionGroup:"series"` añadidos en `firestore.indexes.json` (+50 líneas),
  estructura previa preservada y sin índices redundantes; dry-run
  `firestore:indexes` sin errores; code-reviewer PASS sin rondas de fix.
  Cerrada; T-S14 (#111) liberada con etiqueta `ready`.
- T-S08 (#106) completada: ficha de serie completa y alta manual en
  `js/series/seriesView.js` (code-reviewer sin bloqueos tras 1 ronda de fixes;
  qa: AC-S04/S32/S11/S14/S15/S16/S22-selector/S29-caché/S08/S01/S06/S31 PASS
  dentro del alcance de T-S08; CRUD de colecciones y bloque de episodios
  quedan en T-S10/T-S09). Cerrada; T-S09 (#107) liberada con etiqueta `ready`.
- T-S09 (#107) completada: bloque de episodios (selector perezoso con caché,
  filas completas, marcado masivo en lote, filtros, diálogo de comentario con
  spoilers y borrado, degradación manual D-S14) en `js/series/seriesView.js`;
  code-reviewer sin bloqueos tras 1 ronda de fixes (refresco de temporadas
  registradas en series manuales, ALG-S07/D-S14); qa: AC-S17/S18/S20/S21 PASS.
  Cerrada; T-S10 (#108) liberada con etiqueta `ready`.
- Hallazgos de P-4 diferidos (no bloquean el núcleo): comentarios obsoletos en
  `js/config.js` (claves TMDB/Books/IGDB/Steam y refs a `cloudflare/` y
  `scripts/`), `js/firebase.js` (cita `db.js`) y `js/allowed-emails.js` (cita la
  spec 001 eliminada). `js/config.js` se conserva INTACTO por decisión del
  usuario; su limpieza se hará en la próxima fase de especificación.
- Árbol listo para prueba local en `http://localhost:5500` antes del reset de
  Git por el usuario.
- Delta `openspec/changes/games/` aprobado: T-G01..T-G19 añadidas a este
  fichero (estado `todo`) y en GitHub Issues con etiqueta `ready` para las
  tareas sin dependencias (T-G01, T-G02, T-G03, T-G05, T-G13) y `blocked`
  para las dependientes. Mapa de issues (cambio `games`): T-G01=#116,
  T-G02=#117, T-G03=#118, T-G04=#119, T-G05=#120, T-G06=#121, T-G07=#122,
  T-G08=#123, T-G09=#124, T-G10=#125, T-G11=#126, T-G12=#127, T-G13=#128,
  T-G14=#129, T-G15=#130, T-G16=#131, T-G17=#132, T-G18=#133, T-G19=#134.
  Las issues bloqueadas se liberan cerrando su dependencia.
- T-G04 (#119) completada: `css/games.css` creado (estilos de sección,
  pestañas, stats, tarjetas, grids responsivos, filas `dlc-row` con interruptor
  del toggle «owned», estados vacío/error y `#game-detail` con foco visible);
  prefijos `games-/game-/dlc-` aíslan el shell; contraste AA verificado con axe
  en Chrome headless (AC-G35 PASS-with-notes: 13,10:1 título del diálogo,
  5,77:1 peor caso sobre arte; `label-content-name-mismatch` del botón favorito
  diferido al cableado de T-G07). code-reviewer sin hallazgos en el fichero.
  Cerrada; sin dependientes pendientes de este nodo.
- T-G05 (#120) completada: `js/games/gamesState.js` con las 10 funciones puras
  y los 6 mapas de UI-G11; nulls al final, collación `es-ES`, media externa
  metacritic/10 o rawgRating*2, `normalizeGameDoc` sin undefined/NaN y sin
  escritura a Firestore. 1 ronda de fixes (1 MEDIUM + 4 LOW: cap de
  `completionCount` como no-op, rama idempotente `completed` solo estado,
  decremento a 0 con fallback `startedAt?"playing":"backlog"`, biblioteca vacía
  por longitud post-filtro, clamp de playtime ≤5.256.000). Re-review APPROVED;
  smoke de AC-G09/G11/G15/G16/G17/G24/G26/G27/G28/G37 PASS (suite completa en
  T-G17). Cerrada; liberadas #121 (T-G06), #122 (T-G07) y #132 (T-G17).
- T-G06 (#121) completada: `js/games/gamesRepository.js` con CRUD de juegos,
  DLCs y colecciones vía `auth.currentUser` (sin parámetros `uid`);
  `addFromRawg` upsert por `String(rawgId)` sin pisar campos personales,
  `addManual` sin red, `syncSteamLibrary` con `findDuplicateGame`, merge máximo
  de tiempo jugado/última partida y lotes ≤400 (`validateSteamId` antes de la
  red, batch DLC de 399 + op padre final), contadores DLC y `dlcsSyncedAt` en el
  mismo `writeBatch`, `ensureDetailCached` 30 días, backfill de docs heredados y
  cascada de borrado. 1 ronda de fixes (2 HIGH de code-reviewer:
  `DLC_BATCH_SIZE` 400→399 y `validateSteamId` en `syncSteamLibrary`).
  Re-review APPROVED; `node --check` OK; UTF-8 sin BOM. Cerrada; liberada #133
  (T-G18).
- T-G14 (#129) completada: 6 índices compuestos de DB-G05 con
  `collectionGroup:"games"` añadidos en `firestore.indexes.json`, estructura
  previa preservada y sin índices redundantes; JSON validado (23 índices, 0
  duplicados) y UTF-8 sin BOM. Dry-run no ejecutable por ausencia de proyecto
  activo en Firebase CLI (no hay `.firebaserc`); pendiente de proyecto activo.
  code-reviewer APPROVED sin hallazgos. Cerrada; sin dependientes liberados
  (T-G19 sigue bloqueada por T-G12, T-G15, T-G16, T-G17, T-G18).
- T-G07 (#122) completada: `js/games/gamesView.js` con `mountGames()`/
  `unmountGames()`: 3 pestañas con `aria-selected` y navegación por flechas,
  barra de stats en español (AC-G28, horas «1.234,5 h», medias con coma),
  catálogo con 3 listas (populares/mejor valoradas/recientes) + búsqueda
  instantánea (debounce 300 ms, ≥2 chars, token-guarded) con avisos ALG-G05
  verbatim (AC-G01, AC-G06), tarjetas vía `#game-card-template` con
  «Añadir»/«En biblioteca» (AC-G05), favorito en biblioteca (AC-G14),
  biblioteca con filtros/orden/contador (AC-G26, AC-G27), colecciones listadas
  (crear/renombrar/eliminar y «Ver juegos» deshabilitados, TODO T-G11),
  sincronización Steam con validación SteamID64 y resumen en es (AC-G10,
  AC-G12). Estados vacío/error en español (AC-G03). 2 rondas de fixes
  (1 MAJOR + 8 MINOR: cadenas ALG-G05 verbatim, notice status vs alert, guard
  de grid/colecciones, horas «123 h», stubs T-G09/T-G11). `node --check` OK;
  UTF-8 sin BOM. Cerrada; liberada #123 (T-G08).
- T-G07 (#122) ya estaba completada y auditada en `tasks.md`, pero el commit y
  el cierre en GitHub no se habían sincronizado: `js/games/gamesView.js` era
  untracked. Cerrada la issue y liberada #123 (T-G08) con etiqueta `ready`.
- T-G16 (#131), T-G17 (#132) y T-G18 (#133) completadas: suites de tests de
  `js/games/` en `tests/games/` (helpers + repository-helpers con doble
  Firestore en memoria y `mock.module`, patrón de `tests/series/`). Resultado:
  14/14 (apiClient), 18/18 (state) y 13/13 (repository), todas en verde. Dos
  rondas de fixes de code-reviewer (SESSION_EXPIRED en todos los puntos de
  entrada del repositorio, cero lotes/escrituras tras NETWORK AC-G13, mensajes
  literales AC-G16/AC-G17 con límites 0/10, guard de red
  `installFetchCounter`, aserción de cero llamadas AC-G20). Cerradas;
  T-G19 (#134) sigue `blocked` por T-G12 (#127) y T-G15 (#130).
- T-G13 (#128) completada: `match /games/{document=**}` (cubre juegos y DLCs
  anidados con una sola regla) y `match /game_collections/{id}` owner-only sin
  `isValid*`; matches y funciones previos intactos. Dry-run
  `firebase deploy --only firestore:rules --dry-run` compilado sin errores ni
  warnings; AC-G29 y AC-G30 PASS con emulador Firestore +
  `@firebase/rules-unit-testing` (13/13 checks). Cerrada; liberada #129 (T-G14).
- T-G08 (#123) completada: mi biblioteca de juegos en `js/games/gamesView.js`
  con filtros combinables (estado all/favorites, plataforma, owned, género,
  colección), «Limpiar filtros», 7 órdenes vía `sortGames`, contador
  «1 juego»/«N juegos» (AC-G26, AC-G27); Steam sync con SteamID64 en
  `localStorage` (`personal-tracker.steamId`, D-G06), validación local de 17
  dígitos antes de red con error en `#games-steam-id-error` sin petición
  (AC-G12), resumen por segmentos singular/plural en `#games-sync-status`
  (AC-G10, AC-G36), avisos es-ES en `#games-steam-warning` (AC-G13), favorito
  de tarjeta (AC-G14). 1 ronda de fixes (3 LOW de code-reviewer: fallback
  es-ES para errores no-GamesApiError, listener `change` redundante,
  `hydrateSteamId` valida con `extractSteamId`). Re-review APPROVED; qa:
  6/6 AC PASS; suites `tests/games/` 45/45 en verde. Cerrada; liberada #124
  (T-G09).
- T-G09 (#124) completada: ficha `<dialog id="game-detail">` en
  `js/games/gamesView.js`: metadatos RAWG, «Metacritic 87» y «RAWG 4,5»
  separados de la nota personal, enlaces tienda/RAWG ocultos si null (AC-G04),
  guardado inmediato de estado/favorito/owned/plataforma/tienda/horas/
  colecciones (D-G13), ±1 partida con planificadores ALG-G03 (AC-G15), horas
  con coma decimal (AC-G16), nota 0–10 con medios puntos (AC-G17), reseña con
  spoiler y «Mostrar reseña» (AC-G18), selector de colecciones (AC-G19),
  «Actualizar datos» con caché 30 días (AC-G31), alta manual con avisos es-ES
  (AC-G08) y «Cambios sin guardar» (AC-G33); fechas startedAt/completedAt/
  lastPlayedAt de solo lectura (el repositorio no expone escritor de fechas,
  sin cambios de API). 1 ronda de fixes (2 LOW: `tabindex="-1"` del título,
  `renderSpoilerState()` tras guardar; 1 MEDIUM descartado: `setPlaytime` ya
   parsea comas en el repositorio). Review APPROVED; qa: 9/9 AC PASS con nueva
   suite `tests/games/gamesView.test.mjs` (54/54 en verde). Cerrada; liberada
   #125 (T-G10).
- T-G10 (#125) completada: bloque DLCs en `js/games/gamesView.js` (el trabajo
  existía sin commitear en el árbol; auditado, corregido y verificado):
  carga perezosa con `dlcsSyncedAt` (0 peticiones al reabrir, AC-G20) con
  reintento «Buscar expansiones» y lista preservada en fallo, contador
  «N de M DLCs en propiedad» (AC-G21), filtros todos/en propiedad/pendientes
  de compra (AC-G22), filas con interruptor «owned», estado vía
  `DLC_STATUS_LABELS` (AC-G24), favorito, nota, comentario plegable y alta
  manual con notas → `userReview` (AC-G23); errores de toggle en el área del
  bloque (D-G04) y estados busy con etiquetas es + `aria-busy`. 1 ronda de
  fixes (1 MEDIUM + 2 LOW de code-reviewer: catch sin limpiar lista, error
  D-G04, busy distinguible). Re-review APPROVED; `node --check` OK; UTF-8 sin
  BOM; suites `tests/games/` 54/54 en verde. Cerrada; liberada #126 (T-G11).
- T-G11 (#126) completada: pestaña «Mis colecciones» en
  `js/games/gamesView.js` (5 stubs `TODO(T-G11)` eliminados): crear con
  validación «El nombre no puede estar vacío.», modo edición de nombre y
  descripción vía `updateCollection` («Guardar cambios» + «Cancelar» y Esc,
  patrón de `seriesView.js`), eliminar con confirmación «¿Eliminar la
  colección "X"? Los juegos no se borran.» y `deleteCollection`, recuento
  «N juego(s)» (AC-G19), clic «Ver juegos» → filtro de biblioteca +
  pestaña «Mi biblioteca» (UI-G09); `  games-manual-open` comparte handler con
  `games-manual-toggle` (AC-G08, UI-G10). 1 ronda de fixes (2 LOW de
  code-reviewer: `renderLibrary()` redundante y filtro fuera del guard del
  select). Review APPROVED; `node --check` OK; UTF-8 sin BOM; suites
  `tests/games/` 54/54 en verde. Cerrada; liberada #127 (T-G12).
- T-G12 (#127) completada: `#nav-games` cableado en `js/app.js` (patrón
  exclusivo de `#nav-movies`/`#nav-series`: `setActiveSection("games")`,
  `aria-expanded` sincronizado, `#app-empty` oculto/restaurado con su texto
  intacto, `mountGames`/`unmountGames` ligados a la visibilidad); el test
  `tests/series/ac-s23-nav-series.test.mjs` añade el doble de
  `js/games/gamesView.js` para la cadena transitiva. code-reviewer sin
  hallazgos de bloqueo (2 LOW: test AC-G25 dedicado —creado— y verificación de
  parseo, cubierta por la suite). qa: `tests/games/ac-g25-nav-games.test.mjs`
  nuevo 7/7 (AC-G25 completo, 0 errores de consola), AC-S23 7/7 y suite
  `tests/games/` 61/61 en verde. Cerrada; liberada #130 (T-G15).
- T-G15 (#130) completada: benchmark NFR-G01 en `js/games/gamesState.js`
  (sección interna no exportada, patrón T-S15: 500 docs sintéticos con LCG
  semillado, warmup + 20 reps, p95 nearest-rank, entrada `GAMES_BENCH=1`,
  salida en español). Valores: p95 `computeGamesStats` 1,38-1,73 ms,
  `filterGames` 5,09-5,16 ms, `sortGames` 10,50-10,70 ms (presupuesto
  ≤100 ms, 2 ejecuciones estables) y render inicial de `#games-section` con
  500 tarjetas = 34,5-40,7 ms en Chrome headless con repository/API
  stubbeados (presupuesto ≤1 s; harness ad-hoc en temp, no commiteado).
  API exportada intacta (35 exports, solo privados nuevos); suite
  `tests/games/gamesState.test.mjs` 18/18 en verde (sin regresiones
  AC-G26/G27/G28); UTF-8 sin BOM. Sin rondas de fix. Cerrada; liberada
  #134 (T-G19).
- T-G19 (#134) completada: auditoría final del delta `games` en 1 ronda de
  fixes (1 MEDIUM de sincronización de estados del delta + 2 LOW: waiver
  dry-run T-G14 anotado en #129 y en el Estado del delta; ficheros no
  seguidos `firestore-debug.log` y `run-next-issues.ps1` fuera del alcance).
  Re-auditoría: cobertura AC-G01..AC-G37 37/37 con tarea propietaria, cero
  IDs huérfanos, cero inconsistencias specs-delta/tasks, cero BOM ni tildes
  rotas. Cerrada.
- Delta `steam-playtime` creado (SP-T01..SP-T06, pendientes): namespace `SP`, MOD de API-G07/ALG-G04 y nuevo UI-SP01 (botón `game-detail-steam-sync`); sin cambios en `firestore.rules` ni índices.
- Delta `steam-playtime` completado (SP-T00..SP-T06 `done` en las dos
  tablas): SP-T00 dejó el andamiaje del delta; SP-T01 adaptó
  `playtimeHours` → `playtimeMinutes` (12,5 h ⇒ 750) con respaldo legacy
  `playtime_forever` y normalización ISO de `lastPlayedAt` (el proxy envía
  ISO y el adaptador antes lo descartaba a `null`), más cap 5.256.000 min;
  AC-SP1..AC-SP3 PASS.
- SP-T02 completada: `syncSteamPlaytime` construye el parche dentro de
  `transactGame` (merge-max de horas y última partida, `owned:true`,
  `steamAppId`) sin tocar `status`/`userRating`/`userReview`/`isFavorite`/
  `collectionIds`; `syncSteamLibrary` intacto; AC-SP4..AC-SP6 PASS.
- SP-T03 completada: botón «Sincronizar horas con Steam»
  (`#game-detail-steam-sync`) y área `#game-detail-steam-sync-status`
  junto a las horas de la ficha, con estilos AA y foco visible; AC-SP7
  PASS.
- SP-T04 completada: cableado en `js/games/gamesView.js` con el SteamID64
  de `localStorage` (cero peticiones si falta), refresco del diálogo y de
  la biblioteca con horas en coma, mensajes es-ES verbatim y guarda de
  ocupado (`disabled` + `aria-busy`); AC-SP8..AC-SP10 PASS.
- SP-T05 completada: suites `tests/games/` 76/76 en verde (apiClient 17,
  repository 19, state 18, ac-g25 7, gamesView 15), con la nota AC-SP7
  cubierta por el test AC-SP10.
- SP-T06 completada: auditoría final APPROVED tras 2 rondas (fixes LOW:
  punto final y cap, más parche dentro de la transacción). Commit local
  sin `git push` a petición del usuario; issues #135-#140 cerradas.
- Delta `openspec/changes/books/` aprobado: T-B01..T-B20 añadidas a este
  fichero (estado `todo`) y en GitHub Issues con etiqueta `ready` para las
  tareas sin dependencias (T-B01, T-B02, T-B03, T-B05, T-B14) y `blocked`
  para las dependientes. Mapa de issues (cambio `books`): T-B02=#146,
  T-B03=#147, T-B04=#148, T-B01=#149, T-B05=#150, T-B06=#151, T-B07=#152,
  T-B08=#153, T-B09=#154, T-B10=#155, T-B11=#156, T-B12=#157, T-B13=#158,
  T-B14=#159, T-B16=#160, T-B15=#161, T-B17=#162, T-B18=#163, T-B19=#164,
  T-B20=#165. Las issues bloqueadas se liberan cerrando su dependencia.
- Seguimiento «books-retry» creado a petición del usuario (29/11/2026) tras
  `ERR_CONNECTION_RESET` intermitente de Open Library: F-B01=#166 (`ready`)
  y F-B02=#167 (`blocked` por F-B01); filas añadidas bajo la sección books.
- F-B01 (#166) completada: reintento con backoff (≤2 extra, ~400/800 ms) solo
  para `NETWORK` por reset (código `ECONNRESET`/`ERR_CONNECTION_RESET` o
  mensaje «connection reset», incluido el reset al leer el body), timeout
  10 s por intento con `AbortController` fresco; sin reintento en 4xx/
  `PARSE`/`NO_API_KEY`/`ISBN_NOT_FOUND`/timeout y `retries:0` en el
  enriquecimiento de Google; códigos/mensajes y caché intactos. 2 rondas de
  fixes (3 MEDIUM + 4 LOW de code-reviewer; re-review APPROVED). Suites
  `tests/books/` 57/57 en verde. Cerrada; liberada #167 (F-B02) con `ready`.
- F-B02 (#167) completada: botón «Reintentar» en `books-catalog-error`
  (`data-book-role="catalog-retry"`, sin id nuevo) que repite la última
  acción del catálogo (búsqueda o chip) con busy `aria-busy` y
  «Reintentando…», ocultado al cargar/éxito y borrado en unmount; mensaje es
  verbatim intacto. 1 ronda de fixes (3 LOW: guard del botón tras
  unmount+remount, `searchToken` monotónico y 3 casos de test nuevos,
  `tests/books/f-b02-catalog-retry.test.mjs`, 9 casos en total; re-review
  APPROVED). Suites `tests/books/` 66/66 en verde. Cerrada; delta
  «books-retry» completado.
- T-B02 (#146) completada: verificación de `GOOGLE_BOOKS_API_KEY` en
  `js/config.js` (valor intacto); comentario revisado con origen (Google Cloud
  Console → Credentials), restricción por referrer y degradación con clave
  vacía; 1 ronda de fixes (1 MINOR: línea obsoleta «It works the same without
  a key…» eliminada). code-reviewer APPROVED; UTF-8 sin BOM. Cerrada;
  liberada #160 (T-B16, junto con T-B01).
- T-B01 (#149) completada: `js/books/booksApiClient.js` con el contrato exacto
  de specs-delta (10 exports + `BooksApiError`), enriquecimiento Google dentro
  de `searchBooks`/`lookupIsbn`, `catalogUrl` interno (API-B08), `fields` de
  API-B01/B02, portadas `?default=false`, 404 de edición ⇒ `null`, clave vacía
  ⇒ `NO_API_KEY` sin red a googleapis.com, timeout 10 s y caché ≤50.
  1 ronda de fixes (2 MINOR: campo `coverId` del summary API-B01 y escape de
  comillas en `subject:"…"` API-B02). Re-review APPROVED; `node --check` OK;
  UTF-8 sin BOM. Cerrada; liberada #160 (T-B16, junto con T-B02).
- T-B03 (#147) completada: `#nav-books` en `#app-nav` y esqueleto de
  `#books-section` con todos los IDs estables de UI-B01..UI-B10 (stats, 3
  pestañas, 15 chips de temáticas, filtros, alta manual, `<dialog
  id="book-detail">` con bloque «Notas y Citas» y 3 plantillas) + link a
  `css/books.css`; secciones previas y `#app-empty` intactos; 0 IDs
  duplicados; texto es-ES. `css/books.css` queda pendiente de T-B04 y el
   cableado de `#nav-books` de T-B13 (waivers de la revisión). Cerrada;
   liberada #148 (T-B04).
- T-B04 (#148) completada: `css/books.css` creado con estilos namespaced
  `books-/book-/note-` (pestañas, stats, chips de temáticas, `.book-card` con
  placeholder SVG «Sin portada» que nunca dibuja icono roto, grids responsivos,
  `.note-row`, estados vacío/error, `#book-detail` con anillo de foco).
  Contraste AA calculado (`--text` 15,9:1, peor caso 3,8:1 en borde fuerte);
  shell intacto (app/movies/series/games.css sin tocar); UTF-8 sin BOM.
  code-reviewer APPROVED; el render headless completo de la sección se verifica
  con la vista (T-B07/T-B09, waiver anotado). Cerrada; sin dependientes en
  este nodo.
- T-B05 (#153) completada: `js/books/booksState.js` puro (sin Firebase/DOM/red)
  con el contrato exacto: 11 funciones y 6 mapas (8 `SORT_OPTIONS`, 15
  `CATALOG_SUBJECTS {id,labelEs,query}`). Smoke en verde de AC-B13
  (idempotente), AC-B14, AC-B16, AC-B19 (tope 999), AC-B26, AC-B27, AC-B28
  (8 órdenes, nulls al final, collación es-ES), AC-B29 (520/9,0/9,0), AC-B41,
  AC-B36 y AC-B10 (precedencia de dedup); `node --check` OK. 1 ronda de fixes
  (1 MINOR: documentación explícita del default `Date.now()` en `resolveNow`,
  patrón gamesState). Cerrada; liberadas #151 (T-B06), #152 (T-B07) y
  #163 (T-B17).
- T-B14 (#159) completada: `match /books/{document=**}` owner-only sustituye a
  `books/{itemId}` (cubre `books` y `notes` anidados con una sola regla limpia
  sin `isValid*`), nuevo `match /book_collections/{id}` con la misma regla;
  matches y funciones previos intactos. Dry-run con waiver sin proyecto activo
   (patrón T-G14); sintaxis equilibrada y UTF-8 sin BOM. Cerrada; liberada
   #161 (T-B15).
- T-B15 (#161) completada: 6 índices compuestos de DB-B05 añadidos con
  `collectionGroup:"books"` (status/isFavorite x genreIds/collectionIds,
  combinación única y par), 23 índices previos y 3 `fieldOverrides`
  intactos, sin duplicados (29 índices en total). Dry-run sin proyecto
  activo (waiver patrón T-G14); JSON validado con `JSON.parse`, UTF-8 sin
  BOM. Cerrada; sin dependientes inmediatos (T-B20 la consume).
- T-B16 (#160) completada: `tests/books/helpers.mjs` con `mock.module`
  sobre `js/config.js` (clave vacía/presente) y fetch falso registrador,
  más `tests/books/booksApiClient.test.mjs` citando AC-B01/B02/B03/B06/
  B07/B42 (cero peticiones con clave vacía, `fields`+`limit=20`,
  `subject:`, mapeo 401/429/404/red/PARSE a `BooksApiError`, ISBN sin
  guiones, enriquecimiento Google con fallos tragados). 27/27 en verde
  con `--experimental-test-module-mocks`; 1 ronda de fixes (helper sin
  uso y aserción redundante eliminados); UTF-8 sin BOM. Cerrada.
- T-B06 (#151) completada: `js/books/booksRepository.js` con CRUD de
  `users/{uid}/books`, subcolección `notes` y `book_collections` vía
  `auth.currentUser` (sin parámetro `uid`, `SESSION_EXPIRED`); `addFromCatalog`
  con `findDuplicateBook` y merge sin campos personales (ids `ol-…`/`gb-…`),
  `addManual` sin red con `source:"manual"`; escrituras inmediatas vs bloque
  «Guardar» (ALG-B12), notas con validación ALG-B04, favorito/borrado
  inmediatos y carga perezosa; estanterías con dedup y limpieza en lotes ≤400;
  caché `metadataCachedAt` con refresco forzado (`ol-` y `gb-`); backfill de
  docs heredados y cascada de borrado. 1 ronda de fixes (1 MAJOR + 2 MINOR +
  1 LOW de code-reviewer). Re-review APPROVED; `node --check` OK; UTF-8 sin
  BOM. Cerrada; liberada #162 (T-B18).
- T-B07 (#150) completada: `js/books/booksView.js` con
  `mountBooks()`/`unmountBooks()`: 3 pestañas con `aria-selected` + roving
  tabindex y flechas, barra de stats con «—» en biblioteca vacía (AC-B29,
  AC-B41), catálogo con chips de temáticas (`data-subject` ⇒
  `browseBooksBySubject`, AC-B03) y búsqueda instantánea (debounce 300 ms,
  ≥2 chars, ISBN-10/13 a longitud completa, token guard), aviso
  `#books-gb-warning` con `role="status"` solo sin clave Google (AC-B01,
  AC-B42, 0 llamadas a googleapis), tarjetas vía `#book-card-template` con
  portada/★ externa (AC-B05), «Añadir» inmediato con `status:"to_read"` o
  «En biblioteca» desactivado (`findDuplicateBook` + `ensureLibrarySnapshot`
  para dedup completo, AC-B38), estados error/vacío en español con el
  formulario de alta manual operativo (AC-B06, AC-B07). Stubs inertes
  TODO(T-B08..T-B12). 1 ronda de fixes (1 MAJOR + 1 MINOR + 1 LOW). Re-review
  APPROVED; `node --check` OK; UTF-8 sin BOM. Cerrada; liberada #152 (T-B08).
- T-B18 (#162) completada: `tests/books/repository-helpers.mjs` (doble
  Firestore en memoria + `mock.module` de `js/firebase.js` y
  `js/books/booksApiClient.js`, patrón de `tests/games/`) y
  `tests/books/booksRepository.test.mjs` (13 tests: AC-B08/B09/B10+B38/B20/
  B23/B32 incl. caché caducada y manual 0 llamadas/B36/B39/NFR-B06 cascada
  5 notas en 1 lote/`SESSION_EXPIRED`). 40/40 en verde con
  `node --test --experimental-test-module-mocks "tests/books/*.test.mjs"`.
  1 ronda de fixes (2 MINOR + 2 LOW; hallazgo de caché de `loadNotes`
  descartado por spec). Cerrada.
- T-B17 (#163) completada: `tests/books/booksState.test.mjs` sin red con
  17 tests citando AC-B11..B14, B16, B19, B26..B29, B36, B40 y B41
  (etiquetas es, read idempotente, progreso null, tope 999, mensajes
  literales de parsers, filtros+limpiar, saga/ISBN, 8 órdenes con nulls
  al final y collación es-ES, stats exactas 520/9,0, guiones en vacío,
  progreso de tarjeta y backfill sin NaN). 17/17 en verde; revision
  APPROVED sin hallazgos; UTF-8 sin BOM. Cerrada.
- T-B08 (#152) completada: «Mi Biblioteca» en `js/books/booksView.js`
  (buscador con ISBN sin guiones, filtros combinables estado/favoritos/
  formato/propiedad/género/estantería con `filterBooks`, «Limpiar
  filtros», 8 órdenes con defecto «Fecha de añadido» vía `sortBooks`,
  contador «1 libro»/«N libros», favorito `aria-pressed` con
  `setFavorite`, badge «En propiedad», página rápida con `applyPage` y
  barra de progreso AC-B40; estados vacío/error es). 1 ronda de fixes
  (scopes de listeners por tarjeta, doc de tarjeta actualizado tras
  escribir, Enter sin botón, aviso es con input vacío). qa: AC-B26/
  B27/B28/B40 PASS; `node --check` OK; suites booksState 17/17 y
 booksApiClient 10/10 en verde; UTF-8 sin BOM. Cerrada; liberada #154
   (T-B09).
- T-B09 (#156) completada: ficha `<dialog id="book-detail">` en
  `js/books/booksView.js` (trabajo ya auditado en el árbol; commit y cierre
  sincronizados ahora): metadatos tolerantes a 404 de obra/edición (AC-B04),
  saga y «Ver en Open Library» ocultos si nulos, guardado inmediato de
  estado/propiedad/formato/página/relecturas/estanterías (AC-B15), progreso
  con clamp y error página>total (AC-B12, AC-B14), transición a `read`
  idempotente (AC-B13), «+1 relectura» tope 999 (AC-B19), nota 0–10 con
  medios puntos y coma (AC-B16), reseña con spoiler (AC-B17), favorito
  (AC-B18), «Actualizar datos» con `metadataCachedAt` (AC-B32), «Cambios sin
  guardar» (AC-B35), «Eliminar» con confirmación y foco inicial/ESC (AC-B34).
  1 ronda de fixes + ronda cosmética (fechas de solo lectura, input vacío ⇒
  `null` según ALG-B04, refresco honesto, foco antes de eliminar, aviso es
  para «Actualizar datos» en libros manuales). Cerrada; liberada #155
  (T-B10).
- T-B10 (#155) completada: bloque «Notas y Citas» en `js/books/booksView.js`
  (imports de `addNote`/`loadNotes`/`toggleNoteFavorite`/`deleteNote`,
  caché de sesión `notesCache` con una consulta por libro, carga perezosa
  solo al abrir la ficha con 0 consultas al renderizar la biblioteca
  AC-B39, error de carga + «Reintentar», contador «N notas», filtro local
  «Todas»/«Citas favoritas», validación ALG-B08/AC-B20 con
  `pageNumber:null` si vacía AC-B22, filas `.note-row` «p. 42»/«Sin página»,
  favorito `aria-pressed` y borrado inmediato fuera de «Guardar» ALG-B12,
  estados vacío/error es). 2 rondas de fixes de code-reviewer (guards de
  `bookId` capturado tras cada await con `notesCache.delete(bookId)` en
  caminos exitosos, reset de busy solo si `notesState` no cambió, campo
  `loaded` sin uso eliminado). Re-review APPROVED; `node --check` OK; UTF-8
   sin BOM. Cerrada; liberada #154 (T-B11).
- T-B11 (#154) completada: pestaña «Mis Estanterías» en `js/books/booksView.js`
  (el trabajo existía sin commitear en el árbol; auditado, corregido y
  verificado): crear con validación de nombre duplicado en español, renombrar
  y describir vía `renameCollection`, eliminar con confirmación en panel
  («Sí, eliminar»/«Cancelar») y limpieza de `collectionIds` en lote,
  recuento «N libros», «Ver libros» filtra la biblioteca vía
  `libraryFilters.collection`, multi-asignación desde la ficha con selección
  pendiente que nunca se reinicia al recargar (AC-B23); Esc a nivel de panel
  cancela borrado/edición; límites nombre ≤60/descripción ≤300 con mensajes
  es-ES. 2 rondas de fixes de code-reviewer (1 MAJOR + 2 MINOR + 2 LOW).
  qa: AC-B23 PASS (4/4 con Firestore en memoria); suites
  `tests/books/` 40/40 en verde; `node --check` OK; UTF-8 sin BOM.
  Cerrada; liberada #157 (T-B12). Adicionalmente liberada #164 (T-B19):
  sus dependencias T-B05 y T-B09 ya estaban cerradas.
- T-B12 (#157) completada: alta manual en `js/books/booksView.js` (stub
  TODO(T-B12) sustituido): título obligatorio con «El título es obligatorio.»
  en `books-manual-error` y cero escrituras (AC-B37); lookup por ISBN contra
  Open Library solo cuando se escribe ISBN (sin ISBN ⇒ cero peticiones,
  AC-B08); metadatos del lookup rellenan solo campos vacíos (los valores
  tecleados ganan); fallo de lookup ⇒ aviso es-ES en `books-isbn-error`
  (ALG-B05) y alta limpia operativa; defectos `to_read`/`null`; payload
  guarda ISBN normalizado sin guiones. 1 ronda de fixes (2 LOW).
   qa: AC-B08/AC-B37/ALG-B05 PASS; suites `tests/books/` 40/40 en verde;
   `node --check` OK; UTF-8 sin BOM. Cerrada; liberada #158 (T-B13).
- T-B13 (#158) completada: `#nav-books` cableado en `js/app.js` (patrón
  exclusivo de `#nav-movies`/`#nav-series`/`#nav-games`: `setActiveSection`
  con rama `books`, `aria-expanded` sincronizado, `#app-empty` oculto y
  restaurado con su texto intacto, `mountBooks`/`unmountBooks` ligados a la
  visibilidad, import estático de `booksView` sin errores de consola).
  qa: dobles de `booksView` añadidos a `tests/games/ac-g25-nav-games.test.mjs`
  y `tests/series/ac-s23-nav-series.test.mjs` (patrón T-G12), test nuevo
  `tests/books/ac-b24-nav-books.test.mjs` 7/7 (AC-B24 completo); combinado
  games 87/87, series 107/107, books 47/47 (241/241 en verde). Cerrada;
  liberada #164 (T-B19) junto con T-B15..T-B18 ya cerradas.
- T-B19 (#164) completada: benchmark NFR-B01 en `js/books/booksState.js`
  (sección interna no exportada, patrón T-S15/T-G15: 500 docs sintéticos con
  LCG semillado, warmup + 20 reps, p95 nearest-rank, entrada `BOOKS_BENCH=1`,
  salida en español). Valores registrados: p95 `computeBooksStats` 2,07 ms,
  `filterBooks` 7,48 ms, `sortBooks` 16,59 ms (presupuesto ≤100 ms). Render
  inicial de `#books-section` ≤1 s verificado por QA en el hito AC-B24.
  API exportada intacta; suites `tests/books/` 47/47 en verde (sin
  regresiones AC-B26, AC-B27, AC-B28); `node --check` OK; UTF-8 sin BOM.
  Cerrada; liberada #165 (T-B20, última del delta).
- T-B20 (#165) completada: auditoría final del delta `books` en 1 ronda de
  fixes (1 MAJOR de sincronización de estados del delta + 2 MINOR de cita de
  AC-B22; root corregida en 67330dd y delta en c9cc243). Re-auditoría
  APPROVED: cobertura AC-B01..AC-B42 42/42 con tarea propietaria en las dos
  tablas, cero IDs huérfanos, cero inconsistencias specs-delta/tasks,
  `firestore.rules` con matches `books`/`book_collections` owner-only y sin
  funciones `isValid*`, 6 índices compuestos de DB-B05 verificados (29 en
  total, sin duplicados), API exportada de `booksApiClient`/`booksState`
  intacta (benchmark interno de T-B19 no exporta nada) y cero BOM/tildes
  rotas. Cerrada; delta `books` completo.
- Delta `openspec/changes/vinyls/` aprobado: T-V01..T-V21 añadidas a este
  fichero (estado `todo`) y en GitHub Issues con etiqueta `ready` para las
  tareas sin dependencias (T-V01, T-V02, T-V03, T-V05, T-V14) y `blocked`
  para las dependientes. Mapa de issues (cambio `vinyls`): T-V01=#168,
  T-V02=#169, T-V03=#170, T-V04=#171, T-V05=#172, T-V06=#173, T-V07=#174,
  T-V08=#175, T-V09=#176, T-V10=#177, T-V11=#178, T-V12=#179, T-V13=#180,
  T-V14=#181, T-V15=#182, T-V16=#183, T-V17=#184, T-V18=#185, T-V19=#186,
  T-V20=#187, T-V21=#188. Las issues bloqueadas se liberan cerrando su
  dependencia.
- T-V09 (#176) completada: ficha `<dialog id="vinyl-detail">` en
  `js/vinyls/vinylsView.js` (stub TODO(T-V09) sustituido, +1461/−94):
  `openDetail` con esqueleto y estado de error «No se pudieron cargar los
  datos del vinilo.» tolerante a 404 (AC-V04), fila sello/catno oculta si
  ambos null, enlaces Discogs/MusicBrainz solo con `catalogUrl`; escrituras
  inmediatas de estado/favorito/Goldmine/estanterías (AC-V15, AC-V18) con
  `acquiredAt`=hoy idempotente al pasar a `owned` (AC-V11); «Guardar» vía
  `parsePrice`/`parseUserRating` + `updatePersonal` (AC-V12, AC-V16, AC-V17);
  nota 0–10 con medios puntos y coma decimal; «Actualizar datos» con
  `ensureDetailCached({force:true})` y `metadataCachedAt` (AC-V32); «Editar»
  reutiliza `editingVinylId`/`handleManualSubmit` sobre `#vinyl-edit` +
  `updateVinyl`; «Eliminar» con `window.confirm` (fallback false) +
  `deleteVinyl`; aviso «Cambios sin guardar» (AC-V35); foco inicial en
  `vinyl-detail-status` con fallback al título y restauración de foco en
  ESC/cierre (AC-V34); `setupDetail()` en `mountVinyls` con limpieza en
  `unmountVinyls`. 1 ronda de fixes (1 MAJOR de imports muertos + 3 MINOR:
  fallback de borrado, foco inicial, DRY del estado de error). QA:
  `tests/vinyls/vinylsDetail.test.mjs` 15 tests cubriendo los 11 ACs
  (patrón extract/fake-DOM); suite `tests/vinyls/*.test.mjs` 55/55.
  `node --check` OK; UTF-8 sin BOM. Cerrada; liberada #177 (T-V10).
- T-V02 (#169) completada: `DISCOGS_TOKEN = ""` bajo `GOOGLE_BOOKS_API_KEY`
  con comentarios de origen y degradación; resto de claves intactas; sin
  rondas de fix. Waiver documentado: el valor de `GOOGLE_BOOKS_API_KEY`
  llegó ya rotado en el working tree (cambio local preexistente a la tarea,
  presente antes de editar el fichero) y se preserva sin revertir; pendiente
  de confirmación del usuario. Cerrada; liberada #183 (T-V16, junto con
  T-V01).
- T-V01 (#168) completada: `js/vinyls/vinylsApiClient.js` con el contrato
  exacto de specs-delta (Discogs opcional por token, MusicBrainz con cola
  serializada ≥1000 ms y `User-Agent: PersonalTracker/${APP_VERSION}`,
  enrutado barcode/catno/q, fallback silencioso, `VinylsApiError`,
  `attachCoverDataUrl` 500×500 JPEG con guardia ≤900 KB, timeout 10 s,
  caché ≤50). 1 ronda de fixes (1 MINOR de User-Agent); el MAJOR de la
  1ª revisión se descartó como falso positivo (la clave de Google Books ya
  difería de HEAD antes de la tarea). Re-review APPROVED. Cerrada.
- T-V03 (#170) completada: `#nav-vinyls` y esqueleto completo de
  `#vinyls-section` (stats, 3 pestañas, buscadores, filtros, grids,
  `#vinyl-detail` con «Notas del Vinilo» y «Tracklist», `#vinyl-edit` con
  previsualización de portada y editor) con 131/131 IDs de UI-V01..V11 y
  link a `css/vinyls.css`; secciones previas y `#app-empty` intactos
  byte a byte; charset primero; UTF-8 sin BOM. 1 ronda de fixes (2 MINOR
   de maxlengths; 2 LOW con waiver). Cerrada; liberada #171 (T-V04).
- T-V04 (#171), T-V05 (#172) y T-V14 (#181) completadas: el trabajo existía
  en el árbol sin commitear (css/vinyls.css y js/vinyls/vinylsState.js
  untracked, firestore.rules modificado); auditado y verificado por QA
  (node --check OK, exports y mapas completos, BOM/mojibake cero, reglas
  owner-only sin isValid* con llaves 81/81, selectores de css/vinyls.css
  completos). Issues cerradas y liberados los dependientes #173 (T-V06),
   #174 (T-V07) y #182 (T-V15) con etiqueta ready. Commit local sin
   git push a petición del usuario.
- T-V06 (#173) completada: `js/vinyls/vinylsRepository.js` con CRUD de
  `users/{uid}/vinyls`, `…/vinyls/{vinylId}/notes` y `vinyl_collections` vía
  `auth.currentUser` (SESSION_EXPIRED), `addFromCatalog` con
  `findDuplicateVinyl` y merge sin campos personales (docs `dg-…`/`mb-…`),
  `addManual` sin red, `setOwnershipStatus` idempotente con `acquiredAt`,
  escrituras inmediatas vs bloque «Guardar», notas con defecto
  `listening`/`serverTimestamp`, pines/favoritos/borrados inmediatos,
  `loadNotes` perezoso, estanterías con dedup y limpieza en lotes ≤400,
  caché `metadataCachedAt`, backfill, cascada en 1 lote y `decadeId`
  recalculado. 1 ronda de fixes (2 LOW: ensureDetailCached tolerante,
  createCollection en transacción). Re-review APPROVED; `node --check` OK;
  UTF-8 sin BOM. Cerrada; liberada #185 (T-V18).
- T-V07 (#174) completada: `js/vinyls/vinylsView.js` con `mountVinyls()`/
  `unmountVinyls()`: 3 pestañas con `aria-selected` + roving tabindex, stats
  es-ES vía `computeVinylsStats` (AC-V29/V33/V41, «—» en vacío), catálogo con
  búsqueda instantánea (debounce 300 ms, ≥2 chars, código 8-14 dígitos a
  longitud completa con debounce, token guard), aviso `vinyls-mb-warning`
  `role="status"` sin token (AC-V01), tarjetas vía plantilla con
  portada/placeholder/onerror (AC-V02/V05), alta inmediata con defaults
  AC-V09 o «En colección» desactivado (AC-V38), estados es y alta manual
  operativa (AC-V06/V08); stubs inertes TODO(T-V08..T-V12). 1 ronda de fixes
  (1 LOW: debounce del código de barras). Re-review APPROVED; `node --check`
  OK; UTF-8 sin BOM. Cerrada; liberada #175 (T-V08).
- T-V15 (#182) completada: 4 índices compuestos de DB-V05 con
  `collectionGroup:"vinyls"` añadidos en `firestore.indexes.json` (33 en
  total, 29 previos y 3 fieldOverrides intactos, sin duplicados). Dry-run con
  waiver sin proyecto activo (patrón T-B15); JSON validado; UTF-8 sin BOM.
  code-reviewer APPROVED. Cerrada; T-V21 (#188) sigue bloqueada.
- T-V13 (#180) cerrada: el cableado de `#nav-vinyls` ya estaba en el árbol y
  auditado; re-verificado hoy (suites vinyls 72/72, navegación ac-g25/ac-s23/
  ac-b24 21/21, `node --check` OK vía QA, UTF-8 sin BOM). Liberadas #184
  (T-V17), #186 (T-V19) y #187 (T-V20) con etiqueta ready.
- T-V19 (#186) completada: `tests/vinyls/ac-v24-nav-vinyls.test.mjs` (patrón
  `ac-b24`): 7/7 en verde con `#nav-vinyls` mostrando `#vinyls-section` y
  ocultando las 4 secciones previas (AC-V24), `#app-empty` restaurado con su
  texto intacto (AC-V25), `aria-expanded` sincronizado, contadores
  mount/unmount y 0 errores de consola. code-reviewer APPROVED sin hallazgos;
  suite `tests/vinyls/` 92/92; UTF-8 sin BOM. Cerrada; T-V20 (#187) queda
  ready (dependencias T-V05/T-V09/T-V13 cerradas); T-V21 sigue bloqueada.
- T-V17 (#184) completada: `tests/vinyls/vinylsState.test.mjs` con 13 tests
  sin red citando AC-V10/V12/V13/V16/V26/V27/V28/V29/V33/V36/V41 (etiquetas
  es, `parsePrice` con coma y negativos, medios puntos, dedup en orden
  estricto, filtros+limpiar, búsqueda sello/catno/barcode/tracklist, 7
  órdenes con nulls al final y collación es-ES, stats exactas AC-V29,
  moneda `12.345,50 €` (AC-V33, ejemplo 1.234,50 requiere ICU de 5+ dígitos),
  «—» en colección vacía, `normalizeVinylDoc` sin NaN). 1 ronda de fixes
  (1 LOW: bucle redundante de Goldmine eliminado). code-reviewer APPROVED;
  suite `tests/vinyls/` 85/85 en verde; UTF-8 sin BOM. Cerrada; sin
  dependientes liberados (T-V21 sigue bloqueada por T-V19 y T-V20).
- T-V08 (#175) completada: pestaña «Mi Colección» en `js/vinyls/vinylsView.js`
  (stub TODO(T-V08) sustituido): buscador (artista/título/sello/catno/barcode
  sin guiones/canción del tracklist) con debounce 300 ms y token guard,
  filtros combinables (estado all/favoritos, formato, década, estantería),
  «Limpiar filtros», 7 órdenes vía `sortVinyls` con defecto «Fecha de
  añadido», contador «1 vinilo»/«N vinilos», favorito `aria-pressed` vía
  `setFavorite` con aviso es en fallo, badges de estado/precio/formato
  (AC-V14); estanterías vía `subscribeCollections`/`listCollections`;
  `clearCards` dividido (`clearCatalogCards`) para no vaciar el catálogo.
  1 ronda de fixes (2 MEDIUM + 2 LOW: texto exacto de `vinyls-collection-empty`,
  «Todos» en formato vs «Todas» en década/estantería, `FORMAT_FILTER_OPTIONS`
  derivado de `VINYL_FORMAT_LABELS`, comentario BARCODE_MAX_DIGITS). Re-review
  APPROVED; `node --check` OK; UTF-8 sin BOM. Cerrada; liberada #176 (T-V09).
- T-V16 (#183) completada: `tests/vinyls/helpers.mjs` (mock.module sobre
  `js/config.js` con token vacío/presente, fetch falso registrador con
  save/restore de `globalThis.fetch`) y `tests/vinyls/vinylsApiClient.test.mjs`
  (22 tests): token vacío ⇒ 0 peticiones a api.discogs.com (AC-V01), URLs con
  `type=release`/`per_page=20`/`fmt=json` (AC-V02), enrutado barcode/catno/q
  (AC-V03), mapeo 401/429/404/red/PARSE a `VinylsApiError`, fallback silencioso
  Discogs→MusicBrainz incluido PARSE (AC-V06), cola ≥1000 ms con tolerancia de
  temporizador (AC-V07), guardia ≤900 KB (AC-V42) y 404 ⇒ null. 2 rondas de
  fixes (restore de fetch NFR-V07 + 4 MINOR). Suite combinada 40/40 en verde.
  Cerrada; sin dependientes inmediatos (T-V21 la consume).
- T-V18 (#185) completada: `tests/vinyls/repository-helpers.mjs` (doble
   Firestore en memoria + mock.module de `js/firebase.js` y
   `js/vinyls/vinylsApiClient.js`, patrón `tests/books/`) y
   `tests/vinyls/vinylsRepository.test.mjs` (16 tests): alta manual sin red
   (AC-V08), defaults `dg-…`/`mb-…` (AC-V09), dedup con merge (AC-V10),
   transición `acquiredAt` idempotente (AC-V11), inmediatas vs «Guardar»
   (AC-V15), nota con `serverTimestamp()` (AC-V20), estanterías con limpieza en
   lote (AC-V23), caché `metadataCachedAt` sin 2ª llamada en 10 reaperturas
   (AC-V32), backfill (AC-V36), notas perezosas 0 consultas (AC-V39), cascada
   de notas en 1 lote (NFR-V06) y `SESSION_EXPIRED`. 1 ronda de fixes (happy
   path rename/update AC-V23 + bucle AC-V32; LOW export `DAY_MS` eliminado).
   Suite combinada 40/40 en verde. Cerrada; sin dependientes inmediatos
   (T-V21 la consume).
- T-V20 (#187) completada: benchmark NFR-V01 en `js/vinyls/vinylsState.js`
   (sección interna no exportada, patrón T-S15/T-G15/T-B19: 500 docs
   sintéticos con LCG semillado, warmup + 20 reps, p95 nearest-rank, entrada
   `VINYLS_BENCH=1`, salida en español). Valores registrados: p95
   `computeVinylsStats` 2,97 ms, `filterVinyls` 18,87 ms, `sortVinyls`
   21,57 ms (presupuesto ≤100 ms) y render inicial de `#vinyls-section` con
   500 tarjetas = 775-775,5 ms en Chrome headless con repository/API
   stubbeados (presupuesto ≤1 s; harness ad-hoc en temp, no commiteado).
   API exportada intacta; suite `tests/vinyls/vinylsState.test.mjs` 13/13 en
   verde (sin regresiones AC-V26, AC-V27 ni AC-V28); `node --check` OK; UTF-8
   sin BOM. 1 ronda de fixes (1 LOW de code-reviewer: `complete` compara con
   el parámetro `repetitions` y no con la constante). Re-review APPROVED.
   Cerrada; liberada #188 (T-V21, última del delta). Sincronizados además los
   estados obsoletos de T-V06..T-V10 y T-V15..T-V19 en
   `openspec/changes/vinyls/tasks.md`.
- T-V21 (#188) completada: auditoría final del delta `vinyls` APPROVED sin
   rondas de fix. Cobertura AC-V01..AC-V42 42/42 con tarea propietaria en las
   dos tablas; cero inconsistencias de IDs entre specs-delta y las dos tablas;
   reglas owner-only de `vinyls`/`vinyl_collections` sin `isValid*`
   verificadas; cero BOM/mojibake; el diff pendiente del delta
   (sincronización de estados T-V01/T-V09) consistente con la raíz. Waivers
   vigentes: AC-V30/AC-V31 (reglas desplegadas), AC-V34 + «render ≤1 s»
   (documentados en el PR) y dry-run de T-V14/T-V15 (patrón T-G14). Cerrada;
   delta `vinyls` completo. Sin más issues listas en GitHub.
- Delta `openspec/changes/proxy-unificado/` aprobado (30/11/2026, tras 1 ronda
  de fixes de spec-review: 2 HIGH + 6 MED + 2 LOW): T-PX01..T-PX09 añadidas a
  este fichero (estado `todo`) y en GitHub Issues con etiqueta `ready` para
  T-PX01 y `blocked` para las dependientes (cadena única de
  `cloudflare/proxy/src/index.js`). Mapa de issues (cambio `proxy-unificado`):
  T-PX01=#189, T-PX02=#190, T-PX03=#191, T-PX04=#192, T-PX05=#193,
  T-PX06=#194, T-PX07=#195, T-PX08=#196, T-PX09=#197. Las issues bloqueadas
  se liberan cerrando su dependencia. Bloqueante de negocio
  (SEC-PX07/AC-PX26): revocar/rotar el token de Discogs comprometido en
  e57a2f9 antes de desplegar el cambio de cliente.
- T-PX01 (#189) completada: scaffolding `cloudflare/proxy/` con
  `wrangler.toml` (name `personal-tracker-proxy`, main `src/index.js`,
  compatibility_date 2026-11-01, `[vars] ALLOWED_ORIGIN` placeholder
  documentado, secretos solo por nombre) y `src/index.js` ESM en JS plano sin
  dependencias: `export default { fetch }` con dispatch por path, health
  `GET /` (API-PX01) y stubs 404 `Ruta no encontrada.` para `/login`,
  `/callback`, `/owned`, `/igdb/*` y `/discogs/*` con `TODO(T-PX02..T-PX05)`;
  CORS fail-closed con parseo de `ALLOWED_ORIGIN` (SEC-PX03) y log sin objeto
  de error (SEC-PX04, 1 hallazgo LOW de code-reviewer). `node --check` OK;
  UTF-8 sin BOM. Waiver: `npx wrangler deploy --dry-run` no ejecutado en el
  agente (solo devops); verificar antes de desplegar. Cerrada; liberada #190
  (T-PX02).
- T-PX02 (#190) completada: rutas Steam en `cloudflare/proxy/src/index.js`
  (305 líneas). `/login` 302 a Steam OpenID con `openid.return_to` =
  callback del primer origen de `ALLOWED_ORIGIN` y `openid.realm` igual
  (API-PX02, AC-PX03); `/callback` reenvía los `openid.*` con
  `openid.mode=check_authentication`, acepta solo `is_valid:true`, extrae el
  SteamID64 con `/(\d{17})$/` de `openid.claimed_id` y redirige a
  `{primer origen}/#steamid={id}` (401/400/502 con los textos es de
  API-PX03); `/owned` con `trim()`+`^\d{17}$` ⇒ 400 antes de tocar la red
  (ALG-PX01), 500 `Falta STEAM_API_KEY en el Worker.` (AC-PX07), 502
  `No se pudo contactar con Steam.`/`Respuesta no válida de Steam.` y 200
  `{total, games[{appid,name,playtimeHours,lastPlayedAt}]}` con la
  normalización idéntica al original (AC-PX06, AC-PX24: paridad verificada
  función a función). 1 ronda de fixes (1 MAJOR: `return_to` del usuario sin
  validar eliminado —vector de open-redirect del original— con
  `openid.return_to` fijo al callback propio según API-PX02; `realm` sobre
  `primaryOrigin`; helper muerto `steamidFromIdentity` eliminado). Las
  divergencias respecto al original en `/callback` y `/owned` están
  respaldadas por IDs (API-PX03, API-PX04, API-PX08, ALG-PX02, NFR-PX05).
  `node --check` OK; UTF-8 sin BOM; sin `git push`. Cerrada; liberada #191
  (T-PX03) con etiqueta `ready`.
- T-PX03 (#191) completada: ruta IGDB en `cloudflare/proxy/src/index.js` —
  passthrough siempre POST a `api.igdb.com/v4/{path}` con `Client-ID` +
  `Authorization: Bearer` de los secrets `IGDB_CLIENT_ID`/`IGDB_CLIENT_SECRET`,
  body y query reenviados verbatim sin re-serializar (NFR-PX04/AC-PX25),
  caché del token Twitch en memoria con single-flight, expiración
  `expires_in - 60` y TTL por defecto de 300 s si falta (1 fix LOW),
  `/igdb/` sin path ⇒ 400 `Ruta IGDB no válida.` antes de la config, 500
  `Falta la configuración de IGDB en el Worker.`, 502 `No se pudo autenticar
  con IGDB.`/`No se pudo contactar con IGDB.` (API-PX05, AC-PX08..AC-PX10),
  errores text/plain utf-8 es-ES (API-PX09) y cero secretos en
  respuestas/logs (ALG-PX04). El trabajo existía sin commitear en el árbol;
  code-reviewer APPROVED (1 ronda: 1 LOW) y qa PASS (AC-PX08/PX09/PX10/PX25
  con fetch simulado en harness ad-hoc). AC-PX23 con waiver: el bloque
  `IGDB_PROXY_URL` de `js/config.js` es preexistente, congelado por el
  usuario en P-4, y su retirada es propiedad de T-PX06 (AC-PX16); T-PX03 no
  añade ninguna referencia nueva en `js/`. `node --check` OK; UTF-8 sin BOM.
  Cerrada; liberada #192 (T-PX04) con etiqueta `ready`.
- T-PX04 (#192) completada: ruta `/discogs/*` en `cloudflare/proxy/src/index.js`
  con `handleDiscogs`: lista blanca ALG-PX03 (`/discogs/database/search`,
  `/discogs/release/{n}`, `/discogs/releases/{n}`; cualquier otro subpath o
  `/discogs/` ⇒ 400 `Ruta Discogs no válida.` sin tocar `env` ni upstream),
  métodos GET/POST/PUT/DELETE (405 el resto), 500 `Falta DISCOGS_TOKEN en el
  Worker.` tras validar path/método, passthrough a `api.discogs.com` con
  `Authorization: Discogs token=` del secret y User-Agent propio, query
  reenviada, cuerpo propagado byte a byte con Content-Type del upstream
  (NFR-PX04), 401/404/429 con el mismo status (AC-PX12) y 502 es-ES sin
  loguear el objeto de error (SEC-PX04); el token jamás aparece en respuestas
  ni logs. 1 ronda de fixes (MAJOR de URL: el prefijo `/discogs` llegaba al
  upstream; corregido con el patrón de `handleIgdb`). code-reviewer APPROVED;
  qa 8/8 en harness ad-hoc con fetch simulado (AC-PX11/PX12, CORS
   fail-closed y smoke de rutas previas incluidos). `node --check` OK; UTF-8
   sin BOM. Cerrada; liberada #193 (T-PX05) con etiqueta `ready`.
- T-PX05 (#193) completada: CORS fail-closed con lista blanca exact-match
   (`ALLOWED_ORIGIN`), OPTIONS 204, `fetchWithTimeout` 10 s en los 5 fetch
   salientes y cero filtración de secretos; code-reviewer APPROVED; qa 73/73
   con fetch simulado (AC-PX13 26, AC-PX14 35, AC-PX15 12). Cerrada; liberadas
   #194 (T-PX06) y #197 (T-PX09) con etiqueta `ready`.
- T-PX06 (#194) completada: `PROXY_URL` canónico en `js/config.js` con
   `STEAM_PROXY_URL = PROXY_URL` como alias deprecado (D-PX08; AC-PX16);
   `IGDB_PROXY_URL` y `DISCOGS_TOKEN` retirados (0 apariciones en `js/`, 0
   llamadas del navegador a `api.discogs.com`); cliente de vinilos enruta
   Discogs vía `{PROXY_URL}/discogs/...` sin `Authorization` (API-PX11,
   AC-PX17) y MusicBrainz/CAA directos; `PROXY_URL` vacío ⇒ `NO_TOKEN` antes
   de construir URL y 0 fetch. Touch-up declarado de comentario en
   `js/vinyls/vinylsView.js` (LOW del review). code-reviewer APPROVED sin
   hallazgos (waiver: `tests/vinyls/helpers.mjs` aún con `DISCOGS_TOKEN`,
   migración de T-PX08). Smoke AC-PX16/AC-PX17 PASS; `node --check` OK;
   UTF-8 sin BOM; commit local sin `git push`. Cerrada; liberada #195
    (T-PX07) con etiqueta `ready`.
- T-PX07 (#195) completada: `DISCOGS_TOKEN`/`IGDB_PROXY_URL` ausentes de
   `js/` (0 apariciones, retirada de T-PX06) y nota de rotación
   SEC-PX07/AC-PX26/REQ-PX11 añadida en `js/config.js` junto a `PROXY_URL`
   (+8 líneas, solo comentario): token de `e57a2f9` comprometido,
   revocar/rotar en Discogs ANTES de desplegar, valor nuevo solo vía
   `wrangler secret put DISCOGS_TOKEN`, BFG/filter-repo opcional con la
   rotación como mitigación aceptada, sin imprimir el valor. Exports y
   valores byte-idénticos (REM-PX01); AC-PX18 verificado en
   `js/vinyls/vinylsApiClient.js` sin tocar el fichero (NO_TOKEN antes de
   construir URL, 0 fetch); AC-PX21 UTF-8 sin BOM sin mojibake;
   code-reviewer APPROVED sin hallazgos. Waivers: rotación real pendiente
   de confirmación del usuario antes del despliegue; migración de
   `tests/vinyls/*` (AC-PX18 en tests) es de T-PX08. Commit local sin
   `git push`. Cerrada; liberada #196 (T-PX08) con etiqueta `ready`
    (dependencias T-PX06 y T-PX07 cerradas).
- T-PX08 (#196) completada: `tests/vinyls/` migrados fuera de `DISCOGS_TOKEN`
   (doble de config a `PROXY_URL` con espejo `STEAM_PROXY_URL`, URLs de Discogs
   a `{PROXY_URL}/discogs/...` sin `Authorization`, AC-V01 con 0 peticiones a
   Discogs y a PROXY_URL) y suite nueva `tests/proxy/proxyWorker.test.mjs`
   (25 tests offline con fetch simulado cubriendo AC-PX02..AC-PX15, reloj falso
   en AC-PX09 con 1 sola llamada de token). code-reviewer APPROVED tras 1 ronda
   de fixes (4 LOW: `isDiscogsUrl` con origen, `isProxyUrl` contra la config
   cargada, conteo exacto AC-PX15, aserción tautológica AC-PX13). Suites:
   `tests/vinyls/` 93/93 y `tests/proxy/` 25/25 en verde; cero `DISCOGS_TOKEN`
   en `tests/vinyls/`; UTF-8 sin BOM; sin `git push`. Cerrada; T-PX09 (#197)
   sigue `ready` (su dependencia T-PX05 ya cerrada); delta pendiente solo de
   T-PX09 y de la rotación del token (SEC-PX07/AC-PX26) antes del despliegue.
 - T-PX09 (#197) completada: `cloudflare/proxy/README.md` (179 líneas, es-ES,
   UTF-8 sin BOM) con despliegue `npx wrangler deploy` (+`--var
   ALLOWED_ORIGIN:...`, URL resultante → `PROXY_URL` en `js/config.js`), los 4
   secretos por nombre vía `wrangler secret put` (STEAM_API_KEY,
   IGDB_CLIENT_ID, IGDB_CLIENT_SECRET, DISCOGS_TOKEN; nunca valores),
   configuración de `ALLOWED_ORIGIN` (formato coma+trim, fail-closed) y
   rotación/higiene del token de Discogs comprometido en `e57a2f9`
   (revocar/rotar ANTES de desplegar, BFG/filter-repo opcional, auditoría
   `wrangler secret list`). Verificaciones ejecutadas: primeros bytes
   `23 20 50` (sin BOM), los 3 snippets de verificación del propio README
   exit 1 / 0 coincidencias, `git grep -F <valor e57a2f9>` exit 1 / 0
   coincidencias (valor nunca impreso; extracción con guard anti-vacío),
   fixtures de `tests/proxy/helpers.mjs` confirmados dummy. 2 rondas de fixes
   (2 LOW: unset+anti set-x y nota de omisión deliberada de IGDB_CLIENT_ID;
   patrón grep-1 `[A-Za-z0-9]{8,}` y snippet de extracción reescrito).
   code-reviewer APPROVED; qa AC-PX22/AC-PX27 PASS (sintaxis validada contra
   `wrangler deploy --help`). Waivers: claves de cliente RAWG/Google Books en
   `js/config.js` fuera del alcance de los 4 secretos; `.dev.vars` fuera de
   `.gitignore` (el README lo advierte; recomendado añadir en otra tarea).
   Cerrada. Delta `proxy-unificado` completo en tareas; pendiente solo de
   negocio: revocar/rotar el token real (SEC-PX07/AC-PX26) antes del
   despliegue.
 - Delta `openspec/changes/experiences/` aprobado: T-E01..T-E21 añadidas a
   este fichero (estado `pendiente`) y en GitHub Issues con etiqueta `ready`
   para las tareas sin dependencias (T-E01, T-E02, T-E03, T-E04, T-E06, T-E11)
   y `blocked` para las dependientes. Mapa de issues (cambio `experiences`):
   T-E01=#214, T-E02=#215, T-E03=#216, T-E04=#217, T-E05=#218,
    T-E06=#219, T-E07=#220, T-E08=#221, T-E09=#222, T-E10=#234,
    T-E11=#223, T-E12=#224, T-E13=#225, T-E14=#226, T-E15=#227,
    T-E16=#228, T-E17=#229, T-E18=#230, T-E19=#231, T-E20=#232,
    T-E21=#233. Las issues bloqueadas se liberan cerrando su dependencia.
    Liberadas tras el lote: #218 (T-E05) y #224 (T-E12) con etiqueta `ready`.
- T-E01 (#214), T-E02 (#215) y T-E03 (#216) completadas (01/12/2026):
  `js/experiences/experiencesState.js` (contrato 4.2, 11 exports, ALG-E01
  con tolerancia legado, NFD, collator es-ES, ruleta con `random` inyectable
  e import cruzado de `WORLD_COUNTRY_COUNT`),
  `js/experiences/worldCountriesData.js` (249 ISO-2 con `nameEs` acentuado,
  paths SVG simplificados equirectangulares 1000×500 con fallback para
  microterritorios) y esqueleto de `#experiences-section` + cableado en
   `js/app.js` (patrón wishlist: import dinámico con `catch` silencioso,
   visibilidad del botón «Modo Ruleta» por sección). code-reviewer APPROVED;
   qa PASS (BOM/tildes, `node --check`, imports y exports, 0 IDs
   duplicados). Cerradas; liberadas #220 (T-E07) y #226 (T-E14) con
   etiqueta `ready`. Commit local sin `git push`.
- T-E04 (#217), T-E06 (#219) y T-E11 (#223) completadas (01/12/2026):
  `js/experiences/experiencesRepository.js` con el bloque Categorías del
  contrato 4.3 (seed idempotente de las 6 categorías de DB-E01 con tildes
  exactas D-E02, `upsert` validando slug sin escrituras si falla, rename
  universal y delete solo `isSystem:false` reasignando a
  `cat_challenges_other` en lotes ≤400 con recuento total), 
  `js/experiences/experiencesApiClient.js` con el contrato 4.4 (`searchCities`
  Open-Meteo 8 s + `toTravelData`, `searchArtists` vía `discogsBaseUrl()`
  con filtro/dedupe/máx. 8 y degradación a [], `buildManualArtist`) y 
  `firestore.rules` con el match nuevo `experience_categories` owner-only sin
  `isValid*()` y el match legado `experiences` intacto byte a byte.
  code-reviewer APPROVED (1 ronda de fixes en T-E04: chunking ≤400);
  qa PASS (`node --check`, BOM/tildes, exports de contratos 4.3/4.4, smoke 
  8/8 con fetch simulado, llaves 90/90). Cerradas; liberadas #218 (T-E05) y
  #224 (T-E12) con etiqueta `ready`. Commit local sin `git push`.
- T-E05 (#218), T-E07 (#220) y T-E14 (#226) completadas (01/12/2026):
  `js/experiences/experiencesRepository.js` con el bloque Experiencias del
  contrato 4.3 (`listExperiences` híbrido ALG-E05 con solo las 3 consultas
  servidor de DB-E02, CRUD con defectos DB-E01 y `modalType` denormalizado,
  `updatedAt` en cada escritura, rating 1-10 persistido solo con `done` y
  heredado si `isRepeatable:true` (D-E05), Data URL ≤ 120·1024 bytes
  validando base64 múltiplo de 4 con rechazo en español (D-E10),
  `migrateLegacyExperiences` idempotente (ALG-E10/D-E11) y
  `setExperienceStatus` ALG-E07 con reverso `attended → ticket_bought`,
  invariante `done ⇒ attended` y no-op idempotente); `css/experiences.css`
  nuevo namespaced (badges, mapa SVG `.is-visited`, atlas de banderas con
  `grayscale(100%)`/`opacity 0.45`, ruleta `.roulette--spinning` 1,2 s y
  `prefers-reduced-motion`, contraste real del trazo 3,2:1 con `#756d61`);
  suite `tests/experiences/experiencesState.test.mjs` 23/23 en verde
  (AC-E01/E06/E09-base/E10/E11/E12/E14). code-reviewer APPROVED tras 1 ronda
  (1 MINOR + 3 LOW). smoke del repositorio 10/10. `firestore.indexes.json`
  con los 3 índices de DB-E02 (29→32) implementado y commiteado; su issue
  #224 queda abierta por el límite de 3 issues de este lote (cerrarla al
  inicio de la siguiente ejecución; liberaría T-E13/#225). Cerradas
  #218, #220 y #226. Commit local sin `git push`.
- Delta `openspec/changes/wishlist/` aprobado (30/11/2026; auditoría T-W16
  APPROVED WITH FIXES, 5 hallazgos resueltos en la misma ronda): T-W01..T-W15
  añadidas a este fichero (estado `todo`) y en GitHub Issues con etiqueta
  `ready` para las tareas sin dependencias (T-W01, T-W02, T-W03, T-W05,
  T-W06, T-W10) y `blocked` para las dependientes. Mapa de issues (cambio
  `wishlist`): T-W01=#199, T-W02=#200, T-W03=#201, T-W04=#205, T-W05=#202,
  T-W06=#203, T-W07=#206, T-W08=#207, T-W09=#208, T-W10=#204, T-W11=#209,
  T-W12=#210, T-W13=#211, T-W14=#212, T-W15=#213. Las issues bloqueadas se
   liberan cerrando su dependencia. T-W16 (auditoría final, `code-reviewer`)
   cierra el delta sin issue propia.
- T-W06 (#203) completada: `css/wishlist.css` (~1200 líneas) con tokens, grid de
   tarjetas, badges de categoría/prioridad/estado, `#wishlist-summary`, diálogos
   y placeholder de portada que nunca dibuja icono roto (`onerror` ⇒ opacity 0);
   bloque `@media print` completo (oculta nav/topbar/controles/acciones, columnas
   por categoría con subtotales y fecha «Generado: …», `@page` 14mm/12mm).
   1 ronda de fixes (2 HIGH + 4 MED + 2 LOW). Re-review APPROVED. Cerrada.
- T-W07 (#206) completada: cierre de la cadena del estado en
   `js/wishlist/wishlistState.js` (colección vacía, `price:null` al final en
   asc/desc, prioridad interna high > normal > low vía `PRIORITY_RANK`, snapshot
   sin secciones vacías con `cat_other` al final). Comportamiento ya correcto;
   API de T-W01 intacta. 1 ronda de fixes (1 LOW: cabecera «supports», cierre
   vía suite T-W13 pendiente). Review APPROVED; `node --check` OK; UTF-8 sin
   BOM. Cerrada; liberada T-W13 (#211) si sus dependencias lo permiten.
- T-W08 (#207) completada: `js/wishlist/wishlistView.js` orquestador base
   (1595 líneas): mount/unmount con limpieza completa, tarjetas con clases
   canónicas `wishlist-card-*` y badges data-priority/data-status, diálogo de
   ítem con alta/edición/borrado contra el repositorio (AC-W04), búsqueda
   instantánea con debounce 300 ms (D-W06), modo catálogo agrupado por
   biblioteca con alta prellenada (AC-W06), filtros combinables + 4 órdenes
   (AC-W10) y resumen Intl es-ES EUR exacto (AC-W11); stubs inertes TODO(T-W09)
   y sin `window.print`. 2 rondas de fixes (4 LOW). qa smoke: AC-W04/W05/W06/
   W10/W11/W14 PASS. Cerrada; liberada #213 (T-W15, su dependencia).
- T-W01 (#199) completada: `js/wishlist/wishlistState.js` puro con el contrato
   4.2 exacto (`normalizeWishlistItem` con defaults y `titleNormalized` NFD,
   `filterWishlistItems`, `sortWishlistItems` con nulls al final y collación
   es-ES, `computeWishlistStats`, `deriveWishlistPrintSnapshot` con `cat_other`
   al final) + `STATUS_LABELS`/`PRIORITY_LABELS` es-ES. 1 ronda de fixes
   (labels D-W07/UI-W02). Re-review APPROVED; `node --check` OK; UTF-8 sin BOM.
   Cerrada; liberada #206 (T-W07).
- T-W02 (#200) completada: funciones de categorías de
   `js/wishlist/wishlistRepository.js` (seed idempotente DB-W01, upsert con
   slug `^cat_[a-z0-9_]+$` y cero escrituras si falla, delete solo
   `isSystem:false` reasignando a `cat_other`, rename `cat_juegos`→`cat_games`
   en un `writeBatch`) con `SESSION_EXPIRED` (SEC-W03/SEC-V03). 1 ronda de
   fixes (1 MAJOR: parámetro `uid` eliminado de la firma —contrato 4.3 vs
   patrón SEC-V03 de la base de código— y 1 MINOR: `updatedAt` vía
   `serverTimestamp()`). Re-review APPROVED (2 MINOR anotados para
   T-W12/T-W08). `node --check` OK; UTF-8 sin BOM. Cerrada; liberada #205
   (T-W04).
- T-W03 (#201) completada: `#nav-wishlist` «Lista de deseos» y esqueleto
   completo de `#wishlist-section` en `index.html` (39 IDs wishlist únicos,
   2 `<dialog>` y link a `css/wishlist.css`) + cableado en `js/app.js` (rama
   `wishlist` en `setActiveSection` con `aria-expanded` en los 6 botones,
   `#app-empty` con texto intacto, import dinámico de `wishlistView.js` con
   `.catch` silencioso hasta T-W08). 1 ronda de fixes (1 MAJOR: cableado
   ausente). Probe ad-hoc en temp (toggle excluyente, 0 errores de consola) y
   `tests/vinyls/ac-v24-nav-vinyls.test.mjs` 7/7 sin regresiones.
   `node --check` OK; UTF-8 sin BOM. Cerrada.

- Fix de despliegue en `firestore.indexes.json` (01/12/2026): la API de
   Firestore rechaza índices compuestos con más de un campo `arrayConfig
   CONTAINS` (HTTP 400 «ARRAY_CONTAINS can be selected for only one field in
   a composite index»), detectado en el primer deploy real con `--project
   personal-tracker-e0783`; el patrón dry-run no lo captura porque solo
   compila reglas y sube definiciones sin validación de la API. Eliminados
   los 8 bloques con doble `CONTAINS` (movies, series, games y books: cada
   par status/isFavorite + `genreIds`/`genres` + `collectionIds`), índices
   37 → 29 (movies/series/games/books 6 → 4 cada uno, catalog 3, entries 2,
   vinyls 4 y wishlist_items 4 intactos; 3 `fieldOverrides` intactos; JSON
   válido, sin duplicados, UTF-8 sin BOM). Waiver: las consultas que combinan
   `array-contains` de género y de colección siguen funcionando vía
   *index merging* sobre los índices automáticos de un campo (más lentas),
   patrón ya presente en los repositorios de `js/` (p. ej.
   `moviesRepository.js:1099-1114`). Despliegue real de índices pendiente de
   reintentar por el usuario.
- T-W16 (#sin issue) completada (01/12/2026): auditoría final del delta
   `wishlist` APPROVED WITH FIXES (0 MAJOR, 5 MINOR de documentación
   resueltos en la misma ronda: fase actual del Estado del delta, recuento
   real 29 índices anotado en T-W11 de ambas tablas, ALG-W06 armonizado con
   D-W02 —el seed invoca el rename—, `titleNormalized` añadido al contrato
   4.1 y NFR-W01 con tarea propietaria). Verificado por el auditor: cobertura
   AC-W01..AC-W15 contra `tests/wishlist/` 44/44, reglas owner-only sin
   `isValid*` con el legado `/wishlist/{itemId}` intacto (`firestore.rules:
   273-297`), 29 índices con cero multi-CONTAINS y los 4 de DB-W02 intactos.
   Delta `wishlist` completo: T-W01..T-W15 `done`, issues #199-#213 cerradas,
   reglas e índices desplegados y verificados por el usuario con
   `--project personal-tracker-e0783`. Commit y push de cierre.
- Delta `experiences` completado: T-E01..T-E21 `done` en las dos tablas; QA 77/77 en `tests/experiences/` y 44/44 en regresión `tests/wishlist/`; auditoría T-E21 (#233) APPROVED tras 2 rondas (3 MINOR + 1 LOW en ronda 1, aplicados o descartados como falso positivo; ronda 2 PASS en AC-E15/AC-E16/AC-E18 y un escritor por fichero; 2 LOW de documentación resueltos en el cierre); issues #214-#234 cerradas.

## Cambio «experiences-osm-map» — fronteras reales WGS84 (Natural Earth)

A petición del usuario (02/12/2026): OSM-T01 generó `worldCountriesGeoJson.js`
convirtiendo linealmente los trazados esquemáticos de `WORLD_MAP_PATHS`, de modo
que las fronteras no encajan con las teselas reales de OpenStreetMap. Nueva
tarea OSM-T10 (espejo en `openspec/changes/experiences-osm-map/tasks.md`)
regenera el módulo con fronteras reales de Natural Earth en WGS84 `[lon, lat]`,
manteniendo intacta la interfaz (`WORLD_COUNTRIES_GEO_JSON`, `iso_a2`
mayúsculas, `Polygon`/`MultiPolygon`, paridad 1:1 con los 249 códigos de
`WORLD_COUNTRIES`) y cerrando con OSM-T11 (QA `tests/experiences/*.test.mjs`,
incluida la validación geométrica Q-E09) y OSM-T12 (auditoría del diff). Commit
en `dev` con mensaje ASCII.

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| OSM-T10 | devops | `js/experiences/worldCountriesGeoJson.js` | REQ-E18, §4.2, D-E18, Q-E09 | — | Script temporal de Node (fuera del repo, eliminado al terminar) descarga Natural Earth 110m (+50m como refuerzo) y regenera el módulo con geometrías WGS84 reales: `ISO_A2`/`ISO_A2_EH`/`ADM0_A3` con casos `-99` (FR, NO, AQ→ATA), coords a 3 decimales, anillos cerrados, lon/lat en `[-180, 180]`/`[-85, 85]`, códigos del catálogo ausentes en NE conservan su feature de respaldo; interfaz y paridad 1:1 intactas; UTF-8 sin BOM; `node --check` OK | done (~222 KB, 249 features en orden de catálogo: 174 de NE 110m, 62 de NE 50m y 13 fallback legacy —BQ, GI, GP, GF, BV, CX, CC, SJ, TK, UM, MQ, YT, RE—; 456 anillos cerrados, 3 decimales, lon [-180,180]/lat [-85,83.6]; FR/NO/AQ correctos, CYN/SOL/XK excluidos; `node --check` OK, sin BOM, issue #249) |
| OSM-T11 | qa-engineer | (read-only + tests) | Q-E09 | OSM-T10 | `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"` en verde, incluida la validación geométrica de `WORLD_COUNTRIES_GEO_JSON` | done (89/89 en verde; PASS explícito de «geometrías WGS84 válidas» Q-E09 en experiencesAtlas.test.mjs) |
| OSM-T12 | code-reviewer | (read-only) `git diff` | REQ-E18, D-E18, Q-E09 | OSM-T11 | Auditoría del diff sin hallazgos abiertos (interfaz, paridad Q-E09, formatos) | done (1 fix LOW aplicado: filas reordenadas tras OSM-T09 en la tabla del delta; el MEDIUM de ejecutar la suite quedó cubierto por OSM-T11 89/89; artefactos `.probe.txt`/`firestore-debug.log` excluidos del commit) |

## Cambio «dlc-rawg-resolve» (DLCs por título) — delta en curso

Fuente de verdad: `openspec/changes/dlc-rawg-resolve/specs-delta.md` (namespace
`DR`; MOD de API-G01 ⇒ API-DR01, ALG-G08 ⇒ ALG-DR01, DB-G04 ⇒ DB-DR01 y
UI-G07 ⇒ UI-DR01; campo aditivo `rawgUrl` en `RawgGameSummary`). Micro-tareas
de 1—2 ficheros, un solo escritor por fichero, dependencias explícitas.
Reflejo de `openspec/changes/dlc-rawg-resolve/tasks.md` (DR-T01..DR-T05 en `done`). Specs citadas por ID
(`rg "API-DR01" openspec/changes/dlc-rawg-resolve/`).
Convenciones: código en inglés, UI en `es-ES`, UTF-8 sin BOM.

| Task | Owner | Files | Spec refs | Depends | Done when (BDD) | Status |
|---|---|---|---|---|---|---|
| DR-T01 | dev-backend | `js/games/gamesApiClient.js` | API-DR01, API-DR02, AC-DR4 (parcial) | — | Nuevo export `searchRawgGames(query, page = 1)` con el contrato de `searchGames` (misma URL `GET /games?search=&page=&page_size=20`, `key=RAWG_API_KEY`; sin clave ⇒ `NO_API_KEY` sin red; <2 caracteres ⇒ página vacía tras el check de clave); `searchGames` delega sin cambiar firma; cada summary expone `rawgUrl` derivado de `slug` (`https://rawg.io/games/{slug}`) o `null` | done |
| DR-T02 | dev-backend | `js/games/gamesRepository.js` | ALG-DR01, DB-DR01, AC-DR1, AC-DR2, AC-DR3, AC-DR6 | DR-T01 | `importGameAdditions` resuelve por título (`searchRawgGames`, `normalizeGameTitle`) el `rawgId` ausente antes de `fetchRawgAdditions`; sin candidato cero escrituras con `imported:false` y sin `dlcsSyncedAt`; con candidato importa con lotes, contadores, `owned:false` y sin duplicados; persiste `rawgId`/`rawgUrl` con `updatedAt` y backfill ALG-G11 sin campos personales; `force:true` resuelve igual | done |
| DR-T03 | dev-frontend | `js/games/gamesView.js` | UI-DR01, AC-DR4, AC-DR5 | DR-T02 | Bloque DLCs: aviso informativo es-ES si `RAWG_API_KEY` está vacía (cero peticiones) y aviso informativo es-ES si RAWG no registra expansiones, ambos recordando el alta manual; busy/`aria-busy` y textos existentes intactos | done |
| DR-T04 | qa-engineer | `tests/games/` | AC-DR1, AC-DR2, AC-DR3, AC-DR4, AC-DR5, AC-DR6 | DR-T01, DR-T02, DR-T03 | Nuevo test `tests/games/` de juego Steam sin `rawgId` que resuelve por título y carga DLCs; `node --test tests/games/*.test.mjs` en verde sin regresiones; sin `git push` | done |
| DR-T05 | devops | (issues GitHub + commit local) `openspec/changes/dlc-rawg-resolve/*.md`, `tasks.md` | todos los `*-DR*` | DR-T04 | Issues creadas/actualizadas y cerradas al completar; commit local **sin** `git push`; tablas raíz y delta sincronizadas | done |

## Cambio «books» (Libros) — delta aprobado

Fuente de verdad: `openspec/changes/books/specs-delta.md` (namespace `*-B*`).
Micro-tareas de 1–2 ficheros, un solo escritor por fichero, dependencias
explícitas. Reflejo de `openspec/changes/books/tasks.md` (T-B01..T-B20,
pendientes). Specs citadas por ID (`rg "API-B01" openspec/changes/books/`).
T-B07..T-B12 comparten `js/books/booksView.js`: en cadena, no en paralelo.
T-B05 y T-B19 comparten `js/books/booksState.js` (segunda cadena secuencial).
T-B04 va tras T-B03 y T-B13 tras T-B12; las 3 suites (T-B16..T-B18) tras su
módulo; T-B19 tras cerrarse vista y estado; T-B20 cierra el delta. Ejecución
de suites: `node --test --experimental-test-module-mocks
"tests/books/*.test.mjs"` (glob, incompatibilidad Windows/Node 24 de la forma
de directorio).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-B01 | dev-backend | `js/books/booksApiClient.js` | API-B01..B09, ALG-B05, ALG-B07, NFR-B04, REQ-B01..B03 | — | Cliente ESM Open Library (sin clave) + Google Books opcional con el contrato exacto de specs-delta (`isOpenLibraryConfigured`, `isGoogleBooksConfigured`, `openLibraryCoverUrl`, `searchBooks`, `browseBooksBySubject`, `lookupIsbn`, `fetchOpenLibraryWorkDetail`, `fetchOpenLibraryEdition` 404⇒null, `fetchGoogleBooksVolume`, `clearBooksCache`); enriquecimiento Google dentro de `searchBooks`/`lookupIsbn` y `catalogUrl` derivado internamente (API-B08, sin export propio); `fields` de API-B01/B02, portadas con `?default=false` (API-B07); errores `NETWORK`/`HTTP_429`/`HTTP_404`/`PARSE`/`NO_API_KEY` como `BooksApiError` con `code`; 404 de edición ⇒ payload tolerante (AC-B04); clave vacía ⇒ `NO_API_KEY` sin red a `googleapis.com` (AC-B01, AC-B42); errores de Google ignorados (ALG-B05); timeout 10 s con `AbortController`; caché de sesión ≤50 (ALG-B07); AC-B02, AC-B03, AC-B05..AC-B07 | done |
| T-B02 | tech-lead | `js/config.js` | D-B01, REQ-B01 | — | Verificación sin cambios de lógica: `GOOGLE_BOOKS_API_KEY` ya existe (valor intacto); comentario revisado con origen (Google Cloud Console → Credentials), restricción por referrer y degradación con clave vacía (línea obsoleta «It works the same without a key…» eliminada); resto de constantes intactas; UTF-8 sin BOM; AC-B01 (constante) | done |
| T-B03 | dev-frontend | `index.html` | UI-B01..B10, REQ-D2 (MOD), REQ-D3 (MOD) | — | `#nav-books` en `#app-nav` y esqueleto completo de `#books-section` (barra de stats, 3 pestañas con paneles, buscador de catálogo con 15 chips de temáticas, filtros, grids, formulario de alta manual, `<dialog id="book-detail">` con bloque «Notas y Citas» y plantillas) con IDs estables + `<link rel="stylesheet" href="./css/books.css">`; `#movies-section`, `#series-section`, `#games-section` y `#app-empty` intactos; `<meta charset>` primera etiqueta; sin IDs duplicados; UTF-8 sin BOM; AC-B24, AC-B25 | done |
| T-B04 | dev-frontend | `css/books.css` | UI-B12, NFR-B02, NFR-B03 | T-B03 | Estilos de sección, pestañas, stats, tarjetas con placeholder de portada, grids responsivos, filas `note-row`, estados vacío/error y diálogo con foco visible; contraste AA ≥4,5:1 texto normal / ≥3:1 texto grande; reglas previas de `css/*.css` sin romper el shell; UTF-8 sin BOM; AC-B33, AC-B34 | done |
| T-B05 | tech-lead | `js/books/booksState.js` | ALG-B01..B04, ALG-B10, ALG-B11, UI-B11, REQ-B17 | — | Funciones puras `computeBooksStats`, `filterBooks`, `sortBooks`, `computeProgressPercent`, `setCurrentPage`, `setStatus`, `incrementReread`, `parseUserRating`, `parsePageNumber`, `findDuplicateBook`, `normalizeBookDoc` y mapas `STATUS_LABELS`, `FORMAT_LABELS`, `OWNED_LABELS`, `BOOK_GENRE_LABELS_ES`, `SORT_OPTIONS`, `CATALOG_SUBJECTS`; transición a `read` idempotente (AC-B13); `totalPages` desconocido ⇒ `progressPercent:null` (AC-B14); nulls al final y collación `es-ES` en 8 órdenes (AC-B28); stats con media externa ×2 (AC-B29) y «—» en biblioteca vacía (AC-B41); `normalizeBookDoc` sin escribir en Firestore (AC-B36); AC-B11, AC-B12, AC-B16, AC-B19, AC-B26, AC-B27, AC-B40 | done |
| T-B06 | dev-backend | `js/books/booksRepository.js` | DB-B01..B04, SEC-B03, ALG-B06, ALG-B08, ALG-B09, ALG-B12, NFR-B06, REQ-B04, REQ-B17 | T-B01, T-B05 | CRUD de `users/{uid}/books`, `…/notes` y `book_collections` vía `auth.currentUser`; `addFromCatalog` con `findDuplicateBook` ⇒ merge sin tocar lo personal y doc `ol-…`/`gb-…` (AC-B38); `addManual` sin red con `source:"manual"` (AC-B08); escrituras inmediatas de estado/favorito/propiedad/formato/página/relecturas/estanterías vs «Guardar» (ALG-B12); `addNote` con ALG-B04 (AC-B20); `toggleNoteFavorite`/`deleteNote` fuera de «Guardar» (AC-B21); `loadNotes` perezoso (AC-B39); estanterías con dedup y limpieza en `writeBatch` ≤400 (AC-B23); caché `metadataCachedAt` y «Actualizar datos» forzado (AC-B32); backfill de docs heredados (DB-B04, AC-B36); cascada de borrado (NFR-B06); `SESSION_EXPIRED` sin sesión; UTF-8 sin BOM | done (1 ronda de fixes: refresco de docs `gb-` vía `fetchGoogleBooksVolume`, clamp página>total con `totalPages`, borrado de colección en el último lote, alias eliminados) |
| T-B07 | dev-frontend | `js/books/booksView.js` | UI-B03, UI-B04, ALG-B05, ALG-B07, ALG-B12, REQ-B01..B03 | T-B03, T-B05 | `mountBooks()`: conmutación de 3 pestañas con `aria-selected`, stats con labels es (AC-B29, AC-B41), catálogo con rejilla de temáticas (chips ⇒ `browseBooksBySubject`, AC-B03) + búsqueda instantánea (debounce 300 ms, ≥2 chars, ISBN 10/13 al llegar a la longitud) y aviso `books-gb-warning` con `role="status"` (AC-B01, AC-B42), tarjetas con portada/`★` externa (AC-B05), alta inmediata con `status:"to_read"` o «En biblioteca» desactivado (AC-B38), estados error/vacío es con alta manual (AC-B06, AC-B07) | done (1 ronda de fixes: `ensureLibrarySnapshot` antes de `addFromCatalog` para dedup completo, `splitAuthors` con comas, carga por temática específica) |
| T-B08 | dev-frontend | `js/books/booksView.js` | UI-B05, ALG-B01, ALG-B02, REQ-B13, REQ-B14 | T-B07 | Mi Biblioteca: buscador (título/subtítulo/autores/saga/ISBN sin guiones), filtros combinables (estado `all`/`favorites`, formato, propiedad, género, estantería), «Limpiar filtros», 8 órdenes con defecto «Fecha de añadido», contador «1 libro»/«N libros», tarjeta con favorito `aria-pressed`, badge «En propiedad» y página rápida con barra de progreso (AC-B40); AC-B26, AC-B27, AC-B28 | done (1 ronda de fixes: scopes de listeners por tarjeta (`cardScopes`/`clearCards`), `patchLibraryCard` contra doc obsoleto, Enter sin botón y aviso es con input vacío) |
| T-B09 | dev-frontend | `js/books/booksView.js` | UI-B06, ALG-B03, ALG-B04, ALG-B06, ALG-B12, REQ-B03, REQ-B05..B09 | T-B08 | Ficha `<dialog>`: metadatos con obra+edición tolerante a 404 (AC-B04), saga y «Ver en Open Library» ocultos si nulos, estado/propiedad/formato/página/relecturas/estanterías al instante (AC-B15), progreso con clamp y error de página > total (AC-B12, AC-B14), transición a `read` idempotente (AC-B13), «+1 relectura» tope 999 (AC-B19), nota 0–10 con medios puntos y coma (AC-B16), reseña spoiler (AC-B17), favorito (AC-B18), «Actualizar datos» con `metadataCachedAt` (AC-B32), «Cambios sin guardar» (AC-B35), «Eliminar» con confirmación; foco inicial en título y ESC que restaura foco (AC-B34) | done (1 ronda de fixes: fechas `startedAt`/`finished` de solo lectura, input vacío ⇒ `null` sin error según ALG-B04 en ficha y tarjeta, refresco honesto con re-render de seguimiento, foco restaurado antes de eliminar, repintado local tras cambiar de estado; + ronda cosmética: aviso es para «Actualizar datos» en libros manuales) |
| T-B10 | dev-frontend | `js/books/booksView.js` | UI-B07, UI-B08, ALG-B08, DB-B02, REQ-B10, REQ-B11 | T-B09 | Bloque «Notas y Citas»: carga perezosa solo al abrir la ficha, 0 consultas al renderizar la biblioteca (AC-B39), contador «N notas», filtro «Todas»/«Citas favoritas» (AC-B21), formulario con página/capítulo/cita/comentario y validación (AC-B20), filas `note-row` con «p. 42»/«Sin página», favorito `aria-pressed` y borrado inmediato, nota sin página nunca bloqueada por reglas (AC-B22, con T-B14), estados vacío/error es | done (2 rondas de fixes: guards de `bookId` tras cada await con invalidación de caché, propiedad del flag busy, campo `loaded` sin uso eliminado) |
| T-B11 | dev-frontend | `js/books/booksView.js` | UI-B09, DB-B03, ALG-B09, REQ-B02, REQ-B12 | T-B10 | Mis Estanterías: crear/renombrar/describir/eliminar, recuento «N libros», clic para filtrar la biblioteca por estantería; validación de nombre duplicado en español; AC-B23 verificable en pantalla | done (trabajo preexistente sin commitear, auditado: 2 rondas de fixes —selección pendiente de estanterías preservada al recargar la ficha, confirmación en panel en lugar de `window.confirm`, Esc a nivel de panel cancela borrado/edición, límites nombre ≤60/descripción ≤300 en español, sin doble lectura al borrar la última estantería—) |
| T-B12 | dev-frontend | `js/books/booksView.js` | UI-B10, ALG-B05, REQ-B01, REQ-B09 | T-B11 | Alta manual: `books-manual-form` con título obligatorio y errores en español (`books-manual-error`), lookup por ISBN contra Open Library con fallback a alta limpia y `books-isbn-error` (ALG-B05), defecto `to_read`/`null`; alta operativa sin red (AC-B08) y validación con título vacío (AC-B37) | done (1 ronda de fixes: aviso es si `lookupIsbn` resuelve no-objeto, ISBN normalizado sin guiones en el payload) |
| T-B13 | dev-frontend | `js/app.js` | UI-B01, REQ-D2 (MOD), REQ-D3 (MOD) | T-B12 | `#nav-books` alterna `#books-section` de forma excluyente con las otras secciones, `aria-expanded`, `#app-empty` oculto/restaurado con su texto, import de `booksView` sin errores de consola; AC-B24 | done (qa: doble `booksView` en suites `ac-g25`/`ac-s23` + test nuevo `tests/books/ac-b24-nav-books.test.mjs` 7/7; combinado 241/241 en verde) |
| T-B14 | devops | `firestore.rules` | SEC-B01..B03, REQ-F2 (MOD) | — | `match /books/{document=**}` owner-only (`isAllowedUser() && isOwner(userId)`) sin funciones `isValid*`, comodín recursivo que cubre `books` y `notes`; `match /book_collections/{id}` con la misma regla limpia; campos opcionales, `null` y docs parciales nunca bloqueados (AC-B31, AC-B22); resto de matches intactos; dry-run sin errores (waiver sin proyecto activo, patrón T-G14); AC-B30 con reglas desplegadas | done |
| T-B15 | devops | `firestore.indexes.json` | DB-B05, REQ-B15, REQ-F2 (MOD) | T-B14 | 6 índices compuestos de DB-B05 con `collectionGroup:"books"`, estructura existente preservada, sin redundantes; `firebase deploy --only firestore:indexes --dry-run` sin errores (sin proyecto activo: JSON validado + waiver, patrón T-G14) | done (dry-run pendiente de proyecto activo; JSON validado, 29 índices sin duplicados) |
| T-B16 | dev-backend | `tests/books/booksApiClient.test.mjs`, `tests/books/helpers.mjs` | REQ-B16, NFR-B07, AC-B01..B03, AC-B06, AC-B07, AC-B42 | T-B01, T-B02 | `helpers.mjs` con `mock.module` sobre `js/config.js` y `fetch` falso: clave vacía ⇒ 0 peticiones a `googleapis.com` y `NO_API_KEY` sin red (AC-B01), URLs con `fields` y `limit=20` (AC-B02), temáticas con `subject:` (AC-B03), mapeo 401/429/404/red a `BooksApiError`, ISBN con guiones normalizado (AC-B07), enriquecimiento Google (AC-B42) y sus errores ignorados (AC-B06); suite en verde | done (27/27 en verde; 1 ronda de fixes: helper `installFetchCounter` sin uso eliminado, aserción redundante de `fields` eliminada) |
| T-B17 | tech-lead | `tests/books/booksState.test.mjs` | REQ-B16, NFR-B07, AC-B11..B14, AC-B16, AC-B19, AC-B26..B29, AC-B36, AC-B40, AC-B41 | T-B05 | Suite `node:test` sin red: etiquetas es, transición a `read` idempotente (AC-B13), progreso `null` (AC-B14), «+1 relectura» con tope (AC-B19), parsers con mensajes literales (AC-B16), filtros combinados (AC-B26), búsqueda por saga e ISBN (AC-B27), 8 órdenes con nulls al final y collación `es-ES` (AC-B28), stats exactas (AC-B29, AC-B41), progreso en tarjeta (AC-B40), `normalizeBookDoc` sobre doc heredado (AC-B36) | done (17/17 en verde; revisión APPROVED sin hallazgos en la suite) |
| T-B18 | dev-backend | `tests/books/booksRepository.test.mjs`, `tests/books/repository-helpers.mjs` | REQ-B16, NFR-B06, AC-B08..B10, AC-B20, AC-B23, AC-B32, AC-B36, AC-B38, AC-B39 | T-B06 | Doble Firestore en memoria + `mock.module` de `js/firebase.js` y `booksApiClient.js` (patrón `tests/games/`): alta manual sin red (AC-B08), defectos `ol-…`/`gb-…` (AC-B09), dedup por `isbn13`→`openLibraryKey`→`googleBooksId`→título+autor con merge (AC-B10, AC-B38), nota con `createdAt=serverTimestamp()` (AC-B20), estanterías multi-asignación y limpieza en lote (AC-B23), caché `metadataCachedAt` (AC-B32), backfill (AC-B36), notas perezosas (AC-B39), cascada de `notes` en 1 lote (NFR-B06), `SESSION_EXPIRED`; suite en verde | done (40/40 en verde en `tests/books/`; 1 ronda de fixes: cascada de 5 notas en 1 lote, caché caducada + manual 0 llamadas, comentario ALG-B10, helpers usados; hallazgo AC-B39 descartado — el spec exige 0 consultas al renderizar, no caché entre llamadas) |
| T-B19 | tech-lead | `js/books/booksState.js` (benchmark, sin cambios de API) | NFR-B01, ALG-B01, ALG-B02 | T-B05, T-B09 | Benchmark con 500 documentos sintéticos sobre `computeBooksStats`, `filterBooks` y `sortBooks`: p95 ≤100 ms (`performance.now()`, 20 reps) y render inicial de `#books-section` ≤1 s; valores anotados en el PR; sin regresiones AC-B26, AC-B27, AC-B28 | done (p95 BOOKS_BENCH=1: stats 2,07 ms, filter 7,48 ms, sort 16,59 ms, presupuesto ≤100 ms; API exportada intacta; suites books 40/40) |
| T-B20 | code-reviewer | (solo lectura) `openspec/changes/books/*.md` + `git diff` | todos los `*-B*` | T-B13, T-B15, T-B16, T-B17, T-B18, T-B19 | Auditoría sin hallazgos abiertos de ambigüedad/testabilidad/cobertura AC (AC-B01..AC-B42 con tarea propietaria); cero inconsistencias de IDs entre specs-delta y tasks; cero tildes rotas o BOM | done (APPROVED tras 1 ronda de fixes: estados obsoletos del delta y AC-B22 mal citada por T-B06, corregidos en root y delta; reglas sin `isValid*` verificadas; 42/42 AC con propietario; BOM/mojibake cero) |

### Seguimiento «books-retry» — petición del usuario

Open Library resetea conexiones de forma intermitente (`ERR_CONNECTION_RESET` /
`ECONNRESET`); la URL y la codificación de T-B07 son correctas (verificado
contra `openlibrary.org/search.json`). Seguimiento aprobado por el usuario
(29/11/2026), fuera del delta aprobado:

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| F-B01 | dev-backend | `js/books/booksApiClient.js` | NFR-B04, ALG-B05 | — | Reintentos automáticos (≤2 extra, backoff ~400/800 ms) en `NETWORK` (reset de conexión) para GETs del catálogo, manteniendo timeout 10 s por intento; sin reintento en HTTP 4xx/`PARSE`/`NO_API_KEY`/`ISBN_NOT_FOUND`; códigos y mensajes intactos; caché intacta; suites en verde + test de reintento y de no-reintento en 404 | done (2 rondas de fixes: MEDIUM reset en lectura de body → NETWORK, aserciones de 1 llamada en fetch-failed/PARSE, backoff ~400/800 ms medido, variantes ECONNRESET/ERR_CONNECTION_RESET por código y mensaje, signal fresco por intento, timeout 1 llamada; LOW `retries:0` para el enriquecimiento de Google; re-review APPROVED; suite 57/57) |
| F-B02 | dev-frontend | `js/books/booksView.js` | UI-B03, ALG-B05 | F-B01 | `books-catalog-error` conserva el mensaje es y añade botón «Reintentar» que repite la última acción del catálogo (búsqueda o chip); estado busy; estados previos intactos | done (botón sin id propio con `data-book-role="catalog-retry"`, último `CatalogAction` registrado, busy disabled+aria-busy, ocultado al cargar/éxito, acción limpiada bajo longitud mínima y borrado en unmount; 1 ronda de fixes: guard del botón en finally tras unmount+remount, `searchToken` monotónico con `invalidateCatalogRequests` y casos 7-9 de test; re-review APPROVED; suites 66/66) |

## Cambio «vinyls» (Vinilos) — delta aprobado

Fuente de verdad: `openspec/changes/vinyls/specs-delta.md` (namespace `*-V*`).
Micro-tareas de 1–2 ficheros, un solo escritor por fichero, dependencias
explícitas. Reflejo de `openspec/changes/vinyls/tasks.md` (T-V01..T-V21,
pendientes). Specs citadas por ID (`rg "API-V01" openspec/changes/vinyls/`).
T-V07..T-V12 comparten `js/vinyls/vinylsView.js`: en cadena, no en paralelo.
T-V05 y T-V20 comparten `js/vinyls/vinylsState.js` (segunda cadena secuencial;
T-V20 es el benchmark sobre el módulo ya cerrado). T-V04 va tras T-V03 y
T-V13 tras T-V12; las 4 suites (T-V16..T-V19) tras su módulo; T-V20 tras
cerrarse vista y estado; T-V21 cierra el delta. Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/vinyls/*.test.mjs"`
(glob, incompatibilidad Windows/Node 24 de la forma de directorio).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-V01 | dev-backend | `js/vinyls/vinylsApiClient.js` | API-V01..V07, ALG-V03, ALG-V05, ALG-V07, ALG-V13, NFR-V04, REQ-V01..V03 | — | Cliente ESM Discogs (opcional) + MusicBrainz (siempre) + Cover Art Archive: exporta el contrato exacto de specs-delta (`isDiscogsConfigured`, `isMusicBrainzConfigured`, `coverArtArchiveUrl`, `searchVinyls`, `fetchDiscogsRelease`, `fetchMusicBrainzRelease` 404⇒null, `attachCoverDataUrl`, `clearVinylsCache`); token `Authorization: Discogs token=…` solo si `DISCOGS_TOKEN.trim() !== ""`; cola serializada MusicBrainz ≥1000 ms con `User-Agent` propio (AC-V07); enrutado barcode/catno/q (ALG-V03) y fallback silencioso Discogs→MusicBrainz (AC-V06); errores `NO_TOKEN`/`NETWORK`/`HTTP_401`/`HTTP_404`/`HTTP_429`/`PARSE` como `VinylsApiError`; `attachCoverDataUrl` 500×500 JPEG con guardia ≤900 KB (AC-V42); timeout 10 s con `AbortController`; caché de sesión ≤50 (ALG-V07); AC-V01..V03, V05, V07 | done (1 ronda de fixes: 1 MINOR — User-Agent `PersonalTracker/${APP_VERSION}` importado de `config.js` en Discogs y MusicBrainz, API-V03/D-V16; 1 MAJOR de la 1ª revisión descartado por falso positivo; re-review APPROVED) |
| T-V02 | tech-lead | `js/config.js` | D-V01, REQ-V01 | — | Constante nueva `export const DISCOGS_TOKEN = ""` bajo `GOOGLE_BOOKS_API_KEY`, con comentario de origen (Discogs → Settings → Developer → Personal access tokens) y de degradación si queda vacía (0 peticiones a `api.discogs.com`, catálogo vía MusicBrainz); única localización de la clave; resto de claves, `firebaseConfig` y `APP_VERSION` intactos; cero cambios de comportamiento; UTF-8 sin BOM; AC-V01 | done (sin rondas de fix; waiver documentado: `GOOGLE_BOOKS_API_KEY` llegó ya rotada en el working tree, cambio local preexistente a esta tarea —presente antes de tocar `config.js`— y se preserva sin revertir) |
| T-V03 | dev-frontend | `index.html` | UI-V01..V11, REQ-D2 (MOD), REQ-D3 (MOD) | — | `#nav-vinyls` en `#app-nav` y esqueleto completo de `#vinyls-section` (barra de stats, 3 pestañas con paneles, buscadores de catálogo y colección, filtros, grids, `<dialog id="vinyl-detail">` con bloques «Notas del Vinilo» y «Tracklist», `<dialog id="vinyl-edit">` con previsualización de portada y editor de canciones) con IDs estables de UI-V01..V11 + `css/vinyls.css`; secciones previas y `#app-empty` intactos; `<meta charset>` primera etiqueta; UTF-8 sin BOM; AC-V24, AC-V25 | done (1 ronda de fixes: 2 MINOR — maxlengths a límites de DB-V01/DB-V02: nota 2000, sello 120, catno 60, país 60; 2 LOW con waiver: `max="2100"` estático del año —validación dinámica 1900..año+1 en T-V05/T-V09/T-V12— y 404 de `css/vinyls.css` hasta T-V04; IDs `note-row-delete`/`vinyl-track-row` repetidos solo dentro de `<template>`, exigidos por UI-V08/UI-V09) |
| T-V04 | dev-frontend | `css/vinyls.css` | UI-V13, NFR-V02, NFR-V03 | T-V03 | Estilos de sección, pestañas, stats, tarjetas con placeholder de portada (nunca icono roto), grids responsivos, filas `note-row` y `track-row`, estados vacío/error, diálogos con foco visible y previsualización de portada; contraste AA ≥4,5:1 texto normal / ≥3:1 texto grande; reglas previas de `css/*.css` sin romper el shell; UTF-8 sin BOM; AC-V34 (contraste, foco y etiquetas) | done (156 reglas namespaced `vinyls-/vinyl-/note-/track-`; `.note-row` de vinyls acotada a `#vinyls-section` para no pisar books.css; placeholder SVG «Sin portada» + `data-missing` nunca icono roto, grids responsivos, diálogos con foco visible y previsualización cuadrada; contraste AA 15,9:1 texto normal, 3,9:1 peor borde; shell sin tocar; 1 ronda de fixes LOW de comentario; verificación axe/teclado completa diferida a T-V07 con waiver) |
| T-V05 | tech-lead | `js/vinyls/vinylsState.js` | ALG-V01, ALG-V02, ALG-V04, ALG-V10, ALG-V11, UI-V12, REQ-V04, REQ-V14, REQ-V19 | — | Funciones puras `computeVinylsStats`, `filterVinyls`, `sortVinyls`, `parseUserRating`, `parsePrice`, `computeDecadeId`, `addTracksFromText`, `findDuplicateVinyl`, `normalizeVinylDoc` (ALG-V11) y mapas `OWNERSHIP_LABELS`, `VINYL_FORMAT_LABELS`, `CONDITION_LABELS`, `NOTE_CATEGORY_LABELS`, `DECADE_OPTIONS`, `SORT_OPTIONS` (7 claves); `parsePrice` con coma decimal y errores es (AC-V12), dedup `barcode` → `discogsReleaseId` → `mbid` → artista+título (AC-V10), nulls al final y collación `es-ES` (AC-V28), stats con inversión/media/disco más caro/canciones (AC-V29, AC-V41) y moneda EUR sin conversión (D-V09); `normalizeVinylDoc` sin escribir en Firestore (AC-V36); AC-V26, AC-V27, AC-V33 | done (11 funciones + 6 mapas, incluye `parseRpm`/`parseReleaseYear` de ALG-V04 con mensajes es exactos y rango dinámico 1900–año actual+1; módulo puro sin Firestore/DOM/red; `node --check` OK; QA smoke ad-hoc en temp 11/11 PASS: AC-V26/V27/V28/V29/V33/V41/V10/V12/V16; 2 rondas de fixes: MEDIUM ALG-V04 parsers + LOW comentario) |
| T-V06 | dev-backend | `js/vinyls/vinylsRepository.js` | DB-V01..V04, SEC-V03, ALG-V06, ALG-V08, ALG-V09, ALG-V12, ALG-V13, NFR-V06, REQ-V04, REQ-V05, REQ-V19 | T-V01, T-V05 | CRUD de `users/{uid}/vinyls`, `…/vinyls/{vinylId}/notes` y `vinyl_collections` vía `auth.currentUser`; `addFromCatalog` con `findDuplicateVinyl` ⇒ merge sin tocar lo personal y doc `dg-…`/`mb-…` con defaults de AC-V09 (AC-V10); `addManual` sin red con `source:"manual"` (AC-V08); `setOwnershipStatus` con `acquiredAt` = hoy idempotente (AC-V11); escrituras inmediatas vs «Guardar» (ALG-V12, AC-V15); `addNote` con `category` por defecto `listening` y `createdAt=serverTimestamp()` (AC-V20); `toggleNotePin`/`deleteNote`/`toggleTrackFavorite` fuera de «Guardar» (AC-V19, AC-V21); `loadNotes` perezoso (AC-V39); estanterías con dedup y borrado en `writeBatch` ≤400 limpiando `collectionIds` (AC-V23); caché `metadataCachedAt` (AC-V32); backfill de docs heredados (DB-V04, AC-V36); cascada de `notes` y limpieza en 1 lote (NFR-V06); `decadeId` recalculado (D-V08); `SESSION_EXPIRED`; UTF-8 sin BOM | done (1 ronda de fixes: 2 LOW — `ensureDetailCached` captura el fallo de detalle y devuelve doc guardado + aviso es sin lanzar (ALG-V06); `createCollection` con dedup+creación en una sola transacción sin carrera getDocs/addDoc (ALG-V09)) |
| T-V07 | dev-frontend | `js/vinyls/vinylsView.js` | UI-V02, UI-V03, UI-V04, ALG-V03, ALG-V05, ALG-V07, REQ-V01..V03 | T-V03, T-V05 | `mountVinyls()`: conmutación de 3 pestañas con `aria-selected`, barra de stats con formato `es-ES` (AC-V29, AC-V33, AC-V41), catálogo con búsqueda instantánea (debounce 300 ms, ≥2 chars, barcode 8–14 dígitos) y aviso `vinyls-mb-warning` con `role="status"` sin token (AC-V01), tarjetas con portada/placeholder y `onerror` (AC-V02, AC-V05), alta inmediata con defaults de AC-V09 o «En colección» desactivado (AC-V38), estados error/vacío en español con alta manual (AC-V06, AC-V08) | done (1 ronda de fixes: 1 LOW — búsqueda de código de barras 8-14 dígitos con debounce 300 ms para no disparar una petición por tecla contra la cola MusicBrainz ≥1000 ms (ALG-V07); Enter inmediato y token guard intactos) |
| T-V08 | dev-frontend | `js/vinyls/vinylsView.js` | UI-V05, ALG-V01, ALG-V02, REQ-V14, REQ-V15 | T-V07 | Mi Colección: buscador (artista/título/sello/catno/barcode sin guiones/canción del tracklist), filtros combinables (estado con `all`/`favorites`, formato, década, estantería), «Limpiar filtros», selector de 7 órdenes con defecto «Fecha de añadido», contador «1 vinilo»/«N vinilos», tarjeta con favorito `aria-pressed`, badge de estado/precio/formato (AC-V14); AC-V26, AC-V27, AC-V28 visibles | done (1 ronda de fixes: 2 MEDIUM + 2 LOW — texto exacto de `vinyls-collection-empty`, «Todos» en formato frente a «Todas» en década/estantería, `FORMAT_FILTER_OPTIONS` derivado de `VINYL_FORMAT_LABELS`, comentario BARCODE_MAX_DIGITS; re-review APPROVED; `node --check` OK) |
| T-V09 | dev-frontend | `js/vinyls/vinylsView.js` | UI-V06, ALG-V04, ALG-V06, ALG-V12, REQ-V06..V08, REQ-V10 | T-V08 | Ficha `<dialog>`: metadatos con detalle tolerante a 404 (AC-V04), «Sello: … · Cat. nº: …» oculto si ambos `null`, enlaces «Ver en Discogs/MusicBrainz» ocultos sin `catalogUrl`, estado/favorito/condiciones/estanterías inmediatos (AC-V15), `acquiredAt` = hoy idempotente (AC-V11), precio/moneda/valor con `parsePrice` y errores es (AC-V12), Goldmine M..P + «Sin especificar» (AC-V13), nota 0–10 con medios puntos y coma (AC-V16), reseña y etiquetas con «Guardar» (AC-V17), favorito inmediato (AC-V18), «Actualizar datos» con `metadataCachedAt` (AC-V32), «Editar» abre `#vinyl-edit`, «Eliminar» con confirmación, foco inicial y ESC (AC-V34), «Cambios sin guardar» (AC-V35) | done (1 ronda de fixes: import muertos eliminados, fallback de confirmación de borrado = false, foco inicial en `vinyl-detail-status`, reutilización del esqueleto en estado de error; 15 tests nuevos, suite 55/55) |
| T-V10 | dev-frontend | `js/vinyls/vinylsView.js` | UI-V07, UI-V08, ALG-V08, DB-V02, REQ-V11 | T-V09 | Bloque «Notas del Vinilo»: carga perezosa solo al abrir la ficha, 0 consultas al renderizar la colección (AC-V39), contador «N notas», filtro por categoría/«Fijadas» (AC-V21), formulario con categoría (defecto «Escucha / General»)/`trackRef`/contenido y validación «Escribe la nota.» (AC-V20), filas `note-row` con chip de categoría, «Pista A2», pin `aria-pressed` y borrado inmediato, nota sin `trackRef` nunca bloqueada por reglas (AC-V22, con T-V14), estados vacío/error en español | done (trabajo preexistente sin commitear, auditado y completado: estados vacío/error escritos, «Reintentar» con `data-vinyl-role="notes-retry"`, append local tras `addNote` sin re-consulta, guards de invalidación `notesState.vinylId` tras cada await en submit/pin/borrado con skip de `setNoteRowEnabled` en stale, fallback de pin a valor local, `aria-busy`; sandbox `tests/vinyls/vinylsDetail.test.mjs` ampliado con 4 checks AC-V20/V21/V22/V39; 2 rondas de fixes —2 MINOR + 3 LOW—; re-review APPROVED; suite 59/59; `node --check` OK; UTF-8 sin BOM) |
| T-V11 | dev-frontend | `js/vinyls/vinylsView.js` | UI-V09, ALG-V13, DB-V01, REQ-V09 | T-V10 | Tracklist en la ficha: contador «N pistas», filas con posición/título/duración, estrella `aria-pressed` que alterna `isFavoriteTrack` de inmediato (AC-V19), «Editar canciones» abre el editor, bloque oculto con mensaje es si `tracklist:[]` | done (render desde plantilla con roles posición/título/duración, contador «1 pista»/«N pistas», estrella optimista con `toggleTrackFavorite` inmediato y revert con error es, guards de `vinylId` stale, `aria-busy`, reset en cierre/unmount, «Editar canciones» hacia el stub T-V12, mensaje de catálogo sin editor, ids únicos en filas clonadas; sandbox ampliado con 7 tests T-V11; 1 ronda de fixes (5 MINOR); re-review APPROVED con 1 LOW corregido; suite 66/66; `node --check` OK; UTF-8 sin BOM) |
| T-V12 | dev-frontend | `js/vinyls/vinylsView.js` | UI-V10, UI-V11, ALG-V09, ALG-V13, REQ-V12, REQ-V18 | T-V11 | Mis Estanterías: crear/renombrar/describir/eliminar, recuento «N vinilos», clic para filtrar la colección; validación de nombre duplicado en español; AC-V23 verificable. Editor `<dialog id="vinyl-edit">`: alta manual y edición con artista/título obligatorios y errores es (AC-V37), previsualización de portada en vivo + archivo → Data URL (AC-V40, AC-V42), pegado de listado por líneas con `addTracksFromText` (posición/título/duración), añadir/eliminar canciones, «Guardar vinilo»/«Cancelar» | done (Mis Estanterías: crear con validación de duplicado es y cero llamadas en error, renombrar/describir inline vía `renameCollection`/`updateCollection`, borrado en dos pasos en panel, recuento «N vinilo(s)», «Ver vinilos» → pestaña colección con filtro de estantería (AC-V23); editor `#vinyl-edit`: artista/título obligatorios con errores es y cero escrituras (AC-V37), previsualización en vivo + `attachCoverDataUrl` con guardia ≤900 KB y aviso de fichero inválido (AC-V40, AC-V42), pegado con `addTracksFromText`, añadir/eliminar filas, «Guardar vinilo» con `updateVinyl` y refresco de ficha/biblioteca; guards stale con `editorToken`; 2 rondas de fixes (1 MINOR + 3 LOW); sandbox ampliado con 6 tests T-V12; re-review APPROVED; suite 72/72; `node --check` OK; UTF-8 sin BOM) |
| T-V13 | dev-frontend | `js/app.js` | UI-V01, REQ-D2 (MOD), REQ-D3 (MOD) | T-V12 | `#nav-vinyls` alterna `#vinyls-section` de forma excluyente con `#movies-section`, `#series-section`, `#games-section` y `#books-section`, mantiene `aria-expanded`, oculta/muestra `#app-empty` conservando su texto, importa `vinylsView` sin errores de consola; AC-V24, AC-V25 | done (rama `vinyls` en `setActiveSection` simétrica a `books`, `aria-expanded` sincronizado, `#app-empty` oculto/restaurado con su texto intacto, import estático de `mountVinyls`/`unmountVinyls` ligado a la visibilidad con limpieza en `unmountSection`; dobles de `vinylsView` añadidos a las 3 suites de navegación; code-reviewer APPROVED tras 1 ronda de fixes LOW; qa: 21/21 en las suites ac-g25/ac-s23/ac-b24 y harness ad-hoc AC-V24/V25 PASS con 0 errores de consola; suite dedicada `ac-v24` queda en T-V19; `node --check` OK; UTF-8 sin BOM) |
| T-V14 | devops | `firestore.rules` | SEC-V01..V03, REQ-F2 (MOD) | — | Añade (no existe match previo de `vinyls`, verificado) `match /vinyls/{document=**}` y `match /vinyl_collections/{collectionId}` dentro del match de usuario, owner-only (`isAllowedUser() && isOwner(userId)`) sin funciones `isValid*`; campos opcionales, `null` (`acquiredAt:null`, `purchasePrice:null`, `trackRef:null`, `rpm:null`) y docs parciales nunca bloqueados (AC-V22, AC-V31); resto de matches y funciones previos intactos; dry-run sin errores (waiver sin proyecto activo, patrón T-G14/T-B14); AC-V30 con reglas desplegadas | done (matches `vinyls/{document=**}` y `vinyl_collections/{collectionId}` owner-only con `isAllowedUser() && isOwner(userId)`, sin `isValid*`; wildcard recursivo cubre `notes`; matches/funciones previos intactos (29 bloques); llaves equilibradas 81/81; dry-run con waiver sin proyecto activo, patrón T-G14; UTF-8 sin BOM) |
| T-V15 | devops | `firestore.indexes.json` | DB-V05, REQ-V16, REQ-F2 (MOD) | T-V14 | Los 4 índices compuestos de DB-V05 añadidos con `collectionGroup:"vinyls"` (`ownershipStatus`+`collectionIds`, `isFavorite`+`collectionIds`, `ownershipStatus`+`decadeId`, `isFavorite`+`decadeId`), estructura existente preservada y sin redundantes; dry-run sin errores (sin proyecto activo: JSON validado y waiver anotado, patrón T-B15) | done (4 índices compuestos de DB-V05 con `collectionGroup:"vinyls"` añadidos (ownershipStatus/isFavorite × collectionIds/decadeId), 29 índices previos y 3 fieldOverrides intactos, 33 índices sin duplicados, diff de 32 inserciones puras; dry-run con waiver sin proyecto activo, patrón T-B15; UTF-8 sin BOM) |
| T-V16 | dev-backend | `tests/vinyls/vinylsApiClient.test.mjs`, `tests/vinyls/helpers.mjs` | REQ-V17, NFR-V07, AC-V01, AC-V02, AC-V03, AC-V05, AC-V06, AC-V07, AC-V42 | T-V01, T-V02 | `helpers.mjs` con `mock.module` sobre `js/config.js` (token vacío/presente) y `fetch` falso registrador: token vacío ⇒ 0 peticiones a `api.discogs.com` y aviso sin red (AC-V01), URLs de Discogs con `type=release` y `per_page=20` y de MusicBrainz con `fmt=json` (AC-V02), enrutado barcode/catno/q (AC-V03), mapeo 401/429/404/red a `VinylsApiError`, fallback silencioso Discogs→MusicBrainz (AC-V06), cola ≥1000 ms (AC-V07), guardia ≤900 KB de `attachCoverDataUrl` (AC-V42) y `fetchDiscogsRelease`/`fetchMusicBrainzRelease` 404 ⇒ `null`; suite en verde | done (2 rondas de fixes: PARSE de Discogs en la matriz de fallback AC-V06, aserción 404 a nivel search AC-V03, mensaje NO_TOKEN + `isMusicBrainzConfigured` AC-V01, save/restore de `globalThis.fetch` NFR-V07, tolerancia de temporizador AC-V07; suite combinada 40/40 en verde) |
| T-V17 | tech-lead | `tests/vinyls/vinylsState.test.mjs` | REQ-V17, NFR-V07, AC-V10, AC-V12, AC-V13, AC-V16, AC-V26, AC-V27, AC-V28, AC-V29, AC-V33, AC-V36, AC-V41 | T-V05 | Suite `node:test` sin red: etiquetas de estado/formato/Goldmine/categorías en español (AC-V13), `parsePrice` con coma decimal, negativos y vacío (AC-V12), `parseUserRating` con medios puntos (AC-V16), dedup `barcode` → `discogsReleaseId` → `mbid` → artista+título con orden estricto (AC-V10), filtros combinados + «Limpiar filtros» (AC-V26), búsqueda por sello/catno/barcode/canción (AC-V27), 7 órdenes con nulls al final y collación `es-ES` (AC-V28), `computeVinylsStats` con valores exactos de AC-V29, moneda `es-ES` (AC-V33), «—» en colección vacía (AC-V41) y `normalizeVinylDoc` (AC-V36) | done (13/13 en verde; suite vinyls 85/85; 1 ronda de fixes LOW: bucle redundante de CONDITION_LABELS eliminado; APPROVED) |
| T-V18 | dev-backend | `tests/vinyls/vinylsRepository.test.mjs`, `tests/vinyls/repository-helpers.mjs` | REQ-V17, NFR-V06, AC-V08, AC-V09, AC-V10, AC-V11, AC-V15, AC-V20, AC-V23, AC-V32, AC-V36, AC-V39, AC-V42 | T-V06 | `repository-helpers.mjs` con doble Firestore en memoria y `mock.module` de `js/firebase.js` + `vinylsApiClient.js` (patrón `tests/books/`): alta manual sin red (AC-V08), defaults del doc `dg-…`/`mb-…` (AC-V09), dedup con merge sin tocar lo personal (AC-V10), transición `acquiredAt` idempotente y conservación al salir de `owned` (AC-V11), inmediatas vs «Guardar» (AC-V15), nota con `createdAt=serverTimestamp()` (AC-V20), estanterías multi-asignación y limpieza en lote (AC-V23), caché `metadataCachedAt` sin 2ª llamada (AC-V32), backfill (AC-V36), notas perezosas 0 consultas (AC-V39), cascada de `notes` en 1 lote (NFR-V06) y `SESSION_EXPIRED`; suite en verde | done (1 ronda de fixes: happy path `renameCollection`/`updateCollection` con rechazo de duplicado AC-V23, bucle de 10 reaperturas de caché AC-V32, export `DAY_MS` eliminado; suite combinada 40/40 en verde) |
| T-V19 | dev-backend | `tests/vinyls/ac-v24-nav-vinyls.test.mjs` | REQ-V17, NFR-V07, AC-V24, AC-V25 | T-V13 | Suite de navegación (patrón `tests/books/ac-b24-nav-books.test.mjs`): `#nav-vinyls` muestra `#vinyls-section` y oculta las 4 secciones previas (AC-V24), `#app-empty` se oculta y reaparece con el toggle (AC-V25), sin errores de consola; suite en verde | done (7/7 en verde: muestra `#vinyls-section`, oculta las 4 secciones previas, `aria-expanded` sincronizado, contadores mount/unmount, `#app-empty` restaurado con texto intacto, 0 errores de consola; dobles de `vinylsView` consistentes con las suites previas; code-reviewer APPROVED sin hallazgos; suite `tests/vinyls/` 92/92; UTF-8 sin BOM) |
| T-V20 | tech-lead | `js/vinyls/vinylsState.js` (benchmark, sin cambios de API) | NFR-V01, ALG-V01, ALG-V02 | T-V05, T-V09, T-V13 | Benchmark con 500 documentos sintéticos sobre `computeVinylsStats`, `filterVinyls` y `sortVinyls`: p95 ≤100 ms (`performance.now()`, 20 repeticiones) y render inicial de `#vinyls-section` ≤1 s tras pulsar «Vinilos»; valores anotados en el PR; sin regresiones AC-V26, AC-V27 ni AC-V28; API exportada de `vinylsState.js` intacta (cierre de la cadena T-V05..T-V20) | done (p95 VINYLS_BENCH=1: stats 2,97 ms, filter 18,87 ms, sort 21,57 ms, presupuesto ≤100 ms; render inicial de `#vinyls-section` = 775-775,5 ms con 500 tarjetas en Chrome headless con repository/API stubbeados, presupuesto ≤1 s, harness ad-hoc en temp no commiteado; sección interna no exportada con LCG semillado, warmup + 20 reps y p95 nearest-rank; 1 ronda de fixes LOW —`complete` compara con el parámetro `repetitions` y no con la constante—; API exportada intacta; suite `vinylsState` 13/13 en verde; `node --check` OK; UTF-8 sin BOM) |
| T-V21 | code-reviewer | (solo lectura) `openspec/changes/vinyls/*.md` + `git diff` | todos los `*-V*` | T-V13, T-V14, T-V15, T-V16, T-V17, T-V18, T-V19, T-V20 | Auditoría sin hallazgos abiertos de ambigüedad/testabilidad/cobertura AC (AC-V01..AC-V42 con tarea propietaria); cero inconsistencias de IDs entre specs-delta y tasks; cero tildes rotas o BOM | done (APPROVED sin rondas de fix: cobertura AC-V01..AC-V42 42/42 con tarea propietaria en las dos tablas; cero inconsistencias de IDs entre specs-delta y las dos tablas; reglas owner-only de vinyls sin `isValid*` verificadas; cero BOM/mojibake; diff pendiente del delta (sincronización de estados T-V01/T-V09) consistente con la raíz; waivers vigentes anotados en el Estado del delta) |

## Cambio «proxy-unificado» (Worker Cloudflare: Steam + IGDB + Discogs) — delta aprobado

Fuente de verdad: `openspec/changes/proxy-unificado/specs-delta.md` (namespace
`PX`). Reemplaza al proxy Steam actual por un Worker único con rutas `/steam/*`,
`/igdb/*` y `/discogs/*`; los secretos (`STEAM_API_KEY`, `IGDB_CLIENT_ID`,
`IGDB_CLIENT_SECRET`, `DISCOGS_TOKEN`) viven solo en Cloudflare
(`wrangler secret put`), nunca en el repo. T-PX01..T-PX05 comparten
`cloudflare/proxy/src/index.js`: en cadena, no en paralelo. T-PX06 y T-PX07
comparten `js/config.js` (segunda cadena). MOD del delta `vinyls`
(REQ-V01, API-V01/V02/V06, AC-V01/V02/V03/V06/V07): Discogs deja de usar el
token del cliente y pasa por el proxy. Referencia del proxy Steam original:
`cloudflare/steam-proxy-original.js` (código verbatim del usuario). Specs
citadas por ID (`rg "API-PX01" openspec/changes/proxy-unificado/`).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-PX01 | devops | `cloudflare/proxy/wrangler.toml`, `cloudflare/proxy/src/index.js` | REQ-PX01, D-PX01, AC-PX01, AC-PX20 | — | Scaffolding del Worker (`personal-tracker-proxy`): fetch handler con dispatch por path, esqueleto de rutas `/steam/*`, `/igdb/*`, `/discogs/*`, var `ALLOWED_ORIGIN` documentada en `wrangler.toml` (sin valores de secretos en ficheros); `node --check` OK; UTF-8 sin BOM | done (health `GET /` `{ok:true, service:"unified-proxy", routes}` y stubs `TODO(T-PX02..T-PX05)` 404 `Ruta no encontrada.`; CORS fail-closed con parseo SEC-PX03; log sin objeto de error (SEC-PX04, 1 hallazgo LOW de review); compatibility_date 2026-11-01; sin package.json/node_modules; UTF-8 sin BOM) |
| T-PX02 | dev-backend | `cloudflare/proxy/src/index.js` | API-PX01..PX04, API-PX08, ALG-PX01, ALG-PX02, NFR-PX05, REQ-PX02, REQ-PX09, AC-PX02..PX07, AC-PX24 | T-PX01 | Rutas Steam portadas con paridad del original (`cloudflare/steam-proxy-original.js`): health `GET /`, `GET /login` (302 OpenID con `openid.return_to`={primer origen de `ALLOWED_ORIGIN`}/callback y `realm` igual, sin eco de parámetros del usuario), `GET /callback` (POST `check_authentication`, solo `is_valid:true` ⇒ 302 `{primer origen}/#steamid={id}`; 401/400/502 con textos es de API-PX03), `GET /owned?steamid=` con trim+17 dígitos ⇒ 400 sin red, 500/502 de API-PX04 y normalización `{total, games[{appid,name,playtimeHours,lastPlayedAt}]}` idéntica al original (AC-PX24); verificación offline con fetch simulado en temp (la suite formal es T-PX08) | done (1 ronda de fixes: MAJOR — `return_to` sin validar eliminado como vector de open-redirect, `realm`/`return_to` sobre `primaryOrigin` según API-PX02/AC-PX03, helper muerto `steamidFromIdentity` eliminado; paridad de `/owned` verificada función a función contra el original; divergencias `/callback`/`/owned` con respaldo de spec API-PX03/API-PX04/ALG-PX02; `node --check` OK; UTF-8 sin BOM) |
| T-PX03 | dev-backend | `cloudflare/proxy/src/index.js` | API-PX05, API-PX08..PX10, ALG-PX04, NFR-PX04, REQ-PX03, AC-PX08..PX10, AC-PX23, AC-PX25 | T-PX02 | Ruta `/igdb/*`: passthrough POST fijo a api.igdb.com con `Client-ID` + `Authorization: Bearer` del token Twitch OAuth (`IGDB_CLIENT_ID`/`IGDB_CLIENT_SECRET`), token cacheado en memoria hasta `expires_in`; 400 sin path; 401/429 mapeados; sin secretos en logs/respuestas | done (trabajo preexistente en el árbol, auditado y verificado: code-reviewer APPROVED en 1 ronda de fixes —1 LOW: TTL por defecto de 300 s si Twitch omite `expires_in`—; qa: AC-PX08/PX09/PX10/PX25 PASS con fetch simulado (harness ad-hoc, la suite formal es T-PX08) y AC-PX23 con waiver —el bloque `IGDB_PROXY_URL` de `js/config.js` es preexistente y congelado por el usuario en P-4; su retirada es de T-PX06 según AC-PX16—; errores 400/500/502 con textos es de API-PX05; `node --check` OK; UTF-8 sin BOM) |
| T-PX04 | dev-backend | `cloudflare/proxy/src/index.js` | API-PX06, API-PX09, API-PX11, ALG-PX03, SEC-PX05, NFR-PX04, REQ-PX04, AC-PX11, AC-PX12 | T-PX03 | Ruta `/discogs/*`: passthrough a api.discogs.com añadiendo `Authorization: Discogs token=` desde el secret `DISCOGS_TOKEN`; soporta `/release/{id}` y `/releases/{id}`; mapeo 401/404/429; lista blanca de métodos; el valor del token nunca aparece en respuestas ni logs | done (lista blanca ALG-PX03 `/database/search`, `/release/{n}`, `/releases/{n}` ⇒ 400 sin upstream en otros paths; métodos GET/POST/PUT/DELETE, 405 el resto; 500 `Falta DISCOGS_TOKEN en el Worker.` tras path/método; upstream URL sin prefijo `/discogs` con query reenviada, `Authorization: Discogs token=` + User-Agent propio, passthrough byte a byte (NFR-PX04) y 401/404/429 propagados (AC-PX11/AC-PX12); 502 es sin loguear el error; code-reviewer APPROVED; qa 8/8 con fetch simulado; 1 ronda de fixes MAJOR de URL; `node --check` OK; UTF-8 sin BOM) |
| T-PX05 | devops | `cloudflare/proxy/src/index.js`, `cloudflare/proxy/wrangler.toml` | SEC-PX01..PX03, API-PX07, REQ-PX06, NFR-PX01, AC-PX13..PX15 | T-PX04 | CORS fail-closed con lista blanca `ALLOWED_ORIGIN` (dominio propio + `http://localhost:5500`; divergencia declarada del original, que fallaba abierto); timeout 10 s upstream con AbortController; OPTIONS 204; 403 origen no permitido; cero filtración de secretos | done (CORS fail-closed exact-match sin `*`/reflexión, sin `ALLOWED_ORIGIN` ⇒ 403 (D-PX09a); OPTIONS ⇒ 204 con cabeceras API-PX07 y `Vary: Origin`; `fetchWithTimeout` 10 s en los 5 fetch salientes ⇒ 502 con mensaje de contrato (NFR-PX01; la mención 504 de esta fila era errata, la spec manda 502); sin secretos en logs/respuestas (SEC-PX04); `wrangler.toml` placeholder documentado; code-reviewer APPROVED; qa 73/73 con fetch simulado (AC-PX13 26, AC-PX14 35, AC-PX15 12); `node --check` OK; UTF-8 sin BOM) |
| T-PX06 | dev-backend | `js/config.js`, `js/vinyls/vinylsApiClient.js` | REQ-PX05, REQ-PX07, D-PX08, API-PX11, AC-PX16, AC-PX17 | T-PX05 | `PROXY_URL` único en `js/config.js` (sustituye `STEAM_PROXY_URL`/`IGDB_PROXY_URL`); `js/games/gamesApiClient.js` usa el proxy nuevo; cliente de vinilos enruta Discogs vía `PROXY_URL` (MusicBrainz directo); sin referencias a `api.discogs.com` desde el navegador | done (D-PX08 manda: `PROXY_URL` canónico + `STEAM_PROXY_URL = PROXY_URL` alias deprecado —`gamesApiClient` sigue operando sin cambios de código, AC-PX16—; `IGDB_PROXY_URL` y `DISCOGS_TOKEN` retirados, 0 apariciones en `js/` y 0 llamadas del navegador a `api.discogs.com`; API-PX11 `discogsBaseUrl()`/`isDiscogsConfigured()` y ruta `{PROXY_URL}/discogs/...` sin cabecera `Authorization` (AC-PX17); MusicBrainz/CAA directos; `PROXY_URL` vacío ⇒ `NO_TOKEN` antes de construir URL y 0 fetch; smoke PASS, `node --check` OK; review: 2 LOW — comentario de `vinylsView.js:1965` corregido (touch-up declarado) y `tests/vinyls/helpers.mjs` aún con `DISCOGS_TOKEN`, migración de T-PX08) |
| T-PX07 | tech-lead | `js/config.js` | SEC-PX04, SEC-PX07, REQ-PX08, REQ-PX11, NFR-PX02, AC-PX18, AC-PX21, AC-PX26 | T-PX06 | `DISCOGS_TOKEN` retirado del cliente; bloqueante de negocio resuelto: token comprometido en e57a2f9 revocado/rotado antes de desplegar (SEC-PX07); limpieza de historial anotada (BFG o rotación como mitigación); UTF-8 sin BOM | done (`DISCOGS_TOKEN`/`IGDB_PROXY_URL` ya ausentes de `js/` (0 apariciones, retirada de T-PX06); nota SEC-PX07/AC-PX26/REQ-PX11 junto a `PROXY_URL` (+8 líneas, solo comentario): token de `e57a2f9` comprometido, revocar/rotar ANTES de desplegar, valor nuevo solo vía `wrangler secret put DISCOGS_TOKEN`, BFG/filter-repo opcional con rotación como mitigación aceptada, sin imprimir el valor; exports y valores byte-idénticos (REM-PX01); AC-PX18 verificado en `vinylsApiClient.js` sin tocar el fichero; AC-PX21 UTF-8 sin BOM sin mojibake; code-reviewer APPROVED sin hallazgos; waiver: rotación real pendiente de confirmación del usuario antes del despliegue) |
| T-PX08 | qa-engineer | `tests/vinyls/`, `tests/proxy/` | REQ-PX10, AC-PX19, AC-V01 | T-PX06, T-PX07 | Suites actualizadas y en verde sin red con fetch simulado (`mock.module`): tests que citaban `DISCOGS_TOKEN` migrados a `PROXY_URL` con cortocircuito `NO_TOKEN` antes de construir URL; pruebas de rutas Worker (health/login/owned/igdb/discogs) con dobles | done (doble de `js/config.js` en `tests/vinyls/helpers.mjs` migrado a `proxyUrl` con espejo `STEAM_PROXY_URL`, sin `DISCOGS_TOKEN`/`IGDB_PROXY_URL`; aserciones de Discogs sobre `{PROXY_URL}/discogs/...` sin cabecera `Authorization`; AC-V01 con 0 peticiones a Discogs y a PROXY_URL; suite nueva `tests/proxy/proxyWorker.test.mjs` 25 tests offline con fetch simulado (AC-PX02..AC-PX15) y reloj falso en AC-PX09; code-reviewer APPROVED tras 1 ronda de fixes (4 LOW); suites `tests/vinyls/` 93/93 y `tests/proxy/` 25/25 en verde; cero `DISCOGS_TOKEN` en tests/vinyls; UTF-8 sin BOM; waivers: paridad de T-PX02 (`rtime_last_played` date-only, `openid.identity`=`identifier_select` según AC-PX03) y errata 504 ⇒ 502 de NFR-PX01) |
| T-PX09 | devops | `cloudflare/proxy/README.md` | NFR-PX06, NFR-PX07, SEC-PX01, AC-PX22, AC-PX27 | T-PX05 | README de despliegue: `wrangler deploy`, `wrangler secret put` de los 4 secretos (nombres, nunca valores), `ALLOWED_ORIGIN`, rotación e higiene de secretos; cero secretos en el árbol del repo (verificado con grep) | done |

## Cambio «wishlist» (Lista de Deseos) — delta aprobado

Fuente de verdad: `openspec/changes/wishlist/specs-delta.md` (namespace
`*-W*`). Micro-tareas de 1–2 ficheros, un solo escritor por fichero,
dependencias explícitas. Reflejo de `openspec/changes/wishlist/tasks.md`
(T-W01..T-W15 `done`; solo queda la auditoría final T-W16).
Specs citadas por ID
(`rg "REQ-W01" openspec/changes/wishlist/`).
T-W01/T-W07 comparten `js/wishlist/wishlistState.js`, T-W02/T-W04 comparten
`js/wishlist/wishlistRepository.js` y T-W08/T-W09 comparten
`js/wishlist/wishlistView.js`: en cadena, no en paralelo. Tras T-W03 son
paralelizables T-W05, T-W06 y T-W10; T-W11 va tras T-W10 (reglas primero,
índices después) y T-W04 tras T-W02. T-W16 (auditoría final,
`code-reviewer`) cierra el delta sin issue propia. Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/wishlist/*.test.mjs"`
(glob, incompatibilidad Windows/Node 24 de la forma de directorio).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-W01 | dev-backend | `js/wishlist/wishlistState.js` | REQ-W06, REQ-W07, REQ-W12, ALG-W01, ALG-W05, DB-W03, D-W05, D-W07 | — | Módulo puro con el contrato 4.2 exacto: `normalizeWishlistItem` (defaults, nunca `undefined`/`NaN`, `titleNormalized` NFD sin tildes), `filterWishlistItems` (estado/categoría/prioridad/query), `sortWishlistItems` (4 claves, nulos al final, collación es-ES), `computeWishlistStats` (sumas por `status` sobre `price != null`) y `deriveWishlistPrintSnapshot` (agrupado por categoría, `cat_other` al final, subtotal por sección); UTF-8 sin BOM | done (1 ronda de fixes: exports `STATUS_LABELS`/`PRIORITY_LABELS` es-ES añadidos según D-W07/UI-W02; review APPROVED tras la 1ª ronda de fixes de T-W02/T-W03; `node --check` OK; UTF-8 sin BOM) |
| T-W02 | dev-backend | `js/wishlist/wishlistRepository.js` | REQ-W01, DB-W01, SEC-W03, ALG-W06, ALG-W07, D-W02 | — | Categorías en `users/{uid}/wishlist_categories` vía `js/firebase.js` con `SESSION_EXPIRED` sin sesión (patrón SEC-V03): `listWishlistCategories`, `seedWishlistCategories` idempotente con la tabla DB-W01 (solo crea las que falten), `upsertWishlistCategory` validando `^cat_[a-z0-9_]+$` con cero escrituras si falla y rechazo de id de sistema, `deleteWishlistCategory` solo `isSystem:false` reasignando a `cat_other` y `renameLegacyGamesCategory` (`cat_juegos` → `cat_games` en un `writeBatch`) | done (1 ronda de fixes (1 MAJOR + 1 MINOR): parámetro `uid` eliminado de todas las funciones —contrato 4.3 vs SEC-W03/SEC-V03, rutas siempre desde sesión con `SESSION_EXPIRED`— y `updatedAt` de reasignaciones vía `serverTimestamp()` de `js/firebase.js` (DB-W01); re-review APPROVED con 2 MINOR anotados (Timestamp vs ISO en T-W12; nota de montaje fallido en T-W08); `node --check` OK; UTF-8 sin BOM) |
| T-W03 | dev-frontend | `index.html`, `js/app.js` | REQ-W10, REQ-D2 (MOD), REQ-D3 (MOD), UI-W01, AC-W14 | — | Botón `#nav-wishlist` «Lista de deseos» en `#app-nav` (patrón `nav-vinyls`: `type="button"`, `aria-expanded`, `aria-controls`) y esqueleto completo de `#wishlist-section` con todos los IDs estables de UI-W01, los 2 `<dialog>` y el `<link>` a `css/wishlist.css`; en `js/app.js` alternancia excluyente con las 5 categorías previas y `#app-empty` oculto/restaurado; UTF-8 sin BOM | done (1 ronda de fixes (1 MAJOR): cableado completo de `#nav-wishlist` en `js/app.js` —rama `wishlist` en `setActiveSection`, `aria-expanded` en los 6 botones, `#app-empty` con texto intacto, import dinámico de `wishlistView.js` con `.catch` silencioso y reintento (el fichero no existe hasta T-W08)—; probe ad-hoc en temp: toggle excluyente, contadores mount/unmount y 0 errores de consola; 39 IDs wishlist únicos; `tests/vinyls/ac-v24-nav-vinyls.test.mjs` 7/7 sin regresiones; `node --check` OK; UTF-8 sin BOM) |
| T-W04 | dev-backend | `js/wishlist/wishlistRepository.js` | REQ-W02, REQ-W04, REQ-W05, REQ-W11, DB-W01, DB-W03, ALG-W02, ALG-W03, D-W01, D-W03 | T-W02 | Ítems: `listWishlistItems` (lectura tolerante + `normalizeWishlistItem`), `add/update/deleteWishlistItem` con defectos de DB-W01 y `updatedAt` en cada escritura, `importPendingFromLibraries` (ALG-W02: consultas `ownershipStatus=="wishlist"`/`owned==false`, dedupe por `sourceLibrary`+`sourceId`, lotes ≤ 400) y `markWishlistItemPurchased` (ALG-W03: idempotente, `getDoc` previo, `updateDoc` solo de los campos decididos + `updatedAt`, `targetAlreadyOwned` sin escrituras) | done (1 ronda de fixes (1 MINOR, DB-W01): docs importados con título en blanco se saltan sin placeholder, contados en `perLibrary[library].skipped`, dedupe/idempotencia ALG-W02 intactos (`seen` poblado antes del check y solo con docs escritos); re-review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W05 | dev-frontend | `js/wishlist/wishlistSearch.js` | REQ-W03, ALG-W04, D-W04, D-W06, Q-W01 | — | `searchWishlistCatalogs(query)` sin red propia: importa `searchVinyls`, `searchGames`/`searchRawgGames` y `searchBooks` y ejecuta `Promise.allSettled` (Q-W01: adaptar firmas solo aquí si difieren); `< 2` caracteres ⇒ `[]` sin red; mapeo a `WishlistCatalogSuggestion` (`library`, `externalId`, `title`, `subtitle`, `coverUrl`, `catalogUrl`); rechazos omitidos sin error rompiente | done (`searchWishlistCatalogs` con `Promise.allSettled` sobre los 3 clientes vía namespace imports (tolera `searchGames`/`searchRawgGames`, Q-W01), `< 2` caracteres ⇒ `[]` con 0 red, mapeo por campos reales de cada cliente (vinilos `mbid ?? discogsReleaseId`/artista, juegos RAWG `id`/plataformas/`rawgUrl`, libros work key ?? GB id ?? ISBN/autores), items sin título omitidos, `coverUrl`/`catalogUrl` `null` si faltan; extras para la vista: `groupWishlistCatalogSuggestions` y `WISHLIST_LIBRARY_LABELS` es-ES (UI-W04); sin `fetch`/caché propia (D-W04, D-W06); review APPROVED sin hallazgos; `node --check` OK; UTF-8 sin BOM) |
| T-W06 | dev-frontend | `css/wishlist.css` | REQ-W08, REQ-W12, UI-W02, UI-W05, UI-W06, AC-W12 | — | Estilos de `#wishlist-section` (grid de tarjetas, badges de categoría/prioridad/estado, diálogos, placeholder de portada con `onerror`) y bloque `@media print` completo: ocultar `#app-nav`, topbar, controles y acciones; listado en columnas por categoría con subtotales y fecha de generación | done (1 ronda de fixes (2 HIGH + 4 MED + 2 LOW de code-reviewer: grid duplicado en impresión, portada suelta impresa, `#wishlist-summary`/título ocultos, fecha/subtotales del fallback con `data-generated`/`data-category`/`data-subtotal`, naming canónico `wishlist-card-*`, `@page` y `:focus-visible`). Re-review APPROVED; 138/138 llaves; UTF-8 sin BOM; shell intacto) |
| T-W07 | dev-backend | `js/wishlist/wishlistState.js` | REQ-W11, AC-W05, AC-W10, AC-W11, AC-W15 | T-W01 | Cierre de la cadena del estado: casos límite documentados en el mismo módulo (colección vacía, `price:null` en el orden, prioridad como orden interno `high > normal > low`, snapshot sin secciones vacías) tras integrar los ajustes de T-W13 | done (comportamiento ya correcto, verificado con probes; cierre documentado en el propio módulo; API de T-W01 intacta; 1 ronda de fixes (1 LOW: cabecera reformulada a «supports», cierre vía suite T-W13 pendiente); review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W08 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-W02, REQ-W03, REQ-W06, REQ-W07, REQ-W10, UI-W02, UI-W03, UI-W04, UI-W06, D-W06, AC-W04, AC-W05, AC-W06, AC-W10, AC-W11, AC-W14 | T-W03, T-W05 | Orquestador base: render de tarjetas y diálogos, alta/edición/borrado contra el repo, búsqueda instantánea (debounce 300 ms, D-W06) y modo catálogo con resultados agrupados por biblioteca y alta prellenada, filtros combinables + 4 órdenes y resumen `#wishlist-summary` con `Intl es-ES EUR` | done (1595 líneas; `mountWishlist`/`unmountWishlist` patrón vinyls; diálogo de ítem con alta/edición/borrado (AC-W04); debounce 300 ms D-W06; catálogo agrupado con `WISHLIST_LIBRARY_LABELS` y alta prellenada (AC-W06); filtros combinables + 4 órdenes (AC-W10); resumen Intl es-ES EUR exacto (AC-W11); stubs inertes TODO(T-W09), sin `window.print`. 2 rondas de fixes (4 LOW de code-reviewer: prefill `catalogUrl`, lista oculta en modo catálogo, panel catálogo oculto al desmontar, búsqueda limpia al desmontar). qa smoke AC-W04/W05/W06/W10/W11/W14 PASS. `node --check` OK; UTF-8 sin BOM) |
| T-W09 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-W01, REQ-W05, REQ-W08, UI-W05, ALG-W03, ALG-W05, D-W02, AC-W01, AC-W03, AC-W08, AC-W09, AC-W12 | T-W04, T-W06, T-W08 | Cierre de la vista: `#wishlist-manage-categories` (listar, alta con slug validado, borrado solo de personalizadas), `#wishlist-import` (importación inversa con recuento en español), acción «Comprado» con promoción idempotente y feedback en español, y `#wishlist-print` que llama a `window.print()` sobre el snapshot puro | done (2 rondas de fixes: afterprint limpia `body.has-print` (UI-W05), guards `viewToken` mount/unmount (ALG-W03/AC-W07), llamadas redundantes eliminadas (REQ-W01), `pattern` de index.html alineado (AC-W02), guard anti doble clic (AC-W01) y `generatedAt` estable (UI-W05); qa: `tests/wishlist/` 44/44 con `t-w09-wishlist-view.test.mjs` 11/11, AC-W01/W03/W08/W09/W12 PASS; re-review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W10 | devops | `firestore.rules` | REQ-W09, SEC-W01, SEC-W02, REQ-F2 (MOD), AC-W13 | — | Añade `match /wishlist_items/{itemId}` y `match /wishlist_categories/{categoryId}` dentro del match de usuario con la helper existente `allow read, write: if isAllowedUser() && isOwner(userId);` sin funciones `isValid*()`; el legado `match /wishlist/{itemId}` y todos los matches y funciones previos quedan intactos; publicación manual anotada (patrón T-V14) | done (matches `wishlist_items/{itemId}` y `wishlist_categories/{categoryId}` dentro de `match /users/{userId}` con la helper exacta `isAllowedUser() && isOwner(userId)`, sin `isValid*`; legado `/wishlist/{itemId}` y matches/funciones previos byte a byte intactos; comentario de publicación manual patrón T-V14; llaves 86/86; dry-run con waiver «No currently active project»; UTF-8 sin BOM; review APPROVED sin hallazgos) |
| T-W11 | devops | `firestore.indexes.json` | REQ-F2 (MOD), DB-W02, Q-W02 | T-W10 | Los 4 índices compuestos de DB-W02 con `collectionGroup:"wishlist_items"` añadidos con la estructura existente preservada y sin redundantes; publicación manual anotada (patrón T-V15) | done (4 índices exactos: status ASC+addedAt DESC, categoryId ASC+addedAt DESC, status ASC+price DESC, categoryId ASC+priority DESC; tras el fix de despliegue del 01/12/2026 (la API rechaza índices con doble CONTAINS), el total real es 29 índices —33 previos menos 8 con doble CONTAINS— + 3 fieldOverrides intactos, sin duplicados; JSON validado con parse; UTF-8 sin BOM; despliegue real ejecutado por el usuario con --project personal-tracker-e0783; review APPROVED) |
| T-W12 | qa-engineer | `tests/wishlist/wishlistRepository.test.mjs`, `tests/wishlist/helpers.mjs` | AC-W01, AC-W02, AC-W03, AC-W04, AC-W07, AC-W08, AC-W09, AC-W13 | T-W04 | Suites con `node --test` + `mock.module` (patrón `tests/vinyls/`): seed idempotente con 0 escrituras en la 2ª pasada, validación de slug sin escrituras, rename `cat_juegos` → `cat_games` migrando ítems, CRUD con defectos de DB-W01, importación inversa (6 creados / 0 en la 2ª) y promoción idempotente en las 3 bibliotecas con los campos exactos de ALG-W03 | done (helpers con doble Firestore en memoria + `mock.module` de `js/firebase.js`; 10 tests: seed 10 categorías es con 0 escrituras en 2ª pasada (AC-W01), slug válido/inválido sin escrituras (AC-W02), rename con 3 ítems migrados y no-op en 2ª (AC-W03), CRUD + defectos DB-W01 (AC-W04), importación 6/0 y 6 saltados (AC-W07/W08), promoción vinilo con campos exactos de ALG-W03 (AC-W08), no-op 2ª marca `backlog`/`to_read` (AC-W09), 3 bibliotecas + owner-scope + `SESSION_EXPIRED` (AC-W13); suite glob `tests/wishlist/` 20/20 en verde; `node --check` OK; UTF-8 sin BOM; review APPROVED) |
| T-W13 | qa-engineer | `tests/wishlist/wishlistState.test.mjs` | AC-W05, AC-W10, AC-W11, AC-W15 | T-W01 | Suite del módulo puro: normalización de docs parciales sin `NaN`, filtros combinables, orden con nulos al final, stats exactas «3 pendientes · 30,00 € pendientes · 1 comprados · 5,00 € en total» y snapshot de impresión con `cat_other` al final; los fallos vuelven a T-W01 → T-W07 | done (10/10 en verde sin red: normalización parcial sin undefined/NaN, defectos EUR/`cat_other`/`normal`/`pending`, precios con coma ⇒ null (AC-W05); filtros AND, `price:null` al final, collación es-ES (AC-W10); stats literales exactas con U+00A0/U+00B7 (AC-W11); snapshot `cat_other` al final sin secciones vacías (AC-W15); `node --check` OK; UTF-8 sin BOM; review APPROVED) |
| T-W14 | qa-engineer | `tests/wishlist/wishlistSearch.test.mjs` | AC-W06, REQ-W11, Q-W01 | T-W05 | Suite del adaptador con `mock.module` de los 3 clientes: `< 2` caracteres sin red, agregación paralela, degradación cuando una biblioteca rechaza y mapeo de sugerencias con `catalogUrl` | done (6/6 en verde con `mock.module` de los 3 clientes + registro de fetch: `<2` caracteres ⇒ 0 peticiones, agregación paralela con barrera de deadlock, AC-W06 con libros rechazados ⇒ vinilos+juegos conservados y 0 `console.error`, mapeo completo con `catalogUrl` por biblioteca, Q-W01 `searchGames` preferido y fallback `searchRawgGames` vía `restore()`+re-mock; glob `tests/wishlist/` 33/33; `node --check` OK; UTF-8 sin BOM; review APPROVED con 3 LOW + 2 INFO no bloqueantes) |
| T-W15 | qa-engineer | `tests/wishlist/ac-w14-nav-wishlist.test.mjs` | AC-W14, REQ-D2 (MOD), REQ-D3 (MOD) | T-W08 | Suite de navegación (patrón `ac-v24-nav-vinyls.test.mjs`): `#nav-wishlist` presente con «Lista de deseos», sección excluyente, `#app-empty` oculto y sin imports rotos | done (7/7 en verde: «Lista de deseos» en `#nav-wishlist`, toggle excluyente de las 5 secciones previas, `#app-empty` oculto/restaurado con texto intacto, `aria-expanded` sincronizado, contadores mount/unmount y 0 errores de consola; glob `tests/wishlist/` 33/33; `node --check` OK; UTF-8 sin BOM; review APPROVED) |

## Estado (wishlist)

- T-W11 (#209), T-W12 (#210) y T-W13 (#211) completadas (ficheros disjuntos),
  revisadas por `code-reviewer` APPROVED sin hallazgos de bloqueo (INFO: el
  doble de Firestore ignora `orderBy`, índices de DB-W02 no testeables en
  local, Q-W02). Suites `tests/wishlist/` 20/20 en verde (repository 10 +
  state 10). Issues cerradas; sin dependientes liberados (T-W09 depende de
  T-W04/T-W06/T-W08, ya cerradas; T-W16 espera al resto del delta). Commit
  local sin `git push`.
- T-W14 (#212) y T-W15 (#213) completadas en paralelo (ficheros disjuntos):
  `tests/wishlist/wishlistSearch.test.mjs` (6/6: `<2` caracteres sin red,
  agregación paralela, degradación AC-W06, mapeo con `catalogUrl`, Q-W01
  `searchGames`/fallback `searchRawgGames`) y
  `tests/wishlist/ac-w14-nav-wishlist.test.mjs` (7/7: «Lista de deseos»,
  toggle excluyente, `#app-empty`, `aria-expanded`, 0 errores de consola;
  filtro de `ExperimentalWarning` de Node en la captura). Glob
  `tests/wishlist/` 33/33 en verde; `node --check` OK; UTF-8 sin BOM;
  code-reviewer APPROVED (3 LOW + 2 INFO no bloqueantes: registro `after`
  antes del import, filtro de ruido acotado). Commit 519cccb local sin
  `git push`. Cerradas; sin dependientes liberados (T-W09 depende de
  T-W04/T-W06/T-W08, ya cerradas; T-W16 espera a T-W09).
- T-W04 (#205), T-W05 (#202) y T-W10 (#204) completadas en paralelo (ficheros
  disjuntos), revisadas por `code-reviewer` (T-W04: 1 ronda de fixes, 1 MINOR
  DB-W01; T-W05 y T-W10 APPROVED sin hallazgos) y cerradas. Liberadas con
  etiqueta `ready`: T-W08 (#207, por T-W03+T-W05), T-W11 (#209, por T-W10),
  T-W12 (#210, por T-W04) y T-W14 (#212, por T-W05). Quedan `ready`: T-W06
  (#203), T-W07 (#206), T-W08, T-W11, T-W12 y T-W14. Commit local sin
  `git push` a petición del usuario.
- T-W09 (#208) completada: cierre de la vista en `js/wishlist/wishlistView.js`
  (stubs TODO(T-W09) sustituidos): `#wishlist-manage-categories` con seed
  idempotente (AC-W01), alta con slug `^cat_[a-z0-9_]+$` y cero escrituras si
  falla (AC-W02), borrado solo de personalizadas con confirmación y guard
  anti doble clic; `#wishlist-import` con recuento es y guarda de ocupado;
  acción «Comprado» idempotente vía `markWishlistItemPurchased`
  (`targetAlreadyOwned` sin escrituras, AC-W08/W09); `#wishlist-print` con
  `deriveWishlistPrintSnapshot`, hoja `.wishlist-print`, `generatedAt`
  estable y `window.print()` con limpieza en `afterprint` (AC-W12, UI-W05).
  2 rondas de fixes de code-reviewer (2 MEDIUM: afterprint + guards
  `viewToken`; 4 LOW: llamadas redundantes, `pattern` de index.html alineado
  a 3/6 hex, guard de borrado y fecha de impresión estable). Re-review
  APPROVED. qa: nuevo `tests/wishlist/t-w09-wishlist-view.test.mjs` 11/11
  (patrón helpers + mock.module + DOM falso) y glob `tests/wishlist/` 44/44
  en verde; AC-W01/W03/W08/W09/W12 PASS. `node --check` OK; UTF-8 sin BOM.
  Cerrada; queda solo la auditoría final T-W16 del delta (sin issue propia).
  Commit local sin `git push` a petición del usuario.

## Cambio «experiences» (Experiencias, Viajes y Conciertos) — delta aprobado

Fuente de verdad: `openspec/changes/experiences/specs-delta.md` (namespace
`*-E*`). Micro-tareas de 1–2 ficheros, un solo escritor por fichero,
dependencias explícitas. Reflejo de `openspec/changes/experiences/tasks.md`
(T-E01..T-E21, todas done; delta completo). Specs citadas por ID
(`rg "REQ-E01" openspec/changes/experiences/`).
T-E04→T-E05 comparten `js/experiences/experiencesRepository.js` y
T-E08→T-E09→T-E10 comparten `js/experiences/experiencesView.js`: en cadena,
no en paralelo. Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`
(glob, incompatibilidad Windows/Node 24 de la forma de directorio).
Publicación de reglas e índices manual en Firebase console tras T-E11 y
T-E12 (REQ-F2 MODIFIED).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-E01 | dev-backend | `js/experiences/experiencesState.js` | REQ-E09, REQ-E12, ALG-E01, ALG-E05..ALG-E09, DB-E03, D-E09 | — | Módulo puro con el contrato 4.2 exacto: `normalizeExperience`/`normalizeExperienceCategory` con todos los defectos de ALG-E01 (nunca `undefined`/`NaN`, tolerancia legado `done`/`date`/`description`), `computeDaysCount` inclusive (`end < start` ⇒ null), `isValidCategorySlug` (`^cat_[a-z0-9_]+$`), `filterExperiences` (estado/categoría/ticketStatus/query NFD sin tildes), `sortExperiences` (4 claves, nulos al final, collator es-ES, defecto recent/desc), `computeExperienceStats` (ALG-E06), `getVisitedCountryCodes`, `deriveCountrySummaries`, `computeRoulettePool` y `pickRandomExperience` con `random` inyectable | done (code-reviewer APPROVED; qa: 11/11 exports del contrato 4.2, fechas inclusive, `end < start` ⇒ null, ruleta con `random` 0/0.999, UTF-8 sin BOM; import cruzado de `WORLD_COUNTRY_COUNT` con T-E02) |
| T-E02 | dev-backend | `js/experiences/worldCountriesData.js` | REQ-E06, D-E04, ALG-E08 | — | Datos puros sin red según el contrato 4.5: `WORLD_COUNTRIES` (~249 ISO-2 con `nameEs` en español acentuado y `flagUrl` flagcdn), `WORLD_COUNTRY_COUNT`, `WORLD_MAP_PATHS` (paths SVG por código), `getCountry` y `flagUrl`; sin dependencias ni build step, UTF-8 sin BOM | done (249 entradas ISO-2, paths SVG simplificados equirectangulares 1000×500 con fallback para microterritorios; qa: BOM/tildes PASS, `node --check` OK) |
| T-E03 | dev-frontend | `index.html`, `js/app.js` | REQ-E09, REQ-D2 (MOD), REQ-D3 (MOD), UI-E01, UI-E02, UI-E06, AC-E13 | — | Botón `#nav-experiences` «Experiencias» (`aria-expanded`/`aria-controls`), `#experiences-roulette-open` «Modo Ruleta» en el topbar y esqueleto completo de `#experiences-section` (pestañas Lista/Mapa y Países, IDs de UI-E01, 4 `<dialog>`, link a `css/experiences.css`); en `js/app.js` alternancia excluyente con las 6 secciones previas, `#app-empty` oculto/restaurado y visibilidad del botón de ruleta | done (16 IDs de UI-E01, 4 `<dialog>`, pestañas Lista/«Mapa y Países»; `js/app.js` con patrón wishlist: import dinámico con `catch` silencioso; qa: 0 IDs duplicados, `<meta charset>` primera etiqueta; waiver: `css/experiences.css` y `experiencesView.js` llegan con T-E07/T-E08) |
| T-E04 | dev-backend | `js/experiences/experiencesRepository.js` | REQ-E01, REQ-E10, DB-E01, SEC-E03, ALG-E04, D-E01, D-E02 | — | Bloque Categorías del contrato 4.3: rutas `users/{uid}/experience_categories/{categoryId}` con `SESSION_EXPIRED` sin sesión (patrón SEC-V03); `seedExperienceCategories` idempotente con las 6 de DB-E01 (tildes exactas D-E02, 2ª pasada ⇒ 0 escrituras), `upsertExperienceCategory` validando slug sin escrituras si falla y rechazando ids de sistema, `renameExperienceCategory` y `deleteExperienceCategory` solo `isSystem:false` reasignando en `writeBatch` a `cat_challenges_other` con recuento | done (code-reviewer APPROVED; qa: tildes exactas D-E02, BOM 0, exports 4.3 completos; 1 ronda de fixes: reasignación por lotes ≤400 con recuento total, patrón booksRepository) |
| T-E05 | dev-backend | `js/experiences/experiencesRepository.js` | REQ-E02..REQ-E05, DB-E01..DB-E03, ALG-E01, ALG-E05, ALG-E07, ALG-E10, D-E03, D-E05, D-E06, D-E08, D-E09, D-E10, D-E11 | T-E04 | Bloque Experiencias del contrato 4.3: `listExperiences` híbrido ALG-E05 (solo las 3 consultas servidor de DB-E02), CRUD con defectos de DB-E01 y `modalType` denormalizado, `updatedAt` en cada escritura, validación rating 1-10 y Data URL ≤ 120·1024 bytes con rechazo en español (D-E10), `migrateLegacyExperiences` idempotente no destructivo (ALG-E10/D-E11) y `setExperienceStatus` (ALG-E07: reverso attended→ticket_bought, limpieza de rating según isRepeatable, invariante done⇒attended, no-op idempotente) | done (code-reviewer APPROVED tras 1 ronda: rating persistido solo con status done + rating heredado si isRepeatable:true (D-E05) y Data URL base64 validada múltiplo de 4 con rechazo es antes de escritura; smoke 10/10 con Firestore en memoria, node --check OK, UTF-8 sin BOM; bloque Categorías de T-E04 intacto) |
| T-E06 | dev-frontend | `js/experiences/experiencesApiClient.js` | REQ-E03, REQ-E04, API-E01, API-E02, ALG-E02, ALG-E03, D-E07, Q-E01 | — | Contrato 4.4 exacto: `searchCities` Open-Meteo (`?name=…&count=6&language=es&format=json`, AbortSignal 8 s, `country_code` a mayúsculas, error tipado `GEOCODING_UNAVAILABLE` ⇒ fallback manual) + `toTravelData`; `searchArtists` vía `discogsBaseUrl()` reimportado de `js/vinyls/vinylsApiClient.js` (`type=artist&q=…`, filtro type=artist, máx. 8 dedupe, degradación a []) y `buildManualArtist`; `query < 2` ⇒ [] sin red; sin tocar `js/vinyls/*` ni `js/config.js` | done (code-reviewer APPROVED; qa: smoke 8/8 con fetch simulado — query<2 ⇒ [] con 0 fetch, GEOCODING_UNAVAILABLE tipado, filtro/dedupe/máx 8 y degradación a [] —; `node --check` OK; BOM 0; waiver LOW: lat/lon no numéricos ⇒ null defensivo) |
| T-E07 | dev-frontend | `css/experiences.css` | REQ-E12, UI-E01, UI-E03, UI-E06, UI-E07, UI-E09, AC-E08, AC-E12 | T-E03 | Estilos namespaced de `#experiences-section` (grid de tarjetas, badges categoría/estado/entrada, pestañas, diálogos, placeholder de foto con `onerror`), mapa SVG (`.is-visited` resaltado, path atenuado), atlas `.flag--unvisited` (`grayscale(100%); opacity 0.45`) y `.flag--visited`, ruleta `.roulette--spinning` (~1.2 s) y `@media (prefers-reduced-motion: reduce)` que anula animaciones | done (code-reviewer APPROVED tras 1 ronda: selector scoped bajo `.experiences-dialog--roulette` y contraste real del trazo del mapa 3,2:1 con token `#756d61`; postcss parse limpio, 0 selectores globales, braces 126/126, UTF-8 sin BOM) |
| T-E08 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E02..REQ-E05, REQ-E09, UI-E03, UI-E04, UI-E05, ALG-E05, D-E08, AC-E03..AC-E07, AC-E14 | T-E03, T-E05, T-E06 | Orquestador base: mount/unmount con guard `viewToken`, tarjetas y filtros combinables (debounce 300 ms) + 4 órdenes, gestión de categorías (UI-E05) y los 3 formularios de `#experience-dialog` por `modalType` con búsqueda de ciudades (fallback manual) y de artistas (chips + manual), validaciones en español, alta/edición/borrado y transiciones de estado contra el repo | done (trabajo existente en el árbol sin commitear; verificado y sincronizado: orquestador de 3442 líneas con guard `viewToken`, 3 debouncers cancelados en unmount, 6 scopes dispuestos, filtros combinables ALG-E05 con debounce 300 ms y 4 órdenes, UI-E05 con slug readOnly y delete deshabilitado en filas de sistema, UI-E04 conmutada por `modalType`, 25 validaciones es-ES pre-escritura, stubs inertes TODO(T-E09)/TODO(T-E10); qa 7/7 PASS — node --check, sin BOM/mojibake, 23/23 imports, 39/39 IDs, suite tests/experiences/ 48/48; code-reviewer APPROVED sin rondas de fix, 2 LOW anotados: reasignación de slug secuencial 3127 y fallback de tamaño de Data URL 2543) |
| T-E09 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E06, REQ-E07, UI-E06, UI-E07, UI-E08, UI-E10, ALG-E06, ALG-E08, D-E04, AC-E08..AC-E11 | T-E02, T-E08 | Cierre del mapa: pestaña «Mapa y Países», render de `WORLD_MAP_PATHS` con clases visitado/no visitado, atlas con búsqueda y filtro Todos/Visitados/Pendientes, `#experiences-country-dialog` (bandera a color, recuentos, ciudades, días, gasto y lista clicable que abre la edición) y panel `#experiences-stats` con los dos bloques de UI-E10 en Intl es-ES | done (mapa `WORLD_MAP_PATHS` con `.is-visited`/`aria-disabled`, atlas con búsqueda 300 ms + filtro «Todos/Visitados/Pendientes», diálogo de país con recuentos/ciudades/días/gasto Intl es-ES y lista clicable que abre la edición, stats por eje travel/conciertos con «—» solo en top país/artista; limpieza en unmount del debounce y del SVG/flags; 1 ronda de fixes: 1 MEDIUM de gating por eje de UI-E10 + 1 LOW de estado muerto `openCountryCode` eliminado; re-review APPROVED; suite tests/experiences/ 48/48) |
| T-E10 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E08, UI-E02, UI-E09, ALG-E09, AC-E12 | T-E08 | Modo Ruleta: visibilidad del botón del topbar, `#experiences-roulette-dialog` con filtro de categoría y presupuesto máximo, animación ~1.2 s respetando `prefers-reduced-motion` (resultado inmediato sin animación), pool de pendientes, resultado con «Volver a girar» (re-pick determinista excluyendo el actual), «Ver / Editar» y «Marcar como realizada» (refresca lista/stats/mapa); mensaje es sin pendientes | done (pool vía `computeRoulettePool`/`pickRandomExperience` con random privado inyectado por parámetro ALG-E09; spin 1200 ms con token guard y reduced-motion inmediato; «Volver a girar» excluye el actual; «Marcar como realizada» vía `setExperienceStatus` con refresco; mensaje vacío verbatim; disposal en mount/unmount con `cancelRouletteSpin`; 2 rondas de fixes: 1 MAJOR re-habilitación de `roulette-done` + 4 MINOR de timer/export/stale result; re-review APPROVED; qa 10/10 PASS, suite tests/experiences/ 48/48; ronda extra (revisión de cierre 01/12): 2 LOW — parseo de presupuesto es-ES («1.234,56» ⇒ 1234,56) y reset `rouletteCurrent` al cambiar categoría/presupuesto; re-review APPROVED) |
| T-E11 | devops | `firestore.rules` | REQ-E10, SEC-E01, SEC-E02, REQ-F2 (MOD), D-E11, AC-E15 | — | Verifica byte a byte intacto el match preexistente `match /experiences/{itemId}` (`firestore.rules:302`, esquema legado) y añade únicamente `match /experience_categories/{categoryId}` con `allow read, write: if isAllowedUser() && isOwner(userId);` sin `isValid*()`; matches y funciones previos intactos; publicación manual anotada (patrón T-V14) | done (code-reviewer APPROVED; qa: inserción pura +14/−0, `:302` intacto, 29→30 matches, 0 `isValid*()` nuevos, llaves 90/90, BOM 0; waiver dry-run sin proyecto activo, patrón T-V14) |
| T-E12 | devops | `firestore.indexes.json` | REQ-F2 (MOD), DB-E02, Q-E02, AC-E16 | T-E11 | Los 3 índices compuestos de DB-E02 con `collectionGroup:"experiences"` (status+categoryId, status+startDate DESC, categoryId+startDate DESC) sin duplicados, estructura existente preservada, JSON validado; publicación manual anotada (patrón T-V15) | done (3 índices DB-E02 añadidos, 29→32 sin duplicados ni doble CONTAINS, 3 fieldOverrides intactos; JSON validado; waiver dry-run/publicación sin proyecto Firebase activo, patrón T-V15; issue #224 verificada y cerrada (01/12/2026), liberadas #225 (T-E13) y #228 (T-E16)) |
| T-E13 | qa-engineer | `tests/experiences/helpers.mjs` | REQ-E11, Q-E03 | T-E05 | Doble Firestore en memoria + `mock.module` de `js/firebase.js` (patrón `tests/wishlist/helpers.mjs`): store por usuario, `writeBatch`, contadores de escritura para probar la idempotencia del seed y sesión ausente ⇒ `SESSION_EXPIRED` | done (helpers 622 líneas: 15 nombres de `firebase.js` mockeados, store por usuario con `writeBatch` atómico, contadores de escritura, `orderBy` excluyente, `simulateMissingSession` ⇒ `SESSION_EXPIRED`; suite `tests/experiences/` 23/23 en verde; 1 ronda de fixes; re-review APPROVED; UTF-8 sin BOM; issue #225 cerrada, liberada #227 (T-E15)) |
| T-E14 | qa-engineer | `tests/experiences/experiencesState.test.mjs` | REQ-E11, AC-E01, AC-E06, AC-E10, AC-E11, AC-E12, AC-E14 | T-E01 | Suite del módulo puro sin red: normalización parcial sin `undefined`/`NaN` con defectos DB-E01, `computeDaysCount` inclusive y `end < start` ⇒ null, filtros combinables + query NFD, 4 órdenes con nulos al final y collator es-ES, stats de viajes (AC-E10) y conciertos con desglose de entradas (AC-E11), `deriveCountrySummaries`, pool por presupuesto y `pickRandomExperience` con `random` inyectable | done (suite pura sin red 23/23 en verde con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`; 1 fix de aserción: totalDays 8 inclusive; cobertura AC-E01/E06/E09-base/E10/E11/E12/E14; UTF-8 sin BOM) |
| T-E15 | qa-engineer | `tests/experiences/experiencesRepository.test.mjs` | REQ-E11, AC-E01, AC-E02, AC-E07, AC-E15, AC-E19 | T-E05, T-E13 | Suite con `node --test` + `mock.module`: seed idempotente (6 categorías acentuadas, 0 escrituras en 2ª pasada), slug válido/inválido sin escrituras, rechazo de borrado de sistema, borrado reasignando 2 experiencias a `cat_challenges_other`, CRUD con defectos, validación rating/Data URL sin escrituras, `setExperienceStatus` (isRepeatable, done⇒attended, reverso attended→ticket_bought, no-op), `migrateLegacyExperiences` (AC-E19) y `SESSION_EXPIRED` | done (trabajo existente en el árbol sin commitear; verificado y sincronizado: suite 35/35 en verde con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`; cobertura AC-E01/E02/E07/E15/E19 (base64 122880 límite inclusive, malformado %4 ⇒ 0 escrituras, AC-E15 11 puntos de entrada, AC-E19 con baseline y guard); UTF-8 sin BOM; code-reviewer APPROVED sin hallazgos; issue #227 cerrada) |
| T-E16 | qa-engineer | `tests/experiences/experiencesApiClient.test.mjs` | REQ-E11, AC-E04, AC-E05, Q-E01, Q-E03 | T-E06 | Suite con `globalThis.fetch` simulado: `searchCities` mapea Open-Meteo con `country_code` a mayúsculas, `query < 2` sin red, rechazo/timeout ⇒ `GEOCODING_UNAVAILABLE`, `searchArtists` filtra type=artist y dedupe, degradación a [] con proxy caído, sin config ⇒ sin petición y `buildManualArtist` con `source:"manual"` | done (suite nueva 13/13; glob `tests/experiences/` 48/48 en verde; fetch simulado con save/restore y mock timers (Q-E03), firmas reales de `discogsBaseUrl`/`isDiscogsConfigured` (Q-E01); AC-E04 con `toTravelData` directa tras 1 ronda de fixes (1 MEDIUM); AC-E05 con dedupe/degradación/0 peticiones sin config; UTF-8 sin BOM; code-reviewer APPROVED; issue #228 cerrada) |
| T-E17 | qa-engineer | `tests/experiences/ac-e13-nav-experiences.test.mjs` | REQ-E11, AC-E13, REQ-D2 (MOD), REQ-D3 (MOD) | T-E08 | Suite de navegación (patrón `ac-w14-nav-wishlist.test.mjs`): `#nav-experiences` presente con «Experiencias», sección excluyente con las 6 previas, `#app-empty` oculto, botón «Modo Ruleta» en el topbar y sin imports rotos | done (7/7 en verde: exclusividad con las 6 secciones previas, `#app-empty` restaurado con texto intacto, `aria-expanded` sincronizado, `#experiences-roulette-open` «Modo Ruleta» presente, exclusividad cruzada con `#nav-movies` y 0 errores de consola; 1 ronda de fixes (2 LOW: anclaje en el `<button` real y filtro de ruido solo para mensajes con prefijo `ExperimentalWarning:`); code-reviewer APPROVED) |
| T-E18 | qa-engineer | `tests/experiences/experiencesAtlas.test.mjs` | REQ-E11, AC-E08, AC-E09, AC-E10, AC-E11 | T-E09 | Suite del atlas y estadísticas sin DOM real de mapa: códigos visitados derivados de viajes `done` (mayúsculas, dedupe), clases coherentes con `WORLD_COUNTRIES`/`WORLD_MAP_PATHS`, resumen de país (recuento, ciudades dedupe, días, gasto) y stats de viajes con % del mundo y stats de conciertos con desglose y artista top | done (6/6 en verde: AC-E08 con clases reales extraídas de `experiencesView.js` (`experiences-flag flag--visited`, `is-visited`, `aria-disabled`), AC-E09 resumen de país con ciudades dedupe y «420,50 €», AC-E10 stats de viajes «2 países visitados (1%)» y AC-E11 desglose de conciertos «95,00 € en entradas» con artista top; 1 ronda de fixes (1 MEDIUM de espejo local + 1 LOW de bloques exactos redundantes); code-reviewer APPROVED) |
| T-E19 | qa-engineer | `tests/experiences/experiencesView.test.mjs` | REQ-E11, AC-E03, AC-E12, AC-E14 | T-E10 | Suite de la vista con mocks ligeros: dispatch del `#experience-dialog` por `modalType` (3 formularios), filtros combinables aplicados a la lista renderizada, ruleta con pool filtrado por presupuesto, resultado inmediato con `prefers-reduced-motion` simulado y acciones «Ver / Editar»/«Marcar como realizada» invocando `setExperienceStatus` | done (suite nueva 7/7 —AC-E03 ×2, AC-E14 ×2, AC-E12 ×3—; glob `tests/experiences/` 68/68 en verde; DOM falso ligero + `mock.module` de repository/apiClient (doble a nivel de vista, comentario justificado), timers simulados y doble de `window.matchMedia` (Q-E03); `Math.random` restaurado con `t.after()` (ALG-E09); UTF-8 sin BOM; code-reviewer APPROVED con 2 LOW corregidos en 1 ronda) |
| T-E20 | qa-engineer | `tests/experiences/ac-e18-language-encoding.test.mjs` | REQ-E11, AC-E18, NFR-E01 | T-E01..T-E19 | Suite de idioma y codificación: ficheros nuevos UTF-8 sin BOM con tildes/enes correctas en UI y documentación («Gastronomía», «Modo Ruleta», «¿Qué hacemos hoy?» y los `name` del seed), identificadores y valores internos en inglés, `npm test` sin romperse y sin dependencias nuevas ni build step | done (suite nueva 9/9: 21 ficheros del delta UTF-8 sin BOM sin mojibake, seed DB-E01 con tildes exactas D-E02, textos es verbatim, literales ingleses (`experiences`, `cat_travel`, `pending_ticket`, `startDate`) y sin dependencias/build step; glob `tests/experiences/` 77/77 en verde. Waiver: `package.json` sin `scripts.test` preexistente —el effective runner es el comando REQ-E11—, modificación fuera del alcance; code-reviewer APPROVED con 2 LOW corregidos en 1 ronda) |
| T-E21 | code-reviewer | `openspec/changes/experiences/` (read-only) | todos los `*-E*` (incl. AC-E17, NFR-E01) | T-E01..T-E20 | Auditoría final del delta sobre `proposal.md`, `specs-delta.md` y `tasks.md`: ambigüedad, IDs huérfanos, criterios no testables (AC-E16..AC-E18 y NFR-E01) y coherencia propuesta↔specs↔tareas; veredicto en `tasks.md` sin crear issues ni código de aplicación | done (APPROVED WITH FIXES: 1 MAJOR + 3 MINOR + 2 LOW, todos de documentación. Cobertura AC-E01..AC-E19 con tarea propietaria; cero IDs huérfanos tras citar AC-E17/NFR-E01 en T-E21; reglas owner-only sin `isValid*()` (`firestore.rules:316`, legado `:302` intacto); 3 índices DB-E02 intactos; suites `tests/experiences/` 77/77; UTF-8 sin BOM sin mojibake. Fixes aplicados en ambas tablas tasks.md; las 3 ediciones de una línea de `specs-delta.md` (comentario `isSystem`, errata «contenter», nota waiver `scripts.test` en NFR-E01) quedan definitivamente aplazadas por restricción de permisos del entorno (solo `tasks.md` editable), waiver documentado en el §Estado del delta; issue #233 cerrada) |

### Estado (catalog-ux-and-pending-filters)

- Delta completado (11/12/2026): T-CX-01..T-CX-99 `done` en las dos tablas;
  issues #307-#344 creadas y cerradas. Batería completa 710/710 en verde
  (T-CX-90); auditoría final T-CX-99 APPROVED tras 1 ronda de fixes (1 LOW:
  clamp de `durationMs` a [2500,3000] en `js/ui/toast.js`). Waivers: dry-run
  de T-CX-31 sin proyecto activo (patrón T-G14), repositorio de vinilos con
  check de solo longitud (puerta del esquema en servidor vía SEC-CX01),
  idx-04 clase `detail-cover` sobre los `<img>` existentes en lugar de
  wrappers (CSS por sección manda en anchos), resolución del ciclo del delta
  idx-02→idx-03→T-CX-30, y soporte mínimo aditivo de `posterUrl`/`coverUrl`
  en los repositorios de movies/series/games/books (autorizado). Commit
  `dc1dafe` en `dev` (32 ficheros, +6869/−391), sin `git push`.

## Cambio «experiences-map-pan-zoom» (pan/zoom del mapa + orden de fechas del viaje) — delta en curso

Fuente de verdad: `openspec/changes/experiences-map-pan-zoom/specs-delta.md`
(namespace `MP`; delta ADDED sobre el cambio `experiences`: REQ-E13, REQ-E14,
REQ-E15 + ALG-E11, UI-E11, UI-E12, AC-E20..AC-E25). Micro-tareas de 1–2
ficheros, un solo escritor por fichero, dependencias explícitas. Reflejo de
`openspec/changes/experiences-map-pan-zoom/tasks.md` (MP-T01..MP-T05).
Specs citadas por ID (`rg "REQ-E13" openspec/changes/experiences-map-pan-zoom/`).
`index.html`, `worldCountriesData.js`, `experiencesState.js`,
`experiencesRepository.js`, `experiencesApiClient.js`, `firestore.rules` e
`firestore.indexes.json` NO se tocan. Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`.

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| MP-T01 | dev-frontend | `js/experiences/mapViewport.js` | REQ-E13 (d, e), ALG-E11, §3.1 (contrato TS), D-E13 | — | Módulo puro nuevo (sin DOM, sin red) con el contrato exacto §3.1: `MAP_ZOOM_MIN=1`, `MAP_ZOOM_MAX=8`, `MAP_DRAG_THRESHOLD_PX=5`, `MAP_WHEEL_FACTOR=1.2`; `initialMapTransform()` ⇒ `{scale:1, tx:0, ty:0}`; `clampMapScale` acota a `[1, 8]` con entrada no finita ⇒ `MAP_ZOOM_MIN`; `zoomAtPoint` ancla `(ox, oy)` (`tx' = ox - (ox - tx) * (s'/s)`) y después clampa; `panBy` traslada y acota; `clampMapTranslation` (`w' >= viewportW` ⇒ `tx ∈ [viewportW - w', 0]`; `w' < viewportW` ⇒ `tx ∈ [0, viewportW - w']`, análogo en Y); `node --check` OK; UTF-8 sin BOM | done (9 exports exactos + `@typedef MapTransform`; `node --check` OK; smoke PASS; UTF-8 sin BOM) |
| MP-T02 | dev-frontend | `css/experiences.css` | UI-E11, REQ-E13 (a–c), NFR-E02 | — | `#experiences-map` `position:relative; overflow:hidden; cursor:grab;`, `.experiences-map--panning { cursor: grabbing; }`, `.experiences-map__controls` absoluto y 3 botones con anillo de foco visible; 0 selectores globales; reglas previas intactas; UTF-8 sin BOM | done (bloque namespaced añadido al final: `#experiences-map` relative/hidden/grab + `touch-action:none`, `--panning` grabbing, controles absolutos y botones 40×40 con `:focus-visible`; 132/132 llaves; líneas 1–1103 byte-idénticas; UTF-8 sin BOM) |
| MP-T03 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E13 (a–e), REQ-E14, UI-E11, UI-E12, D-E12, D-E14, D-E15, Q-E04, Q-E05, NFR-E02 | MP-T01, MP-T02 | Wiring: `wheel` `{ passive: false }` + `preventDefault()` con zoom ×1.2/÷1.2 anclado al cursor y escala acotada `[1, 8]`; Pointer Events con `setPointerCapture`, umbral 5 px (clic < 5 px abre `#experiences-country-dialog` como AC-E09; pan ≥ 5 px lo suprime y traslada), pinch de dos punteros, `pointercancel` limpio; controles `#experiences-map-zoom-in/out/reset` («Acercar»/«Alejar»/«Restablecer vista», `type="button"`) creados por la vista una vez por montaje; transformación CSS inline sobre `#experiences-map-svg` vía `applyMapTransform()`; re-render no resetea la vista; `unmountExperiences` libera listeners y resetea los 3 estados; expresión `isVisited ? ["is-visited"]` intacta (Q-E04); modal travel con `#experience-start-date` antes y adyacente a `#experience-end-date` y `#experience-days-count` justo después (REQ-E14/UI-E12), ALG-E01 y validaciones intactas; extensión mínima del stub del arnés (style, `setPointerCapture`, `options`) o waiver Q-E06 anotado; `node --check` OK; UTF-8 sin BOM | done (wiring completo con guards de stub: `on()` extendido con options, `applyMapTransform()` doble vía, `ensureMapControls()` idempotente, `setupMapViewport()` con umbral 5 px/supresión de clic/pinch, reset de estados en mount/unmount; fechas travel vía `buildStartDateField()`; Q-E04 intacta; Q-E06 sin extender el FakeElement; `node --check` OK; UTF-8 sin BOM; suite 77/77 en verde) |
| MP-T04 | qa-engineer | `tests/experiences/*.test.mjs` | REQ-E15, AC-E20..AC-E25, Q-E06 | MP-T03 | Suite en verde con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`: tests puros de `mapViewport.js`, presencia/etiquetas de controles, orden de fechas con `compareDocumentPosition` (AC-E23, sin `#experience-end-date` en `cat_concerts`/`cat_routes`), supresión de clic tras arrastre si el stub lo soporta; AC-E24 sin diffs en otras bibliotecas ni `index.html`; AC-E25 pinch con tests puros + waiver manual; waiver Q-E06 anotado | done (`mapViewport.test.mjs` nuevo AC-E20/21/22/25 + 3 bloques de vista AC-E21/22/23 con waiver Q-E06 (adyacencia por índice, arnés con `style`+`listenerOptions` anotado); suite **92/92** en verde; `node --check` OK; sin BOM; AC-E24 sin diffs en otras bibliotecas ni `index.html`) |
| MP-T05 | code-reviewer | (solo lectura) `openspec/changes/experiences-map-pan-zoom/*.md` + `git diff` | todos los IDs del delta | MP-T04 | Auditoría sin hallazgos abiertos: cobertura AC-E20..AC-E25 con tarea propietaria, cero inconsistencias de IDs entre las dos tablas, Q-E04/Q-E05/NFR-E02 verificados y waiver Q-E06 anotado | done (APPROVED WITH FIXES tras 2 rondas: ronda 1 —guard idempotente `mapViewportBound`, pinch container-relative, skip `deltaY===0`, clampAxis/comentario; ronda 2 —`modalType` parametrizado en `buildCommonFields`, token `--experiences-border` en css:1168, `suppressNextMapClick` limpiado en teclado; HIGH «untracked» resuelto en staging y fix-4 verificado en fuente; hallazgo de `preventDefault` descartado con verificación en fuente 2546-2549; suite 92/92; BOM 0) |

## Estado (experiences-map-pan-zoom)

- Delta aprobado por el usuario (02/12/2026): REQ-E13 (pan/zoom), REQ-E14
  (orden de fechas del viaje) y REQ-E15 (tests). Matriz MP-T01..MP-T05
  rellenada en las dos tablas. Mapa de issues: MP-T01=#235 (ready),
  MP-T02=#236 (ready), MP-T03=#237, MP-T04=#238, MP-T05=#239 (blocked;
  se liberan cerrando su dependencia). MP-T01..MP-T03 delegadas a
  `dev-frontend`; MP-T04 a `qa-engineer` y MP-T05 a `code-reviewer`
  tras la implementación. Commit final previsto en la rama `dev`.

## Cambio «experiences-osm-map» (Leaflet + mapa OSM) — delta aprobado

Fuente de verdad: `openspec/changes/experiences-osm-map/specs-delta.md`
(namespace `OSM`; delta ADDED/MODIFIED sobre los cambios `experiences` y
`experiences-map-pan-zoom`, ambos aplicados: REQ-E16..E20, REQ-E06/E13/E15,
UI-E06/E13/E14, ALG-E08/E11/E12, ALG-E13, AC-E08, AC-E20..E25, AC-E26..E31,
NFR-E02/E03, Q-E04..E10, D-E12..E19). Micro-tareas de 1–2 ficheros, un solo
escritor por fichero, dependencias explícitas. Reflejo de
`openspec/changes/experiences-osm-map/tasks.md` (OSM-T01..OSM-T09). Specs
citadas por ID (`rg "REQ-E16" openspec/changes/experiences-osm-map/`).
Sustituye el render SVG y la matemática de viewport por Leaflet 1.9.4 (CDN con
SRI) + teselas OpenStreetMap + capa GeoJSON; `worldCountriesData.js` queda
byte-idéntico (D-E19). Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`.

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| OSM-T01 | dev-frontend | `js/experiences/worldCountriesGeoJson.js` (nuevo) | REQ-E18, §4.2, D-E18, Q-E09 | — | Módulo de datos puros sin red con `WORLD_COUNTRIES_GEO_JSON`: fuente única = conversión determinista de `WORLD_MAP_PATHS` (`lon = x·0.36 − 180`, `lat = 90 − y·0.36`); `FeatureCollection` con exactamente `WORLD_COUNTRY_COUNT` features, `properties.iso_a2` `^[A-Z]{2}$` en paridad con `WORLD_COUNTRIES`; geometrías solo `Polygon`/`MultiPolygon` WGS84 (anillo cerrado, ≥ 4 posiciones, coordenadas en rango; paths abiertos se cierran); `node --check` OK; UTF-8 sin BOM | done (fallback degenerado con clamp WGS84 —corrige Tuvalu con `lon` 180,072→≤180—; 249 features, paridad Q-E09, 173 Polygon/76 MultiPolygon, anillos cerrados ≥ 4 posiciones; `node --check` OK; sin BOM) |
| OSM-T02 | dev-frontend | `index.html` | REQ-E16, UI-E06, UI-E13, D-E12, Q-E07 | — | `<link>` de `leaflet.css` tras `css/experiences.css` (línea 22) y `<script>` clásico sin `defer` de `leaflet.js` antes de `js/app.js` (línea 3238), versión fijada 1.9.4 con `integrity` sha384 y `crossorigin="anonymous"` (hashes verificados por el orquestador contra fuentes publicadas: QGIS, LINZ basemaps, Leaflet.TileLayer.Swiss); `<svg id="experiences-map-svg">` retirado y comentario UI-E06 reescrito, `#experiences-map` vacío; resto byte-idéntico; UTF-8 sin BOM | done (etiquetas CDN con los SRI de #240; script clásico antes de `app.js`; diff 8+/4− con el resto byte-idéntico; `#experiences-map` vacío; UTF-8 sin BOM) |
| OSM-T03 | dev-frontend | `js/experiences/mapViewport.js` | REQ-E13, REQ-E17..E19, ALG-E11/E12/E13, §4.1, D-E13/E14/E16/E17, NFR-E02 | OSM-T01 | Refactor completo a controlador Leaflet con el contrato §4.1 exacto: sin matemática de viewport; exports `MAP_INIT_OPTIONS`, `MAP_INITIAL_VIEW`, `MAP_TILE_URL`, `MAP_TILE_ATTRIBUTION`, `MAP_FALLBACK_MESSAGE`, `MAP_GEOJSON_STYLE_VISITED/_UNVISITED` (hex exactos D-E16), `isLeafletAvailable()`, `collectCityMarkers()` (ALG-E13, dedupe local `markerCityKey`, primera ocurrencia) y `createMapController()` con `mount()` (setView único del módulo, tileLayer OSM, zoom topright «Acercar»/«Alejar», `L.geoJSON` con `style` por `iso_a2 ∈ currentVisited`, clics resueltos en el momento, popup ligero solo en no visitados) + `render()` (setStyle + rebuild de marcadores, sin `L.map`/`setView`) + `invalidateSize()` + `destroy()` idempotente; `node --check` OK | done (497 líneas, los 10 exports exactos del §4.1; setView único en `mount()`, clics contra `currentVisited` mutable, popup `nameEs` solo no visitados, `markerCityKey` local sin importar `experiencesState.js`; `node --check` OK; sin BOM) |
| OSM-T04 | dev-frontend | `css/experiences.css` | REQ-E13, UI-E11, UI-E13, UI-E14, D-E16 | OSM-T02 | `.experiences-map` con `height: 60vh; min-height: 320px;`, estilos de `.leaflet-container` y del `<p role="status">` de degradación; retiradas las reglas `.experiences-map__svg*` (676-707), `.experiences-map__controls*`, `.experiences-map--panning`, el bloque de pan/zoom propio (1105-1175) y la referencia en `prefers-reduced-motion` (1098); tokens `--experiences-map-fill/-muted/-stroke` sin uso retirados; reglas `.experiences-flags*/.experiences-flag*` byte-idénticas; UTF-8 sin BOM | done (60vh/320px + `#experiences-map.leaflet-container` + `p[role="status"]`; 0 restos de reglas/tokens retirados; banderas byte-idénticas salvo el terminador obligatorio del selector en `prefers-reduced-motion`; llaves 124/124; UTF-8 sin BOM) |
| OSM-T05 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E06, REQ-E13, REQ-E17..E19, UI-E06/E11/E13/E14, ALG-E08, §4.3, D-E15, NFR-E02/E03 | OSM-T02, OSM-T03 | Wiring: imports de `createMapController`/`collectCityMarkers`/`MAP_FALLBACK_MESSAGE` y `WORLD_COUNTRIES_GEO_JSON`; eliminados el import/consumo de `WORLD_MAP_PATHS` y todo el código SVG (renderWorldMap, mapTransform, pinch, controles, suppressNextMapClick); `activateTab("map")` ⇒ renderMapTab() → ensureMapMounted() (mount con datos iniciales; `MAP_FALLBACK_MESSAGE` si no hay `window.L`) → invalidateMapSize(); callbacks `openCountryDialog` (línea 2052 intacta); `unmountExperiences` ⇒ `mapController?.destroy()`; `createFlagEntry` byte-idéntica; `node --check` OK | done (wiring §4.3 completo con orden único renderMapTab→ensureMapMounted→invalidateMapSize; `showMapFallback()` con `p role="status"`; unmount con `destroy()`; `eventCountryCode` conservado porque lo usan los handlers de banderas byte-idénticos —decisión Q-E10—; 0 referencias muertas; `node --check` OK; sin BOM) |
| OSM-T06 | qa-engineer | `tests/experiences/experiencesAtlas.test.mjs` | AC-E08 (MOD), AC-E28, AC-E30, Q-E04, Q-E09, Q-E10 | OSM-T01, OSM-T05 | Suite en verde: importa `WORLD_COUNTRIES_GEO_JSON`; paridad bitónica con `WORLD_COUNTRIES` y geometrías WGS84 válidas; regex de fuente sustituidas (`WORLD_COUNTRIES_GEO_JSON`, `MAP_GEOJSON_STYLE_VISITED`, `collectCityMarkers`, `openCountryDialog`); `aria-disabled` de banderas extraído de `createFlagEntry`; aserciones de la cuadrícula y AC-E09/E10/E11 byte-idénticas; sin imports muertos | done (7/7 en verde: paridad bitónica Q-E09, test WGS84 nuevo, regex de fuente nuevas, `FLAG_ARIA_DISABLED` de `createFlagEntry`, `MAP_VISITED_STYLE/_UNVISITED` de `styleForFeature`; cuadrícula byte-idéntica; `ac-e18` 9/9) |
| OSM-T07 | qa-engineer | `tests/experiences/mapViewport.test.mjs`, `tests/experiences/experiencesView.test.mjs` | REQ-E15, REQ-E20, AC-E20..E22, AC-E24, AC-E25, AC-E26..E29, Q-E05..E08 | OSM-T03, OSM-T05 | Doble observable de `window.L` (spies setStyle/bindTooltip/invalidateSize/remove): constantes exactas, `collectCityMarkers` puro, mount idempotente con `setView([20,0],2)` exactamente una vez, render sin `L.map`/`setView`, destroy idempotente, clic dinámico contra `currentVisited` vigente; en la vista: `L.map` una vez con las 6 opciones, `invalidateSize()` tras activar la pestaña, degradación con `window.L === undefined` sin excepción, clic visitado ⇒ `openCountryDialog`; AC-E23 intacto; waiver Q-E07 en cabecera | done (18/18 en verde: setView count === 1 en mount y 0 en render/invalidate/destroy, AC-E26..E29 PASS, clic dinámico contra `currentVisited` vivo con popup solo en no visitados, AC-E21/22 eliminados por sin vigencia, AC-E23 intacto, waiver Q-E07 anotado) |
| OSM-T08 | qa-engineer | (verificación) `tests/experiences/*.test.mjs` + `git diff` | REQ-E15, AC-E30, NFR-E03 | OSM-T06, OSM-T07 | Batería completa en verde; `git diff --name-only` sin `js/vinyls|movies|series|games|books|wishlist/`, `firestore.*` ni `js/app.js`; `worldCountriesData.js` byte-idéntico (D-E19); `node --check` de los 3 JS; sin BOM (AC-E18 en verde); verificación manual AC-E31 anotada | done (batería 89/89; diff solo en los 6 ficheros del delta + 3 suites; D-E19 verificado; `node --check` 3/3; sin BOM; AC-E31 queda como verificación manual del usuario, waiver Q-E07) |
| OSM-T09 | code-reviewer | (solo lectura) `openspec/changes/experiences-osm-map/*.md` + `git diff` | todos los IDs del delta | OSM-T08 | Auditoría sin hallazgos abiertos: cobertura AC-E26..AC-E31 con tarea propietaria, cero inconsistencias de IDs, paridad Q-E09, SRI Q-E07, idempotencia Q-E08, banderas intactas Q-E10, D-E19 y waivers Q-E07/AC-E31 anotados | done (cobertura AC-E26..E31 verificada; D-E19; SRI colocado según #240. 3 LOW: errata OSM-T07→OSM-T09 en proposal.md:112 y enumeración de 5/6 opciones en AC-E27 de specs-delta.md:193 —aplazadas por restricción de permisos, solo tasks.md editable, patrón T-E21—; artefactos sueltos `.probe.txt`/`firestore-debug.log` excluidos del commit) |

### Issues

Mapa de issues (cambio `experiences-osm-map`): OSM-T01=#241, OSM-T02=#240,
OSM-T03=#242, OSM-T04=#244, OSM-T05=#243, OSM-T06=#245, OSM-T07=#246,
OSM-T08=#248, OSM-T09=#247 (`blocked` por OSM-T08). Las issues bloqueadas se
liberan cerrando su dependencia. SRI sha384 de Leaflet 1.9.4 verificado por el
orquestador contra fuentes publicadas (QGIS developersmap, LINZ basemaps,
Leaflet.TileLayer.Swiss) e incluido en #240 (Q-E07). Verificación manual de
AC-E31 (waiver Q-E07) anotada en `openspec/changes/experiences-osm-map/tasks.md`.

### Estado (experiences-osm-map)

- Delta `experiences-osm-map` completado (02/12/2026): OSM-T01..OSM-T09 `done`
  en las dos tablas; issues #240-#248 cerradas. Implementación delegada a
  `dev-frontend` en 4 sesiones (OSM-T01/T02 con fix del fallback degenerado de
  Tuvalu; OSM-T03; OSM-T04; OSM-T05 con `eventCountryCode` conservado porque lo
  usan los handlers de banderas byte-idénticos, Q-E10). QA: atlas 7/7,
  controlador/vista 18/18 y batería completa 89/89 en verde con
  `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`.
- Auditoría OSM-T09 (code-reviewer): 3 LOW. Los 2 de documentación (errata
  OSM-T07→OSM-T09 en `proposal.md:112` y enumeración de 5/6 opciones en AC-E27
  de `specs-delta.md:193`) quedan aplazados por restricción de permisos del
  entorno (solo `tasks.md` editable), patrón T-E21; waiver documentado aquí.
  El 3.º (artefactos sueltos `.probe.txt`/`firestore-debug.log`) se resuelve
  excluyéndolos del commit. Resto del delta verificado por T01..T08 (paridad
  Q-E09, SRI vs #240 Q-E07, setView único Q-E08, banderas Q-E10, D-E19).
- AC-E31 (verificación manual: teselas OSM reales, zoom en español, popups,
  marcadores y CDN bloqueado) pendiente de comprobación por el usuario en
  `http://localhost:5500`; waiver Q-E07 anotado.

## Cambio «ui-mobile-cards-unification» (Tarjetas uniformes + mobile-first) — delta aprobado

Fuente de verdad: `openspec/changes/ui-mobile-cards-unification/specs-delta.md`
(namespace `U`; REQ-U01..U10, UI-U01..U07, AC-U01..U13, NFR-U01..U04,
D-U01..D07, Q-U01/Q-U02). Micro-tareas de 1–2 ficheros, un solo escritor por
fichero, dependencias explícitas. Reflejo de
`openspec/changes/ui-mobile-cards-unification/tasks.md` (T-U01..T-U22).
Specs citadas por ID
(`rg "REQ-U01" openspec/changes/ui-mobile-cards-unification/`).
`index.html` es compartido por T-U02 y T-U03 (cadena estricta, nunca en
paralelo); T-U11..T-U14 esperan a T-U03 y T-U15..T-U17 a T-U02. T-U04..T-U10
son paralelizables entre sí tras T-U01 (hojas CSS disjuntas). Prohibido tocar
`js/*State.js`, `*Repository.js`, `*ApiClient.js`, `js/firebase.js`,
`js/config.js`, `firestore.rules`, `firestore.indexes.json`; renombrar
IDs/clases/`data-*-role` (D-U05) o introducir paletas nuevas (UI-U04).
Ejecución de suites: `node --test --experimental-test-module-mocks
"tests/**/*.test.mjs"` (glob, por la incompatibilidad Windows/Node 24).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-U01 | dev-frontend | `css/app.css` | REQ-U07, REQ-U08, UI-U04, NFR-U01, D-U05 | — | `.app-nav__item` con la receta visual común solo con tokens de `css/app.css:14-21` (`--panel`/`--border`/`--text`/`--accent`/`--radius`), estados `:hover` y `.is-active` idénticos para los 7 botones; bloque móvil (≤ 560 px): `#app-nav` carrusel táctil (`flex-wrap: nowrap`, `overflow-x: auto`, `scroll-snap-type: x mandatory`, D-U01) con botones `flex: 0 0 auto` sin aplastarse; reglas comunes anti-desbordamiento del shell; sin tocar `js/app.js` ni el DOM de `index.html`; AC-U08 | done (43/43 llaves, sin BOM, sin hex nuevos en las reglas de nav; escritorio intacto) |
| T-U02 | dev-frontend | `index.html` (5 plantillas de tarjeta: `movie/series/game/book/vinyl-card-template`) | REQ-U02, UI-U01, D-U05, D-U06 | — | Exterior mínimo en las 5 plantillas: portada + título + subtítulo + fila de insignias según la tabla UI-U01; sin nodos de texto largo; IDs, clases y `data-*-role` intactos (D-U05); ★ externa como insignia opcional (D-U06); AC-U03 (parcial) | done (+23/−6: `*__rating` a la fila de insignias, books subtítulo = autor, vinyls título→artista; sin renombres; batería 511/511) |
| T-U03 | dev-frontend | `index.html` (4 diálogos: `movie/series/game/book-detail`) | REQ-U04, REQ-U05, UI-U02a, UI-U02b, D-U04, D-U05, AC-U05, AC-U06 | T-U02 | Datos personales/seguimiento antes de la sinopsis en los 4 diálogos; `#movie/series/game-detail-overview` y `#book-detail-description` envueltos en `<details class="*-detail__synopsis"><summary>Sinopsis|Descripción</summary>` sin atributo `open`, IDs interiores conservados; resto de diálogos sin cambios (D-U04) | done (4 diálogos reordenados; `<details class="*-detail__synopsis">` en :419/:845/:1428/:2023 sin `open`; Sinopsis ×3 + Descripción; IDs interiores intactos; resto byte-idéntico; batería 511/511; sin BOM) |
| T-U04 | dev-frontend | `css/movies.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U03c, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | `.movie-card`/`.movies-grid`: `height: 100%` + `min-width: 0`, portada `aspect-ratio: 2/3` + `object-fit: cover`, ellipsis/line-clamp 2; móvil: grid `repeat(2, minmax(0, 1fr))` gap compacto, diálogo `90vh`+`90dvh` con scroll interno, objetivos 44 px; estilos del aviso compacto (UI-U03c) y del badge + botón «Añadir a biblioteca»; AC-U01, AC-U02, AC-U04, AC-U09..U11 (movies) | done (+194/−7: hint + `#movie-detail-add` + `details.movie-detail__synopsis`; móvil 2 columnas gap 10px, 90vh→90dvh, 44px; 137/137 llaves, sin BOM) |
| T-U05 | dev-frontend | `css/series.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U03c, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.series-card`/`.series-grid` (aspect-ratio 2/3) y el aviso compacto de serie | done (+184/−7: hint + `#series-detail-add` + `details.series-detail__synopsis`; móvil 2 columnas gap 10px, 90vh→90dvh, 44px, guard `[hidden]`; 173/173 llaves, sin BOM) |
| T-U06 | dev-frontend | `css/games.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U03c, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.game-card`/`.games-grid` (aspect-ratio 3/4) y el aviso compacto de juego | done (hint + `#game-detail-add` + `details.game-detail__synopsis`; móvil 2 columnas gap 8px, 90vh→90dvh, 44px; dlc-row intacto; 166/166 llaves, sin BOM) |
| T-U07 | dev-frontend | `css/books.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U03c, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.book-card`/`.books-grid` (aspect-ratio 2/3) y el aviso compacto de libro | done (hint + `#book-detail-add` + `details.book-detail__synopsis`; portada SVG intacta; móvil 2 columnas gap 10px, 90vh→90dvh, 44px; 164/164 llaves, sin BOM) |
| T-U08 | dev-frontend | `css/vinyls.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.vinyl-card`/`.vinyls-grid` (aspect-ratio 1/1); sin aviso de biblioteca (D-U04) | done (+117: título line-clamp 2, artista ellipsis, año como badge, móvil 2 columnas gap 10px, 90vh→90dvh, 44px; 164/164 llaves, sin BOM; gap UI-U07 documentado en `.vinyl-track-row__favorite` 32×32) |
| T-U09 | dev-frontend | `css/wishlist.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.wishlist-card`/`.wishlist-list` (aspect-ratio 4/3): sin descripción en el exterior, precio como metadato compacto; `@media print` intacto | done (+158/−23: cover 4/3, título line-clamp 2, regla de descripción retirada, precio como chip, diálogos 90vh→90dvh, móvil 2 columnas, 44px; `@media print` byte-idéntico; 145/145 llaves, sin BOM) |
| T-U10 | dev-frontend | `css/experiences.css` | REQ-U01..U03, REQ-U08, UI-U01, UI-U05..U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.experience-card`/`.experiences-grid` (aspect-ratio 4/3): sin notas/fechas/coste detallado en el exterior; tokens `--experiences-*` intactos | done (card 100%/min-width 0, título line-clamp 2 + `.experience-card-subtitle`, diálogos 90vh→90dvh, móvil 2 columnas gap 8px, 44px; 133/133 llaves, suite 89/89; tokens/mapa/ruleta intactos) |
| T-U11 | dev-frontend | `js/movies/moviesView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07 | T-U03 | `DETAIL_CATALOG_HINT` con el texto compacto «No está en tu biblioteca» (misma constante, D-U07); badge + botón «Añadir a biblioteca» (`#movie-detail-add`) cableado al flujo de alta de tarjeta, oculto si el ítem ya está en biblioteca; `role="status"` de `ensureDetailHintNode` conservado | done (+145/−8: hint `.movie-detail__hint` (mantiene `movies-hint`) + badge + `#movie-detail-add` vía `addCatalogMovie` compartido; raw en `detailState`; batería 511/511; sin BOM) |
| T-U12 | dev-frontend | `js/series/seriesView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07 | T-U03 | Igual que T-U11 para serie (`DETAIL_CATALOG_HINT`; `#series-detail-add`) | done (+167/−13: hint `.series-detail__hint` + `#series-detail-add` vía `addSeriesToLibrary` → `{ok,message}` con `buildDetailAddPayload`; suite series 107/107; sin BOM) |
| T-U13 | dev-frontend | `js/games/gamesView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07 | T-U03 | Igual que T-U11 para juego (`DETAIL_CATALOG_HINT`; `#game-detail-add`) | done (+216/−12: hint `.game-detail__hint` + `#game-detail-add` vía `addCatalogGameToLibrary` compartido con guard `detailAddPending`; suite games 87/87; DLC/Steam intactos; sin BOM) |
| T-U14 | dev-frontend | `js/books/booksView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07, Q-U01 | T-U03 | Igual que T-U11 para libro (`DETAIL_NOT_IN_LIBRARY_MESSAGE`; `#book-detail-add`); verificar Q-U01 y aplicar el patrón `<details>` solo si procede | done (hint `.book-detail__hint` + `#book-detail-add` vía flujo compartido `addCatalogItemToLibrary`; Q-U01: sin otros bloques largos de catálogo; suite books 66/66; sin BOM) |
| T-U15 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-U02, UI-U01, D-U03 | T-U02 | Exterior de `.vinyl-card` sin texto largo (subtítulo = artista, insignia = propiedad); sin cambios de lógica ni de `vinyl-detail` | done (sin cambios necesarios: el render ya cumple; `node --check` OK; suite vinyls 93/93) |
| T-U16 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-U02, UI-U01, D-U03, AC-U03 | T-U02 | Eliminar `wishlist-card-description` del exterior (subtítulo = categoría, precio compacto en insignias); descripción sigue editable en `#wishlist-item-description` de `#wishlist-item-dialog` | done (0 apariciones de `wishlist-card-description`; subtítulo = categoría + precio chip Intl es-ES; diálogo intacto; suite wishlist 44/44; sin BOM) |
| T-U17 | dev-frontend | `js/experiences/experiencesView.js` | REQ-U02, UI-U01, D-U03, AC-U03, Q-U02 | T-U02 | Eliminar `experience-card-notes` y `experience-card-dates` del exterior (subtítulo = categoría/ciudad, insignias = estado/ticket); confirmar Q-U02 (notas editables en `#experience-dialog`) | done (0 apariciones de ambas clases; subtítulo `.experience-card-subtitle`; Q-U02 confirmado en `#experience-notes`; suite experiences 89/89; sin BOM) |
| T-U18 | qa-engineer | `tests/ui/cards-uniformity.test.mjs` | REQ-U01..U03, AC-U01..U04, AC-U13 | T-U02, T-U04..T-U10, T-U15..T-U17 | Suite (patrón `readFileSync` de `tests/games/gamesView.test.mjs`): `height: 100%`/`min-width: 0` en las 7 hojas, `aspect-ratio` + `object-fit: cover` por módulo, ellipsis/line-clamp, ausencia de renders de texto largo (regex sobre 7 vistas + 5 plantillas) y UTF-8 sin BOM | done (5/5 en verde: AC-U01/U02/U03/U04/U13; 0 fallos en `tests/ui/`) |
| T-U19 | qa-engineer | `tests/ui/detail-dialogs.test.mjs` | REQ-U04..U06, AC-U05..U07, Q-U01, Q-U02 | T-U03, T-U11..T-U14, T-U17 | Suite: orden sinopsis-después-de-datos en los 4 diálogos, `<details>` sin `open` con IDs interiores conservados, 4 textos largos ausentes y el texto compacto «No está en tu biblioteca» con botón «Añadir a biblioteca» cableado | done (6 tests: AC-U05/U06/U07/Q-U01/Q-U02 PASS; fallos residuales en la suite de T-U20, no en este fichero) |
| T-U20 | qa-engineer | `tests/ui/mobile-responsive.test.mjs` | REQ-U07, REQ-U08, AC-U08..U11 | T-U01, T-U04..T-U10 | Suite: tokens de `css/app.css:14-21` en `.app-nav__item` (sin colores hardcodeados), `scroll-snap-type: x mandatory` + `nowrap` en móvil, `repeat(2, minmax(0, 1fr))` en las 7 grids, objetivos 44 px y `max-height: 90vh`/`90dvh` en diálogos | done (46/46 en verde; waiver `#vinyl-edit` min(90vh,900px) anotado en comentario) |
| T-U21 | qa-engineer | `tests/**` (barrido de suites existentes afectadas; 1–2 ficheros por ronda de fix) | REQ-U09, REQ-U10, AC-U12, NFR-U03 | T-U18..T-U20 | Batería completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde; ajustar SOLO suites que referencien textos largos/orden antiguo/nodos retirados (nunca código de aplicación); sin diffs en `js/*State.js`, `*Repository.js`, `*ApiClient.js`, `js/firebase.js`, `js/config.js`, `firestore.rules`, `firestore.indexes.json`; máx. 2 rondas | done (557/557 en verde, 0 rondas de fix; sin diffs en ficheros prohibidos) |
| T-U22 | code-reviewer | (read-only) `openspec/changes/ui-mobile-cards-unification/` + `git diff` | todos los `*-U*` | T-U01..T-U21 | Auditoría final: cobertura AC-U01..U13 con tarea propietaria, cero inconsistencias de IDs, un escritor por fichero, cero BOM/mojibake, veredicto de cierre en `tasks.md`; sin crear issues ni código de aplicación | done (APPROVED en ronda 2: 3 hallazgos de ronda 1 resueltos — Estado obsoleto del delta + selectores muertos en wishlist/experiences tras D-U03; ficheros prohibidos sin diffs; batería en verde) |

### Issues

Mapa de issues (cambio `ui-mobile-cards-unification`): T-U01=#251, T-U02=#252,
T-U03=#257, T-U04=#253, T-U05=#256, T-U06=#254, T-U07=#255, T-U08=#260,
T-U09=#258, T-U10=#259, T-U11=#261, T-U12=#262, T-U13=#263, T-U14=#265,
T-U15=#264, T-U16=#266, T-U17=#267, T-U18=#268, T-U19=#270, T-U20=#269,
T-U21=#271. Etiqueta `ready`: #251, #252, #253-#260 (T-U04..T-U10).
Etiqueta `blocked`: el resto; se liberan cerrando su dependencia.

## Cambio «admin-allowlist-and-docs» (allowlist en Firestore + panel admin + docs) — delta aprobado

Fuente de verdad: `openspec/changes/admin-allowlist-and-docs/specs-delta.md`
(namespace `*-L*`; MODIFIED de REQ-A2, REQ-A3 y REQ-F2 + ADDED REQ-L01..L09,
DB-L01..L04, SEC-L01..L08, UI-L01..L03, ALG-L01..L09, AC-L01..L16, D-L01..L08,
NFR-L01, Q-L01..Q03). Micro-tareas de 1–2 ficheros, un solo escritor por
fichero, dependencias explícitas. Reflejo de
`openspec/changes/admin-allowlist-and-docs/tasks.md` (T-L01..T-L18).
Specs citadas por ID (`rg "REQ-L09" openspec/changes/admin-allowlist-and-docs/`).
Cadenas: `T-L04 → T-L06`, `T-L02 → T-L06`, `T-L06 → T-L14/T-L15/T-L16`;
T-L11 espera a T-L04+T-L08+T-L09 y T-L17 a T-L08+T-L12..T-L16. Ejecución de
suites: `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`
(glob, por la incompatibilidad Windows/Node 24). Publicación de reglas manual
en Firebase console tras T-L08 (REQ-F2 MODIFIED, Q-L02).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-L01 | dev-backend | `js/admin/allowlistState.js` | REQ-L09, DB-L01, ALG-L01..L04, D-L01 | — | Módulo puro con el contrato 4.2 exacto: `ADMIN_EMAIL`, `EMAIL_PATTERN`, `normalizeEmail`, `isValidEmail`, `isAdminEmail`, `canRemoveAllowedEmail` (actor admin y distinto de `ADMIN_EMAIL`) y `formatAddedAt` (`es-ES`); sin DOM/red/Firestore; UTF-8 sin BOM | done (node --check OK) |
| T-L02 | dev-backend | `js/admin/allowlistRepository.js` | REQ-L01, DB-L01..L02, SEC-L03, Q-L03, ALG-L05, ALG-L08..L09, D-L04..L05 | T-L01 | CRUD Firestore sobre `allowedUsers/{normalizedEmail}` vía `js/firebase.js`: `checkEmailAllowed(email, emailVerified)` *fail-closed* (`emailVerified !== true` ⇒ `false`; admin sin red / vacío / sin sesión / rechazo ⇒ `false`), `listAllowedUsers` (`orderBy addedAt` desc en cliente), `getAllowlistEntry`, `addAllowedUser` (valida sin escrituras, doc existente ⇒ aviso, `serverTimestamp()`, lectura de vuelta con fallback `addedAt:"—"`), `removeAllowedUser(email, actorEmail)` (guard `canRemoveAllowedEmail`, `not-found` ⇒ no-op); `SESSION_EXPIRED` sin sesión (patrón SEC-V03) | done (node --check OK; literal exacto del fallback pendiente de verificar contra ALG-L08 en QA/review) |
| T-L03 | dev-backend | `js/allowed-emails.js` | REQ-A2 (MOD), D-L02 | — | Solo comentarios: cabecera de deprecación —la puerta vive en Firestore `allowedUsers` y el gate de `js/app.js`—; `ALLOWED_EMAILS`, `normalizeEmail` e `isEmailAllowed` byte intactos | done (node --check OK) |
| T-L04 | dev-frontend | `index.html` | REQ-L03, REQ-L05, SEC-L05, UI-L01..L02, AC-L11 | — | Meta CSP de SEC-L05 (una línea tras charset/viewport, con `https://unpkg.com` en `img-src` y `manifest.json`→`resources/icon.png` cubierto), botón `#admin-users-open` oculto en `.app-topbar__actions`, `<dialog id="admin-users-dialog">` con todos los IDs de UI-L02, `<link>` a `css/admin.css`; eliminación del `onerror` inline de la línea 2702 | done (0 coincidencias `onerror=`; Q-L01 PASS) |
| T-L05 | dev-frontend | `css/admin.css` | REQ-L09, UI-L02..L03, AC-L01 | T-L04 | Estilos mobile-first del botón y del diálogo: objetivos táctiles ≥44 px, lista con `data-allowed-email`, etiqueta «Administrador principal», estados vacío/error en español, `showModal()` con backdrop; contraste AA | done (43/43 llaves; sin BOM) |
| T-L06 | dev-frontend | `js/app.js` | REQ-L02, REQ-A2/A3 (MOD), ALG-L06..L07, AC-L06..L07, AC-L11 | T-L02, T-L04, T-L05 | Gate asíncrono *fail-closed* en `watchAuthState` (`js/app.js:872`): permanecer en `loading`, `checkEmailAllowed(user.email, user.emailVerified)`, `false` ⇒ `denied` + `logout()` con catch, `true` ⇒ `initAdminView(user.email)` + precarga + `renderAllowed`; quitar el import de `isEmailAllowed`; listener capturado de `error` sobre `document` que marca `dataset.missing` (sustituye al `onerror` inline) | done (node --check OK) |
| T-L07 | dev-frontend | `js/admin/adminView.js` | REQ-L03, UI-L01..L03, D-L08, ALG-L04, ALG-L08..L09, AC-L01..L05 | T-L01, T-L02, T-L04 | Vista del diálogo: `initAdminView` (botón visible solo si `isAdminEmail`, decisión por correo D-L08), `openAdminUsersDialog`/`closeAdminUsersDialog` con `showModal()`, `renderAdminUsers` (fila sintética de `ADMIN_EMAIL` con literales «—», fecha `es-ES` solo en docs reales, `data-admin-remove` con guard `canRemoveAllowedEmail`), alta con `#admin-users-error` en español y cero escrituras inválidas, baja con confirmación, `refreshAdminUsers` tras cada escritura y errores de red en español | done (2 fixes: sombra `actorEmail`→`currentActorEmail`; node --check OK) |
| T-L08 | devops | `firestore.rules` | REQ-L01, REQ-L04, REQ-A2/F2 (MOD), SEC-L01..L04, DB-L02, Q-L02, AC-L08..L10 | — | `isAdmin()` (SEC-L01), `isAllowedUser()` = `isAdmin() || exists(...)` exigiendo `email_verified` (SEC-L02), `match /allowedUsers/{allowedEmail}` completo (SEC-L03: `get` propio/admin, `list`/`create`/`delete` admin, `update` denegado, delete de `ADMIN_EMAIL` prohibido, `hasOnly`+regex DB-L02) y los 7 matches legados owner-only con las rutas exactas de SEC-L04 (`catalog` sigue compartido); lista hardcodeada eliminada; validación de sintaxis con dry-run (waiver patrón T-V14 sin proyecto activo); publicación manual anotada (Q-L02) | done (waiver T-V14: llaves 96/96; estático 22/22 en T-L17b) |
| T-L09 | devops | `firebase.json`, `.gitignore` | REQ-L06, SEC-L06..L07, DB-L03, D-L06..L07, AC-L12 | — | Bloque `hosting` (`public: "."` con el `ignore` exhaustivo de SEC-L07 para que nada interno se publique al CDN; cabeceras `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` — D-L06) y `firestore-debug.log` en `.gitignore`; `firestore.indexes.json` intacto (DB-L03); JSON validado y `ignore` contrastado contra AC-L12 | done (JSON.parse OK; ignore 21/21 vs AC-L12) |
| T-L10 | dev-backend | `js/config.js` | REQ-L06, SEC-L08 | — | Solo comentarios: restricción por HTTP referrer al dominio de despliegue para TMDB/RAWG/Google Books (dónde y por qué); refuerzo de la rotación obligatoria del token histórico de Discogs sin imprimir el valor antiguo | done (constantes intactas) |
| T-L11 | devops | `README.md` | REQ-L07, DB-L04, D-L03, AC-L13 | T-L04, T-L08, T-L09 | Reescritura integral en español con 7 secciones: presentación, guía de uso de las 7 secciones (con mapa OSM de Experiencias), gestión de usuarios por el admin (panel, `ADMIN_EMAIL`, `admin@admin.es` como ejemplo, arranque con `allowedUsers` vacía DB-L04), configuración de Firebase, despliegue paso a paso (Auth Google, Firestore, Hosting, `firebase deploy`, seed de `ADMIN_EMAIL`), seguridad (CSP, allowlist, rotación de claves) y tests/SDD | done (7 secciones; UTF-8 sin BOM) |
| T-L12 | qa-engineer | `tests/allowlist/helpers.mjs`, `tests/allowlist/allowlistState.test.mjs` | REQ-L08, AC-L02, NFR-L01 | T-L01 | Suite del módulo puro con `node --test`: `normalizeEmail` (null/undefined/no-string ⇒ `""`), `isValidEmail` con el patrón exacto, `isAdminEmail` solo con `ADMIN_EMAIL` normalizado, `canRemoveAllowedEmail` denegando auto-borrado y no-admin, `formatAddedAt` en `es-ES` (AC-L15 no es de esta suite: la ejecuta T-L17) | done (11/11 en verde) |
| T-L13 | qa-engineer | `tests/allowlist/allowlistRepository.test.mjs`, `tests/allowlist/adminGate.test.mjs` | REQ-L08, AC-L02..L07, NFR-L01 | T-L02, T-L06 | CRUD con `mock.module` de `js/firebase.js` (doble Firestore en memoria, patrón `tests/wishlist/`, **sin reglas** — AC-L09/AC-L10 las valida solo T-L17b): alta válida con `hasOnly` exacto, inválida sin escrituras, doc existente sin sobrescribir, baja con guard de `ADMIN_EMAIL` y `not-found` ⇒ no-op, `checkEmailAllowed` con `emailVerified !== true` ⇒ `false` (AC-L06), admin sin red/exists/missing/rechazo ⇒ `false`, gate `loading → allowed|denied` con logout | done (27/27; fallback ALG-L08 literal «—» verificado contra la spec) |
| T-L14 | qa-engineer | `tests/vinyls/ac-v24-nav-vinyls.test.mjs`, `tests/series/ac-s23-nav-series.test.mjs` | REQ-L08, AC-L06, AC-L14 | T-L06 | Actualizar ambos al nuevo gate: reemplazar el mock de `js/allowed-emails.js` por `mock.module` de `js/admin/allowlistRepository.js` (`checkEmailAllowed ⇒ true`) manteniendo la semántica de sección; en verde sin red | done (93/93 vinilos, 107/107 series) |
| T-L15 | qa-engineer | `tests/games/ac-g25-nav-games.test.mjs`, `tests/books/ac-b24-nav-books.test.mjs` | REQ-L08, AC-L06, AC-L14 | T-L06 | Igual que T-L14 para games y books: mock del nuevo gate, semántica de sección intacta, sin red | done (87/87 games, 66/66 books) |
| T-L16 | qa-engineer | `tests/wishlist/ac-w14-nav-wishlist.test.mjs`, `tests/experiences/ac-e13-nav-experiences.test.mjs` | REQ-L08, AC-L06, AC-L14 | T-L06 | Igual que T-L14 para wishlist y experiences: mock del nuevo gate, semántica de sección intacta, sin red | done (44/44 wishlist, 89/89 experiences) |
| T-L17 | qa-engineer | `tests/**` (ejecución), `openspec/changes/admin-allowlist-and-docs/` (verificación Q-L01) | AC-L03, AC-L05, AC-L08..L11, AC-L14..L16, NFR-L01, Q-L01, Q-L03 | T-L08, T-L12..T-L16 | (a) Batería completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde; (b) inspección estática de `firestore.rules` (grep/`node -e`) para AC-L03, AC-L05 y AC-L08..AC-L10 —AC-L09/AC-L10 exclusivamente aquí—; (c) AC-L15 (UTF-8 sin BOM), Q-L01 (grep hosts vs CSP) y 0 coincidencias de `onerror=` en `index.html`; (d) paso manual de navegador para AC-L11 y AC-L16 (portada rota ⇒ `[data-missing]` + placeholder; consola sin errores ni peticiones bloqueadas por CSP) | done (584/0; estático 22/22; BOM 0; Q-L01 PASS; AC-L11/AC-L16 manuales pendientes del usuario) |
| T-L18 | code-reviewer | (read-only) `openspec/changes/admin-allowlist-and-docs/` + `git diff` | todos los `*-L*` | T-L01..T-L17 | Auditoría final de `proposal.md`, `specs-delta.md` y `tasks.md` + diff: ambigüedad, IDs huérfanos, criterios no testables, coherencia propuesta↔specs↔tareas y cobertura de los MODIFIED (`REQ-A2`, `REQ-A3`, `REQ-F2`); veredicto de cierre sin crear issues ni código | done (APPROVED en ronda 2; waiver: fix de redacción AC-L01 en specs-delta aplazado por permisos, patrón T-E21) |

### Issues

Mapa de issues (cambio `admin-allowlist-and-docs`): T-L01=#273, T-L02=#274,
T-L03=#275, T-L04=#276, T-L06=#277, T-L07=#278, T-L08=#279, T-L05=#280,
T-L09=#281, T-L10=#282, T-L11=#283, T-L12=#284, T-L13=#285, T-L14=#286,
T-L15=#287, T-L16=#288, T-L17=#289. Etiqueta `ready` para las tareas sin
dependencias (#273, #275, #276, #279, #281, #282) y `blocked` para las
dependientes; se liberan cerrando su dependencia. T-L18 cierra el delta sin issue propia.

### Estado

- T-L01..T-L18 `done`; delta completo y auditado (APPROVED, ronda 2).
- **Post-despliegue (09/12/2026)**: 2 correcciones de runtime verificadas por
  el usuario — (1) CSP con `https://apis.google.com` en `script-src`/
  `connect-src` y `https://*.firebaseapp.com` en `frame-src` para el login de
  Google (T-L04, #276); (2) `keys().hasOnly` en la cláusula `create` de
  `allowedUsers` en `firestore.rules` (T-L08, #279; `rules.Map` no tiene
  `hasOnly` y el compilador no detecta el método inválido). Waivers de
  edición de `specs-delta.md`: patrón T-E21. Commits: `8064a2f`, `fdab1a8`,
  `462b450` + limpieza de trazas de diagnóstico.

## Cambio «quotes-section» (Frases) — delta aprobado

Fuente de verdad: `openspec/changes/quotes-section/specs-delta.md` (namespace
`*-Q*`; MODIFIED de REQ-D2, REQ-D3 y REQ-F2 + ADDED REQ-Q01..Q10, DB-Q01,
SEC-Q01..Q04, UI-Q01..Q10, ALG-Q01..Q04, NFR-Q01..Q05, D-Q01..D08,
AC-D2-Q1/Q2, AC-D3-Q1/Q2, AC-F2-Q1/Q2). Micro-tareas de 1–2 ficheros, un solo
escritor por fichero, dependencias explícitas. Reflejo de
`openspec/changes/quotes-section/tasks.md` (T-Q01..T-Q14, pendientes). Specs
citadas por ID (`rg "SEC-Q01" openspec/changes/quotes-section/`).
Owners mapeados a agentes del repo (aprobado por el usuario): T-Q01
«architect»→devops y T-Q05 «dev-b»→dev-backend (convención de los deltas
previos); T-Q03 «dev-a», T-Q07 «dev-c», T-Q08 «dev-d», T-Q09 «dev-e» y
T-Q10 «dev-f»→dev-frontend; qa→qa-engineer (T-Q02, T-Q04, T-Q06, T-Q11,
T-Q12, T-Q13); reviewer→code-reviewer (T-Q14). Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` (glob,
incompatibilidad Windows/Node 24 de la forma de directorio).

Mapa de issues (cambio `quotes-section`): T-Q01=#292, T-Q02=#293,
T-Q03=#294, T-Q04=#295, T-Q05=#296, T-Q06=#297, T-Q07=#298, T-Q08=#299,
T-Q09=#300, T-Q10=#301, T-Q11=#302, T-Q12=#303, T-Q13=#304, T-Q14=#305.
Etiqueta `ready` para las tareas sin dependencias (#292, #294, #296, #298,
#300) y `blocked` para las dependientes; se liberan cerrando su dependencia.

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-Q01 | devops | `firestore.rules` | SEC-Q01..Q04, DB-Q01, REQ-F2 (MOD), AC-F2-Q1 | — | `match /quotes/{quoteId}` anidado dentro de `match /users/{userId}` (resuelto: `users/{userId}/quotes/{quoteId}`) con `isOwner(userId) && isAllowedUser()`, `hasOnly` con los 9 campos exactos, tipos y límites (text 1..2000 tras trim, author ≤200 no vacío, sourceTitle ≤200, sourceDetail ≤120, reflection ≤2000, enum sourceType, favorite bool, timestamps server); inmutabilidad de `createdAt` en update; puramente aditivo (baseline de 31 match previos intacta, AC-F2-Q1); UTF-8 sin BOM | done (+64/−0; helper `isValidQuoteDoc()` con validaciones condicionales para parches parciales; forma partida de `allow` como en `/movies` para no anular SEC-Q02/Q03; llaves 102/102; issue #292) |
| T-Q02 | qa-engineer | `tests/quotes/quotes.rules.test.mjs` | SEC-Q01..Q04, AC-SECQ1-1/2, AC-SECQ2-1/2/3, AC-SECQ3-1, AC-DBQ01-1/2, AC-F2-Q1, DB-Q01 | T-Q01 | Tests de reglas: owner-only, no autenticado denegado, `hasOnly` (lista exacta de 9), `sourceType` fuera de enum y `text`/`author` en blanco rechazados, `createdAt` inmutable; verificación `readFileSync` de la baseline de 31 match resueltos + `quotes/{quoteId}` anidado (AC-F2-Q1) | done (11/11 en verde; 1 fix del evaluador del propio test —ast.b en el operador is—; firestore.rules intacto; issue #293) |
| T-Q03 | dev-frontend | `js/quotes/quotesState.js` | DB-Q01, ALG-Q01..Q04, REQ-Q05, REQ-Q06 | — | Módulo puro: `QuotesState` (lista, `filter`, `searchText`, `isLoading`, `error`, `detailQuoteId`, `editingQuoteId`, `pendingDeleteQuoteId` con limpieza al cerrar `#quotes-form`/`#quotes-confirm`), pipeline `orden → filtro → búsqueda` y helpers puros (orden `createdAt desc` con desempate `id asc`, `QuoteFilter` excluyente, búsqueda case-insensitive sobre text/author/sourceTitle, contadores pre-filtro) | done (26 407 B; transiciones puras inmutables, limpieza al cerrar los 3 diálogos, `QUOTE_FILTER_OPTIONS`/`SOURCE_TYPE_LABELS` es-ES; suite completa 584/584 y smoke 40 aserciones; issue #294) |
| T-Q04 | qa-engineer | `tests/quotes/quotesState.test.mjs` | ALG-Q01..Q04, AC-ALGQ1-1, AC-ALGQ3-1, AC-ALGQ2-1, AC-ALGQ4-1, AC-Q05-2 | T-Q03 | Tests del estado sin DOM: orden estable, 8 filtros exactos (AC-Q05-2), `Música` solo `music`, búsqueda compuesta con cualquier `kind`, contadores pre-filtro (AC-ALGQ4-1) | done (13/13 en verde; issue #295) |
| T-Q05 | dev-backend | `js/quotes/quotesRepository.js` | DB-Q01, AC-DBQ01-1, AC-ALGREPO-Q1, REQ-Q01..Q04, REQ-Q07 | T-Q01 | `listQuotes` (`createdAt desc`), `createQuote`, `updateQuote` con guardia de runtime (`QuotePatch`: rechaza `createdAt`, `id` y claves desconocidas con `Error` antes de escribir; recalcula `updatedAt`), `deleteQuote`, `setQuoteFavorite`; validación en cliente de límites/tipos antes de escribir (AC-ALGREPO-Q1 sin escritura) | done (listQuotes normalizado con desempate id asc; guardia runtime de QuotePatch; `""`→campo ausente; SESSION_EXPIRED; smoke con doble in-memory en temp; issue #296) |
| T-Q06 | qa-engineer | `tests/quotes/quotesRepository.test.mjs` | AC-ALGREPO-Q1, AC-REQQ02-1, AC-REQQ04-1, DB-Q01 | T-Q05 | Tests del repositorio con mocks: payloads válidos/inválidos, guardia de runtime de `updateQuote`, `updatedAt` recalculado (AC-REQQ02-1), orden desc con desempate por `id` (AC-REQQ04-1), sin escritura si falla la validación | done (7/7 en verde con doble Firestore en memoria + `mock.module` embebidos; issue #297) |
| T-Q07 | dev-frontend | `index.html` | UI-Q09, REQ-Q09, AC-D2-Q1, AC-D3-Q1, AC-UIQ9-1, UI-Q04, UI-Q07, AC-UIQ7-2, AC-UIQ7-3, D-Q07, D-Q08 | — | 8º botón `#nav-quotes` (patrón literal de los 7), `<link rel="stylesheet" href="./css/quotes.css">`, `#quotes-section` `hidden` con `#quotes-heading`, los 3 estados vacíos y los 3 `<dialog>` estáticos (`#quotes-detail`, `#quotes-form` con `maxlength`/`required` y `<select id="quotes-form-source-type">` de 6 opciones con `other` por defecto, `#quotes-confirm`); sin plantilla de tarjeta (D-Q08); secciones previas y `#app-empty` intactos; 0 IDs duplicados; UTF-8 sin BOM | done (+163/−0 verificado con script: 8º botón literal, link CSS, 3 empty states exactos, 3 `<dialog>` con maxlength/required/select de 6 opciones, 0 IDs duplicados nuevos; issue #298) |
| T-Q08 | dev-frontend | `js/app.js` | UI-Q09, AC-D2-Q2, AC-D3-Q2, NFR-Q01, NFR-Q02 | T-Q03, T-Q05, T-Q07, T-Q09 | Registro lazy: `loadQuotesView()` (import dinámico solo al activar), `mountSection`/`unmountSection`, `setActiveSection("quotes")` con 8 secciones (`aria-expanded`, visibilidad de `#app-empty`) y limpieza en `resetSections` sin listeners huérfanos | done (carga lazy con import dinámico y catch silencioso, sin precarga; rama `quotes` con exclusividad y token de montaje; regresión 42/42 en las 6 suites de navegación + 4/4 adminGate; `node --check` OK; issue #299) |
| T-Q09 | dev-frontend | `css/quotes.css` | UI-Q01..Q05, AC-UIQ1-1, AC-UIQ1-2, AC-UIQ2-1, AC-UIQ3-1, D-Q01, D-Q02 | — | Hoja namespaced (`#quotes-grid`, `.quote-card*`, `.quotes-filter*`): 2/3/4 columnas en los 3 breakpoints, tarjetas `height: 100%`, `-webkit-line-clamp: 4` en `.quote-card__text`, badge compacto, objetivos ≥44px, `#quotes-detail` con `max-height: 90dvh`, estados vacíos; shell intacto | done (108/108 llaves; 20/20 aserciones: 2/3/4 columnas en los 3 breakpoints, clamp 4, 44px en 7 selectores, 90dvh, 3 estados vacíos; tokens locales --quotes-*; issue #300) |
| T-Q10 | dev-frontend | `js/quotes/quotesView.js` | REQ-Q01..Q10, UI-Q04..Q10, D-Q03, D-Q04, AC-Q05-1, AC-REQQ03-1/2, AC-UIQ4-1, AC-UIQ8-1, AC-UIQ10-1, NFR-Q01, NFR-Q03, NFR-Q05 | T-Q03, T-Q05, T-Q07, T-Q09 | Vista completa con la nomenclatura de la tabla `REQ-C2` (`createQuoteCard(`, chips con contadores, `#quotes-search` persistente): `mountSection(uid)`/`unmountSection()`; tarjetas (texto truncado + badge con mapa enum→etiqueta), abre/cierra los 3 `<dialog>` estáticos, favorito en tarjeta/modal, borrado con confirmación en `#quotes-confirm`, estados vacíos, `textContent` siempre (NFR-Q05) | done (mountSection/unmountSection async; createQuoteCard, 8 chips con contadores pre-filtro, buscador persistente, 3 `<dialog>` estáticos con foco al disparador, confirm con texto exacto REQ-Q03, favorito tarjeta+modal, 3 estados vacíos; `node --check` OK, 0 innerHTML, sin BOM; issue #301) |
| T-Q11 | qa-engineer | `tests/quotes/quotesView.test.mjs` | AC-UIQ1-1/2, AC-UIQ2-1, AC-UIQ3-1, AC-UIQ4-1, AC-UIQ5-1/2, AC-UIQ6-1/2, AC-UIQ7-1/2/3, AC-UIQ8-1/2, AC-UIQ9-1, AC-UIQ10-1, AC-Q05-1, AC-REQQ03-1/2, AC-REQQ07-1, AC-REQQ10-1, AC-D2-Q1/2, AC-D3-Q1/2, AC-NFRQ1-1, AC-NFRQ2-1, AC-NFRQ5-1, NFR-Q01, REQ-Q03, REQ-Q09, REQ-Q10 | T-Q10 | Tests de vista (patrón `readFileSync` + mocks): badge con/sin `sourceDetail`, `<details>` sin `open` y orden acciones→reflexión, formulario `maxlength`/`required`/select, XSS como texto literal, `showModal()`/`close()` y foco, cancelar no borra, favorito, contadores, persistencia de filtros/búsqueda, 3 estados vacíos, sin strings de UI en inglés; aserciones de fuente de `css/quotes.css`, `index.html` y `js/app.js` | done (23/23 en verde; todos los AC de la tarea cubiertos: fuente + DOM falso + mock.module + shell js/app.js; issue #302) |
| T-Q12 | qa-engineer | — (solo verificación) | UI-Q02, D-Q01, D-Q08 | T-Q07, T-Q09, T-Q10 | La tarjeta no entra en `MODULES` de `tests/ui/cards-uniformity.test.mjs` ni añade `<template id="quote-card-template">`; test en verde | done (MODULES sin quotes y sin plantilla; suite tests/ui/ 46/46; clamp 4 documentado como excepción D-Q01; issue #303) |
| T-Q13 | qa-engineer | — (solo ejecución) | NFR-Q04 | T-Q02, T-Q04, T-Q06, T-Q08, T-Q10, T-Q11, T-Q12 | Batería completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde, sin skip/todos | done (638/638 pass, 0 fail, 0 skip/todos; issue #304) |
| T-Q14 | code-reviewer | (read-only) `openspec/changes/quotes-section/*.md` + `git diff` | todos los `*-Q*` | T-Q13 | Auditoría final sin hallazgos abiertos: cobertura AC completa con tarea propietaria, cero inconsistencias de IDs, `AC-F2-Q2` (infraestructura intacta) por diff, UTF-8 sin BOM | done (APPROVED tras 2 rondas de fixes de documentación: T-Q01 delta cita REQ-F2 (MOD)/AC-F2-Q1; NFR-Q01/Q03/Q05 citados en T-Q08/T-Q10/T-Q11; mapeo de owners extendido; `.firebase/`/`.probe.txt` a `.gitignore`; BOM/mojibake cero verificado byte a byte; diff limitado a los ficheros del delta) |

### Estado (quotes-section)

- Delta completado: T-Q01..T-Q14 `done` en las dos tablas; issues #292-#305
  creadas y cerradas (mapa: T-Q01=#292, T-Q02=#293, T-Q03=#294, T-Q04=#295,
  T-Q05=#296, T-Q06=#297, T-Q07=#298, T-Q08=#299, T-Q09=#300, T-Q10=#301,
  T-Q11=#302, T-Q12=#303, T-Q13=#304; T-Q14 sin issue cerrada pendiente —
  #305 queda para el cierre del commit).
- Batería completa 638/638 en verde (`node --test
  --experimental-test-module-mocks "tests/**/*.test.mjs"`), 0 skip/todos
  (NFR-Q04).
- Auditoría T-Q14: APPROVED tras 2 rondas de fixes de documentación
  (citas de NFR, mapeo de owners y `.gitignore`); AC-F2-Q2 verificado por
  diff (solo `firestore.rules` tocado en infraestructura); BOM/mojibake cero.
- Commit de cierre: `10e88fb` en `dev` (16 ficheros, +8718/−18), sin `git
  push` (pendiente de confirmación del usuario). Issues #292-#305 cerradas.

## Cambio «catalog-ux-and-pending-filters» (UX de catálogo + chip Pendientes) — delta aprobado

Fuente de verdad: `openspec/changes/catalog-ux-and-pending-filters/specs-delta.md`
(namespace `*-CX*`; REQ-CX01..CX05, ALG-CX01..CX03, UI-CX01..CX06, SEC-CX01/CX02,
NFR-CX01..CX03, Q-CX01..CX03, D-CX01..CX04, AC-CX01..CX08). Micro-tareas de 1–2
ficheros, un solo escritor por fichero, dependencias explícitas. Reflejo de
`openspec/changes/catalog-ux-and-pending-filters/tasks.md` (T-CX-01..T-CX-99,
pendientes). Specs citadas por ID
(`rg "REQ-CX01" openspec/changes/catalog-ux-and-pending-filters/`).
Mapeo de owners (convención de deltas previos): dev-series/dev-ui/dev-state/
dev-html → dev-frontend; dev-tests/qa-lead → qa-engineer; dev-sec → devops;
reviewer → code-reviewer. Mapeo de rutas del delta a ficheros reales:
`js/views/*View.js` → `js/<seccion>/*View.js`; `js/state/*State.js` →
`js/<seccion>/*State.js`; `js/ui/(urlCover)` → `js/ui/urlCover.js` (nuevo).
Cadenas por fichero: `index.html` T-CX-idx-01..05 serializado;
`js/series/seriesView.js` T-CX-02→T-CX-07→T-CX-13→T-CX-26;
`js/movies/moviesView.js` T-CX-06→T-CX-12→T-CX-25; `js/games/gamesView.js`
T-CX-08→T-CX-14→T-CX-27; `js/books/booksView.js` T-CX-09→T-CX-15→T-CX-28;
`js/vinyls/vinylsView.js` T-CX-10→T-CX-16→T-CX-29;
`js/wishlist/wishlistView.js` T-CX-30. `js/series/seriesState.js` lo escriben
T-CX-01 y T-CX-17: el delta asume `js/state/seriesState.js` separado, pero en
el árbol real es el mismo fichero, así que T-CX-17 se ejecuta serializada tras
T-CX-01 (sin dependencia formal nueva). Resolución del ciclo del delta
(idx-02 ← T-CX-30 ← idx-03 ← idx-02): se ejecuta idx-02 → idx-03 → T-CX-30 y
la dependencia redundante idx-02←T-CX-30 se retira (los inputs de index.html
no dependen del wiring de la vista wishlist; T-CX-30 solo necesita el chip de
idx-03). Además, tareas de vista (T-CX-12/13/14/15/16) recibieron soporte
mínimo aditivo en sus repositorios (`movies/series/games/booksRepository.js`)
autorizado por el orquestador al no tener el delta tarea propia y no poseerlo
otra tarea activa. Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` (glob,
incompatibilidad Windows/Node 24 de la forma de directorio).

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea / Done when (resumen BDD) | Estado |
|---|---|---|---|---|---|---|
| T-CX-01 | dev-frontend | `js/series/seriesState.js` | REQ-CX01, ALG-CX01, Q-CX01 | — | Exportar `isPlaceholderEpisode`, `filteredEpisodeRows`, `validSeasonNumbers` como funciones puras (reglas ALG-CX01-R1..R4: título vacío, TBA/To Be Announced, `^Episodio\s+\d+$` sin airDate ni synopsis, temporada 0 válidos oculta); sin efectos DOM; UTF-8 sin BOM | done (+174 líneas: R1-R4, pureza, determinismo, 24 aserciones smoke PASS; node --check OK; issue #307) |
| T-CX-02 | dev-frontend | `js/series/seriesView.js` | REQ-CX01, ALG-CX01, UI-CX01 | T-CX-01 | Adaptar `buildEpisodeRows`/`filteredEpisodeRows`/`renderSeasonOptions` (~línea 3812) para ocultar temporadas con 0 episodios válidos; el render nunca emite filas placeholder | done (3 rondas: import con alias del pipeline, mapeo EpisodeRowModel→EpisodeRow, `inspectSeasonValidity/Seasons` + `syncSelectedSeason`, temporadas inservibles visibles (D-S14); node --check OK; issue #308) |
| T-CX-03 | qa-engineer | `tests/series-episodes.test.mjs` | REQ-CX01, AC-CX01, Q-CX02, NFR-CX01 | T-CX-01 | Tests unitarios: positivo/negativo por regla de descarte, temporadas vacías, rendimiento ≤500 eps < 50 ms (NFR-CX01) | done (8/8 verde: pureza, R1-R4 pos/neg, AC-CX01, NFR-CX01 ~3,8 ms < 50 ms; issue #309) |
| T-CX-04 | dev-frontend | `js/ui/toast.js` (nuevo) | REQ-CX02, UI-CX03, NFR-CX02 | — | Componente toast compartido: `showToast({message, kind, durationMs})`, raíz `.app-toast` `role="status"` `aria-live="polite"`, `position: fixed`, auto-cierre 2500-3000 ms (default 2800), botón cerrar accesible por teclado, sin secuestro de foco | done (exports `showToast`/`dismissToast` + constantes 2500/2800/3000; reutilización con reinicio de timer; verificación node --check delegada a QA T-CX-20; issue #310) |
| T-CX-05 | dev-frontend | `css/app.css` | REQ-CX02, REQ-CX03, REQ-CX05, UI-CX03, UI-CX04, UI-CX06, NFR-CX03 | T-CX-04 | `.app-toast` flotante (sin layout shift), `.detail-cover` estanco (`aspect-ratio` + `overflow: hidden`, placeholder delimitado) y `.chip--pending` (objetivo táctil ≥44px) | done (+210 líneas append puro: toast fixed + variantes kind, detail-cover 2/3 + --empty::after, chip--pending 44px pill; pending-filters 17/17 y toast 6/6; suite completa 704/704; issue #311) |
| T-CX-06 | dev-frontend | `js/movies/moviesView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover `#movie-detail-add` a `.movie-detail__header` (etiqueta «Añadir a biblioteca») y migrar avisos de guardado a `showToast` | done (`ensureDetailHeaderAddButton` + prepend, badge intacto; showDetailStatus/Error → showToast; nodos muertos eliminados; node --check OK; issue #312) |
| T-CX-07 | dev-frontend | `js/series/seriesView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-02, T-CX-04 | Mover `#series-detail-add` a `.series-detail__header` y migrar avisos a `showToast` | done (literales de test intactos, botón insertBefore al header, showDetailStatus/Error → showToast, dismissToast al cerrar; node --check OK, series 107/107, detail-dialogs 6/6; issue #313) |
| T-CX-08 | dev-frontend | `js/games/gamesView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover `#game-detail-add` a `.game-detail__header` y migrar avisos a `showToast` | done (patrones de test intactos en ensureDetailHintNode, botón prepend al header; showDetailStatus/Error → showToast; dismissToast al cerrar; notice muerto eliminado; node --check OK, detail-dialogs 6/6, gamesView 16/16; issue #314) |
| T-CX-09 | dev-frontend | `js/books/booksView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover `#book-detail-add` a `.book-detail__header` y migrar avisos a `showToast` | done (`ensureDetailHeaderAddButton` insertBefore (compat fake-DOM), badge role=status intacto; add/refresh/delete/discard → showToast; showDetailNotice eliminado; node --check OK, detail-dialogs 6/6, books 66/66; issue #315) |
| T-CX-10 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-CX02, UI-CX02, UI-CX03 | T-CX-04 | Mover hint de vinilos a `.vinyl-detail__header` y migrar avisos a `showToast` | done (`ensureDetailAddButton` prepend al header reutilizando handleAddToCollection, 6 avisos → showToast, showDetailError inline, notice reset conservado; sandbox QA actualizado con showToast stub, vinylsDetail 32/32; issue #316) |
| T-CX-11 | dev-frontend | `js/ui/urlCover.js` (nuevo) | REQ-CX04, ALG-CX03, D-CX03, Q-CX01 | — | `validateCoverUrl(value)` puro: URL absoluta parseable, `protocol === "https:"` (rechaza `javascript:`/`data:`/`http:`, case-insensitive), ≤1000 chars, `reason` descriptivo si falla; resolución `posterUrl`→`posterPath` fallback (D-CX03) | done (exports `validateCoverUrl`/`resolveCoverUrl` + `TMDB_IMAGE_BASE_URL`; node --check OK; smoke 9/9; issue #317) |
| T-CX-12 | dev-frontend | `js/movies/moviesView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-06, T-CX-11 | Integrar input URL + vista previa + manejo de `onerror` (fallback placeholder UI-CX04) en detalle/edición de movies | done (helpers de portada con validateCoverUrl/resolveCoverUrl, preview + onerror→detail-cover--empty, persistencia posterUrl validada; soporte write/read en moviesRepository.js autorizado (updatePersonal + normalizeMovie, sin tocar validaciones); node --check OK en ambos; issue #318) |
| T-CX-13 | dev-frontend | `js/series/seriesView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-07, T-CX-02, T-CX-11 | Integrar input URL + vista previa + manejo de error en series | done (helpers de portada con validateCoverUrl/resolveCoverUrl, preview + onerror→detail-cover--empty, persistencia posterUrl validada; soporte write/read en seriesRepository.js autorizado (updatePersonal + normalizeSeries); node --check OK, series 107/107; issue #319) |
| T-CX-14 | dev-frontend | `js/games/gamesView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-08, T-CX-11 | Integrar input URL + vista previa + manejo de error en games | done (helpers renderGameCoverPreview/readGameCoverUrl/setGameCoverImage, render con resolveCoverUrl, save con posterUrl validado y literales AC-G04/AC-G17 intactos; soporte write/read en gamesRepository.js autorizado (updatePersonal + normalizeGame); node --check OK, gamesView 16/16, repo 19/19; issue #320) |
| T-CX-15 | dev-frontend | `js/books/booksView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-09, T-CX-11 | Integrar input URL + vista previa + manejo de error en books | done (resolveCoverUrl(coverUrl) antes del fallback OL/ISBN, preview validada + onerror→detail-cover--empty, persistencia coverUrl validada; soporte write/read en booksRepository.js autorizado (updatePersonal + import); node --check OK, books 66/66; issue #321) |
| T-CX-16 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-CX04, UI-CX05, D-CX03 | T-CX-10, T-CX-11 | Unificar `#vinyl-edit-cover-url` con `validateCoverUrl` + vista previa compartida | done (handleCoverUrlInput con validación, buildManualPayload coverUrl solo si ok, renderDetailMetadata con resolveCoverUrl + onerror→detail-cover--empty; sandbox QA con helpers inyectados, vinylsDetail 32/32, vinylsState 13/13; esquema https en servidor cubierto por SEC-CX01 (waiver: repositorio solo limita longitud); issue #322) |
| T-CX-17 | dev-frontend | `js/movies/moviesState.js`, `js/series/seriesState.js` | REQ-CX05, ALG-CX02, D-CX02 | — (serial tras T-CX-01, mismo fichero) | Exponer `pendingFilter`/`togglePendingFilter` y predicado `isPending("movies"|"series", item)` (`watchlist`) con una única fuente de verdad | done (additivo; exports de T-CX-01 intactos; smoke 27/27 PASS; node --check OK; issue #323) |
| T-CX-18 | dev-frontend | `js/games/gamesState.js`, `js/books/booksState.js` | REQ-CX05, ALG-CX02, D-CX02 | — | Exponer `pendingFilter`/`togglePendingFilter`/`isPending` (`backlog`, `to_read`) | done (additivo: `pendingFilter` vivo, `togglePendingFilter`, `subscribePendingFilter`, `isPending` por sección; node --check OK; smoke PASS; issue #324) |
| T-CX-19 | dev-frontend | `js/vinyls/vinylsState.js`, `js/wishlist/wishlistState.js` | REQ-CX05, ALG-CX02, D-CX02, D-CX04 | — | Exponer `pendingFilter` (`wishlist`/`ordered` según D-CX04, sin estado nuevo) y `pending` para wishlist; `isPending` por sección | done (additivo 142+143 líneas: `isPending` con tabla ALG-CX02 compartida, `pendingFilter` vivo, `togglePendingFilter`, `subscribePendingFilter`; smoke 16 casos OK; re-check node pendiente a QA T-CX-23; issue #325) |
| T-CX-20 | qa-engineer | `tests/toast.test.mjs` | REQ-CX02, AC-CX02, Q-CX02, NFR-CX02 | T-CX-04 | Tests de toast: montaje `position: fixed`, `aria-live="polite"`, auto-cierre 2.5-3 s, botón cerrar por teclado | done (6/6 verde: montaje, auto-cierre 2800 ms con timers simulados, click/Enter/Space sin robar foco; check CSS en waiver hasta T-CX-05; node --check de toast.js OK; issue #326) |
| T-CX-21 | qa-engineer | `tests/cover-placeholder.test.mjs` | REQ-CX03, AC-CX03, NFR-CX03 | T-CX-05 | Test DOM + inspección estática: `aspect-ratio`, `overflow: hidden`, título sin intersección con la portada | done (6/6 verde: detail-cover 2/3 + hidden + relative, placeholder inset 0, toast fixed sin shift; issue #327) |
| T-CX-22 | qa-engineer | `tests/cover-url.test.mjs` | REQ-CX04, SEC-CX01, AC-CX04, AC-CX05, Q-CX02 | T-CX-11, T-CX-31 | Tests de `validateCoverUrl` (positivo/negativo por ALG-CX03-R1..R4) + casos del simulador de `firestore.rules` | done (24/24 verde: R1-R4, resolveCoverUrl fallback, helper y wiring en 5 colecciones; issue #328) |
| T-CX-23 | qa-engineer | `tests/pending-filters.test.mjs` | REQ-CX05, ALG-CX02, AC-CX06 | T-CX-17, T-CX-18, T-CX-19 | Tests de `isPending` por sección (6 casos), toggle y objetivo táctil ≥44px | done (17 tests: 16 pass + 1 waived skip del check CSS ≥44px hasta T-CX-05; re-check node de vinyls/wishlistState OK; issue #329) |
| T-CX-24 | qa-engineer | `tests/firestore-rules.test.mjs` | SEC-CX01, AC-CX04, AC-CX05 | T-CX-31 | Tests de reglas: `posterUrl`/`coverUrl` válidos/inválidos en series/games/books/vinyls/wishlist_items; `posterPath` intangible | done (11/11 verde por inspección estática: helper exacto, wiring 5 colecciones, posterPath solo en comentarios, guard condicional; waiver: sin emulador; issue #330) |
| T-CX-idx-01 | dev-frontend | `index.html` | REQ-CX02, UI-CX02 | T-CX-06..T-CX-10 | Botones «Añadir a biblioteca» en las cabeceras de detalle de las 5 secciones — serializado | done (verificación: las 5 vistas crean los botones dinámicamente, 0 IDs estáticos duplicados; sin cambios estructurales; serie diferida a T-CX-07; issue #331) |
| T-CX-idx-02 | dev-frontend | `index.html` | REQ-CX04, UI-CX05 | T-CX-idx-01, T-CX-12..T-CX-16, T-CX-30 | Inputs `type="url"` de portada (patrón `#vinyl-edit-cover-url`) en formularios/detalles de las 6 secciones (incluida wishlist) — serializado | done (15 IDs únicos: `<sección>-detail-cover-url/-preview/-preview-label` ×4 + `wishlist-item-cover-*`; patrón vinyl-edit con maxlength 1000; 0 duplicados; verificado por orquestador; issue #332) |
| T-CX-idx-03 | dev-frontend | `index.html` | REQ-CX05, UI-CX06, D-CX01 | T-CX-idx-02, T-CX-17..T-CX-19 | Chips «Pendientes» (`button.chip.chip--pending[data-pending-filter="<section>"]`, `aria-pressed`) en las 6 secciones — serializado | done (6 chips antes de «Limpiar filtros» + campo actions en wishlist; 1 ocurrencia por sección; suite 710/710; issue #333) |
| T-CX-idx-04 | dev-frontend | `index.html` | REQ-CX03, UI-CX04 | T-CX-idx-03, T-CX-05 | Estructura de contenedor de portada estanca (`.detail-cover`) en los detalles — serializado | done (decisión del orquestador: clase detail-cover añadida a los 5 img existentes sin wrappers nuevos, CSS por sección sigue mandando en anchos; previews sin tocar; 0 duplicados; issue #334) |
| T-CX-idx-05 | dev-frontend | `index.html` | SEC-CX02, AC-CX07, Q-CX03 | T-CX-idx-04 | Ampliar `img-src` con `https:` en la CSP (línea 9); `script-src`/`connect-src`/`default-src` intactos — serializado | done (12/12 directivas: solo img-src 15→16 entradas; charset primero; UTF-8 sin BOM; issue #335) |
| T-CX-25 | dev-frontend | `js/movies/moviesView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-06, T-CX-12, T-CX-17, T-CX-idx-03 | Wiring chip Pendientes: click → `togglePendingFilter` → suscripción `pendingFilter` → re-render del listado | done (filterLibraryItems compone isPending, syncPendingChip con aria-pressed, listeners en mount/unmount sin reset del estado; node --check OK; issue #336) |
| T-CX-26 | dev-frontend | `js/series/seriesView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-07, T-CX-13, T-CX-17, T-CX-idx-03 | Wiring chip Pendientes en series: click → toggle → re-render | done (pendingChip en collectDom, AND pipeline con isPending, syncPendingChip en cada render, cleanup en unmount sin reset del módulo; node --check OK, series 107/107; issue #337) |
| T-CX-27 | dev-frontend | `js/games/gamesView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-08, T-CX-14, T-CX-18, T-CX-idx-03 | Wiring chip Pendientes en games: click → toggle → re-render | done (setupPendingFilter/syncPendingChip, isPending compuesto en renderLibrary, unsubscribe en cleanups; node --check OK, gamesView 16/16, repo 19/19, state 18/18; issue #338) |
| T-CX-28 | dev-frontend | `js/books/booksView.js` | REQ-CX05, UI-CX06, D-CX02 | T-CX-09, T-CX-15, T-CX-18, T-CX-idx-03 | Wiring chip Pendientes en books: click → toggle → re-render | done (setupPendingFilter/syncPendingChip, isPending compuesto en renderLibrary, «Limpiar filtros» desactiva el chip; node --check OK, books 66/66, pending-filters 17/17; issue #339) |
| T-CX-29 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-CX05, UI-CX06, D-CX02, D-CX04 | T-CX-10, T-CX-16, T-CX-19, T-CX-idx-03 | Wiring chip Pendientes (wishlist/ordered) en vinyls: click → toggle → re-render | done (setupPendingFilter/syncPendingFilterChip, isPending(SECTION) compuesto en renderCollection, «Limpiar filtros» desactiva el chip; node --check OK, vinylsDetail 32/32, vinylsState 13/13; issue #340) |
| T-CX-30 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-CX04, REQ-CX05, UI-CX05, UI-CX06, D-CX02, D-CX03 | T-CX-11, T-CX-19, T-CX-idx-03 | Integrar input URL + vista previa + wiring chip Pendientes (`pending`) en wishlist | done (syncItemCoverPreview con validateCoverUrl, persistencia coverUrl validada en handleItemSubmit, chip con isPending compuesto en visibleItems; node --check OK, wishlist 44/44; issue #341) |
| T-CX-31 | devops | `firestore.rules` | SEC-CX01, AC-CX04, AC-CX05 | T-CX-11 | `isValidHttpsCoverUrl()` (string, ≤1000, `^https://.*`) y validación condicional de `posterUrl`/`coverUrl` en series/games/books/vinyls y `coverUrl` en wishlist_items; `posterPath` intangible; campos ausentes nunca bloqueados; matches previos intactos | done (helpers + read/create/update/delete divididos, patrón quotes; llaves 105/105; dry-run waiver sin proyecto activo, patrón T-G14; issue #342) |
| T-CX-90 | qa-engineer | `tests/**` | AC-CX08, Q-CX01..CX03 | T-CX-03, T-CX-20..T-CX-24, T-CX-25..T-CX-30, T-CX-idx-05, T-CX-31 | Batería completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde | done (710/710 pass, 0 fail/skip; suites del delta 72/72; BOM 0 en los 15 ficheros tocados; issue #343) |
| T-CX-99 | code-reviewer | (solo lectura) `openspec/changes/catalog-ux-and-pending-filters/*` + `git diff` | Todos los `*-CX*` | T-CX-90 | Auditoría final: cobertura AC-CX01..CX08 con tarea propietaria, cero inconsistencias de IDs, un escritor por fichero, cero BOM/mojibake; VEREDICTO: APPROVED | done (APPROVED tras 1 ronda de fixes: 1 LOW de clamp durationMs en toast.js resuelto; diff acotado al delta, 21 modificados + 8 untracked; waivers documentados; batería 710/710; issue #344) |

### Issues

Mapa de issues (cambio `catalog-ux-and-pending-filters`): T-CX-01=#307,
T-CX-02=#308, T-CX-03=#309, T-CX-04=#310, T-CX-05=#311, T-CX-06=#312,
T-CX-07=#313, T-CX-08=#314, T-CX-09=#315, T-CX-10=#316, T-CX-11=#317,
T-CX-12=#318, T-CX-13=#319, T-CX-14=#320, T-CX-15=#321, T-CX-16=#322,
T-CX-17=#323, T-CX-18=#324, T-CX-19=#325, T-CX-20=#326, T-CX-21=#327,
T-CX-22=#328, T-CX-23=#329, T-CX-24=#330, T-CX-idx-01=#331, T-CX-idx-02=#332,
T-CX-idx-03=#333, T-CX-idx-04=#334, T-CX-idx-05=#335, T-CX-25=#336,
T-CX-26=#337, T-CX-27=#338, T-CX-28=#339, T-CX-29=#340, T-CX-30=#341,
T-CX-31=#342, T-CX-90=#343, T-CX-99=#344. Etiqueta `ready`: #307, #310, #317,
#323, #324, #325 (sin dependencias); `blocked`: el resto, se liberan cerrando
su dependencia. T-CX-17 (#323) se delega tras T-CX-01 (#307) por compartir
`js/series/seriesState.js` (un escritor por fichero).

## Cambio «fix-search-add-sync» (desbloqueo determinista del alta desde catálogo) — delta aprobado

Fuente de verdad: `openspec/changes/fix-search-add-sync/specs-delta.md`
(namespace `SAS`; REQ-SAS-01..03, ALG-SAS-01..02, UI-SAS-01, D-SAS-01..09,
NFR-SAS-01..03, AC-SAS-01a..01c, AC-SAS-02a..02d, AC-SAS-03a..03e).
Micro-tareas de 1 fichero, un solo escritor por fichero; las 5 tareas de vista
son independientes entre sí (una por fichero). Reflejo de
`openspec/changes/fix-search-add-sync/tasks.md` (T-SAS-01..T-SAS-07).
Specs citadas por ID
(`rg "REQ-SAS-01" openspec/changes/fix-search-add-sync/`).
T-SAS-06 (QA) depende de T-SAS-01..T-SAS-05 y T-SAS-07 (REVIEW) de T-SAS-06.
Fuera de alcance: backend, esquema de datos, otros flujos
(editar/eliminar/exportar) y reescritura de las funciones de guardado.
Ejecución de suites: `node --test --experimental-test-module-mocks
"tests/**/*.test.mjs"` (glob, incompatibilidad Windows/Node 24).

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea / Done when (resumen BDD) | Estado |
|---|---|---|---|---|---|---|
| T-SAS-01 | dev-frontend | `js/movies/moviesView.js` | REQ-SAS-01, REQ-SAS-02, REQ-SAS-03, ALG-SAS-01, ALG-SAS-02, UI-SAS-01, D-SAS-01..09, NFR-SAS-01..03 | — | En `handleAddMovie`: capturar el botón en variable local antes del primer `await`; envolver en `try/catch/finally` (finally: `disabled=false`, texto «En biblioteca» u original, sin lanzar, sin timers); commit atómico `state.libraryByTmdbId.set(String(result.tmdbId), entry)` tras el `await` exitoso (sin awaits intermedios); normalizar TODOS los lookups con `String(model.tmdbId)` (incluye `moviesView.js:1057` y `:1166`, claves existentes en `:1912`); `syncCatalogAddButtons()` recibe el root de la vista (grilla + modal) vía `[data-add-button]`, omite botones `data-busy`, preserva `data-add-label` y no re-renderiza | done (botón capturado antes del primer `await` con `data-busy`; try/catch/finally determinista que jamás lanza y sin timers; commit atómico `state.libraryByTmdbId.set(String(...), entry)` tras el `await`; lookups normalizados en `updateAddButton`/`updateDetailAddButton`/`resolveDetailDocId` con `isTmdbIdInLibrary`; `syncCatalogAddButtons(dom.section)` con `[data-add-button]`, skip `data-busy`, `data-add-label`, sin re-render ni querySelector global; `syncModalAddButtonOnOpen` antes del primer paint; guard en `onSectionClick` contra re-alta; node --check OK; tests/ui 46/46 y ac-s23 7/7; sin BOM; issue #346) |
| T-SAS-02 | dev-frontend | `js/series/seriesView.js` | REQ-SAS-01, REQ-SAS-02, REQ-SAS-03, ALG-SAS-01, ALG-SAS-02, UI-SAS-01, D-SAS-01..09, NFR-SAS-01..03 | — | En `handleAddSeries`: mismo patrón que T-SAS-01 (claves `String(series.tmdbId)` en `seriesView.js:1969`); `finally` determinista; commit atómico en `state.libraryByTmdbId`; lookups `String(...)`; `syncCatalogAddButtons()` a nivel de root de vista (grilla + modal) con skip de `data-busy` y `data-add-label` | done (botón capturado antes del primer `await` con `data-busy`; try/catch/finally determinista con `commitSeriesInLibrary(String(...), entry)` tras el `await`; lookups String en `createSeriesCard`/`updateAddButton`/`syncCatalogAddButtons`; `syncDetailAddButton()` antes de `showModal()`; `updateAddButton` con `disabled=false` + guard `data-busy="true"` según REQ-SAS-03/AC-SAS-01a; node --check OK; series 107/107; detail-dialogs 6/6; sin BOM; issue #349) |
| T-SAS-03 | dev-frontend | `js/books/booksView.js` | REQ-SAS-01, REQ-SAS-02, REQ-SAS-03, ALG-SAS-01, UI-SAS-01, D-SAS-01, D-SAS-02, D-SAS-05..09, NFR-SAS-01..03 | — | En `handleAddToLibrary` → `addCatalogItemToLibrary`: `try/catch/finally` con liberación del botón; `addedItems.push` idempotente con clave `String(bookId)` (dedupe); ampliar `refreshCatalogAddButtons()` de `els.catalogGrid` al root de la vista (grilla + modal de detalle) vía `[data-add-button]`, omitiendo `data-busy` y preservando `data-add-label` | done (botón capturado antes del primer `await` con `data-busy`; try/catch/finally determinista con `releaseAddButton` que jamás lanza; `commitAddedItem` idempotente con clave `String(bookId)` tras el `await` en un bloque síncrono; `refreshCatalogAddButtons(els.root)` con `[data-add-button]`, skip `data-busy`, `data-add-label`, sin re-render ni querySelector global; `syncModalAddButton()` antes del primer paint en `openBookDetail`; node --check OK; suite books 66/66; sin BOM; issue #347) |
| T-SAS-04 | dev-frontend | `js/games/gamesView.js` | REQ-SAS-01, REQ-SAS-02, REQ-SAS-03, ALG-SAS-01, UI-SAS-01, D-SAS-01, D-SAS-02, D-SAS-05..09, NFR-SAS-01..03 | — | En `handleAddToLibrary` → `addCatalogGameToLibrary`: `try/catch/finally` con liberación del botón; garantizar `tracked.set(String(rawgId), entry)` y lookups `String(...)`; ampliar `refreshCatalogAddButtons()` (hoy `els.root`) para abarcar grilla + modal con las reglas D-SAS-07..09 | done (botón capturado antes del primer `await` con `data-busy`; try/catch/finally determinista con `releaseAddButton`; commit atómico `tracked.set(String(rawgId), entry)` tras el `await`; `refreshCatalogAddButtons(els.root)` con `[data-add-button]`, skip `data-busy`, `data-add-label`; `syncDetailAddButton(doc)` antes del primer paint del modal; idempotencia AC-SAS-02c; node --check OK; suite games 87/87; sin BOM; issue #350) |
| T-SAS-05 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-SAS-01, REQ-SAS-02, REQ-SAS-03, ALG-SAS-01, UI-SAS-01, D-SAS-01..03, D-SAS-05..09, NFR-SAS-01..03 | — | En `handleAddToCollection` (compartido por tarjeta y detalle) → `ensureLibrarySnapshot` → `addFromCatalog`: capturar el botón disparador antes del `await` (evita liberar el botón equivocado); `try/catch/finally` determinista; `addedItems.push` idempotente con `String(vinylId)`; `refreshCatalogAddButtons()` sobre el root de la vista (grilla + modal) y `syncModalAddButtonOnOpen` al abrir el detalle | done (partes A y B: botón disparador capturado antes del primer `await` con `data-busy` —solo se libera el botón que disparó la acción, AC-SAS-01c—; try/catch/finally determinista sin timers; `addedItems.push({ id: String(cardKey/item.id), ...item })` idempotente; `refreshCatalogAddButtons(els.root)` con `[data-add-button]`, skip `data-busy`, `data-add-label`, lookup addedItems/library con String; `updateDetailAddButton()` antes de `openDetailDialog()` en `openDetail`; node --check OK; sin BOM; issue #348) |
| T-SAS-06 | qa-engineer | `tests/` | AC-SAS-01a..01c, AC-SAS-02a..02d, AC-SAS-03a..03e | T-SAS-01..05 | Pruebas por vista (5 suites) verificando: (a) desbloqueo del botón (`disabled=false` + texto correcto) en éxito y en error, sin timers; (b) paridad tarjeta/modal «En biblioteca» en el mismo tick tras éxito; (c) `state.libraryByTmdbId`/`tracked`/`addedItems` con claves `String(...)` y sin duplicados; (d) en error, la verdad en memoria NO se marca como en biblioteca; (e) un botón `data-busy="true"` concurrente no es liberado por el refresh (AC-SAS-03e). Cobertura mínima: 1 caso éxito + 1 caso error por vista | done (5 suites nuevas en `tests/fix-search-add-sync/`: sas-movies 9/9, sas-series 10/10, sas-games 9/9, sas-books 7/7, sas-vinyls 8/8; AC-SAS-01a..01c, AC-SAS-02a..02d, AC-SAS-03a..03e con AC-SAS-02d/03b por inspección de fuente cuando procede y NFR-SAS-01 sin timers; AC-SAS-03e con botón `data-busy="true"` concurrente no liberado por el refresh en las 5; basillas de sección sin regresiones: ui 46/46, series 107/107, games 87/87, books 66/66, vinyls 93/93; issue #352) |
| T-SAS-07 | code-reviewer | (solo lectura) `openspec/changes/fix-search-add-sync/` + `git diff` | REQ-SAS-01..03, AC-SAS-01a..03e | T-SAS-06 | Auditoría única limitada a defectos bloqueantes (CRITICAL/MAJOR): ambigüedad en specs, criterios no testeables y brechas entre delta y hallazgos factuales. Sin issues ni cambios de código de aplicación | done (APPROVED en 1 ronda única sin fixes: cero defectos bloqueantes CRITICAL/MAJOR; vistas 5/5 conformes con REQ-SAS-01..03/D-SAS-01..09/NFR-SAS-01..03 verificadas por línea (movies 1097/1222/2207; books 1443/1877/1924/1989; series 1233/1256/1370/6632/6704; games 1273/1291/1314/1395/3386/4095; vinyls 1817/1868/2980/3580/3601); anidación de los 5 `<dialog>` dentro de su sección verificada en index.html; skim de las 5 suites sin aserciones de contrato incorrecto (0 disabled=true en biblioteca, 0 re-search post-éxito, 0 timers); batería 753/753; no bloqueantes: source-inspection AC-SAS-02d/03b aprobada por el orquestador y lookup addedItems+library en vinyls por diseño) |

### Issues

Mapa de issues (cambio `fix-search-add-sync`): T-SAS-01=#346, T-SAS-02=#349,
T-SAS-03=#347, T-SAS-04=#350, T-SAS-05=#348, T-SAS-06=#352, T-SAS-07=#351.
Etiqueta `ready`: #346, #347, #348, #349, #350 (las 5 vistas, sin
dependencias); `blocked`: #352 (T-SAS-06, depende de las 5 vistas) y #351
(T-SAS-07, depende de T-SAS-06); se liberan cerrando su dependencia.

### Estado (fix-search-add-sync)

- Delta completado (30/12/2026): T-SAS-01..T-SAS-07 `done` en las dos tablas;
  issues #346-#352 creadas y cerradas (mapa: T-SAS-01=#346, T-SAS-02=#349,
  T-SAS-03=#347, T-SAS-04=#350, T-SAS-05=#348, T-SAS-06=#352, T-SAS-07=#351).
  Batería completa 753/753 en verde (`node --test
  --experimental-test-module-mocks "tests/**/*.test.mjs"`); suites del delta
  43/43 (movies 9, series 10, games 9, books 7, vinyls 8). Auditoría única
  T-SAS-07: APPROVED sin rondas de fix (cero defectos bloqueantes; vistas 5/5
  conformes con REQ-SAS-01..03/D-SAS-01..09; anidación de los 5 `<dialog>`
  verificada; skim de suites sin aserciones de contrato incorrecto).
  Commit `7217f23` en `dev` (14 ficheros, +4214/−159), sin `git push`.

## Cambio «fix-catalog-search-merge» (fusión búsqueda-catálogo + índice de biblioteca) — delta aprobado (rev. 2)

Fuente de verdad:
`openspec/changes/fix-catalog-search-merge/specs-delta.md` (namespace `CSM`;
REQ-CSM-01..10, R1a/R1b/R1c, R2a, CSM-C-1..C-7, D-CSM-01..07, NFR-CSM-01..04,
AC-CSM-1..7). Micro-tareas de 2 ficheros (par `*State.js` + `*View.js`), un
solo escritor por fichero; T01..T05 son paralelizables entre sí (ficheros
disjuntos). Reflejo de
`openspec/changes/fix-catalog-search-merge/tasks.md` (T01..T07). Specs
citadas por ID
(`rg "REQ-CSM-1" openspec/changes/fix-catalog-search-merge/`).
T06 (QA) depende de T01..T05; T07 es la única ronda de `code-reviewer` del
ciclo. Prohibido: código fuera de los ficheros listados, mutaciones de
esquema Firestore, escrituras de datos. Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` (glob,
incompatibilidad Windows/Node 24 de la forma de directorio).

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea / Done when (resumen BDD) | Estado |
|---|---|---|---|---|---|---|
| T01 | dev-frontend | `js/movies/moviesState.js`, `js/movies/moviesView.js` | REQ-CSM-1, REQ-CSM-2, REQ-CSM-3, REQ-CSM-4, REQ-CSM-9, AC-CSM-1, AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-5, D-CSM-7 | — | Helper puro `mergeCatalogWithLibraryItem` (resolver sobre `state.libraryByTmdbId`, clave `String(tmdbId)`, propagación verbatim de `status`/`rating`/`progress`/`watchCount`, C-1..C-7); `buildCardModel` fusiona (badge/favorito/rating/watchCount) en la construcción del modelo, no por repaint; barrera nueva `ensureLibraryIndexReady` en `moviesView.js` (Promise sobre `onLibraryStatsSnapshot`, cota `LIBRARY_READY_TIMEOUT_MS`); `openMovieDetailDialog` la ejecuta antes de `resolveDetailDocId`; re-render dirigido al snapshot tardío; sin regresión en `mode === "library"` (AC-CSM-7) | done (helper con aliases tolerantes `userRating`/`userReview`/`id`; `applyCardLibraryData` pinta badge/nota/«×N»/«En biblioteca»/favorito read-only; barrera + `notifyLibraryIndexReady`; `refreshCatalogCardsWithLibrary`; biblioteca intacta; issue #353) |
| T02 | dev-frontend | `js/series/seriesState.js`, `js/series/seriesView.js` | REQ-CSM-1, REQ-CSM-2, REQ-CSM-3, REQ-CSM-5, REQ-CSM-9, AC-CSM-2, AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-5, D-CSM-7 | — | Helper puro (resolver sobre `libraryByTmdbId`, `String(tmdbId)`); tarjetas de búsqueda fusionadas (estado/progreso/favorito/rating); barrera nueva `ensureLibraryIndexReady` en `seriesView.js`; `openSeriesDetailDialog` espera la barrera ANTES de bifurcar `loadLibraryDetail` vs `loadCatalogDetail`; re-render al `onLibraryStatsSnapshot` tardío; biblioteca intacta | done (helper + `seriesExternalId`/`toSeriesLibraryItem` verbatim; `resolveSeriesLibraryEntry`; `renderCatalogCardProgress` «Episodio N» con ocultado inline; favorito de catálogo read-only; `openSeriesDetailDialog` await antes del fork con fallback silencioso; `refreshCatalogCards`; biblioteca byte-idéntica; issue #354) |
| T03 | dev-frontend | `js/games/gamesState.js`, `js/games/gamesView.js` | REQ-CSM-1, REQ-CSM-2, REQ-CSM-3, REQ-CSM-6, REQ-CSM-9, AC-CSM-3, AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-5, D-CSM-7 | — | Helper puro (resolver sobre `tracked` Map, `String(rawgId)`); barrera nueva `ensureLibraryIndexReady` en `gamesView.js` (comprueba `tracked` tras `handleGames`); `resolveDetailDocId(doc, mode)` consulta `tracked` también con `mode === "catalog"`; `openGameDetail` hereda la resolución; tarjetas fusionadas (estado/progreso en unidad del dominio); re-render al snapshot tardío; biblioteca intacta | done (helper + `rawgExternalId`; progreso games = `playtimeMinutes` verbatim vía `hoursOf`, decisión del orquestador; favorito/rating en tarjetas de catálogo según REQ-CSM-3; barrera con waiters + `notifyLibraryIndexReady` tras `handleGames`; `resolveDetailDocId` sin discriminación por modo; re-render con guard de firma; `node --check` OK verificado por QA; issue #355) |
| T04 | dev-frontend | `js/books/booksState.js`, `js/books/booksView.js` | REQ-CSM-1, REQ-CSM-2, REQ-CSM-3, REQ-CSM-7, REQ-CSM-9, AC-CSM-4, AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-5, D-CSM-7 | — | Helper puro con resolver `findDuplicateBook` (predicado, no Map, tabla R1a); badge de estado aplicado en TODOS los modos (no solo `mode === "library"`); `openBookDetail` reutiliza la barrera existente `ensureLibrarySnapshot` (cota `LIBRARY_READY_TIMEOUT_MS`) con fallback a catálogo sin error visible; re-render al snapshot tardío; biblioteca intacta | done (helper con mapeo docId←id, rating←userRating, progress←currentPage, notes←userReview; badge en todos los modos vía `buildBookCardModel`/`paintCardPersonalData`; `openBookDetail` con `awaitLibrarySnapshot` + `detailOpenToken` y fallback silencioso; `rerenderCatalogCards` con guard de firma; favorito de catálogo read-only (fix MAJOR del review); biblioteca intacta; issue #356) |
| T05 | dev-frontend | `js/vinyls/vinylsState.js`, `js/vinyls/vinylsView.js` | REQ-CSM-1, REQ-CSM-2, REQ-CSM-3, REQ-CSM-8, REQ-CSM-9, AC-CSM-5, AC-CSM-6, D-CSM-1, D-CSM-2, D-CSM-4, D-CSM-5, D-CSM-7 | — | Helper puro contra `library`/`addedItems` (`ensureLibrarySnapshot`, `subscribeToLibrary`) con resolver de deduplicación; **fijar aquí el campo exacto de identificador de catálogo contra el fichero real** (tabla R1a); tarjetas de búsqueda fusionadas (badge/rating/«en tu biblioteca»); `openVinylDetail` ejecuta `ensureLibrarySnapshot` antes de resolver `docId`; `progress: null` (sin concepto de progreso); re-render al snapshot tardío; biblioteca intacta | done (`vinylCatalogIdentifier`: barcode → discogsReleaseId → mbid → id → artist|title según ALG-V10, decisión T05 documentada; tarjetas fusionadas con badge/rating/favorito read-only y «En colección»; `openVinylDetail` con barrera y docId vía dedupe (los items de catálogo no tienen `id`); `refreshCatalogCards` desde `handleLibrary`; 2 rondas de fixes: regresiones AC-SAS-01a/03a de `refreshCatalogAddButtons` y MAJOR del review (favorito de catálogo read-only, `handleCatalogFavoriteToggle` eliminado); issue #357) |
| T06 | qa-engineer | `tests/` | AC-CSM-1, AC-CSM-2, AC-CSM-3, AC-CSM-4, AC-CSM-5, AC-CSM-6, AC-CSM-7 | T01..T05 | Suite BDD nueva (ficheros bajo `tests/`) verificando `AC-CSM-1..5` por dominio (tarjeta de búsqueda con item en biblioteca: status/favorito/rating/progreso/wacthCount sembrados verbatim C-7; modal de detalle desde búsqueda vía barrera) + pureza/determinismo/no-mutación (AC-CSM-6) + no regresión `mode === "library"` (AC-CSM-7: mismo `docId`, mismos datos, cero peticiones nuevas); batería completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde | done (`tests/catalog-merge/catalogMerge.test.mjs` 28/28: contrato parametrizado C-2..C-7, semántica de progreso por dominio, aserciones de fuente AC-CSM-1..5, AC-CSM-7 acotado por dominio, sin BOM; triage de 3 fallos en `sas-vinyls.test.mjs` ⇒ 2 regresiones reales de T05 devueltas al owner; batería 781/781 —753 base + 28—; issue #358) |
| T07 | code-reviewer | (read-only) `openspec/changes/fix-catalog-search-merge/*` + `git diff` | REQ-CSM-1..10, AC-CSM-1..7, NFR-CSM-1..4 | T06 | Única ronda de auditoría limitada a defectos bloqueantes (CRITICAL/MAJOR): contratos de fusión en los 5 dominios, barreras R2a, precedencia C-3, propagación verbatim C-7, un escritor por fichero, cero BOM/mojibake, cobertura AC-CSM-1..7 con tarea propietaria; veredicto en `tasks.md` sin crear issues ni código | done (APPROVED WITH FIXES: 2 MAJOR de favorito con escritura desde tarjetas de catálogo en books y vinyls —REQ-CSM-3/decisión aprobada—, corregidos en las rondas de fix de T04/T05; diff acotado a los 10 ficheros del delta + tasks.md + la suite nueva; sin BOM; sin cambios de exports; no bloqueantes anotados: resolver sin try/catch en series/vinyls, `catalogCardUpdaters` sin limpiar en unmount, duplicación de formato de rating en books; issue #359) |

### Issues

Mapa de issues (cambio `fix-catalog-search-merge`): T01=#353, T02=#354,
T03=#355, T04=#356, T05=#357, T06=#358, T07=#359. Etiqueta `ready`: #353,
#354, #355, #356, #357 (sin dependencias); `blocked`: #358 (T06, depende de
#353..#357) y #359 (T07, depende de #358); se liberan cerrando su dependencia.

### Estado (fix-catalog-search-merge)

- Delta completado (30/12/2026): T01..T07 `done` en las dos tablas; issues
  #353-#359 creadas y cerradas (mapa: T01=#353, T02=#354, T03=#355, T04=#356,
  T05=#357, T06=#358, T07=#359). Helper puro `mergeCatalogWithLibraryItem` en
  los 5 `*State.js`; barreras R2a nuevas en movies/series/games
  (`ensureLibraryIndexReady`, cota `LIBRARY_READY_TIMEOUT_MS` = 4000) y
  reutilizada en books/vinyls (`ensureLibrarySnapshot`); tarjetas de búsqueda
  fusionadas con favorito read-only; `resolveDetailDocId` de games consulta
  `tracked` en modo catálogo; decisión R1a de vinyls fijada
  (`vinylCatalogIdentifier`: barcode → discogsReleaseId → mbid → id →
  artist|title).
- QA T06: suite `tests/catalog-merge/catalogMerge.test.mjs` 28/28
  (AC-CSM-1..7, contrato C-2..C-7, semántica de progreso por dominio,
  aserciones de fuente, AC-CSM-7 acotado). Batería completa 781/781 en verde
  (`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`;
  753 base + 28). Triage: 3 fallos en `sas-vinyls.test.mjs` ⇒ 2 regresiones
  reales de T05 (`button.disabled` y skip de `els.detailAdd` en
  `refreshCatalogAddButtons`), corregidas por el owner.
- Auditoría única T07 (code-reviewer): APPROVED WITH FIXES tras la única
  ronda del ciclo; 2 MAJOR (favorito con escritura desde tarjetas de catálogo
  en books y vinyls, REQ-CSM-3), corregidos en T04/T05; diff acotado a los 10
  ficheros del delta + `tasks.md` + la suite nueva; sin BOM; sin cambios de
  exports. No bloqueantes anotados: resolver sin try/catch en series/vinyls,
  `catalogCardUpdaters` sin limpiar en unmount, duplicación de formato de
  rating en books.
- Commit `6aa0595` en `dev` (13 ficheros, +3146/−167); issues #353-#359
  cerradas; sin `git push` (pendiente de confirmación del usuario). Sin
  commitear, por estar fuera del alcance de las tareas: los cambios locales
  preexistentes en `proposal.md` y `specs-delta.md` del delta (rev. 2).

## Cambio «fix-experiences-vinyls-artists» (búsqueda de artistas sin silencio) — delta aprobado

Fuente de verdad:
`openspec/changes/fix-experiences-vinyls-artists/specs-delta.md` (namespace
`EFX`; REQ-EFX-01..06, ALG-EFX-01..03, UI-EFX-01..02, SEC-EFX-01..02,
NFR-EFX-01..03, AC-EFX-01..12, D-EFX-01). Agrupado por fichero, un solo
propietario por fichero. Specs citadas por ID
(`rg "REQ-EFX-01" openspec/changes/fix-experiences-vinyls-artists/`).
Fuera de alcance: `experiencesRepository.js`, `experiencesState.js`,
`firestore.rules` (solo lectura, AC-EFX-10) y `index.html` (CSP ya correcto);
no se crea ningún listado de vinilos en experiences (AC-EFX-11).
Ejecución de suites: `node --test --experimental-test-module-mocks
"tests/**/*.test.mjs"` (glob, incompatibilidad Windows/Node 24).

| Task | Owner | Files | Spec refs | Depends | Done when (resumen BDD) | Status |
|---|---|---|---|---|---|---|
| T-EFX-01 | dev-frontend | `js/experiences/experiencesApiClient.js` | REQ-EFX-01, D-EFX-01, ALG-EFX-01, AC-EFX-01..03 | — | `searchArtists()` sin `catch { return []; }`: resultado discriminado `{ok:true, artists}` / `{ok:false, error, message}` con `NOT_CONFIGURED`/`NETWORK`/`HTTP_401/403/404/429`/`PARSE`, status desconocido ⇒ `NETWORK`; mensaje es-ES accionable sin detalles técnicos; query < 2 ⇒ `{ok:true, artists:[]}` sin red; la vista (único consumidor) se adapta en T-EFX-02 | done (issue #360; `ARTIST_SEARCH_ERROR_CODES` + `artistSearchErrorMessage`/`artistSearchHttpErrorCode`/`requestArtistPayload` con timeout 10 s; `node --check` OK; grep: únicos referencias a `vinyls` en `js/experiences/` son el import de `isDiscogsConfigured`/`discogsBaseUrl`) |
| T-EFX-02 | dev-frontend | `js/experiences/experiencesView.js` | REQ-EFX-02..04, UI-EFX-01..02, ALG-EFX-02..03, AC-EFX-04..09, AC-EFX-12, NFR-EFX-01..02 | T-EFX-01 | `runArtistSearch()` con máquina `loading/empty/error/results`, `try/catch/finally` con `setLoading(false)` incondicional y catch defensivo ⇒ `error:"NETWORK"`; contenedor único `role="status"` `aria-live="polite"` con exactamente un estado y botón Reintentar que reusa la última query; `scheduleArtistSearch()` con guarda perezosa de `debouncedArtistSearch` (sin no-op silencioso) y dedupe de ventana; `bootstrap()` surfacea el fallo de migración en `#experiences-migration-notice` (`role="alert"`, `MESSAGES.migrationFailed`), no bloqueante, descartable y sin reaparecer en la sesión, con log en consola | done (issue #361; `#experience-artist-feedback` con retry, `setArtistSearchLoading`/`renderArtistSearchState`, guarda perezosa con `LOOKUP_DEBOUNCE_MS`, `ensureMigrationNotice` con inserción defensiva `insertNode()`; `node --check` OK; `experiencesView.test.mjs` 11/11) |
| T-EFX-03 | dev-frontend | `js/vinyls/vinylsApiClient.js` (solo evaluación) | REQ-EFX-06, SEC-EFX-02, AC-EFX-11, NFR-EFX-03 | T-EFX-01 | Evaluación sin cambio por defecto: `isDiscogsConfigured()`/`discogsBaseUrl()` siguen exportados y sin cambios de contrato; grep confirma que `searchVinyls`/`fetchDiscogsRelease` no cambian de consumidores y que las únicas ocurrencias de `vinyls` en `js/experiences/` son esos imports (cero listados/catálogos de vinilos) | done (issue #362; sin cambio de fichero — `discogsBaseUrl()` :82 e `isDiscogsConfigured()` :88 intactos, diff vacío; consumidores sin cambios: `vinylsView.js:2272`, `vinylsRepository.js:2305`, `wishlistSearch.js:247`) |
| T-EFX-04 | qa-engineer | `tests/experiences/` | AC-EFX-01..09, AC-EFX-12, REQ-EFX-01..04 | T-EFX-02, T-EFX-03 | Suite nueva sin red (proxy Discogs mockeado): éxito ⇒ `ok:true` + lista renderizada; vacío real ⇒ `MESSAGES.artistEmpty` sin banner; error de proxy 500/timeout ⇒ `phase:"error"` visible con Reintentar, nunca «sin resultados»; no-bloqueo ⇒ input/botón reactivan exactamente una vez vía `finally`; guarda de debounce con `null` y dedupe; rechazo de migración ⇒ `#experiences-migration-notice` visible, descartable, pestaña operable; ruta defensiva (cliente lanza) ⇒ `phase:"error"` sin excepción sin capturar | done (issue #363; `ac-efx-artist-search.test.mjs` + `ac-efx-artist-search-view.test.mjs` nuevos, 4 tests AC-E05 de `experiencesApiClient.test.mjs` migrados al contrato discriminado; suite `tests/experiences/` 100/100 en verde, 0 rondas de fix) |
| T-EFX-05 | code-reviewer | (solo lectura) `openspec/changes/fix-experiences-vinyls-artists/*` + diffs T-EFX-01..04 | REQ-EFX-01..06, AC-EFX-01..12, UI-EFX-01..02, SEC-EFX-01..02, NFR-EFX-01..03 | T-EFX-04 | Auditoría única y final limitada a defectos CRITICAL/MAJOR (ambigüedad, criterios no testables, violación de alcance, fuga del `catch { return [] }` silencioso); sin issues nuevos | done (spec validada y aprobada por el usuario el 30/12/2026; auditoría única APPROVED sin rondas de fix (contrato, `finally` con liberación única token-guarded, guarda perezosa sin valores mágicos, migración no bloqueante, cero fuga de catch silencioso; cobertura AC-EFX-01..09/12 con aserciones reales; diff acotado a los 2 ficheros del delta + tests + tablas tasks; LOW/INFO no bloqueantes anotados) |

### Estado (fix-experiences-vinyls-artists)

- Delta completado (30/12/2026): T-EFX-01..T-EFX-05 `done` en las dos tablas;
  issues #360-#364 creadas y cerradas (mapa: T-EFX-01=#360, T-EFX-02=#361,
  T-EFX-03=#362, T-EFX-04=#363, T-EFX-05=#364). Owners ejecutados: dev-frontend
  (T-EFX-01..03, un escritor por fichero) y qa-engineer (T-EFX-04).
- Batería completa 792/792 en verde (`node --test
  --experimental-test-module-mocks "tests/**/*.test.mjs"`), 0 skip;
  suite `tests/experiences/` 100/100 (incl. los 4 tests AC-E05 migrados al
  contrato discriminado y las suites nuevas `ac-efx-artist-search{,-view}`).
- Auditoría única T-EFX-05: APPROVED sin rondas de fix. Zero-touch verificado
  con `git status`: sin cambios en `firestore.rules`, `index.html`,
  `js/vinyls/*`, `experiencesRepository.js` ni `experiencesState.js`.

## Cambio «search-by-creator» (búsqueda por director/creador/autor/artista) — delta aprobado

Fuente de verdad: `openspec/changes/search-by-creator/specs-delta.md`
(namespace `SBC`; REQ-SBC-1..6, API-SBC-1/2, ALG-SBC-1..4, UI-SBC-1/2,
SEC-SBC-1..4, D-SBC-1, NFR-SBC-1/2, AC-SBC-1..8). Agrupado por fichero, un
solo propietario por fichero. Reflejo de
`openspec/changes/search-by-creator/tasks.md` (T1..T5 + T-final). Specs
citadas por ID
(`rg "REQ-SBC-1" openspec/changes/search-by-creator/`).
Resolución de rutas del delta a ficheros reales: `moviesState.js` →
`js/movies/moviesState.js`; `seriesState.js` → `js/series/seriesState.js`;
TMDB ApiClient → `js/movies/tmdbClient.js`; books/vinyls ApiClients →
`js/books/booksApiClient.js` / `js/vinyls/vinylsApiClient.js`.
Decisión del orquestador (T3): `searchMovies` conserva su firma y su retorno
actuales (consumido por `moviesView.js`, fuera de alcance del delta); el
pipeline `API-SBC-2` (`{byTitle, byPerson}`) se añade como export nuevo
adicional. T1..T4 son paralelizables (ficheros disjuntos); T5 (QA) depende de
T1, T3 y T4; T-final es la única ronda de `code-reviewer` del ciclo.
Ejecución de suites: `node --test --experimental-test-module-mocks
"tests/**/*.test.mjs"` (glob, incompatibilidad Windows/Node 24).

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea / Done when (resumen BDD) | Estado |
|---|---|---|---|---|---|---|
| T1 | tech-lead | `js/movies/moviesState.js`, `js/series/seriesState.js` | REQ-SBC-1, REQ-SBC-2, ALG-SBC-1, ALG-SBC-2, SEC-SBC-1, SEC-SBC-2, NFR-SBC-1, D-SBC-1a/b, AC-SBC-1, AC-SBC-2, AC-SBC-3 | — | Predicados de filtrado local por `director` (películas) y por `creator`+`director` (series): normalización compartida D-SBC-1b, unión con matching por título deduplicada por id, tolerancia a `null/undefined` y a query vacía (no filtra); filtrado en memoria sin red (NFR-SBC-1) | done (predicados ALG-SBC-1/ALG-SBC-2 añadidos al pipeline de búsqueda existente; dedupe por id; query vacía no filtra; sin regresión de búsqueda por título; `node --check` OK; suite nueva QA en T5) |
| T2 | dev-frontend | `index.html` | REQ-SBC-6, UI-SBC-1, UI-SBC-2, SEC-SBC-4, AC-SBC-8 | — | Solo el atributo `placeholder` de los inputs de búsqueda en las líneas `174, 211, 591, 628, 1734, 1777, 2316`, con el texto por sección de UI-SBC-1; tabla línea→sección→texto fijada en el delta tasks.md (T2); `git diff` sin ningún otro cambio en el fichero | done (tabla fijada en el delta: 174/211 → Películas «Buscar por título o director…», 591/628 → Series «Buscar por título, creador o director…», 1734/1777 → Libros «Buscar por título o autor…», 2316 → Vinilos «Buscar por título o artista…»; diff 7+/7− solo en esas líneas; UTF-8 sin BOM) |
| T3 | dev-backend | `js/movies/tmdbClient.js` | REQ-SBC-4, ALG-SBC-3, API-SBC-2, SEC-SBC-3, NFR-SBC-2, AC-SBC-5, AC-SBC-6 | — | Pipeline `API-SBC-2` como export nuevo adicional (decisión del orquestador: `searchMovies` intacta): fallback a `/search/person` solo con `byTitle.length === 0`, query URL-encoded (`encodeURIComponent`), `PERSON_LIMIT = 5`, obras con `role: "director"|"creator"`, reutilizando la infraestructura de peticiones existente sin claves ni dominios nuevos; tope NFR-SBC-2 (1 título + 1 person + min(personas,5) créditos, máx. 7); fallos de red propagados sin fallback | done (export `searchMoviesByCreator(query)` con DTO `{byTitle, byPerson}` y `PersonCatalogItem.works[].role`; sin fallback si byTitle > 0; errores de red propagados; sin claves/dominios nuevos; `node --check` OK) |
| T4 | dev-backend | `js/books/booksApiClient.js`, `js/vinyls/vinylsApiClient.js` (verificación), `js/books/booksState.js`, `js/vinyls/vinylsState.js` (verificación) | REQ-SBC-3, REQ-SBC-5, ALG-SBC-4, AC-SBC-4, AC-SBC-7 | — | Verificación sin cambiar contratos ni lógica: filtrado local por `author`/`artist` existente y parámetros por proveedor (googleBooks `q=inauthor:`, openLibrary `author`, discogs `artist`, musicbrainz `query=artist:`) con la misma query del usuario; límites documentados sin modificar contrato | done (verificado sin diff en los 4 ficheros: books ya busca por `author` en title/author/subtitle y googleBooks no usa `inauthor:` para búsqueda general — límite ALG-SBC-4 documentado, sin cambio de contrato; vinyls ya filtra por `artist`; tabla proveedor→parámetro en el delta tasks.md T4) |
| T5 | qa-engineer | `tests/` | REQ-SBC-1..5, AC-SBC-1..7, NFR-SBC-2 | T1, T3, T4 | Suite QA que cubra AC-SBC-1..8: (a) filtrado local director/creador/director en movies/series (case-insensitive, trim, query vacía no filtra, dedupe, sin regresión por título, `null/undefined` tolerado); (b) verificación books/vinyls autor/artista; (c) pipeline TMDB con fallback solo en `byTitle.length === 0`, fallo de `/search/person` propagado y tope de peticiones NFR-SBC-2 (mock de red); placeholders AC-SBC-8; batería completa en verde | done (17 tests en `tests/search-by-creator/`: ac-sbc-local-filter, ac-sbc-books-vinyls, ac-sbc-tmdb-fallback, ac-sbc-placeholders; AC-SBC-1..8 + NFR-SBC-2 PASS, incl. caso (d) nuevo tras el fix del gate — query de 1 carácter con 0 resultados de título dispara el fallback; AC-SBC-7 por vía de límite documentado en T4; batería completa 809/809 en verde, 0 skip; sin cambios en ficheros de código) |
| T-final | code-reviewer | (solo lectura) `openspec/changes/search-by-creator/*.md` + `git diff` | todos los `*-SBC*` | T5 | Auditoría única limitada a defectos bloqueantes (CRITICAL/MAJOR de testabilidad/contrato/alcance); veredicto registrado en `tasks.md` sin crear issues ni código | done (1 única ronda: 1 MAJOR — gate del fallback de `searchMoviesByCreator` cortocircuitaba también con query < 2 caracteres, contra ALG-SBC-3/MAJOR-2 del delta — corregido por el owner de T3 en la misma ronda de fix (gate único `byTitle.length === 0`, `searchMovies` intacta) y re-verificado por QA (809/809, caso nuevo AC-SBC-6d); sin otros hallazgos reportados; invariants verificadas por el auditor: `searchMovies` intacta, presupuesto NFR-SBC-2, diff de `index.html` limitado a los 7 placeholders, D-SBC-1b compartida, un escritor por fichero, sin BOM; waivers aceptados: parámetros generales `q=` de los 4 proveedores, AC-SBC-7 por vía de límite documentado en T4) |

### Issues

Mapa de issues (cambio `search-by-creator`): T1=#365, T2=#366, T3=#367,
T4=#368, T5=#369, T-final=#370. Etiqueta `ready`: #365-#368 (sin
dependencias); `blocked`: #369 (T5) y #370 (T-final); se liberan cerrando su
dependencia.

### Estado (search-by-creator)

- Delta aprobado por el usuario (30/12/2026) con los 4 fixes MAJOR de la
  auditoría `T-final` del delta aplicados. T1..T5 + T-final añadidas a este
  fichero (estado `todo` → `done` al cierre) y en GitHub Issues.
- Delta completado (30/12/2026): T1..T5 + T-final `done` en las dos tablas;
  issues #365-#370 creadas y cerradas (mapa: T1=#365, T2=#366, T3=#367,
  T4=#368, T5=#369, T-final=#370). Implementación: predicados de persona en
  `js/movies/moviesState.js`/`js/series/seriesState.js` (T1), 7 placeholders
  en `index.html` (T2, tabla en el delta), export nuevo `searchMoviesByCreator`
  en `js/movies/tmdbClient.js` con `searchMovies` intacta (T3, decisión del
  orquestador) y verificación sin diff de books/vinyls (T4, límites ALG-SBC-4
  documentados). QA T5: 17 tests en `tests/search-by-creator/` (AC-SBC-1..8 +
  NFR-SBC-2) y batería completa 809/809 en verde. Auditoría única T-final:
  1 MAJOR (gate del fallback < 2 caracteres) corregido en 1 ronda de fix y
  re-verificado por QA (caso nuevo AC-SBC-6(d)); sin otros hallazgos.
  Commit en `dev` con mensaje ASCII; issues cerradas.

## Cambio «experiences-deezer-artists-cache» (cache de artistas Deezer + emparejamiento por nombre) — delta aprobado

Fuente de verdad:
`openspec/changes/experiences-deezer-artists-cache/specs-delta.md` (namespace
`DZ`; REQ-PROV-01..03, DB-CACHE-01, SEC-CACHE-01, REQ-REPO-01, ALG-NORM-01,
REQ-MATCH-01, ALG-DEDUP-01, REQ-UI-01..03, REQ-APP-01, REQ-CSP-01,
REQ-TEST-01, AC-PROV/SEC/REPO/NORM/MATCH/DEDUP/UI/APP/CSP/TEST-*). Agrupado
por fichero, un solo propietario por fichero. Reflejo de
`openspec/changes/experiences-deezer-artists-cache/tasks.md`
(T1..T13 + T-final). Specs citadas por ID
(`rg "REQ-PROV-01" openspec/changes/experiences-deezer-artists-cache/`).
Resolución de rutas del delta a ficheros reales: `experiencesApiClient.js` →
`js/experiences/experiencesApiClient.js`; `experiencesRepository.js` →
`js/experiences/experiencesRepository.js`; `experiencesState.js` →
`js/experiences/experiencesState.js`; `experiencesView.js` →
`js/experiences/experiencesView.js`; `vinylsView.js` →
`js/vinyls/vinylsView.js`; `app.js` → `js/app.js`; `index.html` → `index.html`;
tests en `tests/experiences/`. Dependencia clave declarada en la auditoría
(fix 7): **T2 depende de T4** (`normalizeName` compartido, definido en
`experiencesState.js`). T13 es tarea externa (deploy del Proxy Worker),
pendiente por diseno: sin ella la app corre en cache-only (comportamiento
especificado en AC-APP-01-a). Ejecución de suites:
`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` (glob,
incompatibilidad Windows/Node 24 de la forma de directorio).

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea / Done when (resumen BDD) | Estado |
|---|---|---|---|---|---|---|
| T1 | devops | `firestore.rules` | SEC-CACHE-01, DB-CACHE-01, AC-SEC-01-a..c | — | Match plano `recent_artists/{artistId}` owner-only: `allow read, delete: if isOwner();` y `allow create, update` solo por la rama validada (sin OR que anule la validacion: fix 2) con `ownerId == request.auth.uid`, `artistId == artistId`, `name` string no vacio, `normalizedName` string y `usedAt` timestamp; matches y funciones previos intactos; UTF-8 sin BOM | done (match `recent_artists/{artistId}` owner-only añadido; read/delete via ownerId==resource.data.ownerId, create/update solo por la rama validada; guard de update `resource.data.ownerId == request.auth.uid` anti-toma de control entre propietarios (fix CRITICAL de la auditoria); llaves equilibradas, BOM 0; waiver dry-run sin proyecto activo, patron T-G14; baseline de reglas de quotes 31→32 rutas; issue #372) |
| T2 | dev-backend | `js/experiences/experiencesApiClient.js` | REQ-PROV-01..03, API-PROV-01, AC-PROV-01-a/b, AC-PROV-02-a..d, AC-PROV-03-a | T4 | Cliente del proxy Deezer: unica ruta `{PROXY_URL}/deezer/search/artist` (sin `api.deezer.com` ejecutable, solo comentario de alternativa futura); normalizacion a `ArtistSearchResult` discriminado (`ok`/`kind`); 429→`rate_limited` con `Retry-After`→ms, 5xx→`http_error`, red/abort→`not_available`/`aborted`, payload no-array→`invalid_payload`; descarte de elementos sin `id`/`name`; `normalizedName` via `normalizeName` importada de `experiencesState.js` (T4); `console.warn` en errores; sin reintento automatico (propaga `retryAfterMs`) | done (searchArtists via {PROXY_URL}/deezer/search/artist exclusiva; contrato discriminado ok/kind; 429→rate_limited con Retry-After→ms, 5xx→http_error, red/abort→not_available/aborted, payload no-array→invalid_payload; descarte de elementos invalidos; normalizedName compartida de T4; console.warn; sin reintento; searchCities intacto; node --check OK, BOM 0; issue #377) |
| T3 | dev-backend | `js/experiences/experiencesRepository.js` | DB-CACHE-01, REQ-REPO-01, AC-REPO-01-a..c | T1, T2 | CRUD de cache `recent_artists`: `getRecentArtists(uid, limit=10)` con `where ownerId` + `orderBy usedAt desc`; `upsertRecentArtist(uid, artist, now)` con `set merge` sobre doc `artistId` refrescando `usedAt`/identidad sin duplicar doc; `deleteRecentArtist(uid, artistId)`; todos los metodos con filtro `ownerId`; `SESSION_EXPIRED` sin sesion (patron SEC-V03) | done (getRecentArtists with ownerId+orderBy usedAt desc+limit; upsertRecentArtist set merge sin duplicar doc refrescando usedAt/identidad; deleteRecentArtist; filtro ownerId en todos; SESSION_EXPIRED; node --check OK, BOM 0; issue #373) |
| T4 | tech-lead | `js/experiences/experiencesState.js` | ALG-NORM-01, REQ-MATCH-01, AC-NORM-01-a/b, AC-MATCH-01-a..e | — | `normalizeName` compartida (trim, NFD sin diacriticos, lowercase, colapso de espacios internos a uno; "AC/DC"→"ac/dc" sin tocar simbolos); `matchVinylsByArtistName` puro en tiempo de lectura comparando `normalizedName`; sin escritura de `artistId` en vinilos ni migracion/backfill (fuera de alcance); vinilos sin artista valido se omiten sin error | done (normalizeName trim+NFD+lowercase+colapso de espacios, simbolos intactos; matchVinylsByArtistName puro por normalizedName con relatedExperiences via vinylId; sin escritura de artistId ni backfill; exports previos intactos; node --check OK, BOM 0; issue #379) |
| T5 | dev-frontend | `js/experiences/experiencesView.js` | REQ-UI-01..03, ALG-DEDUP-01, UI-AUTOCOMPLETE, AC-UI-01-a..c, AC-UI-02-a, AC-UI-03-a/b | T2, T3, T4 | Autocompletado: opciones de cache (`normalizedName.includes(q-normalizado)`) inmediatas + fusion remota con `mergeArtists` (dedup por `artistId`, cache-first); `upsertRecentArtist` al seleccionar; estados `AutocompleteState` con aviso no intrusivo de proveedor no disponible (`console.warn`) y de `rate_limited` con bloqueo ~`retryAfterMs`; perfil de artista (imagen/placeholder, vinilos, experiencias) sin duplicados | done (mergeArtists exportada cache-first por String(artistId) con cap y sin mutacion; cache options inmediatas + fusion remota; upsertRecentArtist al seleccionar (fire-and-forget con catch); fases provider_unavailable/rate_limited con aviso no intrusivo, console.warn y bloqueo ~retryAfterMs con timer limpiado en unmount; perfil de artista dialogo dinamico con imagen/placeholder y hook de datos setArtistProfileDataProvider; node --check OK, BOM 0; issues #376) |
| T6 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-UI-03, AC-UI-03-a/c | T4, T5 | Deduplicacion de artistas y render del perfil de artista desde el estado compartido (`experiencesState`): mismos datos que `experiencesView`, sin doble render ni vinilos duplicados; imagen con fallback/placeholder | done (perfil de artista desde el estado compartido via matchVinylsByArtistName importada de experiencesState; dialogo dinamico dedup por doc id, imagen con placeholder y teardown en mount/unmount; proveedor inyectado setVinylsArtistProfileDataProvider registrado por app.js — sin import directo del repositorio de experiences (fix MAJOR de la auditoria); artist label clickable con aria-label; node --check OK, BOM 0; issue #374) |
| T7 | dev-frontend | `js/app.js` | REQ-APP-01, AC-APP-01-a | T2, T3, T5 | Orquestacion: init del repositorio de cache, flujo autocompletado, construccion del perfil de artista, propagacion del estado de error del proveedor a la UI (sin `catch` silenciosos ni promesas sin manejar); degradacion a cache-only si el Worker no esta desplegado con aviso visible | done (mountExperiences(currentUserUid || null); registro idempotente de setArtistProfileDataProvider y setVinylsArtistProfileDataProvider via import dinamico feature-detected con try/catch + console.warn es; proveedor nunca rechaza; resto del fichero intacto; ac-e13 7/7 y ac-e18 9/9; node --check OK, BOM 0; issue #380) |
| T8 | devops | `index.html` (solo verificacion) | REQ-CSP-01, AC-CSP-01-a | — | Verificacion sin edicion de codigo: confirmar que `connect-src` permite `*.workers.dev` / dominio de `{PROXY_URL}`; registrar hallazgo si falta | done (PASS: connect-src en index.html:9 ya permite https://*.workers.dev; sin edicion de codigo; registrado en issues #375 y en el Estado) |
| T9 | qa-engineer | `tests/experiences/*.test.mjs` (cliente) | REQ-PROV-01..03, AC-PROV-01-a/b, AC-PROV-02-a..d, AC-TEST-01-a | T2 | Tests de cliente: stub de `fetch` (modulo mock; falla si se llama con URL no stubbed) para 200 valido (descarte de elementos invalidos), 429 con `Retry-After`, 503, red, payload invalido; verificacion de que la URL usada es la del proxy; sin red real | done (suites ac-dz-apiclient 10/10 y experiencesApiClient 13/13 con fetch stub estricto que falla con URL no stubbed; 200 valido con descarte, 429 Retry-After→7000, 503, red, abort, payload invalido; URL exacta del proxy y api.deezer.com solo en comentarios; sin red real; issue #378) |
| T10 | qa-engineer | `tests/experiences/*.test.mjs` (repo+reglas) | REQ-REPO-01, SEC-CACHE-01, AC-REPO-01-a..c, AC-SEC-01-a..c | T1, T3 | Tests de repositorio y reglas: CRUD `recent_artists` (get ordenado/limitado, upsert merge actualizando `usedAt` sin duplicar doc, delete) y simulacion de reglas owner-only (permitido al owner; denegado a otro uid; denegado si `artistId` != docId) | done (experiencesRepository.test.mjs + ac-dz-recent-artists.test.mjs 21/21: CRUD ordenado/limitado, upsert merge sin duplicar, delete, SESSION_EXPIRED; reglas owner-only owner permitido / otro uid denegado / artistId mismatch denegado / update solo rama validada; helpers.mjs ampliado con limit y rutas planas; issue #382) |
| T11 | qa-engineer | `tests/experiences/*.test.mjs` (estado) | ALG-NORM-01, REQ-MATCH-01, AC-NORM-01-a/b, AC-MATCH-01-a..e | T4 | Tests de estado: `normalizeName` (acentos, espacios, homonimos parciales), `matchVinylsByArtistName` (empareja acentos/espacios, no empareja "man eskin" vs "maneskin", omite vinilos sin artista, simbolos como "AC/DC"), ausencia de escritura/migracion de `artistId` | done (ac-dz-state.test.mjs 11/11: normalizeName acentos/espacios/homonimos, matchVinylsByArtistName empareja y no empareja man eskin vs maneskin, omite sin artista, ac/dc solo con ac/dc, sin escritura/migracion de artistId; issue #384) |
| T12 | qa-engineer | `tests/experiences/*.test.mjs` (fusion+UI) | ALG-DEDUP-01, REQ-UI-01..03, REQ-APP-01, AC-DEDUP-01-a/b, AC-UI-01-a..c, AC-UI-02-a, AC-UI-03-a/b/c, AC-APP-01-a, AC-TEST-01-a | T5, T6, T7 | Tests de fusion y UI: `mergeArtists` (dedup por `artistId`, cache-first, limite), autocompletado cache-only ante proveedor caido con aviso y `console.warn`, bloqueo por `rate_limited` con `retryAfterMs`, `upsertRecentArtist` al seleccionar, perfil sin duplicados, 0 `unhandledrejection` en cache-only | done (ac-dz-merge, ac-dz-autocomplete + suites de vista adaptadas al contrato nuevo: 143/143 en el glob de tests/experiences; mergeArtists dedup/cache-first/limite, cache-only con aviso y console.warn, bloqueo rate_limited ~7700 ms con timers falsos, upsert al seleccionar, perfil sin duplicados, AC-UI-03-c por asercion de fuente, 0 unhandledrejection; issue #381) |
| T13 | (externo) | (fuera del repo: deploy del Proxy Worker) | Riesgo R1 (proposal.md), AC-APP-01-a | — | Deploy del Proxy Worker con ruta `/deezer/search/artist` y `{PROXY_URL}` accesible; sin ella la app corre en modo cache-only (comportamiento especificado); pendiente por diseno | todo (externa, pendiente por diseno; issue #385 abierta) |
| T-final | code-reviewer | (solo lectura) `openspec/changes/experiences-deezer-artists-cache/*.md` + `git diff` | todos los IDs del delta | T1..T13 | Auditoria unica limitada a defectos bloqueantes (CRITICAL/MAJOR); resultado de la auditoria de la delta: 7 hallazgos (3 CRITICAL, 4 MAJOR) ya corregidos en `proposal.md`/`specs-delta.md`/`tasks.md` en la misma sesion (fixes 1-7) | done (APPROVED en 1 ronda unica con fixes: ronda 1 — 2 CRITICAL corregidos (guard de update resource.data.ownerId==auth.uid anti-toma de control entre propietarios en firestore.rules; indice compuesto recent_artists ownerId ASC + usedAt DESC en firestore.indexes.json, DB-CACHE-01) y 1 MAJOR corregido (vinylsView sin import directo del repositorio de experiences; proveedor inyectado setVinylsArtistProfileDataProvider registrado desde app.js); veredicto de cierre APPROVED con BOM 0 en los 7 ficheros del delta y aserciones reales; waiver: redaccion de proposal.md:67 aplazada por restriccion de permisos, patron T-E21; issue #383) |

### Bateria completa y cierre

- Bateria completa `node --test --experimental-test-module-mocks
  "tests/**/*.test.mjs"`: **852/852** en verde, 0 skip (incluido el fix del
  baseline de `tests/quotes/quotes.rules.test.mjs` 31→32 rutas por el match
  nuevo `recent_artists`).
- T8 (verificacion CSP, AC-CSP-01-a): PASS — `connect-src` ya permite
  `https://*.workers.dev` en `index.html:9`; sin edicion de codigo.
- Alcance del diff verificado: solo ficheros del delta + `tasks.md` +
  `tests/experiences/*` + `tests/quotes/quotes.rules.test.mjs` +
  `firestore.indexes.json`; `index.html` y `css/` intactos; un escritor por
  fichero; BOM 0.
- T13 (#385) permanece abierta: deploy externo del Worker, pendiente por
  diseno; no bloquea el cierre del delta (AC-APP-01-a cache-only).
- Despliegue (01/01/2027): PR #386 (dev → main) creada y fusionada con
  merge regular (commit `84d12b6` en `main`; rama `dev` preservada). Notas
  de despliegue registradas en el cuerpo de la PR: T13 Worker pendiente
  (cache-only hasta entonces) y publicación manual de reglas/índices en
  Firebase console si procede.
- Post-despliegue (01/01/2027), fix de runtime verificado por el usuario:
  guardado de artista reciente fallaba con `Missing or insufficient
  permissions` con las reglas ya publicadas. Causa (ronda 2 de fixes de
  T-final, la última permitida): en reglas de Firestore `resource` es NULL
  en `create` y el guard anti-toma de control de la ronda 1
  (`!("ownerId" in resource.data) || ...`) producía un error de evaluación
  que denegaba TODO create (el mock de tests trataba `resource.data` como
  `{}` y lo enmascaraba). Fix: `allow create` (solo campos) y
  `allow update` (campos + preimagen `resource.data.ownerId ==
  request.auth.uid`) separados en `firestore.rules`; baseline del test
  estructural actualizado a 3 allows (creación sin `resource.`,
  update con guard al final); suites ac-dz-recent-artists 5/5,
  quotes.rules 11/11, glob experiences 143/143. Requiere redeploy manual
  de `firestore.rules` por el usuario.
- Verificación del usuario (01/01/2027): tras el redeploy de reglas, el
  guardado de artistas recientes funciona (sin errores). Fix de runtime
  cerrado.

### Orden de ejecucion

`T8` (verificacion) ∥ `T1` ∥ `T4` → `T2` (depende de T4) → `T3` → `T5` → `T6` →
`T7` → `T9` → `T10` → `T11` → `T12` → `T13` (externa, pendiente por diseno) →
`T-final` (auditoria unica).

### Issues

Mapa de issues (cambio `experiences-deezer-artists-cache`, prefijo `[DZ-*]`):
T1=#372, T2=#377, T3=#373, T4=#379, T5=#376, T6=#374, T7=#380, T8=#375,
T9=#378, T10=#382, T11=#384, T12=#381, T13=#385, T-final=#383. Estado al
cierre: #372-#384 cerradas tras verificacion y commit; #385 (T13, deploy
externo del Worker) permanece abierta `blocked` por diseno.
