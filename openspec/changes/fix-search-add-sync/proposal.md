# Change Proposal: fix-search-add-sync

**Fecha:** 2026-12-30
**Estado:** Draft
**Tipo:** Bugfix / Consistencia (ADDED + MODIFIED)

## 1. Por que (Why)

Al anadir un item desde el catalogo (busqueda, resultados o modal de detalle), las cinco secciones de la aplicacion presentan tres defectos reproducibles:

1. **Estado *busy* sin liberacion determinista.** `handleAddMovie` / `handleAddSeries` (y equivalentes en el resto de vistas) deshabilitan el boton con el texto `"Anadiendo..."` pero no envuelven la operacion en `try/catch/finally`. Si el guardado falla (o lanza de forma inesperada), el boton queda bloqueado para siempre en esa tarjeta.
2. **Divergencia de claves en la fuente de verdad en memoria.** `state.libraryByTmdbId` (movies/series, claves `String(tmdbId)`, ver `moviesView.js:1912` / `seriesView.js:1969`) y `tracked` (games, claves `String(rawgId)`) no se actualizan al completarse el guardado. Los lookups posteriores usan `model.tmdbId` numerico (`moviesView.js:1057, 1166`), por lo que un item recien anadido no se reconoce como `"En biblioteca"` hasta que un nuevo snapshot o una nueva busqueda refrescan el estado.
3. **Alcance parcial de `refreshCatalogAddButtons()`.** En books solo consulta `els.catalogGrid` y en games `els.root`; el modal de detalle y otros contenedores de la seccion no se sincronizan, dejando paridades visibles (`"Anadir"` vs `"En biblioteca"`) entre busqueda y biblioteca.

## 2. Alcance (What)

**In scope** — Solo las cinco vistas de catalogo:

| Fichero | Punto de entrada | Estado en memoria |
|---|---|---|
| `moviesView.js` | `handleAddMovie` | `state.libraryByTmdbId` (claves `String`) |
| `seriesView.js` | `handleAddSeries` | `state.libraryByTmdbId` (claves `String`) |
| `booksView.js` | `handleAddToLibrary` -> `addCatalogItemToLibrary` | `addedItems.push` |
| `gamesView.js` | `handleAddToLibrary` -> `addCatalogGameToLibrary` | `tracked.set(String(rawgId))` |
| `vinylsView.js` | `handleAddToCollection` (tarjeta + detalle) -> `ensureLibrarySnapshot` -> `addFromCatalog` | `addedItems.push` |

**Out of scope:**
- Backend, modelos de persistencia y esquema de datos.
- Reescritura de las funciones de guardado (`addCatalogItemToLibrary`, `addCatalogGameToLibrary`, `addFromCatalog`): solo se ajusta su integracion.
- Cualquier otro flujo (editar, eliminar, exportar).

## 3. Impacto en ficheros

| Fichero | Tipo de cambio | Resumen |
|---|---|---|
| `moviesView.js` | MODIFIED | `try/catch/finally` en `handleAddMovie`; normalizacion `String(...)` y actualizacion atomica de `state.libraryByTmdbId`; alcance de refresh sobre el contenedor completo de la seccion. |
| `seriesView.js` | MODIFIED | Identico a movies, sobre `handleAddSeries` y el flujo de anadido asociado (claves en `seriesView.js:1969`). |
| `booksView.js` | MODIFIED | `try/catch/finally` en `handleAddToLibrary`; refresh sobre contenedor completo (hoy solo `els.catalogGrid`). |
| `gamesView.js` | MODIFIED | `try/catch/finally` en `handleAddToLibrary`; refresh sobre contenedor completo (hoy solo `els.root`); claves `String(rawgId)` garantizadas. |
| `vinylsView.js` | MODIFIED | `try/catch/finally` en `handleAddToCollection` (compartido por tarjeta y detalle); refresh sobre contenedor completo. |
| `tests/` | ADDED | QA de desbloqueo del boton y paridad busqueda/biblioteca en exito y error. |

## 4. Criterios de exito

| ID | Criterio |
|---|---|
| AC-P-SAS-01 | Tras un anadido con exito, el boton vuelve a estado normal o pasa a `"En biblioteca"` en la misma tarjeta de busqueda **y** en el modal de detalle, sin necesidad de nueva busqueda ni snapshot. |
| AC-P-SAS-02 | Tras un fallo de guardado, el boton se rehabilita y sale del texto `"Anadiendo..."` en un bloque `finally`, con feedback de error. |
| AC-P-SAS-03 | `state.libraryByTmdbId` / `tracked` contienen claves `String(...)` y reflejan el item anadido inmediatamente tras resolver el guardado (actualizacion atomica en memoria). |
| AC-P-SAS-04 | `refreshCatalogAddButtons()` / `syncCatalogAddButtons()` cubren todo el contenedor de la seccion (resultados de busqueda + modal de detalle) en las 5 vistas. |
| AC-P-SAS-05 | Pruebas QA en `tests/` cubren exito y error para las 5 vistas. |

**Trazabilidad con specs-delta.md** (los IDs `AC-P-SAS-*` son criterios de nivel proposal; los testables viven en el delta):

| Proposal | Delta (testables) |
|---|---|
| AC-P-SAS-01 | AC-SAS-01a, AC-SAS-03a, AC-SAS-03b |
| AC-P-SAS-02 | AC-SAS-01b, AC-SAS-03c |
| AC-P-SAS-03 | AC-SAS-02a, AC-SAS-02b, AC-SAS-02c, AC-SAS-02d |
| AC-P-SAS-04 | AC-SAS-03d, AC-SAS-03e |
| AC-P-SAS-05 | AC-SAS-01a..03e (suites QA de T-SAS-06) |

## 5. Riesgos

| Riesgo | Prob. | Impacto | Mitigacion |
|---|---|---|---|
| Doble actualizacion del `Map` (memoria + snapshot posterior) duplicando entradas | Media | Bajo | La actualizacion en memoria es idempotente (`Map.set` con clave `String` normalizada). |
| Cambiar el alcance del refresh provoca re-renders de tarjetas ya montadas y perdida de foco/scroll | Media | Medio | El refresh solo reescribe atributos/estado de botones (`disabled`, texto, `data-*`); no re-renderiza la grilla. |
| `vinylsView.handleAddToCollection` compartido entre tarjeta y detalle: liberar el boton equivocado | Media | Medio | El `finally` restaura el boton que disparo la accion (referencia capturada antes del `await`), no una busqueda global. |
| Regresiones en vistas no incluidas | Baja | Bajo | Alcance estricto a los 5 ficheros; QA por vista. |
