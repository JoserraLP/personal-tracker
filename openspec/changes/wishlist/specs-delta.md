# specs-delta — Cambio «wishlist» (Lista de Deseos)

Delta sobre `specs/00-overview.md` y las especificaciones de las 5 categorías
previas. Idioma del documento: español (`es-ES`), UTF-8 sin BOM; código,
identificadores, campos y valores internos en inglés.

## 1. Formato del cambio

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-W01` … `REQ-W12` |
| MODIFIED | `REQ-D2`, `REQ-D3`, `REQ-F2` |
| REMOVED | Ninguno |

## 2. Requisitos ADDED

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-W01 | Categorías dinámicas con seed idempotente de 10 categorías de sistema (IDs exactos en inglés, nombres visibles en español, tabla DB-W01) y alta de categorías nuevas desde la web validando el slug inglés `^cat_[a-z0-9_]+$`; el legado `cat_juegos` se renombra a `cat_games` migrando las referencias de los ítems (D-W02) | must |
| REQ-W02 | CRUD de `wishlist_items`: alta manual, edición, borrado y marca de comprado, con el esquema de DB-W01 y deduplicado por (`sourceLibrary`, `sourceId`) en importaciones | must |
| REQ-W03 | Buscador integrado en dos modos: (a) búsqueda instantánea sobre los pendientes propios en cliente con normalización sin tildes; (b) búsqueda en los catálogos de las 3 bibliotecas reutilizando las exportaciones existentes `searchVinyls`, `searchGames`/`searchRawgGames` y `searchBooks`, sin red nueva (D-W04) y con alta prellenada desde cualquier resultado | must |
| REQ-W04 | Importación inversa de pendientes desde las 3 bibliotecas: vinilos con `ownershipStatus=="wishlist"`, juegos con `owned:false` y libros con `owned:false`; deduplicada e idempotente (ALG-W02) | must |
| REQ-W05 | Promoción idempotente al marcar como comprado: ajusta el objeto real de la biblioteca de origen con exactamente los campos de ALG-W03 (vinilos: `ownershipStatus:"owned"`, `acquiredAt`, `purchasePrice`, `coverUrl`; juegos: `owned:true`, `status:"backlog"`, `coverUrl`; libros: `owned:true`, `status:"to_read"`, `coverUrl`); sin origen ⇒ solo `status:"purchased"` + `purchasedAt`; la segunda llamada es no-op | must |
| REQ-W06 | Filtros combinables (estado `all|pending|purchased`, categoría, prioridad, búsqueda) y 4 claves de orden (`addedAt`, `price`, `priority`, `title`), siempre en cliente | must |
| REQ-W07 | Barra de resumen económico: nº de pendientes, coste pendiente, nº de comprados y coste total, con `Intl.NumberFormat("es-ES", { style:"currency", currency:"EUR" })` | must |
| REQ-W08 | Presets de impresión nativa: botón `#wishlist-print` que invoca `window.print()` y bloque `@media print` en `css/wishlist.css` que oculta nav/topbar/controles y muestra el listado en columnas con fecha de generación | should |
| REQ-W09 | Seguridad owner-only (SEC-W01…SEC-W03) sin funciones `isValid*()`, dejando intacto el legado `match /wishlist/{itemId}` | must |
| REQ-W10 | Entrada en el shell: `#nav-wishlist` «Lista de deseos» + `#wishlist-section` (cierra REQ-D2/REQ-D3 MODIFIED) | must |
| REQ-W11 | Tests automatizados en `tests/wishlist/*.test.mjs` ejecutables con `node --test --experimental-test-module-mocks "tests/wishlist/*.test.mjs"` | must |
| REQ-W12 | Modularidad: `js/wishlist/{wishlistRepository,wishlistState,wishlistSearch,wishlistView}.js` sin frameworks ni build step; español de UI, inglés de código, UTF-8 sin BOM (REQ-C3) | must |

## 3. Requisitos MODIFIED

| ID | Redacción tras este cambio |
|---|---|
| REQ-D2 | `#app-nav` **deja de estar vacía**: además de las entradas de las 5 categorías previas, incluye el botón `#nav-wishlist` «Lista de deseos» con `aria-expanded`/`aria-controls` hacia `#wishlist-section` |
| REQ-D3 | `#app-main` alberga además `#wishlist-section`; `#app-empty` «Selecciona o añade una categoría para empezar» solo se muestra cuando **ninguna** sección está activa, Lista de Deseos incluida |
| REQ-F2 | La infraestructura SDD y de despliegue se conserva, **con la extensión deliberada** de este cambio: `firestore.rules` gana los 2 matches de SEC-W01/W02 y `firestore.indexes.json` los 4 índices de DB-W02; su publicación manual se anota en las tareas (patrón T-V14/T-V15) |

## 4. Contratos TypeScript

### 4.1 Modelo de datos (referencia de DB-W01)

```ts
export type WishlistItemStatus = "pending" | "purchased";
export type WishlistPriority = "low" | "normal" | "high";
export type WishlistSourceLibrary = "vinyls" | "games" | "books";

export interface WishlistCategory {
  id: string;                 // slug inglés, p. ej. "cat_clothing" (DB-W01)
  nameEs: string;             // nombre visible en español
  color: string;              // hex o "" para personalizadas sin color
  icon: string;               // emoji o ""
  isSystem: boolean;          // true en el seed, false en las creadas desde la web
  createdAt: string;          // ISO YYYY-MM-DD
  updatedAt: string;          // ISO YYYY-MM-DD
}

export interface WishlistItem {
  id: string;                 // auto-ID de Firestore
  title: string;
  description: string | null;
  url: string | null;         // URL de compra del pendiente
  coverUrl: string | null;    // portada por URL, nunca Data URL
  price: number | null;       // precio objetivo decimal >= 0
  currency: string;           // defecto "EUR" (D-W05)
  priority: WishlistPriority; // defecto "normal" (D-W07)
  categoryId: string;         // defecto "cat_other"
  status: WishlistItemStatus; // defecto "pending"
  sourceLibrary: WishlistSourceLibrary | null; // null = alta manual
  sourceId: string | null;    // id del doc en la biblioteca de origen
  catalogUrl: string | null;  // enlaza a la ficha del catálogo de origen
  purchasedAt: string | null; // YYYY-MM-DD al marcar comprado
  addedAt: string;            // ISO, inmutable
  updatedAt: string;          // ISO, se renueva en cada escritura
  titleNormalized: string;    // derivado, no persistido: ALG-W01 lo recalcula (NFD sin marcas, minúsculas); lo consumen filtros y orden
}
```

### 4.2 `js/wishlist/wishlistState.js` (funciones puras)

```ts
export function normalizeWishlistItem(raw: Record<string, unknown>): WishlistItem; // ALG-W01
export function filterWishlistItems(items: WishlistItem[], filters: WishlistFilters): WishlistItem[]; // ALG-W05
export function sortWishlistItems(items: WishlistItem[], key: "addedAt" | "price" | "priority" | "title", dir: "asc" | "desc"): WishlistItem[]; // dir por defecto: "desc" para addedAt/price/priority y "asc" para title (ALG-W05)
export function computeWishlistStats(items: WishlistItem[]): WishlistStats; // ALG-W05
export function deriveWishlistPrintSnapshot(items: WishlistItem[], categories: WishlistCategory[]): { generatedAt: string; sections: Array<{ category: WishlistCategory; items: WishlistItem[]; subtotal: number }> }; // ALG-W05

export interface WishlistFilters {
  status: "all" | "pending" | "purchased"; // defecto "pending"
  categoryId: string;                      // "all" o "cat_*"
  priority: "all" | "low" | "normal" | "high";
  query: string;                           // sobre title + description (ALG-W05)
}

export interface WishlistStats {
  pendingCount: number;
  pendingValue: number;      // suma de price != null de los "pending"
  purchasedCount: number;
  purchasedValue: number;    // suma de price != null de los "purchased"
}
```

### 4.3 `js/wishlist/wishlistRepository.js`

```ts
// Categorías
export function listWishlistCategories(uid: string): Promise<WishlistCategory[]>;
export function seedWishlistCategories(uid: string): Promise<void>;            // idempotente (ALG-W06)
export function upsertWishlistCategory(uid: string, input: { id: string; nameEs: string; color?: string; icon?: string }): Promise<WishlistCategory>; // valida ALG-W07
export function deleteWishlistCategory(uid: string, categoryId: string): Promise<void>; // solo isSystem:false; reasigna ítems a "cat_other"
export function renameLegacyGamesCategory(uid: string): Promise<void>;         // cat_juegos -> cat_games (D-W02)

// Ítems
export function listWishlistItems(uid: string): Promise<WishlistItem[]>;
export function addWishlistItem(uid: string, input: Partial<WishlistItem>): Promise<WishlistItem>;
export function updateWishlistItem(uid: string, itemId: string, patch: Partial<WishlistItem>): Promise<void>;
export function deleteWishlistItem(uid: string, itemId: string): Promise<void>;
export function markWishlistItemPurchased(uid: string, itemId: string): Promise<PromotionResult>; // ALG-W03
export function importPendingFromLibraries(uid: string): Promise<ImportResult>; // ALG-W02

export interface PromotionResult { promoted: boolean; library: WishlistSourceLibrary | null; targetAlreadyOwned: boolean; }
export interface ImportResult { created: number; skipped: number; perLibrary: Record<WishlistSourceLibrary, { created: number; skipped: number }>; }
```

### 4.4 `js/wishlist/wishlistSearch.js` (adaptador sin red propia)

```ts
export interface WishlistCatalogSuggestion {
  library: WishlistSourceLibrary;
  externalId: string;       // id del resultado en su catálogo (mbid/discogs, rawgId, work/edition key)
  title: string;
  subtitle: string;         // artista, plataforma o autor
  coverUrl: string | null;
  catalogUrl: string | null;
}
export async function searchWishlistCatalogs(query: string): Promise<WishlistCatalogSuggestion[]>; // ALG-W04
```

Importa y reutiliza `searchVinyls` (`js/vinyls/vinylsApiClient.js`, API-V01),
`searchGames(query, page = DEFAULT_PAGE)`/`searchRawgGames(query, page = 1)`
(`js/games/gamesApiClient.js`, API-G01) y `searchBooks`
(`js/books/booksApiClient.js`, API-B01). No emite ninguna petición propia ni
define errores nuevos: los errores de cada biblioteca se capturan con
`Promise.allSettled` y se omiten silenciosamente (AC-W06).

## 5. Base de datos

| ID | Especificación |
|---|---|
| DB-W01 | Colecciones bajo `users/{uid}/`. **`wishlist_categories/{categoryId}`**: `id` = slug inglés del propio documento; seed de 10 categorías de sistema (`isSystem:true`, `updatedAt = createdAt`): `cat_clothing` «Ropa y calzado», `cat_motorcycle` «Moto», `cat_travel` «Viajes», `cat_tech` «Tecnología», `cat_home` «Hogar», `cat_other` «Otros», `cat_multimedia` «Multimedia», `cat_vinyls` «Vinilos», `cat_games` «Videojuegos», `cat_books` «Libros»; cada una con `color` de una paleta fija e `icon` emoji. **`wishlist_items/{itemId}`**: esquema del contrato 4.1 con valores por defecto (`currency:"EUR"`, `priority:"normal"`, `categoryId:"cat_other"`, `status:"pending"`, nulos explícitos). Sin subcolecciones |
| DB-W02 | Índices compuestos con `collectionGroup:"wishlist_items"`: (1) `status ASC + addedAt DESC`, (2) `categoryId ASC + addedAt DESC`, (3) `status ASC + price DESC`, (4) `categoryId ASC + priority DESC` |
| DB-W03 | Tolerancia: documentos con campos nulos (`price:null`, `url:null`, `purchasedAt:null`, …) o parciales nunca se bloquean por las reglas; la validación de formato es responsabilidad del cliente (ALG-W01, mismo patrón que REQ-V19/AC-V31) |

## 6. Seguridad

| ID | Especificación |
|---|---|
| SEC-W01 | Se **añade** `match /wishlist_items/{itemId}` dentro del match de usuario `users/{userId}` con la helper existente del proyecto: `allow read, write: if isAllowedUser() && isOwner(userId);` **sin** funciones `isValid*()`. No hace falta comodín recursivo: la colección no tiene subcolecciones. El legado `match /wishlist/{itemId}` queda **intacto** (mismo bloque, sin retocar) |
| SEC-W02 | Se **añade** `match /wishlist_categories/{categoryId}` con la misma regla limpia `allow read, write: if isAllowedUser() && isOwner(userId);` |
| SEC-W03 | El cliente solo construye rutas `users/{auth.uid}/wishlist_items/…` y `users/{auth.uid}/wishlist_categories/…`; el repo lanza `SESSION_EXPIRED` si no hay sesión (patrón SEC-V03). Toda consulta exige `isAllowedUser()` además del owner; sin acceso cruzado entre usuarios |

## 7. UI

| ID | Especificación |
|---|---|
| UI-W01 | Botón `#nav-wishlist` «Lista de deseos» (patrón `nav-vinyls`: `type="button"`, `aria-expanded`, `aria-controls="wishlist-section"`); `#wishlist-section` con IDs estables: `#wishlist-search`, `#wishlist-filter-status`, `#wishlist-filter-category`, `#wishlist-filter-priority`, `#wishlist-sort`, `#wishlist-add`, `#wishlist-import`, `#wishlist-print`, `#wishlist-manage-categories`, `#wishlist-summary`, `#wishlist-list`, `<dialog id="wishlist-item-dialog">`, `<dialog id="wishlist-category-dialog">` |
| UI-W02 | Tarjeta `<article class="wishlist-card">`: `wishlist-card-title`, badge de categoría, `wishlist-card-price` («20,00 €»), badge de prioridad («Baja», «Normal», «Alta»), `coverUrl` con placeholder CSS y `onerror` (nunca icono roto), enlace `url`/`catalogUrl` («Ver»), y acciones: `wishlist-card-buy` («Comprado»), `wishlist-card-edit`, `wishlist-card-delete`; comprada ⇒ badge «Comprado» + fecha |
| UI-W03 | Diálogo de ítem: alta y edición con título obligatorio (aviso en español si falta), precio decimal >= 0, URL, categoría (select con las categorías existentes), prioridad y descripción |
| UI-W04 | Buscador integrado: mientras se escribe, resultados instantáneos sobre los pendientes propios (modo pendientes); botón «Buscar en catálogos» alterna al modo catálogo, con resultados agrupados por biblioteca («Vinilos», «Videojuegos», «Libros») y botón «Añadir» que abre el diálogo prellenado (título, portada, `catalogUrl`) para fijar precio y categoría |
| UI-W05 | Impresión: `#wishlist-print` llama a `window.print()` sobre el snapshot puro de impresión; `@media print` en `css/wishlist.css` oculta `#app-nav`, topbar, controles y acciones, y muestra un listado en columnas por categoría con subtotal y fecha de generación |
| UI-W06 | Filtros + barra `#wishlist-summary` con el texto «{pendingCount} pendientes · {pendingValue} pendientes · {purchasedCount} comprados · {purchasedValue} en total» en formato `es-ES` EUR; colección vacía ⇒ mensaje en español y resumen «0 pendientes · 0,00 € …» |

## 8. Algoritmos

| ID | Función | Especificación |
|---|---|---|
| ALG-W01 | `normalizeWishlistItem(raw)` (puro) | Copia con valores por defecto para que filtros, orden, stats y render nunca vean `undefined`/`NaN`: `title ?? ""`, `description ?? null`, `url ?? null`, `coverUrl ?? null`, `price ?? null`, `currency ?? "EUR"`, `priority ?? "normal"` (solo si está en el union), `categoryId ?? "cat_other"`, `status ?? "pending"`, `sourceLibrary ?? null`, `sourceId ?? null`, `catalogUrl ?? null`, `purchasedAt ?? null`, `addedAt ?? updatedAt ?? null`, `titleNormalized` (NFD + quitar marcas + minúsculas, recalcado). Solo lectura, sin escrituras |
| ALG-W02 | `importPendingFromLibraries(uid)` | Lee las 3 bibliotecas con las mismas consultas de cada categoría: vinilos `where("ownershipStatus","==","wishlist")`; juegos y libros `where("owned","==",false)`. Por cada doc crea un ítem `{ title: title del doc, coverUrl: coverUrl del doc, catalogUrl: del doc, price: null, categoryId: "cat_other", sourceLibrary, sourceId: id del doc, status:"pending" }`. Deduplica por (`sourceLibrary`, `sourceId`): si ya existe un ítem con ese par (aunque esté `purchased`) se salta. Escrituras en `writeBatch` de <= 400; segunda ejecución ⇒ `created: 0` (AC-W07) |
| ALG-W03 | `markWishlistItemPurchased(uid, itemId)` | **Idempotente**: si el ítem ya está `status:"purchased"` ⇒ `{ promoted:false, … }` sin ninguna escritura. Si no, escribe en el ítem `{ status:"purchased", purchasedAt: hoy, updatedAt }`. Después, si `sourceLibrary`/`sourceId` existen: `getDoc` del objeto real; si ya está en la biblioteca (vinilo `ownershipStatus=="owned"`, juego o libro `owned==true`) ⇒ `targetAlreadyOwned:true` y **cero escrituras** en la biblioteca; si no, `updateDoc` con exactamente: vinilos `{ ownershipStatus:"owned", acquiredAt: acquiredAt existente o hoy, purchasePrice: item.price (solo si item.price != null), coverUrl: item.coverUrl (solo si item.coverUrl != null), updatedAt }`; juegos `{ owned:true, status:"backlog", coverUrl si procede, updatedAt }`; libros `{ owned:true, status:"to_read", coverUrl si procede, updatedAt }`. Nunca se crean docs nuevos en las bibliotecas ni se tocan otros campos (D-W03) |
| ALG-W04 | `searchWishlistCatalogs(query)` | Con `query.trim().length < 2` ⇒ `[]` sin red. Ejecuta en paralelo `Promise.allSettled([ searchVinyls(q), searchGames(q), searchBooks(q) ])`; cada resultado se mapea a `WishlistCatalogSuggestion` con `library`, `externalId`, `title`, `subtitle` (artista/plataforma/autor), `coverUrl` y `catalogUrl` del item de origen; los rechazos se omiten sin log de error rompiente (AC-W06). No mantiene caché propia: cada cliente tiene la suya (D-W06) |
| ALG-W05 | Filtros, orden y stats (puros) | `filterWishlistItems`: estado, categoría (igualdad), prioridad (igualdad), `query` sobre `title`+`description` con `titleNormalized`/NFD sin tildes. `sortWishlistItems`: `addedAt DESC`, `price DESC` (nulos al final), `priority DESC` (`high > normal > low`), `title ASC` con `Intl.Collator("es-ES")`; si `dir` no se pasa, `desc` para `addedAt`/`price`/`priority` y `asc` para `title`; desempate estable por `title` ASC. `computeWishlistStats`: sumas sobre `price != null` agrupadas por `status`; dinero formateado con `Intl.NumberFormat("es-ES", { style:"currency", currency:"EUR" })`. `deriveWishlistPrintSnapshot`: agrupa los pendientes por `categoryId` (sección al final para `cat_other` y para categorías vacías no se emite sección) y calcula el subtotal por sección |
| ALG-W06 | `seedWishlistCategories(uid)` | Idempotente: lee las categorías existentes y crea solo las de la tabla DB-W01 que falten con `setDoc(doc(id), …)`; después invoca `renameLegacyGamesCategory` (D-W02: crea `cat_games`, reasigna los ítems de `cat_juegos` y borra el doc antiguo, no-op en ejecuciones posteriores); fuera del rename, nunca modifica ni borra las existentes (ni las personalizadas). Segunda ejecución ⇒ 0 escrituras |
| ALG-W07 | Validación de slug (alta desde la web) | `upsertWishlistCategory`: el `id` debe cumplir `^cat_[a-z0-9_]+$` (inglés, minúsculas, sin tildes ni espacios); si no, `throw` con aviso en español y **cero escrituras** (AC-W02). Si el id ya existe y es de sistema (`isSystem:true`) ⇒ aviso «Ese identificador pertenece a una categoría del sistema» sin sobrescribir. Si existe y es personalizada (`isSystem:false`), o no existe, la llamada hace **upsert**: crea el doc o actualiza `nameEs`/`color`/`icon` + `updatedAt`, dejando intactos el resto de campos |

## 9. Decisiones

| ID | Decisión |
|---|---|
| D-W01 | Nuevas colecciones `wishlist_items`/`wishlist_categories` bajo `users/{uid}`; la colección legacy `wishlist` (compras genéricas) no se lee ni se escribe desde la nueva UI y su match de `firestore.rules` se conserva tal cual |
| D-W02 | IDs de categoría exactos y en inglés; el legado `cat_juegos` se renombra a `cat_games` en la primera ejecución de seed: se crea `cat_games`, se reasignan los ítems que apunten a `cat_juegos` y se borra el doc antiguo, todo en un `writeBatch` |
| D-W03 | La promoción escribe con `updateDoc` directo sobre el objeto real (campos decididos + `updatedAt`), sin setters cruzados entre repositorios: un único escritor (`wishlistRepository.js`) y sin acoplamiento de firmas |
| D-W04 | La lista de deseos no tiene cliente de red propio (REQ-C1 sigue en pie por biblioteca): `wishlistSearch.js` solo agrega las exportaciones ya existentes de los 3 `*ApiClient.js` |
| D-W05 | Moneda única: `price` se guarda con `currency:"EUR"` y todo el resumen y la impresión formatean en euros `es-ES` |
| D-W06 | Debounce de 300 ms en la búsqueda desde la vista; sin caché propia (la de cada biblioteca es suficiente) |
| D-W07 | Prioridad `low|normal|high` con etiquetas «Baja», «Normal», «Alta» y orden interno `high > normal > low` |

## 10. Criterios de aceptación (Given-When-Then)

| ID | Criterio |
|---|---|
| AC-W01 | **Given** un usuario `allowed` que entra por primera vez en Lista de Deseos, **when** la vista lista categorías, **then** ve las 10 de seed con nombres en español («Ropa y calzado», «Moto», «Viajes», «Tecnología», «Hogar», «Otros», «Multimedia», «Vinilos», «Videojuegos», «Libros») y una segunda entrada ejecuta 0 escrituras (seed idempotente) |
| AC-W02 | **Given** el diálogo de categorías, **when** se crea una con id `cat_fotografia` y otra con id `Fotografía 2`, **then** la primera se guarda (`^cat_[a-z0-9_]+$` válido) y la segunda muestra el aviso en español sin escribir nada |
| AC-W03 | **Given** un usuario con doc `cat_juegos` y 3 ítems con `categoryId:"cat_juegos"`, **when** se ejecuta `renameLegacyGamesCategory`, **then** existe `cat_games`, los 3 ítems apuntan a `cat_games`, `cat_juegos` queda borrado y una segunda ejecución no cambia nada |
| AC-W04 | **Given** el diálogo de ítem, **when** se crea un pendiente con título «Auriculares X», precio `199.99` y prioridad `high`, y luego se edita a `179.99` y se borra otro ítem, **then** el doc refleja el patch, el borrado desaparece de la lista y el resumen se recalcula |
| AC-W05 | **Given** pendientes «Bicicleta eléctrica» y «Bici clásica», **when** se escribe `bicicleta` (o `BICICLETA`) en `#wishlist-search`, **then** solo aparece la primera, sin tildes ni mayúsculas como filtros |
| AC-W06 | **Given** una búsqueda en modo catálogo donde la biblioteca de libros devuelve rechazo (p. ej. red), **when** resuelven las 3 promesas con `allSettled`, **then** se muestran los resultados de vinilos y juegos, no hay error rompiente en consola y el usuario puede añadir cualquiera de los visibles prellenado |
| AC-W07 | **Given** 2 vinilos con `ownershipStatus:"wishlist"`, 3 juegos con `owned:false` y 1 libro con `owned:false`, **when** se ejecuta `importPendingFromLibraries` dos veces, **then** la primera crea 6 ítems vinculados (`sourceLibrary`+`sourceId`, `created:6`, `skipped:0`) y la segunda `created:0` con `skipped:6`, sin duplicados |
| AC-W08 | **Given** un pendiente de origen vinilo con `price:20.5` y `coverUrl`, **when** se marca como comprado, **then** el vinilo real pasa a `ownershipStatus:"owned"` con `acquiredAt` de hoy, `purchasePrice:20.5` y `coverUrl` actualizados, y el ítem queda `status:"purchased"` con `purchasedAt` |
| AC-W09 | **Given** el mismo ítem ya comprado, **when** se marca de nuevo, **then** el resultado es `promoted:false` y no hay ninguna escritura en el ítem ni en la biblioteca; **given** un juego y un libro con `owned:false`, **when** se marcan sus pendientes como comprados, **then** pasan a `owned:true` con `status:"backlog"` y `status:"to_read"` respectivamente + `coverUrl` |
| AC-W10 | **Given** 8 ítems mezclados, **when** se combinan filtros (estado `pending` + categoría `cat_tech` + prioridad `high`) y se ordena por `price`, **then** el resultado coincide con el esperado y los `price:null` van al final |
| AC-W11 | **Given** 3 pendientes (10, 20 y sin precio) y 1 comprado de 5, **when** se renderiza `#wishlist-summary`, **then** muestra «3 pendientes · 30,00 € pendientes · 1 comprados · 5,00 € en total» con formato `es-ES` EUR |
| AC-W12 | **Given** la vista con ítems, **when** se pulsa `#wishlist-print`, **then** se invoca `window.print()` y la hoja impresa contiene el listado agrupado por categoría con subtotales y fecha, sin nav, topbar, controles ni acciones (`@media print`) |
| AC-W13 | **Given** reglas desplegadas, **when** el usuario B intenta leer o escribir `users/A/wishlist_items/…` o `users/A/wishlist_categories/…`, **then** Firestore deniega; **when** el usuario A escribe un doc con `price:null`, **then** no se bloquea; **when** se revisa `firestore.rules`, **then** el legado `match /wishlist/{itemId}` está byte a byte intacto |
| AC-W14 | **Given** un usuario `allowed`, **when** entra a la app, **then** `#nav-wishlist` existe con «Lista de deseos», al pulsarlo se muestra `#wishlist-section` de forma excluyente con las otras 5 secciones y `#app-empty` desaparece |
| AC-W15 | **Given** el repo tras implementar, **when** se ejecuta `node --test --experimental-test-module-mocks "tests/wishlist/*.test.mjs"`, **then** todas las suites de `tests/wishlist/` pasan y ningún fichero de `js/vinyls/`, `js/games/` ni `js/books/` tiene diff |

## 11. Calidad y riesgos técnicos

| ID | Especificación |
|---|---|
| NFR-W01 | Todos los ficheros nuevos en UTF-8 sin BOM con tildes/enes correctas; `npm test` no se rompe; sin dependencias nuevas. Tarea propietaria: aplicada fila a fila por T-W01..T-W15 y verificada al cierre por T-W16 |
| Q-W01 | Firmas reutilizadas verificadas en el repo: `searchVinyls(query)` (API-V01), `searchGames(query, page = DEFAULT_PAGE)`/`searchRawgGames(query, page = 1)` (API-G01) y `searchBooks(query)` (API-B01). Si una firma difiere al implementar, se adapta en `wishlistSearch.js` sin tocar la biblioteca |
| Q-W02 | Índices: si falta alguno al desplegar, Firestore lo indica en el error de consulta; los 4 de DB-W02 cubren las combinaciones filtro+orden de la vista |
