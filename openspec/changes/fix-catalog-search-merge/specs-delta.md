# Specs Delta: fix-catalog-search-merge

**Change ID:** `fix-catalog-search-merge`
**Formato:** OpenSpec delta sobre las capacidades de catálogo existentes.
**Idioma:** es-ES · Identificadores en inglés · UTF-8 sin BOM.
**Rev. 2:** incorpora correcciones de la auditoría `code-reviewer` (2 CRITICAL, 7 MAJOR).

---

## 1. Requisitos

### 1.1 Contrato común de fusión (todos los dominios)

#### REQ-CSM-1 — Helper puro `mergeCatalogWithLibraryItem`

**ADDED**

Cada módulo de estado de dominio (`moviesState.js`, `seriesState.js`, `gamesState.js`, `booksState.js`, `vinylsState.js`, o su equivalente colindante si el dominio no tiene `State`) exporta un helper **puro** que fusiona los metadatos remotos de la API con los datos personales de la biblioteca del usuario.

```ts
/**
 * Contrato común. TStatus es el enum de estado YA existente en la biblioteca del
 * dominio (se toma del módulo real en implementación). El helper lo propaga
 * verbatim, sin normalizar ni inventar valores.
 */
interface LibraryItem<TStatus extends string> {
  docId: string;            // ID del documento Firestore
  status: TStatus;          // valor literal de la biblioteca, SIN normalización
  isFavorite: boolean;
  rating: number | null;    // propagado tal cual; escala por dominio (tabla R1b)
  progress: number | null;  // propagado tal cual; semántica por dominio (tabla R1c); null si el dominio no tiene progreso
  notes: string;            // "" si vacío
  addedAt: number;          // epoch ms
  watchCount?: number;      // SOLO movies/series (veces vista); omitido en games/books/vinyls
}

interface CatalogLibraryMergeResult<TCatalog, TStatus extends string> {
  /** Objeto catálogo remoto intacto (no mutado). */
  catalog: TCatalog;
  /** null si el ID externo no existe en el índice de biblioteca. */
  libraryItem: LibraryItem<TStatus> | null;
  /** true <=> libraryItem !== null */
  isTracked: boolean;
}

/** Resolvedor puro sobre el índice en memoria (fuente por dominio: tabla R1a). */
type LibraryEntryResolver<TLibraryEntry> =
  (externalId: string) => TLibraryEntry | undefined;

/** Precedencia: los campos personales SIEMPRE ganan sobre los remotos. */
function mergeCatalogWithLibraryItem<TCatalog, TStatus extends string>(
  catalogItem: TCatalog,                                   // item crudo de la API (TMDB/RAWG/BooksAPI/Discogs)
  resolveLibraryEntry: LibraryEntryResolver<TLibraryEntry> // el helper la invoca SIEMPRE con String(externalId)
): CatalogLibraryMergeResult<TCatalog, TStatus>;
```

**R1a — Fuente del índice y resolver por dominio**

| Dominio | Índice en memoria | Resolver que envuelve el helper | Confianza del hallazgo |
|---|---|---|---|
| movies | `state.libraryByTmdbId` | `(id) => map.get(String(tmdbId))` | Confirmado |
| series | `libraryByTmdbId` | `(id) => map.get(String(tmdbId))` | Confirmado |
| games | `tracked` (`Map`) | `(id) => tracked.get(String(rawgId))` | Confirmado |
| books | `library` (colección en memoria) | `findDuplicateBook(library, item)` envuelto como resolver | Confirmado (hoy solo en `mode === "library"`) |
| vinyls | `library` + `addedItems` | Resolver de deduplicación existente por identificador de catálogo; el campo exacto de vinculación se fija en T05 contra el fichero real | Parcial |

**R1b — Escala de `rating`**

| Dominio | Regla |
|---|---|
| Todos | El helper **propaga verbatim** el `rating` almacenado en la biblioteca; NO convierte escalas. La escala es la del campo existente del dominio (se confirma en T01–T05 con el fichero real). Las aserciones de QA comparan contra el **valor sembrado** en el test, nunca contra un rango fijo. |

**R1c — Semántica de `progress`**

| Dominio | Semántica | Valor por defecto |
|---|---|---|
| series | Episodio actual | `null` si la entrada no lo registra |
| books | Página actual | `null` si la entrada no lo registra |
| games | Campo de progreso existente de la biblioteca (unidad propia del dominio) | `null` si la entrada no lo registra |
| movies | `progress: null`; el contador de vistas vive en `watchCount` | `null` |
| vinyls | `progress: null` (sin concepto de progreso) | `null` |

| Constraint | Regla |
|---|---|
| C-1 | **Pureza:** sin I/O, sin Firestore, sin DOM, sin estado global. Determinista: mismas entradas -> misma salida. |
| C-2 | **Clave:** el helper normaliza SIEMPRE la entrada del resolver con `String(externalId)` (`String(tmdbId)`, `String(rawgId)`, …). Nunca compara `Number` con `String`. |
| C-3 | **Precedencia:** si hay colisión de campos, `libraryItem` gana en `status`, `isFavorite`, `rating`, `progress`, `notes`, `docId`, `watchCount`. El catálogo solo aporta metadatos remotos (título, imagen, año, sinopsis, plataformas). |
| C-4 | **No mutación:** no muta `catalogItem` ni las entradas del índice. |
| C-5 | **Ausencia:** si el resolver devuelve `undefined`, devuelve `libraryItem: null`, `isTracked: false` y el catálogo intacto. |
| C-6 | **Alias:** los cinco dominios exponen el mismo nombre de función y la misma forma de resultado; solo cambian `TCatalog`, `TStatus` y el resolver de la tabla R1a. |
| C-7 | **Propagación verbatim:** `status`, `rating` y `progress` se copian tal cual de la biblioteca (sin normalización ni conversión de escala). QA verifica igualdad contra los valores sembrados. |

#### REQ-CSM-2 — Resolución de detalle SIEMPRE vía índice de biblioteca

**MODIFIED** (aplica a `openMovieDetailDialog`, `openSeriesDetailDialog`, `openGameDetail`, `openBookDetail`, `openVinylDetail`)

Al abrir el modal de detalle **desde cualquier modo**, incluido `mode === "catalog"` (búsqueda), el handler DEBE:

1. Ejecutar la barrera de espera del índice: `await ensureLibraryIndexReady()` (contrato R2a).
2. Consultar el índice de biblioteca en memoria con `String(externalId)` a través del resolver de la tabla R1a para obtener la entrada y su `docId`.
3. Si la entrada existe -> cargar detalle de biblioteca (`loadLibraryDetail`), mostrando datos personales.
4. Si no existe, o la barrera devuelve `false` (timeout) -> cargar detalle de catálogo (`loadCatalogDetail`). El fallback NO lanza error al usuario; el log de diagnóstico es opcional con el logger de depuración existente (no observable por QA).
5. Caso especial games: `resolveDetailDocId(doc, mode)` DEBE consultar `tracked` también cuando `mode === "catalog"`, eliminando la discriminación actual por modo.

**R2a — Barrera de espera del índice por dominio**

```ts
/**
 * Barrera local de cada *View.js (NUNCA dentro del State puro).
 * Devuelve true si el índice en memoria está poblado; false si vence el timeout.
 */
function ensureLibraryIndexReady(timeoutMs?: number): Promise<boolean>;
// timeoutMs por defecto: LIBRARY_READY_TIMEOUT_MS (constante existente del proyecto)
```

| Dominio | Mecanismo | Estado del mecanismo |
|---|---|---|
| movies | Si `libraryByTmdbId` está vacío, esperar el primer `onLibraryStatsSnapshot` (Promise envolviendo el callback existente, `moviesView.js:1979-1993`) con la cota de timeout; barrera implementada en `moviesView.js` | **Nueva** (la crea T01) |
| series | Igual con su callback homólogo (`seriesView.js:2078-2088`); barrera en `seriesView.js` | **Nueva** (la crea T02) |
| games | Comprobar `tracked` tras la última reconstrucción de `handleGames` (`gamesView.js:5183-5188`); barrera en `gamesView.js` | **Nueva** (la crea T03) |
| books | `ensureLibrarySnapshot()` ya existente (`booksView.js`): se reutiliza tal cual como barrera | **Confirmado** |
| vinyls | `ensureLibrarySnapshot()` ya existente (`vinylsView.js:2325`): se reutiliza tal cual como barrera | **Confirmado** |

| Constraint | Regla |
|---|---|
| C-1 | Cero peticiones de red nuevas para resolver el detalle: solo índice en memoria + espera acotada a la barrera. |
| C-2 | La cota de timeout es `LIBRARY_READY_TIMEOUT_MS`; en vencimiento, fallback a catálogo, nunca error visible. |
| C-3 | Desde `mode === "library"` el resultado es el mismo `docId`, los mismos datos renderizados y el mismo número de peticiones (cero nuevas) que antes del cambio. |

#### REQ-CSM-3 — Tarjetas de búsqueda fusionadas

**MODIFIED** (aplica a `buildCardModel` en movies/series, tarjetas de games, badges de books, tarjetas de vinyls)

En `mode === "catalog"`, toda tarjeta de resultado de búsqueda DEBE renderizarse a partir del resultado de `mergeCatalogWithLibraryItem`, de modo que muestre desde el primer render:

- Badge de estado (`status`) si `isTracked`.
- Marcador de favorito y rating si `isFavorite` / `rating !== null`.
- Progreso (`progress`) cuando el dominio lo muestra según la tabla R1c.
- Indicador "en tu biblioteca" para prevenir el duplicado de alta.
- Movies/series: `watchCount` cuando exista.

| Constraint | Regla |
|---|---|
| C-1 | La fusión ocurre en la construcción del modelo de tarjeta, no en el render por celda (una fusión por item, no por repaint). |
| C-2 | Si el índice aún no está poblado al pintar la primera página de resultados, la UI muestra la tarjeta sin datos personales y re-renderiza al llegar `onLibraryStatsSnapshot` / `subscribeToLibrary` (REQ-CSM-9); la búsqueda NUNCA se bloquea esperando la barrera. |

### 1.2 Requisitos por dominio

#### REQ-CSM-4 — Movies

**MODIFIED** · `moviesView.js` + `moviesState.js`

- `buildCardModel` (`moviesView.js:906`) usa `mergeCatalogWithLibraryItem` con el resolver sobre `state.libraryByTmdbId` (`String(tmdbId)`).
- `openMovieDetailDialog` (`moviesView.js:3697`) ejecuta la barrera R2a (nueva en `moviesView.js`) antes de `resolveDetailDocId`.

#### REQ-CSM-5 — Series

**MODIFIED** · `seriesView.js` + `seriesState.js`

- Mismo patrón con `libraryByTmdbId` (`seriesView.js:2078-2088`).
- `openSeriesDetailDialog` (`seriesView.js:3594`) ejecuta la barrera R2a (nueva en `seriesView.js`) ANTES de bifurcar `loadLibraryDetail` vs `loadCatalogDetail` según `docId`; hoy bifurca sobre un índice posiblemente vacío.

#### REQ-CSM-6 — Games

**MODIFIED** · `gamesView.js` + `gamesState.js`

- Fusión contra `tracked` (`Map`, clave `String(rawgId)`), reconstruido en `handleGames` (`gamesView.js:5183-5188`).
- `resolveDetailDocId(doc, mode)` (`gamesView.js:3336`) consulta `tracked` también con `mode === "catalog"`; `openGameDetail` (`gamesView.js:3357`) hereda la resolución corregida.

#### REQ-CSM-7 — Books

**MODIFIED** · `booksView.js` + `booksState.js`

- El badge de estado vía `findDuplicateBook(library, item)` (`booksView.js:1578`) se aplica en TODOS los modos, no solo `mode === "library"`. `findDuplicateBook` es el resolver de la tabla R1a (no se requiere Map clave String para este dominio).
- `openBookDetail` (`booksView.js:3212`) garantiza la barrera reutilizando el `ensureLibrarySnapshot()` existente (cota `LIBRARY_READY_TIMEOUT_MS`) antes de decidir biblioteca vs catálogo.

#### REQ-CSM-8 — Vinyls

**MODIFIED** · `vinylsView.js` + `vinylsState.js`

- Fusión de tarjetas de búsqueda contra `library` / `addedItems` vía el resolver de deduplicación de la tabla R1a (`ensureLibrarySnapshot()` en `vinylsView.js:2325`, `subscribeToLibrary()` en `:2356`). El campo exacto de identificador de catálogo se fija en T05 contra el fichero real.
- `openVinylDetail` (`vinylsView.js:3663`) ejecuta la barrera (reutilizando `ensureLibrarySnapshot()`) antes de resolver `docId`.

### 1.3 Requisitos transversales

#### REQ-CSM-9 — Re-render tras snapshot tardío

**ADDED**

Si el snapshot de biblioteca llega después del primer render de resultados (`onLibraryStatsSnapshot`, `subscribeToLibrary` o equivalente), la vista DEBE re-renderizar las tarjetas visibles aplicando la fusión, sin nueva petición de búsqueda. **Aplica a los 5 dominios** (T01–T05).

#### REQ-CSM-10 — Sin regresión en "Mi biblioteca"

**MODIFIED**

El flujo `mode === "library"` conserva el comportamiento funcional actual: mismos `docId`, mismos datos renderizados y cero peticiones de red nuevas respecto al flujo previo al cambio. Ningún cambio en este delta altera el camino de biblioteca.

---

## 2. Decisiones de diseño

| ID | Decisión | Racional |
|---|---|---|
| D-CSM-1 | Clave de búsqueda SIEMPRE `String(externalId)` en los 5 dominios | Elimina la clase de bug Number-vs-String; coincide con el llenado existente (`String(tmdbId)`, `String(rawgId)`) |
| D-CSM-2 | Helper puro en `*State.js`, barrera de espera en `*View.js` | El helper es testeable sin DOM/Firebase; la barrera necesita el callback de snapshot, que vive en la vista |
| D-CSM-3 | Un único contrato de firma en los 5 dominios; la variación por dominio se acota a `TCatalog`, `TStatus` y el resolver (tabla R1a) | Copia del patrón auditable, QA parametrizable, sin divergencia semántica |
| D-CSM-4 | Resolver inyectado (`LibraryEntryResolver`) en lugar de exigir `ReadonlyMap` en books/vinyls |books y vinyls resuelven por predicado (`findDuplicateBook` / deduplicación), no por Map; el contrato admite ambas fuentes sin sacrificar pureza |
| D-CSM-5 | `ensureLibraryIndexReady` como única barrera de espera; NUNCA bloquear la búsqueda | La búsqueda pinta ya; el detalle sí puede esperar acotadamente |
| D-CSM-6 | Re-render dirigido al llegar el snapshot tardío | Evita lecturas fantasma y peticiones duplicadas |
| D-CSM-7 | `status`/`rating`/`progress` se propagan verbatim, sin normalizar | Evita inventar enums o escalas no confirmadas; QA aserta igualdad contra valores sembrados |

---

## 3. Criterios de aceptación (Given-When-Then)

### AC-CSM-1 — Movies: tarjeta y modal desde búsqueda con item en biblioteca

```gherkin
Given la biblioteca contiene una entrada con tmdbId 550, status "completed", isFavorite true, rating 9, watchCount 3
And el índice state.libraryByTmdbId está poblado (clave "550")
When el usuario busca esa película en mode === "catalog"
Then la tarjeta muestra badge "completed", marcador de favorito, rating 9 y watchCount 3
And el catálogo remoto no ha sido mutado

When el usuario abre el modal de detalle desde esa tarjeta de búsqueda
Then la barrera R2a de moviesView.js resuelve true sin vencer LIBRARY_READY_TIMEOUT_MS
And el modal carga vía loadLibraryDetail con el docId de la entrada
And muestra status, rating, favorito y notas personales desde el primer render
And no se lanza ninguna petición de red nueva para resolver el detalle
```

### AC-CSM-2 — Series: bifurcación de detalle tras snapshot

```gherkin
Given la biblioteca contiene una serie con tmdbId 1399, status "in_progress", progress 4
And el snapshot de biblioteca todavía NO está poblado
When el usuario busca la serie en mode === "catalog"
Then la tarjeta se pinta sin badge (REQ-CSM-3 C-2)

When llega onLibraryStatsSnapshot poblando libraryByTmdbId
Then las tarjetas visibles se re-renderizan con badge "in_progress" y progreso 4 (REQ-CSM-9)

When el usuario abre el detalle desde búsqueda
Then el handler espera la barrera R2a de seriesView.js antes de bifurcar
And elige loadLibraryDetail con el docId correcto
```

### AC-CSM-3 — Games: `tracked` consultado en modo catálogo

```gherkin
Given tracked contiene la clave String(rawgId) = "3498" con status "playing" y progress 12
When el usuario busca ese juego en mode === "catalog"
Then la tarjeta muestra el estado "playing" y el progreso (valor 12, unidad del dominio)

When el usuario abre openGameDetail desde búsqueda
Then la barrera R2a de gamesView.js resuelve true
And resolveDetailDocId(doc, "catalog") devuelve el docId de tracked
And el modal muestra los datos personales en vez del detalle crudo de RAWG
```

### AC-CSM-4 — Books: badge en catálogo y snapshot garantizado

```gherkin
Given la biblioteca contiene un libro duplicado detectable por findDuplicateBook(library, item) con status "want"
When el usuario busca el libro en mode === "catalog"
Then la tarjeta muestra el badge de estado "want" (ya no exclusivo de mode === "library")

When el usuario abre openBookDetail desde búsqueda
Then se ejecuta la barrera (ensureLibrarySnapshot existente) con cota LIBRARY_READY_TIMEOUT_MS
And si el snapshot llega a tiempo el modal muestra los datos personales
And si vence el timeout el modal cae a detalle de catálogo sin error visible
```

### AC-CSM-5 — Vinyls: fusión y detalle desde búsqueda

```gherkin
Given subscribeToLibrary mantiene library con un vinilo cuyo identificador de catálogo coincide con un resultado de búsqueda
And la entrada tiene status "owned", rating 4 y notes "edición 1977"
When el usuario busca el vinilo en mode === "catalog"
Then la tarjeta muestra badge "owned", rating 4 y el indicador "en tu biblioteca"

When el usuario abre openVinylDetail desde búsqueda
Then la barrera (ensureLibrarySnapshot existente) resuelve true
And el modal muestra status, rating y notes tras la fusión
```

### AC-CSM-6 — Contrato del helper (transversal, parametrizado por dominio)

```gherkin
Given mergeCatalogWithLibraryItem con un catalogItem crudo de la API y un resolver sobre el índice del dominio
When el resolver devuelve una entrada para String(externalId)
Then devuelve isTracked true y libraryItem con docId, status, isFavorite, rating, progress, notes y watchCount (movies/series)
And libraryItem gana en todo campo en colisión con el catálogo (precedencia C-3)
And status, rating y progress coinciden byte a valor con la entrada sembrada, sin normalización (C-7)
And catalogItem queda intacto (no mutado, C-4)

When el resolver devuelve undefined
Then devuelve isTracked false, libraryItem null y el catálogo intacto (C-5)
And la función es determinista ante llamadas repetidas con las mismas entradas (C-1)
```

### AC-CSM-7 — Sin regresión en "Mi biblioteca"

```gherkin
Given el usuario navega en mode === "library" en cualquiera de los 5 dominios
When abre una tarjeta y luego el modal de detalle
Then el docId y los datos renderizados coinciden con el comportamiento previo al cambio (REQ-CSM-2 C-3, REQ-CSM-10)
And no se añade ninguna petición de red nueva en el flujo
```

---

## 4. No funcionales

| ID | Requisito |
|---|---|
| NFR-CSM-1 | Rendimiento: la fusión de una página de resultados (< 100 items) añade < 5 ms en dispositivo medio; cero peticiones de red nuevas. |
| NFR-CSM-2 | Fiabilidad: el vencimiento de la barrera (`LIBRARY_READY_TIMEOUT_MS`) degrada a detalle de catálogo; nunca bloquea ni lanza error al usuario. |
| NFR-CSM-3 | Mantenibilidad: el helper es puro y se testea sin mocks de Firebase ni DOM; la barrera vive en la vista y se testea con un callback fake. |
| NFR-CSM-4 | Consistencia: la misma semántica de clave (`String(externalId)`) y precedencia en los 5 dominios. |
