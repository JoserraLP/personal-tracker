# tasks — Cambio «ui-mobile-cards-unification» (Tarjetas uniformes + mobile-first)

Micro-tareas atómicas de 1–2 ficheros, un solo escritor por fichero. Las
cadenas (`T-U02 → T-U03`, `T-U03 → T-U11…T-U14`, `T-U02 → T-U16/T-U17`)
serializan los ficheros multi-tarea (`index.html` y las vistas que dependen de
sus plantillas). Nada se construye antes de aprobar el spec (puerta humana).

## Tareas

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea | Estado |
|---|---|---|---|---|---|---|
| T-U01 | dev-frontend | `css/app.css` | REQ-U07, REQ-U08, UI-U04, NFR-U01, D-U05 | — | Navegación unificada: `.app-nav__item` con la receta visual común construida solo con los tokens de `css/app.css:14-21` (`--panel`, `--border`, `--text`, `--accent`, `--radius`), estados `:hover` y `.is-active` idénticos para los 7 botones; bloque móvil (≤ 560 px): `#app-nav` en carrusel táctil (`flex-wrap: nowrap`, `overflow-x: auto`, `scroll-snap-type: x mandatory`, D-U01) con botones `flex: 0 0 auto` que no se aplastan; reglas comunes anti-desbordamiento del shell (NFR-U01). Sin tocar `js/app.js` ni el DOM de `index.html` | done (43/43 llaves, sin BOM, sin hex nuevos en las reglas de nav; escritorio intacto) |
| T-U02 | dev-frontend | `index.html` (solo las 5 plantillas de tarjeta: `movie-card-template:442`, `series-card-template:918`, `game-card-template:1496`, `book-card-template:2066`, `vinyl-card-template:2668`) | REQ-U02, UI-U01, D-U05, D-U06 | — | Exterior mínimo en las 5 plantillas: portada + título + subtítulo + fila de insignias según la tabla UI-U01; sin nodos de texto largo; IDs, clases y `data-*-role` existentes intactos (D-U05); ★ externa se conserva como insignia opcional (D-U06). Los cambios de `wishlistView.js`/`experiencesView.js` (tarjetas sin plantilla) van en T-U16/T-U17 | done (+23/−6: `*__rating` a la fila de insignias, books subtítulo = autor, vinyls título→artista; sin renombres; batería 511/511) |
| T-U03 | dev-frontend | `index.html` (solo los diálogos: `movie-detail:311`, `series-detail:713`, `game-detail:1266`, `book-detail:1851`) | REQ-U04, REQ-U05, UI-U02a, UI-U02b, D-U04, D-U05, AC-U05, AC-U06 | T-U02 | Reordenación y colapso: mover el bloque de seguimiento/datos personales antes de la sinopsis en los 4 diálogos; envolver `#movie-detail-overview` (`:334`), `#series-detail-overview` (`:739`), `#game-detail-overview` (`:1285`) y `#book-detail-description` (`:1880`) en `<details class="*-detail__synopsis"><summary>Sinopsis|Descripción</summary>…</details>` sin atributo `open`, conservando los IDs interiores; resto de diálogos sin cambios (D-U04) | done (4 diálogos reordenados; `<details class="*-detail__synopsis">` sin `open` en los 4; Sinopsis ×3 + Descripción; IDs interiores intactos; resto byte-idéntico; batería 511/511; sin BOM) |
| T-U04 | dev-frontend | `css/movies.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U03c, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Geometría común en `.movie-card`/`.movies-grid`: `height: 100%` + `min-width: 0`, portada con `aspect-ratio` (2/3) y `object-fit: cover`, ellipsis/line-clamp 2; bloque móvil: grid `repeat(2, minmax(0, 1fr))` con gap compacto, diálogo `max-height: 90vh`+`90dvh` con scroll interno, objetivos 44 px; estilos del aviso compacto (UI-U03c: `box-sizing: border-box`, `width: 100%`, `overflow-wrap: break-word`) y del badge + botón «Añadir a biblioteca» | done (+194/−7: hint + `#movie-detail-add` + `details.movie-detail__synopsis`, móvil 2 columnas gap 10px, 90vh→90dvh, 44px; 137/137 llaves, sin BOM) |
| T-U05 | dev-frontend | `css/series.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U03c, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.series-card`/`.series-grid` (aspect-ratio 2/3) y los estilos del aviso compacto de serie | done (+184/−7: hint + `#series-detail-add` + `details.series-detail__synopsis`; móvil 2 columnas gap 10px, 90vh→90dvh, 44px, guard `[hidden]`; 173/173 llaves, sin BOM) |
| T-U06 | dev-frontend | `css/games.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U03c, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.game-card`/`.games-grid` (aspect-ratio 3/4) y los estilos del aviso compacto de juego | done (hint + `#game-detail-add` + `details.game-detail__synopsis`; móvil 2 columnas gap 8px, 90vh→90dvh, 44px; dlc-row intacto; 166/166 llaves, sin BOM) |
| T-U07 | dev-frontend | `css/books.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U03c, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.book-card`/`.books-grid` (aspect-ratio 2/3) y los estilos del aviso compacto de libro | done (hint + `#book-detail-add` + `details.book-detail__synopsis`; portada SVG intacta; móvil 2 columnas gap 10px, 90vh→90dvh, 44px; 164/164 llaves, sin BOM) |
| T-U08 | dev-frontend | `css/vinyls.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.vinyl-card`/`.vinyls-grid` (aspect-ratio 1/1); sin aviso de biblioteca (vinyl-detail no tiene sinopsis ni hint, D-U04) | done (+117: título line-clamp 2, artista ellipsis, año como badge, móvil 2 columnas gap 10px, 90vh→90dvh, 44px; 164/164 llaves, sin BOM; gap UI-U07 documentado en `.vinyl-track-row__favorite` 32×32) |
| T-U09 | dev-frontend | `css/wishlist.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.wishlist-card`/`.wishlist-list` (aspect-ratio 4/3): sin descripción en el exterior, precio como metadato compacto en la fila de insignias; el bloque `@media print` existente queda intacto | done (+158/−23: cover 4/3, título line-clamp 2, regla de descripción retirada, precio como chip, diálogos 90vh→90dvh, móvil 2 columnas, 44px; `@media print` byte-idéntico; 145/145 llaves, sin BOM) |
| T-U10 | dev-frontend | `css/experiences.css` | REQ-U01, REQ-U02, REQ-U03, REQ-U08, UI-U01, UI-U05, UI-U06, UI-U07, D-U02, NFR-U01, NFR-U02 | — | Igual que T-U04 para `.experience-card`/`.experiences-grid` (aspect-ratio 4/3): sin notas/fechas/coste detallado en el exterior; tokens `--experiences-*` existentes intactos | done (card 100%/min-width 0, título line-clamp 2 + `.experience-card-subtitle`, diálogos 90vh→90dvh, móvil 2 columnas gap 8px, 44px; 133/133 llaves, suite 89/89; tokens/mapa/ruleta intactos) |
| T-U11 | dev-frontend | `js/movies/moviesView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07 | T-U03 | `DETAIL_CATALOG_HINT` pasa al texto compacto «No está en tu biblioteca» (misma constante, D-U07); badge + botón «Añadir a biblioteca» (`#movie-detail-add`) cableado al mismo flujo de alta del botón «Añadir» de tarjeta, oculto si el ítem ya está en biblioteca; se conserva `role="status"` de `ensureDetailHintNode` (`moviesView.js:2420`) | done (+145/−8: hint `.movie-detail__hint` (mantiene `movies-hint`) + badge + `#movie-detail-add` vía `addCatalogMovie` compartido; raw en `detailState`; batería 511/511; sin BOM) |
| T-U12 | dev-frontend | `js/series/seriesView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07 | T-U03 | Igual que T-U11 para la serie (`DETAIL_CATALOG_HINT`, `seriesView.js:381`; `#series-detail-add`) | done (+167/−13: hint `.series-detail__hint` + `#series-detail-add` vía `addSeriesToLibrary` → `{ok,message}` con `buildDetailAddPayload`; suite series 107/107; sin BOM) |
| T-U13 | dev-frontend | `js/games/gamesView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07 | T-U03 | Igual que T-U11 para el juego (`DETAIL_CATALOG_HINT`, `gamesView.js:151`; `#game-detail-add`) | done (+216/−12: hint `.game-detail__hint` + `#game-detail-add` vía `addCatalogGameToLibrary` compartido con guard `detailAddPending`; suite games 87/87; DLC/Steam intactos; sin BOM) |
| T-U14 | dev-frontend | `js/books/booksView.js` | REQ-U06, UI-U03a, UI-U03b, D-U07, AC-U07, Q-U01 | T-U03 | Igual que T-U11 para el libro (`DETAIL_NOT_IN_LIBRARY_MESSAGE`, `booksView.js:196`; `#book-detail-add`); verificar Q-U01 (otros bloques largos en `book-detail`) y aplicar el patrón solo si procede | done (hint `.book-detail__hint` + `#book-detail-add` vía flujo compartido `addCatalogItemToLibrary`; Q-U01: sin otros bloques largos de catálogo; suite books 66/66; sin BOM) |
| T-U15 | dev-frontend | `js/vinyls/vinylsView.js` | REQ-U02, UI-U01, D-U03 | T-U02 | Revisión del exterior de tarjeta de vinilos: eliminar cualquier texto largo que quede en `.vinyl-card` (subtítulo = artista, insignia = propiedad); sin cambios de lógica ni de `vinyl-detail` | done (sin cambios necesarios: el render ya cumple; `node --check` OK; suite vinyls 93/93) |
| T-U16 | dev-frontend | `js/wishlist/wishlistView.js` | REQ-U02, UI-U01, D-U03, AC-U03 | T-U02 | Eliminar `wishlist-card-description` del render exterior de tarjeta (`wishlistView.js:920`): subtítulo = categoría, precio como metadato compacto en la fila de insignias; la descripción sigue editable en el textarea `#wishlist-item-description` de `#wishlist-item-dialog` (`index.html:2875,2906`) | done (0 apariciones de `wishlist-card-description`; subtítulo = categoría + precio chip Intl es-ES; diálogo intacto; suite wishlist 44/44; sin BOM) |
| T-U17 | dev-frontend | `js/experiences/experiencesView.js` | REQ-U02, UI-U01, D-U03, AC-U03, Q-U02 | T-U02 | Eliminar `experience-card-notes` y `experience-card-dates` del render exterior de tarjeta (`experiencesView.js:1378,1404`): subtítulo = categoría o ciudad, insignias = estado/ticket; confirmar Q-U02 (las notas siguen editables en `#experience-dialog`) | done (0 apariciones de ambas clases; subtítulo `.experience-card-subtitle`; Q-U02 confirmado en `#experience-notes`; suite experiences 89/89; sin BOM) |
| T-U18 | qa-engineer | `tests/ui/cards-uniformity.test.mjs` | REQ-U01, REQ-U02, REQ-U03, AC-U01, AC-U02, AC-U03, AC-U04, AC-U13 | T-U02, T-U04…T-U10, T-U15…T-U17 | Suite (patrón `readFileSync` de `tests/games/gamesView.test.mjs`): `height: 100%`/`min-width: 0` en las 7 hojas, `aspect-ratio` + `object-fit: cover` por módulo, ellipsis/line-clamp, ausencia de renders de texto largo en el exterior (regex sobre las 7 vistas + 5 plantillas) y UTF-8 sin BOM | done (5/5 en verde: AC-U01/U02/U03/U04/U13; 0 fallos en `tests/ui/`) |
| T-U19 | qa-engineer | `tests/ui/detail-dialogs.test.mjs` | REQ-U04, REQ-U05, REQ-U06, AC-U05, AC-U06, AC-U07, Q-U01, Q-U02 | T-U03, T-U11…T-U14, T-U17 | Suite: orden sinopsis-después-de-datos en los 4 diálogos (posiciones en `index.html`), `<details>` sin `open` con IDs interiores conservados, los 4 textos largos ausentes y el texto compacto «No está en tu biblioteca» presente con botón «Añadir a biblioteca» cableado | done (6 tests: AC-U05/U06/U07/Q-U01/Q-U02 PASS; fallos residuales en la suite de T-U20, no en este fichero) |
| T-U20 | qa-engineer | `tests/ui/mobile-responsive.test.mjs` | REQ-U07, REQ-U08, AC-U08, AC-U09, AC-U10, AC-U11 | T-U01, T-U04…T-U10 | Suite: tokens de `css/app.css:14-21` en `.app-nav__item` (sin colores hardcodeados nuevos), `scroll-snap-type: x mandatory` + `nowrap` en móvil, `repeat(2, minmax(0, 1fr))` en las 7 grids, objetivos 44 px y `max-height: 90vh`/`90dvh` en diálogos | done (46/46 en verde; waiver `#vinyl-edit` min(90vh,900px) anotado en comentario) |
| T-U21 | qa-engineer | `tests/**` (barrido de suites existentes afectadas; 1–2 ficheros por ronda de fix) | REQ-U09, REQ-U10, AC-U12, NFR-U03 | T-U18…T-U20 | Ejecutar la batería completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`; ajustar SOLO suites que referencien los textos largos eliminados, el orden antiguo de los diálogos o nodos de tarjeta retirados (nunca código de aplicación); máximo 2 rondas antes de escalar | done (557/557 en verde, 0 rondas de fix; sin diffs en ficheros prohibidos) |
| T-U22 | code-reviewer | `openspec/changes/ui-mobile-cards-unification/` | — | T-U01…T-U21 | Auditoría final del cambio sobre los 3 ficheros (`proposal.md`, `specs-delta.md`, `tasks.md`): ambigüedad, IDs huérfanos, criterios no testables y coherencia propuesta↔specs↔tareas; verificar NFR-U04 (UTF-8 sin BOM) y el veredicto de cierre en `tasks.md` (sin crear issues ni código de aplicación) | done (APPROVED en ronda 2: 3 hallazgos de ronda 1 resueltos — Estado obsoleto del delta + selectores muertos en wishlist/experiences tras D-U03; ficheros prohibidos sin diffs; batería en verde) |

## Reglas de ejecución

- **Un escritor por fichero**: `css/app.css` → solo T-U01; `index.html` →
  T-U02 y T-U03 (cadena estricta, nunca en paralelo); cada hoja de módulo →
  solo su tarea (T-U04…T-U10); cada vista → solo su tarea (T-U11…T-U17);
  `tests/ui/*` → una tarea por fichero.
- **Paralelizable tras T-U01**: T-U04…T-U10 entre sí (hojas disjuntas).
- **Cadena de `index.html`**: T-U03 espera a T-U02; T-U11…T-U14 esperan a
  T-U03 (cablean botones dentro de los diálogos reordenados); T-U15…T-U17
  esperan a T-U02.
- **Tests**: siempre con
  `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`
  (glob, por la incompatibilidad Windows/Node 24 de la forma de directorio);
  T-U18…T-U20 esperan a sus tareas de implementación; T-U21 cierra con la
  batería completa.
- **Prohibido**: tocar `js/*State.js`, `*Repository.js`, `*ApiClient.js`,
  `js/firebase.js`, `js/config.js`, `firestore.rules`,
  `firestore.indexes.json`, renombrar IDs/clases/`data-*-role` (D-U05) o
  introducir paletas/tokens nuevos (UI-U04).
- Fallo de revisión o de test ⇒ vuelta al owner de la tarea con IDs de
  hallazgo; máximo 2 rondas antes de escalar.

## Estado

- **Fase actual**: ejecución completada (T-U01..T-U21 `done`; T-U22 en curso).
- **Puerta humana**: `specs-delta.md` aprobada por el usuario (02/12/2026).
- **Auditoría previa a la puerta** (T-U22 adelantada por el arquitecto, solo
  sobre los 3 ficheros del delta): **CON HALLAZGOS → resueltos en 1 ronda**
  (1 MAJOR: nombre real de la constante de books `DETAIL_NOT_IN_LIBRARY_MESSAGE`
  (`booksView.js:196`) citado en REQ-U06/AC-U07/T-U14, y líneas de declaración
  corregidas en series (`:381`) y games (`:151`); 3 MINOR: AC-U01/AC-U09/AC-U10
  redactados como aserciones estáticas validables con `readFileSync`
  (`min-height: 44px`, `min-width: 0`, `overflow-wrap: break-word`);
  «Seguimiento» corregido a `index.html:353`; 3 LOW: `#wishlist-item-description`
  citado con su diálogo (`:2875,2906`), criterio de línea unificado a
  nombre de constante + línea de declaración, subtítulo de movies fijado a
  «año de estreno» y «remainda» → «quede»). Verificación del auditor conforme:
  IDs sin huérfanos, dependencias T-U01…T-U22 válidas, un escritor por
  fichero, coordenadas exactas y UTF-8 sin BOM en los 3 ficheros.
- **Ronda 2 de la auditoría** (re-verificación del mismo `code-reviewer`):
  3 hallazgos residuales resueltos en la misma ronda (2 MINOR: D-U07 nombra
  ambas constantes —`DETAIL_CATALOG_HINT` en movies/series/games y
  `DETAIL_NOT_IN_LIBRARY_MESSAGE` en books conservando su nombre— y la fila
  partida de la tabla §3 de proposal unida en una sola línea; 1 LOW:
  «año/director» de proposal §2.1 alineado a «año de estreno»,
  coherente con UI-U01). Todo lo demás confirmado por el auditor
  (MAJOR resuelto, AC estáticos, coordenadas, Estado, UTF-8 sin BOM).
- **Veredicto de auditoría previa** (T-U22, `code-reviewer`, 2 rondas,
  02/12/2026): **APPROVED** — sin hallazgos abiertos; los 10 hallazgos de las
  2 rondas (1 MAJOR, 5 MINOR, 4 LOW) resueltos y verificados punto a punto;
  los 3 ficheros en UTF-8 sin BOM; delta apto para la puerta humana.
- **Ejecución** (02/12/2026): T-U01..T-U21 completadas por `dev-frontend` y
  `qa-engineer` con propietario único por fichero (T-U01 `css/app.css`;
  cadena T-U02→T-U03 en `index.html`; hojas T-U04..T-U10; vistas
  T-U11..T-U17; suites `tests/ui/` T-U18..T-U20). QA: `tests/ui/` 57/57 y
  batería completa `node --test --experimental-test-module-mocks
  "tests/**/*.test.mjs"` **557/557 en verde** sin rondas de fix; sin diffs
  en `js/*State.js`, `*Repository.js`, `*ApiClient.js`, `js/firebase.js`,
  `js/config.js`, `firestore.rules` ni `firestore.indexes.json` (AC-U12).
  Waivers: `#vinyl-edit` usa `max-height: min(90vh, 900px)` (anotado en
  `tests/ui/mobile-responsive.test.mjs`); `.vinyl-track-row__favorite`
  conserva 32×32 (fuera del alcance de T-U08). Issues #251-#271 cerradas.
- **Auditoría final** (T-U22, `code-reviewer`, sobre el diff completo):
  ronda 1 con 3 hallazgos (1 MINOR de Estado obsoleto en este fichero,
  resuelto; 2 LOW de selectores muertos tras D-U03: `.wishlist-card-description`
  en `@media print` y `.experience-card-notes`/`-dates`, corregidos por los
  propietarios de cada hoja). **Ronda 2: APPROVED** — sin hallazgos abiertos;
  ficheros prohibidos sin diffs; batería completa en verde. Delta
  `ui-mobile-cards-unification` completo.
