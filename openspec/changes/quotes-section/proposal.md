# Proposal: Sección Frases (`quotes`)

## Why

La aplicación de seguimiento personal (películas, series, libros, personas y música) no dispone de un lugar donde el usuario pueda guardar **frases y citas** que le hayan impactado, junto con su origen (obra/persona), su contexto (capítulo, episodio, página) y una **reflexión personal** opcional. La sección `quotes` cierra ese hueco sin tocar los módulos existentes: es una sección nueva, autocontenida y dueña de su propia colección Firestore.

## What Changes

### Alcance funcional

- Nueva sección **Frases**: CRUD completo de citas personales (`users/{uid}/quotes/{quoteId}`) con filtros rápidos, buscador, favoritas y modal de detalle.
- Los **filtros rápidos de origen** incluyen también la opción `Música` (`music`), resuelta como decisión de alcance: `Todos`, `Películas`, `Series`, `Libros`, `Personas`, `Música`, `Otros` (+ `Favoritas`), cubriendo los 6 valores del enum `sourceType`.

### Colección de datos

- Firestore: `users/{uid}/quotes/{quoteId}` con 9 campos (`text`, `author`, `sourceType`, `sourceTitle`, `sourceDetail`, `reflection`, `favorite`, `createdAt`, `updatedAt`; `id` es el identificador del documento, no un campo almacenado). Regla `owner-only` estricta (`isOwner(userId) && isAllowedUser()` + `hasOnly`, tipos y longitudes máximas).

### Código y estructura

| Elemento | Ruta | Nota |
| --- | --- | --- |
| Estado de la sección | `js/quotes/quotesState.js` | estado en memoria (lista, filtros, búsqueda, modal) |
| Acceso a datos | `js/quotes/quotesRepository.js` | CRUD Firestore, único punto de acceso a la colección |
| Vista | `js/quotes/quotesView.js` | render, eventos, formulario y modal de detalle |
| Estilos | `css/quotes.css` | cuadrícula uniforme de tarjetas + modal |
| Navegación | `index.html` | botón `#nav-quotes` (`.app-nav__item`) |
| Registro lazy | `js/app.js` | `loadQuotesView()`, `mountSection`/`unmountSection`, `setActiveSection`, `resetSections` |
| Seguridad | `firestore.rules` | reglas de la colección `quotes` |
| Tests | `tests/quotes/*.test.mjs` | batería de tests de la sección |
| Tests UI | `tests/ui/cards-uniformity.test.mjs` | solo verificación (sin cambios previstos, decisión `D-Q08`) |

### Integración con la arquitectura existente

- La sección se registra **lazy** en `js/app.js` siguiendo el patrón de las secciones ya existentes: carga diferida de `quotesView.js` vía `loadQuotesView()`, ciclo de vida con `mountSection`/`unmountSection`, selección mediante `setActiveSection` y limpieza en `resetSections`.
- `firestore.rules` obtiene una regla dedicada `match /quotes/{quoteId}` anidada en el bloque `match /users/{userId}` (resuelta: `users/{userId}/quotes/{quoteId}`) con validación estricta de campos, sin relajar ninguna regla vigente.

## Capabilities

### Delta: `quotes-section`

- `REQ-Q*`: requisitos funcionales de la sección (crear, editar, borrar, listar, filtrar, buscar, favoritar).
- `DB-Q*`: modelo de datos y esquema del documento de cita.
- `SEC-Q*`: reglas de seguridad Firestore (owner-only, validación estricta).
- `UI-Q*`: requisitos de interfaz (tarjetas, modal, formulario, filtros, accesibilidad táctil).
- `ALG-Q*`: ordenación, filtrado y búsqueda en cliente.
- `AC-D2-Q*`, `AC-D3-Q*`, `AC-F2-Q*`, `AC-Q05-*`, `AC-DBQ01-*`, `AC-SECQ*-*`, `AC-ALG*-*`, `AC-UIQ*-*`, `AC-REQQ02-*`, `AC-REQQ03-*`, `AC-REQQ04-*`, `AC-REQQ07-*`, `AC-REQQ10-*`, `AC-NFRQ*-*`: criterios de aceptación BDD (Given-When-Then) verificables.
- `D-Q*`: decisiones de diseño explícitas (truncado de tarjetas, reflexión en `<details>`, `sourceDetail` opcional).
- `NFR-Q*`: requisitos no funcionales (rendimiento, i18n es-ES, sin dependencias).
- `Q-Q*`: preguntas abiertas / pendientes de confirmación (ninguna bloqueante).
- `MODIFIED REQ-D2` (navegación: 8º botón `#nav-quotes` con `aria-controls="quotes-section"`; sustituye el `AC-D2` «navegación vacía»), `MODIFIED REQ-D3` (`#quotes-section` hermana de las 7 secciones en `#app-main`, con `#app-empty` intacto) y `MODIFIED REQ-F2` (infraestructura intacta salvo el bloque aditivo `quotes` en `firestore.rules`).

## Impact

- **Sin breaking changes**: no se modifican colecciones existentes ni reglas vigentes; solo se añaden rutas nuevas.
- `index.html`: botón `#nav-quotes`, sección `#quotes-section` (heading + 3 estados vacíos), 3 `<dialog>` estáticos (`#quotes-detail`, `#quotes-form`, `#quotes-confirm`) y `<link>` de `css/quotes.css`; `js/app.js`: +1 registro de sección. Ambos cambios aditivos.
- Nuevos ficheros aislados en `js/quotes/`, `css/quotes.css`, `tests/quotes/`; ninguna dependencia nueva de terceros.
- Suite completa debe seguir en verde: `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`.
