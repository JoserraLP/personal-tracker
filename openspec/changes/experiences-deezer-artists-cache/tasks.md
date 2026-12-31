# Tasks: experiences-deezer-artists-cache

- **Change ID**: `experiences-deezer-artists-cache`
- **Idioma**: es-ES (UTF-8 sin BOM; identificadores en inglés)
- Convención: **todos los cambios de un fichero van en una única tarea**. Tests en `tests/experiences/` estilo `*.test.mjs`, ejecución `node --test --experimental-test-module-mocks`, `fetch` stub sin red real.

| ID | Fichero(s) | Tarea (todos los cambios del fichero) | Refs specs | Depende de |
| --- | --- | --- | --- | --- |
| T1 | `firestore.rules` | Añadir regla `owner-only` para `recent_artists`: read/update/delete con `isOwner()`; create/update validando `ownerId == auth.uid`, `artistId == docId`, `name` no vacío, `normalizedName` string, `usedAt` timestamp. | SEC-CACHE-01, DB-CACHE-01, AC-SEC-01-a..c | — |
| T2 | `experiencesApiClient.js` | Cliente del proxy Deezer: URL `{PROXY_URL}/deezer/search/artist` como única ruta (sin `api.deezer.com` ejecutable, solo comentario de alternativa futura); normalización a contrato discriminado `ArtistSearchResult` (`ok`/`kind`); mapeo 429→`rate_limited` con `Retry-After`→ms, 5xx→`http_error`, red/abort→`not_available`/`aborted`, payload no-array→`invalid_payload`; descarte de elementos sin `id`/`name`; cada `NormalizedArtist` incluye `normalizedName` calculado con la función compartida `normalizeName` (definida en T4); `console.warn` en errores (sin silencios); sin reintento automático (propaga `retryAfterMs`). | REQ-PROV-01..03, API-PROV-01, AC-PROV-01-a/b, AC-PROV-02-a..d, AC-PROV-03-a | T4 (módulo compartido `normalizeName`) |
| T3 | `experiencesRepository.js` | CRUD de cache `recent_artists`: `getRecentArtists(uid, limit=10)` con `where ownerId` + `orderBy usedAt desc`; `upsertRecentArtist(uid, artist, now)` con `set merge` sobre doc `artistId` refrescando `usedAt`/identidad; `deleteRecentArtist(uid, artistId)`; todos los métodos con filtro `ownerId`. | DB-CACHE-01, REQ-REPO-01, AC-REPO-01-a..c | T1 (reglas), T2 (tipo `NormalizedArtist`) |
| T4 | `experiencesState.js` | `normalizeName` (trim, NFD sin diacríticos, lowercase, colapso de espacios internos a uno); `matchVinylsByArtistName` puro en tiempo de lectura comparando `normalizedName`; sin escritura de `artistId` en vinilos ni migración/backfill (fuera de alcance); vinilos sin artista válido se omiten sin error. | ALG-NORM-01, REQ-MATCH-01, AC-NORM-01-a/b, AC-MATCH-01-a..e | — |
| T5 | `experiencesView.js` | Autocompletado: opciones de cache (`normalizedName.includes(q-normalizado)`) inmediatas + fusión remota con `ALG-DEDUP-01` (dedup por `artistId`, cache-first); `upsertRecentArtist` al seleccionar; estados `AutocompleteState` con aviso de proveedor no disponible y de `rate_limited` con bloqueo ~`retryAfterMs`; perfil de artista (imagen/placeholder, vinilos, experiencias) sin duplicados. | REQ-UI-01..03, ALG-DEDUP-01, UI-AUTOCOMPLETE, AC-UI-01-a..c, AC-UI-02-a, AC-UI-03-a/b | T2, T3, T4 |
| T6 | `vinylsView.js` | Deduplicación de artistas y render del perfil de artista desde el estado compartido (`experiencesState`): mismos datos que `experiencesView`, sin doble render ni vinilos duplicados; imagen con fallback/placeholder. | REQ-UI-03, AC-UI-03-a/c | T4, T5 |
| T7 | `app.js` | Orquestación: init del repositorio de cache, flujo autocompletado, construcción del perfil de artista, propagación del estado de error del proveedor a la UI (sin `catch` silenciosos ni promesas sin manejar); degradación a cache-only si el Worker no está desplegado con aviso visible. | REQ-APP-01, AC-APP-01-a | T2, T3, T5 |
| T8 | `index.html` | **Solo verificación** de CSP: confirmar que `connect-src` permite `*.workers.dev` / dominio de `{PROXY_URL}`. Sin edición de código; registrar hallazgo si falta. | REQ-CSP-01, AC-CSP-01-a | — |
| T9 | `tests/experiences/*.test.mjs` | Tests de cliente: stub de `fetch` (módulo mock; falla si se llama con URL no stubbed) para 200 válido (descarte de elementos inválidos), 429 con `Retry-After`, 503, red, payload inválido; verificación de que la URL usada es la del proxy. | REQ-PROV-01..03, AC-PROV-01-a/b, AC-PROV-02-a..d, AC-TEST-01-a | T2 |
| T10 | `tests/experiences/*.test.mjs` | Tests de repositorio y reglas: CRUD `recent_artists` (get ordenado/limitado, upsert merge actualizando `usedAt` sin duplicar doc, delete), y simulación de reglas owner-only (permitido al owner; denegado a otro uid; denegado si `artistId` ≠ docId). | REQ-REPO-01, SEC-CACHE-01, AC-REPO-01-a..c, AC-SEC-01-a..c | T1, T3 |
| T11 | `tests/experiences/*.test.mjs` | Tests de estado: `normalizeName` (acentos, espacios, homónimos parciales), `matchVinylsByArtistName` (empareja acentos/espacios, no empareja `"man eskin"` vs `"maneskin"`, omite vinilos sin artista, símbolos como `AC/DC`), ausencia de escritura/migración de `artistId`. | ALG-NORM-01, REQ-MATCH-01, AC-NORM-01-a/b, AC-MATCH-01-a..e | T4 |
| T12 | `tests/experiences/*.test.mjs` | Tests de fusión y UI: `mergeArtists` (dedup por `artistId`, cache-first, límite), autocompletado cache-only ante proveedor caído con aviso y `console.warn`, bloqueo por `rate_limited` con `retryAfterMs`, `upsertRecentArtist` al seleccionar, perfil sin duplicados, 0 `unhandledrejection` en modo cache-only. | ALG-DEDUP-01, REQ-UI-01..03, REQ-APP-01, AC-DEDUP-01-a/b, AC-UI-01-a..c, AC-UI-02-a, AC-UI-03-a/b/c, AC-APP-01-a, AC-TEST-01-a | T5, T6, T7 |
| T13 | (externo, fuera del repo) | **Tarea externa pendiente**: deploy del Proxy Worker con ruta `/deezer/search/artist` y `{PROXY_URL}` accesible. Sin ella, la app corre en modo cache-only (comportamiento especificado). | Riesgo R1 (proposal.md), AC-APP-01-a | — |
| T-final | (auditoría) | Registrar la **auditoría única** de `code-reviewer` limitada a defectos bloqueantes (`CRITICAL`/`MAJOR`) sobre este change; resultado y hallazgos: **7 hallazgos (3 `CRITICAL`, 4 `MAJOR`) — todos corregidos en `proposal.md` / `specs-delta.md` / `tasks.md` en la misma sesión**. Detalle: (1) colección plana `recent_artists/{artistId}` con `ownerId` como campo y campo `artistKey` eliminado (resuelve contradicción proposal/specs); (2) regla `update` solo por la rama validada (el OR del primer `allow` anulaba `AC-SEC-01-c`); (3) `CachedArtist` con `usedAt` declarado y ejemplos de dedup por `artistId`; (4) `AC-MATCH-01-e` invertido: `"ac/dc"` no empareja con `"acdc"` ni con `"ac dc"`; (5) `AC-UI-01-a` con q=`"emi"` (substring real de `"eminem"`); (6) `Experience.vinylId` nombrado como vínculo Experience<->Vinil; (7) dependencia T2→T4 (`normalizeName` compartido) declarada. | — | T1..T13 |

## Orden de ejecución sugerido

`T8` (verificación) ∥ `T1` → `T2` → `T3` ∥ `T4` → `T5` → `T6` → `T7` → `T9` → `T10` → `T11` → `T12` → `T13` (externo) → `T-final` (auditoría única).

## Estado

- Delta completado (31/12/2026): T1..T12 y T-final `done`; T13 (externo,
  deploy del Proxy Worker) pendiente por diseño — la app corre en cache-only
  (AC-APP-01-a) hasta el despliegue.
- Ejecución real (respetando la dependencia T2→T4): T8 verificada (CSP PASS,
  sin edición de código) ∥ T1 ∥ T4 → T2 → T3 → T5 (en 3 sesiones por
  presupuesto de pasos: T5a autocompletado, T5b perfil) → T6 → T7 → T9 ∥
  T10 ∥ T11 → T12 → batería completa → T-final.
- QA: suites de `tests/experiences/` 143/143 en verde; batería completa del
  repo 852/852 (incluido el baseline de rutas de `tests/quotes/`
  actualizado 31→32 por el match nuevo `recent_artists`); sin red real en
  tests (stub de fetch estricto).
- Auditoría única T-final (code-reviewer): APPROVED tras 1 ronda de fixes
  con 2 CRITICAL + 1 MAJOR corregidos: (1) guard de `update` en
  `firestore.rules` (`resource.data.ownerId == request.auth.uid`) que impide
  la toma de control de docs `recent_artists` entre propietarios con el
  mismo `artistId`; (2) índice compuesto `recent_artists` (ownerId ASC +
  usedAt DESC) en `firestore.indexes.json` según DB-CACHE-01; (3) perfil de
  `vinylsView.js` vía proveedor inyectado (`setVinylsArtistProfileDataProvider`,
  registrado desde `app.js`) en lugar de import directo del repositorio de
  experiences (patrón REQ-APP-01). Waiver: redacción de `proposal.md:67`
  (R2) aplazada por restricción de permisos del entorno (solo `tasks.md`
  editable), patrón T-E21.
- Waivers vigentes: dry-run de reglas sin proyecto activo (patrón T-G14);
  sin CSS nuevo para los diálogos de perfil (fuera del alcance del delta);
  `index.html` intacto (T8: `connect-src` ya permite `*.workers.dev`).
- Mapa de issues (`[DZ-*]`): T1=#372, T2=#377, T3=#373, T4=#379, T5=#376,
  T6=#374, T7=#380, T8=#375, T9=#378, T10=#382, T11=#384, T12=#381,
  T13=#385, T-final=#383. Cerradas #372-#384 al commit; #385 abierta por
  diseño.
