# Tasks: fix-experiences-vinyls-artists

- **Idioma**: es-ES (UTF-8 sin BOM, identificadores en inglés).
- **Regla obligatoria**: NO releer `experiencesRepository.js`,
  `experiencesState.js` ni `experiencesApiClient.js` (investigación completa).
- **Estado inicial**: todas `TODO`; se actualizan a `DONE` al cerrar cada tarea.

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea | Estado |
| --- | --- | --- | --- | --- | --- | --- |
| T-EFX-01 | developer-api | `js/experiences/experiencesApiClient.js` | REQ-EFX-01, D-EFX-01, ALG-EFX-01, AC-EFX-01, AC-EFX-02, AC-EFX-03 | — | Eliminar el `catch { return []; }` de `searchArtists()` (:318-332) y devolver `ArtistSearchResult` discriminado (`ok`/`error`) con los códigos `NOT_CONFIGURED`/`NETWORK`/`HTTP_*`/`PARSE` y mensaje es-ES accionable; validar query < 2 → `{ ok: true, artists: [] }` (vacío real). Un solo fichero; no tocar repository/state. | DONE |
| T-EFX-02 | developer-view | `js/experiences/experiencesView.js` | REQ-EFX-02, REQ-EFX-03, REQ-EFX-04, UI-EFX-01, UI-EFX-02, ALG-EFX-02, ALG-EFX-03, AC-EFX-04..09, AC-EFX-12, NFR-EFX-01, NFR-EFX-02 | T-EFX-01 | Adaptar la vista al nuevo contrato: `runArtistSearch()` (:3071) con máquina de estados `loading/empty/error/results` + `try/catch/finally` y `finally { setLoading(false) }` incondicional; `scheduleArtistSearch()` (:3060) con guarda perezosa de `debouncedArtistSearch` (sin no-op silencioso); migración de `bootstrap()` (:1178-1181) con log + superficie propia `UI-EFX-02` (`#experiences-migration-notice`, `role="alert"`, `MESSAGES.migrationFailed`, no bloqueante y descartable); botón Reintentar que reusa la última query. Un solo fichero. | DONE |
| T-EFX-03 | developer-api (audit) | `js/vinyls/vinylsApiClient.js` | REQ-EFX-06, SEC-EFX-02, AC-EFX-11, NFR-EFX-03 | T-EFX-01 | SOLO-EVALUACIÓN (por defecto SIN CAMBIO): confirmar que `isDiscogsConfigured()`/`discogsBaseUrl()` (:82-90, `getProxyUrl()`/`PROXY_URL` :74-76) siguen exportados y sin cambios de contrato; doc-comment solo si T-EFX-01 introduce un uso nuevo digno de nota. Verificar con grep que `searchVinyls`/`fetchDiscogsRelease` no cambian de consumidores (cero regresiones vinyls). | DONE |
| T-EFX-04 | qa | `tests/experiences/` (nuevo) | AC-EFX-01..09, AC-EFX-12, REQ-EFX-01..04 | T-EFX-02 | QA de búsqueda de artistas y migración: (1) éxito → `ok:true` + lista renderizada; (2) vacío real → `MESSAGES.artistEmpty`, sin banner de error; (3) error de proxy (500/timeout → `NETWORK`) → `phase:"error"` visible con Reintentar, nunca "sin resultados"; (4) no-bloqueo → tras cualquier resolución el input/botón reactivan exactamente una vez vía `finally`; (5) guarda de debounce → `scheduleArtistSearch` funciona con `debouncedArtistSearch === null` y deduplica llamadas en ventana; (6) rechazo de migración de `bootstrap()` → `#experiences-migration-notice` visible (`role="alert"`, `MESSAGES.migrationFailed`), pestaña operable y aviso descartable sin reaparecer en la sesión; (7) ruta defensiva → si `searchArtists` lanza pese al contrato, la UI cae en `phase:"error"` sin excepción sin capturar. Mock del proxy Discogs (sin red real). | DONE |
| T-EFX-05 | code-reviewer | `openspec/changes/fix-experiences-vinyls-artists/*`, diffs T-EFX-01..04 | REQ-EFX-01..06, AC-EFX-01..12, UI-EFX-01..02, SEC-EFX-01..02, NFR-EFX-01..03 | T-EFX-04 | Auditoría única y final limitada a defectos **CRITICAL/MAJOR**: ambigüedad de requisitos, criterios no testables, violación del alcance (creación de listado de vinilos en experiences, toques a repository/state, cambios funcionales en vinylsApiClient) y fuga del `catch { return [] }` silencioso. Sin issues nuevos. | DONE |

## Notas de ejecución

- **Verificaciones de solo lectura** (sin tarea propia, ya ejecutadas en la
  fase de spec): `firestore.rules:394-396` owner-only para
  `experiences` y `:408-410` para `experience_categories` (SEC-EFX-01,
  AC-EFX-10); `index.html:9` CSP con `connect-src https://*.workers.dev` e
  `img-src https:` (SEC-EFX-02). Ninguna de las dos se modifica.
- **Orden**: T-EFX-01 → T-EFX-02 → T-EFX-03 (puede ir en paralelo con T-EFX-02)
  → T-EFX-04 → T-EFX-05.
- Cada tarea cierra actualizando su `Estado` a `DONE` y citando los `AC-EFX*`
  cubiertos en la descripción del commit.
