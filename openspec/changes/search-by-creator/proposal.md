# Proposal: search-by-creator

- **Change ID:** `search-by-creator`
- **Fecha:** 2026-12-30
- **Estado:** draft
- **Idioma:** es-ES (UTF-8 sin BOM), identificadores en inglés

## 1. Por qué (Why)

La biblioteca personal permite hoy filtrar su contenido local y buscar en catálogos externos **solo por título** (o por autor/artista en determinados medios). Un usuario que recuerda "la película que dirigió X" o "la serie creada por Y" no puede encontrarla, porque:

- `moviesState.js` no aplica predicado de filtrado por `director` en su búsqueda/filtrado local.
- `seriesState.js` no aplica predicado de filtrado por `creator` ni por `director`.
- Los clientes de catálogos externos no explotan la búsqueda por persona en TMDB (`/search/person`) cuando la búsqueda por título no devuelve resultados atribuibles a la persona consultada.
- Los placeholders de la UI dicen "Buscar por título…", lo que induce a error: el usuario no sabe que (donde ya funciona) puede escribir un autor/artista.

## 2. Alcance (Scope)

El cambio cubre **4 secciones**:

### 2.1 Biblioteca local (`*State.js`)
- **ADD:** predicados de filtrado por `director` en `moviesState.js` y por `creator` + `director` en `seriesState.js` (case-insensitive, substring).
- **VERIFY:** `booksState.js` ya soporta búsqueda local por `author`; `vinylsState.js` ya soporta búsqueda local por `artist`. No se modifica su lógica: solo se garantizan tests de verificación (no regresión, contratos existentes intactos).

### 2.2 Catálogos externos (`*ApiClient.js`)
- **ADD:** en el cliente `tmdb`, **fallback** a `/search/person` cuando la búsqueda por título no produce resultados atribuibles a una persona; con los resultados de persona se resuelven las obras dirigidas/creadas (créditos de dirección/creación). Se reutilizan el **proxy y CSP existentes** (sin claves nuevas ni dominios nuevos).
- **VERIFY:** en `books` (`googleBooks` / `openLibrary`) y `vinyls` (`discogs` / `musicbrainz`) se asegura/verifica la construcción de consultas por `author` / `artist` (parámetros de query correctos por proveedor).

### 2.3 UI (`index.html`)
- **MODIFIED:** actualización **únicamente** de los placeholders de los inputs de búsqueda en las líneas exactas `174, 211, 591, 628, 1734, 1777, 2316`, para reflejar que se puede buscar por título **y** director/creador (películas/series) o autor/artista (libros/vinilos). Ningún otro atributo, clase ni handler se toca.

### 2.4 QA
- **ADD:** suite en `tests/` que verifica (a) el filtrado local por director/creador/autor/artista en los 4 stores, y (b) la construcción de consultas de catálogo, incluido el fallback `/search/person` de TMDB.

## 3. Impacto en ficheros (File Impact)

| Fichero | Acción | Resumen |
| --- | --- | --- |
| `moviesState.js` | MODIFIED | Predicado de filtrado por `director` en el pipeline local de búsqueda |
| `seriesState.js` | MODIFIED | Predicado de filtrado por `creator` y `director` en el pipeline local de búsqueda |
| `booksState.js` | VERIFY (no code change) | Tests que confirman filtrado local por `author` |
| `vinylsState.js` | VERIFY (no code change) | Tests que confirman filtrado local por `artist` |
| TMDB ApiClient | MODIFIED | Fallback `/search/person` reutilizando proxy/CSP existentes |
| Books ApiClient(s) | VERIFY | Consultas por `author` en googleBooks/openLibrary |
| Vinyls ApiClient(s) | VERIFY | Consultas por `artist` en discogs/musicbrainz |
| `index.html` | MODIFIED | Placeholders en líneas 174, 211, 591, 628, 1734, 1777, 2316 |
| `tests/` | ADDED | QA de filtrado local + construcción de consultas |

## 4. Criterios de éxito (Success Criteria)

1. `AC-SBC-1`…`AC-SBC-8` (ver `specs-delta.md`) pasan en CI.
2. Buscar "Nolan" en Películas devuelve las películas locales dirigidas por Nolan; buscar por su título sigue funcionando (no regresión).
3. Buscar creador/director en Series devuelve las series locales correspondientes.
4. Con resultados de título vacíos en TMDB, la consulta por persona activa `/search/person` y muestra obras dirigidas/creadas, sin nuevas claves ni dominios en proxy/CSP.
5. Los 7 placeholders de `index.html` muestran el texto acordado y ningún diff adicional en el fichero.
6. La auditoría `code-reviewer` no reporta defectos `CRITICAL`/`MAJOR` de testabilidad abiertos (resultado registrado en `T-final` de `tasks.md`).

## 5. Riesgos (Risks)

| ID | Riesgo | Prob. | Impacto | Mitigación |
| --- | --- | --- | --- | --- |
| `R-SBC-1` | Fragmentación de endpoints de persona en TMDB (versión/shape distinto entre movie/tv) | Media | Medio | Normalizar la respuesta de `/search/person` a un DTO intermedio antes de resolver créditos; tests por proveedor |
| `R-SBC-2` | Ruido en resultados al mezclar coincidencias de título y de persona | Media | Bajo | Prioridad determinista: título > persona; agrupar resultados por persona con etiqueta de rol |
| `R-SBC-3` | Rate-limit del proxy TMDB al encadenar person → créditos | Baja | Medio | Encadenar solo cuando la búsqueda por título devuelva 0 resultados atribuibles; cache de la sesión si ya existe |
| `R-SBC-4` | Desplazamiento de líneas en `index.html` (el número de línea deja de apuntar al placeholder) | Media | Bajo | Anclar el cambio al contenido exacto del placeholder; verificar el número de línea en el PR |
| `R-SBC-5` | Falsos positivos del filtro local (substring demasiado laxo, p. ej. "ann" dentro de "Joanna") | Baja | Bajo | Case-insensitive substring documentado como comportamiento; edge tests con cadenas vacías/espacios |
| `R-SBC-6` | Proveedores de books/vinyls con semántica de autor/artista distinta (OR vs AND de términos) | Baja | Bajo | Solo verificación: si un proveedor no soporta el campo, se documenta y no se cambia su contrato |

## 6. Fuera de alcance (Non-goals)

- No se añaden proveedores de catálogo, claves API ni dominios al proxy/CSP.
- No se refactoriza el pipeline de búsqueda ni el modelo de datos de ningún store.
- No se crean issues ni se modifica código de aplicación en esta fase (solo propuesta + specs + tasks).
