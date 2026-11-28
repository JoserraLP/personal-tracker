# specs-delta — Cambio «books» (Libros)

Base: `specs/00-overview.md`. Namespace de este cambio: `*-B*`. Los requisitos
MODIFIED conservan su ID base. Textos explicativos en español; identificadores,
campos y valores internos en inglés.

---

## ADDED Requirements

### Resumen (REQ-B)

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-B01 | Integración triple: Open Library API (sin clave: `search.json`, `works/{id}.json`, `books/{id}.json`, portadas) + Google Books API opcional (`GOOGLE_BOOKS_API_KEY`, degradación limpia si está vacía) + alta manual por formulario o ISBN, siempre operativa sin red | must |
| REQ-B02 | Catálogo: búsqueda por título, autor o ISBN, exploración por temáticas/géneros populares y ficha detallada del libro | must |
| REQ-B03 | Metadatos completos en tarjeta y ficha: portada (placeholder limpio si no hay), `title`, `subtitle`, `authors`, `publishYear`, `publisher`, `totalPages`, ISBN-13/ISBN-10, idioma, saga (`seriesName` + `seriesIndex`), `genres`, sinopsis y puntuación media externa (`externalRating` + `ratingsCount`) | must |
| REQ-B04 | Estrategia de deduplicado explícita antes de escribir en Firestore: doc id `ol-${openLibraryKey}` (sin prefijo `/works/`), `gb-${googleBooksId}` o auto-ID manual; dedup contra el snapshot por `isbn13` → `openLibraryKey` → `googleBooksId` → título+autor normalizados | must |
| REQ-B05 | Repositorio personal en `users/{uid}/books/{bookId}` con caché de metadatos (biblioteca sin llamadas externas), normalización defensiva de documentos heredados y backfill en la primera escritura | must |
| REQ-B06 | Estados `to_read\|reading\|read\|abandoned\|wishlist` (valor interno inglés, etiqueta UI en español) + interruptor de favorito (`isFavorite`) desde tarjeta y ficha | must |
| REQ-B07 | Propiedad y formato: `owned` (toggle «Lo tengo») y `format` (`physical`→«Físico», `ebook`→«Digital / Ebook», `audiobook`→«Audiolibro») | must |
| REQ-B08 | Progreso de lectura por páginas o porcentaje: `currentPage`, `totalPages`, `progressPercent` con barra visual en tarjeta y ficha, actualización rápida de página y transición a `read` idempotente (`currentPage = totalPages` + `finishedAt`, sin duplicar relecturas) | must |
| REQ-B09 | Relecturas (`rereadCount`), favoritos, fechas (`startedAt`, `finishedAt`), `userRating` (0–10 con medios puntos), `userReview`, `tags` propios y `hasSpoilers` | must |
| REQ-B10 | Subcolección `users/{uid}/books/{bookId}/notes/{noteId}`: citas y notas por capítulo/página (`pageNumber` nullable, `chapter`, `quote`, `comment`, `isFavorite`, `createdAt`) con formulario rápido y filtro «Todas»/«Citas favoritas» | must |
| REQ-B11 | Estanterías propias (`book_collections`: `name`, `description`, `createdAt`, `updatedAt`) con multi-asignación (`collectionIds: string[]`) y filtrado de la biblioteca por estantería | must |
| REQ-B12 | Sección con 3 pestañas: «Explorar catálogo», «Mi Biblioteca» y «Mis Estanterías», accesible desde la navegación principal (`#nav-books`) | must |
| REQ-B13 | Búsqueda instantánea (título, autor, saga o ISBN) + filtros combinables (estado con `all`/`favorites`, formato, propiedad, género, estantería) + 8 claves de orden | must |
| REQ-B14 | Barra de estadísticas rápidas: libros leídos, en lectura, en propiedad, páginas leídas acumuladas (Σ `totalPages` de leídos + Σ `currentPage` de en curso) y mi nota media frente a la nota media externa | must |
| REQ-B15 | Reglas/índices Firestore limpios (owner-only sin validaciones restrictivas), arquitectura modular `js/books/` sin frameworks y UTF-8 sin BOM | must |
| REQ-B16 | Tests automatizados en `tests/books/*.test.mjs` ejecutables con `node --test` | must |
| REQ-B17 | Lectura tolerante de documentos heredados de la colección `books` (creados por versiones previas sin `status`, `genreIds`, `collectionIds`, `progressPercent`…): normalización en cliente con valores por defecto, sin migración forzada y sin `NaN` en estadísticas | must |

---

### API — Cliente Open Library + Google Books (API-B)

**Un único punto de red** de la categoría: `js/books/booksApiClient.js` (no
importa URLs de CDN, cumple REQ-C1). Open Library **no requiere clave**;
Google Books solo se usa si `GOOGLE_BOOKS_API_KEY` no está vacía.

**Open Library** — base `https://openlibrary.org`:

| ID | Método | Path | Request (query) | Response | Errores |
|---|---|---|---|---|---|
| API-B01 | GET | `/search.json` | `q` (≥2 chars, o `isbn:{isbn}`), `limit=20`, `fields=key,title,subtitle,author_name,first_publish_year,publisher,number_of_pages_median,isbn,cover_i,subject,series,edition_key,ratings_average,ratings_count` | `OpenLibrarySearchResult[]` (`numFound`, `docs`) | `NETWORK`, `HTTP_429`, `PARSE` |
| API-B02 | GET | `/search.json` | `q=subject:"{subject}"`, `sort=editions`, `limit=20`, mismos `fields` (exploración por temáticas) | ídem | ídem |
| API-B03 | GET | `/works/{workId}.json` | — | `OpenLibraryWorkDetail` | ídem + `HTTP_404` |
| API-B04 | GET | `/books/{editionId}.json` | — | `OpenLibraryEditionDetail` | ídem + `HTTP_404` (**404 ⇒ payload parcial tolerante**, la ficha sigue montándose con lo cargado en la búsqueda) |

`workId` se normaliza quitando el prefijo `/works/` (`/works/OL27448W` →
`OL27448W`); `editionId` se toma de `edition_key[0]` del resultado de
búsqueda (si no existe, API-B04 **no se invoca**).

**Google Books (opcional)** — base `https://www.googleapis.com/books/v1`,
parámetro `key` = `GOOGLE_BOOKS_API_KEY` cuando no está vacía:

| ID | Método | Path | Request (query) | Response | Errores |
|---|---|---|---|---|---|
| API-B05 | GET | `/volumes` | `q` (mismo texto del buscador), `maxResults=20`, `country=US` | `GoogleBooksVolume[]` (`items[]`, `totalItems`) | `NO_API_KEY` (sin red), `NETWORK`, `HTTP_429`, `PARSE` |
| API-B06 | GET | `/volumes/{volumeId}` | — | `GoogleBooksVolume` | ídem + `HTTP_404` |

**Portadas y predicados** (URLs construidas en cliente, sin petición propia):

| ID | Método | Path / firma | Response |
|---|---|---|---|
| API-B07 | — | `https://covers.openlibrary.org/b/id/{cover_i}-L.jpg?default=false` · `https://covers.openlibrary.org/b/isbn/{isbn10Or13}-L.jpg?default=false` | `string \| null` (`null` si no hay `cover_i` ni ISBN) |
| API-B08 | — | `https://openlibrary.org/works/{openLibraryKey}.json` → URL visible `https://openlibrary.org/works/{openLibraryKey}` | `string \| null` (`null` sin `openLibraryKey`) |
| API-B09 | — | `isOpenLibraryConfigured(): boolean` (siempre `true`, sin clave) · `isGoogleBooksConfigured(): boolean` (`GOOGLE_BOOKS_API_KEY.trim() !== ""`) · `clearBooksCache(): void` | `boolean` / `void` |

Contratos TypeScript (`js/books/booksApiClient.js`):

```ts
export type BooksErrorCode =
  | "NO_API_KEY" | "NETWORK" | "HTTP_404" | "HTTP_429" | "PARSE"
  | "ISBN_NOT_FOUND";
export class BooksApiError extends Error { readonly code: BooksErrorCode; }

export interface OpenLibrarySearchResult {
  key: string | null;            // "/works/OL27448W" → normalizado a "OL27448W"
  title: string;
  subtitle: string | null;
  authors: string[];             // author_name, ≤10
  publishYear: number | null;    // first_publish_year
  publisher: string | null;      // publisher[0]
  totalPages: number | null;     // number_of_pages_median
  isbn10: string | null;         // primer ISBN de 10 dígitos de isbn[]
  isbn13: string | null;         // primer ISBN de 13 dígitos de isbn[]
  coverId: number | null;        // cover_i
  coverUrl: string | null;       // API-B07 (id, si no, isbn, si no null)
  genres: string[];              // subject, ≤10
  genreIds: string[];            // slug normalizado de genres, ≤10 (DB-B01)
  seriesName: string | null;      // series[0] (defensivo)
  externalRating: number | null;  // ratings_average, 0–5
  ratingsCount: number | null;    // ratings_count
  editionKey: string | null;      // edition_key[0] (sin prefijo /books/)
  source: "openlibrary";
}
export interface OpenLibraryWorkDetail {
  key: string;                    // "OL27448W" (sin /works/)
  title: string;
  subtitle: string | null;
  description: string;            // string | {value} → string, "" si no hay, ≤4000
  authors: string[];              // resueltos desde authors[].author.key (≤10)
  publishYear: number | null;     // first_publish_date → año, null si no
  genres: string[];               // subjects, ≤10
  genreIds: string[];
  coverId: number | null;         // covers[0]
  coverUrl: string | null;
}
export interface OpenLibraryEditionDetail {
  editionKey: string;             // "OL123M" (sin /books/)
  publisher: string | null;       // publishers[0]
  totalPages: number | null;      // number_of_pages
  publishYear: number | null;     // publish_date → año, null si no
  isbn10: string | null;
  isbn13: string | null;
  language: string | null;        // languages[0].key → "en" | "es" | …
  seriesName: string | null;      // series[0]
  seriesIndex: number | null;     // series_position / series_index (defensivo)
}
export interface GoogleBooksVolume {
  googleBooksId: string;          // id
  title: string;
  subtitle: string | null;
  authors: string[];              // volumeInfo.authors, ≤10
  publisher: string | null;
  publishYear: number | null;     // publishedDate → año, null si no
  totalPages: number | null;      // pageCount
  isbn13: string | null;          // industryIdentifiers[type=ISBN_13]
  isbn10: string | null;          // industryIdentifiers[type=ISBN_10]
  language: string | null;
  genres: string[];               // volumeInfo.categories, ≤10
  genreIds: string[];
  seriesName: string | null;      // seriesInfo/seriesTitle (defensivo, null si ausente)
  seriesIndex: number | null;
  coverUrl: string | null;        // imageLinks.thumbnail normalizada a https
  description: string;            // ≤4000, "" si no hay
  externalRating: number | null;  // averageRating, 0–5
  ratingsCount: number | null;    // ratingsCount
  source: "googlebooks";
}
export interface BookCatalogItem {           // unión de ambos catálogos
  openLibraryKey: string | null;
  googleBooksId: string | null;
  isbn10: string | null;
  isbn13: string | null;
  title: string;
  subtitle: string | null;
  authors: string[];
  publishYear: number | null;
  publisher: string | null;
  totalPages: number | null;
  language: string | null;
  seriesName: string | null;
  seriesIndex: number | null;
  genres: string[];
  genreIds: string[];
  coverUrl: string | null;
  description: string;
  externalRating: number | null;
  ratingsCount: number | null;
  catalogUrl: string | null;      // API-B08 (Open Library) o null en Google Books
  source: "openlibrary" | "googlebooks";
}

export function isOpenLibraryConfigured(): boolean;   // siempre true
export function isGoogleBooksConfigured(): boolean;
export function openLibraryCoverUrl(coverId: number | null, isbn: string | null): string | null; // API-B07

export function searchBooks(query: string): Promise<BookCatalogItem[]>;        // API-B01 (+ API-B05 si configurada)
export function browseBooksBySubject(subject: string): Promise<BookCatalogItem[]>; // API-B02
export function lookupIsbn(isbn: string): Promise<BookCatalogItem>;           // API-B01 (q=isbn:…) + API-B03/04; ISBN_NOT_FOUND si 0 resultados
export function fetchOpenLibraryWorkDetail(workId: string): Promise<OpenLibraryWorkDetail>;   // API-B03
export function fetchOpenLibraryEdition(editionKey: string): Promise<OpenLibraryEditionDetail | null>; // API-B04 (404 ⇒ null)
export function fetchGoogleBooksVolume(volumeId: string): Promise<GoogleBooksVolume>;         // API-B06
export function clearBooksCache(): void;                                      // API-B09
```

Comportamiento:

- `fetch` con `AbortController` y timeout 10 s; todo error se lanza como
  `BooksApiError` (nunca promesa rechazada sin capturar).
- **Sin clave obligatoria**: `searchBooks`, `browseBooksBySubject`,
  `lookupIsbn` y el detalle de Open Library funcionan con
  `GOOGLE_BOOKS_API_KEY = ""` sin emitir ni una petición a `googleapis.com`
  (ALG-B05). `isGoogleBooksConfigured() === false` ⇒ las funciones de Google
  Books lanzan `NO_API_KEY` **sin red**.
- **Google Books es enriquecimiento, nunca requisito**: en `searchBooks` los
  resultados de Google se fusionan con los de Open Library (Open Library manda:
  si ambos tienen `isbn13` o título+autor normalizados iguales, se conserva un
  único ítem con los datos de Open Library y se rellenan huecos —
  `externalRating`, `ratingsCount`, `totalPages`, `coverUrl` — desde Google);
  un fallo de Google (`NETWORK`, `HTTP_429`, `PARSE`) se **trag** sin mostrar
  error y la lista de Open Library se devuelve completa.
- `lookupIsbn` normaliza quitando guiones y espacios y acepta 10 o 13 dígitos;
  0 resultados ⇒ `ISBN_NOT_FOUND`.
- **Caché de sesión (ALG-B07)**: `Map` de módulo con clave de URL normalizada
  para API-B01/B02/B05 (máx. 50 entradas, descartando la más antigua);
  `clearBooksCache()` lo vacía. El detalle (API-B03/B04) **no** se cachea aquí:
  la persistencia es del repositorio (`metadataCachedAt`, ALG-B06).

---

### Data model (DB-B)

#### DB-B01 — `users/{uid}/books/{bookId}`

| Campo | Tipo | Restricciones / notas |
|---|---|---|
| `bookId` (doc id) | string | `ol-${openLibraryKey}` si `source=="openlibrary"`; `gb-${googleBooksId}` si `source=="googlebooks"`; auto-ID de Firestore si `source=="manual"` (D-B03) |
| `source` | `"openlibrary" \| "googlebooks" \| "manual"` | origen de creación; **inmutable** tras un merge |
| `openLibraryKey` | `string \| null` | id de obra **normalizado sin prefijo `/works/`** (`"OL27448W"`) |
| `googleBooksId` | `string \| null` | id de volumen de Google Books |
| `isbn13` | `string \| null` | 13 dígitos, sin guiones |
| `isbn10` | `string \| null` | 10 dígitos, sin guiones |
| `title` | string | 1–300 |
| `titleNormalized` | string | `NFD` − marcas − minúsculas; dedup y búsqueda |
| `subtitle` | `string \| null` | ≤300 |
| `authors` | `string[]` | ≤10 |
| `authorNormalized` | string | primer autor con la misma normalización; `""` si no hay |
| `publishYear` | `number \| null` | año, ej. `1949`; `null` en manual sin año |
| `publisher` | `string \| null` | editorial principal, ≤120 |
| `totalPages` | `number \| null` | páginas totales (metadato y base del progreso); `null` si se desconoce |
| `language` | `string \| null` | código ISO corto (`"en"`, `"es"`, …) |
| `seriesName` | `string \| null` | saga/serie literaria, ≤120 |
| `seriesIndex` | `number \| null` | número de entrega dentro de la saga |
| `genres` | `string[]` | materias/géneros de catálogo (en) ≤10, visibles en la ficha |
| `genreIds` | `string[]` | slug normalizado de `genres` ≤10; **fuente del filtro de género** (D-B08) |
| `coverUrl` | `string \| null` | API-B07 o thumbnail de Google Books; `null` ⇒ placeholder |
| `description` | string | sinopsis ≤4000; `""` si no hay |
| `externalRating` | `number \| null` | media externa **0–5** (Open Library `ratings_average` / Google `averageRating`); `null` si no hay |
| `ratingsCount` | `number \| null` | nº de valoraciones externas; `null` si no hay |
| `catalogUrl` | `string \| null` | enlace «Ver en Open Library» (API-B08); `null` en manual |
| `status` | `"to_read" \| "reading" \| "read" \| "abandoned" \| "wishlist"` | valor interno inglés (etiquetas en UI-B11) |
| `owned` | boolean | indicador «Lo tengo», `false` por defecto |
| `format` | `"physical" \| "ebook" \| "audiobook" \| null` | `null` = «Sin especificar» (D-B13) |
| `currentPage` | number | entero ≥0; `0` por defecto |
| `progressPercent` | `number \| null` | 0–100, **recalculado en cada escritura** de `currentPage`/`totalPages` (D-B07); `null` si `totalPages` desconocido |
| `rereadCount` | number | entero 0–999; solo se incrementa con la acción explícita «+1 relectura» |
| `isFavorite` | boolean | — |
| `startedAt` | `timestamp \| null` | primera transición a `reading` |
| `finishedAt` | `timestamp \| null` | último paso por `read`; `null` si nunca llegó a `read` |
| `userRating` | `number \| null` | 0–10, paso 0.5 (ALG-B04) |
| `userReview` | `string \| null` | ≤2000 |
| `tags` | `string[]` | ≤20 elems, ≤30 chars c/u (etiquetas propias) |
| `hasSpoilers` | boolean | — |
| `collectionIds` | `string[]` | ≤50 ids de `book_collections` |
| `metadataCachedAt` | `timestamp \| null` | ver ALG-B06 |
| `addedAt` | `timestamp` | `serverTimestamp()` en alta |
| `updatedAt` | `timestamp` | `serverTimestamp()` en cada escritura |

#### DB-B02 — `users/{uid}/books/{bookId}/notes/{noteId}`

| Campo | Tipo | Restricciones / notas |
|---|---|---|
| `noteId` (doc id) | string | auto-ID de Firestore |
| `pageNumber` | `number \| null` | entero ≥1; `null` si la nota no se apoya en una página (AC-B22) |
| `chapter` | string | ≤120; `""` si no aplica |
| `quote` | string | cita textual ≤2000; `""` si es solo comentario |
| `comment` | string | nota personal ≤2000; `""` si es solo cita |
| `isFavorite` | boolean | destaca la cita; `false` por defecto |
| `createdAt` | `timestamp` | `serverTimestamp()` |

Regla de cliente: `quote` o `comment` debe ser no vacío (la validación de
formato **no** está en las reglas, SEC-B01).

#### DB-B03 — `users/{uid}/book_collections/{collectionId}`

| Campo | Tipo | Restricciones |
|---|---|---|
| `collectionId` (doc id) | string | auto-ID |
| `name` | string | 1–60, único por usuario (el repo comprueba duplicados antes de crear) |
| `description` | `string \| null` | ≤300 |
| `createdAt` / `updatedAt` | `timestamp` | `serverTimestamp()` |

No almacena `bookIds`: los libros referencian con `collectionIds` (un libro
puede estar en 0, 1 o varias estanterías) y el recuento se calcula en cliente.

#### DB-B04 — Convención de identidad, deduplicado, contadores y upsert

- **Alta desde catálogo**: doc id `ol-${openLibraryKey}` (Open Library) o
  `gb-${googleBooksId}` (Google Books); el upsert **no pisa** campos personales
  (`status`, `userRating`, `owned`, `format`, `currentPage`, …) y devuelve el
  id existente (sin duplicados).
- **Alta manual**: auto-ID + `source:"manual"`, `openLibraryKey:null`,
  `googleBooksId:null`, `externalRating:null`.
- **Deduplicado previo (D-B04)**: antes de añadir se compara contra el
  **snapshot de biblioteca ya cargado**, en este orden estricto (el primer
  criterio que empate gana): (1) `isbn13`, (2) `openLibraryKey`, (3)
  `googleBooksId`, (4) `titleNormalized` + `authorNormalized`. Si hay
  coincidencia se **actualiza** ese documento (merge de metadatos) en lugar de
  crear uno nuevo. Precondición: la biblioteca se carga antes de añadir (la
  vista lo garantiza). Implementación: `findDuplicateBook` (ALG-B10).
- **El id y `source` son inmutables tras un merge**: los ids de documento de
  Firestore no se cambian y `source` documenta el origen de creación; la
  identidad consolidada vive en `openLibraryKey`/`googleBooksId`/`isbn13`, que
  se rellenan sobre el doc existente (p. ej. un doc manual gana `openLibraryKey`
  pero conserva auto-ID y `source:"manual"`).
- **Backfill de docs heredados (REQ-B17)**: al escribir sobre un documento que
  carezca de campos nuevos (`status`, `genreIds`, `collectionIds`,
  `progressPercent`, `currentPage`, `rereadCount`, `owned`, `format`, …) se
  completan en esa misma escritura con sus valores por defecto (ALG-B11), sin
  script de migración.
- **Progreso**: toda escritura de `currentPage` o `totalPages` recalcula
  `progressPercent` (D-B07) y actualiza `updatedAt`.
- **Borrado en cascada**: `deleteBook` borra primero los documentos de `notes`
  (≤400 por lote) y después el libro; `deleteCollection` limpia el id de
  `collectionIds` de los libros afectados (≤400 por lote).
- Ninguna función del repo acepta `uid` paramétrico: el uid sale de
  `auth.currentUser` y se lanza `SESSION_EXPIRED` sin sesión (SEC-B03).

#### DB-B05 — Índices compuestos requeridos (`firestore.indexes.json`)

`queryScope: COLLECTION`, `collectionGroup: "books"`. Solo filtros van al
servidor (el orden y el resto de filtros en cliente, D-B10):

| # | Campos |
|---|---|
| 1 | `status ASC` + `genreIds CONTAINS` |
| 2 | `status ASC` + `collectionIds CONTAINS` |
| 3 | `status ASC` + `genreIds CONTAINS` + `collectionIds CONTAINS` |
| 4 | `isFavorite ASC` + `genreIds CONTAINS` |
| 5 | `isFavorite ASC` + `collectionIds CONTAINS` |
| 6 | `isFavorite ASC` + `genreIds CONTAINS` + `collectionIds CONTAINS` |

`status` (un valor) y `isFavorite` son exclusivos entre sí («Favoritos» es el
pseudofiltro de estado), por eso no se necesitan índices cruzados entre ambos.
`format`, `owned`, la búsqueda y **todo** el orden no generan índices (D-B10).
La subcolección `notes` se lee con una única consulta de colección por libro
(`collection(bookDoc, "notes")`, sin orden): no requiere índice compuesto y **no
se usan `collectionGroup`** (mismo razonamiento que D-S04/D-G05).

---

### Security (SEC-B)

| ID | Regla |
|---|---|
| SEC-B01 | El match existente `match /books/{itemId}` se **sustituye** por `match /books/{document=**}`: `allow read, write: if isAllowedUser() && isOwner(userId);` **sin funciones `isValid*()`**. El wildcard recursivo cubre `users/{uid}/books/{bookId}` **y** `users/{uid}/books/{bookId}/notes/{noteId}` con una sola regla: campos opcionales, `null` (`pageNumber:null`, `userRating:null`, `format:null`) y documentos parciales nunca se bloquean (AC-B31); la validación de formato es responsabilidad del cliente (ALG-B04) |
| SEC-B02 | `match /book_collections/{collectionId}` (nuevo): misma regla limpia `allow read, write: if isAllowedUser() && isOwner(userId);` |
| SEC-B03 | El cliente solo construye rutas `users/{auth.uid}/…`; el repo lanza `SESSION_EXPIRED` si no hay sesión. Toda consulta exige `isAllowedUser()` (allowlist) además del owner. Sin acceso cruzado entre usuarios |

`isAllowedUser()`, `isOwner()` y **todos** los matches previos (movies,
movie_collections, series, series_collections, games, game_collections,
entries, …) se conservan intactos (REQ-F2 MODIFIED). La ausencia de
`isValid*()` es deliberada y sigue el patrón probado en `series` (SEC-S01) y
`games` (SEC-G01): los documentos combinan campos opcionales/nulos de tres
fuentes (Open Library, Google Books y usuario) y cualquier validación
restrictiva rompería la alta manual, el progreso parcial y los parches de la
ficha.

---

### UI (UI-B)

Textos visibles en español (`es-ES`), IDs estables (REQ-C2). Contenedor:
`#books-section` dentro de `#app-main`, inicialmente `hidden`.

| ID | Pantalla / componente | IDs estables | API usada |
|---|---|---|---|
| UI-B01 | Entrada de nav + sección con 3 pestañas (`role="tablist"`, `aria-selected`) | `nav-books` («Libros»), `books-section`, `books-tab-catalog` («Explorar catálogo»), `books-tab-library` («Mi Biblioteca»), `books-tab-collections` («Mis Estanterías»), `books-panel-catalog`, `books-panel-library`, `books-panel-collections` | — |
| UI-B02 | Barra de estadísticas superior (siempre visible, sobre las pestañas) | `books-stats`, `books-stats-read` («Leídos»), `books-stats-reading` («En lectura»), `books-stats-owned` («En propiedad»), `books-stats-pages` («Páginas leídas»), `books-stats-avg-user` («Mi nota media»), `books-stats-avg-external` («Nota media externa»; `title` «Media de Open Library / Google Books, en escala 0–10») | ALG-B01 |
| UI-B03 | Explorar catálogo: buscador instantáneo (debounce 300 ms, ≥2 chars, o ISBN de 10/13 dígitos) + rejilla de temáticas populares (chips) + sección de resultados; con resultados de búsqueda las temáticas se ocultan | `books-catalog-search`, `books-catalog-genres` (chips: «Ciencia ficción», «Fantasía», «Misterio», «Romance», «Historia», «Biografía», «Terror», «Poesía», «Filosofía», «Cómics», «Young adult», «Cocina», «Viajes», «Arte», «Ciencia»), `books-catalog-results`, `books-catalog-grid`, `books-catalog-empty` («Sin resultados para «X».»), `books-catalog-error`, `books-gb-warning` (`role="status"`: «Google Books no está configurado: se usa solo Open Library.») | API-B01, API-B02, API-B05 |
| UI-B04 | Tarjeta de libro (compartida catálogo/biblioteca) | `<article class="book-card">`: `book-card-open` (portada + título + autor + año), `book-card-add` (solo catálogo: alta inmediata con `status:"to_read"`; si ya está en biblioteca, botón desactivado con «En biblioteca»), `book-card-favorite` (solo biblioteca, `aria-pressed`, alterna `isFavorite`), `book-card-owned` (badge «En propiedad», solo si `owned`), `book-card-page` (solo biblioteca: actualización rápida de página), `book-card-progress` (barra `role="progressbar"` con `aria-valuenow`), badge de estado en español, `★ 4,3 (1.205)` de `externalRating`/`ratingsCount` si existen | API-B07, DB-B01 |
| UI-B05 | Mi Biblioteca: buscador + filtros + orden | `books-library-search`, `books-library-status` (opciones: «Todos», «Pendiente», «Leyendo», «Leído», «Abandonado», «Lista de deseos», «Favoritos»), `books-library-format` («Todos» + `FORMAT_LABELS`), `books-library-owned` («Todos», «En propiedad», «Sin propiedad»), `books-library-genre` («Todos» + géneros presentes, etiquetas `BOOK_GENRE_LABELS_ES`), `books-library-collection` («Todas» + nombres de estantería), `books-library-clear` («Limpiar filtros»), `books-library-sort` («Fecha de añadido», «Fecha de finalizado», «Progreso (%)», «Mi puntuación», «Nota externa», «Año de publicación», «Autor», «Título (A-Z)»; defecto «Fecha de añadido»), `books-library-count` («1 libro» / «N libros»), `books-library-grid`, `books-library-empty`, `books-library-error` | DB-B01, ALG-B02 |
| UI-B06 | Ficha `<dialog id="book-detail">` con dos bloques. **Catálogo**: `book-detail-cover`, `book-detail-title`, `book-detail-subtitle`, `book-detail-authors`, `book-detail-year`, `book-detail-publisher`, `book-detail-pages`, `book-detail-isbn` («ISBN-13: … · ISBN-10: …»), `book-detail-language`, `book-detail-series` («Saga {name} · Libro {n}», oculto si `seriesName == null`), `book-detail-genres`, `book-detail-description`, `book-detail-external-rating` («4,3 (1.205 valoraciones)»; «—» si no hay), `book-detail-ol-link` («Ver en Open Library», `target="_blank" rel="noopener noreferrer"`, oculto si `catalogUrl == null`). **Seguimiento**: `book-detail-status` (select de 5 estados), `book-detail-favorite` (`aria-pressed`), `book-detail-owned` (checkbox «Lo tengo»), `book-detail-format` (select «Sin especificar»/«Físico»/«Digital / Ebook»/«Audiolibro»), `book-detail-progress` (barra), `book-detail-current-page` (nº), `book-detail-total-pages` (nº), `book-detail-page-apply` («Actualizar página»), `book-detail-reread-count` («3 relecturas»), `book-detail-reread-inc` («+1 relectura»), `book-detail-started` (fecha), `book-detail-finished` (fecha), `book-detail-user-rating` (0–10 step 0.5), `book-detail-review` (textarea), `book-detail-spoilers` (checkbox «Mi reseña contiene spoilers»), `book-detail-tags` (coma-separado), `book-detail-collections` (checkbox por estantería), `book-detail-save` («Guardar»), `book-detail-refresh` («Actualizar datos»), `book-detail-delete` («Eliminar» con confirmación «¿Eliminar este libro de tu biblioteca?»), `book-detail-close` («Cerrar»), `book-detail-dirty-warning` («Cambios sin guardar»), `book-detail-spoiler-warning` («Contiene spoilers» + «Mostrar reseña») | API-B03, API-B04, DB-B01, ALG-B03, ALG-B06 |
| UI-B07 | Bloque «Notas y Citas» **dentro** de la ficha | `book-detail-notes` (sección), `book-detail-notes-heading` («Notas y Citas»), `book-detail-notes-count` («5 notas»), `book-detail-notes-filter` (opciones: «Todas», «Citas favoritas»), `book-detail-note-form`, `book-detail-note-page` (placeholder «Página», opcional), `book-detail-note-chapter` (placeholder «Capítulo o sección», opcional), `book-detail-note-quote` (placeholder «Cita textual», textarea), `book-detail-note-comment` (placeholder «Comentario personal», textarea), `book-detail-note-submit` («Guardar nota»), `book-detail-notes-list` (`article.note-row`), `book-detail-notes-empty` («Todavía no hay notas ni citas en este libro.»), `book-detail-notes-filter-empty` («No hay citas favoritas todavía.»), `book-detail-notes-error` («No se pudieron cargar las notas. Inténtalo de nuevo.», `role="alert"`), `book-detail-note-error` (validación: «Escribe una cita o un comentario.») | DB-B02, ALG-B08 |
| UI-B08 | Fila de nota/cita | `<article class="note-row">`: `note-row-page` («p. 42» o «Sin página»), `note-row-chapter`, `note-row-quote`, `note-row-comment`, `note-row-favorite` (estrella, `aria-pressed`), `note-row-delete` («Eliminar») | DB-B02, UI-B11 |
| UI-B09 | Mis Estanterías: crear / renombrar / describir / eliminar y entrar a filtrar | `books-collections-form`, `books-collection-name`, `books-collection-description`, `books-collection-submit` («Crear estantería»), `books-collections-list`, `books-collection-item` (nombre, «N libros», `books-collection-open`, `books-collection-rename`, `books-collection-delete`), `books-collections-empty` («Aún no tienes estanterías.») | DB-B03 |
| UI-B10 | Alta manual + avisos | `books-manual-open` («Añadir manualmente»), `books-manual-form`, `books-manual-title` (obligatorio), `books-manual-author`, `books-manual-isbn` (placeholder `978…`, opcional), `books-manual-pages` (opcional), `books-manual-year` (opcional), `books-manual-status` (select de 5 estados, defecto «Pendiente»), `books-manual-format` (select, defecto «Sin especificar»), `books-manual-submit` («Guardar libro»), `books-manual-error`; `books-isbn-error` («No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente.»); `books-error` (`role="alert"`) | REQ-B01, ALG-B05 |
| UI-B11 | Mapas de etiquetas (valor interno inglés → texto UI español) | Estado: `to_read`→«Pendiente», `reading`→«Leyendo», `read`→«Leído», `abandoned`→«Abandonado», `wishlist`→«Lista de deseos». Formato: `null`→«Sin especificar», `physical`→«Físico», `ebook`→«Digital / Ebook», `audiobook`→«Audiolibro». Propiedad: `true`→«Lo tengo», `false`→«No lo tengo». Géneros: `BOOK_GENRE_LABELS_ES` («Fiction»→«Ficción», «Science fiction»→«Ciencia ficción», «Fantasy»→«Fantasía», «Mystery and detective stories»→«Misterio», «Romance»→«Romance», «History»→«Historia», «Biography»→«Biografía», «Horror tales»→«Terror», «Poetry»→«Poesía», «Philosophy»→«Filosofía», «Comics and graphic novels»→«Cómics y novelas gráficas», «Young adult fiction»→«Young adult», «Science»→«Ciencia», «Cooking»→«Cocina», «Travel»→«Viajes», «Art»→«Arte», «Religion»→«Religión»; sin traducción ⇒ nombre literal). Exportados desde `booksState.js` como `STATUS_LABELS`, `FORMAT_LABELS`, `OWNED_LABELS`, `BOOK_GENRE_LABELS_ES`, `SORT_OPTIONS`, `CATALOG_SUBJECTS` (temáticas del catálogo con `{ id, labelEs, query }`) | DB-B01, UI-B03 |
| UI-B12 | Accesibilidad y codificación | Foco inicial en el título del diálogo, ESC cierra y devuelve foco al disparador; todo input/select con `<label>`; botones icono con `aria-label`; `aria-pressed` en favorito/propiedad/citas; errores en `role="alert"`; contraste AA; UTF-8 sin BOM y sin caracteres de reemplazo | NFR-B02, NFR-B03 |

---

### Logic (ALG-B)

| ID | Algoritmo | Regla |
|---|---|---|
| ALG-B01 | `computeBooksStats(books)` (puro) | `readCount` = nº `status=="read"`; `readingCount` = nº `status=="reading"`; `ownedCount` = nº `owned==true`; `totalPagesRead` = Σ `totalPages` de los `read` (0 si `totalPages == null`) **+** Σ `currentPage` de los `reading` (entero ≥0); `avgUserRating` = media de `userRating != null`, 1 decimal; `avgExternalRating` = media de `externalRating != null` **× 2** (escala 0–5 → 0–10), 1 decimal con redondeo comercial. Los campos se leen ya normalizados (ALG-B11), así que un doc heredado sin `currentPage`/`externalRating` cuenta como 0/`null` y nunca produce `NaN`. Vacío ⇒ todas las stats en «—» |
| ALG-B02 | `filterBooks` + `sortBooks` (puros) | **Servidor**: si el estado está fijado ⇒ 1 igualdad (`status`) o `isFavorite==true` (pseudofiltro «Favoritos») + ≤2 `array-contains` (`genreIds`, `collectionIds`); si el estado es `all` **no** hay igualdad y género/estantería se filtran **en cliente** (evita consultas de 2 `array-contains` sin igualdad, D-B10). **Cliente**: búsqueda sobre `title`+`subtitle`+`authors`+`seriesName` con `normalize("NFD")` + quitar marcas + minúsculas, e `isbn13`/`isbn10` con guiones y espacios eliminados; `format` (igualdad), `owned` (igualdad), `genre` (miembro de `genreIds`), `collection` (miembro de `collectionIds`). **Valor vs etiqueta de género**: el `select` guarda como **valor** el slug de `genreIds` y solo muestra la traducción de `BOOK_GENRE_LABELS_ES`; sin entrada en el mapa se muestra el nombre literal de `genres` (el filtro sigue funcionando). Orden **siempre en cliente**: `addedAt`/`finishedAt`/`progressPercent`/`userRating`/`externalRating`/`publishYear` DESC, `author` y `title` ASC con `Intl.Collator("es-ES")`; **nulls siempre al final**; desempate `title` ASC. Claves: `addedAt`, `finishedAt`, `progress`, `userRating`, `externalRating`, `publishYear`, `author`, `title` (8) |
| ALG-B03 | Progreso y transiciones (`computeProgressPercent`, `setCurrentPage`, `setStatus`, `incrementReread`) (puros salvo la escritura) | `computeProgressPercent(currentPage, totalPages)`: `totalPages == null` o `<= 0` ⇒ `null`; si no, `clamp(round(currentPage/totalPages*100), 0, 100)` con `currentPage` ausente ⇒ 0. `setCurrentPage(raw)`: entero ≥0; si `totalPages` es conocido y el valor lo supera ⇒ error «La página actual no puede superar las páginas totales.» y **no se guarda**. `setStatus("read")` desde estado ≠ `read`: `status="read"`, `currentPage=totalPages` (solo si `totalPages` es conocido), `progressPercent` recalculado (100), `finishedAt=ahora`; desde `read` (**idempotente**): solo se mantiene `status` — `finishedAt`, `currentPage` y `rereadCount` **no** cambian (AC-B13). `setStatus("reading")` desde cualquier estado ≠ `reading` con `startedAt==null`: `startedAt=ahora`. Salir de `read` a otro estado: solo cambia `status` (historial `finishedAt`/`currentPage` intacto). `incrementReread()`: `rereadCount+1` (tope 999), sin tocar fechas. `pageChange` desde tarjeta o ficha usa `setCurrentPage` y recalcula `progressPercent`. «Ahora» = `Timestamp` de la fecha local del cliente; `updatedAt` con `serverTimestamp()` |
| ALG-B04 | `parseUserRating(raw)` y `parsePageNumber(raw, totalPages)` (puros) | `parseUserRating`: acepta `«7,5»`/`«7.5»` → 7.5; vacío/`null` → `null`; fuera de 0–10 o no múltiplo de 0.5 ⇒ error «Introduce una nota entre 0 y 10, en medios puntos.», no se guarda. `parsePageNumber`: entero ≥0 (admite `«120»`); vacío ⇒ `null` sin error; fuera de rango ⇒ «Introduce un número de página válido.»; supera `totalPages` ⇒ mensaje de ALG-B03 |
| ALG-B05 | Resolución de claves y errores | Open Library: sin clave, siempre activa. `NETWORK`/`HTTP_429` → «No se pudo conectar con Open Library. Puedes añadir el libro manualmente.»; `HTTP_404` (detalle) → «Libro no encontrado en Open Library. Puedes añadirlo manualmente.»; `PARSE` → «Respuesta no válida de Open Library. Puedes añadir el libro manualmente.»; `ISBN_NOT_FOUND` → «No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente.» (UI-B10 `books-isbn-error`). Google Books: `NO_API_KEY` → aviso informativo `role="status"` «Google Books no está configurado: se usa solo Open Library.» (**sin** `role="alert"`, sin bloquear); `NETWORK`/`HTTP_429`/`PARSE` → se **ignoran silenciosamente** (Google es enriquecimiento); sus errores nunca rompen la búsqueda de Open Library. En todos los casos el alta manual sigue operativa |
| ALG-B06 | Caché de detalle de libro | La biblioteca se renderiza **solo** con los campos del doc (ninguna llamada externa). Al abrir la ficha: si el libro tiene ya `description != ""` **y** `externalRating != null` **o** es `source=="manual"`, no se llama a la red. Si falta algún metadato y el libro tiene `openLibraryKey`, se invocan API-B03 (+ API-B04 si hay `editionKey`) **una vez** y el resultado se guarda en el doc con `metadataCachedAt=ahora`. Si la recarga falla pero hay datos en el doc, se muestran esos datos + aviso en español. `book-detail-refresh` («Actualizar datos») fuerza la recarga. Las notas se cargan aparte, de forma perezosa (ALG-B08) |
| ALG-B07 | Caché de sesión de catálogo | `Map` de módulo con clave de URL normalizada para API-B01/B02/B05: máx. 50 entradas (se descarta la más antigua); `clearBooksCache()` lo vacía. Búsqueda con debounce 300 ms y mínimo 2 caracteres, **excepto** ISBN de 10/13 dígitos (sin guiones), que busca al llegar a la longitud mínima. Evita repetir peticiones dentro de la misma sesión (NFR-B04) |
| ALG-B08 | Notas (`loadNotes`, `addNote`, `toggleNoteFavorite`, `filterNotes`, `deleteNote`) | `loadNotes(bookId)`: se ejecuta **solo** al abrir la ficha (0 consultas al renderizar la biblioteca). `addNote`: valida que `quote` o `comment` no estén ambos vacíos (mensaje «Escribe una cita o un comentario.»), `pageNumber` con ALG-B04, `chapter` opcional (`""` si vacío), `isFavorite:false`, `createdAt=serverTimestamp()`; el filtro de UI es local: «Todas» muestra todas y «Citas favoritas» solo `isFavorite==true`. `toggleNoteFavorite` y `deleteNote` son escrituras inmediatas (fuera del bloque «Guardar» de la ficha) |
| ALG-B09 | Estanterías (`createCollection`, `renameCollection`, `deleteCollection`, `toggleBookCollection`) | `createCollection`: comprueba nombre duplicado por usuario antes de crear (error en español si existe); `renameCollection`/`updateCollection` con `updatedAt`. `deleteCollection`: borra la estantería y limpia su id de `collectionIds` de los libros afectados en `writeBatch` (≤400 ops). `toggleBookCollection(book, collectionId)` añade/quita con `arrayUnion`/`arrayRemove` y `updatedAt`. Una misma acción = exactamente una escritura (sin doble pulso duplicado) |
| ALG-B10 | `findDuplicateBook(snapshot, candidate)` (puro) | Devuelve el doc del snapshot que coincida por (1) `isbn13`, (2) `openLibraryKey`, (3) `googleBooksId`, (4) `titleNormalized` + `authorNormalized`. Solo se compara un criterio si `candidate` trae valor no nulo para él. Sin coincidencia ⇒ `null`. Orden estricto: el primer criterio que empate gana (D-B04) |
| ALG-B11 | `normalizeBookDoc(raw)` (puro) | Devuelve una copia con los campos heredados/ausentes completados por defecto, para que filtros, orden, stats y render nunca vean `undefined`/`NaN`: `status ?? "to_read"`, `owned ?? false`, `isFavorite ?? false`, `format ?? null`, `currentPage ?? 0`, `totalPages ?? null`, `progressPercent` (recalculado con ALG-B03), `rereadCount ?? 0`, `collectionIds ?? []`, `genres ?? []`, `genreIds ?? []` (recalculados desde `genres` si faltan), `tags ?? []`, `authors ?? []`, `authorNormalized` (recalculado), `titleNormalized` (recalculado desde `title`), `openLibraryKey ?? null`, `googleBooksId ?? null`, `isbn13 ?? null`, `isbn10 ?? null`, `seriesName ?? null`, `seriesIndex ?? null`, `coverUrl ?? null`, `catalogUrl ?? null`, `externalRating ?? null`, `ratingsCount ?? null`, `userRating ?? null`, `userReview ?? null`, `hasSpoilers ?? false`, `description ?? ""`, `addedAt ?? updatedAt ?? null`. **Solo lectura**: no escribe en Firestore; el backfill efectivo ocurre al primer `updateDoc` del repo (DB-B04, REQ-B17) |
| ALG-B12 | Escrituras inmediatas vs «Guardar» (`addFromCatalog`, `addManual`, `setBookStatus`, `setOwned`, `setFormat`, `applyPage`) | `addFromCatalog(item, snapshot)`: `findDuplicateBook` → si hay coincidencia, merge de metadatos sobre ese doc (sin tocar lo personal) y se devuelve su id; si no, doc nuevo con id `ol-…`/`gb-…`, `status:"to_read"`, `owned:false`, `format:null`, `currentPage:0`, `rereadCount:0`, `isFavorite:false`, `collectionIds:[]`, `addedAt/updatedAt`. `addManual(form)`: sin red, auto-ID, `source:"manual"` y estado/formato elegidos (defecto `to_read`/`null`). En la ficha se guardan **de inmediato**: estado, favorito, propiedad, formato, página (`applyPage`), relecturas y estanterías; rating, reseña, etiquetas y spoiler requieren «Guardar» con aviso `dirty-warning` (patrón D-M09/D-G13) |

---

## MODIFIED Requirements

### REQ-D2 (MODIFIED) — Navegación con las categorías

`#app-nav` conserva `aria-label="Navegación principal"` y contiene las entradas
estáticas de las categorías: «Películas» (`#nav-movies`), «Series»
(`#nav-series`), «Videojuegos» (`#nav-games`) y «Libros» (`#nav-books`, tipo
`button`, `aria-expanded`, `aria-controls`). Cada entrada alterna su sección de
forma **excluyente**: activar una sección oculta la(s) otra(s). El resto de la
nav sigue sin enlaces.

### REQ-D3 (MODIFIED) — Estado vacío condicional

`#app-empty` («Selecciona o añade una categoría para empezar») sigue visible al
entrar en `allowed`. Queda **oculto** mientras `#movies-section`,
`#series-section`, `#games-section` **o** `#books-section` estén visibles y
vuelve al pulsar de nuevo la categoría activa (toggle). El texto no cambia.

### REQ-F2 (MODIFIED) — Infraestructura: extensión puntual

`firebase.json`, `opencode.jsonc` y `.opencode/` no se tocan. Este cambio sí
**extiende** `firestore.rules` (SEC-B01/B02) y `firestore.indexes.json`
(DB-B05). No se elimina ningún match ni función auxiliar existente; el único
cambio sobre una regla previa es sustituir `match /books/{itemId}` por
`match /books/{document=**}`, conservando el mismo owner-only
(`isAllowedUser() && isOwner(userId)`) y **sin** añadir validaciones de campos.
La publicación sigue siendo manual: reglas por consola Firebase; índices con
`firebase deploy --only firestore:indexes` o consola.

---

## REMOVED Requirements

Ninguno. (Los requisitos del núcleo base y de los cambios `movies`, `series` y
`games` se conservan; solo se modifican REQ-D2, REQ-D3 y REQ-F2.)

---

## Acceptance criteria (BDD) — AC-B

- **AC-B01 (API-B05, ALG-B05):** Dado `GOOGLE_BOOKS_API_KEY = ""` en
  `js/config.js`, Cuando se abre «Explorar catálogo» y se escribe «Dune»,
  Entonces aparecen resultados de Open Library, `books-gb-warning` muestra
  «Google Books no está configurado: se usa solo Open Library.» con
  `role="status"`, **0 peticiones** a `googleapis.com`, cero excepciones sin
  capturar, y «Añadir manualmente» y el alta por ISBN siguen funcionando.
- **AC-B02 (API-B01):** Dada sesión con red, Cuando se escribe «1984» en el
  buscador del catálogo (debounce 300 ms, ≥2 caracteres), Entonces aparecen
  tarjetas con portada (o placeholder), título, autor y año.
- **AC-B03 (API-B02):** Dada la rejilla de temáticas, Cuando se pulsa el chip
  «Ciencia ficción», Entonces se muestran tarjetas de esa temática y, con una
  búsqueda activa, las temáticas se ocultan.
- **AC-B04 (API-B03, API-B04, REQ-B03):** Dada la ficha de una obra de Open
  Library, Cuando se abre el diálogo, Entonces se ven portada (o placeholder),
  título, subtítulo (si existe), autores, año de publicación, editorial, número
  de páginas, «ISBN-13: … · ISBN-10: …», idioma, «Saga {nombre} · Libro {n}»
  (solo si `seriesName != null`), géneros, sinopsis y «4,3 (1.205
  valoraciones)»; Dado un libro manual sin ISBN ni saga, Entonces esos bloques
  quedan ocultos (no muestran `null`, `undefined` ni guiones rotos).
- **AC-B05 (API-B07):** Dado un resultado con `cover_i = 8231856`, Cuando se
  renderiza, Entonces la portada apunta a
  `https://covers.openlibrary.org/b/id/8231856-L.jpg?default=false`; Dado un
  resultado sin `cover_i` pero con `isbn13`, Entonces usa
  `https://covers.openlibrary.org/b/isbn/{isbn13}-L.jpg?default=false`; sin
  ninguno de los dos, Entonces se muestra el placeholder de `css/books.css` y
  `<img>` no genera una petición rota.
- **AC-B06 (API-B, ALG-B05):** Dada una caída de red o error 429 de Open
  Library, Cuando se busca un título, Entonces se ve «No se pudo conectar con
  Open Library. Puedes añadir el libro manualmente.» y la app sigue operativa;
  con 404 en el detalle, Entonces «Libro no encontrado en Open Library. Puedes
  añadirlo manualmente.».
- **AC-B07 (API-B01):** Dado `books-catalog-search` con «978-0-451-52493-5»,
  Cuando se normaliza (sin guiones) y se busca, Entonces el resultado coincide
  con el libro cuyo `isbn13` es `9780451524935`.
- **AC-B08 (REQ-B01, ALG-B12):** Dado el alta manual con título «Libro local»,
  300 páginas y sin conexión, Cuando se pulsa «Guardar libro», Entonces aparece
  en la biblioteca con `source:"manual"`, `openLibraryKey:null`,
  `googleBooksId:null`, `totalPages:300`, `status:"to_read"` y **cero**
  llamadas a `fetch` de Open Library y de Google Books.
- **AC-B09 (DB-B01, DB-B04):** Dado un libro añadido desde Open Library con
  `openLibraryKey = "/works/OL27448W"`, Cuando se escribe, Entonces el doc id
  es `ol-OL27448W` y el campo `openLibraryKey` guarda `OL27448W` (sin prefijo);
  añadirlo de nuevo no crea un segundo documento. Dado un volumen de Google
  Books con id `abc123`, Entonces el doc id es `gb-abc123`.
- **AC-B10 (ALG-B10, DB-B04):** Dado un snapshot con A (`isbn13:
  "9780451524935"`), B (`openLibraryKey:"OL123W"`, sin ISBN) y C
  (`source:"manual"`, título «El nombre de la rosa», autor «Umberto Eco»),
  Cuando se añade un candidato con ese `isbn13`, Entonces se **actualiza** A;
  con otro `isbn13` pero `openLibraryKey:"OL123W"`, Entonces se actualiza B;
  con `openLibraryKey` desconocido pero `googleBooksId` de B, Entonces se
  actualiza B; sin ningún id, Entonces se empareja con C por
  `titleNormalized`+`authorNormalized`; y en cada caso **no** se crea ningún
  documento nuevo ni se pisan `status`/`userRating`.
- **AC-B11 (UI-B11):** Dados los cinco valores internos, Cuando se muestra cada
  libro, Entonces la etiqueta visible es «Pendiente», «Leyendo», «Leído»,
  «Abandonado» y «Lista de deseos» respectivamente, nunca el valor interno en
  inglés.
- **AC-B12 (ALG-B03, UI-B04, UI-B06):** Dado un libro con
  `currentPage:120` y `totalPages:300`, Cuando se renderiza, Entonces
  `progressPercent` es `40`, la barra de la tarjeta y la de la ficha marcan 40%
  (`aria-valuenow="40"`) y el texto muestra «40 %»; Dado `totalPages:null`,
  Entonces la barra no se muestra y no hay `NaN`.
- **AC-B13 (ALG-B03):** Dado un libro `reading` con `currentPage:150` y
  `totalPages:300`, Cuando se cambia el estado a «Leído», Entonces `status`
  pasa a `"read"`, `currentPage` a `300`, `progressPercent` a `100` y
  `finishedAt` es la hora actual; Dado un libro **ya** en `"read"` con
  `finishedAt` y `rereadCount:0`, Cuando se vuelve a elegir «Leído», Entonces
  `finishedAt`, `currentPage` y `rereadCount` **no** cambian (idempotente, sin
  relectura inventada).
- **AC-B14 (ALG-B03):** Dado `totalPages:0` o `totalPages:null`, Cuando se
  calcula el progreso, Entonces `progressPercent` es `null` y las
  estadísticas/la tarjeta no muestran `NaN`; Dado `currentPage:500` con
  `totalPages:300`, Cuando se intenta guardarlo, Entonces no se guarda y se
  muestra «La página actual no puede superar las páginas totales.».
- **AC-B15 (UI-B06, REQ-B07):** Dado un libro sin propiedad, Cuando se marca
  «Lo tengo», Entonces `owned` queda en `true` y la tarjeta muestra el badge
  «En propiedad»; Cuando se elige «Digital / Ebook» en el formato, Entonces se
  persiste `format:"ebook"` y al reabrir la ficha el select sigue en «Digital /
  Ebook».
- **AC-B16 (ALG-B04):** Dado `book-detail-user-rating`, Cuando se introduce
  «7,5», Entonces se guarda `userRating:7.5`; Cuando se introduce «11» o
  «0,3», Entonces no se guarda y aparece «Introduce una nota entre 0 y 10, en
  medios puntos.».
- **AC-B17 (UI-B06):** Dada una reseña con `hasSpoilers:true`, Cuando se abre
  la ficha, Entonces la reseña está oculta tras «Contiene spoilers» y «Mostrar
  reseña» la revela; al desmarcar la casilla se muestra directamente.
- **AC-B18 (UI-B04, UI-B06):** Dado un libro en biblioteca, Cuando se pulsa el
  favorito de la tarjeta o el de la ficha, Entonces `isFavorite` queda en `true`
  en Firestore y el icono sigue activo tras recargar la página.
- **AC-B19 (ALG-B03):** Dado un libro con `rereadCount:0`, Cuando se pulsa «+1
  relectura», Entonces `rereadCount` pasa a 1 y la ficha muestra «1
  relecturas»; con `rereadCount:999`, Entonces el contador no sube (techo 999)
  y las fechas `startedAt`/`finishedAt` no cambian.
- **AC-B20 (DB-B02, ALG-B08):** Dado el formulario de «Notas y Citas» con
  página «42», capítulo «Capítulo 3», cita «…» y comentario «…», Cuando se
  pulsa «Guardar nota», Entonces existe un doc en
  `users/{uid}/books/{bookId}/notes/{noteId}` con `pageNumber:42`,
  `chapter:"Capítulo 3"`, `quote`, `comment`, `isFavorite:false` y
  `createdAt` presente, y la lista lo muestra con «p. 42» y «Capítulo 3».
- **AC-B21 (UI-B07, UI-B08, ALG-B08):** Dadas 3 notas (2 con
  `isFavorite:true`), Cuando se pulsa la estrella de una nota, Entonces su
  `isFavorite` conmuta y persiste; Cuando se selecciona «Citas favoritas»,
  Entonces solo se listan las 2 favoritas (con «No hay citas favoritas
  todavía.» si no hay ninguna); cuando se vuelve a «Todas», Entonces se listan
  las 3.
- **AC-B22 (SEC-B01, DB-B02):** Dada una nota sin página (`pageNumber:null`) y
  con `chapter:""`, Cuando se escribe, Entonces la regla la acepta (sin
  validaciones restrictivas) y la fila muestra «Sin página».
- **AC-B23 (UI-B09, DB-B03, ALG-B09):** Dadas las estanterías «Clásicos
  pendientes» y «Ciencia ficción», Cuando un libro se asigna a ambas y otro
  solo a la primera, Entonces el filtro por estantería lista exactamente esos
  libros en cada caso (un libro puede estar en varias a la vez); Cuando se
  elimina una estantería, Entonces desaparece de «Mis Estanterías» y su id
  desaparece de `collectionIds` de sus libros; Cuando se intenta crear otra con
  el mismo nombre, Entonces no se duplica y se muestra un aviso en español.
- **AC-B24 (UI-B01, REQ-D2 (MOD), REQ-D3 (MOD)):** Dada la sesión en
  `allowed`, Cuando se pulsa «Libros», Entonces `#app-empty` se oculta,
  `#movies-section`, `#series-section` y `#games-section` quedan ocultos y se
  muestran las tres pestañas de Libros; Cuando se pulsa de nuevo, Entonces
  vuelve `#app-empty` con su texto original.
- **AC-B25 (UI-B01):** Dada la sección Libros visible, Cuando se pulsa cada
  pestaña, Entonces su panel se muestra con `aria-selected="true"` y los otros
  dos quedan ocultos con `aria-selected="false"`.
- **AC-B26 (ALG-B02):** Dada una biblioteca con varios libros, Cuando se
  combinan estado «Leyendo» + formato «Digital / Ebook» + «En propiedad» +
  género «Ciencia ficción» + la estantería «Lecturas 2026», Entonces solo se
  listan los que cumplen los cinco; «Limpiar filtros» restaura la lista
  completa.
- **AC-B27 (ALG-B02):** Dada una biblioteca con un libro cuya saga es «Saga
  de los Errantes» y otro con ISBN `9788497592550`, Cuando se escribe
  «Errantes» en `books-library-search`, Entonces aparece el primero; Cuando se
  escribe «978-84-9759-255-0», Entonces aparece el segundo (guiones ignorados);
  borrando el buscador se restaura la lista completa.
- **AC-B28 (ALG-B02):** Dada una biblioteca con «Cien años de soledad» y libros
  sin `userRating`/`externalRating`, Cuando se ordena por «Título (A-Z)» o
  «Autor», Entonces el orden respeta la colación `es-ES`; Cuando se ordena por
  «Progreso (%)», «Mi puntuación» o «Nota externa», Entonces ningún libro
  desaparece y los que no tienen dato quedan al final; existen exactamente 8
  claves de orden.
- **AC-B29 (ALG-B01):** Dados A (`read`, `totalPages:400`, `owned:true`,
  `userRating:9.0`, `externalRating:4.5`), B (`reading`,
  `currentPage:120` de 300, `owned:false`, `userRating:null`,
  `externalRating:null`) y C (`to_read`, `totalPages:null`), Cuando se carga la
  barra de estadísticas, Entonces: «Leídos»=1, «En lectura»=1, «En
  propiedad»=1, «Páginas leídas»=520 (400 de A + 120 de B), «Mi nota media»=9,0
  y «Nota media externa»=9,0 (4,5×2; B y C excluidos al no tener dato).
- **AC-B30 (SEC-B01, SEC-B02, SEC-B03):** Dado el usuario A autenticado,
  Cuando intenta leer o escribir `users/{uid_B}/books`,
  `users/{uid_B}/books/{id}/notes/{nota}` o `users/{uid_B}/book_collections`,
  Entonces Firestore responde `permission-denied` y la UI no muestra datos de
  otros usuarios.
- **AC-B31 (SEC-B01):** Dada la regla de `books`, Cuando se escribe un
  documento con `pageNumber:null`, `format:null`, `userRating:null`,
  `userReview:""`, `status:"wishlist"` o campos personales ausentes, Entonces
  la escritura se acepta (sin validaciones restrictivas); idem para un doc de
  `notes` con `chapter:""`. La validación de formato (0–10, longitudes) la
  aplica el cliente.
- **AC-B32 (ALG-B06):** Dado un libro con descripción, valoración externa y
  `metadataCachedAt` de hace 5 días, Cuando se reabre su ficha, Entonces
  `fetchOpenLibraryWorkDetail` **no** se invoca (0 peticiones a
  `openlibrary.org` al reabrir); Cuando se pulsa «Actualizar datos», Entonces
  se invoca exactamente una vez y `metadataCachedAt` se actualiza. Dado un
  libro manual, Cuando se abre su ficha, Entonces hay 0 peticiones externas.
- **AC-B33 (UI-B12, NFR-B03):** Dados los ficheros del cambio, Cuando se
  inspeccionan, Entonces están en UTF-8 sin BOM, con tildes y eñe correctas,
  todos los IDs de UI-B01..B10 presentes en `index.html` y cero errores de
  consola al cargar.
- **AC-B34 (UI-B12, NFR-B02):** Dado `#book-detail` con la sección de notas,
  Cuando se abre con teclado, Entonces el foco inicial está en el título, Tab
  recorre controles con `<label>`/`aria-label` y anillo de foco visible, y ESC
  cierra devolviendo el foco al disparador; Cuando se pasa axe/Lighthouse sobre
  `#books-section`, Entonces hay 0 violaciones `color-contrast`/`label`/
  `focus-order`.
- **AC-B35 (ALG-B12):** Dados rating, reseña y etiquetas modificados sin pulsar
  «Guardar», Cuando el aviso `book-detail-dirty-warning` («Cambios sin
  guardar») está visible y se pulsa «Cerrar», Entonces los cambios no se
  persisten y al reabrir la ficha se ven los valores guardados previamente;
  cambio de estado, favorito, propiedad, formato, página, relecturas o
  estantería, Entonces se guardan **sin** «Guardar».
- **AC-B36 (REQ-B17, ALG-B11, DB-B04):** Dado un documento heredado de la
  colección `books` creado por una versión previa sin `status`, `genreIds`,
  `collectionIds`, `progressPercent`, `currentPage`, `rereadCount`, `owned` ni
  `format`, Cuando se carga la biblioteca, Entonces `normalizeBookDoc`
  (ALG-B11) devuelve una copia con los valores por defecto
  (`status:"to_read"`, `collectionIds:[]`, `currentPage:0`, `rereadCount:0`,
  `owned:false`, `progressPercent` coherente) y el render, los filtros, el
  orden y `computeBooksStats` muestran el libro **sin `undefined` ni `NaN`**;
  Cuando ese documento se escribe por primera vez, Entonces el backfill
  persiste esos campos en esa misma escritura (DB-B04).
- **AC-B37 (UI-B10):** Dado `books-manual-form` con título vacío, Cuando se
  pulsa «Guardar libro», Entonces no se escribe nada y `books-manual-error`
  muestra un aviso en español; Dado título «Relatos», 180 páginas, estado
  «Leyendo» y formato «Físico», Entonces el doc resultante tiene esos valores.
- **AC-B38 (UI-B04, ALG-B12):** Dada una tarjeta de catálogo de un libro que
  no está en la biblioteca, Cuando se pulsa «Añadir», Entonces el libro aparece
  en «Mi Biblioteca» con `status:"to_read"` y el botón pasa a estar desactivado
  con «En biblioteca»; Dado uno ya presente, Entonces no se crea un segundo
  documento.
- **AC-B39 (ALG-B08):** Dada la biblioteca con 30 libros, Cuando se navega por
  las pestañas y las tarjetas, Entonces no se emite ninguna consulta a la
  subcolección `notes`; Cuando se abre la ficha de un libro, Entonces se carga
  **una única** consulta de `notes` y al reabrir la misma ficha se reutiliza el
  resultado de la sesión.
- **AC-B40 (ALG-B03, UI-B04):** Dada una tarjeta en «Mi Biblioteca» con
  `book-card-page`, Cuando se introduce «150» y se confirma, Entonces
  `currentPage` pasa a 150, `progressPercent` se recalcula y la barra de la
  tarjeta se actualiza sin recargar la página; Cuando se introduce «-1», Entonces
  no se guarda y se muestra el mensaje de ALG-B04.
- **AC-B41 (ALG-B01):** Dada una biblioteca vacía, Cuando se carga la sección,
  Entonces cada casilla de estadísticas muestra «—» (no `0` como número roto ni
  `NaN`).
- **AC-B42 (API-B05, ALG-B05):** Dada `GOOGLE_BOOKS_API_KEY` con valor y una
  búsqueda cuyo resultado de Open Library carece de `ratings_average`,
  Cuando se muestra la tarjeta, Entonces `externalRating`/`ratingsCount`
  llegan desde Google Books (p. ej. «4,6 (3.412 valoraciones)»); Dado el mismo
  caso con la clave vacía, Entonces se muestra «—» sin errores y sin peticiones
  a `googleapis.com`.

---

## Non-functional

| ID | Categoría | Límite medible |
|---|---|---|
| NFR-B01 | Rendimiento | Filtrado + orden + stats de 500 documentos ≤100 ms en portátil medio; render inicial de la sección ≤1 s. **Done-when**: benchmark con 500 documentos sintéticos registra p95 ≤100 ms y la sección queda visible ≤1 s tras pulsar «Libros»; ambos valores anotados en el PR |
| NFR-B02 | Accesibilidad | Diálogo con foco inicial en el título, ESC cierra y restaura el foco; todos los controles con `<label>` o `aria-label`; contraste AA (WCAG 2.1: ≥4,5:1 texto normal, ≥3:1 texto grande, iconos de control y anillo de foco). **Done-when**: axe/Lighthouse sobre `#books-section` y `#book-detail` con 0 violaciones `color-contrast`/`label`/`focus-order` y prueba de teclado (Tab + ESC) documentada en el PR (AC-B34) |
| NFR-B03 | Codificación | UTF-8 sin BOM en todos los ficheros tocados; `<meta charset="UTF-8">` intacto; cero caracteres de reemplazo; UI en `es-ES` con tildes y eñe |
| NFR-B04 | Cuota y red | Open Library sin clave: debounce 300 ms y mínimo 2 caracteres (ISBN 10/13 exceptuado), caché de sesión ≤50 entradas, 1 petición de detalle por libro con `metadataCachedAt`, timeout 10 s, catálogo solo página 1. **Done-when**: una misma búsqueda repetida dentro de la sesión produce 1 petición y reabrir 10 fichas cacheadas produce 0 peticiones a `openlibrary.org` |
| NFR-B05 | Arquitectura | Cero dependencias nuevas; ESM nativos sin build; solo `js/firebase.js` importa URLs de CDN; `js/movies/*`, `js/series/*`, `js/games/*` y `js/books/*` no se importan entre sí; dentro de `js/books/` solo `booksView.js` orquesta. **Done-when**: `package.json` sin `dependencies` nuevas, `rg "cdn\.jsdelivr|gstatic" js/books/` da 0 coincidencias y cada módulo carga con `node --input-type=module` sin error |
| NFR-B06 | Consistencia de escritura | El borrado de un libro incluye su subcolección `notes` y la limpieza de estanterías en `writeBatch` con ≤400 escrituras por lote; los contadores/recuentos se recalculan, nunca se incrementan a ciegas. **Done-when**: borrar un libro con 5 notas produce exactamente 1 lote y `collectionIds` queda limpio tras eliminar su estantería |
| NFR-B07 | Tests | `node --experimental-test-module-mocks --test "tests/books/*.test.mjs"` en verde, sin dependencias externas (solo `node:test`/`node:assert`), siguiendo el patrón de `tests/games/`. **Done-when**: el comando anterior pasa en local y las suites citan los AC de su fila en `tasks.md` |

---

## Decisions and open questions

- **D-B01 — Clave de Google Books en `js/config.js`.**
  `GOOGLE_BOOKS_API_KEY` **ya existe** en `js/config.js:47`, única localización
  de la clave: T-B02 **no crea la constante ni cambia su valor**, solo verifica
  su presencia y revisa/añade el comentario de origen (Google Cloud Console →
  Credentials, restricción por HTTP referrer) y la degradación si queda vacía.
  Si está vacía ⇒ `isGoogleBooksConfigured()==false`, 0 peticiones a
  `googleapis.com`, aviso informativo `books-gb-warning` y el catálogo sigue
  siendo 100 % funcional con Open Library + alta manual (AC-B01).
- **D-B02 — Open Library como fuente primaria, Google Books como
  enriquecimiento.** Open Library no necesita clave ni registro: es la fuente
  de verdad (metadatos, portadas, `externalRating`). Google Books solo aporta
  campos que Open Library no tiene en esa obra (valoraciones, nº de páginas,
  portada de respaldo) y sus errores se tragan en silencio: nunca muestran
  `alert` ni bloquean la búsqueda (AC-B42).
- **D-B03 — Identidad de documento.** `ol-${openLibraryKey}` (obra Open
  Library normalizada sin `/works/`), `gb-${googleBooksId}` (volumen Google) o
  auto-ID de Firestore en el alta manual. El orden de atribución de id
  respetará la fuente declarada en `source`; `source` y el id son inmutables
  tras un merge (AC-B09).
- **D-B04 — Orden de deduplicado.** Contra el snapshot ya cargado:
  `isbn13` → `openLibraryKey` → `googleBooksId` → `titleNormalized` +
  `authorNormalized`. Precondición: la biblioteca se carga antes de poder
  añadir (la vista lo garantiza). El orden es estricto y determinista para que
  sea testeable (AC-B10).
- **D-B05 — Sagas desde la edición.** `seriesName`/`seriesIndex` se leen
  defensivamente del payload de edición (`series`, `series_position` /
  `series_index`) y del resultado de búsqueda (`series`); Open Library no
  garantiza estos campos en todas las obras ⇒ `null` es un estado válido y la
  ficha oculta el bloque «Saga» (AC-B04).
- **D-B06 — Portadas sin roturas.** `covers.openlibrary.org` se pide con
  `?default=false` para que una portada inexistente devuelva 404 y el
  `onerror`/placeholder local pinte la caja vacía; el orden de resolución es
  `cover_i` → ISBN-13 → ISBN-10 → placeholder (AC-B05).
- **D-B07 — `progressPercent` persistido y recalculado.** El porcentaje se
  guarda en el documento (descripción autocontenida y orden barato en cliente)
  y se recalcula en **cada** escritura de `currentPage`/`totalPages` y en el
  backfill: nunca se incrementa a ciegas ni se lee de un doc antiguo sin
  recalcular (AC-B12, AC-B36).
- **D-B08 — `genreIds` (slug) + `genres` (texto).** `genres` guarda las
  materias de catálogo tal cual (para mostrarlas en la ficha, en inglés) y
  `genreIds` guarda su slug normalizado (`"science-fiction"`): el filtro de
  género y los 6 índices compuestos usan `genreIds` (DB-B05), mientras la
  etiqueta del `select` se traduce con `BOOK_GENRE_LABELS_ES` y cae al nombre
  literal de `genres` si no hay traducción.
- **D-B09 — Escala de la nota externa.** La tarjeta y la ficha muestran
  `externalRating` en su escala original 0–5 («4,3 (1.205 valoraciones)»), y la
  barra de estadísticas la normaliza ×2 a 0–10 para compararla con
  `userRating` (patrón de AC-G28). Solo media, con redondeo comercial a 1
  decimal (AC-B29).
- **D-B10 — Filtros al servidor.** Solo van al servidor la igualdad de `status`
  (o `isFavorite==true`) + ≤2 `array-contains` (`genreIds`, `collectionIds`);
  con estado `all`, género y estantería se filtran en cliente (una consulta con
  2 `array-contains` y sin igualdad no necesita índice compuesto y su uso es
  evitable); formato, propiedad, búsqueda y **todo** el orden van al cliente
  (mismo motivo que D-M07/D-S07/D-G10: evitar la explosión de índices y no
  excluir documentos con campos nulos).
- **D-B11 — Normalización de documentos heredados.** Los documentos creados
  por versiones previas de la app pueden carecer de campos nuevos. En vez de un
  script de migración se normaliza en **lectura** (`normalizeBookDoc`,
  ALG-B11) y el backfill efectivo ocurre en la primera escritura sobre ese
  documento (DB-B04): filtros, orden, estadísticas y render nunca ven
  `undefined`/`NaN` (AC-B36), no se reescriben documentos que el usuario no
  toca y la degradación es reversible en cliente.
- **D-B12 — Guardado en la ficha.** Estado, favorito, propiedad, formato,
  página, relecturas y estanterías se guardan de inmediato; rating, reseña,
  etiquetas y spoiler requieren «Guardar» con aviso `dirty-warning` (patrón
  D-M09/D-G13). Las notas y estanterías se gestionan fuera del bloque
  «Guardar» y se guardan inmediatamente (AC-B35).
- **D-B13 — Valores por defecto.** Alta desde catálogo ⇒ `to_read`;
  alta manual ⇒ estado elegido en el formulario (defecto `to_read`) y
  `format:null` («Sin especificar»), porque el formato desconocido no debe
  inventarse; `owned:false` salvo que el usuario lo marque.
- **D-B14 — Notas en subcolección.** Las citas viven en
  `books/{bookId}/notes/{noteId}` y no en el documento del libro: un libro con
  200 citas no debe inflar su doc ni violar el límite de 1 MB, y el filtro
  «Citas favoritas» se aplica en cliente sobre la única consulta de la
  subcolección (AC-B20..AC-B22, NFR-B06).
- **D-B15 — «Páginas leídas» acumuladas.** Σ `totalPages` de los libros en
  `read` + Σ `currentPage` de los `reading`: mide páginas realmente leídas; los
  libros sin `totalPages` conocidos aportan 0 en la parte de leídos (los
  `reading` aportan su `currentPage` aunque no tengan total) y nunca generan
  `NaN` (AC-B29).
- **Q-B01 — Cobertura de valoraciones de Open Library.** Muchas obras no tienen
  `ratings_average`/`ratings_count`: con clave de Google Books se intenta
  completar (AC-B42); sin clave se muestra «—». El delta no exige cobertura
  mínima de la fuente.
- **Q-B02 — Cuota/CORS de Open Library y portadas.** Open Library declara
  CORS abierto y no exige clave; verificar en la primera ejecución la latencia
  de `covers.openlibrary.org` (NFR-B04). Si la cuota o el CORS fallasen, el
  punto único de red a tocar es `booksApiClient.js` (D-B02).
- **Q-B03 — Tests de vista.** ¿Añadir una suite `booksView.test.mjs` (como
  `tests/series/t-s06/t-s07`) en un cambio posterior? Este delta incluye suites
  de cliente, estado, repositorio y un AC de navegación.
