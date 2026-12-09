# Specs Delta: `quotes-section`

Idioma de especificación: `es-ES` (UTF-8). Código e identificadores en inglés.

## MODIFIED Requirements

### REQ-D2 (MODIFIED) — Navegación principal

**Base** (`specs/00-overview.md:39-41`): `#app-nav` con `aria-label="Navegación principal"` está **vacía**; se poblará en fases posteriores.

**Delta**: se pobla con el 8º botón, siguiendo el patrón literal de los 7 existentes (`index.html:76-103`):

```html
<button id="nav-quotes" class="app-nav__item" type="button" aria-expanded="false" aria-controls="quotes-section">Frases</button>
```

**Sustitución declarada**: el `AC-D2` de la base (`specs/00-overview.md:77-78`, «la navegación está vacía») queda sustituido a partir de este cambio por `AC-D2-Q1` y `AC-D2-Q2`.

- **AC-D2-Q1** — Given `#app-nav`, When se listan sus `.app-nav__item`, Then hay 8 botones y el último es `#nav-quotes` con `aria-controls="quotes-section"`, `aria-expanded="false"` inicial y texto `Frases`.
- **AC-D2-Q2** — Given `#nav-quotes` activo, When se inspecciona su estado, Then `aria-expanded="true"` y los otros 7 botones tienen `aria-expanded="false"` (mismo patrón que las secciones previas).

### REQ-D3 (MODIFIED) — Contenedor principal con estado vacío

**Base** (`specs/00-overview.md:42-45`): `#app-main` alberga el estado vacío `#app-empty` con el texto exacto «Selecciona o añade una categoría para empezar».

**Delta**: se añade a `#app-main` la sección Frases como hermana de las 7 existentes, con el patrón DOM literal de la base (`index.html:115` y ss.):

```html
<section id="quotes-section" class="quotes-section" hidden aria-labelledby="quotes-heading">
```

El comportamiento de `#app-empty` no cambia: visible solo cuando no hay sección activa. Se **conserva** la parte del `AC-D2` base relativa al estado vacío (texto exacto de `#app-empty`); solo la parte «navegación vacía» queda sustituida (ver REQ-D2).

- **AC-D3-Q1** — Given la app en `allowed` sin sección activa, When se renderiza `#app-main`, Then `#app-empty` es visible con su texto exacto y `#quotes-section` tiene el atributo `hidden`.
- **AC-D3-Q2** — Given las 8 secciones registradas (7 previas + `quotes`), When `setActiveSection("quotes")`, Then las otras 7 quedan `hidden`, `#app-empty` queda `hidden` y `#quotes-section` visible; tras `resetSections` se restaura el estado vacío de la base y ninguna sección deja listeners huérfanos.

### REQ-F2 (MODIFIED) — Configuración SDD e infraestructura intactas

**Base** (`specs/00-overview.md:56-60`): la configuración SDD (`.opencode/`, `opencode.jsonc`, `tasks.md`) y la infraestructura (`firebase.json`, `firestore.rules`, `firestore.indexes.json`) se conservan tal cual.

**Delta**: única excepción aditiva de este cambio — `firestore.rules` incorpora el bloque `match /quotes/{quoteId}` anidado dentro de `match /users/{userId}` (resuelto: `users/{userId}/quotes/{quoteId}`; SEC-Q01..SEC-Q04), sin reescribir ni relajar ninguna regla existente. El resto de ficheros de configuración e infraestructura se conserva tal cual.

- **AC-F2-Q1** — Given `firestore.rules`, When el test (patrón `readFileSync`) extrae las declaraciones `match` **resolviendo el anidamiento** (cada `match` interior hereda el prefijo de su bloque padre: `match /movies/{itemId}` dentro de `match /users/{userId}` se resuelve como `users/{userId}/movies/{itemId}`) y las compara con la **baseline enumerada en esta especificación** (31 rutas resueltas previas, listadas abajo), Then el fichero contiene exactamente esas 31 rutas más la nueva y ninguna previa fue eliminada, reordenada o modificada. La nueva regla se declara **anidada** como `match /quotes/{quoteId}` dentro del bloque `match /users/{userId}` (resuelta: `users/{userId}/quotes/{quoteId}`); la literal de línea esperada es `match /quotes/{quoteId}`, nunca `match /users/{userId}/quotes/{quoteId}`. Baseline congelada (sin `quotes` hoy, verificado en la base): `databases/{database}/documents`; `…/allowedUsers/{allowedEmail}`; `…/catalog/{mediaId}`; `…/catalog/{document=**}`; `users/{userId}`; `users/{userId}/movies/{itemId}`; `…/movie_collections/{id}`; `…/series/{document=**}`; `…/series_collections/{id}`; `…/books/{document=**}`; `…/book_collections/{collectionId}`; `…/games/{document=**}`; `…/game_collections/{id}`; `…/vinyls/{document=**}`; `…/vinyl_collections/{collectionId}`; `…/anime/{itemId}`; `…/entries/{mediaId}`; `…/chapters/{itemId}`; `…/collections/{itemId}`; `…/recipes/{itemId}`; `…/ingredients/{itemId}`; `…/menus/{itemId}`; `…/tags/{itemId}`; `…/gym-workouts/{itemId}`; `…/gym-exercises/{itemId}`; `…/wishlist/{itemId}`; `…/wishlist_items/{itemId}`; `…/wishlist_categories/{categoryId}`; `…/experiences/{itemId}`; `…/experience_categories/{categoryId}`; `…/notifications/{notifId}`.
- **AC-F2-Q2** — Given el resto de la infraestructura (`.opencode/`, `opencode.jsonc`, `firebase.json`, `firestore.indexes.json`), When se ejecuta la suite, Then ningún test ni tarea los modifica.

## ADDED Requirements

## REQ-Q* — Requisitos funcionales

| ID | Requisito |
| --- | --- |
| REQ-Q01 | El usuario puede crear una cita con `text` obligatorio (1..2000) y `author`, `sourceType`, `sourceTitle`, `sourceDetail`, `reflection` opcionales según límites de `DB-Q01`. |
| REQ-Q02 | El usuario puede editar cualquier campo editable de una cita propia; `createdAt` es inmutable y `updatedAt` se recalcula en cada escritura. |
| REQ-Q03 | El usuario puede borrar una cita propia tras confirmación explícita en `<dialog id="quotes-confirm">` nativo (`showModal()`/`close()`), con el texto del objeto `MESSAGES` de la vista (patrón `js/wishlist/wishlistView.js`): `confirmDelete: "¿Eliminar esta frase? Esta acción no se puede deshacer."` y acciones `"Eliminar"` (destructiva) y `"Cancelar"` (cierra sin borrar, `AC-REQQ03-1`). |
| REQ-Q04 | La vista lista las citas del usuario ordenadas por `createdAt` descendente (más recientes primero); sin paginación server-side en v1. |
| REQ-Q05 | Filtros rápidos por `sourceType`: `Todos`, `Películas`, `Series`, `Libros`, `Personas`, `Música`, `Otros` (6 valores del enum, etiquetas con tildes según `REQ-C3`) más `Favoritas` (`favorite === true`). |
| REQ-Q06 | Buscador por texto: coincide de forma case-insensitive contra `text`, `author` y `sourceTitle`; combinable con el filtro de origen y con `Favoritas`. |
| REQ-Q07 | El usuario puede marcar/desmarcar `favorite` desde la tarjeta y desde el modal de detalle sin abrir el formulario. |
| REQ-Q08 | El modal de detalle muestra la cita completa, autor, origen (título + `sourceDetail` si existe), fecha y acciones (editar, favorito, borrar) **antes** de la reflexión personal, que va en `<details>` colapsado por defecto. |
| REQ-Q09 | Estado vacío diferenciado con el patrón de IDs de la base (`{mod}-…-empty`, `hidden` por defecto): sin citas → `<p id="quotes-empty" class="quotes-empty" hidden>Aún no has guardado ninguna frase.</p>` + CTA `"Añadir frase"`; sin resultados de filtro/búsqueda → `<p id="quotes-filtered-empty" class="quotes-empty" hidden>No hay frases que coincidan con tu búsqueda.</p>`; sin favoritas → `<p id="quotes-favorites-empty" class="quotes-empty" hidden>Aún no tienes frases favoritas.</p>` |
| REQ-Q10 | Todos los mensajes de UI en `es-ES`; sin strings de interfaz en inglés. |

- **AC-Q05-1** — Given la barra de filtros (`.quotes-filter`) renderizada, When se listan sus chips, Then hay exactamente 8 con las etiquetas `Todos`, `Películas`, `Series`, `Libros`, `Personas`, `Música`, `Otros`, `Favoritas` (en `es-ES` con tildes, `REQ-C3`) y ningún texto sin tilde.
- **AC-Q05-2** — Given el filtro `Música` activo, When se aplica el pipeline de `ALG-Q02`, Then solo pasan citas con `sourceType === "music"`, y ninguna otra opción salvo `Todos` puede producir un resultado que incluya `music` no intencionado (`Favoritas` solo aplica `favorite === true`).

### Convenciones de nomenclatura del módulo (REQ-C2, `specs/00-overview.md:91-93`)

Todos los selectores y firmas referenciados por los `AC-UIQ*` quedan fijados aquí:

| Elemento | Identificador |
| --- | --- |
| Sección | `#quotes-section` (`.quotes-section`), heading `#quotes-heading` |
| Cuadrícula | `#quotes-grid` (`.quotes-grid`) |
| Tarjeta | `.quote-card`; texto `.quote-card__text`; autor `.quote-card__author`; badge `.quote-card__badge`; acciones `.quote-card__action` |
| Render de tarjeta | función `createQuoteCard(` (única firma que construye la tarjeta) |
| Filtros / buscador | chips `.quotes-filter` con contador `.quotes-filter__count`; buscador `#quotes-search` |
| Modal de detalle | `<dialog id="quotes-detail" aria-modal="true" aria-labelledby="quotes-detail-title">` con `showModal()`/`close()` |
| Modal de formulario | `<dialog id="quotes-form" aria-modal="true" aria-labelledby="quotes-form-title">` con `showModal()`/`close()` |
| Confirmación de borrado | `<dialog id="quotes-confirm" aria-modal="true">` con `showModal()`/`close()` |
| Títulos de modales | `#quotes-detail-title`, `#quotes-form-title` (referenciados por `aria-labelledby`) |
| Campos del formulario | inputs `.quotes-form__field`; select `<select id="quotes-form-source-type">`; acciones `.quotes-form__action` |
| Acciones de confirmación | `.quotes-confirm__action` (`"Eliminar"` / `"Cancelar"`) |
| Estados vacíos | `#quotes-empty`, `#quotes-filtered-empty`, `#quotes-favorites-empty` |
| Enlace CSS | `<link rel="stylesheet" href="./css/quotes.css">` en `index.html` |

Los 3 `<dialog>` son markup estático en `index.html` (dueño T-Q07); `quotesView.js` solo los abre y cierra.

## DB-Q* — Modelo de datos

### DB-Q01 — Documento de cita

Colección: `users/{uid}/quotes/{quoteId}` — 9 campos. `id` es el identificador del documento (no es un campo almacenado ni forma parte de `hasOnly`); se resuelve al leer (`doc.id`) y se usa como desempate en `ALG-Q01`.

| Campo | Tipo | Obligatorio | Regla | Descripción |
| --- | --- | --- | --- | --- |
| `text` | string | sí | tras `trim()`: 1..2000 (sin espacios solos) | Texto de la cita. |
| `author` | string | no | ≤200; si está presente, tras `trim()` debe ser `!== ""` | Autor de la cita (persona citada). El cliente normaliza `""` → campo ausente; la regla del servidor lo rechaza si llega vacío (ver `AC-SECQ2-2`). |
| `sourceType` | string enum | sí | `"movie" \| "series" \| "book" \| "person" \| "music" \| "other"` | Origen de la cita. |
| `sourceTitle` | string | no | ≤200 | Título de la obra o nombre del origen. |
| `sourceDetail` | string | no | ≤120 | Detalle opcional del origen (capítulo, episodio, página, canción). |
| `reflection` | string | no | ≤2000 | Reflexión personal del usuario. |
| `favorite` | boolean | sí | `true \| false` | Marcador de favorita. |
| `createdAt` | timestamp | sí | solo escritura en `create` | Fecha de creación (serverTimestamp). |
| `updatedAt` | timestamp | sí | recalculado en cada escritura | Fecha de última modificación (serverTimestamp). |

- **AC-DBQ01-1** — Given un payload válido, When se crea la cita, Then el documento guarda exactamente los 9 campos anteriores y nada más (`hasOnly`).
- **AC-DBQ01-2** — Given un payload con `sourceType: "podcast"`, When se intenta escribir, Then la operación es rechazada por la regla de seguridad.

### Contrato TypeScript

```typescript
export type QuoteSourceType =
  | "movie" | "series" | "book" | "person" | "music" | "other";

export interface Quote {
  id: string;
  text: string;            // 1..2000
  author?: string;         // ≤200
  sourceType: QuoteSourceType;
  sourceTitle?: string;    // ≤200
  sourceDetail?: string;   // ≤120
  reflection?: string;     // ≤2000
  favorite: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuoteDraft {
  text: string;
  author?: string;
  sourceType: QuoteSourceType;
  sourceTitle?: string;
  sourceDetail?: string;
  reflection?: string;
  favorite: boolean;
}

/** Claves editables aceptadas por updateQuote; createdAt e id se rechazan en runtime (guardia, JS sin tipos). */
export type QuotePatch = Partial<QuoteDraft>;

export type QuoteFilter =
  | { kind: "all" }
  | { kind: "sourceType"; value: QuoteSourceType }
  | { kind: "favorites" };

export interface QuotesState {
  quotes: Quote[];
  filter: QuoteFilter;
  searchText: string;
  isLoading: boolean;
  error: string | null;
  detailQuoteId: string | null;
  /** Cita cargada en #quotes-form para crear (null) o editar (id). */
  editingQuoteId: string | null;
  /** Cita pendiente de confirmar borrado en #quotes-confirm. */
  pendingDeleteQuoteId: string | null;
}
```

### Contrato API del repositorio (`quotesRepository.js`)

| Función | Firma (JSDoc-Level) |
| --- | --- |
| `listQuotes(uid)` | `Promise<Quote[]>` — orden `createdAt desc`. |
| `createQuote(uid, draft: QuoteDraft)` | `Promise<Quote>` — valida límites en cliente antes de escribir. |
| `updateQuote(uid, quoteId, patch: QuotePatch)` | `Promise<Quote>` — guardia de runtime: rechaza con `Error` toda clave fuera del conjunto editable (`createdAt`, `id` o desconocidas) antes de escribir; recalcula `updatedAt`. |
| `deleteQuote(uid, quoteId)` | `Promise<void>` |
| `setQuoteFavorite(uid, quoteId, favorite: boolean)` | `Promise<Quote>` — atajo de `updateQuote` con `updatedAt`. |

- **AC-ALGREPO-Q1** — Given `createQuote` con `text` de 2001 caracteres, When se llama, Then la validación en cliente falla y no se emite ninguna escritura a Firestore.

## SEC-Q* — Reglas de seguridad (`firestore.rules`)

| ID | Regla |
| --- | --- |
| SEC-Q01 | `match /quotes/{quoteId}` anidado dentro del bloque `match /users/{userId}` (resuelto: `users/{userId}/quotes/{quoteId}`) exige `isOwner(userId) && isAllowedUser()` en `read`, `create`, `update` y `delete`, siguiendo el patrón de los bloques anidados existentes (`allow read, write: if isAllowedUser() && isOwner(userId);`). |
| SEC-Q02 | `create` exige `hasOnly` con exactamente los 9 campos de `DB-Q01` (`["text", "author", "sourceType", "sourceTitle", "sourceDetail", "reflection", "favorite", "createdAt", "updatedAt"]`), tipos correctos y límites (`text` tras `trim()`: 1..2000 y `text.trim() != ""`, `author` ≤200 con `author.trim() != ""` si presente, `sourceTitle` ≤200, `sourceDetail` ≤120, `reflection` ≤2000), `sourceType ∈ enum`, `favorite is bool`, `createdAt == request.time` (serverTimestamp), `updatedAt == request.time`. |
| SEC-Q03 | `update` exige los mismos invariantes y, además, `request.resource.data.createdAt == resource.data.createdAt` (inmutable) y `updatedAt == request.time`. |
| SEC-Q04 | Ninguna regla existente se relaja; la nueva `match` es puramente aditiva. |

- **AC-SECQ1-1** — Given un usuario autenticado ajeno (`uidA`) y la cita de `uidB`, When `uidA` intenta leerla o escribirla, Then la operación es denegada (owner-only).
- **AC-SECQ1-2** — Given un usuario no autenticado, When intenta cualquier operación sobre `users/{uid}/quotes/*`, Then es denegada (`isAllowedUser()` falla).
- **AC-SECQ2-1** — Given un `create` con un campo extra `tags: []`, When se envía, Then es rechazado por `hasOnly` con la lista exacta: `hasOnly(["text", "author", "sourceType", "sourceTitle", "sourceDetail", "reflection", "favorite", "createdAt", "updatedAt"])`.
- **AC-SECQ2-2** — Given un `create` con `author: "   "` (solo espacios), When se envía, Then es rechazado por la regla de servidor (el cliente ya lo habría normalizado a campo ausente).
- **AC-SECQ2-3** — Given un `create` con `text: "   "` (solo espacios), When se envía, Then es rechazado por la regla (`text.trim() != ""`, simétrico a `AC-SECQ2-2`).
- **AC-SECQ3-1** — Given un `update` sobre una cita existente, When el payload intenta cambiar `createdAt`, Then es rechazado.

## UI-Q* — Interfaz

| ID | Requisito |
| --- | --- |
| UI-Q01 | Cuadrícula `#quotes-grid`: `repeat(2, minmax(0, 1fr))` en móvil 360-430px; `repeat(3, minmax(0, 1fr))` entre 431-1023px; `repeat(4, minmax(0, 1fr))` en ≥1024px. |
| UI-Q02 | Tarjetas uniformes adaptadas al subconjunto aplicable (la cita no tiene portada, ver `D-Q08`): ítem de grid con `height: 100%` (principio de REQ-U01), exterior sin textos largos sin truncar (la cita va truncada según `D-Q01`; la reflexión nunca se renderiza en el exterior), título/autor con truncado `ellipsis` según REQ-U03 y badge compacto (principio de REQ-U02). Requisitos no aplicables literalmente: `aspect-ratio`/`object-fit` de portada (REQ-U01) y veto de texto principal (REQ-U02), por ausencia de portada en este módulo. |
| UI-Q03 | Objetivos táctiles `≥ 44px` (botones de la tarjeta, filtros, acciones del modal, inputs). |
| UI-Q04 | Modal de detalle `<dialog id="quotes-detail" aria-modal="true" aria-labelledby="quotes-detail-title">` nativo con `showModal()`/`close()`, `max-height: 90dvh` con scroll interno; cierre por botón de cierre, clic en backdrop y `Escape` (nativo del `<dialog>`). Los 3 `<dialog>` del módulo (`#quotes-detail`, `#quotes-form`, `#quotes-confirm`) son **markup estático en `index.html`** (dueño T-Q07); `quotesView.js` solo los abre/cierra. |
| UI-Q05 | La cita exterior muestra el texto principal truncado a 4 líneas (`-webkit-line-clamp: 4`) junto al autor y un badge compacto de origen con formato `"{Etiqueta} · {sourceTitle}"` (ej.: `"Serie · Breaking Bad"`); `sourceDetail` solo se añade si existe (`" · {sourceDetail}"`). Mapa enum → etiqueta (es-ES, `REQ-C3`): `movie`→`Película`, `series`→`Serie`, `book`→`Libro`, `person`→`Persona`, `music`→`Música`, `other`→`Otro`. |
| UI-Q06 | Modal de detalle orden: cita completa + autor + origen/capítulo y acciones primero; reflexión personal larga después, en `<details>` colapsado por defecto. |
| UI-Q07 | Formulario en `<dialog id="quotes-form">` (markup estático en `index.html`): `text` y `sourceType` obligatorios; `author`, `sourceTitle`, `sourceDetail` y `reflection` totalmente opcionales, sin validación de obligatoriedad. El origen se elige con `<select id="quotes-form-source-type">` con las 6 opciones etiquetadas según el mapa de `UI-Q05` (valor por defecto `other`); el favorito se crea desmarcado (`favorite: false` por defecto, único valor posible al crear desde el formulario). Límites implementados con atributos `maxlength` nativos: `text` 2000, `author` 200, `sourceTitle` 200, `sourceDetail` 120, `reflection` 2000. |
| UI-Q08 | Barra de filtros rápidos (chips `.quotes-filter`) con las 8 opciones de `AC-Q05-1`, cada una con contador pre-filtro (`.quotes-filter__count`, `ALG-Q04`), y buscador `#quotes-search` por texto persistente entre re-renders dentro de la sesión. |
| UI-Q09 | Sección DOM siguiendo el patrón de la base: `<section id="quotes-section" class="quotes-section" hidden aria-labelledby="quotes-heading">` en `#app-main` con `<h2 id="quotes-heading">Frases</h2>`; botón `#nav-quotes` (`.app-nav__item`) con `aria-controls="quotes-section"` en `index.html`; exports `mountSection(uid)` / `unmountSection()` (asíncronas) en `quotesView.js` integrados por `js/app.js` vía `setActiveSection`. |
| UI-Q10 | Accesibilidad: `aria-label` en acciones de icono, foco gestionado al abrir/cerrar el modal, textos en `es-ES`. |

- **AC-UIQ1-1** — Given `css/quotes.css`, When el test lee la fuente (patrón `readFileSync` de `tests/ui/cards-uniformity.test.mjs`, sin DOM), Then dentro de la media query móvil (≤430px) la regla de `#quotes-grid` declara `grid-template-columns: repeat(2, minmax(0, 1fr))`.
- **AC-UIQ1-2** — Given `css/quotes.css`, When el test lee la fuente, Then la media query 431-1023px declara `repeat(3, minmax(0, 1fr))` y la de ≥1024px declara `repeat(4, minmax(0, 1fr))` para `#quotes-grid`.
- **AC-UIQ2-1** — Given `css/quotes.css` y `js/quotes/quotesView.js`, When el test lee las fuentes, Then el ítem de `.quote-card` declara `height: 100%` y el cuerpo de `createQuoteCard(` no renderiza `reflection` en el exterior.
- **AC-UIQ3-1** — Given `css/quotes.css`, When el test lee la fuente, Then `.quote-card__action`, `.quotes-filter`, las acciones de `#quotes-detail`, `.quotes-form__field`, `.quotes-form__action` y `.quotes-confirm__action` declaran `min-height: 44px` (o `min-width` en iconos) — objetivo táctil ≥44px.
- **AC-UIQ4-1** — Given `#quotes-detail` abierto vía `showModal()`, When se pulsa el backdrop o `Escape` o el botón de cierre, Then se invoca `close()` y el foco vuelve al elemento que lo abrió; `css/quotes.css` declara `max-height: 90dvh` con scroll interno.
- **AC-UIQ7-2** — Given el markup estático de `#quotes-form` en `index.html`, When el test lo lee, Then los inputs declaran `maxlength` nativos (2000/200/200/120/2000) y solo `text` y `sourceType` llevan `required`.
- **AC-UIQ7-3** — Given `<select id="quotes-form-source-type">`, When el test lee su markup, Then contiene exactamente las 6 `<option>` con `value` del enum y etiquetas del mapa de `UI-Q05`, con `other` seleccionado por defecto.
- **AC-UIQ8-2** — Given 3 citas (2 `book` con 1 favorita), When se renderiza la barra de filtros, Then cada chip muestra su conteo pre-filtro (`ALG-Q04`): `Libros` → 2, `Favoritas` → 1, y los contadores no cambian al filtrar.
- **AC-REQQ02-1** — Given `updateQuote` con un patch válido, When se completa la escritura, Then el documento conserva `createdAt` inmutable y `updatedAt` es posterior (serverTimestamp).
- **AC-REQQ04-1** — Given `listQuotes` con citas creadas en `t1 < t2 < t3`, When se resuelve la promesa, Then el orden es `t3, t2, t1` (`createdAt` desc) y, a igualdad de `createdAt`, `id` ascendente.
- **AC-REQQ03-2** — Given `#quotes-confirm` cerrado (con `"Cancelar"` o tras `"Eliminar"`), When se procesa el cierre, Then `pendingDeleteQuoteId` vuelve a `null`; y al cerrar `#quotes-form` (guardando o cancelando), `editingQuoteId` vuelve a `null`.
- **AC-REQQ07-1** — Given una tarjeta y el modal de detalle, When se pulsa el control de favorito en cada uno, Then se invoca `setQuoteFavorite` con el valor opuesto y el estado del icono se actualiza en tarjeta y modal.
- **AC-UIQ6-2** — Given `#quotes-detail` abierto, When se lee el orden del DOM, Then las acciones (editar, favorito, borrar) aparecen antes del `<details>` de la reflexión.
- **AC-UIQ5-1** — Given una cita con `sourceType: "series"`, `sourceTitle: "Breaking Bad"` y sin `sourceDetail`, When se renderiza su badge, Then el texto es exactamente `"Serie · Breaking Bad"`.
- **AC-UIQ5-2** — Given la misma cita con `sourceDetail: "T05E14"`, When se renderiza su badge, Then el texto es `"Serie · Breaking Bad · T05E14"`.
- **AC-UIQ8-1** — Given la barra de filtros renderizada, When se listan sus opciones, Then aparecen las 8 de `AC-Q05-1` y, tras filtrar/borrar y re-renderizar, el valor de `searchText` y el filtro activo se conservan dentro de la sesión.
- **AC-UIQ9-1** — Given `index.html`, When el test lee la fuente, Then contiene `<link rel="stylesheet" href="./css/quotes.css">` (sin él, la hoja quedaría huérfana) y `#quotes-section` con `aria-labelledby="quotes-heading"`.
- **AC-UIQ10-1** — Given el modal de detalle abierto, When se consulta el DOM, Then el foco está dentro del modal y los botones de icono llevan `aria-label` descriptivo en `es-ES`; al cerrarlo, el foco vuelve al disparador.
- **AC-REQQ03-1** — Given el `<dialog id="quotes-confirm">` abierto con `showModal()`, When se pulsa `"Cancelar"`, Then se invoca `close()` y la cita no se borra (ninguna llamada a `deleteQuote`); con `"Eliminar"` se borra exactamente la cita abierta.
- **AC-UIQ6-1** — Given el modal de detalle abierto, When se inspecciona el DOM, Then `<details>` de la reflexión existe sin atributo `open`.
- **AC-UIQ7-1** — Given el formulario con solo `text` y `sourceType` rellenos, When se envía, Then la cita se crea sin errores de validación.

## D-Q* — Decisiones de diseño (explícitas)

| ID | Decisión | Racional |
| --- | --- | --- |
| D-Q01 | Truncado del texto principal de la cita exterior a 4 líneas (`-webkit-line-clamp: 4`) en la tarjeta. | Uniformiza alturas de tarjetas y evita tarjetas dominantes; el texto completo vive en el modal de detalle (REQ-Q08). |
| D-Q02 | Badge compacto de origen en la tarjeta: `"{Etiqueta} · {sourceTitle}"` + `sourceDetail` solo si existe. | Badge de una línea, legible en 360px; el detalle completo vive en el modal. |
| D-Q03 | Reflexión personal en `<details>` colapsado por defecto dentro del modal. | La reflexión puede ocupar hasta 2000 caracteres; colapsada, la acción prioritaria queda arriba sin scroll. |
| D-Q04 | `sourceDetail` totalmente opcional en el formulario. | No todas las citas tienen capítulo/episodio/página; pedirlo añadiría fricción. |
| D-Q05 | Filtros rápidos con las 8 opciones (`Todos` + 6 tipos + `Favoritas`), resolviendo la inclusión de `Música` (`music`). | Cobertura completa del enum `sourceType` sin menús desplegables. |
| D-Q06 | Sin paginación server-side en v1; lista completa en memoria. | Colección personal de tamaño acotado; simplifica filtrado/búsqueda en cliente (ALG-Q01..Q03). |
| D-Q07 | La sección sigue el patrón DOM literal de la base: `<section id="quotes-section" class="quotes-section" hidden aria-labelledby="quotes-heading">` hermana de las 7 secciones de `index.html`, y botón `#nav-quotes` con `aria-controls="quotes-section"`. | Integración idéntica al resto de secciones; evita divergencias de navegación/accesibilidad (REQ-D2/REQ-D3 modificados). |
| D-Q08 | La tarjeta de cita **no** se añade al catálogo `MODULES` de `tests/ui/cards-uniformity.test.mjs` ni añade `<template id="quote-card-template">` a `index.html`; se renderiza desde `quotesView.js`. | La cita no tiene portada (`aspect-ratio`/`object-fit` de REQ-U01 no aplican) y su texto principal usa clamp 4 por decisión D-Q01 (excepción documentada frente al clamp 2 de REQ-U03); introducirla en el catálogo rompería el contrato de las 7 categorías con portada. |

## ALG-Q* — Algoritmos en cliente

| ID | Regla |
| --- | --- |
| ALG-Q01 | Ordenación: por `createdAt` descendente; desempate por `id` ascendente para estabilidad. Verificado por `AC-ALGQ1-1` (cliente) y `AC-REQQ04-1` (repositorio). |
| ALG-Q02 | Filtrado: `filter.kind === "sourceType"` → `q.sourceType === value`; `filter.kind === "favorites"` → `q.favorite === true`; `kind === "all"` → sin filtro. |
| ALG-Q03 | Búsqueda: `searchText` normalizado (lowercase + trim); coincide si aparece como substring case-insensitive en `text`, `author` o `sourceTitle`. Composición: `orden → filtro (kind) → búsqueda` (pipeline en ese orden). `QuoteFilter` es excluyente en `kind` (un solo valor activo); `searchText` es un eje ortogonal que compone con cualquier `kind`, incluido `favorites`. |
| ALG-Q04 | Contadores: el conteo por filtro usa la lista completa (pre-filtro), no la ya filtrada, para que las opciones no desaparezcan al filtrar. Helper puro; verificado por `AC-ALGQ4-1` (y su render en `AC-UIQ8-2`). |

- **AC-ALGQ1-1** — Given el helper de ordenación del estado con citas de `createdAt` t1, t2, t3 desordenadas, When se ordena, Then el resultado es `t3, t2, t1` y, a igualdad de `createdAt`, por `id` ascendente.
- **AC-ALGQ4-1** — Given el helper puro de contadores con 3 citas (2 `book`, 1 de ellas favorita), When se calcula, Then devuelve `Todos` → 3, `Libros` → 2, `Favoritas` → 1, contando siempre sobre la lista completa (pre-filtro).
- **AC-ALGQ3-1** — Given `"El precio"` como texto de búsqueda, When se filtra sobre una cita con `text: "el precio de la libertad"`, Then la cita coincide (case-insensitive).
- **AC-ALGQ2-1** — Given filtro `Favoritas` activo y 3 citas con `favorite: false`, When se lista, Then la lista resultante está vacía y se muestra el estado vacío de REQ-Q09.

## NFR-Q* — No funcionales

| ID | Requisito |
| --- | --- |
| NFR-Q01 | Sin dependencias nuevas de terceros; JS vanilla y CSS plano acordes al proyecto. Verificable en `AC-NFRQ1-1`. |
| NFR-Q02 | Carga lazy: `quotesView.js` solo se descarga al activar la sección (`loadQuotesView()`), nunca en el arranque inicial. |
| NFR-Q03 | Mensajes de error y `aria` en `es-ES`; sin texto por defecto en inglés. Verificado por `AC-REQQ10-1`. |
| NFR-Q04 | La suite completa debe seguir pasando: `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`. |
| NFR-Q05 | Sanitización: el texto de la cita se inserta como `textContent` (nunca `innerHTML`) en tarjetas, modal y formulario. |

- **AC-REQQ10-1** — Given `js/quotes/quotesView.js`, la sección y los 3 `<dialog>` de `index.html`, When el test lee las fuentes en busca de strings de UI (fuera de comentarios e identificadores), Then no aparece ninguna palabra de interfaz en inglés (`Save`, `Cancel`, `Delete`, `Search`, …). Comparte AC con `NFR-Q03`.
- **AC-NFRQ1-1** — Given `js/quotes/*.js` y `package.json`, When el test lee las fuentes, Then ningún import referencia un paquete npm (solo rutas relativas) y `package.json` no registra dependencias nuevas.

- **AC-NFRQ2-1** — Given `js/app.js`, When el test lee la fuente, Then el arranque no contiene ningún import estático de `js/quotes/*` y el único acceso es el `import()` dinámico dentro de `loadQuotesView()`.
- **AC-NFRQ5-1** — Given una cita con `text: "<img src=x onerror=alert(1)>"`, When se renderiza la tarjeta, Then el HTML no contiene ningún elemento `img` (el texto aparece literal).

## Q-Q* — Preguntas abiertas (no bloqueantes)

| ID | Pregunta | Estado |
| --- | --- | --- |
| Q-Q01 | ¿Exportar citas en la v1 (JSON/Markdown)? | Fuera de alcance; candidato para un cambio futuro. |
| Q-Q02 | ¿Orden alternativo (por autor u origen)? | Fuera de alcance en v1: `ALG-Q01` fija `createdAt desc` y el orden no es configurable; añadirlo requeriría un nuevo eje en `QuotesState` y una tarea propia. |
| Q-Q03 | `AC-F2-Q2` (infraestructura intacta salvo el bloque `quotes`) se verifica por auditoría de diff en T-Q14, no por test automatizado (out-of-test declarado). | Resuelto. |
