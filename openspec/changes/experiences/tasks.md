# tasks — Cambio «experiences» (Experiencias, Viajes y Conciertos)

Micro-tareas atómicas de 1–2 ficheros, un solo escritor por fichero. Las
cadenas (`T-E01 → T-E14`, `T-E04 → T-E05 → T-E15`, `T-E08 → T-E09 → T-E10`)
serializan los ficheros multi-tarea (`experiencesState.js`,
`experiencesRepository.js`, `experiencesView.js`). Nada se construye antes de
aprobar el spec (puerta humana).

## Tareas

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea | Estado |
|---|---|---|---|---|---|---|
| T-E01 | dev-backend | `js/experiences/experiencesState.js` | REQ-E09, REQ-E12, ALG-E01, ALG-E05, ALG-E06, ALG-E07, ALG-E08, ALG-E09, DB-E03, D-E09 | — | Módulo puro: `normalizeExperience`/`normalizeExperienceCategory` con todos los defectos de ALG-E01 (nunca `undefined`/`NaN`, fechas y `daysCount` inclusive, `end < start` ⇒ null), `computeDaysCount`, `isValidCategorySlug` (`^cat_[a-z0-9_]+$`), `filterExperiences` (estado/categoría/`ticketStatus`/query NFD sin tildes sobre título+ciudad+país+artistas+recinto+compañeros+notas), `sortExperiences` (4 claves, nulos al final, `Intl.Collator("es-ES")`, defecto `recent`/`desc`), `computeExperienceStats` (viajes + conciertos de ALG-E06), `getVisitedCountryCodes`, `deriveCountrySummaries`, `computeRoulettePool` y `pickRandomExperience(random inyectable)`; exportaciones exactas del contrato 4.2 | done (code-reviewer APPROVED; qa: 11/11 exports, fechas inclusive, `end < start` ⇒ null, ruleta con `random` 0/0.999, UTF-8 sin BOM; import cruzado de `WORLD_COUNTRY_COUNT` con T-E02) |
| T-E02 | dev-backend | `js/experiences/worldCountriesData.js` | REQ-E06, D-E04, ALG-E08 | — | Datos puros sin red según el contrato 4.5 de `specs-delta.md`: `WORLD_COUNTRIES` (~249 entradas ISO 3166-1 alpha-2 con `code` mayúsculas, `nameEs` en español con tildes correctas y `flagUrl` flagcdn), `WORLD_COUNTRY_COUNT`, `WORLD_MAP_PATHS` (paths SVG simplificados por código ISO-2), `getCountry` y `flagUrl`; sin dependencias ni build step, UTF-8 sin BOM con tildes correctas | done (249 entradas ISO-2, paths SVG simplificados equirectangulares 1000×500 con fallback para microterritorios; qa: BOM/tildes PASS, `node --check` OK) |
| T-E03 | dev-frontend | `index.html`, `js/app.js` | REQ-E09, REQ-D2 (MOD), REQ-D3 (MOD), UI-E01, UI-E02, UI-E06, AC-E13 | — | Botón `#nav-experiences` «Experiencias» en `#app-nav` (patrón `nav-wishlist`: `type="button"`, `aria-expanded`, `aria-controls`), botón `#experiences-roulette-open` «Modo Ruleta» en `.app-topbar__actions`, esqueleto completo de `#experiences-section` con pestañas Lista/Mapa y Países, todos los IDs de UI-E01, los 4 `<dialog>` y el `<link>` a `css/experiences.css`; en `js/app.js`, alternancia excluyente con las 6 secciones previas, ocultar/mostrar `#app-empty` y visibilidad del botón de ruleta según sección activa | done (16 IDs de UI-E01, 4 `<dialog>`, pestañas Lista/«Mapa y Países»; `js/app.js` con patrón wishlist: import dinámico con `catch` silencioso; qa: 0 IDs duplicados, `<meta charset>` primera etiqueta; waiver: `css/experiences.css` y `experiencesView.js` llegan con T-E07/T-E08) |
| T-E04 | dev-backend | `js/experiences/experiencesRepository.js` | REQ-E01, REQ-E10, DB-E01, SEC-E03, ALG-E04, D-E01, D-E02 | — | Categorías según el contrato 4.3 de `specs-delta.md` (bloque Categorías) y las decisiones D-E01/D-E02: rutas `users/{uid}/experience_categories/{categoryId}` vía `js/firebase.js` con `SESSION_EXPIRED` sin sesión (patrón SEC-V03); `listExperienceCategories`, `seedExperienceCategories` idempotente con la tabla DB-E01 (solo crea las que falten; 2ª pasada ⇒ 0 escrituras; los `name` «Gastronomía» y «Deporte y Espectáculos» con tildes exactas, D-E02), `upsertExperienceCategory` validando slug sin escrituras si falla y rechazando ids de sistema, `renameExperienceCategory` (cualquier categoría) y `deleteExperienceCategory` solo para `isSystem:false` reasignando en `writeBatch` las experiencias a `cat_challenges_other` con recuento `reassigned` | pendiente |
| T-E05 | dev-backend | `js/experiences/experiencesRepository.js` | REQ-E02, REQ-E03, REQ-E04, REQ-E05, DB-E01, DB-E02, DB-E03, ALG-E01, ALG-E05, ALG-E07, ALG-E10, D-E03, D-E05, D-E06, D-E08, D-E09, D-E10, D-E11 | T-E04 | Experiencias según el contrato 4.3 de `specs-delta.md` (bloque Experiencias): `listExperiences` con la estrategia híbrida de ALG-E05 (solo las 3 consultas servidor de DB-E02, resto en cliente), `addExperience`/`updateExperience`/`deleteExperience` con defectos de DB-E01, `modalType` denormalizado desde la categoría, `updatedAt` en cada escritura, validación de `rating` 1-10 y Data URL con límite unificado ≤ 120·1024 bytes (borde incluido, D-E10) con rechazo en español, `migrateLegacyExperiences` idempotente y no destructivo (ALG-E10, D-E11) y `setExperienceStatus` (ALG-E07: transiciones en ambas direcciones incluido el reverso `attended → ticket_bought`, limpieza de `rating` según `isRepeatable` (D-E05), invariante `done ⇒ attended` en conciertos, no-op idempotente) | pendiente |
| T-E06 | dev-frontend | `js/experiences/experiencesApiClient.js` | REQ-E03, REQ-E04, API-E01, API-E02, ALG-E02, ALG-E03, D-E07, Q-E01 | — | Única capa de red nueva, con las firmas exactas del contrato 4.4 de `specs-delta.md`: `searchCities` (Open-Meteo `?name=…&count=6&language=es&format=json`, AbortSignal 8 s, `country_code` a mayúsculas, error tipado `GEOCODING_UNAVAILABLE` ⇒ fallback manual) + `toTravelData`; `searchArtists` vía `discogsBaseUrl()` reimportado de `js/vinyls/vinylsApiClient.js` con `type=artist&q=…`, filtro `type==="artist"`, máx. 8 dedupe por id, degradación a `[]` y `buildManualArtist`; `query < 2` ⇒ `[]` sin red; sin tocar `js/vinyls/*` ni `js/config.js` | pendiente |
| T-E07 | dev-frontend | `css/experiences.css` | REQ-E12, UI-E01, UI-E03, UI-E06, UI-E07, UI-E09, AC-E08, AC-E12 | T-E03 | Estilos de `#experiences-section` (grid de tarjetas, badges de categoría/estado/entrada, pestañas, diálogos, placeholder de foto con `onerror`), mapa SVG (`.is-visited` resaltado, `path` sin resaltar atenuado), atlas de banderas `.flag--unvisited` (`filter: grayscale(100%); opacity: 0.45;`) y `.flag--visited` (`filter: none; opacity: 1;`), ruleta con `.roulette--spinning` (~1.2 s) y bloque `@media (prefers-reduced-motion: reduce)` que anula animaciones | pendiente |
| T-E08 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E02, REQ-E03, REQ-E04, REQ-E05, REQ-E09, UI-E03, UI-E04, UI-E05, ALG-E05, D-E08, AC-E03, AC-E04, AC-E05, AC-E06, AC-E07, AC-E14 | T-E03, T-E05, T-E06 | Orquestador base: montaje/desmontaje con guard `viewToken`, render de tarjetas y filtros combinables (debounce 300 ms) + 4 órdenes, gestión de categorías (UI-E05) y los 3 formularios de `#experience-dialog` por `modalType` con búsqueda de ciudades (fallback manual) y de artistas (chips + manual), validaciones en español, alta/edición/borrado y transiciones de estado contra el repo | pendiente |
| T-E09 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E06, REQ-E07, UI-E06, UI-E07, UI-E08, UI-E10, ALG-E06, ALG-E08, D-E04, AC-E08, AC-E09, AC-E10, AC-E11 | T-E02, T-E08 | Cierre del mapa: pestaña «Mapa y Países», render de `WORLD_MAP_PATHS` con clases de visitado/no visitado, atlas con búsqueda y filtro Todos/Visitados/Pendientes, `#experiences-country-dialog` (bandera a color, recuentos, ciudades, días, gasto y lista clicable que abre la edición) y panel `#experiences-stats` con los dos bloques de UI-E10 en `Intl es-ES` | pendiente |
| T-E10 | dev-frontend | `js/experiences/experiencesView.js` | REQ-E08, UI-E02, UI-E09, ALG-E09, AC-E12 | T-E08 | Modo Ruleta: visibilidad del botón de la barra superior, `#experiences-roulette-dialog` con filtro de categoría y presupuesto máximo, animación ~1.2 s con respeto de `prefers-reduced-motion` (resultado inmediato sin animación), pool de pendientes, resultado con datos clave y botones «Volver a girar», «Ver / Editar» y «Marcar como realizada» (refresca lista/stats/mapa), mensaje en español sin pendientes | pendiente |
| T-E11 | devops | `firestore.rules` | REQ-E10, SEC-E01, SEC-E02, REQ-F2 (MOD), D-E11, AC-E15 | — | **Verifica** que el match preexistente `match /experiences/{itemId}` (`firestore.rules:302`, parámetro `{itemId}` tal cual, esquema legado `title`/`description`/`date`/`done`) queda **intacto** y **añade únicamente** `match /experience_categories/{categoryId}` dentro del match de usuario con la helper existente `allow read, write: if isAllowedUser() && isOwner(userId);` sin funciones `isValid*()` (resultado: 1 match preexistente + 1 match nuevo); todos los demás matches y funciones previos quedan intactos; publicación manual anotada (patrón T-V14) | pendiente |
| T-E12 | devops | `firestore.indexes.json` | REQ-F2 (MOD), DB-E02, Q-E02, AC-E16 | T-E11 | Los 3 índices compuestos de DB-E02 con `collectionGroup:"experiences"` (`status`+`categoryId`, `status`+`startDate DESC`, `categoryId`+`startDate DESC`) añadidos con la estructura existente preservada y sin duplicados; JSON validado con parse; publicación manual anotada (patrón T-V15) | pendiente |
| T-E13 | qa-engineer | `tests/experiences/helpers.mjs` | REQ-E11, Q-E03 | T-E05 | Doble Firestore en memoria + `mock.module` de `js/firebase.js` (patrón `tests/wishlist/helpers.mjs`): store por usuario, `writeBatch`, contadores de escritura para probar idempotencia del seed y helper de sesión ausente ⇒ `SESSION_EXPIRED` | pendiente |
| T-E14 | qa-engineer | `tests/experiences/experiencesState.test.mjs` | REQ-E11, AC-E01, AC-E06, AC-E10, AC-E11, AC-E12, AC-E14 | T-E01 | Suite del módulo puro sin red: normalización parcial sin `undefined`/`NaN` con defectos DB-E01, `computeDaysCount` inclusive y `end < start` ⇒ null, filtros combinables + query NFD, 4 órdenes con nulos al final y collator `es-ES`, stats de viajes (AC-E10) y conciertos con desglose de entradas (AC-E11), `deriveCountrySummaries` (AC-E09 base), pool de ruleta por presupuesto y `pickRandomExperience` con `random` inyectable (AC-E12); los fallos vuelven a T-E01 | pendiente |
| T-E15 | qa-engineer | `tests/experiences/experiencesRepository.test.mjs` | REQ-E11, AC-E01, AC-E02, AC-E07, AC-E15, AC-E19 | T-E05, T-E13 | Suites con `node --test` + `mock.module`: seed idempotente (6 categorías exactas con nombres acentuados, 0 escrituras en 2ª pasada), slug válido/inválido sin escrituras, rechazo de borrado de sistema, borrado de `cat_routes` reasignando 2 experiencias a `cat_challenges_other`, CRUD con defectos DB-E01, validación de `rating`/Data URL con límite ≤ 120·1024 bytes sin escrituras, `setExperienceStatus` (limpieza de `rating` por `isRepeatable`, invariante `done ⇒ attended`, reverso `attended → ticket_bought`, no-op idempotente), `migrateLegacyExperiences` (AC-E19: doc legado sin `status` migrado conservando `done`/`date`/`description`, 2ª ejecución ⇒ `migrated:0`/0 escrituras, y `normalizeExperience` deriva `status` del legado sin migrar) y rutas owner-scope + `SESSION_EXPIRED` | pendiente |
| T-E16 | qa-engineer | `tests/experiences/experiencesApiClient.test.mjs` | REQ-E11, AC-E04, AC-E05, Q-E01, Q-E03 | T-E06 | Suite con `globalThis.fetch` simulado: `searchCities` mapea Open-Meteo con `country_code` a mayúsculas, `query < 2` sin red, rechazo/timeout ⇒ `GEOCODING_UNAVAILABLE` para el fallback manual, `searchArtists` filtra `type==="artist"` y deduplica, degradación a `[]` con proxy caído, `isDiscogsConfigured() === false` ⇒ sin petición y `buildManualArtist` con `source:"manual"` | pendiente |
| T-E17 | qa-engineer | `tests/experiences/ac-e13-nav-experiences.test.mjs` | REQ-E11, AC-E13, REQ-D2 (MOD), REQ-D3 (MOD) | T-E08 | Suite de navegación (patrón `ac-w14-nav-wishlist.test.mjs`): `#nav-experiences` presente con «Experiencias», sección excluyente con las 6 previas, `#app-empty` oculto, botón «Modo Ruleta» presente en el topbar y sin imports rotos | pendiente |
| T-E18 | qa-engineer | `tests/experiences/experiencesAtlas.test.mjs` | REQ-E11, AC-E08, AC-E09, AC-E10, AC-E11 | T-E09 | Suite del atlas y estadísticas sin DOM real de mapa: códigos visitados derivados de viajes `done` (mayúsculas, dedupe), clases de estado coherentes con `WORLD_COUNTRIES`/`WORLD_MAP_PATHS` (todo país del mapa tiene entrada de bandera y viceversa), resumen de país (recuento, ciudades deduplicadas, días y gasto), stats de viajes con % del mundo y país top, stats de conciertos con desglose y artista top | pendiente |
| T-E19 | qa-engineer | `tests/experiences/experiencesView.test.mjs` | REQ-E11, AC-E03, AC-E12, AC-E14 | T-E10 | Suite de la vista con mocks ligeros: dispatch del `#experience-dialog` por `modalType` (3 formularios), filtros combinables aplicados a la lista renderizada, ruleta con pool filtrado por presupuesto, resultado inmediato con `prefers-reduced-motion` simulado y acciones «Ver / Editar»/«Marcar como realizada» invocando el repo con `setExperienceStatus` | pendiente |
| T-E20 | qa-engineer | `tests/experiences/ac-e18-language-encoding.test.mjs` | REQ-E11, AC-E18, NFR-E01 | T-E01…T-E19 | Suite de idioma y codificación (AC-E18/NFR-E01): todos los ficheros nuevos en UTF-8 sin BOM con tildes/enes correctas en toda la UI y documentación («Gastronomía», «Modo Ruleta», «¿Qué hacemos hoy?» y los `name` del seed DB-E01), identificadores, campos y valores internos en inglés (`experiences`, `cat_travel`, `pending_ticket`, `startDate`), `npm test` no se rompe y no se añaden dependencias ni build step | pendiente |
| T-E21 | code-reviewer | `openspec/changes/experiences/` | — | T-E01…T-E20 | Auditoría final del cambio sobre los 3 ficheros (`proposal.md`, `specs-delta.md`, `tasks.md`): ambigüedad, IDs huérfanos, criterios no testables (incl. AC-E16, AC-E17, AC-E18 y NFR-E01) y coherencia propuesta↔specs↔tareas; veredicto de cierre en `tasks.md` (sin crear issues ni código de aplicación) | pendiente |

## Reglas de ejecución

- **Un escritor por fichero**: `experiencesState.js` → `dev-backend` (T-E01,
  tests T-E14); `worldCountriesData.js` → solo T-E02;
  `experiencesRepository.js` → `dev-backend` (T-E04 → T-E05, cadena);
  `experiencesApiClient.js` → solo T-E06; `experiencesView.js` →
  `dev-frontend` (T-E08 → T-E09 → T-E10, cadena); `index.html`/`js/app.js` →
  solo T-E03; `css/experiences.css` → solo T-E07; `firestore.rules` → solo
  T-E11; `firestore.indexes.json` → solo T-E12; cada suite de
  `tests/experiences/` → su única tarea T-E14..T-E20 (`helpers.mjs` →
  solo T-E13).
- **Paralelizable tras T-E03**: T-E01, T-E02, T-E06, T-E07, T-E11 no comparten
  ficheros entre sí ni con las tareas encadenadas; T-E04/T-E05 esperan su
  cadena interna, T-E12 espera a T-E11 (reglas primero, índices después),
  T-E13 espera a T-E05 y las suites T-E14..T-E20 esperan a sus dependencias.
- **Tests**: ejecutar siempre con
  `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`
  (glob, por la incompatibilidad Windows/Node 24 de la forma de directorio).
- **Red**: ninguna suite toca la red real; `fetch` y `js/firebase.js` se
  mockean con `mock.module`/`globalThis.fetch` (Q-E03).
- **Publicación de reglas e índices**: manual en Firebase console tras T-E11 y
  T-E12 (REQ-F2 MODIFIED); sin publicar ⇒ permisos denegados en producción.
- **Idioma y codificación**: la regla NFR-E01 se aplica fila a fila en
  T-E01..T-E19 y se verifica con la suite dedicada T-E20
  (`ac-e18-language-encoding.test.mjs`).
- **Idioma**: UI y documentación en español (`es-ES`, UTF-8 sin BOM, tildes
  correctas); código, IDs y valores internos en inglés (REQ-C3).
- Fallo de revisión o de test ⇒ vuelta al owner de la tarea con IDs de
  hallazgo; máximo 2 rondas antes de escalar.

## Estado

- **Fase actual**: delta redactado y **ronda de fixes aplicada** en
  `proposal.md` (reglas: 1 match preexistente + 1 nuevo; migración legado
  ALG-E10 en §2.1/§6) y en `tasks.md` (citas de contratos 4.3/4.4/4.5 y de
  D-E01/D-E02/D-E05/ALG-E10, `migrateLegacyExperiences` y límite
  ≤ 120·1024 bytes unificado en T-E05, T-E11 reescrita, T-E15 ampliada con
  AC-E19 y el reverso `attended → ticket_bought`, nueva suite T-E20 y
  auditoría renumerada a T-E21). Todas las tareas en `pendiente`.
- **Puerta humana**: `specs-delta.md` requiere aprobación del usuario antes de
  ejecutar T-E01…T-E20; después el `orchestrator` crea las micro-issues y
  asigna owners siguiendo la columna Owner.
- **Auditoría T-E21**: `code-reviewer` revisa este delta una vez (ambigüedad,
  testabilidad de AC-E01..AC-E19, IDs huérfanos y coherencia) antes del
  arranque de implementación; máx. 1 ronda de revisión.
- **Veredicto T-E21 (pre-implementación, ronda de fixes)**: `APPROVED`
  — 0 hallazgos bloqueantes, 4 menores, todos aplicados tras la auditoría sin
  reabrir el delta: REQ-F2 sin huella de «2 matches», wildcard real
  `{itemId}` (`firestore.rules:302`) escrito «tal cual» en proposal §2.1/§3 y
  T-E11, comentario de `rating` aclarado (se fija solo en `done`; heredado en
  `wishlist` si `isRepeatable:true`, D-E05/AC-E06) y regla de suites excluyendo
  `helpers.mjs` (T-E13) de T-E14..T-E20. Próximo paso: puerta humana y
  arranque de T-E01…T-E20.
