# Propuesta — Cambio «wishlist» (Lista de Deseos)

## 1. Por qué

Los cambios `movies`, `series`, `games`, `books` y `vinyls` cubren las cinco
categorías de biblioteca, pero ninguna responde a la pregunta «¿qué quiero
comprar todavía?». Los vinilos ya tienen un estado `ownershipStatus:"wishlist"`
y juegos/libros el flag `owned:false`, pero esas listas están dispersas, sin
precio objetivo, sin categorías propias y sin forma de imprimir la lista para
llevarla a la tienda. La colección legacy `wishlist` de `firestore.rules`
(compras genéricas con precio, descripción y URL) quedó fuera del shell actual
y no tiene UI.

**Lista de Deseos** es la primera categoría de *seguimiento* (no de biblioteca)
del shell: agrega pendientes a mano o desde los tres catálogos ya integrados
(Discogs/MusicBrainz, RAWG, Open Library/Google Books), los organiza en
categorías dinámicas, calcula el coste pendiente y, al marcar un pendiente como
comprado, **promociona** el objeto real en la biblioteca correspondiente (vinilos
a `ownershipStatus:"owned"` con `acquiredAt`/`purchasePrice`/`coverUrl`; juegos y
libros a `owned:true` con `status:"backlog"`/`"to_read"` y `coverUrl`), sin
duplicados y sin segundas escrituras (idempotente).

## 2. Alcance

### 2.1 Incluido

1. **Categorías dinámicas** (`users/{uid}/wishlist_categories/{categoryId}`) con
   seed inicial idempotente de 10 categorías de sistema con IDs exactos en
   inglés (`cat_clothing`, `cat_motorcycle`, `cat_travel`, `cat_tech`,
   `cat_home`, `cat_other`, `cat_multimedia`, `cat_vinyls`, `cat_games`,
   `cat_books`) y nombres visibles en español; alta de categorías nuevas desde
   la web validando el slug inglés `^cat_[a-z0-9_]+$` (D-W02: el legado
   `cat_juegos` se renombra a `cat_games` migrando las referencias de los
   ítems).
2. **CRUD de `wishlist_items`** (`users/{uid}/wishlist_items/{itemId}`):
   título, descripción, URL, `coverUrl`, precio objetivo (`price`,
   `currency:"EUR"`), prioridad (`low|normal|high`), `categoryId`, `status`
   (`pending|purchased`), `sourceLibrary`/`sourceId`, `purchasedAt`.
3. **Buscador integrado** con dos modos: búsqueda instantánea sobre los
   pendientes propios (cliente, sin tildes) y búsqueda en catálogos reutilizando
   **las exportaciones existentes** `searchVinyls` (`js/vinyls/vinylsApiClient.js`),
   `searchGames`/`searchRawgGames` (`js/games/gamesApiClient.js`) y `searchBooks`
   (`js/books/booksApiClient.js`); sin red nueva (D-W04) y con alta prellenada
   (título, portada, `catalogUrl`) desde cualquier resultado.
4. **Importación inversa de pendientes** desde las 3 bibliotecas: vinilos con
   `ownershipStatus=="wishlist"`, juegos con `owned:false` y libros con
   `owned:false` se convierten en pendientes vinculados
   (`sourceLibrary`+`sourceId`), deduplicados y idempotentes (ALG-W02).
5. **Promoción idempotente** al marcar como comprado (ALG-W03): `updateDoc`
   directo sobre el objeto real con **exactamente** los campos decididos —
   vinilos: `ownershipStatus:"owned"`, `acquiredAt` (solo si no lo tiene),
   `purchasePrice` (solo si el pendiente tiene precio), `coverUrl`; juegos:
   `owned:true`, `status:"backlog"`, `coverUrl`; libros: `owned:true`,
   `status:"to_read"`, `coverUrl`. Pendiente sin biblioteca de origen ⇒ solo se
   marca `status:"purchased"` + `purchasedAt`.
6. **Filtros combinables y orden**: estado (`all|pending|purchased`), categoría,
   prioridad, búsqueda; 4 claves de orden (`addedAt`, `price`, `priority`,
   `title`), orden siempre en cliente.
7. **Barra de resumen económico**: nº de pendientes, coste pendiente, nº de
   comprados y coste total, formateados con `Intl.NumberFormat("es-ES", …, EUR)`.
8. **Presets de impresión nativa**: botón que llama `window.print()` y bloque
   `@media print` en `css/wishlist.css` (oculta nav/topbar/controles, listado en
   columnas con fecha de generación).
9. **Seguridad**: se **añaden** `match /wishlist_items/{itemId}` y
   `match /wishlist_categories/{categoryId}` dentro del match de usuario
   (`users/{userId}`) con la helper existente
   `allow read, write: if isAllowedUser() && isOwner(userId);` **sin** funciones
   `isValid*()`; el legado `match /wishlist/{itemId}` queda intacto.
10. **Shell**: entrada `#nav-wishlist` «Lista de deseos» en `#app-nav` +
    `#wishlist-section` en `#app-main` (patrón de las 5 categorías previas).
11. **Estado y lógica** `js/wishlist/wishlistState.js` (funciones puras:
    normalización, filtros, orden, estadísticas, snapshot de impresión) y
    **vista** `js/wishlist/wishlistView.js`.
12. **Tests automatizados** en `tests/wishlist/*.test.mjs` con
    `node --test --experimental-test-module-mocks` (patrón de `tests/vinyls/`,
    con `mock.module`).
13. **Modularidad**: `js/wishlist/{wishlistRepository,wishlistState,wishlistSearch,wishlistView}.js`
    y `css/wishlist.css`, sin frameworks nuevos ni build step, UTF-8 sin BOM.

### 2.2 Fuera de alcance

- Multi-moneda y conversión de divisas (moneda única `EUR` con `currency`
  almacenable; D-W05).
- Alertas de bajada de precio, seguimiento de URLs (scraping) y screenshots de
  productos.
- Estanterías/colecciones dentro de la lista de deseos y notas en subcolección
  (los ítems son documentos planos).
- Deseos compartidos entre usuarios o listas públicas.
- Lectura o migración de la colección legacy `wishlist` (queda intacta y sin
  leer; D-W01).
- Edición de `specs/00-overview.md`: los deltas MODIFIED se aplican solo al
  aprobar/implementar el cambio.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: botón `#nav-wishlist` «Lista de deseos» en `#app-nav`, esqueleto de `#wishlist-section` con IDs estables, `<dialog id="wishlist-item-dialog">`, `<dialog id="wishlist-category-dialog">` y `<link>` a `css/wishlist.css` |
| `js/app.js` | MODIFICADO: alternar la sección Lista de Deseos de forma excluyente con las 5 categorías previas y ocultar/mostrar `#app-empty` |
| `firestore.rules` | EXTENDIDO: se añaden `match /wishlist_items/{itemId}` y `match /wishlist_categories/{categoryId}` bajo `users/{userId}`, owner-only sin `isValid*()`; el legado `match /wishlist/{itemId}` y todos los matches previos quedan intactos |
| `firestore.indexes.json` | EXTENDIDO: 4 índices compuestos de DB-W02 con `collectionGroup:"wishlist_items"`; cubren estado/categoría + orden (`addedAt`, `price`, `priority`). Los filtros de prioridad y la búsqueda por texto se aplican siempre en cliente (ALG-W05), y `priority` solo viaja al servidor como `orderBy` junto a la igualdad de categoría (índice 4) |
| `js/vinyls/*`, `js/games/*`, `js/books/*` | SIN CAMBIOS: solo se reutilizan sus exportaciones existentes (`searchVinyls`, `searchGames`, `searchRawgGames`, `searchBooks`) vía imports ESM |
| `js/firebase.js`, `js/config.js` | SIN CAMBIOS (no hay claves nuevas ni helpers nuevos: la lista no llama a ninguna API propia) |
| `js/wishlist/*` | NUEVOS: `wishlistRepository.js`, `wishlistState.js`, `wishlistSearch.js`, `wishlistView.js` |
| `css/wishlist.css` | NUEVO: estilos de la sección + bloque `@media print` |
| `tests/wishlist/*` | NUEVOS: `helpers.mjs` y suites (`node --test`) |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED/MODIFIED/REMOVED + contratos
  TypeScript/OpenAPI + criterios AC (Given-When-Then).
- `tasks.md`: micro-tareas de 1–2 ficheros, un solo escritor por fichero
  (cadenas explícitas para `wishlistState.js`, `wishlistRepository.js` y
  `wishlistView.js`), dependencias explícitas, suites en
  `tests/wishlist/*.test.mjs` y auditoría final `code-reviewer`.
- Namespace de este cambio: `REQ-W*`, `API-W*`, `DB-W*`, `SEC-W*`, `UI-W*`,
  `ALG-W*`, `AC-W*`, `D-W*`, `NFR-W*`, `Q-W*`. Los requisitos MODIFIED conservan
  su ID base (`REQ-D2`, `REQ-D3`, `REQ-F2`).
- **Idioma**: código, ficheros, identificadores, campos, valores internos y
  slugs de categoría en inglés (`wishlist_items`, `purchased`,
  `cat_clothing`, `backlog`, `to_read`…); UI visible y documentación en
  español (`es-ES`); UTF-8 sin BOM, tildes y enes correctas.

## 5. Criterios de éxito

- `AC-W01`–`AC-W15` verificables (BDD en `specs-delta.md`): seed de categorías
  con IDs exactos y nombres en español, alta con slug inglés validado, rename
  `cat_juegos` → `cat_games` sin perder ítems, CRUD completo, buscador en dos
  modos con degradación limpia, importación inversa idempotente, promoción
  correcta en las 3 bibliotecas y no-op en la segunda llamada, filtros/orden/
  resumen en euros, impresión nativa y reglas owner-only sin bloquear `null`.
- `node --test --experimental-test-module-mocks "tests/wishlist/*.test.mjs"`
  en verde (glob, por la incompatibilidad Windows/Node 24 de la forma de
  directorio).
- Cero imports rotos ni errores de consola; sin dependencias nuevas; los
  ficheros de las 3 bibliotecas sin un solo byte modificado.

## 6. Riesgos

- **Promoción toca documentos de otras colecciones** (`vinyls`, `games`,
  `books`): mitigado con lectura previa del objeto, escritura de solo los campos
  decididos + `updatedAt` y comprobación de idempotencia (ALG-W03); nunca se
  crean objetos nuevos en las bibliotecas, solo se ajustan los existentes.
- **Firmas de los clientes de catálogo**: las tres exportaciones reutilizadas
  están verificadas en el repo (Q-W01); `wishlistSearch.js` no añade red, solo
  agrega resultados con `Promise.allSettled`.
- **Fallo de una biblioteca durante la búsqueda** (cuota, token vacío):
  `allSettled` degrada a las demás sin romper la vista (AC-W06).
- **Límite de 1 MB por documento**: no aplica (portadas por URL, nunca Data
  URL).
- **Publicación manual de reglas e índices** (convención existente): queda
  anotada en REQ-F2 MODIFIED; un olvido = permisos denegados en producción.
- **Colección legacy `wishlist`**: sigue existiendo con sus reglas; no se lee ni
  se escribe desde la nueva UI, y ningún match previo se modifica (D-W01).
