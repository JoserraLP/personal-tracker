# specs-delta — Cambio «experiences» (Experiencias, Viajes y Conciertos)

Delta sobre `specs/00-overview.md` y las especificaciones de las 6 categorías
previas. Idioma del documento: español (`es-ES`), UTF-8 sin BOM; código,
identificadores, campos y valores internos en inglés.

## 1. Formato del cambio

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-E01` … `REQ-E12` |
| MODIFIED | `REQ-D2`, `REQ-D3`, `REQ-F2` |
| REMOVED | Ninguno |

## 2. Requisitos ADDED

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-E01 | Categorías dinámicas en `users/{uid}/experience_categories/{categoryId}` con convención obligatoria `^cat_[a-z0-9_]+$` (slug en inglés para el ID, `name` visible en español, `modalType` que define el formulario), seed idempotente de las 6 categorías de la tabla DB-E01 (2 especializadas `isSystem:true` protegidas contra borrado, 4 generales `isSystem:false`) y gestión desde el modal «Gestionar categorías»: alta con slug autogenerado/editable validado, renombrado del `name` de cualquier categoría y borrado solo de personalizadas reasignando sus experiencias a `cat_challenges_other` | must |
| REQ-E02 | Modales de alta y edición diferenciados por `modalType` de la categoría: «Nueva experiencia» (o selección de categoría) renderiza el formulario `travel`, `concert` o `general` (contrato 4.1); la edición reutiliza el mismo modal con los datos precargados; alta/edición/borrado contra `experiences` con **migración idempotente de documentos legados** de la colección preexistente (`done` boolean → `status`, `date` → `startDate`, `description` → `notes`; ALG-E10, precedente `renameLegacyGamesCategory` de wishlist) | must |
| REQ-E03 | Modal de Viaje con buscador de ciudad sobre la API pública sin clave **Open-Meteo Geocoding** (`GET /v1/search?name=…&count=6&language=es&format=json`, API-E01) que autocompleta `travelData { city, country, countryCode (ISO-2 mayúsculas), lat, lon, transport }`, con **fallback manual** si la red falla; estado `wishlist`/`done`, `startDate`+`endDate` con `daysCount` automático, `companions`, `cost`, `rating` 1-10 solo si está realizado, `imageUrl` (URL o Data URL ≤ 120 KB = 120·1024 bytes) y `notes` | must |
| REQ-E04 | Modal de Concierto/Festival con buscador de uno o varios artistas (`artists: Array<{ id, name, source: "discogs" \| "manual", imageUrl }>`) reutilizando el proxy Discogs existente (`GET {PROXY_URL}/discogs/database/search?type=artist&q=…` vía `discogsBaseUrl()` de `js/vinyls/vinylsApiClient.js`, API-E02) más opción de artista manual; estado `wishlist`/`done`, `ticketStatus` (`pending_ticket`→«Sin entrada», `ticket_bought`→«Entrada comprada», `attended`→«Asistido»), `venue`, `city`, `tourName`, `startDate`, `cost`, `rating`, `favoriteSong` y `setlistUrl` | must |
| REQ-E05 | Modal General con `title`, `categoryId`, estado `wishlist`/`done`, ubicación libre opcional, `startDate`, `cost`, `companions`, `rating` 1-10, checkbox `isRepeatable` con semántica de ALG-E07 (varias realizaciones o retorno a pendiente conservando el historial), `imageUrl` y `notes` | must |
| REQ-E06 | Vista «Mapa y Países»: mapa mundial SVG interactivo ligero sin dependencias de pago con selección por `countryCode` ISO-2 (paths empaquetados en `worldCountriesData.js`), cuadrícula de todos los países con bandera ISO 3166-1 alpha-2, búsqueda por nombre en español y filtro «Todos / Visitados / Pendientes»; estados visuales de ALG-E08 (no visitado: `filter: grayscale(100%); opacity: 0.45;` desactivado; visitado: `filter: none; opacity: 1;` y resaltado en el mapa) y **modal de detalle de país** (bandera a color, nombre en español, nº de viajes realizados, ciudades, días totales, gasto total y lista clicable de viajes para abrir/editar) | must |
| REQ-E07 | Panel de estadísticas: **Viajes** — total realizados vs pendientes, países visitados (nº y % del mundo), ciudades distintas, días totales y país más visitado; **Conciertos** — total asistidos vs pendientes con desglose `ticket_bought` vs `pending_ticket`, artista más visto en directo y gasto total en entradas (ALG-E06) | must |
| REQ-E08 | Modo Ruleta «¿Qué hacemos hoy?»: botón `#experiences-roulette-open` en la barra superior que abre `#experiences-roulette-dialog` sobre los pendientes (`status === "wishlist"`), con filtro de categoría (o «Todas») y presupuesto máximo opcional, animación CSS/JS de ~1.2 s que respeta `prefers-reduced-motion` (sin animación ⇒ resultado inmediato) y resultado con los datos clave y los botones «Volver a girar», «Ver / Editar» y «Marcar como realizada» (ALG-E09) | must |
| REQ-E09 | Shell y filtros: `#nav-experiences` «Experiencias» + `#experiences-section` con alternancia excluyente respecto a las 6 secciones previas (cierra REQ-D2/REQ-D3 MODIFIED) y filtros combinables en la vista principal — búsqueda por texto (título, ciudad, país, artista, recinto, compañeros, notas, normalizada sin tildes), estado `all|wishlist|done`, categoría dinámica `categoryId`, estado de entrada (visible al filtrar por una categoría `concert`) y 4 órdenes (`date`, `rating`, `cost`, `recent`) | must |
| REQ-E10 | Seguridad owner-only (SEC-E01…SEC-E03) con la helper existente y sin funciones `isValid*()`: el `match /experiences/{itemId}` **ya existe** en `firestore.rules:302` y se confirma byte a byte intacto; solo se **añade** `match /experience_categories/{categoryId}` (SEC-E02) | must |
| REQ-E11 | Tests automatizados en `tests/experiences/*.test.mjs` ejecutables con `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"` (patrón `tests/wishlist/` con `mock.module`) | must |
| REQ-E12 | Modularidad: `js/experiences/{experiencesApiClient,worldCountriesData,experiencesRepository,experiencesState,experiencesView}.js` y `css/experiences.css` sin frameworks ni build step; español de UI, inglés de código, UTF-8 sin BOM (REQ-C3) | must |

## 3. Requisitos MODIFIED

| ID | Redacción tras este cambio |
|---|---|
| REQ-D2 | `#app-nav` **deja de estar vacía**: además de las entradas de las 6 categorías previas, incluye el botón `#nav-experiences` «Experiencias» con `aria-expanded`/`aria-controls` hacia `#experiences-section` |
| REQ-D3 | `#app-main` alberga además `#experiences-section`; `#app-empty` «Selecciona o añade una categoría para empezar» solo se muestra cuando **ninguna** sección está activa, Experiencias incluida |
| REQ-F2 | La infraestructura SDD y de despliegue se conserva, **con la extensión deliberada** de este cambio: `firestore.rules` añade 1 match (`experience_categories`, SEC-E02) y deja intacto el preexistente (`experiences`, SEC-E01, línea 302) y `firestore.indexes.json` los 3 índices de DB-E02; su publicación manual se anota en las tareas (patrón T-V14/T-V15) |

## 4. Contratos TypeScript

### 4.1 Modelo de datos (referencia de DB-E01)

```ts
export type ExperienceStatus = "wishlist" | "done";
export type ExperienceModalType = "travel" | "concert" | "general";
export type TicketStatus = "pending_ticket" | "ticket_bought" | "attended";

export interface ExperienceCategory {
  id: string;                 // slug inglés "cat_*" del propio documento (DB-E01)
  name: string;               // nombre visible en español (con tildes)
  modalType: ExperienceModalType;
  isSystem: boolean;          // true solo en cat_travel y cat_concerts (seed); false en el resto de seed y en las creadas desde la web
  createdAt: string;          // ISO YYYY-MM-DD
  updatedAt: string;          // ISO, se renueva en cada escritura
}

export interface TravelData {
  city: string;
  country: string;            // nombre en español
  countryCode: string | null; // ISO 3166-1 alpha-2 en MAYÚSCULAS
  lat: number | null;
  lon: number | null;
  transport: string | null;   // libre: "avión", "tren", "coche"…
}

export interface ConcertArtist {
  id: string | null;          // id en Discogs o null si es manual
  name: string;
  source: "discogs" | "manual";
  imageUrl: string | null;
}

export interface ConcertData {
  artists: ConcertArtist[];   // 1..n
  venue: string | null;
  city: string | null;
  tourName: string | null;    // gira o festival
  ticketStatus: TicketStatus;
  favoriteSong: string | null;
  setlistUrl: string | null;
}

export interface Experience {
  id: string;                 // auto-ID de Firestore
  title: string;
  categoryId: string;         // "cat_*"
  modalType: ExperienceModalType; // copia denormalizada del catálogo (D-E03)
  status: ExperienceStatus;
  startDate: string | null;   // YYYY-MM-DD
  endDate: string | null;     // YYYY-MM-DD (solo viajes)
  daysCount: number | null;   // derivado, ALG-E01
  cost: number | null;        // decimal >= 0, en EUR
  currency: string;           // defecto "EUR" (D-E09)
  rating: number | null;      // 1..10; solo se FIJA al pasar a "done" (ALG-E07); al volver a "wishlist" puede quedar heredado si isRepeatable:true (D-E05, AC-E06)
  companions: string | null;
  notes: string | null;
  imageUrl: string | null;    // URL http(s) o Data URL <= 120 * 1024 bytes (D-E10)
  isRepeatable: boolean;      // defecto false (ALG-E07)
  travelData: TravelData | null;   // solo modalType "travel"
  concertData: ConcertData | null; // solo modalType "concert"
  createdAt: string;          // ISO, inmutable
  updatedAt: string;          // ISO, se renueva en cada escritura
}
```

### 4.2 `js/experiences/experiencesState.js` (funciones puras)

```ts
export function normalizeExperience(raw: Record<string, unknown>): Experience;      // ALG-E01
export function normalizeExperienceCategory(raw: Record<string, unknown>): ExperienceCategory; // ALG-E01
export function computeDaysCount(startDate: string | null, endDate: string | null): number | null; // ALG-E01
export function isValidCategorySlug(id: string): boolean;                           // ^cat_[a-z0-9_]+$
export function filterExperiences(items: Experience[], filters: ExperienceFilters): Experience[]; // ALG-E05
export function sortExperiences(items: Experience[], key: SortKey, dir?: "asc" | "desc"): Experience[]; // ALG-E05
export function computeExperienceStats(items: Experience[]): ExperienceStats;        // ALG-E06
export function getVisitedCountryCodes(items: Experience[]): string[];              // ALG-E08
export function deriveCountrySummaries(items: Experience[], countries: WorldCountryRef[]): CountrySummary[]; // ALG-E08
export function computeRoulettePool(items: Experience[], opts: RouletteOptions): Experience[]; // ALG-E09
export function pickRandomExperience(pool: Experience[], random?: () => number): Experience | null; // ALG-E09

export type SortKey = "date" | "rating" | "cost" | "recent";

export interface ExperienceFilters {
  query: string;                                        // normalizado NFD sin tildes
  status: "all" | ExperienceStatus;                      // defecto "all"
  categoryId: string;                                    // "all" o "cat_*"
  ticketStatus: "all" | TicketStatus;                    // solo filtros sobre categorías "concert"
}

export interface ExperienceStats {
  travel: {
    done: number; pending: number;
    countriesVisited: number; worldPercent: number;      // visited / WORLD_COUNTRY_COUNT * 100
    distinctCities: number; totalDays: number;
    topCountry: { code: string; nameEs: string; count: number } | null;
  };
  concerts: {
    attended: number; pending: number;
    pendingWithTicket: number; pendingWithoutTicket: number;
    topArtist: { name: string; count: number } | null;
    ticketsCost: number;                                 // suma de cost de conciertos con cost != null
  };
}

export interface CountrySummary {
  code: string; nameEs: string; flagUrl: string;
  tripCount: number;          // viajes modalType "travel" con status "done"
  cities: string[];           // ciudades distintas, ordenadas con Intl.Collator("es-ES")
  totalDays: number;          // suma de daysCount sobre esos viajes
  totalCost: number;          // suma de cost != null
  experiences: Experience[];  // lista clicable del modal de país
}

export interface RouletteOptions {
  categoryId: string;         // "all" o "cat_*"
  maxBudget: number | null;   // null = sin límite; filtra cost != null && cost <= maxBudget
}
```

`WorldCountryRef` es el subconjunto de `worldCountriesData.js`
(`{ code, nameEs, flagUrl }`); el estado no importa el mapa SVG.

### 4.3 `js/experiences/experiencesRepository.js`

```ts
// Categorías
export function listExperienceCategories(uid: string): Promise<ExperienceCategory[]>;
export function seedExperienceCategories(uid: string): Promise<void>; // idempotente (ALG-E03)
export function upsertExperienceCategory(uid: string, input: { id: string; name: string; modalType: ExperienceModalType }): Promise<ExperienceCategory>; // ALG-E04
export function renameExperienceCategory(uid: string, categoryId: string, name: string): Promise<void>;
export function deleteExperienceCategory(uid: string, categoryId: string): Promise<{ reassigned: number }>; // solo !isSystem; reasigna a cat_challenges_other (ALG-E04)

// Experiencias
export function listExperiences(uid: string, filters?: { status?: ExperienceStatus; categoryId?: string }): Promise<Experience[]>; // estrategia ALG-E05
export function migrateLegacyExperiences(uid: string): Promise<{ migrated: number }>; // ALG-E10, idempotente
export function addExperience(uid: string, input: Partial<Experience>): Promise<Experience>;
export function updateExperience(uid: string, expId: string, patch: Partial<Experience>): Promise<void>;
export function deleteExperience(uid: string, expId: string): Promise<void>;
export function setExperienceStatus(uid: string, expId: string, status: ExperienceStatus): Promise<void>; // ALG-E07 + invariante de concierto D-E06
```

### 4.4 `js/experiences/experiencesApiClient.js` (única capa de red nueva)

```ts
export interface CitySuggestion {
  id: string | number; name: string;
  country: string; countryCode: string | null;           // se normaliza a MAYÚSCULAS
  lat: number; lon: number; admin1: string | null;
}
export async function searchCities(query: string): Promise<CitySuggestion[]>;      // ALG-E02, API-E01
export function toTravelData(s: CitySuggestion, transport?: string | null): TravelData;

export interface ArtistSuggestion {
  id: string | null; name: string;
  source: "discogs" | "manual"; imageUrl: string | null;
}
export async function searchArtists(query: string): Promise<ArtistSuggestion[]>;    // ALG-E03, API-E02
export function buildManualArtist(name: string): ArtistSuggestion;                 // source "manual", id null
```

Reutiliza por import ESM **sin modificar** `js/vinyls/vinylsApiClient.js`:
`discogsBaseUrl()` (línea 82) e `isDiscogsConfigured()` (línea 88); la URL de
proxiedad sale de `PROXY_URL` (`js/config.js`, línea 59) vía esas helpers.

### 4.5 `js/experiences/worldCountriesData.js` (datos puros, sin red)

```ts
export interface WorldCountry { code: string; nameEs: string; flagUrl: string; } // code ISO-2 mayúsculas
export const WORLD_COUNTRIES: WorldCountry[];          // ISO 3166-1 alpha-2 completo (~249)
export const WORLD_COUNTRY_COUNT: number;              // WORLD_COUNTRIES.length
export const WORLD_MAP_PATHS: Record<string, string>;  // ISO-2 -> atributo `d` de un <path> SVG
export function getCountry(code: string | null): WorldCountry | null;
export function flagUrl(code: string): string;         // https://flagcdn.com/w80/{code en minúsculas}.png (D-E04)
```

## 5. Contratos OpenAPI (APIs externas de este cambio)

```yaml
openapi: 3.1.0
info: { title: "External APIs used by experiences", version: "1.0.0" }
paths:
  /v1/search:
    operationId: searchCities
    x-id: API-E01
    get:
      summary: "API-E01 — Buscar ciudades para el modal de viaje (ALG-E02)"
      parameters:
        - { name: name, in: query, required: true, schema: { type: string }, example: "Barcelona" }
        - { name: count, in: query, required: false, schema: { type: integer, default: 6, maximum: 6 } }
        - { name: language, in: query, required: false, schema: { type: string, default: "es" } }
        - { name: format, in: query, required: false, schema: { type: string, default: "json" } }
      responses:
        "200":
          description: Resultados ordenados por relevancia
          content:
            application/json:
              schema:
                type: object
                properties:
                  results:
                    type: array
                    items:
                      type: object
                      properties:
                        id: { oneOf: [{ type: string }, { type: integer }] }
                        name: { type: string }
                        latitude: { type: number }
                        longitude: { type: number }
                        country: { type: string }
                        country_code: { type: string, description: "ISO-2, se sube a MAYÚSCULAS" }
                        admin1: { type: string }
        "4xx/5xx": { description: "La vista cae al fallback manual (AC-E04)" }
  /discogs/database/search:
    operationId: searchArtists
    x-id: API-E02
    get:
      summary: "API-E02 — Buscar artistas para el modal de concierto (ALG-E03)"
      parameters:
        - { name: type, in: query, required: true, schema: { type: string, enum: [artist] } }
        - { name: q, in: query, required: true, schema: { type: string } }
      responses:
        "200":
          description: "results[] con id, title, thumb/cover_image (type=artist)"
        "4xx/5xx": { description: "Se muestra el alta manual de artista (AC-E05)" }
      x-requires: "PROXY_URL no vacío (isDiscogsConfigured()); sin proxy ⇒ [] sin petición"
```

## 6. Base de datos

| ID | Especificación |
|---|---|
| DB-E01 | Colecciones bajo `users/{uid}/` (sin subcolecciones). **`experience_categories/{categoryId}`**: `id` = slug `cat_*` del propio documento; seed idempotente de 6 (tabla siguiente) con `updatedAt = createdAt`. **`experiences/{expId}`**: esquema del contrato 4.1 con valores por defecto (`currency:"EUR"`, `isRepeatable:false`, `status:"wishlist"`, `modalType` copiado de la categoría, `travelData`/`concertData` null según tipo, nulos explícitos). **Seed**: `cat_travel` «Viajes» `travel` `isSystem:true`; `cat_concerts` «Conciertos y Festivales» `concert` `isSystem:true`; `cat_routes` «Rutas y Aventuras» `general` `isSystem:false`; `cat_gastronomy` «Gastronomía» `general` `isSystem:false`; `cat_sports_shows` «Deporte y Espectáculos» `general` `isSystem:false`; `cat_challenges_other` «Retos y Otros» `general` `isSystem:false`. **Compatibilidad legado**: la colección `experiences` es preexistente (match de `firestore.rules:302`, comentario «title, description, date and done mark») y puede contener docs antiguos con `done` boolean, `date` y `description` y sin `status`; ALG-E01 los tolera en lectura y ALG-E10 los migra de forma idempotente (D-E11) |
| DB-E02 | Índices compuestos con `collectionGroup:"experiences"`: (1) `status ASC + categoryId ASC`, (2) `status ASC + startDate DESC`, (3) `categoryId ASC + startDate DESC`. Cubren las 3 consultas servidor de ALG-E05; búsqueda, `ticketStatus` y los órdenes `rating`/`cost`/`recent` siempre en cliente (D-E08) |
| DB-E03 | Tolerancia: documentos con campos nulos (`cost:null`, `endDate:null`, `travelData:null`, `rating:null`, …) o parciales nunca se bloquean por las reglas; la validación de formato es responsabilidad del cliente (ALG-E01, mismo patrón que REQ-V19/AC-V31) |

## 7. Seguridad

| ID | Especificación |
|---|---|
| SEC-E01 | `match /experiences/{itemId}` **ya existe** en `firestore.rules:302` con exactamente la helper limpia `allow read, write: if isAllowedUser() && isOwner(userId);` y **sin** funciones `isValid*()`: este cambio lo confirma **byte a byte intacto** (parámetro `{itemId}` tal cual) y no lo reescribe; sin comodín recursivo (la colección no tiene subcolecciones). Ningún match previo se modifica |
| SEC-E02 | Se **añade** `match /experience_categories/{categoryId}` con la misma regla limpia `allow read, write: if isAllowedUser() && isOwner(userId);` |
| SEC-E03 | El cliente solo construye rutas `users/{auth.uid}/experiences/…` y `users/{auth.uid}/experience_categories/…`; el repo lanza `SESSION_EXPIRED` si no hay sesión (patrón SEC-V03). Toda consulta exige `isAllowedUser()` además del owner; sin acceso cruzado entre usuarios. Las dos APIs externas viajan por HTTPS sin credenciales de Firestore |

## 8. UI

| ID | Especificación |
|---|---|
| UI-E01 | Botón `#nav-experiences` «Experiencias» (patrón `nav-wishlist`: `type="button"`, `aria-expanded`, `aria-controls="experiences-section"`); `#experiences-section` con IDs estables: `#experiences-tab-list`, `#experiences-tab-map`, `#experiences-search`, `#experiences-filter-status`, `#experiences-filter-category`, `#experiences-filter-ticket`, `#experiences-sort`, `#experiences-add`, `#experiences-manage-categories`, `#experiences-list`, `#experiences-map`, `#experiences-flags`, `#experiences-flag-search`, `#experiences-flag-filter`, `#experiences-stats`, `#experiences-empty` |
| UI-E02 | Botón `#experiences-roulette-open` «Modo Ruleta» en `.app-topbar__actions` de la barra superior; visible solo mientras `#experiences-section` está activa (lo gestiona la vista), oculto en el resto de secciones |
| UI-E03 | Tarjeta `<article class="experience-card">`: `experience-card-title`, badge de categoría (nombre en español), badge de estado («Por hacer»/«Realizado»), badge de `ticketStatus` en conciertos («Sin entrada»/«Entrada comprada»/«Asistido»), fecha (`startDate`–`endDate` o `startDate`), `cost` formateado `Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"})`, `rating` «8/10» solo si `done`, `imageUrl` con placeholder CSS y `onerror` (nunca icono roto) y acciones `experience-card-edit`, `experience-card-delete` |
| UI-E04 | Modal `#experience-dialog` con **tres formularios renderizados según `modalType`**: viaje (buscador `#experience-city-search` con sugerencias de Open-Meteo, fallback manual visible tras fallo, `transport`, fechas con cálculo de `daysCount` en vivo), concierto (buscador `#experience-artist-search` con chips de artistas + «Añadir artista manual», `venue`, `city`, `tourName`, `ticketStatus`, `favoriteSong`, `setlistUrl`) y general (ubicación libre, `isRepeatable`); aviso en español si falta `title` o si `rating` no está en 1-10; `imageUrl` acepta URL o Data URL con validación ≤ 120·1024 bytes (122880) y aviso en español |
| UI-E05 | Modal `#experience-category-dialog` «Gestionar categorías»: lista de categorías con `name` (editable), **slug técnico en inglés** (`^cat_[a-z0-9_]+$`), autogenerado por transliteración ASCII del nombre visible (ALG-E04) y siempre editable, con placeholder/hint en español «ej.: `cat_photography`» —la validación garantiza solo el formato ASCII, la redacción en inglés la revisa el usuario—, selector `modalType` y badge «Sistema»; botones «Guardar»/«Eliminar»; eliminar personalizada muestra confirmación en español con el recuento de experiencias que se reasignarán a «Retos y Otros»; en las de sistema el botón «Eliminar» está deshabilitado |
| UI-E06 | Pestañas `#experiences-tab-list` («Lista») y `#experiences-tab-map` («Mapa y Países») con `role="tablist"`/`aria-selected` (patrón de las pestañas de `movies`); el mapa renderiza `WORLD_MAP_PATHS` en un `<svg>` con `<path data-country="XX">`, clase `is-visited` en los visitados y `aria-disabled` en el resto |
| UI-E07 | Atlas `#experiences-flags`: cuadrícula de banderas `<img>` con nombre en español; no visitadas con la clase `.flag--unvisited` (`filter: grayscale(100%); opacity: 0.45;`, `aria-disabled="true"`, sin clic) y visitadas `.flag--visited` (`filter: none; opacity: 1;`); `#experiences-flag-search` (búsqueda instantánea en cliente) y `#experiences-flag-filter` («Todos»/«Visitados»/«Pendientes») |
| UI-E08 | Modal `#experiences-country-dialog`: bandera a color, nombre del país en español, «{tripCount} viajes realizados», chips de ciudades, «{totalDays} días» y «{totalCost}» en euros `es-ES`, más lista clicable de viajes con título, ciudad, fechas, compañeros, puntuación y foto; pulsar un viaje cierra el modal y abre `#experience-dialog` en modo edición |
| UI-E09 | Modal `#experiences-roulette-dialog`: controles de categoría y presupuesto máximo opcional, zona de animación (~1.2 s, clase `.roulette--spinning`) y resultado con título, categoría, coste y ubicación; botones «Volver a girar», «Ver / Editar» y «Marcar como realizada»; sin pendientes ⇒ mensaje en español «No hay experiencias pendientes para la ruleta» |
| UI-E10 | Panel `#experiences-stats` con dos bloques: «Viajes» — «{done} realizados · {pending} pendientes», «{countriesVisited} países visitados ({worldPercent}%)», «{distinctCities} ciudades», «{totalDays} días», «País más visitado: {topCountry}»; «Conciertos» — «{attended} asistidos · {pending} pendientes ({pendingWithTicket} con entrada · {pendingWithoutTicket} sin entrada)», «Artista más visto: {topArtist}» y «{ticketsCost} en entradas», todo con `Intl` `es-ES` |

## 9. Algoritmos

| ID | Función | Especificación |
|---|---|---|
| ALG-E01 | `normalizeExperience` / `normalizeExperienceCategory` / `computeDaysCount` (puros) | Copia con defectos para que filtros, stats y render nunca vean `undefined`/`NaN`: `title ?? ""`, `categoryId ?? "cat_challenges_other"`, `modalType ?? "general"` (solo si está en el union), `status` según «status legado» (abajo), fechas `?? null`, `daysCount` recalculado, `cost ?? null`, `currency ?? "EUR"`, `rating ?? null`, `companions ?? null`, `notes ?? null`, `imageUrl ?? null`, `isRepeatable ?? false`, `travelData ?? null`, `concertData ?? null` (con `artists ?? []` y `ticketStatus ?? "pending_ticket"`), `createdAt ?? updatedAt ?? null`. **Compatibilidad legado (D-E11)**: si `status` falta y existe el booleano `done` ⇒ `status = done ? "done" : "wishlist"`; si falta `startDate` y existe `date` ⇒ se copia (normalizado a `YYYY-MM-DD`); si falta `notes` y existe `description` ⇒ se copia; los campos legados originales se conservan. `computeDaysCount`: nulo si falta `startDate`; si falta `endDate` ⇒ `1`; si ambos ⇒ días **inclusive** `((end - start) / 86400000) + 1` con `end >= start`, y `end < start` ⇒ `null` (el cliente avisa en español) |
| ALG-E02 | `searchCities(query)` | `query.trim().length < 2` ⇒ `[]` sin red. `GET https://geocoding-api.open-meteo.com/v1/search?name=…&count=6&language=es&format=json` (AbortSignal de 8 s); `results` ausente ⇒ `[]`; `country_code` se sube a MAYÚSCULAS; se descartan campos no numéricos en `lat`/`lon`. Cualquier rechazo/timeout ⇒ lanza error tipado `GEOCODING_UNAVAILABLE` y la vista muestra el **fallback manual** (campos de ciudad/país/código libres) sin bloquear el guardado (AC-E04) |
| ALG-E03 | `searchArtists(query)` | `query.trim().length < 2` o `!isDiscogsConfigured()` ⇒ `[]` sin petición. Si no, `GET ${discogsBaseUrl()}/database/search?type=artist&q=…` (AbortSignal de 8 s), mapea `results[]` filtrando `type === "artist"` a `{ id: String(r.id), name: r.title, source: "discogs", imageUrl: r.thumb \|\| r.cover_image \|\| null }` (máx. 8, dedupe por `id`). Rechazo o error de red ⇒ devuelve `[]` y la vista ofrece `buildManualArtist(name)` (`{ id: null, name, source: "manual", imageUrl: null }`) sin error rompiente (AC-E05) |
| ALG-E04 | `seedExperienceCategories` / `upsert…` / `delete…` (repo) | **Seed idempotente**: lee la subcolección y solo crea con `setDoc` las 6 de DB-E01 que falten (nunca modifica ni borra existentes); 2ª ejecución ⇒ 0 escrituras. **Alta**: `isValidCategorySlug(id)` (`^cat_[a-z0-9_]+$`) con `throw` en español y **cero escrituras** si falla; id existente `isSystem:true` ⇒ rechazo «Ese identificador pertenece a una categoría del sistema»; si existe y es personalizada, o no existe ⇒ upsert de `name`/`modalType` + `updatedAt`. **Autogeneración de slug (vista, UI-E05)**: `slugify(name)` = NFD → quitar marcas diacríticas → minúsculas → `[a-z0-9 ]` conservado y cualquier otro carácter → `_` → colapsar/guardar bordes de `_` → anteponer `cat_` si no empieza por él; si el resultado fuera solo `cat_` ⇒ aviso en español pidiendo un slug (p. ej. `cat_photography`) sin escrituras. La validación `^cat_[a-z0-9_]+$` garantiza solo el formato ASCII, la redacción en inglés es responsabilidad del usuario (campo editable). **Renombrar**: cualquier categoría, solo cambia `name` + `updatedAt`. **Borrar**: solo `isSystem:false`; en un `writeBatch` reasigna `categoryId: cat_challenges_other` en todas las experiencias afectadas (recuento devuelto como `reassigned`) y borra el doc; intento de borrar de sistema ⇒ rechazo en español sin escrituras |
| ALG-E05 | Consultas, filtros, orden (repo puro + estado puro) | **Servidor** (`listExperiences`): sin filtros ⇒ colección completa; solo `status` ⇒ `where("status","==",s)` + `orderBy("startDate","desc")` (índice 2); solo `categoryId` ⇒ `where("categoryId","==",c)` + `orderBy("startDate","desc")` (índice 3); ambos ⇒ dos `where` de igualdad sin `orderBy` (índice 1) y orden posterior en cliente. **Cliente siempre**: `query` (NFD sin tildes, minúsculas) sobre `title` + `travelData.city` + `travelData.country` + `concertData.artists[].name` + `concertData.venue` + `companions` + `notes`; `ticketStatus` (igualdad); orden `date` (`startDate` nulos al final), `rating` (desc), `cost` (desc, nulos al final), `recent` (`createdAt` desc, **clave por defecto**); `dir` por defecto **`desc` en las 4 claves**; desempate estable por `title` con `Intl.Collator("es-ES")`. Búsqueda con debounce de 300 ms en la vista (D-E08) |
| ALG-E06 | `computeExperienceStats(items)` (puro) | **Eje único: `status`** para todos los totales (sin dobles recuentos). **Viajes**: `done`/`pending` contando `modalType==="travel"`; países visitados = `getVisitedCountryCodes` (viajes `done` con `travelData.countryCode` no nulo, dedupe en mayúsculas); `worldPercent = round(visited / WORLD_COUNTRY_COUNT * 100)`; ciudades distintas = `city` no vacía de viajes `done` normalizada (NFD) dedupe; `totalDays` = suma de `daysCount` sobre viajes `done` (null ⇒ 0); `topCountry` = mayor `tripCount`, empate ⇒ `Intl.Collator("es-ES")` por nombre. **Conciertos**: `attended` = nº de experiencias con `concertData != null && status === "done"`; `pending` = `concertData != null && status === "wishlist"` (mutuamente excluyentes con `attended`); desglose **exhaustivo** de `pending` por `ticketStatus`: `pendingWithTicket` = `ticketStatus !== "pending_ticket"` y `pendingWithoutTicket` = `ticketStatus === "pending_ticket"` (un `attended` heredado en un pendiente —imposible por ALG-E07— contaría como «con entrada»); `topArtist` = mayor recuento de `concertData.artists[].name` **solo sobre conciertos `done`** («visto en directo»; si no hay ninguno ⇒ null), empate ⇒ collator; `ticketsCost` = suma de `cost != null` de **todas** las experiencias con `concertData`. Dinero siempre con `Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"})` |
| ALG-E07 | Transiciones de estado (`setExperienceStatus`) | `status` solo `wishlist\|done`. Al pasar a `done`: `rating` **opcional** —si el usuario lo fija debe estar en 1-10, si venía `null` se guarda `null` sin aviso bloqueante—, `daysCount` recalculado, y si es concierto ⇒ `concertData.ticketStatus = "attended"` (invariante D-E06). Al volver a `wishlist`: si `isRepeatable === false` se limpia `rating` (vuelve a `null`) manteniendo fechas; si `isRepeatable === true` **se conservan** `rating`, `startDate`, `endDate` y `daysCount` (historial de la última realización) y solo cambia `status`; en conciertos, si `ticketStatus === "attended"` se rebaja a `"ticket_bought"` (D-E06) para que los pendientes queden siempre partido `ticket_bought`/`pending_ticket`; cualquier otro `ticketStatus` se conserva. Toda escritura renueva `updatedAt`. Idempotente: fijar el mismo estado ⇒ no-op de datos salvo `updatedAt` |
| ALG-E08 | Mapa, banderas y resúmenes de país (puros) | `getVisitedCountryCodes`: `Set` de `travelData.countryCode` (mayúsculas, no nulos) de experiencias `travel` con `status==="done"`, devuelto como array ordenado. Clases: código visitado ⇒ `.is-visited` en el `<path>` y `.flag--visited` (`filter: none; opacity: 1;`, clicable); no visitado ⇒ sin resaltar y `.flag--unvisited` (`filter: grayscale(100%); opacity: 0.45;`, `aria-disabled="true"`, sin handler de apertura). `deriveCountrySummaries`: para cada código visitado agrega sus viajes `done` ⇒ `tripCount`, `cities` distintas ordenadas con collator `es-ES`, `totalDays` (suma `daysCount`, null ⇒ 0), `totalCost` (suma `cost != null`) y `experiences` ordenadas por `startDate` desc; países sin viajes no generan entrada |
| ALG-E09 | Ruleta (puro + vista) | `computeRoulettePool`: de los `status==="wishlist"` aplica `categoryId` («all» = sin filtro) y `maxBudget` (`cost != null && cost <= maxBudget`; `cost: null` se excluye solo cuando hay presupuesto); pool vacío ⇒ `null` en la vista con mensaje en español. `pickRandomExperience(pool, random = Math.random)`: índice `Math.floor(random() * pool.length)` con `random` inyectable (tests sin azar real). Vista: al girar lanza la animación ~1200 ms (clase `.roulette--spinning`); si `window.matchMedia("(prefers-reduced-motion: reduce)").matches` ⇒ **0 ms**, resultado inmediato; al terminar muestra el elegido y habilita «Volver a girar» (re-pick **determinista**: nuevo `pickRandomExperience` sobre el pool **excluyendo el resultado actual si `pool.length > 1`**; con `pool.length === 1` devuelve el mismo), «Ver / Editar» (abre `#experience-dialog`) y «Marcar como realizada» (`setExperienceStatus(id,"done")`, cierra el modal y refresca lista/stats/mapa) |
| ALG-E10 | `migrateLegacyExperiences(uid)` (repo, idempotente) | Recorre `users/{uid}/experiences` y para cada doc **sin `status`** con booleano `done` aplica en `writeBatch`: `status = done ? "done" : "wishlist"`, `startDate` desde `date` (normalizado a `YYYY-MM-DD`; `date` ausente ⇒ se queda `null`), `notes` desde `description` (si `notes` falta), `modalType: "general"` y `categoryId: "cat_challenges_other"` si faltan, `updatedAt` = hoy; los campos legados `done`/`date`/`description` **se conservan** (no destructivo). Docs ya con `status` ⇒ se saltan. 2ª ejecución ⇒ `migrated: 0` (0 escrituras). Se invoca desde la vista tras el seed de categorías (precedente `renameLegacyGamesCategory`, D-E11); mientras exista un doc sin `status`, `normalizeExperience` (ALG-E01) lo deriva igual para que la lista no lo muestre mal |

## 10. Decisiones

| ID | Decisión |
|---|---|
| D-E01 | Dos colecciones nuevas planas bajo `users/{uid}`: `experiences` y `experience_categories`; sin subcolecciones dentro de una experiencia (no hay notas ni fotos en colección propia) |
| D-E02 | Los `name` del seed se escriben con tildes correctas — «Gastronomía» y «Deporte y Espectáculos» — según la regla estricta de idioma (REQ-C3); los IDs siguen siendo ASCII `cat_gastronomy` / `cat_sports_shows` |
| D-E03 | `modalType` se guarda **también** en cada experiencia (copia denormalizada de su categoría): el detalle/edición elige formulario y las estadísticas agrupan sin hacer join con el catálogo; si el usuario cambia el `modalType` de una categoría, solo afecta a las altas futuras |
| D-E04 | Banderas por URL pública `https://flagcdn.com/w80/{code}.png` (gratuita, sin clave, HTTPS) y mapa SVG propio con paths simplificados empaquetados en `worldCountriesData.js`: sin Leaflet/Mapbox ni dependencias de pago, sin build step |
| D-E05 | `isRepeatable` no añade campo de historial: al volver a `wishlist` conserva los campos de realización (`rating`, fechas, `daysCount`) si es repetible y los limpia (solo `rating`) si no lo es; el «historial» es el propio documento y su `updatedAt` (ALG-E07) |
| D-E06 | Invariante de concierto con **eje único `status`** en las stats (ALG-E06): marcar `status:"done"` fuerza `ticketStatus:"attended"` (un concierto realizado se asistió) y revertir a `wishlist` rebaja `attended → ticket_bought`, de modo que todo pendiente queda en `ticket_bought` o `pending_ticket` (partición exhaustiva, sin dobles recuentos); el `ticketStatus` sigue siendo editable en el modal para los otros dos valores |
| D-E07 | Solo dos redes nuevas, ambas ya contempladas: Open-Meteo (pública, sin clave) y Discogs **siempre** a través del worker existente (`discogsBaseUrl()` reexportado desde `js/vinyls/vinylsApiClient.js`, jamás `api.discogs.com` directo); cero cambios en `js/vinyls/*`, `js/config.js` y `js/firebase.js` |
| D-E08 | Estrategia de consulta híbrida: en servidor solo las 3 combinaciones de DB-E02 (nada de `orderBy` adicional); búsqueda por texto, `ticketStatus` y órdenes `rating`/`cost`/`recent` siempre en cliente; debounce 300 ms en la búsqueda |
| D-E09 | Moneda única: `cost` se guarda con `currency:"EUR"` y todo el resumen, el mapa y la ruleta formatean en euros `es-ES` |
| D-E10 | `imageUrl` admite URL `http(s)` o Data URL con **techo exacto de 120·1024 bytes (122880)**: `bytes <= 120 * 1024` se acepta (borde incluido) y cualquier exceso se rechaza en cliente con aviso en español, para mantener el documento muy por debajo del límite de 1 MB de Firestore |
| D-E11 | La colección `experiences` es **preexistente** (match de `firestore.rules:302` con el esquema legado `title`/`description`/`date`/`done`): en lugar de ignorar o rechazar esos docs, se migra de forma idempotente y no destructiva con `migrateLegacyExperiences` (ALG-E10), precedente directo de `renameLegacyGamesCategory` (wishlist D-W02); mientras tanto, la normalización (ALG-E01) deriva `status`/`startDate`/`notes` para que la lectura sea correcta sin migrar |

## 11. Criterios de aceptación (Given-When-Then)

| ID | Criterio |
|---|---|
| AC-E01 | **Given** un usuario `allowed` que entra por primera vez en Experiencias, **when** la vista lista categorías, **then** ve las 6 de seed con IDs exactos (`cat_travel`, `cat_concerts`, `cat_routes`, `cat_gastronomy`, `cat_sports_shows`, `cat_challenges_other`), nombres en español acentuado («Viajes», «Conciertos y Festivales», «Rutas y Aventuras», «Gastronomía», «Deporte y Espectáculos», «Retos y Otros»), `modalType` correcto y `isSystem` según DB-E01, y una segunda entrada ejecuta 0 escrituras |
| AC-E02 | **Given** el modal «Gestionar categorías», **when** se crea una con id `cat_photography`, `modalType:"general"` y nombre «Fotografía» (slug autogenerado por transliteración ASCII y editado a inglés), otra con id `Fotografía 2`, y se intenta eliminar `cat_travel`, **then** la primera se guarda, la segunda muestra el aviso en español sin escribir nada y el intento de borrar `cat_travel` es rechazado sin escrituras; **when** se elimina `cat_routes` con 2 experiencias, **then** ambas quedan con `categoryId:"cat_challenges_other"` y el doc `cat_routes` desaparece |
| AC-E03 | **Given** la vista con las 6 categorías, **when** se pulsa «Nueva experiencia» con categoría `cat_travel`, luego con `cat_concerts` y luego con `cat_routes`, **then** `#experience-dialog` renderiza respectivamente el formulario de viaje, el de concierto y el general, con sus campos de DB-E01/contrato 4.1 |
| AC-E04 | **Given** el formulario de viaje, **when** se escribe «Barcel» en `#experience-city-search` con red disponible, **then** aparecen hasta 6 sugerencias de Open-Meteo y al elegirla se rellenan `city`, `country`, `countryCode` en mayúsculas, `lat` y `lon`; **when** la API falla, **then** se ofrece el fallback manual, no hay error rompiente en consola y el viaje se puede guardar igualmente; al elegir fechas del 2026-03-10 al 2026-03-15, `daysCount` muestra `6` |
| AC-E05 | **Given** el formulario de concierto con el proxy configurado, **when** se busca «Rosalía» en `#experience-artist-search`, **then** aparecen sugerencias de Discogs con `source:"discogs"` y se pueden añadir varias con chip individual; **when** el proxy falla o no está configurado, **then** el alta manual crea `{ id: null, source: "manual" }` sin error rompiente; el `ticketStatus` guardado refleja la etiqueta elegida («Sin entrada»/«Entrada comprada»/«Asistido») |
| AC-E06 | **Given** el formulario general, **when** se crea una experiencia con `isRepeatable:true`, título «Clase de cerámica» y coste `30`, y se marca realizada con puntuación `9`, luego se vuelve a «Por hacer», **then** se conservan `rating:9`, fechas y `daysCount`, y al marcarla realizada de nuevo se actualiza la fecha sin perder el documento; **given** otra con `isRepeatable:false`, **when** se revierte, **then** `rating` vuelve a `null` |
| AC-E07 | **Given** el modal en edición, **when** se guarda sin `title` o con `rating: 12`, **then** aparece aviso en español, no se escribe nada y el modal sigue abierto; **when** `imageUrl` es un Data URL de exactamente 120·1024 bytes, **then** se acepta (borde incluido) y con 130 KB se rechaza con aviso en español |
| AC-E08 | **Given** 3 viajes `done` (Francia ×2, Japón ×1) y 2 pendientes (Italia, Alemania), **when** se abre «Mapa y Países», **then** Francia y Japón tienen la bandera en color (`filter: none; opacity: 1;`) y el `<path>` con `.is-visited`, mientras Italia y Alemania muestran bandera `grayscale(100%)` con `opacity 0.45` y `aria-disabled`; al buscar «ita» con filtro «Pendientes» solo se lista Italia y su bandera no abre modal; al filtrar «Visitados» solo Francia y Japón |
| AC-E09 | **Given** las 3 experiencias realizadas anteriores, **when** se pulsa la bandera de Francia (o su path en el mapa), **then** `#experiences-country-dialog` muestra bandera a color, «Francia», «2 viajes realizados», las ciudades distintas, la suma de días y el gasto total en euros `es-ES`, y la lista de los 2 viajes con título, ciudad, fechas, compañeros, puntuación y foto; al pulsar uno, el modal se cierra y `#experience-dialog` abre ese viaje en modo edición |
| AC-E10 | **Given** 2 viajes realizados (5 y 3 días, países distintos, 1 pendiente) y 1 ciudad repetida, **when** se calculan las estadísticas de viajes, **then** muestra «2 realizados · 1 pendientes», «2 países visitados (…)» con el % redondeado, «1 ciudad» (deduplicada), «8 días» y el país más visitado correcto |
| AC-E11 | **Given** 4 conciertos: #1 `status:"done"` con artistas «A» y coste 25, #2 `status:"done"` con artistas «A» y coste 40, #3 `status:"wishlist"`+`ticket_bought` con artistas «B» y coste 30, #4 `status:"wishlist"`+`pending_ticket` con artistas «B» y coste `null`, **when** se calculan las estadísticas de conciertos, **then** muestra «2 asistidos · 2 pendientes (1 con entrada · 1 sin entrada)» (eje único `status`, sin dobles recuentos), «Artista más visto: A» (solo sobre `done`) y «95,00 € en entradas» |
| AC-E12 | **Given** 4 pendientes con costes 80 €, 120 €, 500 € y uno sin coste (`null`), **when** se abre «Modo Ruleta», se elige categoría «Todas» y presupuesto `150`, **then** el pool es exactamente `[80 €, 120 €]` (500 € y `null` excluidos); la animación dura ~1.2 s y el resultado es un pendiente elegible con los 3 botones activos; **given** `prefers-reduced-motion: reduce`, **when** se pulsa «Girar», **then** el resultado aparece sin animación y «Volver a girar» excluye el resultado actual mientras el pool tenga más de 1; «Marcar como realizada» pone el estado en `done`, refresca lista/stats/mapa y el pendiente desaparece de la ruleta |
| AC-E13 | **Given** el repo tras implementar, **when** se carga la app, **then** `#nav-experiences` existe con «Experiencias», al pulsarlo se muestra `#experiences-section` de forma excluyente con las 6 secciones previas, `#app-empty` desaparece y el botón «Modo Ruleta» solo es visible en esta sección |
| AC-E14 | **Given** 6 experiencias mezcladas (viaje/país, concierto con artista y recinto, general con notas), **when** se combinan filtros (estado `done` + categoría `cat_concerts` + `ticketStatus:"attended"` + búsqueda «estadio») y se ordena por `cost`, **then** solo aparecen las que cumplen todo, los `cost:null` van al final y cambiar el orden a «reciente» reordena por `createdAt` desc |
| AC-E15 | **Given** reglas desplegadas, **when** el usuario B intenta leer o escribir `users/A/experiences/…` o `users/A/experience_categories/…`, **then** Firestore deniega; **when** el usuario A escribe un doc con `cost:null` o `travelData:null`, **then** no se bloquea; **when** se revisa `firestore.rules`, **then** el `match /experiences/{itemId}` preexistente (`firestore.rules:302`) está byte a byte intacto, el único match nuevo `match /experience_categories/{categoryId}` usa exactamente `allow read, write: if isAllowedUser() && isOwner(userId);` sin ninguna `isValid*()` y ningún otro match previo cambió |
| AC-E16 | **Given** `firestore.indexes.json`, **when** se revisa, **then** existen exactamente los 3 índices de DB-E02 con `collectionGroup:"experiences"` (`status`+`categoryId`, `status`+`startDate DESC`, `categoryId`+`startDate DESC`), sin duplicados y con el resto del fichero intacto |
| AC-E17 | **Given** el repo tras implementar, **when** se ejecuta `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"`, **then** todas las suites de `tests/experiences/` pasan y ningún fichero de `js/vinyls/`, `js/movies/`, `js/series/`, `js/games/`, `js/books/` ni `js/wishlist/` tiene diff |
| AC-E18 | **Given** los ficheros nuevos, **when** se inspeccionan, **then** están en UTF-8 sin BOM con tildes/enes correctas en toda la UI y documentación (`«Gastronomía»`, `«Modo Ruleta»`, `«¿Qué hacemos hoy?»`), mientras que identificadores, campos y valores internos son ingleses (`experiences`, `cat_travel`, `pending_ticket`, `startDate`); la suite `node --test --experimental-test-module-mocks "tests/experiences/*.test.mjs"` pasa en verde (waiver: no existe script `npm test` en `package.json`) y no se añaden dependencias |
| AC-E19 | **Given** un doc legado en `users/{uid}/experiences` con `{ title:"Viaje a Lisboa", description:"Puente en mayo", date:"2024-05-01", done:true }` y sin `status`, **when** se ejecuta `migrateLegacyExperiences`, **then** el doc queda con `status:"done"`, `startDate:"2024-05-01"` y `notes:"Puente en mayo"`, conserva `done`/`date`/`description`, y una segunda ejecución devuelve `migrated:0` sin escrituras; **given** el mismo doc sin migrar, **when** `normalizeExperience` lo procesa, **then** deriva `status:"done"` para que la lista no lo muestre como pendiente |

## 12. Calidad y riesgos técnicos

| ID | Especificación |
|---|---|
| NFR-E01 | Todos los ficheros nuevos en UTF-8 sin BOM con tildes/enes correctas; la suite `tests/experiences/` pasa en verde con `node --test --experimental-test-module-mocks` (waiver: no existe script `npm test` en `package.json`); sin dependencias nuevas ni build step. Tarea propietaria: aplicada fila a fila por T-E01..T-E20 y verificada al cierre por T-E21 (suite T-E20 + auditoría) |
| Q-E01 | Firmas reutilizadas verificadas en el repo: `discogsBaseUrl()` (`js/vinyls/vinylsApiClient.js:82`), `isDiscogsConfigured()` (línea 88) y `PROXY_URL` (`js/config.js:59`). Si una firma difiere al implementar, se adapta solo en `experiencesApiClient.js` sin tocar la biblioteca |
| Q-E02 | Índices: si falta alguno al desplegar, Firestore lo indica en el error de consulta; los 3 de DB-E02 cubren las combinaciones servidor de ALG-E05 y el resto de filtros/órdenes son de cliente (D-E08) |
| Q-E03 | Tests sin red real ni timers reales: `mock.module` de `js/firebase.js` (Firestore en memoria en `tests/experiences/helpers.mjs`, patrón `tests/wishlist/helpers.mjs`), `globalThis.fetch` simulado para Open-Meteo/Discogs, **doble de `window.matchMedia`** para `prefers-reduced-motion` (AC-E12) y **doble del `AbortSignal`/timer de 8 s** de las APIs (ALG-E02/ALG-E03) — capturando el `signal` pasado a `fetch` y resolviéndolo con el reloj del test—; la selección de la ruleta inyecta `random` (ALG-E09) para no depender de azar |
