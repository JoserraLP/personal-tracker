# Propuesta — Cambio «experiences» (Experiencias, Viajes y Conciertos)

## 1. Por qué

Los cambios `movies`, `series`, `games`, `books`, `vinyls` y `wishlist` cubren
las cinco categorías de biblioteca y la lista de deseos de compra, pero la
aplicación no registra **experiencias vividas**: viajes, conciertos y planes
generales que se desean (estado `wishlist`) o se han disfrutado (estado
`done`). Esa información hoy vive en notas sueltas o en la cabeza del usuario,
sin mapa de países visitados, sin estadísticas de conciertos ni forma de
decidir «¿qué hacemos hoy?» cuando hay varios pendientes.

**Experiencias, Viajes y Conciertos** es la séptima categoría funcional del
shell. Replica exactamente la arquitectura modular validada en las seis
categorías previas (HTML/JS/CSS puro, Firebase Auth con Google, Cloud Firestore
con reglas owner-only limpias y tests con
`node --test --experimental-test-module-mocks`) y aporta:

1. **Categorías dinámicas editables desde la web** con convención obligatoria
   de IDs `cat_*` en inglés y nombres visibles en español, sembradas de forma
   idempotente (2 especializadas protegidas + 4 generales editables).
2. **Tres modales de alta/edición diferenciados** por `modalType`
   (`travel` | `concert` | `general`), con buscador de ciudades vía
   **Open-Meteo Geocoding** (sin clave) y buscador de artistas vía **Discogs a
   través del worker ya configurado** en `js/config.js`.
3. **Mapa mundial SVG interactivo + Atlas de Banderas** clicable, con estado
   visual de visitado/no visitado y modal de detalle por país.
4. **Panel de estadísticas** de viajes (países, ciudades, días, gasto) y de
   conciertos (asistidos, entradas, artista estrella).
5. **Modo Ruleta** «¿Qué hacemos hoy?» sobre los pendientes, con filtros,
   animación corta respetando `prefers-reduced-motion` y acciones directas.

## 2. Alcance

### 2.1 Incluido

1. **Categorías dinámicas** (`users/{uid}/experience_categories/{categoryId}`):
   - Convención obligatoria: `categoryId` con prefijo `cat_` en inglés
     (`snake_case` ASCII, `^cat_[a-z0-9_]+$`); `name` = texto visible en
     español; `modalType` = formulario que abre (`"travel" | "concert" |
     "general"`).
   - Seed idempotente de 6 categorías iniciales (tabla DB-E01):
     especializadas `cat_travel` «Viajes» y `cat_concerts` «Conciertos y
     Festivales» (`isSystem: true`, protegidas contra borrado aunque su `name`
     es editable) y generales `cat_routes` «Rutas y Aventuras»,
     `cat_gastronomy` «Gastronomía», `cat_sports_shows` «Deporte y
     Espectáculos», `cat_challenges_other` «Retos y Otros» (`isSystem: false`).
   - Modal **«Gestionar categorías»**: alta con `name` visible en español,
     slug técnico en inglés autogenerado y editable (`^cat_[a-z0-9_]+$`) y
     `modalType`; renombrado del `name` de cualquier categoría; borrado solo de
     personalizadas reasignando sus experiencias a `cat_challenges_other`.
2. **Modales de alta y edición diferenciados** según el `modalType` de la
   categoría elegida («Nueva experiencia» o selección de categoría):
   - **Viaje**: buscador de ciudad con Open-Meteo Geocoding
     (`https://geocoding-api.open-meteo.com/v1/search?name=...&count=6&language=es&format=json`)
     + fallback manual, autocompletando `travelData: { city, country,
     countryCode (ISO-2 mayúsculas), lat, lon, transport }`; estado
     (`wishlist` → «Por hacer» / `done` → «Realizado»), `startDate`/`endDate`
     con `daysCount` automático, `companions`, `cost`, `rating` 1-10 si está
     realizado, `imageUrl` (URL o Data URL ≤ 120·1024 bytes) y `notes`.
   - **Concierto/Festival**: buscador de uno o varios artistas
     (`artists: Array<{ id, name, source: "discogs" | "manual", imageUrl }>`)
     reutilizando el cliente/proxy existente de Discogs
     (`GET /database/search?type=artist&q=...` vía `discogsBaseUrl()` de
     `js/vinyls/vinylsApiClient.js` sobre `PROXY_URL` de `js/config.js`) con
     opción de artista manual; estado, `ticketStatus` (`pending_ticket` →
     «Sin entrada», `ticket_bought` → «Entrada comprada», `attended` →
     «Asistido»), `venue`, `city`, `tourName`, `startDate`, `cost`, `rating`,
     `favoriteSong` y `setlistUrl`.
   - **General**: `title`, `categoryId`, estado, ubicación libre opcional
     (`notes`/campo de ubicación simple), `startDate`, `cost`, `companions`,
     `rating`, checkbox `isRepeatable` (varias realizaciones o volver a
     pendiente conservando el historial), `imageUrl` y `notes`.
   - **Migración segura del legado**: tras el seed de categorías (item 1), la
     vista invoca `migrateLegacyExperiences` (ALG-E10, contrato 4.3), que
     migra de forma idempotente y no destructiva los documentos antiguos de
     la colección preexistente `experiences` (`done` → `status`,
     `date` → `startDate`, `description` → `notes`; D-E11), conservando los
     campos legados.
3. **Mapa y Países** (pestaña/bloque «Mapa y Países» dentro de Experiencias):
   - Mapa mundial SVG interactivo ligero sin dependencias de pago, con
     selección por `countryCode` ISO-2, y cuadrícula de **todos los países del
     mundo con su bandera** (ISO 3166-1 alpha-2), búsqueda por nombre de país
     en español y filtro «Todos / Visitados / Pendientes».
   - Estado visual: país **no visitado** (ningún viaje `done` con ese
     `countryCode`) ⇒ bandera `filter: grayscale(100%); opacity: 0.45;`
     desactivada y país sin resaltar; **visitado** ⇒ `filter: none; opacity: 1;`
     y país resaltado en el mapa.
   - **Modal de detalle de país** (país visitado en el mapa o bandera en
     color): bandera a color, nombre en español, nº de viajes realizados,
     ciudades visitadas, días totales y gasto total, más lista clicable de los
     viajes (título, ciudad, fechas, compañeros, puntuación, foto) para
     abrir/editar cualquiera de ellos.
4. **Panel de estadísticas**: viajes (realizados vs pendientes, países
   visitados y % del mundo, ciudades distintas, días totales, país más
   visitado) y conciertos (asistidos vs pendientes con desglose
   `ticket_bought`/`pending_ticket`, artista más visto, gasto total en
   entradas).
5. **Modo Ruleta** «¿Qué hacemos hoy?»: botón destacado en la barra superior
   que abre un modal sobre los pendientes (`status === "wishlist"`), con filtro
   por categoría (o «Todas») y presupuesto máximo opcional, animación visual
   corta (~1.2 s, respetando `prefers-reduced-motion`) y resultado con
   «Volver a girar», «Ver / Editar» y «Marcar como realizada».
6. **Vistas, filtros y shell**: `#nav-experiences` «Experiencias» en
   `index.html` + `js/app.js` siguiendo el patrón exclusivo de las 6
   categorías previas; filtros combinables (búsqueda por texto sobre título,
   ciudad, país, artista, recinto, compañeros y notas; estado
   `all|wishlist|done`; categoría dinámica; estado de entrada cuando se filtra
   por conciertos; orden por fecha, puntuación, coste o reciente).
7. **Seguridad**: solo se añade `match /experience_categories/{categoryId}`
   bajo `users/{userId}` con la helper existente
   `allow read, write: if isAllowedUser() && isOwner(userId);` **sin**
   funciones `isValid*()`. El match preexistente `match /experiences/{itemId}`
   (`firestore.rules:302`, parámetro `{itemId}` tal cual, esquema legado
   `title`/`description`/`date`/`done`) y queda intacto: total
   **1 match preexistente + 1 match nuevo**.
8. **Índices**: los 3 índices compuestos de DB-E02 en
   `firestore.indexes.json` (`status`+`categoryId`, `status`+`startDate`,
   `categoryId`+`startDate` sobre `collectionGroup:"experiences"`).
9. **Arquitectura modular**: `js/experiences/{experiencesApiClient,
   worldCountriesData,experiencesRepository,experiencesState,experiencesView}.js`
   y `css/experiences.css`, sin frameworks ni build step.
10. **Tests automatizados** en `tests/experiences/*.test.mjs` ejecutables con
    `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`
    (patrón de `tests/wishlist/`, con `mock.module`).

### 2.2 Fuera de alcance

- Multi-moneda y conversión de divisas (moneda única `EUR` con `currency`
  almacenable; D-E09).
- Reserva/compra real de entradas o vuelos, integración con Ticketmaster,
  integración de calendario o sincronización con Google Calendar.
- Fotografías subidas a Storage (solo `imageUrl` por URL o Data URL ≤ 120·1024 bytes).
- Geolocalización en vivo, tracking GPS o bitácora durante el viaje.
- Mapa con dependencias cartográficas pesadas (Leaflet/Mapbox/pago): el mapa
  es un SVG propio empaquetado en `worldCountriesData.js` (D-E04).
- Estadísticas multiusuario o viajes compartidos entre cuentas.
- Edición de `specs/00-overview.md`: los deltas MODIFIED se aplican solo al
  aprobar/implementar el cambio.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: botón `#nav-experiences` «Experiencias» en `#app-nav`, botón `#experiences-roulette-open` «Modo Ruleta» en `.app-topbar__actions`, esqueleto de `#experiences-section` con pestañas Lista/Mapa y Países, IDs estables, 4 `<dialog>` (`experience-dialog`, `experience-category-dialog`, `experiences-country-dialog`, `experiences-roulette-dialog`) y `<link>` a `css/experiences.css` |
| `js/app.js` | MODIFICADO: alternar la sección Experiencias de forma excluyente con las 6 categorías previas, ocultar/mostrar `#app-empty` y mostrar/ocultar el botón de ruleta según sección activa |
| `firestore.rules` | EXTENDIDO: solo se añade `match /experience_categories/{categoryId}` bajo `users/{userId}`; el match preexistente `match /experiences/{itemId}` (línea 302, parámetro `{itemId}` tal cual, esquema legado) queda intacto → **1 match preexistente + 1 match nuevo**, owner-only con la helper existente y sin `isValid*()`; todos los demás matches y funciones previos quedan intactos |
| `firestore.indexes.json` | EXTENDIDO: 3 índices compuestos de DB-E02 con `collectionGroup:"experiences"`; resto del JSON intacto; publicación manual anotada en tareas |
| `js/vinyls/*` | SIN CAMBIOS: solo se reutilizan por import ESM las exportaciones existentes `discogsBaseUrl()` e `isDiscogsConfigured()` (`js/vinyls/vinylsApiClient.js`) |
| `js/config.js`, `js/firebase.js` | SIN CAMBIOS (sin claves nuevas: Open-Meteo es pública sin clave y Discogs ya pasa por el worker de `PROXY_URL`) |
| `js/experiences/*` | NUEVOS: `experiencesApiClient.js`, `worldCountriesData.js`, `experiencesRepository.js`, `experiencesState.js`, `experiencesView.js` |
| `css/experiences.css` | NUEVO: estilos de la sección, mapa, atlas de banderas, modales y ruleta (incluye estados grayscale/color y `prefers-reduced-motion`) |
| `tests/experiences/*` | NUEVOS: `helpers.mjs` y suites (`node --test`) |

## 4. Artefactos y convención de IDs

- `proposal.md` (este fichero): por qué y alcance.
- `specs-delta.md`: requisitos ADDED/MODIFIED/REMOVED con IDs estables,
  contratos TypeScript + OpenAPI y criterios AC (Given-When-Then).
- `tasks.md`: micro-tareas de 1–2 ficheros, un solo escritor por fichero
  (cadenas explícitas para `experiencesState.js`, `experiencesRepository.js`
  y `experiencesView.js`), dependencias explícitas, suites en
  `tests/experiences/*.test.mjs` y auditoría final `code-reviewer`.
- Namespace de este cambio: `REQ-E*`, `API-E*`, `DB-E*`, `SEC-E*`, `UI-E*`,
  `ALG-E*`, `AC-E*`, `D-E*`, `NFR-E*`, `Q-E*`, `T-E*`. Los requisitos
  MODIFIED conservan su ID base (`REQ-D2`, `REQ-D3`, `REQ-F2`).
- **Idioma**: código, ficheros, identificadores, campos, valores internos y
  IDs de categoría en inglés (`experiences`, `experience_categories`,
  `cat_travel`, `pending_ticket`, `startDate`…); UI visible y documentación en
  español (`es-ES`) con tildes/enes correctas (los `name` del seed son
  «Gastronomía» y «Deporte y Espectáculos»); UTF-8 sin BOM.

## 5. Criterios de éxito

- `AC-E01`–`AC-E19` verificables (BDD en `specs-delta.md`): seed idempotente
  con IDs exactos y nombres en español acentuado, gestión de categorías con
  slug inglés validado y reasignación a `cat_challenges_other`, 3 modales
  correctos por `modalType`, geocodificación con fallback manual, búsqueda de
  artistas con degradación limpia, mapa/atlas con estados grayscale↔color y
  modal de país, estadísticas de viajes y conciertos, ruleta con
  `prefers-reduced-motion`, filtros/orden combinables, shell excluyente,
  reglas owner-only sin `isValid*()`, los 3 índices y tests en verde.
- `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`
  en verde (glob, por la incompatibilidad Windows/Node 24 de la forma de
  directorio).
- Cero imports rotos ni errores de consola; sin dependencias nuevas; ningún
  fichero de `js/vinyls/`, `js/movies/`, `js/series/`, `js/games/`,
  `js/books/` ni `js/wishlist/` modificado.

## 6. Riesgos

- **Dos redes externas nuevas en una categoría** (Open-Meteo y Discogs vía
  worker): mitigado con `Promise`-manejo sin error rompiente, fallback manual
  de ciudades y opción de artista manual (AC-E04/AC-E05); Discogs sigue
  bloqueado detrás del worker existente con su token rotado (SEC-PX07).
- **Tamaño de `worldCountriesData.js`** (~249 países + paths SVG): fichero
  grande pero de una sola escritura (T-E02), generado desde fuentes ISO
  públicas, sin dependencias ni build step.
- **Límite de 1 MB por documento de Firestore**: `imageUrl` admite Data URL
  solo hasta 120·1024 bytes (borde incluido) con validación previa en cliente
  (D-E10); el resto son
  URLs.
- **Colección `experiences` preexistente con docs legados** (`done` boolean,
  `date`, `description`, sin `status`; match en `firestore.rules:302`):
  mitigado con la migración segura e idempotente `migrateLegacyExperiences`
  (ALG-E10, D-E11), invocada tras el seed de categorías, y con la
  normalización ALG-E01 en lectura para que ningún legado se muestre como
  pendiente mientras se migra.
- **Índices compuestos**: si falta alguno al desplegar, Firestore lo indica en
  el error de consulta; los 3 de DB-E02 cubren las combinaciones servidor
  permitidas y todo lo demás se filtra en cliente (ALG-E05, D-E08).
- **Publicación manual de reglas e índices** (convención REQ-F2 MODIFIED):
  queda anotada en las tareas; un olvido = permisos denegados en producción.
- **Animación de la ruleta**: `prefers-reduced-motion` obligatorio para no
  marear ni bloquear (AC-E12); la selección aleatoria es pura e inyectable
  para testear sin timers.
