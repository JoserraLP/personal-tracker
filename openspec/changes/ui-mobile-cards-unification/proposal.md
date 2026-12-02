# Propuesta — Cambio «ui-mobile-cards-unification» (Tarjetas uniformes + mobile-first)

## 1. Por qué

Las 7 categorías activas del shell (`movies`, `series`, `games`, `books`,
`vinyls`, `wishlist`, `experiences`) crecieron por deltas independientes y sus
tarjetas no comparten una geometría común: cada hoja de estilos usa su propio
`grid` (`repeat(auto-fill, minmax(124–260px, 1fr))`), sin altura uniforme ni
truncado garantizado, por lo que los títulos largos y los textos largos
exteriores (`experience-card-notes`/`experience-card-dates` en
`js/experiences/experiencesView.js:1378,1404`, `wishlist-card-description` en
`js/wishlist/wishlistView.js:920`) descuadran filas enteras. Además, en los
diálogos de detalle la sinopsis/descripción aparece **antes** de los datos y
controles personales del usuario (p. ej. `movie-detail-overview` en
`index.html:334` frente al bloque «Seguimiento» en `index.html:353`), y el aviso
de ítems de catálogo no guardados usa frases largas que rompen el ancho del
contenedor interior en pantallas estrechas (`DETAIL_CATALOG_HINT` en
`js/movies/moviesView.js:274`, `js/series/seriesView.js:381` y
`js/games/gamesView.js:151`; `DETAIL_NOT_IN_LIBRARY_MESSAGE` en
`js/books/booksView.js:196`).

El uso real de la app es mayoritariamente móvil (360–430 px), pero los estilos
están pensados para escritorio: `.app-nav` (`css/app.css:191`) envuelve con
`flex-wrap` y salta de línea, no hay `scroll-snap`, no hay objetivos táctiles
garantizados de 44×44 px y no existe una regla común de cero scroll horizontal.

Este cambio **unifica la capa de presentación** de las 7 categorías con un
enfoque mobile-first, **sin tocar la arquitectura**: HTML/JS/CSS puro, sin
build step, sin frameworks, sin cambios de datos ni de red.

## 2. Alcance

### 2.1 Incluido

1. **Tarjetas del mismo tamaño en las 7 categorías**: las plantillas
   `movie-card-template` (`index.html:442`), `series-card-template`
   (`index.html:918`), `game-card-template` (`index.html:1496`),
   `book-card-template` (`index.html:2066`) y `vinyl-card-template`
   (`index.html:2668`), y las tarjetas construidas en JS de wishlist y
   experiences (`js/wishlist/wishlistView.js`, `js/experiences/experiencesView.js`),
   comparten una geometría común: `height: 100%` en el ítem de grid, portada
   con `aspect-ratio` fijo por módulo y `object-fit: cover`.
2. **Exterior de tarjeta mínimo**: solo portada + **título principal** +
   **subtítulo corto** (año de estreno, autor, artista o categoría según el
   módulo, tabla UI-U01) + insignia/estado compacto. Se **eliminan** del
   exterior todos los textos largos: notas, fechas largas, coste detallado,
   descripción y cualquier resumen/sinopsis. La valoración externa (★) se
   conserva como insignia compacta opcional (D-U06).
3. **Truncado limpio**: `text-overflow: ellipsis` + `overflow: hidden` +
   `white-space: nowrap` en subtítulos y `-webkit-line-clamp: 2` en títulos
   largos, en las 7 hojas de estilos de módulo.
4. **Reordenación de los diálogos de detalle**: en los `<dialog id="*-detail">`
   que muestran texto largo (`movie-detail`, `series-detail`, `game-detail`,
   `book-detail-description` en `index.html:1880`), los datos y controles
   personales (estado, valoración, progreso, fechas, notas, etiquetas, acciones)
   pasan **delante** de la sinopsis/descripción.
5. **Sinopsis colapsable**: la sinopsis/descripción larga se envuelve en
   `<details><summary>Sinopsis</summary>…</details>` (o «Descripción» en
   books), **cerrada por defecto**, accesible y de una sola línea cerrada.
6. **Aviso compacto de biblioteca**: las 4 constantes largas de aviso
   (`DETAIL_CATALOG_HINT`, `DETAIL_NOT_IN_LIBRARY_MESSAGE`) se sustituyen por el aviso compacto
   «No está en tu biblioteca» + botón limpio «Añadir a biblioteca» (mismo
   flujo de alta que ya usa el botón «Añadir» de la tarjeta), con
   `box-sizing: border-box`, `overflow-wrap: break-word` y ancho `100%`.
7. **Navegación unificada**: los 7 botones `#app-nav` / `.app-nav__item`
   (`index.html:66-93`) comparten exactamente los mismos tokens
   (`--bg/--panel/--text/--muted/--accent/--error/--border/--radius` de
   `css/app.css:14-21`), bordes, radios, tipografía y estados `:hover` /
   `.is-active`.
8. **Mobile-first (360–430 px)**: nav horizontal táctil con
   `scroll-snap-type: x mandatory` (D-U01), cuadrículas de 2 columnas
   `repeat(2, minmax(0, 1fr))` con gap compacto, diálogos con
   `max-height: 90dvh` (con fallback `90vh`) y scroll interno, objetivos
   táctiles mínimos de 44×44 px y cero scroll horizontal en toda la app.
9. **Compatibilidad total**: sin cambios en `js/*State.js`, `*Repository.js`,
   `*ApiClient.js`, `js/firebase.js`, `js/config.js`, `firestore.rules` ni
   `firestore.indexes.json`; sin renombrar IDs/clases/`data-*-role` existentes
   (D-U05); toda la batería `node --test --experimental-test-module-mocks
   "tests/**/*.test.mjs"` en verde.
10. **Tests** en `tests/ui/*.test.mjs` (patrón `readFileSync` de
    `tests/games/gamesView.test.mjs`) que verifican los criterios de este delta
    sobre el código fuente.

### 2.2 Fuera de alcance

- Cualquier cambio de modelo de datos, reglas de Firestore, índices o clientes
  de red (los 4 avisos compactos reutilizan el flujo de alta existente).
- Rediseño visual más allá de la unificación: ni temas nuevos, ni cambio de
  paleta, ni tipografías externas.
- Barra de navegación inferior fija (se elige carrusel horizontal con
  `scroll-snap`, D-U01) y cambios en la máquina de estados de `js/app.js`.
- Sinopsis o descripciones nuevas donde hoy no existen (vinyls solo reordena
  si procede; wishlist/experiences no tienen sinopsis, tabla UI-U02).
- Edición de `specs/00-overview.md` o de los deltas previos: este cambio los
  **restringe** sin renumerarlos (§3 de `specs-delta.md`).

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: solo interiores de las 5 plantillas de tarjeta (exterior mínimo), reordenación de los 4 diálogos con sinopsis y envoltura en `<details>`; IDs, clases y `data-*-role` existentes intactos |
| `css/app.css` | MODIFICADO: `.app-nav`/`.app-nav__item` unificados con los tokens existentes, estados `:hover`/`.is-active`, scroll-snap táctil en móvil y reglas comunes anti-desbordamiento |
| `css/{movies,series,games,books,vinyls,wishlist,experiences}.css` | MODIFICADO: geometría común de tarjeta (altura uniforme, `aspect-ratio`, `object-fit: cover`, ellipsis/line-clamp), grid 2 columnas en móvil, diálogos `90dvh`, objetivos 44 px y estilos del aviso compacto (movies/series/games/books) |
| `js/movies/moviesView.js`, `js/series/seriesView.js`, `js/games/gamesView.js`, `js/books/booksView.js` | MODIFICADO: `DETAIL_CATALOG_HINT`/`DETAIL_NOT_IN_LIBRARY_MESSAGE` compactos + botón «Añadir a biblioteca» cableado al flujo de alta existente; cero cambios de lógica de estado |
| `js/wishlist/wishlistView.js` | MODIFICADO: se elimina `wishlist-card-description` del exterior de la tarjeta (la descripción sigue editable en el textarea `#wishlist-item-description` de `#wishlist-item-dialog`, `index.html:2875,2906`) |
| `js/experiences/experiencesView.js` | MODIFICADO: se eliminan `experience-card-notes` y `experience-card-dates` del exterior de la tarjeta (los datos siguen editables en `#experience-dialog`) |
| `js/vinyls/vinylsView.js` | MODIFICADO: solo ajustes de exterior de tarjeta si queda texto largo; `vinyl-detail` no tiene sinopsis (§ UI-U02) |
| `js/*State.js`, `*Repository.js`, `*ApiClient.js`, `js/firebase.js`, `js/config.js` | SIN CAMBIOS |
| `firestore.rules`, `firestore.indexes.json` | SIN CAMBIOS |
| `tests/ui/*.test.mjs` | NUEVOS: suites del delta |
| `tests/**` existentes | SOLO AJUSTE puntual si alguna suite referencia los textos largos eliminados (barrido T-U21; sin tocar código de aplicación) |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED + contratos UI + criterios AC
  (Given-When-Then). `tasks.md`: micro-tareas de 1–2 ficheros con un solo
  escritor por fichero y cadenas explícitas.
- Namespace de este cambio: `REQ-U*`, `UI-U*`, `AC-U*`, `D-U*`, `NFR-U*`,
  `Q-U*`. Sin API/DB/SEC nuevos: no hay cambios de datos ni de red.
- Los requisitos de tarjetas y fichas de los deltas previos (IDs `UI-*` de
  `openspec/changes/{movies,series,games,books,vinyls,wishlist,experiences}/specs-delta.md`)
  quedan restringidos por este delta sin renumerarse ni reescribirse.
- **Idioma**: código, ficheros, identificadores, clases y valores internos en
  inglés (`DETAIL_CATALOG_HINT`, `details`, `scroll-snap-type`, `is-active`…);
  UI visible y documentación en español (`es-ES`); UTF-8 sin BOM, tildes y
  enes correctas (REQ-C3 de `specs/00-overview.md`).

## 5. Criterios de éxito

- `AC-U01`–`AC-U13` verificables (BDD en `specs-delta.md`): tarjetas uniformes
  con truncado en las 7 categorías, exterior sin textos largos, diálogos
  reordenados con sinopsis colapsable cerrada por defecto, aviso compacto con
  botón funcional, nav unificada con tokens compartidos, mobile-first 360–430 px
  (2 columnas, `90dvh`, 44 px, cero scroll horizontal).
- `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde
  (glob, por la incompatibilidad Windows/Node 24 de la forma de directorio).
- Cero diffs en `js/*State.js`, `*Repository.js`, `*ApiClient.js`,
  `js/firebase.js`, `js/config.js`, `firestore.rules` y
  `firestore.indexes.json`; sin dependencias nuevas ni build step.
- Todos los ficheros tocados en UTF-8 sin BOM.

## 6. Riesgos

- **Tests existentes basados en `readFileSync`** que pudieran comprobar los
  textos largos antiguos o el orden actual de los diálogos: mitigado con el
  barrido T-U21 (solo se tocan ficheros de `tests/`, nunca código de
  aplicación) y con D-U05 (no se renombra nada).
- **Cambios en 8 hojas CSS + 1 HTML**: mitigado con tokens ya existentes en
  `css/app.css:14-21` (no se crean paletas nuevas) y una tarea por hoja con
  revisión por `git diff`.
- **Regresión de accesibilidad** al envolver sinopsis en `<details>`:
  `<summary>` es focable y anunciado nativamente; se mantiene
  `aria-labelledby` de cada `<dialog>` intacto.
- **Experiencias**: el destino de las notas tras quitarlas de la tarjeta
  depende de que `#experience-dialog` permita editarlas (Q-U02); si no las
  edita hoy, se documenta en la tarea y se mantiene el campo visible en el
  diálogo de edición existente sin crear diálogos nuevos.
- **`dvh` sin soporte**: se declara `max-height: 90vh` como valor previo y
  `max-height: 90dvh` después (fallback progresivo).
