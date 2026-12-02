# specs-delta — Cambio «ui-mobile-cards-unification» (Tarjetas uniformes + mobile-first)

Delta sobre `specs/00-overview.md` y los requisitos de tarjeta/ficha de los
deltas previos de las 7 categorías. Idioma del documento: español (`es-ES`),
UTF-8 sin BOM; código, identificadores, clases y valores internos en inglés.

## 1. Formato del cambio

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-U01` … `REQ-U10` |
| MODIFIED | Ninguno (los requisitos de tarjeta y ficha de los deltas previos `UI-*` quedan **restringidos** por REQ-U01…REQ-U08 sin renumerarse) |
| REMOVED | Ninguno |

## 2. Requisitos ADDED

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-U01 | Geometría común de tarjeta en las 7 categorías (`movies`, `series`, `games`, `books`, `vinyls`, `wishlist`, `experiences`): `height: 100%` en el ítem de grid, portada/imagen con `aspect-ratio` fijo por módulo y `object-fit: cover`, de modo que ninguna tarjeta sobresalga ni rompa la alineación de filas | must |
| REQ-U02 | Exterior de tarjeta mínimo: únicamente portada + título principal + subtítulo corto (tabla UI-U01) + insignia/estado compacto. Se eliminan del exterior todos los textos largos: `experience-card-notes` y `experience-card-dates` (`js/experiences/experiencesView.js:1378,1404`), `wishlist-card-description` (`js/wishlist/wishlistView.js:920`) y cualquier resumen/sinopsis/descripción en cuadrícula o lista | must |
| REQ-U03 | Truncado limpio en títulos y subtítulos: `text-overflow: ellipsis` + `overflow: hidden` + `white-space: nowrap`; títulos largos además con `-webkit-line-clamp: 2` (`display: -webkit-box`, `-webkit-box-orient: vertical`, `overflow: hidden`) | must |
| REQ-U04 | En cada `<dialog id="*-detail">` que muestre texto largo (`movie-detail`, `series-detail`, `game-detail`, `book-detail` con `book-detail-description` en `index.html:1880`), el bloque de datos y controles personales del usuario (estado, valoración, progreso, fechas, notas, etiquetas, colecciones, acciones) aparece **antes** que la sinopsis/descripción | must |
| REQ-U05 | La sinopsis/descripción larga de esos 4 diálogos es colapsable y está **cerrada por defecto**: `<details class="*-detail__synopsis"><summary>Sinopsis</summary>…</details>` (o `<summary>Descripción</summary>` en books), sin el atributo `open`, ocupando una sola línea cerrada; el `<summary>` es el disparador accesible nativo | must |
| REQ-U06 | Las 4 constantes largas de aviso (`DETAIL_CATALOG_HINT` en `js/movies/moviesView.js:274`, `js/series/seriesView.js:381` y `js/games/gamesView.js:151`; `DETAIL_NOT_IN_LIBRARY_MESSAGE` en `js/books/booksView.js:196`) se sustituyen por el aviso compacto «No está en tu biblioteca» (badge sutil) + botón «Añadir a biblioteca» que reutiliza el flujo de alta existente de cada módulo; el contenedor usa `box-sizing: border-box`, `overflow-wrap: break-word` y ancho `100%` sin desbordamiento horizontal | must |
| REQ-U07 | Los 7 botones de `#app-nav` (`#nav-movies`…`#nav-experiences`, `index.html:66-93`) comparten exactamente la misma paleta, bordes, radios, tipografía y estados `:hover` / `.is-active`, construidos con los tokens existentes de `css/app.css:14-21` (sin paletas nuevas) | must |
| REQ-U08 | Mobile-first 360–430 px: nav horizontal táctil con `scroll-snap-type: x mandatory` y botones que no se aplastan (D-U01); cuadrículas de tarjetas de 2 columnas `grid-template-columns: repeat(2, minmax(0, 1fr))` con gap compacto en móvil; diálogos con `max-height: 90dvh` (fallback `90vh`) y scroll interno suave; objetivos táctiles mínimos 44×44 px; cero scroll horizontal en toda la app | must |
| REQ-U09 | Compatibilidad: sin cambios en `js/*State.js`, `*Repository.js`, `*ApiClient.js`, `js/firebase.js`, `js/config.js`, `firestore.rules`, `firestore.indexes.json`; IDs, clases y `data-*-role` existentes no se renombran (D-U05); toda la batería `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde | must |
| REQ-U10 | Convenciones: código e identificadores en inglés, UI en español `es-ES`, UTF-8 sin BOM, sin frameworks ni build step (REQ-C1/REQ-C3 de `specs/00-overview.md`) | must |

## 3. Requisitos restringidos (contexto, sin renumerar)

Los requisitos de tarjeta y ficha definidos en los deltas previos (IDs `UI-*`
de `openspec/changes/{movies,series,games,books,vinyls,wishlist,experiences}/specs-delta.md`)
quedan sujetos a REQ-U01…REQ-U08. Ejemplos de restricción: `UI-W02`
(tarjeta wishlist: su descripción deja de mostrarse en el exterior) y los
exteriores de tarjeta con datos secundarios de las demás categorías. Ninguno se
reescribe en este documento; este delta manda sobre la geometría común.

## 4. Contratos UI

### 4.1 Exterior de tarjeta (UI-U01)

Estructura común: `portada (aspect-ratio fijo + object-fit: cover)` →
`título (line-clamp 2)` → `subtítulo (1 línea, ellipsis)` → `fila de insignias
compactas (estado + opcionales)`. Acciones existentes de tarjeta («Añadir»,
favorito, progreso) se conservan con objetivo táctil 44 px.

| Módulo | Título principal | Subtítulo corto | Insignias compactas |
|---|---|---|---|
| `movies` | título de la película | año de estreno | estado, visionados (nº compacto), ★ externa |
| `series` | título de la serie | año | estado, progreso compacto, ★ externa |
| `games` | título del juego | año | estado, horas (nº compacto), ★ externa |
| `books` | título del libro | autor | estado, ★ externa |
| `vinyls` | título del vinilo | artista | estado de propiedad |
| `wishlist` | título del pendiente | categoría | prioridad, precio compacto («20,00 €»), estado |
| `experiences` | título de la experiencia | categoría (o ciudad) | estado, entrada/ticket |

Eliminados del exterior (REQ-U02): notas, descripciones, fechas largas, costes
detallados, sinopsis. Datos intactos dentro de los diálogos existentes.

### 4.2 Diálogos de detalle (UI-U02)

| ID | Especificación |
|---|---|
| UI-U02a | `movie-detail`, `series-detail`, `game-detail`: bloque de seguimiento/datos personales primero; después `<details class="movie-detail__synopsis" …><summary>Sinopsis</summary><p id="movie-detail-overview"></p></details>` (mismo patrón con IDs `series-*` y `game-*`); los IDs interiores (`*-detail-overview`, `:334`/`:739`/`:1285`) se conservan |
| UI-U02b | `book-detail`: igual con `<summary>Descripción</summary>` alrededor de `#book-detail-description` (`index.html:1880`) |
| UI-U02c | `vinyl-detail`, `#wishlist-item-dialog`, `#experience-dialog`: no muestran sinopsis externa; sin cambios de orden (solo móvil de UI-U06) |
| UI-U02d | Sin atributo `open` en ningún `<details>`; una sola línea cerrada; el despliegue es interacción del usuario |

### 4.3 Aviso compacto de biblioteca (UI-U03)

| ID | Especificación |
|---|---|
| UI-U03a | Texto compacto exacto: «No está en tu biblioteca» con estilo de badge sutil (fondo `--panel`, borde `--border`, texto `--muted`); se conserva `role="status"` del nodo actual |
| UI-U03b | Botón «Añadir a biblioteca» (`#movie-detail-add`, `#series-detail-add`, `#game-detail-add`, `#book-detail-add`) cableado al mismo flujo de alta que el botón «Añadir» de tarjeta de cada módulo; oculto cuando el ítem ya está en la biblioteca |
| UI-U03c | CSS del contenedor del aviso: `box-sizing: border-box; width: 100%; overflow-wrap: break-word;` sin desbordamiento horizontal a 360 px |

### 4.4 Navegación y mobile-first (UI-U04…UI-U07)

| ID | Especificación |
|---|---|
| UI-U04 | `.app-nav` en móvil (≤ 560 px): carrusel horizontal `display: flex`, `flex-wrap: nowrap`, `overflow-x: auto`, `scroll-snap-type: x mandatory`, sin saltos de línea; `.app-nav__item` con `scroll-snap-align: start`, `flex: 0 0 auto` y la misma receta visual para los 7 botones (tokens `--panel`/`--border`/`--text`/`--accent`, radio `--radius`, estados `:hover` y `.is-active` con fondo `--accent`); en escritorio se mantiene el comportamiento actual |
| UI-U05 | Cuadrículas de tarjeta (`*-grid`) en móvil: `grid-template-columns: repeat(2, minmax(0, 1fr))`, gap compacto (≤ 10 px) e ítems con `min-width: 0` y `height: 100%` |
| UI-U06 | Diálogos en móvil: ancho adaptado al viewport con márgenes mínimos, `max-height: 90vh` seguido de `max-height: 90dvh` (fallback progresivo) y área de scroll interno |
| UI-U07 | Objetivos táctiles: todo botón/entrada interactiva de tarjeta, nav y diálogo con área mínima 44×44 px en móvil (`min-height: 44px`, padding suficiente) |

## 5. Decisiones

| ID | Decisión |
|---|---|
| D-U01 | Nav en móvil = **carrusel horizontal con `scroll-snap`** en la posición actual de `#app-nav`, no barra inferior fija: conserva el DOM y los tests de navegación existentes (`tests/**/ac-*-nav-*.test.mjs`) y evita tocar `js/app.js` |
| D-U02 | `aspect-ratio` fijo declarado en cada hoja de módulo según tipo de portada (p. ej. `2/3` pósters de movies/series/books, `3/4` covers de games, `1/1` vinilos, `4/3` wishlist/experiences); el valor exacto por módulo se fija en su tarea CSS |
| D-U03 | En wishlist/experiences los textos largos se **eliminan** del exterior (nodos fuera del render de tarjeta), no se ocultan: los datos siguen visibles/editables en `#wishlist-item-dialog` y `#experience-dialog` |
| D-U04 | La reordenación de diálogos solo toca los 4 diálogos con texto largo verificado (`movie-detail`, `series-detail`, `game-detail`, `book-detail`); vinyl/wishlist/experiences no tienen sinopsis externa que reordenar |
| D-U05 | Cero renombres: IDs, clases y `data-*-role` existentes se conservan byte a byte donde no se ordene lo contrario; las clases nuevas son aditivas (`*-detail__synopsis`, `is-active`) |
| D-U06 | La valoración externa (★ TMDB/RAWG/Google Books) se conserva en el exterior como insignia compacta opcional: no es texto largo y evita perder funcionalidad existente |
| D-U07 | El aviso compacto reutiliza la constante de aviso ya existente de cada vista con nuevo texto corto, para minimizar diffs y no romper suites que referencien el identificador: `DETAIL_CATALOG_HINT` en movies/series/games; en books se conserva ese nombre: `DETAIL_NOT_IN_LIBRARY_MESSAGE` |

## 6. Criterios de aceptación (Given-When-Then)

| ID | Criterio |
|---|---|
| AC-U01 | **Given** cualquier `*-grid` de las 7 categorías con tarjetas de títulos de longitudes muy distintas, **when** se inspeccionan las 7 hojas de estilos, **then** el ítem de tarjeta declara `height: 100%` y `min-width: 0`, y el título/subtítulo aplican truncado (AC-U04), de modo que ninguna tarjeta crezca de forma irregular ni rompa la alineación de filas |
| AC-U02 | **Given** cada hoja `css/{movies,series,games,books,vinyls,wishlist,experiences}.css`, **when** se inspecciona, **then** la portada/imagen de tarjeta declara `aspect-ratio` fijo y `object-fit: cover` (D-U02) |
| AC-U03 | **Given** el código fuente de las vistas y plantillas, **when** se busca, **then** no existe ningún render de texto largo en el exterior de tarjeta: sin `experience-card-notes`, sin `experience-card-dates`, sin `wishlist-card-description` y sin resumen/sinopsis/descripción en cuadrícula o lista de ningún módulo |
| AC-U04 | **Given** las 7 hojas de estilos, **when** se inspeccionan, **then** título y subtítulo de tarjeta aplican truncado (`text-overflow: ellipsis`, `overflow: hidden`; títulos con `-webkit-line-clamp: 2`) |
| AC-U05 | **Given** `index.html`, **when** se comprueba el orden interno de `movie-detail`, `series-detail`, `game-detail` y `book-detail`, **then** el bloque de datos personales/seguimiento aparece antes que el bloque de sinopsis/descripción en los 4 diálogos |
| AC-U06 | **Given** los mismos 4 diálogos, **when** se inspecciona la sinopsis, **then** está envuelta en `<details>` con `<summary>` («Sinopsis» o «Descripción»), **sin** atributo `open`, y el ID interior (`*-detail-overview`, `book-detail-description`) se conserva |
| AC-U07 | **Given** `js/{movies,series,games,books}/*View.js`, **when** se buscan las constantes de aviso (`DETAIL_CATALOG_HINT`, `DETAIL_NOT_IN_LIBRARY_MESSAGE`), **then** los 4 textos largos han desaparecido y existe el texto compacto «No está en tu biblioteca»; **when** el ítem no está en la biblioteca, **then** se muestra el badge + botón «Añadir a biblioteca» funcional y, al usarlo, el ítem se añade con el estado por defecto del módulo |
| AC-U08 | **Given** `css/app.css`, **when** se inspecciona, **then** `.app-nav__item` usa solo los tokens existentes (`--panel`, `--border`, `--text`, `--accent`, `--radius`) con estados `:hover` y `.is-active`, y en móvil `#app-nav` declara `scroll-snap-type: x mandatory` con `flex-wrap: nowrap` y sin saltos de línea |
| AC-U09 | **Given** las 7 hojas de módulo, **when** se inspecciona el bloque móvil, **then** cada `*-grid` usa `repeat(2, minmax(0, 1fr))` con gap compacto, cada ítem declara `min-width: 0` y los textos largos restantes declaran `overflow-wrap: break-word` (sin anchos mínimos fijos que desborden el viewport a 360 px) |
| AC-U10 | **Given** los botones y entradas de nav, tarjetas y diálogos, **when** se inspeccionan las hojas de estilos, **then** declaran área táctil mínima de 44×44 px en el bloque móvil (`min-height: 44px` con padding suficiente, y `min-width: 44px` en los botones compactos) |
| AC-U11 | **Given** cualquier `<dialog>` de detalle/editar, **when** se abre a 360–430 px, **then** ocupa como máximo `90dvh` (con fallback `90vh`) con scroll interno |
| AC-U12 | **Given** el repositorio tras implementar, **when** se ejecuta `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`, **then** toda la batería pasa en verde y no hay diffs en `js/*State.js`, `*Repository.js`, `*ApiClient.js`, `js/firebase.js`, `js/config.js`, `firestore.rules` ni `firestore.indexes.json` |
| AC-U13 | **Given** los ficheros tocados, **when** se revisan, **then** todos están en UTF-8 sin BOM, con identificadores en inglés y textos visibles en español `es-ES` correctos |

## 7. Calidad y riesgos técnicos

| ID | Especificación |
|---|---|
| NFR-U01 | Cero scroll horizontal a 360 px en toda la app: nada fuera del viewport, `min-width: 0` en ítems de grid y `overflow-wrap: break-word` en textos largos restantes. Tarea propietaria: T-U01 (reglas comunes) y T-U04…T-U10 (por hoja) |
| NFR-U02 | Objetivos táctiles ≥ 44×44 px en móvil (UI-U07). Tarea propietaria: T-U04…T-U10 |
| NFR-U03 | Sin dependencias nuevas, sin build step, sin cambios de datos/red; batería completa en verde (AC-U12). Tarea propietaria: T-U21 |
| NFR-U04 | UTF-8 sin BOM en todos los ficheros tocados (AC-U13). Tarea propietaria: T-U22 |
| Q-U01 | Verificar en implementación si `book-detail` muestra algún otro bloque largo además de `#book-detail-description` (`index.html:1880`); si existe, se aplica el mismo patrón `<details>` sin ampliar alcance. No bloquea el resto del delta |
| Q-U02 | Confirmar que `#experience-dialog` permite editar las notas del ítem (destino de `experience-card-notes` tras quitarlas de la tarjeta, D-U03); si el campo no existiera, se mantiene el textarea de notas dentro del diálogo de edición existente. No bloquea el resto del delta |
