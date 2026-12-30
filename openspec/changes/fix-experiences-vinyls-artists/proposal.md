# Proposal: fix-experiences-vinyls-artists

- **Fecha**: 2026-12-30
- **Estado**: DRAFT (solo especificación; sin cambios de código de aplicación)
- **Idioma**: es-ES (UTF-8 sin BOM, identificadores en inglés)

## Why (Por qué)

La búsqueda de artistas en la pestaña **Experiences** falla de forma silenciosa
y acopla dos secciones sin necesidad:

1. **Error silenciado en el cliente** (`experiencesApiClient.js:318-332`):
   `searchArtists()` envuelve su petición Discogs/proxy en un
   `catch { return []; }` que convierte fallos de red, del Worker proxy
   (`https://*.workers.dev`) o de Discogs en "cero resultados". El usuario ve
   el estado de vacío (`MESSAGES.artistEmpty`) creyendo que el artista no
   existe, cuando en realidad la búsqueda nunca llegó a ejecutarse
   correctamente.
2. **Vista sin estados explícitos** (`experiencesView.js:3071` `runArtistSearch`
   y `:3060` `scheduleArtistSearch`): no hay `try/catch/finally`, no hay estado
   de carga ni banner de error visible; y si `debouncedArtistSearch` es `null`
   el debounce simplemente no se programa (no-op silencioso).
3. **Migración silenciosa en `bootstrap()`** (`experiencesView.js:1178-1181`):
   los errores de migración se tragan sin registro ni señal al usuario.
4. **Acoplamiento vinilos↔experiences limitado al cliente Discogs**: la única
   dependencia de `js/experiences/` hacia `js/vinyls/vinylsApiClient.js` es la
   reimportación de `isDiscogsConfigured()` y `discogsBaseUrl()`
   (`API-PX11`). **Experiences NO tiene listado de vinilos propio**; el
   catálogo de vinilos vive exclusivamente en `js/vinyls/` y esta change no
   crea ninguno. El acoplamiento se documenta y se respeta (reuso del cliente
   Discogs compartido), no se elimina.

## Scope (Alcance)

**Dentro del alcance:**

- Propagar un resultado discriminado (`{ ok: true, artists }` /
  `{ ok: false, error }`) desde `searchArtists()` eliminando el
  `catch { return [] }` silencioso.
- Estados explícitos de **carga / vacío / error visible** en
  `runArtistSearch()` con `try/catch/finally`.
- Guarda segura e inicialización garantizada de `debouncedArtistSearch` en
  `scheduleArtistSearch()`.
- Surface de error visible (no bloqueante) para la migración de
  `bootstrap()` en lugar del silencio actual.
- Verificación (solo lectura, sin cambios de reglas) de que `firestore.rules`
  mantiene el gate owner-only para `experiences` y
  `experience_categories`, y de que `index.html:9` CSP ya cubre
  `connect-src https://*.workers.dev` e `img-src https:`.

**Fuera del alcance (NO hacer):**

- ❌ No crear ni modificar ningún listado/catálogo de vinilos en
  `js/experiences/` (no existe y no se crea).
- ❌ No tocar `experiencesRepository.js`, `experiencesState.js` (regla
  obligatoria: investigación ya completa).
- ❌ No cambiar el fallback Discogs→MusicBrainz de `searchVinyls()` ni el
  contrato de `vinylsApiClient.js` (solo ajuste menor si hiciera falta
  documentación de export reutilizada; se evalúa en T-EFX-03).
- ❌ No publicar reglas de Firestore ni tocar `index.html` (CSP ya correcto).
- ❌ No crear issues ni escribir código de aplicación en esta fase (solo specs).

## Impact (Ficheros afectados)

| Fichero | Cambio | Riesgo |
| --- | --- | --- |
| `js/experiences/experiencesApiClient.js` | MODIFIED: eliminar `catch { return [] }` en `searchArtists()` (:318-332); retorno discriminado `ArtistSearchResult` | Medio: consumidores de `searchArtists()` deben adaptarse al nuevo contrato |
| `js/experiences/experiencesView.js` | MODIFIED: `runArtistSearch()` (:3071) con `try/catch/finally` + estados load/empty/error; `scheduleArtistSearch()` (:3060) con guarda de `debouncedArtistSearch`; `bootstrap()` (:1178-1181) surface de error de migración | Medio: solo capa vista; el estado (`experiencesState.js`) queda intacto |
| `js/vinyls/vinylsApiClient.js` | EVALUADO, probablemente SIN CAMBIO: `isDiscogsConfigured()` / `discogsBaseUrl()` ya exportados (:82-90); solo doc-comment si se reutiliza desde experiences | Bajo: exportes ya públicos, API-PX11 estable |
| `tests/experiences/` (nuevo) | ADDED: QA de búsqueda de artistas (éxito, vacío, error de proxy, no-bloqueo) | Bajo |
| `firestore.rules` | VERIFICADO (sin cambio): `:394-396` owner-only | Ninguno |
| `index.html` | VERIFICADO (sin cambio): CSP `:9` ya incluye proxy | Ninguno |

## Success Criteria (Criterios de éxito)

> **Nota de trazabilidad**: los criterios de éxito de alto nivel de este
> proposal usan el prefijo `SC-EFX-*` y resumen (no duplican) los criterios
> BDD `AC-EFX-*` definidos en `specs-delta.md`. Ante cualquier discrepancia,
> manda `specs-delta.md`.

- `SC-EFX-01`: un fallo de proxy Discogs / red durante `searchArtists()` ya
  **nunca** se presenta al usuario como "sin resultados"; se muestra un error
  visible con causa tipada (`NOT_CONFIGURED`, `NETWORK`, `HTTP_*`, `PARSE`).
- `SC-EFX-02`: durante la búsqueda el input/botón entra en estado de carga
  visible y **siempre** se libera en `finally` (nunca queda bloqueado).
- `SC-EFX-03`: búsqueda sin resultados reales sigue mostrando el estado vacío
  existente (`MESSAGES.artistEmpty`), diferenciado del error.
- `SC-EFX-04`: `scheduleArtistSearch()` funciona aunque el módulo se inicialice
  en cualquier orden (guarda/inicialización perezosa de `debouncedArtistSearch`),
  sin no-ops silenciosos.
- `SC-EFX-05`: la migración de `bootstrap()` registra/surfacea su fallo sin
  bloquear el arranque.
- `SC-EFX-06`: `firestore.rules` verificado sin modificación: owner-only en
  `/experiences/{itemId}` y `/experience_categories/{categoryId}` (SEC-EFX-01).
- `SC-EFX-07`: `tests/experiences/` cubre éxito, vacío, error de proxy,
  no-bloqueo del UI y rechazo de la migración de `bootstrap()`.
- `SC-EFX-08`: cero referencias nuevas a catálogos de vinilos dentro de
  `js/experiences/` (grep: solo import de `isDiscogsConfigured`/
  `discogsBaseUrl` desde `vinylsApiClient.js`).

## Risks (Riesgos y mitigaciones)

| Riesgo | Prob. | Impacto | Mitigación |
| --- | --- | --- | --- |
| Otros consumidores de `searchArtists()` esperan `Artist[]` plano | Media | Alto | Grep previo en T-EFX-01 + contrato ADDED explícito; la vista es el único consumidor confirmado |
| Timeout del Worker proxy (10 s) degrada UX | Media | Medio | `finally` + mensaje accionable ("reintentar"); sin reintento automático en v1 |
| Cambiar el orden de inicialización de la vista rompe el debounce | Baja | Medio | Guarda perezosa + test de no-bloqueo (AC-EFX-04) |
| Regresión en vinilos si se toca `vinylsApiClient.js` | Baja | Alto | T-EFX-03 es solo-evaluación; por defecto sin cambios |
| Publicación manual de reglas (patrón T-V14) | N/A | N/A | Verificación de solo lectura; no se publica nada |
