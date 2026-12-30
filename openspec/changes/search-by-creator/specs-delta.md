# Specs Delta: search-by-creator

- **Change ID:** `search-by-creator`
- **Idioma:** es-ES (UTF-8 sin BOM), identificadores en inglés
- **Convención de IDs:** `REQ-SBC*` requisitos · `API-SBC*` contratos API/TS · `ALG-SBC*` algoritmos · `UI-SBC*` UI · `SEC-SBC*` seguridad · `AC-SBC*` criterios de aceptación BDD · `D-SBC*` datos · `NFR-SBC*` no funcionales

---

## 1. Data Contracts (referencia)

### `D-SBC-1` — Entidades locales (existentes, sin cambios de shape)

| Campo | Película | Serie | Libro | Vinilo | Tipo |
| --- | --- | --- | --- | --- | --- |
| campo de persona | `director` | `creator`, `director` | `author` | `artist` | `string \| null \| undefined` |

> **D-SBC-1a:** los campos pueden estar vacíos, `null` o `undefined`; el predicado debe tolerarlos sin lanzar.
> **D-SBC-1b:** la normalización es idéntica en los 4 stores: `String(value ?? "").trim().toLowerCase()`.

### `API-SBC-1` — Contrato TS del predicado local (ADDED)

```ts
/** Normalización compartida por todos los stores (D-SBC-1b). */
type Normalize = (raw: unknown) => string;

/**
 * Predicado de filtrado local por campo de persona.
 * Sustitución del matching actual por título únicamente.
 */
interface PersonFilterPredicate<T> {
  /** Campo entidad a comparar: "director" | "creator" | "author" | "artist". */
  field: keyof T & string;
  /** Query del usuario, sin normalizar. */
  query: string;
  /** true sii normalize(entity[field]) contiene normalize(query) como substring. */
  (entity: T): boolean;
}
```

### `API-SBC-2` — Contrato TS del cliente TMDB (MODIFIED)

```ts
interface TmdbSearchResult {
  /** Resultados por título (flujo actual, sin cambios). */
  byTitle: CatalogItem[];
  /** Resultados por persona tras fallback (vacío si no hubo fallback). */
  byPerson: PersonCatalogItem[];
}

/** Rol de la persona en la obra, explícito para poder asertar en los tests. */
type PersonRole = "director" | "creator";

interface PersonCatalogItem {
  personId: number;
  personName: string;
  /** Obras donde la persona consta como director o creador, con rol explícito. */
  works: Array<CatalogItem & { role: PersonRole }>;
}

/** Fallback obligatorio cuando byTitle no produce resultados atribuibles a persona. */
type SearchFn = (query: string) => Promise<TmdbSearchResult>;

// Ruta del fallback (media type application/json, misma base y proxy que hoy):
// GET {proxy}/tmdb/search/person?query={urlencoded}
```

---

## 2. Requirements Delta

### Área A — Filtrado local (`*State.js`)

#### REQ-SBC-1 (ADDED) — Filtrado por director en `moviesState.js`
La búsqueda/filtrado local de películas debe aceptar consultas que coincidan con el campo `director`, además del título actual.

- `ALG-SBC-1`: match = `normalize(movie.director).includes(normalize(query))`, case-insensitive substring, tras `D-SBC-1b`. Resultado = unión de coincidencias por título y por director (deduplicada por id de entidad).
- `SEC-SBC-1`: la query del usuario se trata solo como dato de comparación; nunca se interpola en HTML, URLs ni selectores (no hay llamadas con markup). La normalización no ejecuta código.
- `NFR-SBC-1`: filtrado en memoria sobre la colección ya cargada; sin llamadas de red.

**AC-SBC-1**
- **Given** una biblioteca local con la película "Inception" con `director: "Christopher Nolan"` y otra con `director: null`
- **When** el usuario busca `nolan` en Películas
- **Then** "Inception" aparece en resultados, la película con `director: null` no, y las búsquedas por título previas devuelven los mismos resultados que antes (no regresión).

**AC-SBC-2**
- **Given** la misma biblioteca
- **When** el usuario busca `  NOLAN  ` (espacios y mayúsculas) o una cadena vacía
- **Then** el filtro no lanza, aplica `trim` + `lowercase`; con query vacía el predicado no filtra (devuelve la colección sin cambios).

#### REQ-SBC-2 (ADDED) — Filtrado por creador y director en `seriesState.js`
La búsqueda/filtrado local de series debe aceptar consultas que coincidan con `creator` **o** `director`.

- `ALG-SBC-2`: match = `normalize(series.creator).includes(q) || normalize(series.director).includes(q)`, con `q = normalize(query)`; unión con coincidencias por título, deduplicada por id.
- `SEC-SBC-2`: mismo tratamiento de dato puro que `SEC-SBC-1`; sin interpolación dinámica de nombres de campo (el par de campos está en código, no llega del usuario).

**AC-SBC-3**
- **Given** la serie "Severance" con `creator: "Dan Erickson"` y `director: null`, y la serie "S1" con `creator: null` y `director: "Dan Erickson"`
- **When** el usuario busca `dan erickson` en Series
- **Then** ambas series aparecen (match por `creator` y por `director` respectivamente), cada una una sola vez (sin duplicados).

#### REQ-SBC-3 (ADDED, verificación) — Soporte existente en `booksState.js` / `vinylsState.js`
`booksState.js` (campo `author`) y `vinylsState.js` (campo `artist`) ya soportan búsqueda local por autor/artista. **No se modifica su lógica**; se añaden tests de verificación que congelen el comportamiento.

**AC-SBC-4**
- **Given** un libro con `author: "Ursula K. Le Guin"` y un vinilo con `artist: "Miles Davis"`
- **When** se busca `le guin` en Libros y `miles` en Vinilos
- **Then** cada elemento aparece exactamente una vez y las búsquedas por título siguen devolviendo los mismos resultados que antes.

### Área B — Catálogos externos (`*ApiClient.js`)

#### REQ-SBC-4 (ADDED) — Fallback `/search/person` en el cliente `tmdb`
Cuando la búsqueda por título no devuelve resultados atribuibles a una persona, el cliente debe ejecutar el fallback a `/search/person` y resolver las obras dirigidas/creadas por la persona encontrada.

- `ALG-SBC-3` (pipeline, orden determinista):
  1. Búsqueda por título (flujo actual, sin cambios de contrato).
  2. Condición de fallback (única y determinista): `byTitle.length === 0`. Si `byTitle.length > 0` **nunca** hay fallback (aunque ningún resultado sea atribuible a persona). Con fallo de red o 5xx en la búsqueda por título no hay fallback (el error se propaga tal cual).
  3. `GET /search/person?query=…` (reutilizando proxy y CSP existentes; **sin claves nuevas ni dominios nuevos**).
  4. Por cada persona de la primera página de `/search/person` (cap fijo `PERSON_LIMIT = 5`), resolver obras donde la persona conste como `director` o `creator` (créditos existentes del cliente).
  5. Respuesta = `{ byTitle, byPerson }` según `API-SBC-2`.
- `SEC-SBC-3`: la query se codifica (`encodeURIComponent`) antes de alcanzar la URL del proxy; no se añaden cabeceras ni orígenes nuevos; el dominio de destino sigue siendo el ya autorizado por CSP. La respuesta externa se valida contra el DTO (`API-SBC-2`) antes de renderizar (no se inyecta HTML crudo).
- `NFR-SBC-2`: número de peticiones **exacto y determinista** por consulta con fallback activo: 1 (búsqueda por título) + 1 (`/search/person`) + min(personas en la primera página, `PERSON_LIMIT = 5`) peticiones de créditos → total máximo 7. Sin fallback: exactamente 1 petición (la de título). No se hacen peticiones en bucle más allá de la primera página.

**AC-SBC-5**
- **Given** una consulta `nolan` cuya búsqueda por título en TMDB devuelve 0 resultados, y `/search/person` que devuelve a "Christopher Nolan" con créditos de dirección
- **When** el cliente ejecuta la búsqueda
- **Then** la respuesta incluye `byPerson` con cada obra de `works` portando `role: "director"` o `"creator"` (campo asertable del DTO `API-SBC-2`), la petición sale por el proxy/CSP existentes con la query URL-encoded, el total de peticiones es exactamente 1 + 1 + min(personas, 5) según `NFR-SBC-2`, y **no** se registran claves ni dominios nuevos.

**AC-SBC-6**
- **Given** (a) la búsqueda por título devuelve 1 o más resultados, (b) la búsqueda por título falla con error de red, (c) la búsqueda por título devuelve 0 resultados pero `/search/person` falla con error de red
- **When** se ejecuta la búsqueda
- **Then** en (a) NO se llama a `/search/person` (exactamente 1 petición, solo `byTitle`), en (b) el error se propaga tal cual sin fallback, y en (c) el error de `/search/person` se propaga tal cual (sin resultados parciales ni reintento).

#### REQ-SBC-5 (ADDED, verificación) — Consultas por autor/artista en `books` y `vinyls`
En `books` (`googleBooks` / `openLibrary`) y `vinyls` (`discogs` / `musicbrainz`) se **asegura/verifica** la construcción de consultas por `author` / `artist` con los parámetros correctos de cada proveedor. No se cambia el contrato de ningún cliente.

- `ALG-SBC-4`: entrada única y determinista — la **misma query del usuario** usada para la búsqueda por título se proyecta al parámetro de persona del proveedor (no hay entrada separada de artista/autor). Contrato de entrada: `type PersonQueryField = "author" | "artist"` sobre el valor normalizado de la query (URL-encoded).

  | Proveedor (área) | Parámetro/campo de persona | Forma de consulta |
  | --- | --- | --- |
  | `googleBooks` (books) | `q` con operador `inauthor:` | `q=inauthor:"{query}"` |
  | `openLibrary` (books) | `author` | `?author={query}` |
  | `discogs` (vinyls) | `artist` | `?artist={query}` |
  | `musicbrainz` (vinyls) | `query` con `artist:` | `?query=artist:"{query}"` |

  Si algún proveedor no soporta el campo, el test documenta el límite y no se modifica el contrato.

**AC-SBC-7**
- **Given** una consulta `ursula k. le guin` (libros) y `miles davis` (vinilos), cada una usada como query única del usuario
- **When** se construyen las consultas de catálogo
- **Then** cada proveedor recibe exactamente el parámetro/campo de `ALG-SBC-4` (googleBooks `q=inauthor:"…"`, openLibrary `author=…`, discogs `artist=…`, musicbrainz `query=artist:"…"`) con la query URL-encoded, sin parámetros inventados ni cambios de dominio.

### Área C — UI (`index.html`)

#### REQ-SBC-6 (MODIFIED) — Placeholders de búsqueda
Actualización **exclusiva** de los atributos `placeholder` de los inputs de búsqueda en las líneas `174, 211, 591, 628, 1734, 1777, 2316` de `index.html`. El texto refleja que se puede buscar por título **y** por director/creador o autor/artista según la sección.

- `UI-SBC-1`: textos objetivo por sección: Películas → `"Buscar por título o director…"`; Series → `"Buscar por título, creador o director…"`; Libros → `"Buscar por título o autor…"`; Vinilos → `"Buscar por título o artista…"`. Cada una de las 7 líneas objetivo (`174, 211, 591, 628, 1734, 1777, 2316`) debe mostrar **exactamente** el texto de la sección a la que pertenece su input (asignación determinista vía DOM: seccion del input → texto de esta tabla). La tabla línea→sección concreta se fija en `T2` durante la implementación y el test la aserta leyendo el atributo `placeholder` de cada input por su sección.
- `UI-SBC-2`: el diff en `index.html` debe tocar **solo** el valor de `placeholder` en esas 7 líneas: sin cambios en `id`, `class`, `type`, `data-*`, handlers ni otras líneas.
- `SEC-SBC-4`: los nuevos placeholders son texto estático en atributo HTML; sin interpolación de datos dinámicos.

**AC-SBC-8**
- **Given** `index.html` en su estado actual
- **When** se aplica el cambio
- **Then** las líneas 174, 211, 591, 628, 1734, 1777 y 2316 muestran el placeholder objetivo de su sección, y `git diff` no contiene ningún otro cambio en el fichero.

---

## 3. Matriz de trazabilidad

| Spec ID | Fichero(s) | Área |
| --- | --- | --- |
| REQ-SBC-1, ALG-SBC-1, SEC-SBC-1, NFR-SBC-1, AC-SBC-1/2 | `moviesState.js` | A |
| REQ-SBC-2, ALG-SBC-2, SEC-SBC-2, AC-SBC-3 | `seriesState.js` | A |
| REQ-SBC-3, AC-SBC-4 | `booksState.js`, `vinylsState.js` | A (verify) |
| REQ-SBC-4, ALG-SBC-3, SEC-SBC-3, NFR-SBC-2, AC-SBC-5/6 | TMDB ApiClient | B |
| REQ-SBC-5, ALG-SBC-4, AC-SBC-7 | books/vinyls ApiClients | B (verify) |
| REQ-SBC-6, UI-SBC-1/2, SEC-SBC-4, AC-SBC-8 | `index.html` | C |
| QA | `tests/` | D |
