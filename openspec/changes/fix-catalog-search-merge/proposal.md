# Proposal: fix-catalog-search-merge

**Change ID:** `fix-catalog-search-merge`
**Fecha:** 2026-12-30
**Estado:** Draft (auditoría pendiente)

## 1. Por qué (Why)

Los cinco dominios de catálogo (películas, series, juegos, libros, vinilos) sufren el mismo defecto estructural: **los datos personales del usuario no se muestran cuando el item se descubre desde la búsqueda de catálogo** (`mode === "catalog"`), solo cuando se abre desde "Mi biblioteca".

Evidencia confirmada (investigación ya cerrada, no se re-lee código):

| Dominio | Índice de biblioteca en memoria | Punto de fallo (tarjetas) | Punto de fallo (detalle) |
|---|---|---|---|
| movies | `state.libraryByTmdbId` (`String(tmdbId)`), llenado en `onLibraryStatsSnapshot` (`moviesView.js:1979-1993`) | `buildCardModel` (`moviesView.js:906`) lee `status`/`isFavorite`/`watchCount` del objeto TMDB crudo, sin fusionar la entrada de biblioteca | `openMovieDetailDialog` (`moviesView.js:3697`) resuelve `docId` vía `resolveDetailDocId` -> `state.libraryByTmdbId`, pero el camino desde búsqueda no garantiza snapshot listo |
| series | `libraryByTmdbId` (`seriesView.js:2078-2088`) | Mismo patrón de tarjeta sin fusión | `openSeriesDetailDialog` (`seriesView.js:3594`) bifurca `loadLibraryDetail` vs `loadCatalogDetail` según `docId`; desde búsqueda elige catálogo aunque el item esté en biblioteca |
| games | `tracked` (`Map`, clave `String(rawgId)`), reconstruido en `handleGames` (`gamesView.js:5183-5188`) | Tarjetas sin consulta a `tracked` en modo catálogo | `resolveDetailDocId(doc, mode)` (`gamesView.js:3336`) y `openGameDetail` (`gamesView.js:3357`) ignoran `tracked` cuando `mode === "catalog"` |
| books | `library` + snapshot; badge de estado solo en `mode === "library"` vía `findDuplicateBook(library, item)` (`booksView.js:1578`) | Badge ausente en resultados de catálogo | `openBookDetail` (`booksView.js:3212`) depende de `ensureLibrarySnapshot` (`LIBRARY_READY_TIMEOUT_MS`) sin espera garantizada desde búsqueda |
| vinyls | `addedItems` + `library` vía `ensureLibrarySnapshot()` (`vinylsView.js:2325`) / `subscribeToLibrary()` (`vinylsView.js:2356`) | Tarjetas de búsqueda sin fusión con `library` | `openVinylDetail` (`vinylsView.js:3663`) no garantiza datos personales desde búsqueda |

**Impacto en el usuario:** busca una película/serie/juego/libro/vinilo que ya tiene en su biblioteca (con estado, favorito, rating, progreso o notas) y ve la tarjeta "virgen" y el modal de detalle sin sus datos personales. Datos inconsistentes, sensación de pérdida de datos y acciones duplicadas (volver a añadir lo ya añadido).

## 2. Alcance (What Changes)

Cinco secciones, una por dominio, todas con el mismo patrón correctivo:

1. **Movies** (`moviesView.js` + `moviesState.js` o equivalente): helper de fusión + tarjeta de búsqueda + detalle desde búsqueda.
2. **Series** (`seriesView.js` + `seriesState.js` o equivalente): idéntico a movies.
3. **Games** (`gamesView.js` + `gamesState.js` o equivalente): fusión contra `tracked` (Map) + `resolveDetailDocId` consulta `tracked` en `mode === "catalog"`.
4. **Books** (`booksView.js` + `booksState.js` o equivalente): badge de estado en tarjetas de catálogo + `ensureLibrarySnapshot` en detalle desde búsqueda.
5. **Vinyls** (`vinylsView.js` + `vinylsState.js` o equivalente): fusión contra `library`/`addedItems` + detalle desde búsqueda con `ensureLibrarySnapshot`.

**Fuera de alcance:** escritura de datos (mutations de biblioteca), paginación o caché de API remotas, cambios de esquema Firestore, refactor de arquitectura de vistas, estilos no relacionados.

## 3. Impacto en ficheros

| Fichero | Tipo de cambio | Resumen |
|---|---|---|
| `moviesState.js` (o equivalente) | ADD | `mergeCatalogWithLibraryItem` puro |
| `moviesView.js` | MODIFY | `buildCardModel` fusiona; `openMovieDetailDialog` usa `ensureLibrarySnapshot` antes de resolver `docId` |
| `seriesState.js` (o equivalente) | ADD | `mergeCatalogWithLibraryItem` puro |
| `seriesView.js` | MODIFY | `buildCardModel` fusiona; `openSeriesDetailDialog` espera snapshot antes de bifurcar `loadLibraryDetail`/`loadCatalogDetail` |
| `gamesState.js` (o equivalente) | ADD | `mergeCatalogWithLibraryItem` puro (clave `String(rawgId)` sobre `tracked`) |
| `gamesView.js` | MODIFY | `resolveDetailDocId` consulta `tracked` en modo catálogo; tarjetas fusionadas |
| `booksState.js` (o equivalente) | ADD | `mergeCatalogWithLibraryItem` puro |
| `booksView.js` | MODIFY | Badge de estado en tarjetas de catálogo; `ensureLibrarySnapshot` en `openBookDetail` desde búsqueda |
| `vinylsState.js` (o equivalente) | ADD | `mergeCatalogWithLibraryItem` puro |
| `vinylsView.js` | MODIFY | Tarjetas fusionadas contra `library`; `openVinylDetail` con `ensureLibrarySnapshot` |
| `tests/*` (QA) | ADD | Suite BDD de las 5 secciones (tarjeta + modal desde búsqueda) |

> Los nombres exactos de `*State.js` se confirman contra la estructura real en la primera tarea de implementación de cada fichero; el helper vive en el módulo de estado existente de cada dominio (o en un `helpers` colindante si el dominio no tiene `State`).

## 4. Criterios de éxito

- `AC-CSM-1` … `AC-CSM-5` (uno por dominio) en verde: tarjeta de búsqueda y modal de detalle muestran `status`, `rating`/`isFavorite`, progreso, notas y `docId` cuando el ID externo existe en el índice de biblioteca.
- Cero regresiones: abrir desde "Mi biblioteca" sigue funcionando idéntico (mismo `docId`, mismos datos).
- El helper de fusión es puro, determinista y testeable sin DOM ni Firebase.
- Ningún fetch extra de red para resolver el detalle desde búsqueda: solo índice en memoria + espera acotada al snapshot.

## 5. Riesgos

| Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|
| Snapshot de biblioteca no listo al abrir detalle desde búsqueda (condición de carrera) | Alta | Alto | Patrón `ensureLibrarySnapshot` con `LIBRARY_READY_TIMEOUT_MS` y fallback a detalle de catálogo |
| Doble fuente de verdad (objeto crudo vs entrada de biblioteca) con campos en conflicto | Media | Alto | Contrato de precedencia en `ALG-CSM-*`: campos personales SIEMPRE ganan |
| Índices con clave no normalizada (`Number` vs `String(tmdbId)`/`String(rawgId)`) | Media | Medio | Normalización obligatoria `String(id)` en el helper (contrato `D-CSM-1`) |
| Regresión en badge/estado de libros que hoy solo pinta en `mode === "library"` | Media | Medio | QA explícito en ambos modos |
| Divergencia entre los 5 dominios al copiar el patrón | Media | Medio | Un solo contrato `mergeCatalogWithLibraryItem` compartido en especificación; QA cubre los 5 |
