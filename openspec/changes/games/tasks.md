# tasks.md — Cambio «games» (Videojuegos)

Plan de implementación del delta `openspec/changes/games/` (fuente de
especificación: `specs-delta.md`). Reglas: 1–2 ficheros por tarea, propiedad
disjoint (un solo escritor por fichero), dependencias explícitas, owner único.
Los ID de spec se citan tal cual (`rg "API-G01" openspec/changes/games/`).
Estados: `todo` | `doing` | `review` | `fix` | `done` | `blocked`.

T-G07..T-G11 comparten `js/games/gamesView.js`: van **en cadena** (un solo
escritor por fichero), no en paralelo. T-G01, T-G02, T-G03, T-G04, T-G05 y
T-G13 son paralelas (ficheros disjoint); T-G06 va tras T-G01 y T-G05 porque el
repo usa `fetchOwnedSteamGames` del cliente y `findDuplicateGame`/`setStatus`
de `gamesState.js` (sin ciclo). T-G15 (rendimiento, NFR-G01) se lista antes
que las suites y la auditoría porque la validan. Las 3 suites de tests se
escriben tras el módulo que prueban y se ejecutan con
`node --experimental-test-module-mocks --test tests/games/`.

| Task | Owner | Files | Spec refs | Depends | Done when (BDD) | Status |
|---|---|---|---|---|---|---|
| T-G01 | dev-backend | `js/games/gamesApiClient.js` | API-G01..G08, ALG-G05, ALG-G07, NFR-G04, REQ-G01 | — | Cliente ESM unificado RAWG+Steam: exporta `searchGames`, `fetchPopular`, `fetchTopRated`, `fetchRecentReleases`, `fetchRawgGameDetail`, `fetchRawgAdditions`, `fetchOwnedSteamGames`, `isRawgConfigured`, `isSteamConfigured`, `validateSteamId`, `steamHeaderUrl`, `steamStoreUrl`, `clearGamesCache` con las firmas de specs-delta; `key=RAWG_API_KEY` en toda llamada RAWG y `dates` con ventana de 365 días; `fetchRawgGameDetail` deriva `rawgUrl` (`https://rawg.io/games/{slug}`, `null` sin `slug`) y `storeUrl` (AC-G04); adaptador Steam defensivo (`appid\|appId`, `playtime_forever\|playtimeMinutes`, `rtime_last_played\|lastPlayedAt`); sin clave ⇒ `NO_API_KEY` sin red; 404 de additions ⇒ `[]`; errores como `GamesApiError` con `code`; timeout 10 s; caché de sesión ≤50 entradas; AC-G01, AC-G02, AC-G05, AC-G06, AC-G12, AC-G13 verificables | done |
| T-G02 | tech-lead | `js/config.js` | D-G01, REQ-G01 | — | **Verificación, sin cambios de lógica**: `export const RAWG_API_KEY` **ya existe en `js/config.js:36`** (bajo `TMDB_API_KEY`), por lo que T-G02 **no crea la constante ni modifica su valor**; solo comprueba su presencia y revisa/añade el comentario de origen (`rawg.io/apidocs`) y de restricción por HTTP referrer (Google Cloud Console → Credentials) junto a la degradación si queda vacía; `STEAM_PROXY_URL`, `TMDB_API_KEY`, `GOOGLE_BOOKS_API_KEY`, `IGDB_PROXY_URL` (legado, fuera de alcance), `firebaseConfig` y `APP_VERSION` intactos; cero cambios de comportamiento; UTF-8 sin BOM; AC-G01 (constante presente y documentada) | done |
| T-G03 | dev-frontend | `index.html` | UI-G01..G10, REQ-C2 | — | `#nav-games` en `#app-nav` y esqueleto completo de `#games-section` (barra de stats, 3 pestañas con paneles, catálogo, filtros de biblioteca + bloque de SteamID64, grids, formulario de colecciones y alta manual, `<dialog id="game-detail">` con el bloque «DLCs y Expansiones» y su formulario) con todos los IDs estables de UI-G01..G10 y el `<link rel="stylesheet" href="./css/games.css">`; `#movies-section`, `#series-section` y `#app-empty` intactos; `<meta charset>` primera etiqueta; UTF-8 sin BOM; AC-G32 | done |
| T-G04 | dev-frontend | `css/games.css` | UI-G12, NFR-G02 | T-G03 | Estilos de sección, pestañas, barra de stats, tarjetas, grids responsivos, filas `dlc-row` con interruptor «Lo tengo», estados vacíos/error y diálogo con foco visible; contraste AA ≥4,5:1 texto normal / ≥3:1 texto grande, iconos y anillo de foco; reglas de `css/app.css`, `css/movies.css` y `css/series.css` sin romper el shell; AC-G35 (contraste, foco y etiquetas) | done |
| T-G05 | tech-lead | `js/games/gamesState.js` | ALG-G01, ALG-G02, ALG-G03, ALG-G09, ALG-G10, ALG-G11, UI-G11, D-G08, D-G14, D-G15, REQ-G17 | — | Funciones puras `computeGamesStats`, `filterGames`, `sortGames`, `setStatus`, `incrementCompletion`, `decrementCompletion`, `parsePlaytimeHours`, `parseUserRating`, `findDuplicateGame`, `normalizeGameDoc` (ALG-G11) y mapas `STATUS_LABELS`, `DLC_STATUS_LABELS`, `OWNED_LABELS`, `GENRE_LABELS_ES`, `PLATFORM_OPTIONS`, `SORT_OPTIONS`; nulls al final, collación `es-ES`, «nota media externa» con `metacritic/10` o `rawgRating*2`; `normalizeGameDoc` completa los campos heredados/ausentes con sus defectos (sin `undefined`/`NaN` en stats, filtros ni orden) y **no escribe en Firestore**; AC-G09, AC-G11, AC-G15, AC-G16, AC-G17, AC-G24 (mapa de etiquetas), AC-G26, AC-G27, AC-G28 y AC-G37 (doc heredado normalizado) pasan con datos de prueba | done |
| T-G06 | dev-backend | `js/games/gamesRepository.js` | DB-G01..G04, SEC-G03, ALG-G04, ALG-G06, ALG-G08, ALG-G11, NFR-G06, REQ-G04, REQ-G07, REQ-G09, REQ-G17, D-G15 | T-G01, T-G05 | CRUD de `users/{uid}/games`, `…/games/{gameId}/dlcs` y `game_collections` sin parámetro `uid` (usa `auth.currentUser`); `addFromRawg` upsert por `String(rawgId)` sin pisar lo personal (AC-G07); `addManual` sin red (AC-G08); `syncSteamLibrary` con `findDuplicateGame`, merge `max` de horas/última vez y lotes ≤400 ops (AC-G10, AC-G11); `ensureDlcsLoaded`/`importAdditions`/`setDlcOwned`/`setDlcStatus`/`deleteDlc` con `dlcCount` y `ownedDlcCount` recalculados en el mismo `writeBatch` y `dlcsSyncedAt` solo si la importación termina bien, dejando reintento vía `game-detail-dlcs-refresh` si falla (AC-G20, AC-G21); `ensureDetailCached` 30 días sin llamadas en manuales (AC-G31); **backfill de docs heredados** en la primera escritura (campos por defecto completados en ese `updateDoc`, DB-G04/D-G15/AC-G37); `deleteGame` con cascada de `dlcs` y `deleteCollection` por lotes (AC-G19, AC-G34); `SESSION_EXPIRED` sin sesión; UTF-8 sin BOM | done |
| T-G07 | dev-frontend | `js/games/gamesView.js` | UI-G01, UI-G02, UI-G03, UI-G04, ALG-G01, ALG-G05, REQ-G12, REQ-G14 | T-G03, T-G05 | `mountGames()` monta la sección: conmutación de 3 pestañas con `aria-selected`, barra de estadísticas con labels es (AC-G28), catálogo con 3 listas + búsqueda instantánea (debounce 300 ms, ≥2 chars) y avisos de ALG-G05 (AC-G01, AC-G06), tarjetas con portada RAWG o cabecera Steam (AC-G05), estados de error/vacío en español (AC-G03) | done |
| T-G08 | dev-frontend | `js/games/gamesView.js` | UI-G05, ALG-G02, ALG-G04, REQ-G13, D-G06, D-G07 | T-G07 | Mi biblioteca: buscador, filtros combinables (estado con `all`/`favorites`, plataforma, propiedad, género, colección), «Limpiar filtros», selector de 7 ordenes, contador «1 juego»/«N juegos», «Sincronizar con Steam» con SteamID64 en `localStorage` (validación 17 dígitos, AC-G12) y resumen en `games-sync-status` (AC-G10, AC-G36), aviso con red caída (AC-G13); favorito desde la tarjeta (AC-G14) y filtros/orden visibles en pantalla (AC-G26, AC-G27) | done |
| T-G09 | dev-frontend | `js/games/gamesView.js` | UI-G06, ALG-G03, ALG-G06, ALG-G09, D-G13, REQ-G03, REQ-G05, REQ-G06, REQ-G07, REQ-G08 | T-G08 | Ficha `<dialog>`: metadatos RAWG completos (AC-G04), «Metacritic 87» y «RAWG 4,5 (…)» separados de la nota personal, «Ver en tienda» (`game-detail-store-link`) y «Ver en RAWG» (`game-detail-rawg-link` sobre `rawgUrl`, oculto si `rawgUrl == null`, AC-G04), estado/favorito/propiedad/plataforma/tienda guardados de inmediato, horas con coma decimal (AC-G16), «+1 partida»/«−1 partida» con transiciones (AC-G15), fechas `startedAt`/`completedAt`/`lastPlayedAt`, nota 0–10 con medios puntos (AC-G17), reseña con spoiler (AC-G18), etiquetas, selector de colecciones (AC-G19), «Actualizar datos» con caché 30 días (AC-G31), alta manual con avisos en español (AC-G08) y aviso «Cambios sin guardar» (AC-G33) | done |
| T-G10 | dev-frontend | `js/games/gamesView.js` | UI-G07, UI-G08, ALG-G08, REQ-G09, REQ-G10, D-G04, D-G11 | T-G09 | Bloque «DLCs y Expansiones»: carga perezosa con `dlcsSyncedAt` (0 peticiones al reabrir, AC-G20) y **reintento si la importación falla** (`game-detail-dlcs-error` visible, `dlcsSyncedAt` sin escribir, «Buscar expansiones» reimporta sin duplicados, AC-G20), contador «N de M DLCs en propiedad» (AC-G21), filtros «Todos»/«En propiedad»/«Pendientes de comprar» (AC-G22), fila con miniatura, título, año, «Lo tengo»/«No lo tengo» en un clic (AC-G21), select «Pendiente»/«Jugando»/«Completado»/«Omitido» (AC-G24), favorito, puntuación, comentario desplegable y alta manual con notas → `userReview` (AC-G23), estados vacío/error en español | done |
| T-G11 | dev-frontend | `js/games/gamesView.js` | UI-G09, UI-G10, DB-G03, REQ-G02, REQ-G11 | T-G10 | Mis colecciones: crear/renombrar/describir/eliminar, recuento «N juegos», clic para filtrar la biblioteca; alta manual completa con validación en español y `games-manual-error` (AC-G08); AC-G19 verificable en pantalla | done |
| T-G12 | dev-frontend | `js/app.js` | UI-G01, REQ-D2 (MOD), REQ-D3 (MOD) | T-G11 | `#nav-games` alterna `#games-section` de forma excluyente con `#movies-section` y `#series-section`, mantiene `aria-expanded`, oculta/muestra `#app-empty` conservando su texto, importa `gamesView` sin errores de consola; AC-G25 | done |
| T-G13 | devops | `firestore.rules` | SEC-G01, SEC-G02, SEC-G03, REQ-F2 (MOD) | — | `match /games/{document=**}` sustituye a `games/{itemId}` con el mismo owner-only (`isAllowedUser() && isOwner(userId)`) y **sin** funciones `isValid*`; `match /game_collections/{id}` con la misma regla limpia; el resto de matches y funciones previas intactos; `firebase deploy --only firestore:rules --dry-run` sin errores; AC-G29 y AC-G30 pasan con reglas desplegadas | done |
| T-G14 | devops | `firestore.indexes.json` | DB-G05, REQ-G15, REQ-F2 (MOD) | T-G13 | Los 6 índices compuestos de DB-G05 añadidos con `collectionGroup:"games"` y estructura existente preservada; sin índices redundantes; `firebase deploy --only firestore:indexes --dry-run` sin errores | done (dry-run pendiente de proyecto activo; JSON validado) |
| T-G15 | tech-lead | `js/games/gamesState.js` (benchmark, sin cambios de API) | NFR-G01, ALG-G01, ALG-G02 | T-G05, T-G09 | Benchmark con 500 documentos sintéticos sobre `computeGamesStats`, `filterGames` y `sortGames`: p95 ≤100 ms (`performance.now()`, 20 repeticiones) y render inicial de `#games-section` ≤1 s tras pulsar «Videojuegos»; ambos valores anotados en el PR; sin regresiones en AC-G26, AC-G27 ni AC-G28 | done |
| T-G16 | dev-backend | `tests/games/gamesApiClient.test.mjs`, `tests/games/helpers.mjs` | REQ-G16, NFR-G07, AC-G01, AC-G02, AC-G05, AC-G06, AC-G12, AC-G13 | T-G01, T-G02 | `helpers.mjs` instala `mock.module` sobre `js/config.js` (clave vacía / clave / Steam vacío) y un `fetch` falso que registra llamadas; la suite cubre `NO_API_KEY` sin red, URLs RAWG con `key` y `dates` de 365 días, mapeo 401/429/404/red a `GamesApiError`, additions con `HTTP_404` ⇒ `[]`, `steamHeaderUrl`/`steamStoreUrl`, `validateSteamId` rechazando «abc» sin emitir red; `node --experimental-test-module-mocks --test tests/games/` en verde | done |
| T-G17 | tech-lead | `tests/games/gamesState.test.mjs` | REQ-G16, NFR-G07, AC-G09, AC-G11, AC-G15, AC-G16, AC-G17, AC-G24, AC-G26, AC-G27, AC-G28, AC-G37 | T-G05 | Suite `node:test` sin red: etiquetas de estado/DLC/propiedad en español, `findDuplicateGame` en orden `steamAppId`→`rawgId`→`titleNormalized`, transiciones de partidas (incl. `dropped` inmutable, llegada a 0 y **elegir «Completado» estando ya en «Completado» sin sumar**, AC-G15), `parsePlaytimeHours` y `parseUserRating` con sus mensajes, filtros combinados + «Limpiar filtros», 7 ordenes con nulls al final y collación `es-ES`, `computeGamesStats` con los valores exactos de AC-G28, y `normalizeGameDoc` sobre un doc heredado sin campos nuevos ⇒ defectos rellenados y stats sin `NaN` (AC-G37) | done |
| T-G18 | dev-backend | `tests/games/gamesRepository.test.mjs`, `tests/games/repository-helpers.mjs` | REQ-G16, NFR-G06, AC-G07, AC-G10, AC-G11, AC-G19, AC-G20, AC-G21, AC-G23, AC-G34 | T-G06 | `repository-helpers.mjs` con doble Firestore en memoria y `mock.module` de `js/firebase.js` + `gamesApiClient.js` (patrón de `tests/series/repository-helpers.mjs`); la suite cubre upsert sin duplicados (AC-G07), sync Steam con merges `max` y 0 duplicados (AC-G10), dedup por título (AC-G11), colecciones multi-asignación y limpieza en lote (AC-G19), importación de 4 DLCs en un solo lote con `dlcCount`/`ownedDlcCount`/`dlcsSyncedAt` exactos (AC-G20), toggle «Lo tengo» recalculando contadores (AC-G21), alta manual de DLC con notas → `userReview` (AC-G23), borrado en cascata de `dlcs` (AC-G34) y `SESSION_EXPIRED` sin sesión; `node --experimental-test-module-mocks --test tests/games/` en verde | done |
| T-G19 | code-reviewer | (solo lectura) `openspec/changes/games/*.md` + `git diff` | todos los `*-G*` | T-G12, T-G14, T-G15, T-G16, T-G17, T-G18 | Auditoría sin hallazgos abiertos de ambigüedad/testabilidad/cobertura AC (AC-G01..AC-G37 con tarea propietaria); cero inconsistencias de IDs entre specs-delta y tasks; cero tildes rotas o BOM | done |

## Estado

- **Ronda de `code-reviewer` sobre el delta: 3 bloques cerrados** (los 3
  ficheros de `openspec/changes/games/`: `proposal.md`, `specs-delta.md` y
  `tasks.md`):
  1. **Ambigüedad y testabilidad** de los criterios BDD: cerrado sin hallazgos
     abiertos (cada AC es Given-When-Then con dato, acción y resultado
     observable).
  2. **Trazabilidad y cobertura**: delta trazable `AC-G01..AC-G37` — los 37 AC
     tienen tarea propietaria en `tasks.md` y las 19 tareas citan sus IDs sin
     solapes de escritura; sin huérfanos: todo ID citado existe
     (`AC-G01..AC-G37`, `D-G01..D-G15`, `ALG-G01..ALG-G11`) y ningún AC sin
     referencia.
  3. **Consistencia de IDs y codificación**: cero inconsistencias de ID entre
     `specs-delta.md` y `tasks.md`; UTF-8 sin BOM y tildes/caracteres
     españoles íntegros en los 3 ficheros.
- Delta **implementado**: T-G01..T-G19 en `done`. Mapa de issues: T-G01=#116,
  T-G02=#117, T-G03=#118, T-G04=#119, T-G05=#120, T-G06=#121, T-G07=#122,
  T-G08=#123, T-G09=#124, T-G10=#125, T-G11=#126, T-G12=#127, T-G13=#128,
  T-G14=#129, T-G15=#130, T-G16=#131, T-G17=#132, T-G18=#133, T-G19=#134
  (todas cerradas al cierre del delta). La ronda previa (delta en frío) no
  sustituye a la auditoría de cierre T-G19.
- T-G14 (#129), waivers: el dry-run
  `firebase deploy --only firestore:indexes --dry-run` no es ejecutable por
  ausencia de proyecto activo en Firebase CLI (no hay `.firebaserc`); el JSON
  quedó validado (23 índices, 0 duplicados) y el dry-run de reglas (T-G13) sí
  compiló sin errores.
- Nota: siguiendo el flujo SDD, los commits usan
  mensajes ASCII en inglés (`feat(T-Gxx): …`), la UI siempre en español.
- `js/firebase.js` **no** requiere cambios (ya reexporta `collection`, `doc`,
  `setDoc`, `getDocs`, `updateDoc`, `deleteDoc`, `arrayUnion`, `arrayRemove`,
  `writeBatch`, `Timestamp`, …). `js/config.js` solo añade `RAWG_API_KEY`
  (T-G02); `STEAM_PROXY_URL` se reutiliza tal cual (D-G01, D-G02).
- Ejecución de las suites: `node --experimental-test-module-mocks --test
  tests/games/` (misma flag que `tests/series/`, sin dependencias externas).
  Nota (Windows/Node 24): la forma de directorio `node --test tests/games/`
  falla con `MODULE_NOT_FOUND` (preexistente, también en `tests/series/`);
  usar glob `node --test --experimental-test-module-mocks
  "tests/games/*.test.mjs"`.
- T-G12 completada: `#nav-games` alterna `#games-section` de forma excluyente
  con `#movies-section`/`#series-section`, `aria-expanded` sincronizado,
  `#app-empty` conservado; qa AC-G25 7/7 (`tests/games/ac-g25-nav-games.test.mjs`),
  AC-S23 7/7 y `tests/games/` 61/61 en verde.
