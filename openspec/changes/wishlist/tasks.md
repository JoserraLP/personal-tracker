# tasks — Cambio «wishlist» (Lista de Deseos)

Micro-tareas atómicas de 1–2 ficheros, un solo escritor por fichero. Las
cadenas (`T-W01 → T-W07`, `T-W02 → T-W04`, `T-W03 → T-W08 → T-W09`) serializan
los ficheros multi-tarea (`wishlistState.js`, `wishlistRepository.js`,
`wishlistView.js`). Nada se construye antes de aprobar el spec (puerta humana).

## Tareas

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea | Estado |
|---|---|---|---|---|---|---|
| T-W01 | dev-backend | `js/wishlist/wishlistState.js` | REQ-W06, REQ-W07, REQ-W12, ALG-W01, ALG-W05, DB-W03, D-W05, D-W07 | — | Módulo puro: `normalizeWishlistItem` con todos los defectos de ALG-W01 (nunca `undefined`/`NaN`, `titleNormalized` NFD sin tildes), `filterWishlistItems` (estado/categoría/prioridad/query), `sortWishlistItems` (4 claves, nulos al final, `Intl.Collator("es-ES")`), `computeWishlistStats` (sumas por `status` sobre `price != null`) y `deriveWishlistPrintSnapshot` (agrupación por categoría, `cat_other` al final, subtotal por sección); exportaciones exactas del contrato 4.2 | done |
| T-W02 | dev-backend | `js/wishlist/wishlistRepository.js` | REQ-W01, DB-W01, SEC-W03, ALG-W06, ALG-W07, D-W02 | — | Categorías: rutas `users/{uid}/wishlist_categories/{categoryId}` vía `js/firebase.js` con `SESSION_EXPIRED` sin sesión (patrón SEC-V03); `listWishlistCategories`, `seedWishlistCategories` idempotente con la tabla DB-W01 (solo crea las que falten), `upsertWishlistCategory` validando `^cat_[a-z0-9_]+$` sin escrituras si falla y rechazando id de sistema, `deleteWishlistCategory` solo para `isSystem:false` reasignando ítems a `cat_other`, y `renameLegacyGamesCategory` (`cat_juegos` → `cat_games`: crear, reasignar, borrar, en un `writeBatch`) | done |
| T-W03 | dev-frontend | `index.html`, `js/app.js` | REQ-W10, REQ-D2 (MOD), REQ-D3 (MOD), UI-W01, AC-W14 | — | Botón `#nav-wishlist` «Lista de deseos» en `#app-nav` (patrón `nav-vinyls`: `type="button"`, `aria-expanded`, `aria-controls`), esqueleto completo de `#wishlist-section` con todos los IDs de UI-W01, los dos `<dialog>` y el `<link>` a `css/wishlist.css`; en `js/app.js`, alternancia excluyente con las 5 categorías previas y ocultar/mostrar `#app-empty` | done |
| T-W04 | dev-backend | `js/wishlist/wishlistRepository.js` | REQ-W02, REQ-W04, REQ-W05, REQ-W11, DB-W01, DB-W03, ALG-W02, ALG-W03, D-W01, D-W03 | T-W02 | Ítems: `listWishlistItems` (lectura tolerante + `normalizeWishlistItem`), `addWishlistItem`/`updateWishlistItem`/`deleteWishlistItem` con defectos de DB-W01 y `updatedAt` en cada escritura, `importPendingFromLibraries` (ALG-W02: consultas `ownershipStatus=="wishlist"` / `owned==false`, dedupe por `sourceLibrary`+`sourceId`, lotes <= 400) y `markWishlistItemPurchased` (ALG-W03: idempotente, `getDoc` previo, `updateDoc` de solo los campos decididos + `updatedAt`, `targetAlreadyOwned` sin escrituras) | done (1 ronda de fixes (1 MINOR, DB-W01): docs importados con título en blanco se saltan sin placeholder, contados en `perLibrary[library].skipped`; re-review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W05 | dev-frontend | `js/wishlist/wishlistSearch.js` | REQ-W03, ALG-W04, D-W04, D-W06, Q-W01 | — | Adaptador sin red propia: `searchWishlistCatalogs(query)` importa `searchVinyls`, `searchGames`/`searchRawgGames` y `searchBooks` y ejecuta `Promise.allSettled` (Q-W01: adaptar firmas solo aquí si difieren); `< 2` caracteres ⇒ `[]` sin red; mapeo a `WishlistCatalogSuggestion` (`library`, `externalId`, `title`, `subtitle`, `coverUrl`, `catalogUrl`); rechazos omitidos sin error rompiente | done (`Promise.allSettled` con namespace imports tolerando `searchGames`/`searchRawgGames` (Q-W01); `< 2` caracteres ⇒ `[]` sin red; mapeo por campos reales de cada cliente; extras `groupWishlistCatalogSuggestions` + `WISHLIST_LIBRARY_LABELS` es-ES; review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W06 | dev-frontend | `css/wishlist.css` | REQ-W08, REQ-W12, UI-W02, UI-W05, UI-W06, AC-W12 | — | Estilos de `#wishlist-section` (grid de tarjetas, badges de categoría/prioridad/estado, diálogos, placeholder de portada con `onerror`) y bloque `@media print` completo: ocultar `#app-nav`, topbar, controles y acciones; listado en columnas por categoría con subtotales y fecha de generación | done (1 ronda de fixes (2 HIGH + 4 MED + 2 LOW); re-review APPROVED; 138/138 llaves; UTF-8 sin BOM) |
| T-W07 | dev-backend | `js/wishlist/wishlistState.js` | REQ-W11, AC-W05, AC-W10, AC-W11, AC-W15 | T-W01 | Cierre de la cadena del estado: casos límite documentados en el mismo módulo (colección vacía, `price:null` en el orden, prioridad como orden interno `high > normal > low`, snapshot sin secciones vacías) tras integrar los ajustes de T-W13 | done (API de T-W01 intacta; 1 ronda de fixes (1 LOW: cabecera «supports», cierre vía suite T-W13 pendiente); review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W08 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-W02, REQ-W03, REQ-W06, REQ-W07, REQ-W10, UI-W02, UI-W03, UI-W04, UI-W06, D-W06, AC-W04, AC-W05, AC-W06, AC-W10, AC-W11, AC-W14 | T-W03, T-W05 | Orquestador base: render de tarjetas y diálogos, alta/edición/borrado contra el repo, buscador instantáneo (debounce 300 ms, D-W06) y modo catálogo con resultados agrupados por biblioteca y alta prellenada, filtros combinables + 4 órdenes, resumen `#wishlist-summary` con `Intl es-ES EUR` | done (2 rondas de fixes (4 LOW); qa smoke AC-W04/W05/W06/W10/W11/W14 PASS; `node --check` OK; UTF-8 sin BOM) |
| T-W09 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-W01, REQ-W05, REQ-W08, UI-W05, ALG-W03, ALG-W05, D-W02, AC-W01, AC-W03, AC-W08, AC-W09, AC-W12 | T-W04, T-W06, T-W08 | Cierre de la vista: `#wishlist-manage-categories` (listar, alta con slug validado, borrado solo de personalizadas), `#wishlist-import` (importación inversa con recuento en español), acción «Comprado» con promoción idempotente y feedback en español, y `#wishlist-print` que llama a `window.print()` sobre el snapshot puro | done (2 rondas de fixes: afterprint limpia `body.has-print` con unmount intacto (UI-W05), guards `viewToken` incrementado en mount/unmount (ALG-W03/AC-W07), `renderCategoryManagerList()` redundantes eliminados (REQ-W01), `pattern` de index.html alineado a 3/6 hex (AC-W02), guard anti doble clic en borrado (AC-W01) y `generatedAt` estable durante la sesión (UI-W05); qa: `tests/wishlist/` 44/44 con nuevo `t-w09-wishlist-view.test.mjs` 11/11, AC-W01/W03/W08/W09/W12 PASS; re-review APPROVED; `node --check` OK; UTF-8 sin BOM) |
| T-W10 | devops | `firestore.rules` | REQ-W09, SEC-W01, SEC-W02, REQ-F2 (MOD), AC-W13 | — | Añade `match /wishlist_items/{itemId}` y `match /wishlist_categories/{categoryId}` dentro del match de usuario con la helper existente `allow read, write: if isAllowedUser() && isOwner(userId);` sin funciones `isValid*()`; el legado `match /wishlist/{itemId}` y todos los matches y funciones previos quedan intactos; publicación manual anotada (patrón T-V14) | done (matches `wishlist_items`/`wishlist_categories` owner-only con helper exacta, sin `isValid*`; legado y previos intactos; llaves 86/86; dry-run waiver sin proyecto activo; UTF-8 sin BOM; review APPROVED) |
| T-W11 | devops | `firestore.indexes.json` | REQ-F2 (MOD), DB-W02, Q-W02 | T-W10 | Los 4 índices compuestos de DB-W02 con `collectionGroup:"wishlist_items"` añadidos con la estructura existente preservada y sin redundantes; publicación manual anotada (patrón T-V15) | done (4 índices exactos de DB-W02 añadidos; tras el fix de despliegue del 01/12/2026 (la API rechaza índices con doble CONTAINS), el total real es 29 índices —33 previos menos 8 con doble CONTAINS— + 3 fieldOverrides intactos, sin duplicados; JSON validado con parse; UTF-8 sin BOM; despliegue real ejecutado por el usuario con --project personal-tracker-e0783; review APPROVED) |
| T-W12 | qa-engineer | `tests/wishlist/wishlistRepository.test.mjs`, `tests/wishlist/helpers.mjs` | AC-W01, AC-W02, AC-W03, AC-W04, AC-W07, AC-W08, AC-W09, AC-W13 | T-W04 | Suites con `node --test` + `mock.module` (patrón `tests/vinyls/`): seed idempotente con 0 escrituras en la 2ª pasada, validación de slug sin escrituras, rename `cat_juegos` → `cat_games` migrando ítems, CRUD con defectos de DB-W01, importación inversa (6 creados / 0 en la 2ª) y promoción idempotente en las 3 bibliotecas con los campos exactos de ALG-W03 | done (helpers con doble Firestore en memoria + `mock.module` de `js/firebase.js`; 10 tests: AC-W01 seed 10 categorías es con 0 escrituras en 2ª pasada, AC-W02 slug válido/inválido sin escrituras, AC-W03 rename con 3 ítems migrados y no-op en 2ª pasada, AC-W04 CRUD + defectos DB-W01, AC-W07/W08 importación 6/0 y 6 saltados, AC-W08 promoción vinilo con campos exactos de ALG-W03, AC-W09 no-op 2ª marca con `backlog`/`to_read`, AC-W13 3 bibliotecas + rutas owner-scope + `SESSION_EXPIRED`; suite glob `tests/wishlist/` 20/20 en verde; `node --check` OK; UTF-8 sin BOM; review APPROVED) |
| T-W13 | qa-engineer | `tests/wishlist/wishlistState.test.mjs` | AC-W05, AC-W10, AC-W11, AC-W15 | T-W01 | Suite del módulo puro: normalización de docs parciales sin `NaN`, filtros combinables, orden con nulos al final, stats «3 pendientes · 30,00 € pendientes · 1 comprados · 5,00 € en total» y snapshot de impresión con `cat_other` al final; los fallos de aquí vuelven a T-W01 → T-W07 | done (10/10 en verde sin red: AC-W05 normalización parcial sin undefined/NaN con defectos EUR/`cat_other`/`normal`/`pending` y precios con coma ⇒ null, AC-W10 filtros AND combinables, `price:null` al final y collación es-ES, AC-W11 stats literales exactas con U+00A0 y U+00B7, AC-W15 snapshot con `cat_other` al final y sin secciones vacías; `node --check` OK; UTF-8 sin BOM; review APPROVED) |
| T-W14 | qa-engineer | `tests/wishlist/wishlistSearch.test.mjs` | AC-W06, REQ-W11, Q-W01 | T-W05 | Suite del adaptador con `mock.module` de los 3 clientes: `< 2` caracteres sin red, agregación paralela, degradación cuando una biblioteca rechaza y mapeo de sugerencias con `catalogUrl` | done (6/6 en verde; glob `tests/wishlist/` 33/33; review APPROVED con LOW/INFO no bloqueantes) |
| T-W15 | qa-engineer | `tests/wishlist/ac-w14-nav-wishlist.test.mjs` | AC-W14, REQ-D2 (MOD), REQ-D3 (MOD) | T-W08 | Suite de navegación (patrón `ac-v24-nav-vinyls.test.mjs`): `#nav-wishlist` presente con «Lista de deseos», sección excluyente, `#app-empty` oculto y sin imports rotos | done (7/7 en verde; glob `tests/wishlist/` 33/33; review APPROVED) |
| T-W16 | code-reviewer | `openspec/changes/wishlist/` | — | T-W01…T-W15 | Auditoría final del cambio sobre los 3 ficheros (`proposal.md`, `specs-delta.md`, `tasks.md`): ambigüedad, IDs huérfanos, criterios no testables y coherencia propuesta↔specs↔tareas; veredicto de cierre en `tasks.md` (sin crear issues ni código de aplicación) | done (auditoría final 01/12/2026: APPROVED WITH FIXES, 0 MAJOR, 5 MINOR resueltos en la misma ronda - fase actual del Estado, recuento real 29 índices en T-W11 de ambas tablas, ALG-W06 armonizado con D-W02, titleNormalized añadido al contrato 4.1, NFR-W01 con tarea propietaria; cobertura AC-W01..AC-W15 verificada contra tests/wishlist/ 44/44; reglas owner-only sin isValid* y legado /wishlist/{itemId} intacto; 29 índices con 0 multi-CONTAINS y los 4 de DB-W02 intactos; waifers vigentes: verificación byte de BOM sin shell y diff de auditoría limitado) |

## Reglas de ejecución

- **Un escritor por fichero**: `wishlistState.js` → `dev-backend` (T-W01,
  T-W07); `wishlistRepository.js` → `dev-backend` (T-W02, T-W04);
  `wishlistView.js` → `dev-frontend` (T-W08, T-W09); `index.html`/`js/app.js`
  → solo T-W03; `css/wishlist.css` → solo T-W06; `firestore.rules` → solo
  T-W10; `firestore.indexes.json` → solo T-W11.
- **Paralelizable tras T-W03**: T-W05, T-W06 y T-W10 no comparten ficheros entre
  sí ni con las tareas encadenadas; T-W04 espera a T-W02 (mismo fichero,
  cadena del repositorio) y T-W11 espera a T-W10 (reglas primero, índices
  después).
- **Tests**: ejecutar siempre con
  `node --test --experimental-test-module-mocks "tests/wishlist/*.test.mjs"`
  (glob, por la incompatibilidad Windows/Node 24 de la forma de directorio).
- **Publicación de reglas e índices**: manual en Firebase console tras T-W10 y
  T-W11 (REQ-F2 MODIFIED); sin publicar ⇒ permisos denegados en producción.
- Fallo de revisión o de test ⇒ vuelta al owner de la tarea con IDs de
  hallazgo; máximo 2 rondas antes de escalar.

## Estado

- **T-W11, T-W12 y T-W13 `done`** (2026-11-30): revisión `code-reviewer`
  APPROVED (INFO no bloqueantes: el doble de Firestore ignora `orderBy`, los
  índices de DB-W02 no son testeables en local —Q-W02—). Suites
  `tests/wishlist/` 20/20 en verde. Issues #209, #210 y #211 cerradas;
  sin dependientes liberados (T-W09 depende de T-W04/T-W06/T-W08, ya
  cerradas; T-W16 espera al resto del delta).
- **T-W04, T-W05 y T-W10 `done`** (2026-11-30): revisión `code-reviewer`
  aprobada (T-W04: 1 ronda, 1 MINOR DB-W01 corregido —importados con título en
  blanco saltados sin placeholder—; T-W05/T-W10 sin hallazgos). Issues #205,
  #202 y #204 cerradas; liberados T-W08, T-W11, T-W12 y T-W14 (`ready`).
- **Fase actual**: implementación completa (T-W01..T-W15 `done`, issues
  #199-#213 cerradas). Solo queda la auditoría final T-W16 (sin issue).
- **Puerta humana**: `specs-delta.md` requiere aprobación del usuario antes de
  ejecutar T-W01…T-W15.
- **Veredicto de auditoría** (T-W16, `code-reviewer`, 2026-11-30):
  **APPROVED WITH FIXES** → 5 hallazgos resueltos en la misma ronda
  (2 MAJOR: `API-DR01` → `API-G01` en Q-W01 y regla de paralelización de
  T-W04/T-W11 corregida en `tasks.md`; 3 MINOR: firma real
  `searchGames(query, page = DEFAULT_PAGE)` citada, `dir` por defecto de
  `sortWishlistItems` definido (`desc` salvo `title`), upsert de
  `nameEs`/`color`/`icon` para categorías `isSystem:false` y aclaración de que
  los filtros `priority`/`query` se aplican en cliente respecto al índice 4 de
  DB-W02). Verificación repositorio conforme: `firestore.rules:273-275`
  (legado intacto, helper exacta, sin `isValid*`), campos de promoción reales
  (`vinylsState.js:41`, `vinylsRepository.js:1136-1138`,
  `gamesRepository.js:1077-1078/1151`, `booksRepository.js:822-823/920`) e IDs
  base `REQ-D2/D3/F2` en `specs/00-overview.md`. No verificado por el auditor
   por shell denegado: BOM/UTF-8 (los ficheros se crearon con escritor UTF-8 sin
   BOM).
- **T-W09 `done`** (2026-12-01): cierre de la vista en `js/wishlist/wishlistView.js`
  (issue #208 cerrada). 2 rondas de fixes de `code-reviewer` (afterprint con
  unmount intacto, guards `viewToken`, llamadas redundantes, `pattern` de
  `index.html` alineado a 3/6 hex, guard anti doble clic, `generatedAt`
  estable). qa: nuevo `tests/wishlist/t-w09-wishlist-view.test.mjs` 11/11 y
  glob `tests/wishlist/` 44/44 en verde; AC-W01/W03/W08/W09/W12 PASS;
  re-review APPROVED. Queda solo la auditoría final T-W16 (sin issue propia).
- **Auditoría final T-W16 cerrada** (2026-12-01): **APPROVED WITH FIXES**,
  los 5 MINOR de documentación resueltos en la misma ronda; delta wishlist
  completo (T-W01..T-W15 `done`, issues #199-#213 cerradas, despliegue de
  reglas e índices verificado por el usuario con
  `--project personal-tracker-e0783`).
