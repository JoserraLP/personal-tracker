# Specs Delta: catalog-ux-and-pending-filters

- **Formato:** OpenSpec delta. `## ADDED Requirements` / `## MODIFIED Requirements`.
- **Convencion:** texto y criterios en es-ES; identificadores, nombres de fichero, funciones y valores de estado en ingles.

---

## ADDED Requirements

### Requirement REQ-CX01 — Filtrado de episodios sin datos y ocultacion de temporadas vacias (series)

**ALG-CX01 — Pipeline puro de filtrado**

El filtrado se resuelve con funciones puras y deterministas, sin efectos DOM, repartidas entre `seriesState.js` (modelo) y `seriesView.js:3812` (render).

```ts
// js/series/seriesState.js
export type EpisodeRow = {
  id: string;
  season: number;
  episodeNumber: number;
  title: string;
  airDate: string | null;   // ISO "yyyy-mm-dd" o null
  synopsis: string;         // "" permitido
};

/** true si el episodio es placeholder y debe descartarse. */
export function isPlaceholderEpisode(ep: EpisodeRow): boolean {
  // Placeholder cuando: titulo vacio, "TBA", "To Be Announced",
  // o titulo generico /^Episodio\s+\d+$/i (case-insensitive)
  // Y ademas (sin airDate Y sin synopsis).
}

/** Filtra placeholders por temporada. Puro: no muta la entrada. */
export function filteredEpisodeRows(
  rows: EpisodeRow[]
): Map<number, EpisodeRow[]>;

/** Temporadas con >= 1 episodio valido, orden ascendente. */
export function validSeasonNumbers(
  rows: EpisodeRow[]
): number[];
```

```ts
// js/series/seriesView.js (alrededor de la linea 3812)
buildEpisodeRows(rawSeasons: TmdbSeason[]): EpisodeRow[];
renderSeasonOptions(validSeasons: number[]): void;
// El render consume filteredEpisodeRows() y nunca emite
// filas para temporadas con 0 episodios validos.
```

| Regla | Condicion de descarte |
|---|---|
| `ALG-CX01-R1` | `title.trim() === ""` |
| `ALG-CX01-R2` | `title` normalizado ∈ {`"TBA"`, `"To Be Announced"`} (case-insensitive) |
| `ALG-CX01-R3` | `title` matching `/^Episodio\s+\d+$/i` **sin** `airDate` **y** **sin** `synopsis` |
| `ALG-CX01-R4` | Temporada con `0` episodios validos ⇒ oculta de `renderSeasonOptions` y del DOM |

**UI-CX01 — Comportamiento visible**
- El selector de temporadas solo lista temporadas con episodios validos.
- El listado de episodios no renderiza filas placeholder.

---

### Requirement REQ-CX02 — Boton "Anadir a biblioteca" en cabecera + toast flotante

**UI-CX02 — Movimiento del hint a la cabecera**

| Detalle | Contrato |
|---|---|
| IDs movidos | `#movie-detail-add`, `#series-detail-add`, `#game-detail-add`, `#book-detail-add` y equivalente `#vinyl-detail-add` |
| Destino | Primer hijo de `.*-detail__header` (misma seccion del titulo) |
| Etiqueta | `"Anadir a biblioteca"` (texto literal, sin cambiar semantica del handler existente) |
| Propietario | `ensureDetailHintNode` refactorizado por vista; sin duplicar handlers |

**UI-CX03 — Toast flotante compartido**

```ts
// js/ui/toast.js
export type ToastOptions = { message: string; kind?: "info" | "success" | "error"; durationMs?: number };
export function showToast(opts: ToastOptions): void;
// - Nodo raiz: <div class="app-toast" role="status" aria-live="polite">
// - position: fixed (fuera del flujo); no genera layout shift.
// - Auto-cierre 2500-3000 ms (default 2800) + boton cerrar accesible.
// - Sustituye a ensureDetailStatusNode y avisos de guardado inline.
```

- `css/app.css`: `.app-toast { position: fixed; ... }` sin afectar al flujo del documento.

---

### Requirement REQ-CX03 — Placeholder de portada estanco (sin solapamientos)

**UI-CX04 — Contenedor estanco**

| Propiedad | Valor obligatorio |
|---|---|
| `aspect-ratio` | fijo (p. ej. `2 / 3` para poster) en el contenedor de portada |
| `overflow` | `hidden` |
| Fondo | delimitado (color/sombra) cuando falta portada o `onerror` |
| Interaccion con titulo | el titulo **nunca** atraviesa ni se superpone al area de portada |

```css
/* css/app.css (esquema) */
.detail-cover { aspect-ratio: 2 / 3; overflow: hidden; position: relative; }
.detail-cover--empty::after { /* placeholder visual delimitado */ }
```

---

### Requirement REQ-CX04 — Campo URL externa `https://` de portada con vista previa

**UI-CX05 — Formulario y detalle**

- Input `type="url"` con patron basado en `#vinyl-edit-cover-url` (`index.html:2670`), extendido a formularios/detalles de `movies`, `series`, `games`, `books`, `vinyls` **y `wishlist`** (tarea dedicada `T-CX-30`).
- Vista previa de la imagen + manejo de `onerror` (fallback al placeholder de `UI-CX04`).
- Rechazo en cliente de `javascript:`, `data:` y `http:` (solo `https:`).

**ALG-CX03 — Validacion de URL de portada**

| Regla | Condicion |
|---|---|
| `ALG-CX03-R1` | `value` parseable como URL absoluta (`new URL(value)`) |
| `ALG-CX03-R2` | `protocol === "https:"` (rechaza `javascript:`, `data:`, `http:`; case-insensitive) |
| `ALG-CX03-R3` | `value.length <= 1000` |
| `ALG-CX03-R4` | Si `ok === false`, se devuelve `reason` descriptivo y no se persiste ni se previsualiza |

```ts
// js/ui/ (urlCover.js compartido)
export function validateCoverUrl(value: string): { ok: true; url: URL } | { ok: false; reason: string };
```

**SEC-CX01 — firestore.rules (MODIFIED en reglas previas)**

Las reglas previas de `series`, `games`, `books`, `vinyls` y `wishlist_items` que declaraban **ausencia de validacion de esquema** pasan a `MODIFIED`: se anyade validacion condicional.

```
// firestore.rules (esquema del delta)
function isValidHttpsCoverUrl(value) {
  return value is string
    && value.size() <= 1000
    && value.matches('^https://.*');
}

// series / games / books / vinyls:
//   posterUrl|coverUrl: si el campo existe y es string => isValidHttpsCoverUrl()
//   posterPath (TMDB) se conserva sin cambios
// wishlist_items: coverUrl con la misma condicion
```

- `SEC-CX02 — CSP` (`index.html:9`): `img-src` ampliada con `https:`. `script-src`, `connect-src` y `default-src` quedan intactos.

---

### Requirement REQ-CX05 — Filtro directo/chip "Pendientes" en 6 secciones

**ALG-CX02 — Predicado unificado de pendiente**

```ts
// js/state/*State.js — predicado compartido, consciente de seccion
export type CatalogSection = "movies" | "series" | "games" | "books" | "vinyls" | "wishlist";
export type CatalogItem = {
  id: string;
  status: string; // estado propio de cada seccion (ver tabla)
  [key: string]: unknown;
};

/** true si el item esta pendiente en la seccion dada (F-05: firma por seccion). */
export function isPending(section: CatalogSection, item: CatalogItem): boolean;
// movies  : item.status === "watchlist"
// series  : item.status === "watchlist"
// games   : item.status === "backlog"
// books   : item.status === "to_read"
// vinyls  : item.status ∈ { "wishlist", "ordered" }
// wishlist: item.status === "pending"
```

**D-CX04 — Decision de diseño (cierra la ambigüedad del estado de vinilos):** los pendientes de `vinyls` son `status ∈ { "wishlist", "ordered" }`. **No** se introduce un estado nuevo `"pending"` en vinilos; el chip "Pendientes" de la seccion vinilos agrupa ambos estados, y `wishlist` usa su propio `status: "pending"`.

**UI-CX06 — Chip de un toque**

| Propiedad | Valor |
|---|---|
| Ubicacion | barra de filtros de cada seccion (`movies`, `series`, `games`, `books`, `vinyls`, `wishlist`) |
| Etiqueta | `"Pendientes"` |
| Comportamiento | toggle de un solo toque; sincroniza con el estado de `*State.js` (una unica fuente de verdad) |
| Objetivo tactil | >= 44px (alto/ancho minimo) |
| Accesibilidad | `aria-pressed` refleja el estado activo |

**D-CX01 — DOM/data del chip:** `button.chip.chip--pending[data-pending-filter="<section>"]`.

**D-CX02 — Estado:** cada `*State.js` (`js/state/movieState.js`, `js/state/seriesState.js`, `js/state/gameState.js`, `js/state/bookState.js`, `js/state/vinylState.js`, `js/state/wishlistState.js`) expone `pendingFilter: boolean` y `togglePendingFilter()`; **cada vista se suscribe al cambio y re-renderiza el listado** (wiring vista↔estado, ver tareas `T-CX-25..30`; sin estado duplicado en DOM). El pipeline de filtrado de episodios (REQ-CX01) vive en `js/series/seriesState.js`, fichero distinto y sin relacion con este modulo de estado.

**D-CX03 — Portada por URL (data):** `posterUrl`/`coverUrl` (string opcional, `https://`, <= 1000) coexiste con `posterPath` de TMDB; la resolucion de imagen prioriza el campo local y hace fallback a `posterPath`.

---

## MODIFIED Requirements

### Requirement (previa sin ID) — Reglas Firestore de series/games/books/vinyls/wishlist_items

**Rationale:** las reglas previas declaraban ausencia de validacion de esquema. Se marcan `MODIFIED` para anyadir la validacion condicional de `SEC-CX01` sin romper escrituras existentes (los campos nuevos son opcionales; solo se validan si existen).

| Regla previa (fichero) | Cambio |
|---|---|
| `firestore.rules` → `series` | MODIFIED: `posterUrl`/`coverUrl` condicionalmente validados |
| `firestore.rules` → `games` | MODIFIED: idem |
| `firestore.rules` → `books` | MODIFIED: idem |
| `firestore.rules` → `vinyls` | MODIFIED: idem |
| `firestore.rules` → `wishlist_items` | MODIFIED: `coverUrl` condicionalmente validado |

### Requirement (previa sin ID) — Detalle de series

**Rationale:** el detalle de series se ve afectado por `REQ-CX01` (temporadas vacias ocultas) y `REQ-CX02` (hint en cabecera). Los requisitos previos de detalle de series quedan `MODIFIED` en la medida en que el render ya no lista temporadas sin episodios validos y el toast sustituye a los avisos inline.

---

## Tablas de soporte

### NFR

| ID | Requisito |
|---|---|
| `NFR-CX01` | El pipeline de filtrado procesa <= 500 episodios en < 50 ms (medible en test unitario) |
| `NFR-CX02` | Toast: `aria-live="polite"`, cerrable por teclado (Enter/Espacio), foco no secuestrado |
| `NFR-CX03` | Ninguno de los 5 cambios introduce `layout shift` en la vista de detalle (toast `position: fixed`, placeholder `aspect-ratio` reservado) |

### Q (atributos de calidad / testabilidad)

| ID | Requisito |
|---|---|
| `Q-CX01` | `isPlaceholderEpisode` / `filteredEpisodeRows` / `validateCoverUrl` / `isPending` son funciones puras exportadas, testables sin DOM |
| `Q-CX02` | Toda regla de descarte (`ALG-CX01-R1..R4` y `ALG-CX03-R1..R4`) tiene un caso de test positivo y negativo |
| `Q-CX03` | La validez de la CSP se verifica por inspeccion estatica (solo `img-src` cambia) |

### AC — Criterios de aceptacion (Given-When-Then)

| ID | Given | When | Then |
|---|---|---|---|
| `AC-CX01` | Una temporada con solo episodios `"TBA"` sin fecha ni sinopsis | Se abre el detalle de la serie | La temporada no aparece en `renderSeasonOptions` ni en el DOM; test del pipeline pasa |
| `AC-CX02` | Detalle de `movies` con item fuera de biblioteca | Se hace clic en `#movie-detail-add` | El item se anyade y `showToast({ kind: "success" })` se muestra `position: fixed` sin mover el layout |
| `AC-CX03` | Detalle sin portada (o `onerror`) | Se renderiza la vista | El contenedor mantiene `aspect-ratio` + `overflow: hidden` y el titulo no intersecta el area (inspeccion estatica de `css/app.css`) |
| `AC-CX04` | Input de portada con `https://imgs.example/p.jpg` (<= 1000 chars) | Se guarda | Vista previa visible y campo persistido; regla de `firestore.rules` lo acepta (simulador) |
| `AC-CX05` | Input de portada con `javascript:alert(1)` / `data:...` / `http://...` | Se valida en cliente o se escribe via reglas | Rechazado en ambos niveles |
| `AC-CX06` | Cualquiera de las 6 secciones | Se pulsa el chip `"Pendientes"` (>= 44px, `aria-pressed`) | El listado muestra solo items pendientes segun `ALG-CX02`; segundo toque lo desactiva |
| `AC-CX07` | `index.html:9` tras el cambio | Se inspecciona la CSP | `img-src` incluye `https:`; `script-src`, `connect-src`, `default-src` sin diferencias |
| `AC-CX08` | Repositorio con tests nuevos | `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` | Suite completa en verde (incluye 5 bloques: episodios, toast, placeholder/CSS, URL/rules, chips) |
