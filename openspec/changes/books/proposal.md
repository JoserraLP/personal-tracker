# Propuesta — Cambio «books» (Libros)

## 1. Por qué

Los cambios `movies`, `series` y `games` validaron el patrón de categoría
completa (cliente de API modular, repositorio por usuario, estado puro +
vista orquestadora, reglas owner-only sin validaciones restrictivas, índices
compuestos y suites `node --test`). **Libros** es la cuarta categoría funcional
y el primer caso con **catálogo externo sin clave obligatoria**:

- **Catálogo externo** contra **Open Library API** (sin API key, sin cuota de
  clave: búsqueda, exploración por temáticas, ficha y portadas) con
  **Google Books API opcional** como respaldo de enriquecimiento (`GOOGLE_BOOKS_API_KEY`
  ya existe en `js/config.js`; si está vacía, degradación limpia a Open Library +
  alta manual, sin errores).
- **Alta manual** por formulario o por ISBN, siempre operativa y sin red.
- **Seguimiento lector completo**: estados, propiedad, formato, progreso por
  páginas/porcentaje con barra, relecturas, favoritos, valoración y reseña.
- **Notas y citas** en subcolección (`…/books/{bookId}/notes/{noteId}`) por
  capítulo o página, sin inflar el documento del libro.
- **Estanterías propias** (`book_collections`) con multi-asignación.
- Vistas, filtros combinables, 8 claves de orden y estadísticas rápidas sobre el
  shell existente, sin frameworks nuevos ni build step.

## 2. Alcance

### 2.1 Incluido

1. **Cliente modular** `js/books/booksApiClient.js` (único punto de red de la
   categoría, cumple REQ-C1):
   - **Open Library** (siempre disponible, sin clave):
     `search.json` (búsqueda por título/autor/ISBN, exploración por temáticas),
     `works/{id}.json` (ficha), `books/{id}.json` (edición: ISBN, páginas,
     editorial, idioma, saga) y portadas en
     `covers.openlibrary.org/b/id/{cover_i}-L.jpg` / `…/b/isbn/{isbn13}-L.jpg`
     con `?default=false` para que la ausencia de cubierta sea un 404 limpio
     (placeholder CSS, nunca un icono roto).
   - **Google Books** (opcional): `volumes?q=` y `volumes/{id}` solo si
     `GOOGLE_BOOKS_API_KEY` no está vacía; aporta `googleBooksId`,
     `externalRating`, `ratingsCount`, `pageCount` y portada de respaldo. Con
     la clave vacía **no se emite ninguna petición** a `googleapis.com` y no hay
     errores visibles (ALG-B05).
   - **Alta manual** por formulario o por ISBN (lookup contra Open Library con
     fallback a alta limpia).
2. **Dónde vive la clave de Google Books** — única localización,
   `js/config.js`, **ya existente en la línea 47** (justo debajo de
   `TMDB_API_KEY` y `RAWG_API_KEY`):

   ```js
   // js/config.js:47
   export const GOOGLE_BOOKS_API_KEY = "...";
   ```

   T-B02 **no crea la constante ni cambia su valor**: solo verifica su
   presencia y revisa/añade el comentario de origen (Google Cloud Console →
   Credentials, restricción por HTTP referrer) y la degradación si queda vacía.
   La clave no se usa en Firestore, en la UI ni en ningún otro fichero.
3. **Repositorio** `js/books/booksRepository.js` sobre
   `users/{uid}/books/{bookId}`, subcolección
   `users/{uid}/books/{bookId}/notes/{noteId}` y
   `users/{uid}/book_collections/{collectionId}`, con caché de metadatos de
   catálogo en el propio documento (la biblioteca se renderiza sin llamadas
   externas) y normalización defensiva de documentos heredados.
4. **Seguimiento**: estados `to_read|reading|read|abandoned|wishlist`
   (etiquetas UI «Pendiente», «Leyendo», «Leído», «Abandonado», «Lista de
   deseos»), propiedad (`owned`, «Lo tengo»), formato (`format`:
   `physical|ebook|audiobook`), progreso por páginas (`currentPage`,
   `totalPages`, `progressPercent` con barra), transición a `read`
   idempotente (`currentPage = totalPages` + `finishedAt`), `rereadCount`,
   `isFavorite`, fechas (`startedAt`, `finishedAt`), `userRating` 0–10 con
   medios puntos, `userReview`, `tags` y `hasSpoilers`.
5. **Notas y citas**: subcolección con `pageNumber` (`number | null`),
   `chapter`, `quote`, `comment`, `isFavorite` y `createdAt`; formulario rápido
   dentro de la ficha y filtro «Todas» / «Citas favoritas».
6. **Estanterías** propias (`name`, `description`, `createdAt`, `updatedAt`)
   con multi-asignación (`collectionIds: string[]`) y filtrado de la biblioteca
   por estantería.
7. **Vistas**: pestañas «Explorar catálogo», «Mi Biblioteca» y «Mis
   Estanterías» (entrada `#nav-books` en `index.html` + `js/app.js`, patrón
   exclusivo de `movies`, `series` y `games`), búsqueda instantánea (título,
   autor, saga o ISBN), filtros combinables (estado con `all`/`favorites`,
   formato, propiedad, género, estantería), 8 claves de orden y barra de
   estadísticas rápidas (leídos, en lectura, en propiedad, páginas leídas
   acumuladas, mi nota media vs nota media externa).
8. **Estado y lógica** `js/books/booksState.js` (funciones puras de filtro,
   orden, estadísticas, progreso, transiciones, etiquetas, normalización y
   deduplicado) y **vista** `js/books/booksView.js`.
9. **Seguridad e índices**: `match /books/{itemId}` (existente) se sustituye
   por `match /books/{document=**}` (cubre `books/{bookId}/notes/{noteId}`) +
   `match /book_collections/{collectionId}`, ambos owner-only **sin**
   funciones `isValid*()`, más los 6 índices compuestos de DB-B05.
10. **Tests automatizados** en `tests/books/*.test.mjs` con `node --test`
    (patrón de `tests/games/`, con `mock.module`).
11. **Modularidad**: `js/books/{booksApiClient,booksRepository,booksState,booksView}.js`
    y `css/books.css` sin frameworks pesados, UTF-8 sin BOM.

### 2.2 Fuera de alcance

- Paginación del catálogo (solo página 1 de cada lista; sin «Cargar más»).
- Préstamo/cesión de libros, ISBN-Barcode scanner de cámara y campos
  bibliográficos exótivos (ediciones, ISBN distintos por edición).
- Tests de vista (`booksView`) y de performance automatizados (Q-B03).
- Descarga offline de portadas, subrayados sincronizados y recomendaciones.
- Otras categorías (anime) y edición de `specs/00-overview.md`: los deltas
  MODIFIED se aplican solo al aprobar/implementar el cambio.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: entrada «Libros» en `#app-nav`, esqueleto de `#books-section` con IDs estables, `<dialog id="book-detail">` y `<link>` a `css/books.css` |
| `js/app.js` | MODIFICADO: alternar la sección Libros de forma excluyente con Películas/Series/Videojuegos y ocultar/mostrar `#app-empty` |
| `js/config.js` | SIN CAMBIOS DE LÓGICA (verificación y comentario): `GOOGLE_BOOKS_API_KEY` **ya existe en la línea 47** (D-B01); T-B02 solo verifica su presencia y revisa/añade el comentario de origen y de restricción por HTTP referrer; `TMDB_API_KEY`, `RAWG_API_KEY`, `STEAM_PROXY_URL`, `IGDB_PROXY_URL`, `firebaseConfig` y `APP_VERSION` intactos |
| `firestore.rules` | EXTENDIDO: `match /books/{itemId}` → `match /books/{document=**}` (cubre `notes`) + `match /book_collections/{collectionId}`, owner-only sin `isValid*()` |
| `firestore.indexes.json` | EXTENDIDO: 6 índices compuestos de `books` (DB-B05) |
| `js/firebase.js` | SIN CAMBIOS (ya reexporta `collection`, `doc`, `setDoc`, `getDocs`, `query`, `where`, `orderBy`, `updateDoc`, `deleteDoc`, `arrayUnion`, `arrayRemove`, `writeBatch`, `Timestamp`, …) |
| `js/books/*` | NUEVOS: `booksApiClient.js`, `booksRepository.js`, `booksState.js`, `booksView.js` |
| `css/books.css` | NUEVO: estilos de la sección |
| `tests/books/*` | NUEVOS: `helpers.mjs`, `repository-helpers.mjs` y suites (`node --test`) |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED/MODIFIED/REMOVED + contratos
  TypeScript/OpenAPI + criterios AC (Given-When-Then).
- `tasks.md`: micro-tareas de 1–2 ficheros, propiedad disjoint (un solo
  escritor por fichero), dependencias explícitas; incluye micro-tareas de
  tests en `tests/books/*.test.mjs` y la auditoría final `code-reviewer`.
- Namespace de este cambio: `REQ-B*`, `API-B*`, `DB-B*`, `SEC-B*`, `UI-B*`,
  `ALG-B*`, `AC-B*`, `NFR-B*`, `D-B*`, `Q-B*`. Los requisitos MODIFIED
  conservan su ID base (`REQ-D2`, `REQ-D3`, `REQ-F2`).
- **Idioma**: código, ficheros, identificadores, campos y valores internos en
  inglés (`to_read`, `owned`, `currentPage`, `isbn13`, `openLibraryKey`,
  `seriesIndex`…); UI visible y documentación explicativa en español
  (`es-ES`); UTF-8 sin BOM y tildes/enes correctas.

## 5. Criterios de éxito

- `AC-B01`–`AC-B42` verificables (BDD en `specs-delta.md`): catálogo Open
  Library con metadatos completos, Google Books opcional sin errores, alta
  manual sin red, deduplicado sin duplicados, estados/progreso/propiedad
  correctos e idempotentes, notas y estanterías funcionales, filtros/orden/
  estadísticas correctos y reglas que deniegan accesos ajeno sin bloquear
  campos opcionales ni nulos.
- `node --experimental-test-module-mocks --test "tests/books/*.test.mjs"` en
  verde (glob, por la incompatibilidad Windows/Node 24 de la forma de directorio).
- Cero imports rotos ni errores de consola; sin dependencias nuevas.

## 6. Riesgos

- **Cobertura de metadatos de Open Library** (sin clave, campos opcionales:
  `ratings_average`, `series`, `number_of_pages` ausentes en muchas obras):
  mitigada con defensa total en el adaptador (`null` + placeholder) y con
  Google Books como respaldo opcional de `externalRating`/`pageCount`
  (D-B02, Q-B01).
- **Portadas ausentes o en blanco** de `covers.openlibrary.org`: se piden con
  `?default=false` (404 limpio ⇒ placeholder CSS) y fallback a ISBN (D-B06).
- **Documentos heredados** de la colección `books` (creados por versiones previas
  sin `status`, `genreIds`, `collectionIds`…): normalización en lectura +
  backfill en la primera escritura, sin migración forzada (D-B11, REQ-B17).
- **Clave expuesta en cliente**: aceptada por diseño (igual que TMDB y RAWG);
  la protección real son las reglas de Firestore.
- **Publicación manual** de reglas e índices (convención existente): queda
  anotada en REQ-F2 MODIFIED; un olvido = permisos denegados en producción.
- **Notas huérfanas** al borrar un libro: el borrado en cascada va en el mismo
  `writeBatch` (≤400 por lote, DB-B04/ALG-B09).
