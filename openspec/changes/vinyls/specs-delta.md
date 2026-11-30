# specs-delta — Cambio «vinyls» (Vinilos)

Base: `specs/00-overview.md`. Namespace de este cambio: `*-V*`. Los requisitos
MODIFIED conservan su ID base (`REQ-D2`, `REQ-D3`, `REQ-F2`). Textos
explicativos en español; identificadores, campos y valores internos en inglés.

---

## ADDED Requirements

### Resumen (REQ-V)

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-V01 | Integración doble de catálogo: **Discogs API** (`DISCOGS_TOKEN` opcional en `js/config.js`; con el token vacío **0 peticiones** a `api.discogs.com`) + **MusicBrainz API** (`ws/2/release`, sin clave, cola serializada ≥1000 ms) como respaldo automático + **Cover Art Archive** para portadas de MusicBrainz + alta manual por formulario, siempre operativa sin red | must |
| REQ-V02 | Catálogo: búsqueda por texto libre (`q`), nº de catálogo (`catno`) o código de barras (`barcode`) según ALG-V03, y ficha detallada del lanzamiento | must |
| REQ-V03 | Metadatos completos en tarjeta y ficha: portada (placeholder limpio si no hay), `artist`, `title`, `releaseYear`, `label`, `catalogNumber`, `barcode`, `vinylFormat`, `rpm`, `country`, `genres` y **tracklist** importado (`position`, `title`, `duration`) | must |
| REQ-V04 | Estrategia de deduplicado explícita antes de escribir en Firestore: doc id `dg-${discogsReleaseId}` (Discogs), `mb-${mbid}` (MusicBrainz) o auto-ID manual; dedup contra el snapshot por `barcode` → `discogsReleaseId` → `mbid` → `artistNormalized`+`titleNormalized` | must |
| REQ-V05 | Repositorio personal en `users/{uid}/vinyls/{vinylId}` con caché de metadatos (biblioteca sin llamadas externas), normalización defensiva de documentos heredados y backfill en la primera escritura | must |
| REQ-V06 | Estados de posesión `owned\|wishlist\|ordered\|sold` (valor interno inglés, etiqueta UI «En colección»/«Lista de deseos»/«Pedido / En camino»/«Vendido») + interruptor de favorito (`isFavorite`) desde tarjeta y ficha | must |
| REQ-V07 | Inventario económico: `acquiredAt` (`YYYY-MM-DD \| null`, hoy por defecto al pasar a `owned` si estaba vacío), `purchasePrice` (`number \| null`, decimal ≥0), `currency` (defecto `"EUR"`) y `estimatedValue` (`number \| null`) | must |
| REQ-V08 | Estado físico estándar **Goldmine** `conditionMedia`/`conditionSleeve` (`"" \| M \| NM \| VG+ \| VG \| G+ \| G \| F \| P`) con selects en ficha y editor, más `rpm` (33 \| 45 \| 78) y `vinylFormat` (`LP \| 2xLP \| 12" \| 7" \| EP`) | must |
| REQ-V09 | Tracklist embebido en el documento (`tracklist: { position, title, duration, isFavoriteTrack }[]`), visible en la ficha con marca de pista favorita y edición desde el editor (añadir/eliminar o pegar listado por líneas) | must |
| REQ-V10 | Valoración y reseña propias: `userRating` (0–10 con medios puntos), `userReview`, `tags: string[]`; **sin** valoraciones externas de Discogs (fuera de alcance, D-V17) | must |
| REQ-V11 | Subcolección `users/{uid}/vinyls/{vinylId}/notes/{noteId}`: notas de escucha, prensaje y origen con `category` (`pressing\|purchase\|listening` → «Sonido / Prensaje», «Compra / Origen», «Escucha / General»), `trackRef` opcional (p. ej. `"A2"`), `content`, `isPinned`, `createdAt`; bloque «Notas del Vinilo» dentro de la ficha | must |
| REQ-V12 | Estanterías propias (`vinyl_collections`: `name`, `description`, `createdAt`, `updatedAt`) con multi-asignación (`collectionIds: string[]`) y filtrado de la colección por estantería | must |
| REQ-V13 | Sección con 3 pestañas: «Explorar catálogo», «Mi Colección» y «Mis Estanterías», accesible desde la navegación principal (`#nav-vinyls`) | must |
| REQ-V14 | Búsqueda instantánea en la colección (artista, título, sello, nº de catálogo, código de barras o canción del tracklist) + filtros combinables (estado con `all`/`favorites`, `vinylFormat`, década 1960s–2020s, estantería) + 7 claves de orden | must |
| REQ-V15 | Barra de estadísticas rápidas: totales `owned`/`wishlist`, inversión total (Σ `purchasePrice` de `owned`), precio medio en euros, disco más caro, total de canciones y mi nota media | must |
| REQ-V16 | Reglas/índices Firestore limpios (owner-only sin validaciones restrictivas), arquitectura modular `js/vinyls/` sin frameworks, ESM nativos y UTF-8 sin BOM | must |
| REQ-V17 | Tests automatizados en `tests/vinyls/*.test.mjs` ejecutables con `node --test` (patrón de `tests/books/`, con `mock.module`) | must |
| REQ-V18 | Alta manual y edición completa por formulario (`vinyl-edit`): previsualización de portada en vivo, soporte opcional de archivo de imagen convertido a Data URL ligero (≤900 KB, ALG-V13) y editor de canciones del tracklist | must |
| REQ-V19 | Lectura tolerante de documentos heredados de la colección `vinyls` (creados por versiones previas sin `ownershipStatus`, `tracklist`, `collectionIds`, `decadeId`…): normalización en cliente con valores por defecto, sin migración forzada y sin `NaN` en estadísticas | must |

---

### API — Cliente Discogs + MusicBrainz + Cover Art Archive (API-V)

**Un único punto de red** de la categoría: `js/vinyls/vinylsApiClient.js`
(no importa URLs de CDN, cumple REQ-C1). Discogs solo se usa si
`DISCOGS_TOKEN` no está vacía; MusicBrainz no requiere clave y siempre está
disponible.

**Discogs (opcional)** — base `https://api.discogs.com`, cabecera
`Authorization: Discogs token={DISCOGS_TOKEN}` y `User-Agent` propio:

| ID | Método | Path | Request (query) | Response | Errores |
|---|---|---|---|---|---|
| API-V01 | GET | `/database/search` | `type=release`, `per_page=20`, `page=1` y **exactamente uno** de `q={texto}` / `catno={valor}` / `barcode={dígitos}` según el enrutado de ALG-V03 | `DiscogsSearchResult[]` (`results[]`: `id`, `title`, `year`, `country`, `label[]`, `format[]`, `genre[]`, `style[]`, `catno`, `cover_image`, `thumb`, `barcode[]`) | `NO_TOKEN` (sin red), `NETWORK`, `HTTP_401`, `HTTP_429`, `PARSE` |
| API-V02 | GET | `/releases/{releaseId}` | — | `DiscogsReleaseDetail` | ídem + `HTTP_404` (**404 ⇒ payload parcial tolerante**, la ficha sigue montándose con lo cargado en la búsqueda) |

**MusicBrainz (siempre disponible)** — base `https://musicbrainz.org/ws/2`,
`fmt=json`, `limit=20`, `User-Agent: PersonalTracker/{APP_VERSION}`. Todas las
peticiones pasan por una **cola serializada** que garantiza ≥1000 ms entre
lanzamientos (política 1 req/s, D-V16):

| ID | Método | Path | Request (query) | Response | Errores |
|---|---|---|---|---|---|
| API-V03 | GET | `/release` | `query={texto}` o `query=barcode:{dígitos}` o `query=catno:{valor}` (mismo enrutado que API-V01), `fmt=json`, `limit=20` | `MusicBrainzSearchResult[]` (`releases[]`: `id` (mbid), `title`, `artist-credit`, `date`, `label-info[]`, `country`, `cover-art-archive`) | `NETWORK`, `HTTP_429`, `PARSE` |
| API-V04 | GET | `/release/{mbid}` | `inc=recordings+artist-credits+labels+media`, `fmt=json` | `MusicBrainzReleaseDetail` | ídem + `HTTP_404` (404 ⇒ payload parcial tolerante) |

**Portadas, predicados y utilidades** (sin petición propia del cliente salvo
API-V07):

| ID | Método | Path / firma | Response |
|---|---|---|---|
| API-V05 | — | `https://coverartarchive.org/release/{mbid}/front-500` (solo se construye la URL; el `<img>` la pide y el 404 la degrada a placeholder) | `string \| null` (`null` si no hay `mbid`) |
| API-V06 | — | `isDiscogsConfigured(): boolean` (`DISCOGS_TOKEN.trim() !== ""`) · `isMusicBrainzConfigured(): boolean` (siempre `true`) · `clearVinylsCache(): void` | `boolean` / `void` |
| API-V07 | — | `attachCoverDataUrl(file: File): Promise<string \| null>`: redimensiona a 500×500 JPEG (canvas, calidad 0,8) y devuelve la Data URL si pesa ≤900 KB; `null` si el archivo no es imagen, falla el redimensionado o no baja de 900 KB tras comprimir (D-V15) | `string \| null` |

**Fallback automático** (ALG-V03): `searchVinyls(query)` llama primero a
API-V01 si `isDiscogsConfigured()`; cualquier error de Discogs
(`NETWORK`/`HTTP_401`/`HTTP_429`/`PARSE`) **se traga en silencio** y se consulta
API-V03; si MusicBrainz también falla, la búsqueda termina con el error de
MusicBrainz y la UI muestra el aviso en español (ALG-V05). `fetchDiscogsRelease`
y `fetchMusicBrainzRelease` devuelven `null` en 404 (payload parcial tolerante).

Contratos TypeScript (`js/vinyls/vinylsApiClient.js`):

```ts
export type VinylsErrorCode =
  | "NO_TOKEN" | "NETWORK" | "HTTP_401" | "HTTP_404" | "HTTP_429" | "PARSE";
export class VinylsApiError extends Error { readonly code: VinylsErrorCode; }

export interface TracklistEntry {
  position: string | null;     // "A1", "B2", "1", null si no viene
  title: string;               // ≤200, obligatorio
  duration: string | null;     // "3:45" o "3:45.500", null si no viene
  isFavoriteTrack: boolean;    // false por defecto (solo local)
}

export interface VinylCatalogItem {
  source: "discogs" | "musicbrainz";
  discogsReleaseId: string | null;   // String(results[].id)
  mbid: string | null;               // releases[].id
  artist: string;                    // Discogs title "Artist - Title" → artista / MusicBrainz artist-credit[0].name
  title: string;                     // resto del título / release title
  releaseYear: number | null;        // year / date → año, null si no
  label: string | null;              // label[0] / label-info[0].label.name
  catalogNumber: string | null;      // catno / label-info[0].catno
  vinylFormat: string | null;        // format[0] / media[0].format → normalizado a DB-V01
  country: string | null;
  genres: string[];                  // genre[] + style[] / sin equivalentes fiables ⇒ []
  coverUrl: string | null;           // cover_image (Discogs) / API-V05 (MusicBrainz)
  barcode: string | null;            // barcode[0] / release barcode, sin espacios ni guiones
  catalogUrl: string | null;         // https://www.discogs.com/release/{id} / https://musicbrainz.org/release/{mbid}
}

export interface VinylReleaseDetail {
  artist: string;                    // artists[0].name (Discogs) / artist-credit[0].name
  title: string;
  releaseYear: number | null;
  label: string | null;              // labels[0].name
  catalogNumber: string | null;      // labels[0].catno
  barcode: string | null;            // identifiers con type "Barcode" / barcode
  vinylFormat: string | null;        // formats[0].name
  rpm: number | null;                // formats[0].descriptions "33 RPM"/"45 RPM"/"78 RPM"
  country: string | null;
  genres: string[];                  // genres + styles, ≤10
  tracklist: TracklistEntry[];       // recordings/media (MusicBrainz), ≤100
  coverUrl: string | null;           // images[0].uri (Discogs) / API-V05 (MusicBrainz)
  catalogUrl: string | null;
  source: "discogs" | "musicbrainz";
}

export function isDiscogsConfigured(): boolean;      // API-V06
export function isMusicBrainzConfigured(): boolean;  // API-V06 (siempre true)
export function coverArtArchiveUrl(mbid: string | null): string | null; // API-V05
export function searchVinyls(query: string): Promise<VinylCatalogItem[]>; // ALG-V03 (API-V01 → API-V03)
export function fetchDiscogsRelease(releaseId: string): Promise<VinylReleaseDetail | null>; // API-V02, 404 ⇒ null
export function fetchMusicBrainzRelease(mbid: string): Promise<VinylReleaseDetail | null>;  // API-V04, 404 ⇒ null
export function attachCoverDataUrl(file: File): Promise<string | null>; // API-V07
export function clearVinylsCache(): void;            // API-V06
```

`artist` en Discogs se deriva del título de búsqueda `"Artist - Title"` cortando
por el último `" - "` con artista no vacío; si no hay separador,
`artist:""` ⇒ el alta exige título y el artista queda editable en el editor
(UI-V11). El `vinylFormat` se normaliza a los valores de DB-V01 (`LP`, `2xLP`,
`12"`, `7"`, `EP`); cualquier otro valor ⇒ `null` («Sin especificar»).

---

### Data model (DB-V)

#### DB-V01 — `users/{uid}/vinyls/{vinylId}`

| Campo | Tipo | Restricciones / notas |
|---|---|---|
| `vinylId` (doc id) | string | `dg-${discogsReleaseId}` si `source=="discogs"`; `mb-${mbid}` si `source=="musicbrainz"`; auto-ID de Firestore si `source=="manual"` (D-V03) |
| `source` | `"discogs" \| "musicbrainz" \| "manual"` | origen de creación; **inmutable** tras un merge |
| `discogsReleaseId` | `string \| null` | id numérico de Discogs como string |
| `mbid` | `string \| null` | MBID de MusicBrainz (UUID) |
| `barcode` | `string \| null` | EAN-13/UPC-A sin espacios ni guiones |
| `artist` | string | 1–300; obligatorio en alta manual |
| `artistNormalized` | string | misma normalización NFD que `titleNormalized`; `""` si no hay |
| `title` | string | 1–300; obligatorio |
| `titleNormalized` | string | `NFD` − marcas − minúsculas; dedup y búsqueda |
| `releaseYear` | `number \| null` | año, ej. `1973`; `null` en manual sin año |
| `label` | `string \| null` | sello principal, ≤120 |
| `catalogNumber` | `string \| null` | nº de catálogo del sello, ≤60 |
| `vinylFormat` | `"LP" \| "2xLP" \| '12"' \| '7"' \| "EP" \| null` | `null` = «Sin especificar» (D-V13) |
| `rpm` | `number \| null` | 33 \| 45 \| 78; `null` = «Sin especificar» |
| `country` | `string \| null` | país de prensaje, ≤60 |
| `genres` | `string[]` | géneros/estilos de catálogo (en) ≤10, visibles en la ficha |
| `tracklist` | `TracklistEntry[]` | `{ position, title, duration, isFavoriteTrack }[]` ≤100 (D-V05); `[]` en manual vacío |
| `coverUrl` | `string \| null` | imagen de Discogs / URL de Cover Art Archive; `null` ⇒ placeholder |
| `coverDataUrl` | `string \| null` | Data URL de portada local ≤900 KB (API-V07); `null` si no se adjunta |
| `ownershipStatus` | `"owned" \| "wishlist" \| "ordered" \| "sold"` | defecto `"owned"` (D-V13) |
| `acquiredAt` | `string \| null` | fecha local `YYYY-MM-DD`; hoy al pasar a `owned` si estaba vacía (ALG-V12) |
| `purchasePrice` | `number \| null` | decimal ≥0, precio pagado (ALG-V04) |
| `currency` | string | `"EUR"` por defecto; `EUR \| USD \| GBP` en el editor (sin conversión, Q-V02) |
| `estimatedValue` | `number \| null` | decimal ≥0, valor estimado a ojo |
| `conditionMedia` | `"" \| "M" \| "NM" \| "VG+" \| "VG" \| "G+" \| "G" \| "F" \| "P"` | Goldmine del soporte; `""` = «Sin especificar» |
| `conditionSleeve` | `"" \| "M" \| "NM" \| "VG+" \| "VG" \| "G+" \| "G" \| "F" \| "P"` | Goldmine de la funda; `""` = «Sin especificar» |
| `decadeId` | `string \| null` | slug de década derivado de `releaseYear` (`"1960s"`…`"2020s"`), recalculado en cada escritura de `releaseYear` (D-V08); `null` sin año |
| `catalogUrl` | `string \| null` | enlace «Ver en Discogs»/«Ver en MusicBrainz»; `null` en manual |
| `metadataCachedAt` | `timestamp \| null` | ver ALG-V06 |
| `isFavorite` | boolean | — |
| `userRating` | `number \| null` | 0–10, paso 0.5 (ALG-V04) |
| `userReview` | `string \| null` | ≤2000 |
| `tags` | `string[]` | ≤20 elems, ≤30 chars c/u |
| `collectionIds` | `string[]` | ≤50 ids de `vinyl_collections` |
| `addedAt` | `timestamp` | `serverTimestamp()` en alta |
| `updatedAt` | `timestamp` | `serverTimestamp()` en cada escritura |

#### DB-V02 — `users/{uid}/vinyls/{vinylId}/notes/{noteId}`

| Campo | Tipo | Restricciones / notas |
|---|---|---|
| `noteId` (doc id) | string | auto-ID de Firestore |
| `category` | `"pressing" \| "purchase" \| "listening"` | defecto `"listening"`; etiquetas en UI-V12 |
| `trackRef` | `string \| null` | referencia de pista opcional, p. ej. `"A2"`; `null` si la nota no apunta a una canción (AC-V22) |
| `content` | string | 1–2000; obligatorio («Escribe la nota.») |
| `isPinned` | boolean | destaca la nota arriba; `false` por defecto |
| `createdAt` | `timestamp` | `serverTimestamp()` |

Regla de cliente: `content` no vacío (la validación de formato **no** está en
las reglas, SEC-V01).

#### DB-V03 — `users/{uid}/vinyl_collections/{collectionId}`

| Campo | Tipo | Restricciones |
|---|---|---|
| `collectionId` (doc id) | string | auto-ID |
| `name` | string | 1–60, único por usuario (el repo comprueba duplicados antes de crear) |
| `description` | `string \| null` | ≤300 |
| `createdAt` / `updatedAt` | `timestamp` | `serverTimestamp()` |

No almacena `vinylIds`: los vinilos referencian con `collectionIds` (un vinilo
puede estar en 0, 1 o varias estanterías) y el recuento se calcula en cliente.

#### DB-V04 — Convención de identidad, deduplicado, inventario y upsert

- **Alta desde catálogo**: doc id `dg-${discogsReleaseId}` (Discogs) o
  `mb-${mbid}` (MusicBrainz); el upsert **no pisa** campos personales
  (`ownershipStatus`, `purchasePrice`, `conditionMedia`, …) y devuelve el id
  existente (sin duplicados).
- **Alta manual**: auto-ID + `source:"manual"`, `discogsReleaseId:null`,
  `mbid:null`; el editor (UI-V11) permite añadir u obtener estos ids después.
- **Deduplicado previo (D-V04)**: antes de añadir se compara contra el
  **snapshot de colección ya cargado**, en este orden estricto (el primer
  criterio que empate gana): (1) `barcode`, (2) `discogsReleaseId`, (3) `mbid`,
  (4) `artistNormalized` + `titleNormalized`. Si hay coincidencia se
  **actualiza** ese documento (merge de metadatos) en lugar de crear uno nuevo.
  Precondición: la colección se carga antes de añadir (la vista lo garantiza).
  Implementación: `findDuplicateVinyl` (ALG-V10).
- **El id y `source` son inmutables tras un merge**: los ids de documento no se
  cambian; la identidad consolidada vive en `discogsReleaseId`/`mbid`/`barcode`,
  que se rellenan sobre el doc existente.
- **Inventario**: pasar a `owned` con `acquiredAt:null` fija la fecha local de
  hoy; repetir la transición no la cambia (idempotente) y salir de `owned`
  conserva `acquiredAt`/`purchasePrice` (historial intacto, ALG-V12).
- **Derivados recalculados**: `decadeId` se recalcula en cada escritura de
  `releaseYear`; nunca se incrementa a ciegas ni se lee de un doc antiguo sin
  recalcular.
- **Backfill de docs heredados (REQ-V19)**: al escribir sobre un documento que
  carezca de campos nuevos (`ownershipStatus`, `tracklist`, `collectionIds`,
  `decadeId`, `currency`, `conditionMedia`, …) se completan en esa misma
  escritura con sus valores por defecto (ALG-V11), sin script de migración.
- **Borrado en cascada**: `deleteVinyl` borra primero los documentos de `notes`
  (≤400 por lote) y después el vinilo; `deleteCollection` limpia el id de
  `collectionIds` de los vinilos afectados (≤400 por lote).
- Ninguna función del repo acepta `uid` paramétrico: el uid sale de
  `auth.currentUser` y se lanza `SESSION_EXPIRED` sin sesión (SEC-V03).

#### DB-V05 — Índices compuestos requeridos (`firestore.indexes.json`)

`queryScope: COLLECTION`, `collectionGroup: "vinyls"`. **Exactamente 4**
índices; solo filtros van al servidor (el orden, el formato y el resto en
cliente, D-V10):

| # | Campos |
|---|---|
| 1 | `ownershipStatus ASC` + `collectionIds CONTAINS` |
| 2 | `isFavorite ASC` + `collectionIds CONTAINS` |
| 3 | `ownershipStatus ASC` + `decadeId ASC` |
| 4 | `isFavorite ASC` + `decadeId ASC` |

`ownershipStatus` (un valor) y `isFavorite` son exclusivos entre sí
(«Favoritos» es el pseudofiltro de estado), por eso no se necesitan índices
cruzados entre ambos. La década se filtra en servidor **solo** cuando no hay
estantería activa; con estantería, `decadeId` se filtra en cliente (el índice 1
sirve para esa consulta). `vinylFormat`, la búsqueda y **todo** el orden no
generan índices (D-V10). La subcolección `notes` se lee con una única consulta
de colección por vinilo (`collection(vinylDoc, "notes")`, sin orden): no
requiere índice compuesto y **no se usan `collectionGroup`**.

---

### Security (SEC-V)

| ID | Regla |
|---|---|
| SEC-V01 | Se **añade** `match /vinyls/{document=**}` (no existe ningún match de `vinyls` previo en `firestore.rules`, verificado): `allow read, write: if isAllowedUser() && isOwner(userId);` **sin funciones `isValid*()`**. El wildcard recursivo cubre `users/{uid}/vinyls/{vinylId}` **y** `users/{uid}/vinyls/{vinylId}/notes/{noteId}` con una sola regla: campos opcionales, `null` (`acquiredAt:null`, `purchasePrice:null`, `trackRef:null`, `rpm:null`) y documentos parciales nunca se bloquean (AC-V31); la validación de formato es responsabilidad del cliente (ALG-V04) |
| SEC-V02 | `match /vinyl_collections/{collectionId}` (nuevo): misma regla limpia `allow read, write: if isAllowedUser() && isOwner(userId);` |
| SEC-V03 | El cliente solo construye rutas `users/{auth.uid}/…`; el repo lanza `SESSION_EXPIRED` si no hay sesión. Toda consulta exige `isAllowedUser()` (allowlist) además del owner. Sin acceso cruzado entre usuarios |

`isAllowedUser()`, `isOwner()` y **todos** los matches previos (movies,
movie_collections, series, series_collections, games, game_collections, books,
book_collections, entries, …) se conservan intactos (REQ-F2 MODIFIED). La
ausencia de `isValid*()` es deliberada y sigue el patrón probado en `series`
(SEC-S01), `games` (SEC-G01) y `books` (SEC-B01): los documentos combinan
campos opcionales/nulos de tres fuentes (Discogs, MusicBrainz y usuario) y
cualquier validación restrictiva rompería el inventario parcial, el tracklist
vacío y las notas sin `trackRef`.

---

### UI (UI-V)

Textos visibles en español (`es-ES`), IDs estables (REQ-C2). Contenedor:
`#vinyls-section` dentro de `#app-main`, inicialmente `hidden`.

| ID | Pantalla / componente | IDs estables | API usada |
|---|---|---|---|
| UI-V01 | Entrada de nav + sección con 3 pestañas (`role="tablist"`, `aria-selected`) | `nav-vinyls` («Vinilos»), `vinyls-section`, `vinyls-tab-catalog` («Explorar catálogo»), `vinyls-tab-collection` («Mi Colección»), `vinyls-tab-collections` («Mis Estanterías»), `vinyls-panel-catalog`, `vinyls-panel-collection`, `vinyls-panel-collections` | — |
| UI-V02 | Barra de estadísticas superior (siempre visible, sobre las pestañas) | `vinyls-stats`, `vinyls-stats-owned` («En colección»), `vinyls-stats-wishlist` («Lista de deseos»), `vinyls-stats-invested` («Inversión total»), `vinyls-stats-avg-price` («Precio medio»), `vinyls-stats-max` («Disco más caro»), `vinyls-stats-tracks` («Canciones»), `vinyls-stats-avg-rating` («Mi nota media») | ALG-V01 |
| UI-V03 | Explorar catálogo: buscador instantáneo (debounce 300 ms, ≥2 chars; código de barras de 8–14 dígitos o nº de catálogo se enrutan igual) + sección de resultados + botón de alta manual | `vinyls-catalog-search`, `vinyls-catalog-results`, `vinyls-catalog-grid`, `vinyls-catalog-empty` («Sin resultados para «X».»), `vinyls-catalog-error`, `vinyls-mb-warning` (`role="status"`: «Discogs no está configurado: se usa MusicBrainz.»), `vinyls-manual-open` («Añadir manualmente») | API-V01, API-V03 |
| UI-V04 | Tarjeta de vinilo (compartida catálogo/colección) | `<article class="vinyl-card">`: `vinyl-card-open` (portada + artista + título + año), `vinyl-card-add` (solo catálogo: alta inmediata con `ownershipStatus:"owned"`; si ya está, botón desactivado con «En colección»), `vinyl-card-favorite` (solo colección, `aria-pressed`), `vinyl-card-status` (badge de estado en español), `vinyl-card-price` («20,00 €» precio pagado / valor estimado, solo colección), badge de formato (`LP`, `7"`…), portada con placeholder CSS y `onerror` (nunca icono roto) | API-V05, DB-V01 |
| UI-V05 | Mi Colección: buscador + filtros + orden | `vinyls-collection-search`, `vinyls-collection-status` (opciones: «Todos», «En colección», «Lista de deseos», «Pedido / En camino», «Vendido», «Favoritos»), `vinyls-collection-format` («Todos» + `VINYL_FORMAT_LABELS`), `vinyls-collection-decade` («Todas» + `DECADE_OPTIONS` 1960s–2020s), `vinyls-collection-collection` («Todas» + nombres de estantería), `vinyls-collection-clear` («Limpiar filtros»), `vinyls-collection-sort` («Fecha de añadido», «Año de lanzamiento», «Precio pagado», «Valor estimado», «Mi puntuación», «Artista (A-Z)», «Título (A-Z)»; defecto «Fecha de añadido»), `vinyls-collection-count` («1 vinilo» / «N vinilos»), `vinyls-collection-grid`, `vinyls-collection-empty` («Tu colección está vacía. Explora el catálogo o añade un disco manualmente.»), `vinyls-collection-error` | DB-V01, ALG-V02 |
| UI-V06 | Ficha `<dialog id="vinyl-detail">` con dos bloques. **Catálogo**: `vinyl-detail-cover`, `vinyl-detail-artist`, `vinyl-detail-title`, `vinyl-detail-year`, `vinyl-detail-label` («Sello: … · Cat. nº: …», oculto si ambos `null`), `vinyl-detail-format` («LP · 33⅓ rpm», oculto si no hay), `vinyl-detail-country`, `vinyl-detail-barcode` («Código de barras: …», oculto si `null`), `vinyl-detail-genres` (oculto si `[]`), `vinyl-detail-catalog-link` («Ver en Discogs»/«Ver en MusicBrainz», `target="_blank" rel="noopener noreferrer"`, oculto si `catalogUrl == null`). **Seguimiento e inventario**: `vinyl-detail-status` (select de 4 estados), `vinyl-detail-favorite` (`aria-pressed`), `vinyl-detail-condition-media` (select Goldmine), `vinyl-detail-condition-sleeve` (select Goldmine), `vinyl-detail-acquired` (date), `vinyl-detail-price` (nº, coma decimal), `vinyl-detail-currency` (select `EUR`/`USD`/`GBP`), `vinyl-detail-estimated` (nº), `vinyl-detail-user-rating` (0–10 step 0.5), `vinyl-detail-review` (textarea), `vinyl-detail-tags` (coma-separado), `vinyl-detail-collections` (checkbox por estantería), `vinyl-detail-save` («Guardar»), `vinyl-detail-refresh` («Actualizar datos»), `vinyl-detail-edit` («Editar»), `vinyl-detail-delete` («Eliminar» con confirmación «¿Eliminar este vinilo de tu colección?»), `vinyl-detail-close` («Cerrar»), `vinyl-detail-dirty-warning` («Cambios sin guardar») | API-V02, API-V04, DB-V01, ALG-V06, ALG-V12 |
| UI-V07 | Bloque «Notas del Vinilo» **dentro** de la ficha | `vinyl-detail-notes` (sección), `vinyl-detail-notes-heading` («Notas del Vinilo»), `vinyl-detail-notes-count` («5 notas»), `vinyl-detail-notes-category-filter` (opciones: «Todas», «Sonido / Prensaje», «Compra / Origen», «Escucha / General», «Fijadas»), `vinyls-note-form`, `vinyls-note-category` (select de 3 categorías, defecto «Escucha / General»), `vinyls-note-trackref` (placeholder «Pista (p. ej. A2)», opcional), `vinyls-note-content` (placeholder «Sonido distorsionado en el B2…», textarea), `vinyls-note-submit` («Guardar nota»), `vinyl-detail-notes-list` (`article.note-row`), `vinyl-detail-notes-empty` («Todavía no hay notas en este vinilo.»), `vinyl-detail-notes-filter-empty` («No hay notas fijadas todavía.»), `vinyl-detail-notes-error` («No se pudieron cargar las notas. Inténtalo de nuevo.», `role="alert"`), `vinyls-note-error` (validación: «Escribe la nota.») | DB-V02, ALG-V08 |
| UI-V08 | Fila de nota | `<article class="note-row">`: `note-row-category` (chip «Sonido / Prensaje»), `note-row-trackref` («Pista A2» o nada), `note-row-content`, `note-row-pin` (alfiler, `aria-pressed`), `note-row-delete` («Eliminar») | DB-V02, UI-V12 |
| UI-V09 | Tracklist en la ficha | `vinyl-detail-tracklist` (sección), `vinyl-detail-tracklist-heading` («Tracklist»), `vinyl-detail-tracklist-count` («12 pistas»), `vinyl-track-row` (`<li>`: `track-row-position`, `track-row-title`, `track-row-duration`, `track-row-favorite` estrella `aria-pressed`), `vinyl-detail-tracklist-empty` («Sin tracklist importado. Edítalo desde el editor.»), `vinyl-detail-tracklist-edit` («Editar canciones») | DB-V01, ALG-V13 |
| UI-V10 | Mis Estanterías: crear / renombrar / describir / eliminar y entrar a filtrar | `vinyls-collections-form`, `vinyls-collection-name`, `vinyls-collection-description`, `vinyls-collection-submit` («Crear estantería»), `vinyls-collections-list`, `vinyls-collection-item` (nombre, «N vinilos», `vinyls-collection-open`, `vinyls-collection-rename`, `vinyls-collection-delete`), `vinyls-collections-empty` («Aún no tienes estanterías.») | DB-V03 |
| UI-V11 | Editor de vinilo `<dialog id="vinyl-edit">` (alta manual y edición completa) | `vinyl-edit-form`, `vinyl-edit-artist` (obligatorio), `vinyl-edit-title` (obligatorio), `vinyl-edit-year` (opcional), `vinyl-edit-label` (opcional), `vinyl-edit-catno` (opcional), `vinyl-edit-barcode` (opcional, placeholder `8 0076…`), `vinyl-edit-format` (select, defecto «Sin especificar»), `vinyl-edit-rpm` (select 33/45/78/«Sin especificar»), `vinyl-edit-country` (opcional), `vinyl-edit-genres` (coma-separado), `vinyl-edit-cover-url` (opcional), `vinyl-edit-cover-file` (input file, opcional), `vinyl-edit-cover-preview` (`<img>` previsualización en vivo), `vinyl-edit-tracks-text` (textarea «Pega un listado, una canción por línea»), `vinyl-edit-tracks-apply` («Añadir canciones»), `vinyl-edit-tracks-list` (filas con `track-edit-remove`), `vinyl-edit-tracks-add` («Añadir canción» fila en blanco), `vinyl-edit-submit` («Guardar vinilo»), `vinyl-edit-cancel` («Cancelar»), `vinyl-edit-error`; `vinyls-cover-error` (aviso Data URL: «La imagen es demasiado grande. Usa una de menos de 900 KB.») | REQ-V18, API-V07, ALG-V13 |
| UI-V12 | Mapas de etiquetas (valor interno inglés → texto UI español) | Estado: `owned`→«En colección», `wishlist`→«Lista de deseos», `ordered`→«Pedido / En camino», `sold`→«Vendido». Formato: `null`→«Sin especificar», `LP`→«LP», `2xLP`→«2×LP», `12"`→«12" (maxi)», `7"`→«7" (single)», `EP`→«EP». Goldmine: `""`→«Sin especificar», `M`→«Mint (M)», `NM`→«Near Mint (NM)», `VG+`→«Very Good Plus (VG+)», `VG`→«Very Good (VG)», `G+`→«Good Plus (G+)», `G`→«Good (G)», `F`→«Fair (F)», `P`→«Poor (P)». Categorías de nota: `pressing`→«Sonido / Prensaje», `purchase`→«Compra / Origen», `listening`→«Escucha / General». Décadas: `DECADE_OPTIONS` (`1960s`…`2020s`). Exportados desde `vinylsState.js` como `OWNERSHIP_LABELS`, `VINYL_FORMAT_LABELS`, `CONDITION_LABELS`, `NOTE_CATEGORY_LABELS`, `DECADE_OPTIONS`, `SORT_OPTIONS` | DB-V01, DB-V02 |
| UI-V13 | Accesibilidad y codificación | Foco inicial en el primer campo del diálogo, ESC cierra y devuelve foco al disparador; todo input/select con `<label>`; botones icono con `aria-label`; `aria-pressed` en favorito/pin/favorita-pista; errores en `role="alert"`; contraste AA; UTF-8 sin BOM y sin caracteres de reemplazo | NFR-V02, NFR-V03 |

---

### Logic (ALG-V)

| ID | Algoritmo | Regla |
|---|---|---|
| ALG-V01 | `computeVinylsStats(vinyls)` (puro) | `ownedCount` = nº `ownershipStatus=="owned"`; `wishlistCount` = nº `=="wishlist"`; `totalInvested` = Σ `purchasePrice` de los `owned` (los `sold` no cuentan, 0 si `null`); `avgPurchasePrice` = media de `purchasePrice != null` entre los `owned`, 2 decimales; `mostExpensive` = doc `owned` con mayor `purchasePrice != null` (se muestra «{title} · {precio}»); `totalTracks` = Σ `tracklist.length` de los `owned`; `avgUserRating` = media de `userRating != null` **entre los `owned`** (scope coherente con el resto del inventario), 1 decimal con redondeo comercial. Los campos se leen ya normalizados (ALG-V11), así que un doc heredado sin `purchasePrice`/`tracklist` cuenta como 0/`[]` y nunca produce `NaN`. Dinero formateado con `Intl.NumberFormat("es-ES", { style:"currency", currency:"EUR" })` (D-V09). Colección sin precios ⇒ inversión «0,00 €», medio/más caro/nota «—»; colección vacía ⇒ todo «—» |
| ALG-V02 | `filterVinyls` + `sortVinyls` (puros) | **Servidor**: si el estado está fijado ⇒ 1 igualdad (`ownershipStatus`) o `isFavorite==true` (pseudofiltro «Favoritos») + ≤1 `array-contains` (`collectionIds`); la década (`decadeId`) solo como igualdad en servidor **si no** hay estantería activa (si la hay, se filtra en cliente); si el estado es `all` **no** hay igualdad y estantería/década se filtran **en cliente** (evita consultas sin igualdad con `array-contains`, D-V10). **Cliente**: búsqueda sobre `artist`+`title`+`label`+`catalogNumber` con `normalize("NFD")` + quitar marcas + minúsculas, `barcode` sin guiones/espacios, y **títulos de las canciones** (`tracklist[].title`, también normalizados); `vinylFormat` (igualdad), `decadeId` (igualdad, si no fue al servidor), `collection` (miembro de `collectionIds`). Orden **siempre en cliente**: `addedAt`/`releaseYear`/`purchasePrice`/`estimatedValue`/`userRating` DESC, `artist` y `title` ASC con `Intl.Collator("es-ES")`; **nulls siempre al final**; desempate `title` ASC. Claves (7): `addedAt`, `releaseYear`, `purchasePrice`, `estimatedValue`, `userRating`, `artist`, `title` |
| ALG-V03 | Enrutado de búsqueda y fallback automático | Entrada limpia (sin espacios en extremos). Si tras quitar guiones/espacios quedan **8–14 dígitos** ⇒ búsqueda por `barcode`; si el texto completo casa con un patrón de nº de catálogo (letras + separador opcional + dígitos + sufijo opcional, p. ej. «PCS 7018», «KLP-045») ⇒ `catno`; en cualquier otro caso ⇒ `q` libre. Con `isDiscogsConfigured()` se llama a API-V01; **cualquier** error de Discogs (`NETWORK`/`HTTP_401`/`HTTP_429`/`PARSE`) se traga en silencio y se repite contra API-V03 (MusicBrainz), que serializa sus peticiones ≥1000 ms; si MusicBrainz también falla, el error llega a la vista como aviso en español (ALG-V05). Con token vacío se va directo a MusicBrainz sin tocar `api.discogs.com` (AC-V01) |
| ALG-V04 | `parseUserRating(raw)`, `parsePrice(raw)` y validaciones de inventario (puros) | `parseUserRating`: acepta `«7,5»`/`«7.5»` → 7.5; vacío/`null` → `null`; fuera de 0–10 o no múltiplo de 0.5 ⇒ error «Introduce una nota entre 0 y 10, en medios puntos.», no se guarda. `parsePrice`: acepta coma o punto decimal → número ≥0 con ≤2 decimales (p. ej. `«20,50»` → 20.5); vacío ⇒ `null` sin error; negativo, no numérico o con **más de 2 decimales** ⇒ «Introduce un precio válido, mayor o igual a 0.» (no se guarda; no se trunca). `rpm` solo 33/45/78 ⇒ si no, «Introduce unas revoluciones válidas (33, 45 o 78).»; `releaseYear` entero 1900–año actual+1 ⇒ si no, «Introduce un año válido.»; ninguno de estos errores escribe en Firestore |
| ALG-V05 | Resolución de errores y mensajes | Discogs `HTTP_401`/`HTTP_429`/`NETWORK`/`PARSE` → **silencio** (fallback a MusicBrainz); si MusicBrainz también falla: `NETWORK`/`HTTP_429` → «No se pudo conectar con el catálogo. Puedes añadir el disco manualmente.»; `PARSE` → «Respuesta no válida del catálogo. Puedes añadir el disco manualmente.»; `HTTP_404` (detalle) → «Lanzamiento no encontrado. Puedes añadirlo manualmente.»; token vacío → aviso informativo `role="status"` «Discogs no está configurado: se usa MusicBrainz.» (**sin** `role="alert"`, sin bloquear). En todos los casos el alta manual sigue operativa |
| ALG-V06 | Caché de detalle de vinilo | La colección se renderiza **solo** con los campos del doc (ninguna llamada externa). Al abrir la ficha: si el vinilo cumple `(tracklist.length > 0 **y** label != null)` **o** es `source=="manual"`, no se llama a la red. Si falta tracklist/sello y el vinilo tiene `discogsReleaseId` (o `mbid`), se invoca API-V02 (o API-V04) **una vez** y el resultado se guarda en el doc con `metadataCachedAt=ahora`. Si la recarga falla pero hay datos en el doc, se muestran esos datos + aviso en español. `vinyl-detail-refresh` («Actualizar datos») fuerza la recarga. Las notas se cargan aparte, de forma perezosa (ALG-V08) |
| ALG-V07 | Caché de sesión de catálogo | `Map` de módulo con clave de URL normalizada para API-V01/V03: máx. 50 entradas (se descarta la más antigua); `clearVinylsCache()` lo vacía. Búsqueda con debounce 300 ms y mínimo 2 caracteres, **excepto** código de barras de 8–14 dígitos (sin guiones), que busca al llegar a esa longitud. Evita repetir peticiones dentro de la misma sesión (NFR-V04) |
| ALG-V08 | Notas (`loadNotes`, `addNote`, `toggleNotePin`, `filterNotes`, `deleteNote`) | `loadNotes(vinylId)`: se ejecuta **solo** al abrir la ficha (0 consultas al renderizar la colección). `addNote`: valida `content` no vacío (mensaje «Escribe la nota.»), `category` con defecto `listening`, `trackRef` opcional (texto libre ≤12, `null` si vacío), `isPinned:false`, `createdAt=serverTimestamp()`. El filtro de UI es local: «Todas» muestra todas, «Fijadas» solo `isPinned==true` y las de categoría solo su categoría; las `isPinned` van siempre primero dentro de «Todas». `toggleNotePin` y `deleteNote` son escrituras inmediatas (fuera del bloque «Guardar» de la ficha) |
| ALG-V09 | Estanterías (`createCollection`, `renameCollection`, `deleteCollection`, `toggleVinylCollection`) | `createCollection`: comprueba nombre duplicado por usuario antes de crear (error en español si existe); `renameCollection` con `updatedAt`. `deleteCollection`: borra la estantería y limpia su id de `collectionIds` de los vinilos afectados en `writeBatch` (≤400 ops). `toggleVinylCollection(vinyl, collectionId)` añade/quita con `arrayUnion`/`arrayRemove` y `updatedAt`. Una misma acción = exactamente una escritura (sin doble pulso duplicado) |
| ALG-V10 | `findDuplicateVinyl(snapshot, candidate)` (puro) | Devuelve el doc del snapshot que coincida por (1) `barcode`, (2) `discogsReleaseId`, (3) `mbid`, (4) `artistNormalized` + `titleNormalized`. Solo se compara un criterio si `candidate` trae valor no nulo para él. Sin coincidencia ⇒ `null`. Orden estricto: el primer criterio que empate gana (D-V04) |
| ALG-V11 | `normalizeVinylDoc(raw)` (puro) | Devuelve una copia con los campos heredados/ausentes completados por defecto, para que filtros, orden, stats y render nunca vean `undefined`/`NaN`: `ownershipStatus ?? "owned"`, `acquiredAt ?? null`, `purchasePrice ?? null`, `estimatedValue ?? null`, `currency ?? "EUR"`, `conditionMedia ?? ""`, `conditionSleeve ?? ""`, `vinylFormat ?? null`, `rpm ?? null`, `releaseYear ?? null`, `decadeId` (recalculado desde `releaseYear`), `tracklist ?? []` (entradas normalizadas con `isFavoriteTrack ?? false`), `genres ?? []`, `tags ?? []`, `collectionIds ?? []`, `isFavorite ?? false`, `userRating ?? null`, `userReview ?? null`, `artist ?? ""` + `artistNormalized` (recalculado), `titleNormalized` (recalculado desde `title`), `barcode ?? null`, `discogsReleaseId ?? null`, `mbid ?? null`, `label ?? null`, `catalogNumber ?? null`, `country ?? null`, `coverUrl ?? null`, `coverDataUrl ?? null`, `catalogUrl ?? null`, `addedAt ?? updatedAt ?? null`. **Solo lectura**: no escribe en Firestore; el backfill efectivo ocurre al primer `updateDoc` del repo (DB-V04, REQ-V19) |
| ALG-V12 | Escrituras inmediatas vs «Guardar» (`addFromCatalog`, `addManual`, `setOwnershipStatus`, `setFavorite`, `setCondition`) | `addFromCatalog(item, snapshot)`: `findDuplicateVinyl` → si hay coincidencia, merge de metadatos sobre ese doc (sin tocar lo personal) y se devuelve su id; si no, doc nuevo con id `dg-…`/`mb-…`, `ownershipStatus:"owned"`, `acquiredAt:hoy`, `purchasePrice:null`, `currency:"EUR"`, `conditionMedia/conditionSleeve:""`, `tracklist` importada, `isFavorite:false`, `collectionIds:[]`, `addedAt/updatedAt`. `addManual(form)`: sin red, auto-ID, `source:"manual"` con los campos del editor. En la ficha se guardan **de inmediato**: estado de posesión (con la regla de `acquiredAt`), favorito, condiciones Goldmine y estanterías; fecha de adquisición, precio, moneda, valor estimado, rating, reseña y etiquetas requieren «Guardar» con aviso `dirty-warning` (patrón D-M09/D-G13/D-B12) |
| ALG-V13 | Tracklist y portadas (`addTracksFromText`, `removeTrack`, `toggleTrackFavorite`, `attachCoverDataUrl`) | `addTracksFromText(text)`: una canción por línea; cada línea `«A1. Title 3:45»` se divide en `position` (prefijo antes de `. ` si casa), `title` (obligatorio, la línea se descarta si queda vacía) y `duration` (último segmento de tiempo si casa); devuelve la lista sin duplicar `position+title` existentes. `removeTrack(i)` y `toggleTrackFavorite(i)` (tope de tracklist 100) son escrituras inmediatas desde la ficha. `attachCoverDataUrl(file)`: API-V07; en el editor la previsualización (`vinyl-edit-cover-preview`) se actualiza en vivo con `URL.createObjectURL` y al guardar se envía la Data URL ≤900 KB; si la imagen no baja de 900 KB tras comprimir ⇒ `null` + aviso `vinyls-cover-error` y el doc nunca supera 1 MB (D-V15) |

---

## MODIFIED Requirements

### REQ-D2 (MODIFIED) — Navegación con las categorías

`#app-nav` conserva `aria-label="Navegación principal"` y contiene las entradas
estáticas de las categorías: «Películas» (`#nav-movies`), «Series»
(`#nav-series`), «Videojuegos» (`#nav-games`), «Libros» (`#nav-books`) y
«Vinilos» (`#nav-vinyls`, tipo `button`, `aria-expanded`, `aria-controls`). Cada
entrada alterna su sección de forma **excluyente**: activar una sección oculta
la(s) otra(s). El resto de la nav sigue sin enlaces.

### REQ-D3 (MODIFIED) — Estado vacío condicional

`#app-empty` («Selecciona o añade una categoría para empezar») sigue visible al
entrar en `allowed`. Queda **oculto** mientras `#movies-section`,
`#series-section`, `#games-section`, `#books-section` **o** `#vinyls-section`
estén visibles y vuelve al pulsar de nuevo la categoría activa (toggle). El
texto no cambia.

### REQ-F2 (MODIFIED) — Infraestructura: extensión puntual

`firebase.json`, `opencode.jsonc` y `.opencode/` no se tocan. Este cambio sí
**extiende** `firestore.rules` (SEC-V01/V02) y `firestore.indexes.json`
(DB-V05). No se elimina ni se reescribe ningún match ni función auxiliar
existente (a diferencia de `books`, aquí no hay `match /vinyls/*` previo que
sustituir: ambos matches son **nuevos**). La publicación sigue siendo manual:
reglas por consola Firebase; índices con
`firebase deploy --only firestore:indexes` o consola.

---

## REMOVED Requirements

Ninguno. (Los requisitos del núcleo base y de los cambios `movies`, `series`,
`games` y `books` se conservan; solo se modifican REQ-D2, REQ-D3 y REQ-F2.)

---

## Acceptance criteria (BDD) — AC-V

- **AC-V01 (API-V01, ALG-V03, ALG-V05, D-V01):** Dado `DISCOGS_TOKEN = ""` en
  `js/config.js`, Cuando se abre «Explorar catálogo» y se escribe «Pink Floyd»,
  Entonces aparecen resultados de MusicBrainz, `vinyls-mb-warning` muestra
  «Discogs no está configurado: se usa MusicBrainz.» con `role="status"`,
  **0 peticiones** a `api.discogs.com`, cero excepciones sin capturar, y
  «Añadir manualmente» sigue funcionando.
- **AC-V02 (API-V01, UI-V04):** Dado `DISCOGS_TOKEN` con valor y sesión con red,
  Cuando se escribe «Pink Floyd» en el buscador del catálogo (debounce 300 ms,
  ≥2 caracteres), Entonces aparecen tarjetas con portada (o placeholder),
  artista, título y año.
- **AC-V03 (ALG-V03, Q-V01):** Dado el buscador del catálogo, Cuando se escribe
  `0190295944527` (13 dígitos), Entonces la consulta se enruta por `barcode`;
  Cuando se escribe `PCS 7018`, Entonces se enruta por `catno`; Cuando se
  escribe «Wish you were here», Entonces se usa `q` libre; y siempre queda
  disponible la búsqueda libre sin falsos bloqueos.
- **AC-V04 (API-V02, API-V04, UI-V06, UI-V09):** Dada la ficha de un
  lanzamiento de Discogs/MusicBrainz, Cuando se abre el diálogo, Entonces se
  ven portada (o placeholder), artista, título, año, «Sello: … · Cat. nº: …»,
  formato y rpm, país, código de barras (si hay), géneros (si hay) y el
  tracklist con posición, título y duración por pista; Dado un vinilo manual
  sin sello ni tracklist, Entonces esos bloques quedan ocultos (no muestran
  `null`, `undefined` ni guiones rotos).
- **AC-V05 (API-V05, D-V06):** Dado un resultado de MusicBrainz sin portada en
  Cover Art Archive (404), Cuando se pinta la tarjeta o la ficha, Entonces se
  muestra el placeholder CSS y nunca un icono roto; Dado un resultado de
  Discogs con `cover_image`, Entonces se muestra esa imagen.
- **AC-V06 (ALG-V03, ALG-V05):** Dado `DISCOGS_TOKEN` con valor y una búsqueda
  donde Discogs devuelve `HTTP_429`, Cuando se resuelve la búsqueda, Entonces
  MusicBrainz responde automáticamente **sin** aviso de error de Discogs; Dado
  un caso donde también falla MusicBrainz, Entonces se muestra el mensaje en
  español de ALG-V05 y el alta manual sigue operativa.
- **AC-V07 (API-V03, NFR-V04, D-V16):** Dada una búsqueda que dispara 3
  peticiones a MusicBrainz, Cuando se examina el registro de red, Entonces
  entre lanzamientos consecutivos transcurren ≥1000 ms (cola serializada) y
  todas llevan el `User-Agent` propio.
- **AC-V08 (REQ-V18, ALG-V12):** Dada sesión sin red, Cuando se pulsa «Añadir
  manualmente» y se guarda artista+título, Entonces el vinilo se crea con
  auto-ID, `source:"manual"` y sin ninguna petición de red.
- **AC-V09 (DB-V01, ALG-V12, D-V13):** Dado un lanzamiento añadido desde el
  catálogo, Cuando se inspecciona el documento, Entonces trae
  `ownershipStatus:"owned"`, `acquiredAt` = fecha local de hoy,
  `currency:"EUR"`, `purchasePrice:null`, `estimatedValue:null`,
  `conditionMedia:""`, `conditionSleeve:""`, `isFavorite:false`,
  `collectionIds:[]` y el tracklist importado.
- **AC-V10 (ALG-V10, DB-V04):** Dada una colección que ya contiene un vinilo
  con el mismo `barcode` (o, en su defecto, mismo `discogsReleaseId`, `mbid` o
  artista+título normalizados), Cuando se añade ese lanzamiento desde el
  catálogo, Entonces **no** se crea un doc nuevo: se actualiza el existente
  (merge de metadatos) sin tocar `ownershipStatus`, `purchasePrice`,
  condiciones ni favorito.
- **AC-V11 (ALG-V12):** Dado un vinilo en `wishlist` con `acquiredAt:null`,
  Cuando se pasa a `owned`, Entonces `acquiredAt` se fija a la fecha local de
  hoy; Cuando se repite la acción o se vuelve a guardar en `owned`, Entonces
  `acquiredAt` no cambia (idempotente); Cuando se pasa a `sold` y de vuelta a
  `wishlist`, Entonces `acquiredAt` y `purchasePrice` se conservan.
- **AC-V12 (ALG-V04):** Dado el campo precio de la ficha, Cuando se introduce
  `«20,50»`, Entonces se guarda `20.5`; Cuando se introduce `«-3»` o `«abc»`,
  Entonces no se guarda y se muestra «Introduce un precio válido, mayor o igual
  a 0.»; Cuando se deja vacío, Entonces `purchasePrice` pasa a `null` sin error.
- **AC-V13 (UI-V12, DB-V01):** Dado el bloque de estado físico de la ficha y
  del editor, Cuando se despliegan `conditionMedia`/`conditionSleeve`,
  Entonces ofrecen «Sin especificar» + M, NM, VG+, VG, G+, G, F y P con sus
  etiquetas Goldmine en español, y el valor se guarda tal cual (`""` incluido).
- **AC-V14 (UI-V04, ALG-V01):** Dada una tarjeta de la colección con
  `ownershipStatus:"owned"`, `purchasePrice:20.5` y `vinylFormat:"LP"`, Cuando
  se pinta, Entonces muestra el badge «En colección», «20,50 €» y la etiqueta
  de formato; Dado un vinilo en `wishlist` sin precio, Entonces no muestra
  precio y el badge es «Lista de deseos».
- **AC-V15 (ALG-V12):** Dada la ficha, Cuando se cambia estado, favorito,
  condición Goldmine o estantería, Entonces se guarda de inmediato (sin
  pulsar «Guardar»); Cuando se cambian fecha de adquisición, precio, moneda,
  valor estimado, rating, reseña o etiquetas, Entonces requieren «Guardar» y,
  si se cierra con cambios pendientes, aparece «Cambios sin guardar».
- **AC-V16 (ALG-V04):** Dado el campo «Mi puntuación», Cuando se introduce
  `«7,5»`, Entonces se guarda 7.5; Cuando se introduce `«11»` o `«7,3»`,
  Entonces no se guarda y se muestra «Introduce una nota entre 0 y 10, en
  medios puntos.».
- **AC-V17 (REQ-V10):** Dado el bloque de reseña y etiquetas, Cuando se escribe
  una reseña y etiquetas separadas por comas y se pulsa «Guardar», Entonces
  `userReview` y `tags` se persisten y se ven tras reabrir la ficha.
- **AC-V18 (REQ-V06):** Dado el interruptor de favorito de la tarjeta y de la
  ficha, Cuando se activa, Entonces `isFavorite` se persiste de inmediato y el
  control refleja `aria-pressed="true"`.
- **AC-V19 (ALG-V13, UI-V09):** Dado el tracklist de la ficha, Cuando se pulsa
  la estrella de una pista, Entonces `isFavoriteTrack` de esa entrada se
  alterna y persiste de inmediato (sin «Guardar»); las pistas favoritas se
  marcan visualmente al reabrir.
- **AC-V20 (ALG-V08):** Dado el formulario de notas, Cuando se guarda sin
  contenido, Entonces aparece «Escribe la nota.» y no se crea documento;
  Cuando se guarda con contenido, categoría «Sonido / Prensaje» y `trackRef`
  `B2`, Entonces el doc trae `category:"pressing"`, `trackRef:"B2"`,
  `isPinned:false` y `createdAt=serverTimestamp()`.
- **AC-V21 (ALG-V08):** Dadas varias notas, Cuando se cambia el filtro de
  categoría o «Fijadas», Entonces la lista se filtra en cliente sin nuevas
  consultas; Cuando se alterna el alfiler o se elimina una nota, Entonces la
  escritura es inmediata y la lista se repinta.
- **AC-V22 (SEC-V01):** Dado una nota sin `trackRef` y sin `isPinned` (ambos
  `null`/`false`) y un vinilo con `rpm:null`, `purchasePrice:null` y
  `acquiredAt:null`, Cuando el cliente escribe esos documentos con reglas
  desplegadas, Entonces la escritura se permite (los campos opcionales y nulos
  nunca bloquean).
- **AC-V23 (ALG-V09):** Dada la pestaña «Mis Estanterías», Cuando se crea,
  renombra y elimina una estantería, Entonces se valida el nombre duplicado en
  español, la multi-asignación desde la ficha funciona y eliminarla limpia su
  id de `collectionIds` de los vinilos afectados en `writeBatch` (≤400 ops).
- **AC-V24 (REQ-D2 MOD, UI-V01):** Dada la navegación principal, Cuando se
  pulsa `#nav-vinyls`, Entonces `#vinyls-section` se muestra y
  `#movies-section`, `#series-section`, `#games-section` y `#books-section`
  quedan ocultas, con `aria-expanded` actualizado y sin errores de consola.
- **AC-V25 (REQ-D3 MOD):** Dado el estado `allowed`, Cuando se muestra
  `#vinyls-section`, Entonces `#app-empty` queda oculto; Cuando se vuelve a
  pulsar «Vinilos» (toggle), Entonces `#app-empty` reaparece con su texto
  intacto.
- **AC-V26 (ALG-V02):** Dado el panel «Mi Colección», Cuando se combinan
  filtros de estado, formato, década y estantería, Entonces el resultado
  respeta los cuatro a la vez y «Limpiar filtros» restaura estado, formato,
  década y estantería sin recargar la página.
- **AC-V27 (ALG-V02):** Dado el buscador de la colección, Cuando se busca por
  artista, título, sello, nº de catálogo, código de barras (sin guiones) o el
  título de una canción del tracklist (p. ej. «Echoes»), Entonces el vinilo
  con esa canción aparece en el resultado.
- **AC-V28 (ALG-V02):** Dado el selector de orden, Cuando se elige cada una de
  las 7 claves, Entonces el orden es correcto, los `null` (año, precios,
  rating) van siempre al final, el desempate es por título ASC con collación
  `es-ES` y el defecto es «Fecha de añadido».
- **AC-V29 (ALG-V01):** Dada una colección con 3 vinilos en `owned` (precios
  `20`, `35.5` y `null`; tracklists de 8, 12 y 4 pistas; notas `8` y `7` y
  `null`) y 1 en `wishlist`, Cuando se carga la sección, Entonces la barra
  muestra «En colección: 3», «Lista de deseos: 1», «Inversión total: 55,50 €»,
  «Precio medio: 27,75 €», «Disco más caro: {título} · 35,50 €», «Canciones:
  24» y «Mi nota media: 7,5».
- **AC-V30 (SEC-V01, SEC-V02, SEC-V03):** Dadas reglas desplegadas y sesión de
  otro usuario autenticado, Cuando intenta leer o escribir
  `users/{miUid}/vinyls/…` o `users/{miUid}/vinyl_collections/…`, Entonces
  las reglas lo deniegan.
- **AC-V31 (SEC-V01):** Dado un doc con `acquiredAt:null`, `rpm:null`,
  `purchasePrice:null`, `tracklist:[]` y `conditionMedia:""`, Cuando el
  cliente lo escribe con reglas desplegadas, Entonces la escritura se permite
  (ningún campo opcional/nulo bloquea).
- **AC-V32 (ALG-V06):** Dado un vinilo del catálogo sin tracklist importado,
  Cuando se abre su ficha, Entonces se hace 1 llamada de detalle y el doc
  queda con `metadataCachedAt`; Cuando se reabren 10 fichas ya cacheadas,
  Entonces se producen 0 llamadas; «Actualizar datos» fuerza 1 recarga.
- **AC-V33 (ALG-V01, UI-V02):** Dada la barra de estadísticas, Cuando se
  muestran importes y medias, Entonces se usan punto de miles, coma decimal y
  símbolo «€» al estilo `es-ES` (p. ej. «1.234,50 €»), nunca `NaN` ni
  `undefined`.
- **AC-V34 (UI-V13, NFR-V02):** Dada la ficha y el editor, Cuando se abren,
  Entonces el foco inicial cae en el primer campo, ESC cierra y restaura el
  foco al disparador, todos los controles tienen `<label>`/`aria-label` y los
  errores usan `role="alert"`.
- **AC-V35 (ALG-V12):** Dados cambios pendientes de «Guardar» en la ficha,
  Cuando se pulsa «Cerrar», Entonces se muestra «Cambios sin guardar» y los
  datos no se pierden hasta confirmar; tras guardar desaparece el aviso.
- **AC-V36 (ALG-V11, DB-V04, REQ-V19):** Dado un doc heredado de `vinyls` sin
  `ownershipStatus`, `tracklist`, `collectionIds`, `decadeId` ni `currency`,
  Cuando se lee, Entonces `normalizeVinylDoc` rellena los defectos
  (`owned`, `[]`, `[]`, slug o `null`, `"EUR"`), la UI pinta sin `undefined` y
  `computeVinylsStats` no produce `NaN`; el backfill efectivo ocurre en la
  primera escritura sobre ese doc.
- **AC-V37 (REQ-V18, UI-V11):** Dado el editor, Cuando se guarda sin artista o
  sin título, Entonces aparece el error en español en `vinyl-edit-error` y no
  se escribe en Firestore.
- **AC-V38 (ALG-V10, ALG-V12):** Dado el catálogo, Cuando se pulsa «Añadir a la
  colección» en un lanzamiento no duplicado, Entonces el alta es inmediata con
  los valores por defecto de AC-V09; si ya está en la colección, el botón
  aparece desactivado con «En colección».
- **AC-V39 (ALG-V08):** Dada la pestaña «Mi Colección» renderizando 50
  vinilos, Cuando se examina el registro de red, Entonces se producen 0
  consultas a subcolecciones `notes` (carga perezosa solo al abrir la ficha).
- **AC-V40 (UI-V11, ALG-V13):** Dado el editor, Cuando se elige un archivo de
  imagen válido, Entonces `vinyl-edit-cover-preview` se actualiza en vivo y al
  guardar el doc recibe `coverDataUrl`; Dado un archivo que no es imagen,
  Entonces se muestra el aviso en español y no se guarda portada.
- **AC-V41 (ALG-V01):** Dada una colección vacía, Cuando se carga la sección,
  Entonces cada casilla de estadísticas muestra «—» (no `0` como número roto
  ni `NaN`).
- **AC-V42 (API-V07, ALG-V13, D-V15):** Dado un archivo de imagen que tras el
  redimensionado a 500×500 JPEG sigue pesando >900 KB, Cuando se guarda el
  editor, Entonces `attachCoverDataUrl` devuelve `null`, se muestra
  «La imagen es demasiado grande. Usa una de menos de 900 KB.» y el documento
  nunca supera 1 MB.

---

## Non-functional

| ID | Categoría | Límite medible |
|---|---|---|
| NFR-V01 | Rendimiento | Filtrado + orden + stats de 500 documentos ≤100 ms en portátil medio; render inicial de la sección ≤1 s. **Done-when**: benchmark con 500 documentos sintéticos registra p95 ≤100 ms y la sección queda visible ≤1 s tras pulsar «Vinilos»; ambos valores anotados en el PR |
| NFR-V02 | Accesibilidad | Diálogos con foco inicial en el primer campo, ESC cierra y restaura el foco; todos los controles con `<label>` o `aria-label`; contraste AA (WCAG 2.1: ≥4,5:1 texto normal, ≥3:1 texto grande, iconos de control y anillo de foco). **Done-when**: axe/Lighthouse sobre `#vinyls-section` y `#vinyl-detail` con 0 violaciones `color-contrast`/`label`/`focus-order` y prueba de teclado (Tab + ESC) documentada en el PR (AC-V34) |
| NFR-V03 | Codificación | UTF-8 sin BOM en todos los ficheros tocados; `<meta charset="UTF-8">` intacto; cero caracteres de reemplazo; UI en `es-ES` con tildes y eñe |
| NFR-V04 | Cuota y red | MusicBrainz sin clave pero con política 1 req/s: cola serializada ≥1000 ms y `User-Agent` propio. Discogs solo con token: debounce 300 ms y mínimo 2 caracteres (código de barras 8–14 dígitos exceptuado), caché de sesión ≤50 entradas, 1 petición de detalle por vinilo con `metadataCachedAt`, timeout 10 s, catálogo solo página 1. **Done-when**: una misma búsqueda repetida dentro de la sesión produce 1 petición, reabrir 10 fichas cacheadas produce 0 peticiones y con el token vacío no se emite ninguna petición a `api.discogs.com` |
| NFR-V05 | Arquitectura | Cero dependencias nuevas; ESM nativos sin build; solo `js/firebase.js` importa URLs de CDN; `js/movies/*`, `js/series/*`, `js/games/*`, `js/books/*` y `js/vinyls/*` no se importan entre sí; dentro de `js/vinyls/` solo `vinylsView.js` orquesta. **Done-when**: `package.json` sin `dependencies` nuevas, `rg "cdn\.jsdelivr|gstatic" js/vinyls/` da 0 coincidencias y cada módulo carga con `node --input-type=module` sin error |
| NFR-V06 | Consistencia de escritura | El borrado de un vinilo incluye su subcolección `notes` y la limpieza de estanterías en `writeBatch` con ≤400 escrituras por lote; los derivados (`decadeId`) se recalculan, nunca se incrementan a ciegas. **Done-when**: borrar un vinilo con 5 notas produce exactamente 1 lote y `collectionIds` queda limpio tras eliminar su estantería |
| NFR-V07 | Tests | `node --experimental-test-module-mocks --test "tests/vinyls/*.test.mjs"` en verde, sin dependencias externas (solo `node:test`/`node:assert`), siguiendo el patrón de `tests/books/`. **Done-when**: el comando anterior pasa en local y las suites citan los AC de su fila en `tasks.md` |

---

## Decisions and open questions

- **D-V01 — `DISCOGS_TOKEN` en `js/config.js`.** A diferencia de
  `GOOGLE_BOOKS_API_KEY` (que ya existía para `books`), `DISCOGS_TOKEN` **no
  existe aún**: T-V02 **crea** `export const DISCOGS_TOKEN = ""` con comentario
  de origen (Discogs → Settings → Developer → Personal access tokens) y de
  degradación. Única localización de la clave: no se usa en Firestore, en la UI
  ni en ningún otro fichero. Si está vacía ⇒ `isDiscogsConfigured()==false`,
  0 peticiones a `api.discogs.com`, aviso informativo `vinyls-mb-warning` y el
  catálogo sigue siendo 100 % funcional con MusicBrainz + alta manual (AC-V01).
- **D-V02 — Discogs primaria, MusicBrainz respaldo, Cover Art Archive para
  portadas.** Discogs da mejor cobertura de lanzamientos físicos (catno,
  barcode, formats, tracklist), pero exige token y tiene cuota; MusicBrainz no
  requiere clave y su política 1 req/s se respeta con cola serializada. El
  fallback es automático y silencioso; CAA solo se usa para resultados de
  MusicBrainz (los de Discogs ya traen `cover_image`).
- **D-V03 — Identidad de documento.** `dg-${discogsReleaseId}`,
  `mb-${mbid}` o auto-ID de Firestore en el alta manual. El orden de atribución
  respeta la fuente declarada en `source`; `source` y el id son inmutables tras
  un merge (AC-V09, AC-V10).
- **D-V04 — Orden de deduplicado.** Contra el snapshot ya cargado:
  `barcode` → `discogsReleaseId` → `mbid` → `artistNormalized` +
  `titleNormalized`. El código de barras va primero porque es el identificador
  físico inequívoco de una edición. Precondición: la colección se carga antes
  de poder añadir (la vista lo garantiza). El orden es estricto y determinista
  para que sea testeable (AC-V10).
- **D-V05 — Tracklist embebido en el documento.** El tracklist vive en
  `tracklist[]` dentro del doc del vinilo, no en subcolección: es un metadato
  de catálogo que se pinta completo en la ficha, rara vez supera ~30 pistas
  (tope 100) y así la colección se renderiza sin llamadas externas. Las notas
  por pista (comentarios del usuario) sí van en la subcolección `notes` con
  `trackRef` (D-V14).
- **D-V06 — Portadas sin roturas.** Orden de resolución: `cover_image` de
  Discogs → `coverartarchive.org/release/{mbid}/front-500` (MusicBrainz) →
  `coverDataUrl` local → placeholder CSS. Todo `<img>` lleva `onerror` que
  pinta la caja placeholder; un 404 de CAA nunca deja un icono roto (AC-V05).
- **D-V07 — Inventario económico con números, no strings.** `purchasePrice` y
  `estimatedValue` se guardan como `number | null` (con parseo de coma decimal
  en cliente, ALG-V04) y `currency` como código ISO; así el sumatorio y la
  media de ALG-V01 no dependen de formatos de texto y los índices/estadísticas
  no ven `NaN` (AC-V29, AC-V36).
- **D-V08 — `decadeId` (slug) derivado de `releaseYear`.** La década se
  guarda como slug (`"1970s"`) recalculado en cada escritura del año: permite
  igualdad en servidor con índice compuesto (DB-V05) y evita rangos
  `startAt/endAt` que excluirían docs con `releaseYear:null`. Sin año ⇒
  `decadeId:null` y el filtro de décadas lo omite (queda en cliente).
- **D-V09 — Moneda de las estadísticas.** La barra formatea en EUR con
  `Intl.NumberFormat("es-ES")`. Los docs con `currency:"USD"`/`"GBP"` se
  suman tal cual **sin conversión** (Q-V02): la moneda se guarda en el doc y
  el precio se ve en su moneda en la ficha, pero las estadísticas agregadas
  asumen EUR para no inventar tipos de cambio.
- **D-V10 — Filtros al servidor.** Solo van al servidor la igualdad de
  `ownershipStatus` (o `isFavorite==true`) + ≤1 `array-contains`
  (`collectionIds`) + igualdad opcional de `decadeId` cuando no hay estantería;
  con estado `all`, estantería y década se filtran en cliente; formato,
  búsqueda y **todo** el orden van al cliente (mismo motivo que
  D-M07/D-S07/D-G10/D-B10: evitar la explosión de índices y no excluir
  documentos con campos nulos).
- **D-V11 — Normalización de documentos heredados.** Los documentos creados
  por versiones previas de la app pueden carecer de campos nuevos. En vez de un
  script de migración se normaliza en **lectura** (`normalizeVinylDoc`,
  ALG-V11) y el backfill efectivo ocurre en la primera escritura sobre ese
  documento (DB-V04): filtros, orden, estadísticas y render nunca ven
  `undefined`/`NaN` (AC-V36), no se reescriben documentos que el usuario no
  toca y la degradación es reversible en cliente.
- **D-V12 — Guardado en la ficha.** Estado de posesión (con su regla de
  `acquiredAt`), favorito, condiciones Goldmine y estanterías se guardan de
  inmediato; fecha de adquisición, precio, moneda, valor estimado, rating,
  reseña y etiquetas requieren «Guardar» con aviso `dirty-warning` (patrón
  D-M09/D-G13/D-B12). Las notas se gestionan fuera del bloque «Guardar» y se
  guardan inmediatamente (AC-V15, AC-V35).
- **D-V13 — Valores por defecto.** Alta desde catálogo y manual ⇒
  `ownershipStatus:"owned"` con `acquiredAt` = hoy si no se especifica
  (inventario del coleccionista), `currency:"EUR"`, `purchasePrice:null`,
  `estimatedValue:null`, `conditionMedia`/`conditionSleeve:""`
  («Sin especificar», porque el estado físico desconocido no debe
  inventarse), `vinylFormat:null` y `rpm:null`.
- **D-V14 — Notas en subcolección.** Las notas de escucha/prensaje/origen viven
  en `vinyls/{vinylId}/notes/{noteId}` y no en el documento del vinilo: notas
  frecuentes no deben inflar el doc ni violar el límite de 1 MB, y el filtro
  por categoría/«Fijadas» se aplica en cliente sobre la única consulta de la
  subcolección (AC-V20..AC-V22, NFR-V06).
- **D-V15 — Data URL con guardia de tamaño.** La portada local se convierte a
  Data URL JPEG 500×500 (calidad 0,8) con guardia ≤900 KB: el límite de
  documento de Firestore es 1 MB y el doc ya lleva metadatos y tracklist. Si
  tras comprimir sigue pesando más ⇒ `null` + aviso `vinyls-cover-error`, y el
  usuario puede usar `coverUrl` como alternativa (AC-V42).
- **D-V16 — Cola de MusicBrainz.** Toda petición a MusicBrainz pasa por una
  cola de módulo que serializa y garantiza ≥1000 ms desde el lanzamiento
  anterior (política oficial 1 req/s), con `User-Agent: PersonalTracker/…`:
  evita el HTTP 503/429 por abuso y es determinista y testeable (AC-V07).
- **D-V17 — Sin valoraciones externas.** Las valoraciones de la comunidad de
  Discogs quedan fuera de alcance (proposal §2.2): la única nota es
  `userRating` (0–10). La ficha no muestra «★ externa» y los índices/estados no
  incluyen `externalRating`; si en el futuro se quiere, será un delta propio.
- **Q-V01 — Heurística de enrutado barcode/catno.** Un nº de catálogo o un
  código de barras pueden confundirse con un texto libre (falsos positivos
  posibles); la búsqueda libre `q` siempre está disponible y el aviso de
  resultados vacíos sugiere reintentar como texto (AC-V03). El delta no exige
  precisión ≥X % en el enrutado, solo sus 3 rutas observables.
- **Q-V02 — Moneda única en estadísticas.** La app no convierte divisas: los
  precios en `USD`/`GBP` se muestran en su moneda en la ficha y entran en las
  estadísticas EUR tal cual. Si el usuario mezcla monedas, la inversión total
  es aproximada; se documenta y no se bloquea nada.
- **Q-V03 — Cuota/CORS de Discogs y punto único de red.** Discogs exige token
  y aplica rate limit por token; verificar en la primera ejecución la latencia
  de `api.discogs.com` y el CORS del navegador. Si cambian los endpoints, el
  punto único a tocar es `vinylsApiClient.js` (D-V02).
- **Q-V04 — Tests de vista y performance.** ¿Añadir una suite `vinylsView.test.mjs`
  y tests de performance automatizados en un cambio posterior? Este delta
  incluye suites de cliente, estado, repositorio, un AC de navegación y el
  benchmark de estado (Q-V03/Q-B03 de books como precedente).
