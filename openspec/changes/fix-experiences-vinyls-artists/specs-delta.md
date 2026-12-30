# Specs Delta: fix-experiences-vinyls-artists

- **Idioma**: es-ES (UTF-8 sin BOM, identificadores en inglés).
- **Base factual**: hallazgos confirmados (líneas citadas). Sin código en esta
  fase.
- **Nota de alcance**: `js/experiences/` **no tiene listado de vinilos propio**;
  el único acoplamiento con `js/vinyls/` es la reimportación de
  `isDiscogsConfigured()` / `discogsBaseUrl()` desde
  `js/vinyls/vinylsApiClient.js` (predicados `API-PX11`). Esta change no crea
  ningún catálogo de vinilos en experiences.

## 1. ADDED — Contrato de resultado discriminado en `searchArtists()`

### REQ-EFX-01 — Propagación de error tipado (antes: silencio)

`searchArtists()` en `js/experiences/experiencesApiClient.js:318-332` debe
eliminar el `catch { return []; }` y devolver un resultado discriminado
(`ok`/`error`). Un fallo del proxy de Discogs, de red o de parseo **nunca** se
representa como lista vacía.

```typescript
/** Códigos de error de la búsqueda de artistas (experiences). */
export type ArtistSearchErrorCode =
  | "NOT_CONFIGURED"   // isDiscogsConfigured() === false (sin PROXY_URL)
  | "NETWORK"          // fallo de red/timeout del Worker proxy
  | "HTTP_401" | "HTTP_403" | "HTTP_404" | "HTTP_429"
  | "PARSE";           // respuesta no JSON / payload inválido

/** Artista normalizado para la UI de experiences. */
export interface ArtistSearchItem {
  readonly id: string;          // id estable (discogs id o slug derivado)
  readonly name: string;        // nombre del artista
  readonly thumbUrl: string | null; // imagen pequeña o null
}

/**
 * Resultado discriminado de searchArtists (REQ-EFX-01, D-EFX-01).
 * `ok: true`  → resultados (posiblemente vacíos: búsqueda válida sin hits).
 * `ok: false` → fallo real con causa tipada y mensaje es-ES accionable.
 */
export type ArtistSearchResult =
  | { readonly ok: true;  readonly artists: readonly ArtistSearchItem[] }
  | {
      readonly ok: false;
      readonly error: ArtistSearchErrorCode;
      readonly message: string; // texto es-ES para UI-EFX-01
    };

/**
 * Busca artistas en Discogs a través del proxy unificado.
 * @param query texto libre; `ok:true` con 0 artistas si length < 2 (vacío real).
 * @throws nunca de forma silenciosa: todo fallo va en `ok:false`.
 */
export async function searchArtists(
  query: string,
): Promise<ArtistSearchResult>;
```

**D-EFX-01 (Decisión)**: resultado discriminado en el retorno en lugar de
`throw`, para que la capa vista pueda pintar el estado de error sin encadenar
`try/catch` sobre el cliente y sin perder el type narrowing de TS.

**ALG-EFX-01 (Mapeo de causas)**:

| Causa | `error` | Origen confirmado |
| --- | --- | --- |
| `PROXY_URL` vacío tras trim (`isDiscogsConfigured() === false`) | `NOT_CONFIGURED` | `vinylsApiClient.js:74-90` |
| `fetch` rechaza / timeout 10 s (AbortController) | `NETWORK` | patrón `requestJson`, `vinylsApiClient.js:304-340` |
| status 401/403 → 404 → 429 | `HTTP_401`/`HTTP_403`/`HTTP_404`/`HTTP_429` | `httpErrorCode`, `vinylsApiClient.js:257-262` |
| **cualquier otro status HTTP no listado arriba (p. ej. 500/502/503 del Worker)** | `NETWORK` | fallback explícito de este spec: no hay `HTTP_5XX`; todo status desconocido colapsa en `NETWORK` con mensaje genérico es-ES |
| body no JSON o sin `results`/payload inválido | `PARSE` | `vinylsApiClient.js:320-331, 506-517` |

**AC-EFX-01** — Given el proxy responde 500 (o la red cae),
When `searchArtists("Nina Simone")` se ejecuta,
Then devuelve `{ ok: false, error: "NETWORK", message }` y **no** lanza ni
devuelve `{ ok: true, artists: [] }`.

**AC-EFX-02** — Given `PROXY_URL` vacío,
When `searchArtists(...)` se ejecuta,
Then devuelve `{ ok: false, error: "NOT_CONFIGURED" }` sin llamar a `fetch`.

**AC-EFX-03** — Given la respuesta del proxy es JSON válido sin resultados,
When `searchArtists("artista inexistente")` se ejecuta,
Then devuelve `{ ok: true, artists: [] }` (vacío real, no error).

## 2. MODIFIED — Estados explícitos en la búsqueda de artistas (vista)

### REQ-EFX-02 — Carga / vacío / error visibles en `runArtistSearch()`

`experiencesView.js:3071` pasa a una máquina de estados explícita con
`try/catch/finally`; ningún camino deja la UI bloqueada ni confunde fallo con
vacío.

```typescript
/** Estados de la búsqueda de artistas (UI-EFX-01). */
export type ArtistSearchUiState =
  | { readonly phase: "idle" }
  | { readonly phase: "loading"; readonly query: string }
  | { readonly phase: "empty";   readonly query: string }
  | {
      readonly phase: "error";
      readonly query: string;
      readonly error: import("./experiencesApiClient.js").ArtistSearchErrorCode;
      readonly message: string;
    }
  | { readonly phase: "results"; readonly query: string;
      readonly artists: readonly import("./experiencesApiClient.js").ArtistSearchItem[] };
```

**UI-EFX-01 (Superficie)**: un solo contenedor de feedback bajo el input de
artista muestra **exactamente uno** de los estados `loading` (spinner/texto
"Buscando…" y botón/input en `disabled` + `aria-busy="true"`), `empty`
(`MESSAGES.artistEmpty`, estado actual), `error` (mensaje de
`ArtistSearchResult.message` con botón **Reintentar** que reejecuta la última
query) o `results` (lista normal). `role="status"` + `aria-live="polite"`.

**ALG-EFX-02 (Flujo de `runArtistSearch`)**:

1. `setLoading(true)` → `phase: "loading"`.
2. `try { const result = await searchArtists(query); … }`
3. `catch (unexpected)` → `phase: "error"` con `error: "NETWORK"` (defensivo:
   el contrato promete no lanzar, pero la vista nunca asume).
4. `finally { setLoading(false) }` → libera `disabled`/`aria-busy`
   **incondicionalmente**.

**AC-EFX-04** — Given una búsqueda en curso,
When `searchArtists` resuelve (éxito, vacío o error),
Then el input y el botón quedan reactivados exactamente una vez vía `finally`
(no queda ningún estado `loading` huérfano).

**AC-EFX-05** — Given `searchArtists()` resuelve con
`{ ok: false, error: "NETWORK", message }` (p. ej. proxy caído; el cliente
nunca lanza, D-EFX-01),
When `runArtistSearch()` termina,
Then el contenedor muestra `phase: "error"` con el `message` es-ES y el botón
Reintentar; `MESSAGES.artistEmpty` **no** se muestra.

**AC-EFX-12** — Given un fallo inesperado que escapa al contrato (el cliente
**lanza** pese a D-EFX-01, p. ej. defecto de código en `searchArtists`),
When `runArtistSearch()` ejecuta su `catch` defensivo (ALG-EFX-02 paso 3),
Then la UI muestra `phase: "error"` con `error: "NETWORK"`, el input/botón se
reactivan igualmente vía `finally`, y la app no rompe (sin excepción sin
capturar en consola).

**AC-EFX-06** — Given la misma búsqueda con `ok: true` y `artists: []`,
When `runArtistSearch()` termina,
Then se muestra `MESSAGES.artistEmpty` (`phase: "empty"`) y no hay banner de
error.

### REQ-EFX-03 — Guarda segura de `scheduleArtistSearch()`

`experiencesView.js:3060` no puede ser no-op silencioso: si
`debouncedArtistSearch` aún no existe, se inicializa perezosamente con la
misma config de debounce declarada en la vista (sin valores mágicos nuevos) y
la programación **siempre** se efectúa.

```typescript
/**
 * Programa la búsqueda debounced. Crea `debouncedArtistSearch` si aún no
 * existe (lazy init, idempotente). Nunca silencia: si algo falla, se
 * propaga o se surfacea por UI-EFX-01.
 */
export function scheduleArtistSearch(rawQuery: string): void;
```

**ALG-EFX-03 (Guarda)**: `if (debouncedArtistSearch === null) {
debouncedArtistSearch = createDebouncedArtistSearch(); }` antes de
programar; la creación usa la única fuente de delay existente en la vista.

**AC-EFX-07** — Given `debouncedArtistSearch === null` (orden de inicialización
alterado o primer uso),
When `scheduleArtistSearch("Miles Davis")` se ejecuta,
Then se crea el debounce, se programa la búsqueda y **no** hay no-op ni warning
silencioso.

**AC-EFX-08** — Given dos llamadas seguidas a `scheduleArtistSearch()`,
When la segunda llega dentro de la ventana de debounce,
Then la primera se cancela y solo se ejecuta una búsqueda (comportamiento
debounce intacto).

### REQ-EFX-04 — Migración de `bootstrap()` sin silencio

`experiencesView.js:1178-1181` registra el fallo de migración y lo surfacea
por una superficie propia, **no** reutiliza `UI-EFX-01` (cuya máquina de
estados exige un `ArtistSearchErrorCode` y el botón Reintentar de artista,
que no aplican a la migración).

**UI-EFX-02 (Superficie de migración)**: aviso no bloqueante y observable:

- Elemento con `id` fijo `experiences-migration-notice` y `role="alert"`.
- Estado observable binario: `hidden` (migración OK) ↔ visible con el texto
  `MESSAGES.migrationFailed` (mensaje es-ES genérico: "No se pudieron
  importar tus datos guardados. El resto de la pestaña sigue funcionando.";
  si no existe esa constante en la vista, se añade como nueva entrada de
  `MESSAGES`, sin modificar las existentes).
- No bloquea interacción: la pestaña completa queda operable con el aviso
  visible; el aviso se puede cerrar manualmente y **no** reaparece en la
  misma sesión tras cerrarse.
- El registro en consola del error original es adicional y obligatorio.

**AC-EFX-09** — Given una migración que rechaza,
When `bootstrap()` termina,
Then `#experiences-migration-notice` es visible con `role="alert"` y el texto
de `MESSAGES.migrationFailed`, el error original queda registrado en consola,
la pestaña sigue operable, y el aviso es descartable sin reaparecer en la
misma sesión.

## 3. VERIFIED (sin cambio) — Seguridad y configuración

### REQ-EFX-05 — Gate owner-only en `firestore.rules` (solo verificación)

**SEC-EFX-01**: `firestore.rules:394-396` mantiene
`match /experiences/{itemId} { allow read, write: if isAllowedUser() && isOwner(userId); }`
y `:408-410` el equivalente para `experience_categories`. Esta change **no
modifica reglas**; solo documenta la verificación.

**AC-EFX-10** — Given el fichero `firestore.rules` actual,
When se audita el bloque experiences,
Then ambas colecciones son owner-only (`isAllowedUser() && isOwner(userId)`)
y el diff de la change contiene **cero** líneas en `firestore.rules`.

### REQ-EFX-06 — Cliente Discogs compartido con vinyls (solo verificación)

**SEC-EFX-02**: el acoplamiento se limita a
`import { isDiscogsConfigured, discogsBaseUrl } from "../vinyls/vinylsApiClient.js"`
(predicados `API-PX11`, `vinylsApiClient.js:82-90`). El CSP de `index.html:9`
ya incluye `connect-src https://*.workers.dev` e `img-src https:`. No se
añaden referencias nuevas a catálogos/listados de vinilos dentro de
`js/experiences/` (verificado con grep; SC-EFX-08 en proposal).

**AC-EFX-11** — Given el árbol final de `js/experiences/`,
When se busca `vinyls` en el código,
Then las únicas ocurrencias son los imports de `isDiscogsConfigured`/
`discogsBaseUrl` (y/o su equivalente tras T-EFX-03); no existe ningún listado
o catálogo de vinilos en experiences.

**NFR-EFX-01**: el error visible no bloquea interacción: en `phase: "error"` el
input sigue editable y Reintentar reusa la última query sin recargar la página.
**NFR-EFX-02**: los mensajes de error son es-ES, accionables y sin detalles
técnicos internos (sin URLs ni stack traces en la UI).
**NFR-EFX-03**: cero regresiones en vinyls: `vinylsApiClient.js` sin cambios
funcionales (T-EFX-03 solo-evaluación; grep de consumidor actual de
`searchVinyls`/`fetchDiscogsRelease` como prueba).

## 4. Cobertura BDD resumida

| Criterio | Requisito | Fichero |
| --- | --- | --- |
| AC-EFX-01..03 | REQ-EFX-01 | experiencesApiClient.js |
| AC-EFX-04..06, AC-EFX-12 | REQ-EFX-02 | experiencesView.js |
| AC-EFX-07..08 | REQ-EFX-03 | experiencesView.js |
| AC-EFX-09 | REQ-EFX-04 | experiencesView.js |
| AC-EFX-10 | REQ-EFX-05 | firestore.rules (solo lectura) |
| AC-EFX-11 | REQ-EFX-06 | vinylsApiClient.js / experiences/* |
