# Propuesta — Cambio «vinyls» (Vinilos)

## 1. Por qué

Los cambios `movies`, `series`, `games` y `books` validaron el patrón de
categoría completa (cliente de API modular, repositorio por usuario, estado
puro + vista orquestadora, reglas owner-only sin validaciones restrictivas,
índices compuestos y suites `node --test`). **Vinilos** es la quinta
categoría funcional y el primer caso de **dominio de coleccionista con
inventario económico**:

- **Catálogo musical doble**: **Discogs API** como fuente primaria con
  `DISCOGS_TOKEN` **opcional** en `js/config.js` (nueva constante; si está
  vacía, degradación limpia a MusicBrainz sin emitir ni una petición a
  `api.discogs.com`), **MusicBrainz API** (`ws/2/release`) como respaldo
  automático y **Cover Art Archive** (`coverartarchive.org/release/{mbid}/front-500`)
  para portadas. Siempre operativa con alta manual.
- **Alta manual y edición completa** por formulario, con previsualización de
  portada en vivo, soporte opcional de archivo de imagen convertido a Data
  URL ligero y editor de canciones (añadir/eliminar o pegar listado por
  líneas).
- **Tracklist completo importado** (`tracklist`: `{ position, title, duration }[]`)
  en la ficha, con pistas marcables como favoritas (`isFavoriteTrack`).
- **Inventario económico del coleccionista**: estados de posesión, fecha de
  adquisición, precio pagado, valor estimado, moneda y estado físico según el
  estándar Goldmine (`conditionMedia`/`conditionSleeve`), más una barra de
  estadísticas con inversión total y precio medio en euros.
- **Notas de escucha, prensaje y origen** en subcolección
  (`…/vinyls/{vinylId}/notes/{noteId}`) sin inflar el documento del vinilo.
- **Estanterías propias** (`vinyl_collections`) con multi-asignación.
- Vistas, buscador instantáneo, filtros combinables, 7 claves de orden y
  estadísticas sobre el shell existente, sin frameworks nuevos ni build step.

## 2. Alcance

### 2.1 Incluido

1. **Cliente modular** `js/vinyls/vinylsApiClient.js` (único punto de red de
   la categoría, cumple REQ-C1):
   - **Discogs** (solo si `DISCOGS_TOKEN` no está vacía):
     `GET /database/search?type=release` (búsqueda por `q`, `catno` o
     `barcode` según ALG-V03) y `GET /releases/{id}` (ficha completa con
     `tracklist`, `labels`, `formats`, `images`, `barcode`, `country`),
     cabecera `Authorization: Discogs token=…`.
   - **MusicBrainz** (siempre disponible, sin clave): `ws/2/release?query=…`
     y `ws/2/release/{mbid}?inc=recordings+artist-credits+labels+media`,
     con cola que serializa las peticiones a ≥1000 ms (política 1 req/s).
   - **Cover Art Archive**: portada para resultados MusicBrainz vía
     `coverartarchive.org/release/{mbid}/front-500` (404 limpio ⇒
     placeholder CSS, nunca un icono roto).
   - **Respaldo automático**: un fallo de Discogs (`NETWORK`, `HTTP_401`,
     `HTTP_429`, `PARSE`) se traga y se consulta MusicBrainz; si MusicBrainz
     también falla, aviso en español y el alta manual sigue operativa.
   - **Alta manual** por formulario, siempre operativa y sin red.
2. **Dónde vive la clave de Discogs** — única localización, `js/config.js`.
   A diferencia de `GOOGLE_BOOKS_API_KEY` (que ya existía en `books`),
   `DISCOGS_TOKEN` **no existe aún**: T-V02 **crea** la constante con valor
   por defecto `""` y documenta el origen (Discogs → Settings → Developer →
   Personal access tokens) y la degradación si queda vacía. La clave no se
   usa en Firestore, en la UI ni en ningún otro fichero.
3. **Repositorio** `js/vinyls/vinylsRepository.js` sobre
   `users/{uid}/vinyls/{vinylId}`, subcolección
   `users/{uid}/vinyls/{vinylId}/notes/{noteId}` y
   `users/{uid}/vinyl_collections/{collectionId}`, con metadatos de catálogo
   cacheados en el propio documento (la biblioteca se renderiza sin llamadas
   externas) y normalización defensiva con backfill en la primera escritura.
4. **Colección e inventario**: estados `owned|wishlist|ordered|sold` (etiquetas
   UI «En colección», «Lista de deseos», «Pedido / En camino», «Vendido»),
   `releaseYear` (`number | null`), `acquiredAt` (`YYYY-MM-DD | null`, hoy por
   defecto al pasar a `owned` si estaba vacío), `purchasePrice` (`number | null`,
   decimal ≥0), `currency` (defecto `"EUR"`), `estimatedValue`, estado físico
   Goldmine `conditionMedia`/`conditionSleeve` (`M|NM|VG+|VG|G+|G|F|P|""`),
   `label`, `catalogNumber`, `barcode`, `rpm`, `vinylFormat`
   (`LP|2xLP|12"|7"|EP`), `coverUrl`, `country` y enlaces `catalogUrl`.
5. **Tracklist embebido** (`tracklist: { position, title, duration, isFavoriteTrack }[]`)
   visible en la ficha, con marca de pista favorita y edición manual.
6. **Favoritos, valoración y reseña**: interruptor `isFavorite`, `userRating`
   (0–10 con medios puntos), `userReview` y `tags: string[]`.
7. **Notas**: subcolección con `category`
   (`pressing|purchase|listening` → «Sonido / Prensaje», «Compra / Origen»,
   «Escucha / General»), `trackRef` opcional (ej. `"A2"`), `content`,
   `isPinned` y `createdAt`; bloque «Notas del Vinilo» dentro de la ficha.
8. **Estanterías** propias (`name`, `description`, `createdAt`, `updatedAt`)
   con multi-asignación (`collectionIds: string[]`) y filtrado de la
   biblioteca por estantería.
9. **Vistas**: pestañas «Explorar catálogo», «Mi Colección» y «Mis
   Estanterías» (entrada `#nav-vinyls` en `index.html` + `js/app.js`, patrón
   exclusivo de `movies`, `series`, `games` y `books`), buscador instantáneo
   (artista, título, sello, nº de catálogo, código de barras o canción del
   tracklist), filtros combinables (estado con `all`/`favorites`, formato,
   década 1960s–2020s, estantería), 7 claves de orden y barra de
   estadísticas (totales `owned`/`wishlist`, inversión total y precio medio
   en euros, disco más caro, total de canciones y nota media).
10. **Estado y lógica** `js/vinyls/vinylsState.js` (funciones puras de
    filtro, orden, estadísticas, parses, etiquetas, normalización y
    deduplicado) y **vista** `js/vinyls/vinylsView.js`.
11. **Seguridad e índices**: como `firestore.rules` **no contiene ningún
    `match /vinyls/*` previo** (verificado), se **añaden**
    `match /vinyls/{document=**}` (cubre `vinyls/{vinylId}/notes/{noteId}`)
    + `match /vinyl_collections/{collectionId}`, ambos owner-only **sin**
    funciones `isValid*()`, más los 4 índices compuestos de DB-V05
    (`collectionGroup: "vinyls"`).
12. **Tests automatizados** en `tests/vinyls/*.test.mjs` con `node --test`
    (patrón de `tests/books/`, con `mock.module`).
13. **Modularidad**: `js/vinyls/{vinylsApiClient,vinylsRepository,vinylsState,vinylsView}.js`
    y `css/vinyls.css` sin frameworks pesados, UTF-8 sin BOM.

### 2.2 Fuera de alcance

- Paginación del catálogo (solo página 1 de cada lista; sin «Cargar más»).
- Conversión multi-moneda (los precios se almacenan con su `currency` y las
  estadísticas se formatean en EUR; ver Q-V02), escáner de código de barras
  con cámara, importación masiva de la colección de Discogs y
  sincronización bidireccional con Discogs/MusicBrainz.
- Valoraciones externas de Discogs (`externalRating`), recomendaciones,
  descarga offline de portadas y streaming de audio.
- Tests de vista (`vinylsView`) completos y tests de performance
  automatizados más allá del benchmark de estado (Q-V04).
- Edición de `specs/00-overview.md`: los deltas MODIFIED se aplican solo al
  aprobar/implementar el cambio.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: entrada «Vinilos» en `#app-nav`, esqueleto de `#vinyls-section` con IDs estables, `<dialog id="vinyl-detail">`, `<dialog id="vinyl-edit">` y `<link>` a `css/vinyls.css` |
| `js/app.js` | MODIFICADO: alternar la sección Vinilos de forma excluyente con Películas/Series/Videojuegos/Libros y ocultar/mostrar `#app-empty` |
| `js/config.js` | MODIFICADO (nueva constante): `DISCOGS_TOKEN = ""` con comentario de origen y degradación; `TMDB_API_KEY`, `RAWG_API_KEY`, `GOOGLE_BOOKS_API_KEY`, `STEAM_PROXY_URL`, `IGDB_PROXY_URL`, `firebaseConfig` y `APP_VERSION` intactos |
| `firestore.rules` | EXTENDIDO: **no existe** `match /vinyls/{itemId}` previo; se añaden `match /vinyls/{document=**}` y `match /vinyl_collections/{collectionId}`, owner-only sin `isValid*()` |
| `firestore.indexes.json` | EXTENDIDO: 4 índices compuestos de `vinyls` (DB-V05) |
| `js/firebase.js` | SIN CAMBIOS (ya reexporta `collection`, `doc`, `setDoc`, `getDocs`, `query`, `where`, `orderBy`, `updateDoc`, `deleteDoc`, `arrayUnion`, `arrayRemove`, `writeBatch`, `serverTimestamp`, `Timestamp`, …) |
| `js/vinyls/*` | NUEVOS: `vinylsApiClient.js`, `vinylsRepository.js`, `vinylsState.js`, `vinylsView.js` |
| `css/vinyls.css` | NUEVO: estilos de la sección |
| `tests/vinyls/*` | NUEVOS: `helpers.mjs`, `repository-helpers.mjs` y suites (`node --test`) |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED/MODIFIED/REMOVED + contratos
  TypeScript/OpenAPI + criterios AC (Given-When-Then).
- `tasks.md`: micro-tareas de 1–2 ficheros, propiedad disjoint (un solo
  escritor por fichero), dependencias explícitas; incluye micro-tareas de
  tests en `tests/vinyls/*.test.mjs` y la auditoría final `code-reviewer`.
- Namespace de este cambio: `REQ-V*`, `API-V*`, `DB-V*`, `SEC-V*`, `UI-V*`,
  `ALG-V*`, `AC-V*`, `NFR-V*`, `D-V*`, `Q-V*`. Los requisitos MODIFIED
  conservan su ID base (`REQ-D2`, `REQ-D3`, `REQ-F2`).
- **Idioma**: código, ficheros, identificadores, campos y valores internos en
  inglés (`owned`, `wishlist`, `purchasePrice`, `conditionMedia`,
  `discogsReleaseId`, `pressing`…); UI visible y documentación explicativa en
  español (`es-ES`); UTF-8 sin BOM y tildes/enes correctas.

## 5. Criterios de éxito

- `AC-V01`–`AC-V42` verificables (BDD en `specs-delta.md`): catálogo Discogs
  con token opcional y degradación limpia a MusicBrainz, tracklist y portada
  importados, alta manual sin red, deduplicado sin duplicados,
  estados/inventario económico correctos, notas y estanterías funcionales,
  filtros/orden/estadísticas correctos y reglas que deniegan accesos ajeno
  sin bloquear campos opcionales ni nulos.
- `node --experimental-test-module-mocks --test "tests/vinyls/*.test.mjs"` en
  verde (glob, por la incompatibilidad Windows/Node 24 de la forma de
  directorio).
- Cero imports rotos ni errores de consola; sin dependencias nuevas.

## 6. Riesgos

- **Cuota y CORS de Discogs** (rate limit por token) y **política 1 req/s de
  MusicBrainz**: mitigados con debounce 300 ms, caché de sesión ≤50, cola
  serializada en MusicBrainz y fallback silencioso; el punto único de red a
  tocar es `vinylsApiClient.js` (Q-V03).
- **Token expuesto en cliente**: aceptado por diseño (igual que TMDB, RAWG y
  Google Books); la protección real son las reglas de Firestore. Con el token
  vacío no se emite ninguna petición a Discogs.
- **Portadas ausentes**: Discogs devuelve imágenes omitibles y Cover Art
  Archive devuelve 404 si no hay portada ⇒ `coverUrl: null` + placeholder CSS
  con `onerror`, nunca un icono roto (AC-V06).
- **Heurística de enrutado de búsqueda** (código de barras/nº de catálogo):
  falsos positivos posibles con títulos que empiezan por letras y siguen
  dígitos; mitigado con búsqueda libre `q` siempre disponible (Q-V01).
- **Tamaño de las portadas embebidas** como Data URL: límite de documento de
  Firestore de 1 MB ⇒ redimensionado a 500×500 JPEG y guardia ≤900 KB
  (D-V15, ALG-V13).
- **Documentos con campos nulos** (`acquiredAt`, `purchasePrice`,
  `releaseYear`): normalización en lectura + backfill en la primera
  escritura, sin migración forzada y sin `NaN` en estadísticas (REQ-V19).
- **Publicación manual** de reglas e índices (convención existente): queda
  anotada en REQ-F2 MODIFIED; un olvido = permisos denegados en producción.
- **Notas huérfanas** al borrar un vinilo: el borrado en cascada va en el
  mismo `writeBatch` (≤400 por lote, DB-V04/ALG-V09).
