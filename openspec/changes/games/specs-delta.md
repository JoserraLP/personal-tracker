# specs-delta — Cambio «games» (Videojuegos)

Base: `specs/00-overview.md`. Namespace de este cambio: `*-G*`. Los requisitos
MODIFIED conservan su ID base. Textos explicativos en español; identificadores,
campos y valores internos en inglés.

---

## ADDED Requirements

### Resumen (REQ-G)

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-G01 | Integración dual: RAWG API v1 (búsqueda, 3 listas, ficha, expansiones) + Steam Proxy (`GET /owned`) + alta manual sin red, con degradación independiente por fuente | must |
| REQ-G02 | Alta manual de juegos sin conexión o sin resultados en RAWG | must |
| REQ-G03 | Metadatos completos en tarjeta y ficha: portada (RAWG `background_image` o cabecera Steam), fondo, título, fecha y año de lanzamiento, plataformas, desarrollador y editor, géneros, etiquetas de catálogo, sinopsis, duración media, `metacritic`/`rating`/`ratings_count`, enlace a tienda (`storeUrl`) y enlace a la ficha RAWG (`rawgUrl` desde `slug`) | must |
| REQ-G04 | Repositorio personal en `users/{uid}/games/{gameId}` con caché de metadatos (sin llamadas externas al renderizar la biblioteca) y sincronización Steam sin duplicados | must |
| REQ-G05 | Estados `backlog\|playing\|completed\|dropped\|wishlist` + interruptor de favorito (`isFavorite`) desde tarjeta y ficha | must |
| REQ-G06 | Propiedad y plataforma: `owned` (automático al importar de Steam), `platform` principal y `store` (storefront) | must |
| REQ-G07 | Tiempo y partidas: `playtimeMinutes` editable y actualizable desde Steam, `completionCount` y fechas `startedAt`/`completedAt`/`lastPlayedAt` | must |
| REQ-G08 | `userRating` (0–10, medios puntos, independiente de `metacritic`/`rating`), `userReview`, `tags` propios y `hasSpoilers` | must |
| REQ-G09 | Subcolección `dlcs` por juego: carga automática desde RAWG additions + alta manual, con propiedad (`owned`), estados, favorito, puntuación y comentario | must |
| REQ-G10 | Sección «DLCs y Expansiones» dentro de la ficha: contador «N de M DLCs en propiedad», fila con «Lo tengo / No lo tengo» en un clic y filtros «Todos» / «En propiedad» / «Pendientes de comprar» | must |
| REQ-G11 | Colecciones propias (`game_collections`) con multi-asignación (`collectionIds`) y filtrado por colección | must |
| REQ-G12 | Sección con 3 pestañas: «Explorar catálogo», «Mi biblioteca» (botón «Sincronizar con Steam») y «Mis colecciones», accesible desde la navegación principal | must |
| REQ-G13 | Búsqueda instantánea + filtros combinables (estado con `all`/`favorites`, plataforma, propiedad, género, colección) + 7 claves de orden | must |
| REQ-G14 | Barra de estadísticas rápidas: completados, en curso, juegos y DLCs en propiedad, horas totales y mi nota media frente a la nota media externa (Metacritic/RAWG) | must |
| REQ-G15 | Reglas/índices Firestore limpios (owner-only sin validaciones restrictivas), arquitectura modular `js/games/` sin frameworks y UTF-8 sin BOM | must |
| REQ-G16 | Tests automatizados en `tests/games/*.test.mjs` ejecutables con `node --test` | must |
| REQ-G17 | Lectura tolerante de documentos heredados de la colección `games` (creados por versiones previas sin `status`, `dlcCount`, `titleNormalized`, …): normalización en cliente con valores por defecto, sin migración forzada y sin `NaN` en las estadísticas | must |

---

### API — Cliente unificado RAWG + Steam Proxy (API-G)

Dos fuentes con parámetros distintos, **un único punto de red**:
`js/games/gamesApiClient.js` (no importa URLs de CDN, cumple REQ-C1).

**RAWG** — base `https://api.rawg.io/api`, parámetro fijo `key` =
`RAWG_API_KEY` de `js/config.js`, `page_size=20` en listas y 50 en additions:

| ID | Método | Path | Request (query) | Response | Errores |
|---|---|---|---|---|---|
| API-G01 | GET | `/games` | `search` (≥2 chars), `page=1` | `RawgPagedResult` | `NO_API_KEY`, `NETWORK`, `HTTP_401`, `HTTP_429`, `PARSE` |
| API-G02 | GET | `/games` | `ordering=-added`, `page=1` («Populares») | `RawgPagedResult` | ídem |
| API-G03 | GET | `/games` | `ordering=-metacritic`, `page=1` («Mejor valoradas») | `RawgPagedResult` | ídem |
| API-G04 | GET | `/games` | `dates={hoy−365d},{hoy}`, `ordering=-released`, `page=1` («Lanzamientos recientes») | `RawgPagedResult` | ídem |
| API-G05 | GET | `/games/{id}` | — | `RawgGameDetail` | ídem + `HTTP_404` |
| API-G06 | GET | `/games/{id}/additions` | `page=1`, `page_size=50` | `RawgPagedResult` | ídem; **`HTTP_404` ⇒ `[]`** (sin expansiones) |

**Steam Proxy** — base `STEAM_PROXY_URL` (ya existe en `js/config.js`; sin
clave, el secreto vive en el worker). El worker desplegado **solo expone
`/owned`** (D-G02):

| ID | Método | Path | Request (query) | Response | Errores |
|---|---|---|---|---|---|
| API-G07 | GET | `/owned` | `steamid` (SteamID64, 17 dígitos) | `SteamOwnedResponse` | `NO_STEAM_CONFIG`, `STEAM_ID_INVALID` (400), `HTTP_404` (ruta no soportada), `NETWORK`, `PARSE` |

**Helpers de imagen/tienda** (URLs construidas en cliente, sin petición):

| ID | Método | Path | Response |
|---|---|---|---|
| API-G08 | — | `https://cdn.akamai.steamstatic.com/steam/apps/{appId}/header.jpg` · `https://store.steampowered.com/app/{appId}/` | `string \| null` (`null` si `appId == null`) |

Contratos TypeScript (`js/games/gamesApiClient.js`):

```ts
export type GamesErrorCode =
  | "NO_API_KEY" | "NO_STEAM_CONFIG" | "STEAM_ID_INVALID"
  | "NETWORK" | "HTTP_401" | "HTTP_404" | "HTTP_429" | "PARSE";
export class GamesApiError extends Error { readonly code: GamesErrorCode; }

export interface RawgGameSummary {
  id: number;
  title: string;                 // name
  coverUrl: string | null;       // background_image
  releaseDate: string | null;    // "YYYY-MM-DD" (released)
  releaseYear: number | null;    // derivado; null si no hay fecha
  platformNames: string[];       // platforms[].platform.name, ≤20
  genreNames: string[];          // genres[].name (RAWG, en)
  metacritic: number | null;     // 0–100
  rating: number | null;         // 0–5
  ratingCount: number | null;    // ratings_count
}
export interface RawgGameDetail extends RawgGameSummary {
  backgroundUrl: string | null;     // background_image_additional ?? background_image
  developers: string[];             // developers[].name, ≤10
  publishers: string[];             // publishers[].name, ≤10
  rawgTags: string[];               // tags[].name, ≤20
  overview: string;                 // description_raw, ≤2000 ("" si no hay)
  avgPlaytimeHours: number | null;  // playtime (horas de media)
  storeUrl: string | null;          // stores[0].url
  rawgUrl: string | null;           // `slug` → https://rawg.io/games/{slug}
}
export interface RawgPagedResult {
  page: number; totalPages: number; results: RawgGameSummary[];
}
export interface SteamOwnedGame {
  steamAppId: number;
  name: string;
  playtimeMinutes: number;      // playtime_forever (minutos)
  lastPlayedAt: number | null;  // rtime_last_played (epoch s); null si nunca
}
export interface SteamOwnedResponse {
  games: SteamOwnedGame[];
  total: number;
  hint?: string;                // texto orientativo del worker (perfil no público)
}

export function isRawgConfigured(): boolean;    // RAWG_API_KEY.trim() !== ""
export function isSteamConfigured(): boolean;   // STEAM_PROXY_URL.trim() !== ""
export function validateSteamId(raw: string): string;  // lanza STEAM_ID_INVALID

export function searchGames(query: string, page?: number): Promise<RawgPagedResult>;
export function fetchPopular(page?: number): Promise<RawgPagedResult>;
export function fetchTopRated(page?: number): Promise<RawgPagedResult>;
export function fetchRecentReleases(page?: number): Promise<RawgPagedResult>;
export function fetchRawgGameDetail(rawgId: number): Promise<RawgGameDetail>;
export function fetchRawgAdditions(rawgId: number): Promise<RawgPagedResult>;
export function fetchOwnedSteamGames(steamId: string): Promise<SteamOwnedResponse>;

export function steamHeaderUrl(appId: number | null): string | null;  // API-G08
export function steamStoreUrl(appId: number | null): string | null;    // API-G08
export function clearGamesCache(): void;   // solo para pruebas/depuración
```

Comportamiento:

- `fetch` con `AbortController` y timeout 10 s; todo error se lanza como
  `GamesApiError` (nunca promesa rechazada sin capturar).
- `isRawgConfigured() === false` ⇒ las funciones RAWG lanzan `NO_API_KEY` **sin
  hacer red** (ALG-G05). `isSteamConfigured() === false` ⇒
  `fetchOwnedSteamGames` lanza `NO_STEAM_CONFIG` sin red.
- **Adaptador Steam defensivo (D-G03)**: `/owned` devuelve
  `{ games, total, hint? }` y los ítems se normalizan aceptando tanto
  `appid|appId`, `playtime_forever|playtimeMinutes` como
  `rtime_last_played|lastPlayedAt`. Si el contrato real difiere, solo se toca
  este adaptador (Q-G01).
- **Caché de sesión (ALG-G07)**: listas de catálogo y resultados de búsqueda
  se guardan en un `Map` de módulo con clave de URL (máx. 50 entradas). La ficha
  no se cachea aquí: la persistencia es del repositorio (`detailCachedAt`).

---

### Data model (DB-G)

#### DB-G01 — `users/{uid}/games/{gameId}`

| Campo | Tipo | Restricciones / notas |
|---|---|---|
| `gameId` (doc id) | string | `String(rawgId)` si `source=="rawg"`; `steam-${steamAppId}` si `source=="steam"`; auto-ID de Firestore si `source=="manual"` (D-G05) |
| `source` | `"rawg" \| "steam" \| "manual"` | origen de creación |
| `rawgId` | `number \| null` | id RAWG; `null` en manual y en Steam puro |
| `steamAppId` | `number \| null` | id de Steam; se completa al sincronizar |
| `title` | string | 1–200 |
| `titleNormalized` | string | `NFD` − marcas − minúsculas; dedup y búsqueda (D-G05) |
| `coverUrl` | `string \| null` | RAWG `background_image` o cabecera Steam (API-G08) |
| `backgroundUrl` | `string \| null` | RAWG `background_image_additional` o `background_image` |
| `releaseDate` | `string \| null` | `"YYYY-MM-DD"` |
| `releaseYear` | `number \| null` | derivado; `null` en manual sin año |
| `platforms` | `string[]` | ≤20 nombres RAWG (se muestran en la ficha) |
| `platform` | `string \| null` | plataforma principal: `"Steam"`, `"PC"`, `"PS5"`, `"PS4"`, `"Xbox"`, `"Switch"`, `"Steam Deck"`, `"Otro"` (diccionario `PLATFORM_OPTIONS`, UI-G11) |
| `developers` | `string[]` | ≤10 |
| `publishers` | `string[]` | ≤10 |
| `genres` | `string[]` | nombres RAWG (en) ≤10; fuente del filtro de género (D-G08) |
| `rawgTags` | `string[]` | ≤20 etiquetas de **catálogo** RAWG; `tags` es del usuario (D-G09) |
| `overview` | string | ≤2000; `""` si no hay |
| `avgPlaytimeHours` | `number \| null` | RAWG `playtime` (horas de media) |
| `metacritic` | `number \| null` | 0–100; `null` en manual/Steam puro |
| `rawgRating` | `number \| null` | RAWG `rating`, 0–5 |
| `rawgRatingCount` | `number \| null` | RAWG `ratings_count` |
| `storeUrl` | `string \| null` | RAWG `stores[0].url` o tienda Steam (API-G08) |
| `rawgUrl` | `string \| null` | `https://rawg.io/games/{slug}` construido desde el `slug` de RAWG; `null` en manual y en Steam puro (REQ-G03) |
| `store` | `string \| null` | storefront: `"Steam"`, `"Epic Games"`, `"GOG"`, `"PS Store"`, `"Xbox / Microsoft Store"`, `"Nintendo eShop"`, `"Itch.io"`, `"Humble"`, `"Otro"` |
| `dlcCount` | number | entero 0–1000; nº de docs de la subcolección (recalculado, D-G11) |
| `ownedDlcCount` | number | 0–`dlcCount`; docs con `owned:true` (recalculado) |
| `dlcsSyncedAt` | `timestamp \| null` | marca de que el alta automática desde RAWG ya se intentó (una vez por juego, ALG-G08) |
| `status` | `"backlog" \| "playing" \| "completed" \| "dropped" \| "wishlist"` | valor interno inglés |
| `owned` | boolean | `true` automático al importar de Steam (AC-G10) |
| `playtimeMinutes` | number | entero ≥0; editable y `max` con Steam (D-G07) |
| `completionCount` | number | entero 0–1000; partidas/completados |
| `startedAt` | `timestamp \| null` | primera transición a `playing` |
| `completedAt` | `timestamp \| null` | último paso por `completed`; `null` si `completionCount==0` |
| `lastPlayedAt` | `timestamp \| null` | máx. con `rtime_last_played` de Steam |
| `isFavorite` | boolean | — |
| `userRating` | `number \| null` | 0–10, paso 0.5 (ALG-G09) |
| `userReview` | `string \| null` | ≤2000 |
| `tags` | `string[]` | ≤20 elems, ≤30 chars c/u (etiquetas propias) |
| `hasSpoilers` | boolean | — |
| `collectionIds` | `string[]` | ≤50 ids de `game_collections` |
| `detailCachedAt` | `timestamp \| null` | ver ALG-G06 |
| `addedAt` | `timestamp` | `serverTimestamp()` en alta |
| `updatedAt` | `timestamp` | `serverTimestamp()` en cada escritura |

#### DB-G02 — `users/{uid}/games/{gameId}/dlcs/{dlcId}`

| Campo | Tipo | Restricciones / notas |
|---|---|---|
| `dlcId` (doc id) | string | `String(rawgId)` si procede de RAWG additions; auto-ID en alta manual |
| `title` | string | 1–200 |
| `releaseDate` | `string \| null` | `"YYYY-MM-DD"` (RAWG `released`) |
| `coverUrl` | `string \| null` | RAWG `background_image` |
| `steamAppId` | `number \| null` | opcional |
| `rawgId` | `number \| null` | id de la expansión en RAWG |
| `owned` | boolean | **indicador «Lo tengo»**, `false` por defecto |
| `status` | `"pending" \| "playing" \| "completed" \| "skipped"` | etiquetas UI en UI-G11 |
| `isFavorite` | boolean | — |
| `userRating` | `number \| null` | 0–10, paso 0.5 |
| `userReview` | string | ≤2000; `""` por defecto; **aquí se guardan las notas del alta manual** (D-G04) |
| `addedAt` | `timestamp` | `serverTimestamp()` |
| `updatedAt` | `timestamp` | `serverTimestamp()` |

No se copian los metadatos del juego padre: cada fila resuelve todo desde su
propio documento y, si `coverUrl` es `null`, se reutiliza la portada del padre
en la UI.

#### DB-G03 — `users/{uid}/game_collections/{collectionId}`

| Campo | Tipo | Restricciones |
|---|---|---|
| `name` | string | 1–60, único por usuario (el repo comprueba duplicados antes de crear) |
| `description` | `string \| null` | ≤300 |
| `createdAt` / `updatedAt` | `timestamp` | `serverTimestamp()` |

No almacena `gameIds`: los juegos referencian con `collectionIds` (un juego
puede estar en 0, 1 o varias colecciones) y el recuento se calcula en cliente.

#### DB-G04 — Convención de identidad, deduplicado, contadores y upsert

- **Alta desde catálogo RAWG**: `addFromRawg` hace upsert por doc id
  `String(rawgId)`; si ya existe **no** pisa campos personales (`status`,
  `userRating`, `owned`, …) y devuelve el id existente (sin duplicados).
- **Alta manual**: auto-ID + `source:"manual"`, `rawgId:null`,
  `steamAppId:null`, `metacritic:null`. No se deduplica por título (existen
  remakes y versiones).
- **Deduplicado previo (D-G05)**: antes de importar desde Steam o de añadir
  desde RAWG se comprueba contra el **snapshot de biblioteca ya cargado**, en
  este orden: (1) `steamAppId`, (2) `rawgId`, (3) `titleNormalized`. Si hay
  coincidencia se **actualiza** ese documento (merge de metadatos + horas +
  `owned`) en lugar de crear uno nuevo. Precondición: la biblioteca se carga
  antes de sincronizar (la vista lo garantiza).
- **El id y `source` son inmutables tras un merge**: los ids de documento de
  Firestore no se pueden cambiar y `source` documenta el **origen de creación**
  (no se reescribe). La identidad consolidada vive en los campos `steamAppId` y
  `rawgId`, que la sincronización/añadida rellena sobre el doc existente (p. ej.
  un doc manual con `source:"manual"` gana `steamAppId` pero conserva id auto-ID
  y `source:"manual"`). Ver AC-G11.
- **Backfill de docs heredados (REQ-G17)**: al escribir sobre un documento que
  carezca de campos nuevos (`dlcCount`, `ownedDlcCount`, `titleNormalized`,
  `collectionIds`, `status`, …) se completan en esa misma escritura con sus
  valores por defecto (ALG-G11), sin script de migración.
- **Sincronización Steam (D-G07)**: sobre el doc existente o nuevo,
  `owned:true`, `steamAppId`, `platform:"Steam"` y `store:"Steam"` solo si
  estaban vacíos, `playtimeMinutes = max(actual, Steam)` y
  `lastPlayedAt = max(actual, Steam)`; nunca se reduce un valor.
- **Contadores de DLC en el padre (D-G11)**: toda escritura de DLC (alta
  automática, manual, toggle `owned`, cambio de estado, borrado) viaja en un
  **único `writeBatch`** que incluye el recálculo de `dlcCount`,
  `ownedDlcCount`, `dlcsSyncedAt` y `updatedAt` del padre. Los contadores se
  **recalculan** a partir del conjunto de documentos recibido, nunca se
  incrementan a ciegas. ≤400 escrituras de DLC por lote.
- **Borrado en cascata**: `deleteGame` borra primero los documentos de `dlcs`
  (≤400 por lote) y después el documento del juego; `deleteCollection` limpia
  el id de `collectionIds` de los juegos afectados (≤400 por lote).
- Ninguna función del repo acepta `uid` paramétrico: el uid sale de
  `auth.currentUser` y se lanza `SESSION_EXPIRED` sin sesión (SEC-G03).

#### DB-G05 — Índices compuestos requeridos (`firestore.indexes.json`)

`queryScope: COLLECTION`, `collectionGroup: "games"`. Solo filtros van al
servidor (el orden y el resto de filtros en cliente, D-G10):

| # | Campos |
|---|---|
| 1 | `status ASC` + `genres CONTAINS` |
| 2 | `status ASC` + `collectionIds CONTAINS` |
| 3 | `status ASC` + `genres CONTAINS` + `collectionIds CONTAINS` |
| 4 | `isFavorite ASC` + `genres CONTAINS` |
| 5 | `isFavorite ASC` + `collectionIds CONTAINS` |
| 6 | `isFavorite ASC` + `genres CONTAINS` + `collectionIds CONTAINS` |

`status` (un valor) y `isFavorite` son exclusivos entre sí («Favoritos» es el
pseudofiltro de estado), por eso no se necesitan índices cruzados entre ambos.
`platform`, `owned`, la búsqueda y el orden **no** generan índices (D-G10). La
subcolección `dlcs` se lee con una única consulta de colección por juego
(`collection(gameDoc, "dlcs")`, sin orden): no requiere índice compuesto, y **no
se usan `collectionGroup`** para no depender de reglas especiales (mismo
razonamiento que D-S04).

---

### Security (SEC-G)

| ID | Regla |
|---|---|
| SEC-G01 | El match existente `match /games/{itemId}` se **sustituye** por `match /games/{document=**}`: `allow read, write: if isAllowedUser() && isOwner(userId);` **sin funciones `isValid*()`**. El wildcard recursivo cubre `users/{uid}/games/{gameId}` **y** `users/{uid}/games/{gameId}/dlcs/{dlcId}` con una sola regla: campos opcionales, `null` y documentos parciales nunca se bloquean (AC-G30); la validación de formato es responsabilidad del cliente (ALG-G09) |
| SEC-G02 | `match /game_collections/{id}` (nuevo): misma regla limpia `allow read, write: if isAllowedUser() && isOwner(userId);` |
| SEC-G03 | El cliente solo construye rutas `users/{auth.uid}/…`; el repo lanza `SESSION_EXPIRED` si no hay sesión. Toda consulta exige `isAllowedUser()` (allowlist) además del owner. Sin acceso cruzado entre usuarios |

`isAllowedUser()`, `isOwner()` y **todos** los matches previos (movies,
movie_collections, series, series_collections, entries, …) se conservan
intactos (REQ-F2 MODIFIED). La ausencia de `isValid*()` es deliberada y sigue el
patrón ya probado en `series` (SEC-S01): los documentos combinan campos
opcionales/nulos de tres fuentes (RAWG, Steam y usuario) y cualquier validación
restrictiva rompería la alta manual, la sincronización y los parches parciales.

---

### UI (UI-G)

Textos visibles en español (`es-ES`), IDs estables (REQ-C2). Contenedor:
`#games-section` dentro de `#app-main`, inicialmente `hidden`.

| ID | Pantalla / componente | IDs estables | API usada |
|---|---|---|---|
| UI-G01 | Entrada de nav + sección con 3 pestañas (`role="tablist"`, `aria-selected`) | `nav-games` («Videojuegos»), `games-section`, `games-tab-catalog` («Explorar catálogo»), `games-tab-library` («Mi biblioteca»), `games-tab-collections` («Mis colecciones»), `games-panel-catalog`, `games-panel-library`, `games-panel-collections` | — |
| UI-G02 | Barra de estadísticas superior (siempre visible, sobre las pestañas) | `games-stats`, `games-stats-completed` («Completados»), `games-stats-playing` («En curso»), `games-stats-owned` («Juegos en propiedad»), `games-stats-owned-dlcs` («DLCs en propiedad»), `games-stats-hours` («Horas»), `games-stats-avg-user` («Mi nota media»), `games-stats-avg-external` («Nota media externa»; `title` «Nota media Metacritic/RAWG») | ALG-G01 |
| UI-G03 | Explorar catálogo: buscador instantáneo (debounce 300 ms, ≥2 chars) + 3 secciones «Populares», «Mejor valoradas (Metacritic)», «Lanzamientos recientes» (página 1); con resultados de búsqueda las listas se ocultan | `games-catalog-search`, `games-catalog-results`, `games-catalog-sections`, `games-catalog-grid`, `games-catalog-empty` («Sin resultados para «X».»), `games-catalog-error` | API-G01..G04 |
| UI-G04 | Tarjeta de juego (compartida catálogo/biblioteca) | `<article class="game-card">`: `game-card-open` (portada + título + año + `★ 87` Metacritic, o `★ 4,5` RAWG si no hay Metacritic), `game-card-add` (solo catálogo: alta inmediata con `status:"backlog"`; si ya está en biblioteca, botón desactivado con «En biblioteca»), `game-card-favorite` (solo biblioteca, `aria-pressed`, alterna `isFavorite`), `game-card-owned` (badge «En propiedad», solo si `owned`), `game-card-hours` («123 h», solo biblioteca), badge de estado en español | API-G08, DB-G01 |
| UI-G05 | Mi biblioteca: buscador + filtros + orden + sincronización | `games-library-search`, `games-library-status` (opciones: «Todos», «Jugando», «Pendientes», «Completados», «Abandonados», «Lista de deseos», «Favoritos»), `games-library-platform` («Todas» + `PLATFORM_OPTIONS`), `games-library-owned` («Todos», «En propiedad», «Sin propiedad»), `games-library-genre` («Todos» + géneros presentes, etiquetas `GENRE_LABELS_ES`), `games-library-collection` («Todas» + nombres), `games-library-clear` («Limpiar filtros»), `games-library-sort` («Fecha de añadido», «Último jugado», «Horas jugadas», «Mi puntuación», «Nota Metacritic», «Año de estreno», «Título (A-Z)»; defecto «Fecha de añadido»), `games-library-count` («1 juego» / «N juegos»), `games-library-grid`, `games-library-empty`, `games-library-error`, `games-library-sync` («Sincronizar con Steam»), `games-steam-id` (input SteamID64, placeholder `7656119…`), `games-steam-id-error`, `games-sync-status` (`role="status"`, resumen de la sync) | DB-G01, DB-G04, ALG-G02, ALG-G04 |
| UI-G06 | Ficha: `<dialog id="game-detail">` con tres bloques. **Catálogo**: `game-detail-cover`, `game-detail-background`, `game-detail-title`, `game-detail-release` (fecha es-ES), `game-detail-platforms`, `game-detail-developers`, `game-detail-publishers`, `game-detail-genres`, `game-detail-rawg-tags`, `game-detail-overview`, `game-detail-playtime-avg` («12 h de media»), `game-detail-metacritic` («Metacritic 87»), `game-detail-rawg-rating` («RAWG 4,5 (12.345 valoraciones)»), `game-detail-store-link` («Ver en tienda», `target="_blank" rel="noopener noreferrer"`, oculto si `storeUrl == null`), `game-detail-rawg-link` («Ver en RAWG», `target="_blank" rel="noopener noreferrer"` sobre `rawgUrl`, oculto si `rawgUrl == null`). **Seguimiento**: `game-detail-status` (select de 5 estados), `game-detail-favorite` (`aria-pressed`), `game-detail-owned` (checkbox «En propiedad»), `game-detail-platform` (select), `game-detail-storefront` (select), `game-detail-playtime-input` (horas, paso 0,5, admite coma), `game-detail-completion-count` («3 partidas»), `game-detail-completion-inc` («+1 partida»), `game-detail-completion-dec` («−1 partida»), `game-detail-started` (fecha), `game-detail-completed` (fecha), `game-detail-last-played` («Última vez: …» o «—»), `game-detail-user-rating` (0–10 step 0.5), `game-detail-review` (textarea), `game-detail-spoilers` (checkbox «Mi reseña contiene spoilers»), `game-detail-tags` (coma-separado), `game-detail-collections` (checkbox por colección), `game-detail-save` («Guardar»), `game-detail-refresh` («Actualizar datos»), `game-detail-delete` («Eliminar» con confirmación «¿Eliminar este juego de tu biblioteca?»), `game-detail-close` («Cerrar»), `game-detail-dirty-warning` («Cambios sin guardar»), `game-detail-spoiler-warning` («Contiene spoilers» + «Mostrar reseña») | API-G05, DB-G01, ALG-G03, ALG-G06, ALG-G09 |
| UI-G07 | Bloque «DLCs y Expansiones» **dentro** de la ficha | `game-detail-dlcs` (sección), `game-detail-dlcs-heading` («DLCs y Expansiones»), `game-detail-dlcs-count` («2 de 4 DLCs en propiedad»), `game-detail-dlcs-filter` (opciones: «Todos», «En propiedad», «Pendientes de comprar»), `game-detail-dlcs-refresh` («Buscar expansiones»), `game-detail-dlcs-list` (`article.dlc-row`), `game-detail-dlcs-empty` («Este juego no tiene DLCs registrados.»), `game-detail-dlcs-error` («No se pudieron cargar los DLCs. Inténtalo de nuevo.», `role="alert"`), `game-detail-dlc-add` («Añadir DLC manualmente»), `game-detail-dlc-form` con `game-detail-dlc-title` (obligatorio), `game-detail-dlc-release`, `game-detail-dlc-notes`, `game-detail-dlc-submit` («Guardar DLC»), `game-detail-dlc-error` | API-G06, DB-G02, ALG-G08 |
| UI-G08 | Fila de DLC | `<article class="dlc-row">`: `dlc-row-cover` (miniatura 40×40 o portada del padre), `dlc-row-title`, `dlc-row-year`, `dlc-row-owned` (interruptor **«Lo tengo» / «No lo tengo»**, `aria-pressed`, un clic), `dlc-row-status` (select: «Pendiente», «Jugando», «Completado», «Omitido»), `dlc-row-favorite` (estrella, `aria-pressed`), `dlc-row-rating` (0–10 step 0.5, vacío = sin nota), `dlc-row-review-btn` («Comentario», despliega), `dlc-row-review` (textarea), `dlc-row-review-save` («Guardar»), `dlc-row-delete` («Eliminar») | DB-G02, UI-G11 |
| UI-G09 | Mis colecciones: crear / renombrar / describir / eliminar y entrar a filtrar | `games-collections-form`, `games-collection-name`, `games-collection-description`, `games-collection-submit` («Crear colección»), `games-collections-list`, `games-collection-item` (nombre, «N juegos», `games-collection-open`, `games-collection-rename`, `games-collection-delete`), `games-collections-empty` («Aún no tienes colecciones.») | DB-G03 |
| UI-G10 | Alta manual + avisos | `games-manual-open` («Añadir manualmente»), `games-manual-form`, `games-manual-title` (obligatorio), `games-manual-year`, `games-manual-platform` (select), `games-manual-status` (select de 5 estados), `games-manual-submit` («Guardar juego»), `games-manual-error`; `games-rawg-warning` (`role="status"`: «Falta la clave de la API de RAWG: exploración desactivada.» o «No se pudo conectar con RAWG. Puedes añadir el juego manualmente.»); `games-steam-warning` (`role="status"`: «Falta STEAM_PROXY_URL: sincronización desactivada.» o «No se pudo conectar con Steam. Inténtalo de nuevo más tarde.»); `games-error` (`role="alert"`) | REQ-G02, ALG-G05 |
| UI-G11 | Mapas de etiquetas (valor interno inglés → texto UI español) | Juego: `backlog`→«Pendiente», `playing`→«Jugando», `completed`→«Completado», `dropped`→«Abandonado», `wishlist`→«Lista de deseos». DLC: `pending`→«Pendiente», `playing`→«Jugando», `completed`→«Completado», `skipped`→«Omitido». Propiedad: `true`→«Lo tengo», `false`→«No lo tengo». Géneros: `GENRE_LABELS_ES` («Action»→«Acción», «RPG»→«Juego de rol», «Indie»→«Independiente», «Strategy»→«Estrategia», «Simulation»→«Simulación», «Racing»→«Carreras», «Adventure»→«Aventura», «Shooter»→«Disparos», «Platformer»→«Plataformas», «Puzzle»→«Puzle», «Fighting»→«Lucha», «Sports»→«Deportes», «Casual»→«Casual», «Arcade»→«Arcade», «Family»→«Familiar», «Card»→«Cartas», «Board Games»→«Juegos de mesa», «Massively Multiplayer»→«Multijugador masivo»; sin traducción ⇒ nombre literal). Plataformas: `PLATFORM_OPTIONS`. Exportados desde `gamesState.js` como `STATUS_LABELS`, `DLC_STATUS_LABELS`, `OWNED_LABELS`, `GENRE_LABELS_ES`, `PLATFORM_OPTIONS`, `SORT_OPTIONS` | DB-G01, DB-G02 |
| UI-G12 | Accesibilidad y codificación | Foco inicial en el título del diálogo, ESC cierra y devuelve foco al disparador; todo input/select con `<label>`; botones icono con `aria-label`; `aria-pressed` en favorito/propiedad; errores en `role="alert"`; contraste AA; UTF-8 sin BOM y sin caracteres de reemplazo | NFR-G02, NFR-G03 |

---

### Logic (ALG-G)

| ID | Algoritmo | Regla |
|---|---|---|
| ALG-G01 | `computeGamesStats(games)` (puro) | `completedCount` = nº `status=="completed"`; `playingCount` = nº `status=="playing"`; `ownedGames` = nº `owned==true`; `ownedDlcs` = Σ `ownedDlcCount` **solo de los juegos presentes en el snapshot**; `totalHours` = Σ `playtimeMinutes`/60 sobre **todos** los juegos del snapshot (incluidos los de 0 minutos y los no propios: mide el tiempo invertido, no la propiedad), redondeo comercial a 1 decimal; `avgUserRating` = media de `userRating != null`, 1 decimal; `avgExternalRating` = media, sobre los que tengan dato, de `metacritic/10` si no es `null` y si no `rawgRating*2` (ambas escalas normalizadas a 0–10), 1 decimal con redondeo comercial. Los campos se leen ya normalizados (ALG-G11), así que un doc heredado sin `playtimeMinutes`/`ownedDlcCount` cuenta como 0 y nunca produce `NaN`. Vacío ⇒ todas las stats en «—» |
| ALG-G02 | `filterGames` + `sortGames` (puros) | Servidor: 1 igualdad (`status` o `isFavorite==true`) + ≤2 `array-contains` (`genres`, `collectionIds`). Cliente: búsqueda sobre `title` con `normalize("NFD")` + quitar marcas + minúsculas; pseudofiltro de estado `all`/`favorites`; `platform` (igualdad), `owned` (igualdad), `genre` (miembro de `genres`), `collection` (miembro de `collectionIds`). **Valor vs etiqueta de género**: el `select` guarda como **valor** el nombre RAWG en inglés (el mismo que hay en `genres`) y solo muestra la traducción de `GENRE_LABELS_ES`; los géneros sin entrada en el mapa se muestran con su nombre literal (el filtro sigue funcionando). Orden siempre en cliente: `addedAt`/`lastPlayedAt`/`playtimeMinutes`/`userRating`/`metacritic`/`releaseYear` DESC, `title` ASC con `Intl.Collator("es-ES")`; **nulls siempre al final**; desempate `title` ASC. Claves: `addedAt`, `lastPlayedAt`, `playtimeMinutes`, `userRating`, `metacritic`, `releaseYear`, `title` |
| ALG-G03 | Transiciones de estado y partidas (`setStatus`, `incrementCompletion`, `decrementCompletion`, `parsePlaytimeHours`) (puros salvo la escritura) | `setStatus("completed")` desde estado ≠ `completed`: `completedAt=ahora`, `completionCount+1`, `lastPlayedAt=ahora`; desde `completed` (**idempotente**): solo se queda `status` sin tocar contadores. `setStatus("playing")` desde `backlog`/`wishlist` con `startedAt==null`: `startedAt=ahora`. Salir de `completed` a otro estado: solo cambia `status` (historial intacto). `incrementCompletion()`: `completionCount+1` (tope 1000), `completedAt=ahora`, `lastPlayedAt=ahora`, `status→"completed"` **solo** si el estado actual es `playing`, `backlog` o `wishlist` (`dropped` nunca cambia solo); si ya estaba en `completed` **no invoca `setStatus`** (sumado una sola vez). `decrementCompletion()`: `completionCount−1` (mín 0); si llega a 0 ⇒ `completedAt=null` y `status→"playing"` si `startedAt!=null`, si no `status→"backlog"` (nunca queda `completed` con 0 partidas). **Exclusividad**: una misma acción del usuario escribe o `setStatus` o `incrementCompletion`, nunca ambas en un mismo lote ⇒ una pulsación = exactamente una partida. `parsePlaytimeHours(«12,5»)` → 750 minutos; vacío ⇒ error «Introduce las horas jugadas, en positivo (admite decimales).»; no se guarda. «Ahora» = `Timestamp` de la fecha local del cliente; `updatedAt` con `serverTimestamp()` |
| ALG-G04 | `syncSteamLibrary(steamId, snapshot)` | (1) `validateSteamId` ⇒ `STEAM_ID_INVALID` sin red. (2) `fetchOwnedSteamGames`. (3) Por cada ítem, deduplicar contra `snapshot` con `findDuplicateGame` (ALG-G10). (4) Coincidencia ⇒ merge (`owned`, `steamAppId`, `platform`/`store` si vacíos, `playtimeMinutes=max`, `lastPlayedAt=max`); sin coincidencia ⇒ doc nuevo con id `steam-${steamAppId}`, `source:"steam"`, `status:"backlog"`, `owned:true`, `platform:"Steam"`, `store:"Steam"`, `coverUrl` de API-G08, `titleNormalized`. (5) Escrituras en `writeBatch` de ≤400 ops. (6) Devuelve `{ created, updated, duplicates, failed }` y la vista arma el resumen con **regla de plural por segmento**: cantidad 1 ⇒ singular exacto (`1 juego importado`, `1 actualizado`, `1 duplicado`), distinto de 1 ⇒ plural (`N juegos importados`, `N actualizados`, `N duplicados`); 0 ⇒ «0 duplicados». Texto de ejemplo exacto (AC-G10/AC-G36): «1 juego importado · 2 actualizados · 0 duplicados» |
| ALG-G05 | Resolución de claves y errores | RAWG: `RAWG_API_KEY` → si vacía, `isRawgConfigured()==false` y las funciones RAWG lanzan `NO_API_KEY` sin red. Mapeo a UI: `NO_API_KEY` → «Falta la clave de la API de RAWG: exploración desactivada.»; `NETWORK`/`HTTP_429` → «No se pudo conectar con RAWG. Puedes añadir el juego manualmente.»; `HTTP_401` → «La clave de RAWG no es válida: revísala en js/config.js.»; `HTTP_404` → «Juego no encontrado en RAWG. Puedes añadirlo manualmente.»; `PARSE` → «Respuesta no válida de RAWG. Puedes añadir el juego manualmente.». Steam: `NO_STEAM_CONFIG` → «Falta STEAM_PROXY_URL: sincronización desactivada.»; `NETWORK` → «No se pudo conectar con Steam. Inténtalo de nuevo más tarde.»; `STEAM_ID_INVALID` → «Introduce un SteamID64 de 17 dígitos (perfil público de Steam).»; `HTTP_404` → «El proxy de Steam no soporta /owned.»; `games: []` con `hint` → se muestra el `hint` del worker. En todos los casos el alta manual sigue operativa |
| ALG-G06 | Caché de detalle | La biblioteca se renderiza **solo** con los campos del doc (ninguna llamada a RAWG). Al abrir la ficha: si `detailCachedAt` es reciente (<30 días) usar el cache; si no, `fetchRawgGameDetail` y guardar en el doc con `detailCachedAt=ahora` **solo si `source != "manual"` y `rawgId != null`**. Si la recarga falla pero hay cache, mostrar el cache + aviso en español. `game-detail-refresh` fuerza la recarga. Juego manual ⇒ cero llamadas |
| ALG-G07 | Caché de sesión de catálogo | `Map` de módulo con clave de URL normalizada para API-G01..G04 (búsquedas y listas): máx. 50 entradas (se descarta la más antigua); `clearGamesCache()` lo vacía. Evita repetir peticiones dentro de la misma sesión (NFR-G04) |
| ALG-G08 | Carga y escritura de DLCs (`ensureDlcsLoaded`, `importAdditions`, `addDlcManual`, `setDlcOwned`, `setDlcStatus`, `deleteDlc`) | `ensureDlcsLoaded(game)`: lee la subcolección; si está vacía y `dlcsSyncedAt==null`, `rawgId!=null` e `isRawgConfigured()`, llama a `fetchRawgAdditions` y crea los docs (`owned:false`, `status:"pending"`, `userRating:null`, `userReview:""`); escribe `dlcsSyncedAt` **solo si la petición termina bien** (200 con lista, aunque sea `[]`: respuesta definitiva «este juego no tiene expansiones»). Si falla (`NETWORK`, `HTTP_401`, `HTTP_429`, `PARSE`) **no** se escribe el marcador: `game-detail-dlcs-error` queda visible y `game-detail-dlcs-refresh` («Buscar expansiones») permite reintentar (AC-G20). Toda acción sobre DLCs sube **un solo `writeBatch`** con el doc del DLC + contadores del padre (`dlcCount`, `ownedDlcCount`) recalculados desde el conjunto de docs conocidos + `updatedAt` (≤400 ops por lote). Borrado del juego ⇒ cascada de `dlcs` primero (DB-G04) |
| ALG-G09 | `parseUserRating(raw)` (puro) | Acepta `«7,5»`/`«7.5»` → 7.5. Vacío/`null` → `null`. Fuera de 0–10 o no múltiplo de 0.5 → lanza error con mensaje en español («Introduce una nota entre 0 y 10, en medios puntos.»), no se guarda |
| ALG-G10 | `findDuplicateGame(snapshot, candidate)` (puro) | Devuelve el doc del snapshot que coincida por (1) `steamAppId` (si `candidate.steamAppId != null`), (2) `rawgId` (si `candidate.rawgId != null`), (3) `titleNormalized`. Sin coincidencia ⇒ `null`. Orden estricto: el primer criterio que empate gana (D-G05) |
| ALG-G11 | `normalizeGameDoc(raw)` (puro) | Devuelve una copia con los campos heredados/ausentes completados por defecto, para que filtros, orden, stats y render nunca vean `undefined`/`NaN`: `status ?? "backlog"`, `owned ?? false`, `isFavorite ?? false`, `playtimeMinutes ?? 0`, `completionCount ?? 0`, `dlcCount ?? 0`, `ownedDlcCount ?? 0`, `collectionIds ?? []`, `genres ?? []`, `tags ?? []`, `platforms ?? []`, `platform ?? null`, `store ?? null`, `storeUrl ?? null`, `rawgUrl ?? null`, `rawgId ?? null`, `steamAppId ?? null`, `titleNormalized` (recalculado desde `title` si falta), `userRating ?? null`, `userReview ?? null`, `hasSpoilers ?? false`, `addedAt ?? updatedAt ?? null`. **Solo lectura**: no escribe en Firestore; el backfill efectivo ocurre al primer `updateDoc` del repo (DB-G04, REQ-G17) |

---

## MODIFIED Requirements

### REQ-D2 (MODIFIED) — Navegación con las categorías

`#app-nav` conserva `aria-label="Navegación principal"` y contiene las entradas
estáticas de las categorías: «Películas» (`#nav-movies`), «Series»
(`#nav-series`) y «Videojuegos» (`#nav-games`, tipo `button`, `aria-expanded`,
`aria-controls`). Cada entrada alterna su sección de forma **excluyente**:
activar una sección oculta la(s) otra(s). El resto de la nav sigue sin enlaces.

### REQ-D3 (MODIFIED) — Estado vacío condicional

`#app-empty` («Selecciona o añade una categoría para empezar») sigue visible al
entrar en `allowed`. Queda **oculto** mientras `#movies-section`,
`#series-section` **o** `#games-section` estén visibles y vuelve al pulsar de
nuevo la categoría activa (toggle). El texto no cambia.

### REQ-F2 (MODIFIED) — Infraestructura: extensión puntual

`firebase.json`, `opencode.jsonc` y `.opencode/` no se tocan. Este cambio sí
**extiende** `firestore.rules` (SEC-G01/G02) y `firestore.indexes.json`
(DB-G05). No se elimina ningún match ni función auxiliar existente; el único
cambio sobre una regla previa es sustituir `match /games/{itemId}` por
`match /games/{document=**}`, conservando el mismo owner-only
(`isAllowedUser() && isOwner(userId)`) y **sin** añadir validaciones de campos.
La publicación sigue siendo manual: reglas por consola Firebase; índices con
`firebase deploy --only firestore:indexes` o consola.

---

## REMOVED Requirements

Ninguno. (Los requisitos del núcleo base y de los cambios `movies`/`series` se
conservan; solo se modifican REQ-D2, REQ-D3 y REQ-F2.)

---

## Acceptance criteria (BDD) — AC-G

- **AC-G01 (API-G01, ALG-G05):** Dado `RAWG_API_KEY = ""` en `js/config.js`,
  Cuando se abre «Explorar catálogo», Entonces se muestra «Falta la clave de la
  API de RAWG: exploración desactivada.», no hay peticiones a `api.rawg.io`, no
  hay excepciones sin capturar, y «Añadir manualmente» y «Sincronizar con
  Steam» siguen funcionando.
- **AC-G02 (API-G01):** Dada clave válida, Cuando se busca «Hades» (≥2
  caracteres, con debounce de 300 ms), Entonces aparecen resultados con título,
  año de lanzamiento y `★ 87` Metacritic (o `★ 4,5` RAWG si no hay
  Metacritic).
- **AC-G03 (API-G02..G04):** Dada sesión con clave, Cuando se abre el catálogo
  sin búsqueda activa, Entonces las tres listas (Populares, Mejor valoradas
  (Metacritic), Lanzamientos recientes) muestran tarjetas con portada, título y
  año.
- **AC-G04 (API-G05, REQ-G03):** Dada la ficha RAWG, Cuando se abre el diálogo,
  Entonces se ven portada, fondo, título, fecha de lanzamiento, plataformas,
  desarrollador, editor, géneros, etiquetas de catálogo, sinopsis, «12 h de
  media», «Metacritic 87», «RAWG 4,5 (12.345 valoraciones)», el enlace «Ver en
  tienda» (`storeUrl`) y el enlace «Ver en RAWG» (`rawgUrl`, oculto si
  `rawgUrl == null`); Dado un juego manual o de Steam puro (`rawgUrl:null`),
  Entonces solo se muestra «Ver en tienda» si `storeUrl != null` y nunca un
  enlace RAWG roto.
- **AC-G05 (API-G08):** Dado un juego con `coverUrl` de RAWG, Cuando se
  renderiza, Entonces la portada apunta a `https://…/background_image`; Dado un
  juego creado por Steam sync con `steamAppId:730`, Entonces usa
  `https://cdn.akamai.steamstatic.com/steam/apps/730/header.jpg`; sin ninguna
  imagen se muestra el placeholder de `css/games.css`.
- **AC-G06 (API-G, ALG-G05):** Dada una caída de red o error 429 de RAWG,
  Cuando se busca un título, Entonces se ve «No se pudo conectar con RAWG.
  Puedes añadir el juego manualmente.» y la app sigue operativa; con error 401
  se ve «La clave de RAWG no es válida: revísala en js/config.js.».
- **AC-G07 (DB-G01, DB-G04):** Dado un juego añadido desde el catálogo, Cuando
  se lee `users/{uid}/games/{rawgId}`, Entonces el documento contiene metadatos
  cacheados, `status:"backlog"`, `owned:false`, `isFavorite:false`,
  `playtimeMinutes:0`, `completionCount:0`, `dlcCount:0`, `ownedDlcCount:0`,
  `collectionIds:[]`, `addedAt` y `updatedAt`; volver a añadirlo no crea un
  segundo documento.
- **AC-G08 (REQ-G02, DB-G04):** Dado el alta manual con título «Juego local»
  y sin conexión, Cuando se guarda, Entonces aparece en la biblioteca con
  `source:"manual"`, `rawgId:null`, `steamAppId:null` y cero llamadas a `fetch`
  de RAWG y de Steam.
- **AC-G09 (UI-G11):** Dados los cinco valores internos, Cuando se muestra cada
  juego, Entonces la etiqueta visible es «Pendiente», «Jugando», «Completado»,
  «Abandonado» y «Lista de deseos» respectivamente, nunca el valor interno en
  inglés.
- **AC-G10 (ALG-G04, DB-G04):** Dada una biblioteca con 2 juegos ya presentes
  (uno con `steamAppId:730` y otro solo por título «Celeste») y un proxy
  `/owned` que devuelve esos 2 más «Hollow Knight» (app 367520), Cuando se
  pulsa «Sincronizar con Steam», Entonces se crean 0 documentos nuevos, se
  actualizan 2 (`owned:true`, `playtimeMinutes = max(...)`,
  `lastPlayedAt = max(...)`), se crea 1 doc con id `steam-367520` y
  `status:"backlog"`, y `games-sync-status` resume «1 juego importado · 2
  actualizados · 0 duplicados» (singular para 1 y plural para 2, regla de
  ALG-G04).
- **AC-G11 (ALG-G10, DB-G04):** Dado un doc manual «Celeste» sin `steamAppId`
  ni `rawgId`, Cuando el mismo título llega por Steam sync, Entonces se actualiza
  ese doc (sin crear `steam-…`) por coincidencia de `titleNormalized`, añadiendo
  `steamAppId`/`owned`; Dado un doc con `rawgId:5286`, Cuando se añade de nuevo
  desde RAWG, Entonces se actualiza por `rawgId` y no se pisan
  `status`/`userRating`. En ambos casos **el id del documento y `source`
  permanecen intactos** (ids inmutables; la identidad consolidada vive en
  `steamAppId`/`rawgId`), y el doc conserva sus campos personales.
- **AC-G12 (API-G07, ALG-G04):** Dado `games-steam-id` con «abc», Cuando se
  pulsa «Sincronizar con Steam», Entonces no se emite ninguna petición y se
  muestra «Introduce un SteamID64 de 17 dígitos (perfil público de Steam).» en
  `games-steam-id-error`.
- **AC-G13 (API-G07, ALG-G05):** Dado el proxy sin conexión, Cuando se pulsa
  «Sincronizar con Steam», Entonces se ve «No se pudo conectar con Steam.
  Inténtalo de nuevo más tarde.» y la biblioteca queda intacta (ningún
  documento modificado).
- **AC-G14 (UI-G04, UI-G06):** Dado un juego en biblioteca, Cuando se pulsa el
  favorito de la tarjeta o el de la ficha, Entonces `isFavorite` queda en
  `true` en Firestore y el icono sigue activo tras recargar la página.
- **AC-G15 (ALG-G03):** Dado un juego `playing` sin completados, Cuando se
  pulsa «+1 partida», Entonces `completionCount` pasa a 1, `completedAt` y
  `lastPlayedAt` son la hora actual y `status` pasa a `"completed"`. Dado
  `completedCount:1`, Cuando se pulsa «−1 partida», Entonces
  `completionCount` queda en 0, `completedAt` pasa a `null` y `status` pasa a
  `"playing"` (si `startedAt` existe) o a `"backlog"`. Dado `status:"dropped"`,
  Cuando se pulsa «+1 partida», Entonces `completionCount` sube pero `status`
  permanece en `"dropped"`. Dado `status:"completed"` y
  `completionCount:1`, Cuando en el `select` de estado se elige «Completado»
  (valor ya activo), Entonces `status` sigue en `"completed"` y
  `completionCount`, `completedAt` y `lastPlayedAt` **no** cambian
  (idempotente: elegir «Completado» estando ya en «Completado» no suma una
  partida, ALG-G03).
- **AC-G16 (ALG-G03):** Dado `game-detail-playtime-input`, Cuando se introduce
  «12,5», Entonces se guarda `playtimeMinutes:750`; Cuando se introduce «−5» o
  «abc», Entonces no se guarda y aparece «Introduce las horas jugadas, en
  positivo (admite decimales).».
- **AC-G17 (ALG-G09):** Dado el campo de nota personal, Cuando se introduce
  «7,5», Entonces se guarda `userRating:7.5`; Cuando se introduce «11» o
  «0,3», Entonces no se guarda y aparece «Introduce una nota entre 0 y 10, en
  medios puntos.».
- **AC-G18 (UI-G06):** Dada una reseña con `hasSpoilers:true`, Cuando se abre
  la ficha, Entonces la reseña está oculta tras «Contiene spoilers» y «Mostrar
  reseña» la revela; al desmarcar la casilla se muestra directamente.
- **AC-G19 (UI-G09, DB-G03):** Dadas las colecciones «Saga Souls» y
  «Cooperativo local», Cuando un juego se asigna a ambas y otro solo a la
  primera, Entonces el filtro por colección lista exactamente esos juegos en
  cada caso, y un juego puede pertenecer a varias a la vez; Cuando se elimina
  una colección, Entonces desaparece de «Mis colecciones» y su id desaparece de
  `collectionIds` de esos juegos.
- **AC-G20 (DB-G02, DB-G04, ALG-G08):** Dado un juego con `rawgId:5286` y 4
  expansiones en RAWG, Cuando se abre la ficha por primera vez, Entonces se
  crean 4 docs con `owned:false`, `status:"pending"` y `dlcCount:4`,
  `ownedDlcCount:0` en el padre, todo dentro del mismo `writeBatch`; Cuando se
  reabre la ficha, Entonces hay 0 peticiones nuevas a `/games/5286/additions`
  (`dlcsSyncedAt` establecido); **Si** la importación falla (`NETWORK`,
  `HTTP_401`, `HTTP_429` o `PARSE`), Entonces **no** se escribe `dlcsSyncedAt`
  ni los contadores (`dlcCount`/`ownedDlcCount` siguen en 0), se muestra
  `game-detail-dlcs-error` y al pulsar «Buscar expansiones»
  (`game-detail-dlcs-refresh`) se **reintenta** la importación, que al
  conseguirse crea los 4 docs y sí fija `dlcsSyncedAt` (una sola petición
  exitosa, sin duplicados).
- **AC-G21 (UI-G08, DB-G02, DB-G04):** Dado un DLC «The Frozen Wilds», Cuando
  se pulsa «Lo tengo», Entonces `owned` pasa a `true`, el interruptor muestra
  «Lo tengo», el contador marca «1 de 4 DLCs en propiedad» y
  `ownedDlcCount` del padre queda en 1 (visible en la barra de estadísticas al
  volver a cargar la biblioteca).
- **AC-G22 (UI-G07):** Dada una lista con 2 DLCs propios y 2 no, Cuando se
  aplica «En propiedad», Entonces solo se listan los 2; Cuando se aplica
  «Pendientes de comprar», Entonces solo los 2 no propios; Cuando se vuelve a
  «Todos», Entonces se listan los 4; sin resultados se ve el estado vacío
  correspondiente.
- **AC-G23 (UI-G07, DB-G02, D-G04):** Dado el alta manual de un DLC con título
  «Edición de coleccionista», fecha «2025-03-01» y notas «Regalo de
  cumpleaños», Cuando se guarda, Entonces existe el doc con `title`, `releaseDate`
  «2025-03-01», `userReview:"Regalo de cumpleaños"`, `owned:false`,
  `status:"pending"` y `rawgId:null`.
- **AC-G24 (UI-G08, UI-G11):** Dado el selector de estado de un DLC, Cuando se
  despliega, Entonces las opciones visibles son «Pendiente», «Jugando»,
  «Completado» y «Omitido», y elegir «Omitido» persiste `status:"skipped"`.
- **AC-G25 (UI-G01, REQ-D2 (MOD), REQ-D3 (MOD)):** Dada la sesión en
  `allowed`, Cuando se pulsa «Videojuegos», Entonces `#app-empty` se oculta,
  `#movies-section` y `#series-section` quedan ocultos y se muestran las tres
  pestañas de Videojuegos; Cuando se pulsa de nuevo, Entonces vuelve
  `#app-empty` con su texto original.
- **AC-G26 (ALG-G02):** Dada una biblioteca con varios juegos, Cuando se
  combinan estado «Jugando» + plataforma «PS5» + propiedad «En propiedad» +
  género «Juego de rol» + la colección «Saga Souls», Entonces solo se listan
  los que cumplen los cinco; «Limpiar filtros» restaura la lista completa.
- **AC-G27 (ALG-G02):** Dada una biblioteca con «Fifa 2001» y juegos sin
  `userRating`/`metacritic`, Cuando se ordena por «Título (A-Z)», Entonces el
  orden respeta la colación `es-ES`; Cuando se ordena por «Horas jugadas» o
  «Nota Metacritic», Entonces ningún juego desaparece y los que no tienen dato
  quedan al final.
- **AC-G28 (ALG-G01):** Dadas A (`completed`, 1200 min, `owned:true`,
  `ownedDlcCount:1`, `userRating:8.5`, `metacritic:87`), B (`playing`, 600 min,
  `owned:false`, `userRating:null`, `metacritic:null`, `rawgRating:4.0`) y C
  (`backlog`, 0 min), Cuando se carga la barra de estadísticas, Entonces:
  «Completados»=1, «En curso»=1, «Juegos en propiedad»=1, «DLCs en
  propiedad»=1, «Horas»=30,0, «Mi nota media»=8,5 y «Nota media externa»=8,4
  (media de 8,7 y 8,0; C excluida al no tener metacritic ni rawgRating).
- **AC-G29 (SEC-G01, SEC-G02, SEC-G03):** Dado el usuario A autenticado,
  Cuando intenta leer o escribir `users/{uid_B}/games`,
  `users/{uid_B}/games/{id}/dlcs/{dlc}` o `users/{uid_B}/game_collections`,
  Entonces Firestore responde `permission-denied` y la UI no muestra datos de
  otros usuarios.
- **AC-G30 (SEC-G01):** Dada la regla de `games`, Cuando se escribe un
  documento con `userRating:null`, `platform:null`, `status:"wishlist"`,
  `userReview:""` o campos personales ausentes, Entonces la escritura se
  acepta (sin validaciones restrictivas); idem para un doc de DLC con
  `rawgId:null` y `userRating:null`. La validación de formato (0–10, longitudes)
  la aplica el cliente.
- **AC-G31 (ALG-G06, ALG-G08):** Dado un juego con `detailCachedAt` de hace 5
  días, Cuando se abre su ficha, Entonces `fetchRawgGameDetail` **no** se
  invoca (0 peticiones a `api.rawg.io` al reabrir); Cuando se pulsa
  «Actualizar datos», Entonces se invoca exactamente una vez y
  `detailCachedAt` se actualiza. Dado un juego manual (`rawgId:null`), Cuando
  se abre su ficha, Entonces hay 0 peticiones a RAWG.
- **AC-G32 (UI-G12, NFR-G03):** Dados los ficheros del cambio, Cuando se
  inspeccionan, Entonces están en UTF-8 sin BOM, con tildes y eñe correctas,
  todos los IDs de UI-G01..G10 presentes en `index.html` y cero errores de
  consola al cargar.
- **AC-G33 (UI-G06):** Dados rating/reseña/etiquetas modificados sin pulsar
  «Guardar», Cuando el aviso `game-detail-dirty-warning` («Cambios sin
  guardar») está visible y se pulsa «Cerrar», Entonces los cambios no se
  persisten y al reabrir la ficha se ven los valores guardados previamente.
- **AC-G34 (DB-G04):** Dado un juego con 4 DLCs, Cuando se pulsa «Eliminar» y
  se confirma «¿Eliminar este juego de tu biblioteca?», Entonces el doc del
  juego **y** sus 4 docs de `dlcs` desaparecen (≤400 ops por lote) y la
  biblioteca ya no lo lista; Cuando se cancela la confirmación, Entonces el
  documento sigue en `users/{uid}/games`.
- **AC-G35 (UI-G12, NFR-G02):** Dado `#game-detail` con la sección de DLCs,
  Cuando se abre con teclado, Entonces el foco inicial está en el título, Tab
  recorre controles con `<label>`/`aria-label` y anillo de foco visible, y ESC
  cierra devolviendo el foco al disparador; Cuando se pasa axe/Lighthouse sobre
  `#games-section`, Entonces hay 0 violaciones `color-contrast`/`label`/
  `focus-order`.
- **AC-G36 (ALG-G04):** Dado el resumen de sincronización con 1 creado, 2
  actualizados y 0 duplicados, Cuando se muestra `games-sync-status`, Entonces
  el texto es «1 juego importado · 2 actualizados · 0 duplicados» (singular
  para 1, plural para el resto); con red caída, Entonces el resumen no se
  muestra y prevalece el aviso de error de AC-G13.
- **AC-G37 (REQ-G17, ALG-G11, DB-G04):** Dado un documento heredado de la
  colección `games` creado por una versión previa sin `status`, `dlcCount`,
  `ownedDlcCount`, `collectionIds`, `titleNormalized`, `playtimeMinutes` o
  `genres`, Cuando se carga la biblioteca, Entonces `normalizeGameDoc`
  (ALG-G11) devuelve una copia con los valores por defecto
  (`status:"backlog"`, contadores `0`, `collectionIds:[]`, `genres:[]`,
  `playtimeMinutes:0`, `titleNormalized` recalculado desde `title`), el render,
  los filtros, el orden y `computeGamesStats` muestran el juego **sin
  `undefined` ni `NaN`** (las estadísticas siguen siendo números) y no se
  fuerza ninguna migración; Cuando ese mismo documento se escribe por primera
  vez (p. ej. al cambiar su estado), Entonces el backfill persiste esos campos
  en esa misma escritura (DB-G04) y una segunda carga muestra el doc completo
  sin diferencias de contenido.

---

## Non-functional

| ID | Categoría | Límite medible |
|---|---|---|
| NFR-G01 | Rendimiento | Filtrado + orden + stats de 500 documentos ≤100 ms en portátil medio; render inicial de la sección ≤1 s. **Done-when**: benchmark con 500 documentos sintéticos registra p95 ≤100 ms y la sección queda visible ≤1 s tras pulsar la pestaña; ambos valores anotados en el PR |
| NFR-G02 | Accesibilidad | Diálogo con foco inicial en el título, ESC cierra y restaura el foco; todos los controles con `<label>` o `aria-label`; contraste AA (WCAG 2.1: ≥4,5:1 texto normal, ≥3:1 texto grande, iconos de control y anillo de foco). **Done-when**: axe/Lighthouse sobre `#games-section` y `#game-detail` con 0 violaciones `color-contrast`/`label`/`focus-order` y prueba de teclado (Tab + ESC) documentada en el PR (AC-G35) |
| NFR-G03 | Codificación | UTF-8 sin BOM en todos los ficheros tocados; `<meta charset="UTF-8">` intacto; cero caracteres de reemplazo |
| NFR-G04 | Cuota RAWG | ≤1 petición de detalle por juego cada 30 días; caché de sesión de listas y búsqueda (≤50 entradas); debounce 300 ms y mínimo 2 caracteres; timeout 10 s; el catálogo solo usa página 1. **Done-when**: reabrir 10 fichas cacheadas produce 0 peticiones a `api.rawg.io` y una misma búsqueda repetida dentro de la sesión produce 1 |
| NFR-G05 | Arquitectura | Cero dependencias nuevas; ESM nativos sin build; solo `js/firebase.js` importa URLs de CDN; `js/movies/*`, `js/series/*` y `js/games/*` no se importan entre sí; dentro de `js/games/` solo `gamesView.js` orquesta. **Done-when**: `package.json` sin `dependencies` nuevas, `rg "cdn\.jsdelivr|gstatic" js/games/` da 0 coincidencias y cada módulo carga con `node --input-type=module` sin error |
| NFR-G06 | Consistencia de escritura | Cada acción de DLC viaja en un `writeBatch` con el recálculo de contadores del padre; ≤400 escrituras por lote; los contadores se recalculan, nunca se incrementan a ciegas. **Done-when**: importar 4 expansiones produce exactamente 1 lote y `ownedDlcCount` coincide con `COUNT(dlc docs where owned==true)` tras cada toggle |
| NFR-G07 | Tests | `node --experimental-test-module-mocks --test tests/games/` en verde, sin dependencias externas (solo `node:test`/`node:assert`), siguiendo el patrón de `tests/series/`. **Done-when**: el comando anterior pasa en local y las 3 suites citan los AC de su fila en `tasks.md` |

---

## Decisions and open questions

- **D-G01 — Claves en `js/config.js`.** `RAWG_API_KEY` **ya existe** en
  `js/config.js:36` (justo debajo de `TMDB_API_KEY`), única localización de la
  clave: T-G02 **no crea la constante ni cambia su valor**, solo verifica su
  presencia y revisa/añade el comentario de origen (`rawg.io/apidocs`) y de
  restricción por HTTP referrer en Google Cloud Console → Credentials.
  `STEAM_PROXY_URL` ya existe y se reutiliza sin cambios; `IGDB_PROXY_URL`
  (proxy IGDB/Twitch heredado) es **legado y queda fuera de alcance** (no se
  lee, no se modifica, no se elimina). Si la clave RAWG está vacía ⇒ degradación
  `NO_API_KEY` (exploración desactivada) manteniendo Steam sync y alta manual;
  `STEAM_PROXY_URL` vacía ⇒ aviso en la pestaña de biblioteca. Sin ajustes de
  usuario en Firestore ni pantalla nueva.
- **D-G02 — Alcance del Steam Proxy (Opción B, sin cambios externos).** El
  worker desplegado solo expone `GET /owned?steamid=<SteamID64>`: se usa
  literalmente y **no** se piden `GetRecentlyPlayedGames` ni `appdetails`. Los
  «jugados recientemente» se derivan ordenando en cliente por `lastPlayedAt`
  (`rtime_last_played`); los DLCs vienen de RAWG additions + alta manual.
  Cualquier 404/ruta desconocida degrada con el mensaje de ALG-G05 sin romper
  la sección.
- **D-G03 — Adaptador Steam defensivo.** El formato exacto de los ítems de
  `/owned` no está verificado (Q-G01); la normalización acepta variantes
  `appid|appId`, `playtime_forever|playtimeMinutes` y
  `rtime_last_played|lastPlayedAt` en un único punto de `gamesApiClient.js`, de
  modo que un desajuste del contrato externo no obligue a tocar ni el
  repositorio ni la vista.
- **D-G04 — Estados y notas de DLC.** El `select` de estado ofrece las cuatro
  etiquetas («Pendiente», «Jugando», «Completado», «Omitido») para que el valor
  `skipped` del union sea alcanzable desde la UI (sin valores muertos). Las
  notas del alta manual de un DLC se persisten en `userReview` (no existe campo
  `notes` en el modelo) y se muestran como el comentario desplegable.
- **D-G05 — Identidad y deduplicado.** Doc id `String(rawgId)` para altas desde
  RAWG, `steam-${steamAppId}` para la sincronización y auto-ID para manual. El
  deduplicado previo a sincronizar/añadir recorre el snapshot cargado en orden
  `steamAppId` → `rawgId` → `titleNormalized` (`findDuplicateGame`, ALG-G10) y,
  si hay coincidencia, **actualiza** en lugar de duplicar. Precondición: la
  biblioteca está cargada antes de invocar la sync. El orden **no depende** del
  estado de `RAWG_API_KEY` (`js/config.js:36`, D-G01): con clave presente las
  altas aportan `rawgId`, sin clave solo llegan `steamAppId`/`titleNormalized`,
  y en ambos casos se recorre la misma lista sobre el snapshot cargado.
- **D-G06 — SteamID64 del usuario.** Campo `games-steam-id` en «Mi biblioteca»,
  validado como exactamente 17 dígitos y persistido en `localStorage` con la
  clave `personal-tracker.steamId` (el perfil de Steam debe ser público).
  No se añade a `js/config.js` ni al perfil de Firestore: es dato por usuario
  y evita tocar `users/{uid}`.
- **D-G07 — Horas desde Steam.** La sync nunca reduce: `playtimeMinutes =
  max(actual, playtime_forever)` y `lastPlayedAt = max(actual,
  rtime_last_played)`. Así una edición manual por encima del dato de Steam se
  conserva y las horas totales no pueden bajar por una sincronización.
- **D-G08 — Géneros como texto.** El filtro usa `genres: string[]` (nombres
  RAWG) con `array-contains` en servidor, no ids numéricos: evita mantener un
  diccionario de ids RAWG (propenso a desviarse) y permite etiquetar en español
  con `GENRE_LABELS_ES`, con fallback al nombre literal.
- **D-G09 — `tags` vs `rawgTags`.** `tags` son las etiquetas propias del
  usuario (campo del requisito); las etiquetas de catálogo de RAWG se guardan
  en `rawgTags` para no colisionar. En la UI se rotulan «Mis etiquetas» y
  «Etiquetas del catálogo».
- **D-G10 — Filtros al servidor.** Solo van al servidor la igualdad de `status`
  (o `isFavorite==true`) + ≤2 `array-contains` (`genres`, `collectionIds`); la
  plataforma, la propiedad, la búsqueda y **todo** el orden van al cliente
  (mismo motivo que D-M07/D-S07: evitar la explosión de índices compuestos y
  no excluir documentos con campos nulos).
- **D-G11 — Contadores en el padre.** `dlcCount`, `ownedDlcCount` y
  `dlcsSyncedAt` viven en el documento del juego para que la barra de
  estadísticas y el contador «N de M» no necesiten `collectionGroup` (que
  exigiría reglas especiales, D-S04) ni leer todas las subcolecciones.
- **D-G12 — Estadísticas en cliente.** Sin documentos de agregado:
  `computeGamesStats` es puro sobre el snapshot. La «nota media externa»
  normaliza `metacritic/10` y `rawgRating*2` a la escala 0–10 (AC-G28).
- **D-G13 — Guardado en la ficha.** Favorito, estado, propiedad, plataforma,
  tiempo, partidas y colecciones se guardan de inmediato; rating, reseña,
  etiquetas y spoiler requieren «Guardar» con aviso `dirty-warning` (patrón
  D-M09/D-S09). Las acciones de DLC (propiedad, estado, favorito, puntuación,
  comentario) se guardan inmediatamente por estar fuera del bloque con «Guardar».
- **D-G14 — Estado por defecto.** Alta desde catálogo ⇒ `backlog`; importación
  Steam ⇒ `backlog` + `owned:true`; alta manual ⇒ el estado elegido en el
  formulario (defecto `backlog`). Solo `setStatus`/`incrementCompletion`
  transicionan a `completed` y nunca con `completionCount == 0`.
- **D-G15 — Normalización de documentos heredados.** Los documentos creados por
  versiones previas de la app pueden carecer de campos nuevos (`status`,
  `dlcCount`, `ownedDlcCount`, `titleNormalized`, `collectionIds`,
  `playtimeMinutes`, `genres`, `rawgUrl`, …). En vez de un script de migración
  se normaliza en **lectura**: `normalizeGameDoc` (ALG-G11) completa los
  valores por defecto al cargar el snapshot, y el backfill efectivo ocurre en
  la primera escritura sobre ese documento (DB-G04, REQ-G17). Así filtros,
  orden, estadísticas y render nunca ven `undefined`/`NaN` (AC-G37), no se
  reescriben documentos que el usuario no toca y la degradación es reversible
  en cliente.
- **Q-G01 — Contrato real de `/owned`.** Confirmar en la primera ejecución los
  nombres de campo exactos de los ítems (`appid` vs `appId`, …) y el formato de
  `total`; si difieren, se ajusta el adaptador (D-G03) sin tocar otras capas.
- **Q-G02 — Cuota RAWG.** El plan gratuito tiene cuota mensual limitada; este
  delta no fija su valor (ver `rawg.io/apidocs`). Las mitigaciones (NFR-G04)
  son el requisito medible; si la cuota resulta insuficiente, tocar solo
  `ALG-G07`/`NFR-G04`.
- **Q-G03 — Tests de vista.** ¿Añadir una 4ª suite `gamesView.test.mjs` (como
  `tests/series/t-s06/t-s07`) en un cambio posterior? Este delta incluye 3
  suites (cliente, estado, repositorio).
