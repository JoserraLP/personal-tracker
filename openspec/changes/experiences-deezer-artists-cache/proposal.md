# Proposal: experiences-deezer-artists-cache

- **Change ID**: `experiences-deezer-artists-cache`
- **Fecha**: 2026-12-31
- **Estado**: draft
- **Idioma**: es-ES (UTF-8 sin BOM; identificadores en inglés)

## 1. Por qué

El flujo de "Experiencias" necesita artists reales de Deezer para autocompletado de artista y perfil de artista (imagen, álbumes, vinilos y experiencias relacionadas). Hoy:

1. La llamada directa a `api.deezer.com` **no es viable desde el navegador** porque Deezer no envía `Access-Control-Allow-Origin`.
2. No existe cache persistente de "artistas recientes", por lo que cada consulta repite llamadas al proveedor y el autocompletado no es rápido ni offline-friendly.

La solución: usar el **Proxy Worker** ya existente como ruta primaria obligatoria y añadir una **cache `owner-only` en Firestore** (`recent_artists`) que alimenta autocompletado y perfil, combinando siempre resultados cache + remotos con deduplicación.

## 2. Proveedor de artistas

- **Ruta primaria obligatoria**: `Proxy Worker {PROXY_URL}/deezer/search/artist`.
- El deploy del Worker queda como **tarea externa pendiente** (fuera de este change, ver Riesgos).
- La llamada directa a `api.deezer.com` se documenta **solo como nota de alternativa futura** si Deezer habilita CORS en su API. No se implementa.

## 3. Alcance

### 3.1 Dentro de alcance (7 ficheros)

| Fichero | Cambio principal |
| --- | --- |
| `experiencesApiClient.js` | Normalización de la respuesta del proxy Deezer; contrato discriminado `ok`/`error`; manejo explícito de errores y 429 sin silencios. |
| `experiencesRepository.js` | CRUD `owner-only` de la cache `recent_artists` en Firestore. |
| `experiencesState.js` | Emparejamiento puro artista<->vinilos por **nombre normalizado** (minúsculas, sin acentos ni espacios extra), en tiempo de lectura. |
| `experiencesView.js` | Autocompletado con deduplicación cache + remoto. |
| `vinylsView.js` | Deduplicación de artistas en vistas de vinilos. |
| `app.js` | Integración del flujo cache/proveedor y perfil de artista con sus vinilos y experiencias relacionadas. |
| `firestore.rules` | Regla `owner-only` para la colección `recent_artists`. |

### 3.2 Verificación (sin código)

| Fichero | Acción |
| --- | --- |
| `index.html` | Solo **verificación de CSP**: `*.workers.dev` ya está permitido; confirmar que no hay bloqueo del proxy. |

### 3.3 Fuera de alcance

- Cualquier migración de `artistId` en vinilos antiguos: **explícitamente fuera de alcance**.
- Cambios al Proxy Worker o su deploy.
- Llamada directa a `api.deezer.com`.

## 4. Emparejamiento artista<->vinilo

- La relación se resuelve **únicamente por nombre normalizado en tiempo de lectura**: `normalize(name)` = minúsculas, sin acentos (NFD/diacríticos fuera), sin espacios extra (trim + colapso).
- No se escribe `artistId` en vinilos ni se backfillan datos antiguos.
- Ventaja: funciona con vinilos históricos sin migración. Límite: no distingue artistas homónimos (aceptado en este change).

## 5. Impacto

- **Datos**: nueva colección plana `recent_artists/{artistId}` (un documento por artista, con `ownerId` como campo).
- **Reglas**: nueva regla `owner-only` en `firestore.rules`.
- **UI**: autocompletado más rápido (cache-first, luego remoto), perfil de artista enriquecido con vinilos y experiencias relacionadas.
- **Tests**: nueva suite en `tests/experiences/` estilo `*.test.mjs` con `node --test --experimental-test-module-mocks` y `fetch` stub sin red real.

## 6. Riesgos

| # | Riesgo | Mitigación |
| --- | --- | --- |
| R1 | **Deploy del Proxy Worker pendiente**: sin `{PROXY_URL}` activo, el flujo remoto falla. | El cliente trata "proveedor no disponible" como estado explícito (`ok: false`), la UI degrada a cache-only y muestra aviso; no hay fallos silenciosos. |
| R2 | Deezer 429 (rate limit) desde el Worker. | El cliente expone `error.kind = "rate_limited"` con `retryAfter` si existe; backoff en cliente y mensaje al usuario. |
| R3 | Homónimos en emparejamiento por nombre. | Aceptado y documentado; sin migración de `artistId` en este change. |
| R4 | Divergencia entre reglas y repositorio (campos usados). | Contrato único de documento cache en `specs-delta.md`; tests de reglas y repositorio. |
| R5 | CSP de `index.html` bloquea el worker. | Verificación de CSP incluida como tarea (solo comprobación). |
