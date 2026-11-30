# Propuesta — Cambio «games» (Videojuegos)

## 1. Por qué

Los cambios `movies` y `series` validaron el patrón de categoría completa
(cliente de API modular, repositorio por usuario, estado puro + vista
orquestadora, reglas owner-only sin validaciones restrictivas e índices
compuestos). **Videojuegos** es la tercera categoría funcional y el primer caso
con **integración dual**:

- **Catálogo externo** contra **RAWG API v1** (búsqueda, exploración, ficha y
  expansiones) con degradación elegante si falta la clave o la red falla.
- **Biblioteca propia** sincronizada desde el **Steam Proxy** ya desplegado
  (`STEAM_PROXY_URL`), con importación sin duplicados de los juegos y sus horas.
- **Alta manual sin conexión** como tercera vía, siempre operativa.
- **Seguimiento jerárquico**: cada juego puede llevar una subcolección de
  **DLCs y expansiones** con el indicador de propiedad «Lo tengo».
- Vistas, filtros combinables, 7 claves de orden y estadísticas rápidas sobre el
  shell existente, sin frameworks nuevos ni build step.

## 2. Alcance

### 2.1 Incluido

1. **Cliente unificado** `js/games/gamesApiClient.js` (un único punto de red de
   la categoría, cumple REQ-C1):
   - **RAWG** (`RAWG_API_KEY`): búsqueda por título
     (`GET /games?search=`), 3 listas de exploración (populares, mejor
     valoradas en Metacritic, lanzamientos recientes), ficha
     (`GET /games/{id}`) y expansiones (`GET /games/{id}/additions`, 404 ⇒
     lista vacía).
   - **Steam Proxy** (`STEAM_PROXY_URL`): `GET /owned?steamid=<SteamID64>` con
     normalización defensiva de los campos de la respuesta y validación del
     SteamID64 (17 dígitos).
   - Helpers de imagen y tienda: cabecera Steam
     (`…/steam/apps/{appId}/header.jpg`) y enlace de tienda.
2. **Dónde va la clave de RAWG** — única localización, `js/config.js`, **ya
   existente en la línea 36**:

   ```js
   // js/config.js:36 (declarada justo debajo de TMDB_API_KEY)
   export const RAWG_API_KEY = "...";
   ```

   T-G02 **no crea la constante ni cambia su valor**: solo **verifica** su
   presencia y revisa/añade el comentario de origen (`https://rawg.io/apidocs`)
   y de restricción por HTTP referrer en Google Cloud Console → Credentials
   (guía de configuración que se conserva). **No** se usa en ningún otro
   fichero, ni en Firestore, ni en la UI. Si queda vacía, la exploración se
   degrada (`NO_API_KEY`) y **siguen funcionando** la sincronización con Steam y
   el alta manual (ALG-G05). `STEAM_PROXY_URL` ya existe y **no se toca**.
   `IGDB_PROXY_URL` (proxy IGDB/Twitch heredado de una integración previa) es
   **legado y queda fuera de alcance**: no se lee, no se modifica y no se
   elimina en este cambio (§2.2).
3. **Alta manual** sin conexión o sin resultados en las dos fuentes.
4. **Repositorio** `js/games/gamesRepository.js` sobre
   `users/{uid}/games/{gameId}`, subcolección
   `users/{uid}/games/{gameId}/dlcs/{dlcId}` y
   `users/{uid}/game_collections/{collectionId}`, con caché de metadatos en el
   propio documento y contadores de DLCs en el padre.
5. **Seguimiento**: estados `backlog|playing|completed|dropped|wishlist`,
   propiedad (`owned`), plataforma (`platform`), tienda (`store`),
   `playtimeMinutes` (editable y actualizable desde Steam con máximo),
   `completionCount` con fechas (`startedAt`, `completedAt`, `lastPlayedAt`),
   `isFavorite`, `userRating` 0–10 con medios puntos, `userReview`, `tags` y
   `hasSpoilers`.
6. **DLCs y expansiones**: carga automática desde RAWG additions (una vez por
   juego, marcada con `dlcsSyncedAt`), alta manual (título, fecha, notas →
   `userReview`), interruptor «Lo tengo / No lo tengo» en un clic, estados
   `pending|playing|completed|skipped`, favorito, puntuación y comentario;
   contador «N de M DLCs en propiedad» y filtros «Todos» / «En propiedad» /
   «Pendientes de comprar».
7. **Colecciones** propias multi-asignación (`collectionIds: string[]`).
8. **Vistas**: pestañas «Explorar catálogo» / «Mi biblioteca» (botón
   «Sincronizar con Steam») / «Mis colecciones», búsqueda instantánea, filtros
   combinables (estado con `all` y `favorites`, plataforma, propiedad, género,
   colección), 7 claves de orden y barra de estadísticas rápidas.
9. **Estado y lógica** `js/games/gamesState.js` (funciones puras de filtro,
   orden, estadísticas, transiciones, etiquetas y deduplicado) y **vista**
   `js/games/gamesView.js`.
10. **Seguridad e índices**: `match /games/{document=**}` (sustituye al match
    simple actual y cubre la subcolección `dlcs`) + `match /game_collections/{id}`,
    ambos owner-only **sin** funciones `isValid*()`, más los 6 índices
    compuestos de `DB-G05`.
11. **Tests automatizados** en `tests/games/*.test.mjs` con `node --test`
    (patrón de `tests/series/`, con `mock.module`).

### 2.2 Fuera de alcance

- **Rutas del proxy que no existen**: `GetRecentlyPlayedGames` y `appdetails`
  (D-G02). El worker desplegado solo expone `/owned`; lo «jugado
  recientemente» se deriva localmente de `lastPlayedAt` y los DLCs vienen de
  RAWG + alta manual. Ampliar el worker requiere cambios externos al repo.
- **`IGDB_PROXY_URL` (legado)**: la integración IGDB/Twitch anterior a este
  cambio queda **fuera de alcance**: la constante y su comentario en
  `js/config.js` no se leen, no se modifican y no se eliminan (§2.1.2, D-G01).
- Paginación del catálogo (solo página 1 de cada lista; sin «Cargar más»).
- Tests de vista (`gamesView`) y de performance automatizados (Q-G03).
- Descarga offline de imágenes, logros/achievements, notas de prensa,
  comparación de precios, otras categorías (libros, anime) y recomendaciones.
- Edición de `specs/00-overview.md`: los deltas MODIFIED se aplican solo al
  aprobar/implementar el cambio.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: entrada «Videojuegos» en `#app-nav`, esqueleto de `#games-section` con IDs estables, `<dialog id="game-detail">` y `<link>` a `css/games.css` |
| `js/app.js` | MODIFICADO: alternar la sección Videojuegos de forma excluyente con Películas/Series y ocultar/mostrar `#app-empty` |
| `js/config.js` | SIN CAMBIOS DE LÓGICA (verificación y comentario): `RAWG_API_KEY` **ya existe en la línea 36** (D-G01); T-G02 solo verifica su presencia y revisa/añade el comentario de origen (`rawg.io/apidocs`) y de restricción por HTTP referrer, sin tocar su valor; `TMDB_API_KEY`, `GOOGLE_BOOKS_API_KEY`, `STEAM_PROXY_URL`, `IGDB_PROXY_URL` (legado, fuera de alcance), `firebaseConfig` y `APP_VERSION` intactos |
| `firestore.rules` | EXTENDIDO: `match /games/{itemId}` → `match /games/{document=**}` (cubre `dlcs`) + `match /game_collections/{id}`, owner-only sin `isValid*()` |
| `firestore.indexes.json` | EXTENDIDO: 6 índices compuestos de `games` (DB-G05) |
| `js/firebase.js` | SIN CAMBIOS (ya reexporta `collection`, `doc`, `setDoc`, `getDocs`, `updateDoc`, `deleteDoc`, `arrayUnion`, `arrayRemove`, `writeBatch`, `Timestamp`, … — idéntico al listado de `tasks.md`) |
| `js/games/*` | NUEVOS: `gamesApiClient.js`, `gamesRepository.js`, `gamesState.js`, `gamesView.js` |
| `css/games.css` | NUEVO: estilos de la sección |
| `tests/games/*` | NUEVOS: `helpers.mjs`, `repository-helpers.mjs` y 3 suites (`node --test`) |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED/MODIFIED/REMOVED + contratos
  TypeScript/OpenAPI + criterios AC.
- `tasks.md`: 19 micro-tareas (1–2 ficheros, propiedad disjoint, dependencias
  explícitas), de las cuales 3 son tests y 1 es la auditoría `code-reviewer`.
- Namespace de este cambio: `REQ-G*`, `API-G*`, `DB-G*`, `SEC-G*`, `UI-G*`,
  `ALG-G*`, `AC-G*`, `NFR-G*`, `D-G*`, `Q-G*`. Los requisitos MODIFIED conservan
  su ID base (`REQ-D2`, `REQ-D3`, `REQ-F2`).
- **Idioma**: código, ficheros, identificadores y valores internos en inglés
  (`backlog`, `owned`, `playtimeMinutes`, `steamAppId`, `rawgId`); UI visible y
  documentación explicativa en español (`es-ES`); UTF-8 sin BOM.

## 5. Criterios de éxito

- `AC-G01`–`AC-G37` verificables (BDD en `specs-delta.md`): catálogo RAWG con
  metadatos completos, sincronización Steam sin duplicados, alta manual sin red,
  estados/propiedad/tiempo/partidas correctos, DLCs con «Lo tengo» y contadores
  coherentes, colecciones multi-asignación, filtros/orden/estadísticas correctos
  y reglas que deniegan accesos ajenos sin bloquear campos opcionales ni nulos.
- `node --experimental-test-module-mocks --test tests/games/` en verde.
- Cero imports rotos ni errores de consola; sin dependencias nuevas.

## 6. Riesgos

- **Cuota RAWG** (plan gratuito limitado): mitigada con caché de detalle de 30
  días (`detailCachedAt`), caché de sesión de listas y búsqueda (ALG-G07),
  debounce 300 ms y mínimo 2 caracteres (NFR-G04).
- **Contrato real de `/owned` desconocido** (Q-G01): la normalización se
  concentra en un único adaptador defensivo de `gamesApiClient.js`; si el worker
  devuelve otros nombres de campo, solo cambia esa función.
- **SteamID64 del usuario**: se guarda en `localStorage` y el perfil debe ser
  público en Steam (D-G06); sin ello la sincronización informa con `hint`.
- **Clave expuesta en cliente**: aceptada por diseño (igual que TMDB); la
  protección real son las reglas de Firestore.
- **Publicación manual** de reglas e índices (convención existente): queda
  anotada en REQ-F2 MODIFIED; un olvido = permisos denegados en producción.
- **Docs huérfanos de DLC al borrar un juego**: el borrado en cascata va en el
  mismo `writeBatch` (≤400 por lote, DB-G04/ALG-G08/AC-G34).
