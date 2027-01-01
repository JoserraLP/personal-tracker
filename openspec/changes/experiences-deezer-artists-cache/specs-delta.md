# Specs Delta: experiences-deezer-artists-cache

- **Change ID**: `experiences-deezer-artists-cache`
- **Idioma**: es-ES (UTF-8 sin BOM; identificadores en inglés)
- Convención de IDs: `REQ-*` requisitos, `DB-*` datos, `SEC-*` seguridad, `API-*` contratos cliente, `UI-*` UI, `ALG-*` algoritmos, `AC-*` criterios de aceptación (BDD).

---

## 1. Proveedor Deezer vía Proxy Worker

### REQ-PROV-01 — Ruta primaria obligatoria (MODIFIED `experiencesApiClient.js`)

El cliente de Experiencias obtiene artistas **exclusivamente** vía `Proxy Worker {PROXY_URL}/deezer/search/artist?q=...&limit=...`. La llamada directa a `api.deezer.com` está prohibida en código; se documenta solo como alternativa futura si Deezer habilita CORS.

**API-PROV-01** — contrato del proxy (referencia, no código):

```
GET {PROXY_URL}/deezer/search/artist?q={query}&limit={limit}
-> 200 { data: DeezerArtist[] }        // DeezerArtist: { id: number, name: string, picture_medium?: string, ... }
-> 429 { error: { type: "quota", message?: string } }
-> 5xx | network error
```

**AC-PROV-01-a**
- Given un `query` válido y el Worker desplegado,
  When `searchArtists(query, limit)` se ejecuta,
  Then la petición va a `{PROXY_URL}/deezer/search/artist` y nunca a `api.deezer.com`.

**AC-PROV-01-b**
- Given el código del cliente,
  When se revisa `experiencesApiClient.js`,
  Then no existe ninguna URL `api.deezer.com` en código ejecutable (solo comentario/constante documental con etiqueta de alternativa futura).

### REQ-PROV-02 — Normalización y contrato discriminado sin silencios (ADDED `experiencesApiClient.js`)

Toda respuesta del proxy se normaliza a un contrato discriminado TypeScript:

```ts
type ArtistSearchResult =
  | { ok: true;  kind: "success"; artists: NormalizedArtist[] }
  | { ok: false; kind: "not_available" | "rate_limited" | "http_error" | "invalid_payload" | "aborted";
      status?: number; retryAfterMs?: number; message: string };

interface NormalizedArtist {
  artistId: string;      // String(Deezer.id)
  name: string;          // nombre tal cual de Deezer
  normalizedName: string;// ALG-NORM-01(name)
  imageUrl?: string;     // picture_medium si existe
  source: "remote";      // siempre "remote" en esta capa
}
```

Reglas:
- `ok: true` solo si `HTTP 200` y `data` es un array; cada elemento sin `id` numérico válido o sin `name` no vacío se descarta (si el resultado queda vacío pero la respuesta era válida, sigue siendo `ok: true` con `artists: []`).
- `429` → `ok: false, kind: "rate_limited"`, con `retryAfterMs` si el header `Retry-After` es numérico (segundos→ms).
- Error de red, timeout o abort → `ok: false, kind: "not_available"` / `"aborted"`; nunca un `catch` que devuelva `ok: true` vacío ni que se trague el error sin registrar (`console.warn` mínimo).

**AC-PROV-02-a**
- Given el proxy responde `200` con `{ data: [{ id: 13, name: "Eminem", picture_medium: "u" }, { id: "x", name: "" }] }`,
  When se normaliza la respuesta,
  Then `ok === true`, `artists.length === 1`, `artists[0] = { artistId: "13", name: "Eminem", normalizedName: "eminem", imageUrl: "u", source: "remote" }`.

**AC-PROV-02-b**
- Given el proxy responde `429` con header `Retry-After: "7"`,
  When se normaliza,
  Then el resultado es `{ ok: false, kind: "rate_limited", status: 429, retryAfterMs: 7000 }`.

**AC-PROV-02-c**
- Given el proxy responde `503`, o `fetch` lanza error de red,
  When se normaliza,
  Then el resultado es `{ ok: false, kind: "http_error" | "not_available", ... }` con `message` no vacío y `console.warn` registrado.

**AC-PROV-02-d**
- Given el proxy responde `200` con `{ data: "no-es-array" }`,
  When se normaliza,
  Then el resultado es `{ ok: false, kind: "invalid_payload" }`.

### REQ-PROV-03 — Sin backoff automático en esta fase

El cliente **no** reintenta automáticamente 429; propaga `retryAfterMs` a la capa de estado/UI (ver REQ-UI-02).

**AC-PROV-03-a**
- Given un `kind: "rate_limited"`,
  When el cliente termina `searchArtists`,
  Then no se ha emitido una segunda petición HTTP dentro del mismo ciclo; el retraso lo decide la UI.

---

## 2. Cache `recent_artists` en Firestore

### DB-CACHE-01 — Modelo de datos (ADDED)

Colección plana: `recent_artists` — un documento por artista (`artistId` como id de documento; `ownerId` como campo).

| Campo | Tipo | Regla |
| --- | --- | --- |
| `ownerId` | string | `== request.auth.uid` |
| `artistId` | string | requerido |
| `name` | string | nombre original Deezer |
| `normalizedName` | string | `ALG-NORM-01(name)` |
| `imageUrl` | string? | opcional |
| `usedAt` | timestamp | requerido, se actualiza en cada uso |
| `source` | string | `"remote"` \| `"manual"` |

Índices: `(ownerId asc, usedAt desc)`.

### SEC-CACHE-01 — Regla `owner-only` (ADDED `firestore.rules`)

```js
match /recent_artists/{artistId} {
  // `update` pasa OBLIGATORIAMENTE por la rama validada: si aparece en el primer `allow`,
  // Firestore une ambas condiciones con OR y anula la validación de campos.
  allow read, delete: if isOwner();
  allow create, update: if isOwner()
    && request.resource.data.ownerId == request.auth.uid
    && request.resource.data.artistId == artistId
    && request.resource.data.name is string
    && request.resource.data.name.size() > 0
    && request.resource.data.normalizedName is string
    && request.resource.data.usedAt is timestamp;
}
```

**AC-SEC-01-a**
- Given un usuario autenticado `uid=A`,
  When lee/escribe/borra `recent_artists/{id}` con `ownerId=A`,
  Then la operación está permitida.

**AC-SEC-01-b**
- Given un usuario autenticado `uid=B`,
  When intenta leer, escribir o borrar un doc de `recent_artists` con `ownerId=A`,
  Then la operación es denegada (`permission-denied`).

**AC-SEC-01-c**
- Given un doc `recent_artists/{x}` con `artistId="13"`,
  When un intento de escritura define `request.resource.data.artistId="99"`,
  Then la operación es denegada.

### REQ-REPO-01 — CRUD de cache (ADDED `experiencesRepository.js`)

API TypeScript del repositorio:

```ts
interface RecentArtistRecord { artistId: string; name: string; normalizedName: string; imageUrl?: string; usedAt: Timestamp; source: "remote" | "manual"; }

// Todas: filtros where("ownerId", "==", uid) — la regla lo exige igualmente.
getRecentArtists(uid: string, limit = 10): Promise<RecentArtistRecord[]>;            // orderBy usedAt desc
upsertRecentArtist(uid: string, artist: NormalizedArtist, now: Timestamp): Promise<void>;   // set merge en doc `recent_artists/{artistId}`
deleteRecentArtist(uid: string, artistId: string): Promise<void>;
```

- `upsertRecentArtist` usa `set(..., { merge: true })` sobre el doc `artistId`; en update, `usedAt` y los campos de identidad se refrescan (`name`, `normalizedName`, `imageUrl` si llega).
- Ningún método del repositorio expone lectura sin filtro de `ownerId`.

**AC-REPO-01-a**
- Given el usuario `uid=A` autenticado,
  When `getRecentArtists(A, 10)`,
  Then la query incluye `where("ownerId","==","A")` y `orderBy("usedAt","desc")` con límite 10.

**AC-REPO-01-b**
- Given un artista ya cacheado con `usedAt=T1`,
  When `upsertRecentArtist(A, artist, T2)` con `T2 > T1`,
  Then el doc `recent_artists/{artistId}` queda con `usedAt=T2` y sin duplicar documento.

**AC-REPO-01-c**
- Given un artista cacheado,
  When `deleteRecentArtist(A, artistId)`,
  Then el doc desaparece y una posterior `getRecentArtists` no lo incluye.

---

## 3. Emparejamiento por nombre normalizado

### ALG-NORM-01 — Normalización de nombre (ADDED `experiencesState.js`)

```ts
function normalizeName(raw: string): string {
  // 1) trim; 2) NFD + quitar diacríticos (/\p{Diacritic}/gu); 3) toLowerCase();
  // 4) colapsar secuencias de espacios a uno solo y trim final.
  // "  Ém inem  " -> "em inem"; "Beyoncé" -> "beyonce"; "AC/DC" -> "ac/dc" (no se tocan símbolos)
}
```

**AC-NORM-01-a**
- Given las entradas `"Beyoncé"`, `"beyonce"`, `" BEYONCÉ  "`,
  When `normalizeName` se aplica,
  Then las tres producen `"beyonce"`.

**AC-NORM-01-b**
- Given `"Måneskin"` y `"maneskin"`,
  When `normalizeName`,
  Then ambas producen `"maneskin"`.

### REQ-MATCH-01 — Emparejamiento puro en tiempo de lectura (ADDED `experiencesState.js`)

- La relación artista<->vinilos se resuelve **únicamente** comparando `normalizeName(vinyl.artist)` con `normalizeName(artist.name)` en tiempo de lectura.
- No se persiste `artistId` en vinilos ni se ejecuta migración/backfill sobre vinilos antiguos (**fuera de alcance explícito**).

```ts
type ArtistVinylMatch = { artist: NormalizedArtist; vinyls: Vinyl[]; relatedExperiences: Experience[] };
function matchVinylsByArtistName(artist: { name: string }, vinyls: Vinyl[], experiences: Experience[]): ArtistVinylMatch;
```

**AC-MATCH-01-a**
- Given un artista `"Måneskin"` y un vinilo con `artist: "MANESKIN "`,
  When `matchVinylsByArtistName`,
  Then el vinilo se incluye en `vinyls` (normalizados iguales).

**AC-MATCH-01-b**
- Given un vinilo con `artist: "Man eskin"` (espacio extra interior),
  When `normalizeName`,
  Then produce `"man eskin"` (colapso, no eliminación, de espacios internos) y **no** empareja con `"maneskin"`.

**AC-MATCH-01-c**
- Given un vinilo antiguo sin ningún campo de artista o con `artist: ""`,
  When el emparejamiento se ejecuta,
  Then el vinilo no se asigna a ningún artista y no se lanza error.

**AC-MATCH-01-d**
- Given la base de vinilos,
  When se revisa el código y los datos,
  Then no existe ninguna escritura de `artistId` en vinilos ni función de migración/backfill invocada en este change.

**AC-MATCH-01-e**
- Given un artista con nombre `"AC/DC"`,
  When se empareja con vinilos cuyo artista es `"acdc"` o `"ac dc"`,
  Then **no** empareja con ninguno de los dos: `normalizeName("acdc") = "acdc"` y `normalizeName("ac dc") = "ac dc"`, ambos distintos de `"ac/dc"` (los símbolos no se normalizan y los espacios no se eliminan).

---

## 4. Deduplicación cache + remoto en UI

### ALG-DEDUP-01 — Fusión de resultados (ADDED)

```ts
type CachedArtist = NormalizedArtist & { usedAt: Timestamp; source: "remote" | "manual" };

function mergeArtists(cache: CachedArtist[], remote: NormalizedArtist[], limit: number): NormalizedArtist[];
// Orden: 1) cache por usedAt desc (solo CachedArtist lo tiene); 2) remotos aún no vistos (por artistId), en orden de llegada.
// Clave de deduplicación: artistId (Deezer id, string). Si un remoto tiene el mismo artistId que uno cacheado,
// gana la versión cacheada (cache-first) salvo que la cacheada carezca de imageUrl y el remoto la traiga.
// Los CachedArtist con source "manual" participan igual y se devuelven como NormalizedArtist.
```

**AC-DEDUP-01-a**
- Given cache `[{ artistId:"13", name:"Eminem", usedAt:T1 }]` y remoto `[{ artistId:"13", name:"Eminem" }, { artistId:"117", name:"Dr. Dre" }]`,
  When `mergeArtists(cache, remote, 10)`,
  Then el resultado contiene 2 artistas y `artistId:"13"` aparece exactamente una vez (versión cacheada).

**AC-DEDUP-01-b**
- Given `limit: 1` con los mismos datos,
  When `mergeArtists`,
  Then solo se devuelve el artista cacheado (`"Eminem"`), que encabeza el orden.

### REQ-UI-01 — Autocompletado con deduplicación (ADDED `experiencesView.js`)

El autocompletado de artista en Experiencias:
1. Muestra resultados de `recent_artists` (cache) filtrados por `normalizedName.includes(normalizeName(q))` de inmediato.
2. Lanza `searchArtists(q)` al proxy en paralelo y fusiona con `ALG-DEDUP-01`.
3. Al **seleccionar** un artista (cache o remoto) llama a `upsertRecentArtist` (refresca `usedAt`).

**UI-AUTOCOMPLETE** — contrato:

```ts
type AutocompleteState =
  | { ok: true; status: "cache_only" | "cache_plus_remote"; options: NormalizedArtist[] }
  | { ok: false; status: "provider_unavailable"; message: string };
```

**AC-UI-01-a**
- Given el usuario escribe `"emi"` y la cache contiene `"Eminem"`,
  When se abre el autocompletado,
  Then `"Eminem"` aparece por cache antes de que responda el proxy y **sin** duplicarse cuando el remoto lo devuelva.

**AC-UI-01-b**
- Given el usuario escribe `"dr"`,
  When el proxy responde con `"Dr. Dre"` (no cacheado),
  Then el resultado remoto se añade al final de la lista y al seleccionarlo se hace `upsertRecentArtist` (el doc `recent_artists/{id}` pasa a existir con `usedAt=ahora`).

**AC-UI-01-c**
- Given el proxy caído (`kind: "not_available"`),
  When el autocompletado termina el ciclo,
  Then la UI muestra solo opciones de cache y un aviso no intrusivo "proveedor no disponible"; ningún error se traga en silencio (se registra `console.warn`).

### REQ-UI-02 — Estado visible ante 429 (ADDED `experiencesView.js`)

**AC-UI-02-a**
- Given una respuesta `rate_limited` con `retryAfterMs: 7000`,
  When la UI la recibe,
  Then muestra aviso de límite alcanzado y bloquea nuevas llamadas al proxy durante ~7 s (con tolerancia), usando resultados de cache en el ínterin.

### REQ-UI-03 — Perfil de artista (ADDED `experiencesView.js` / `app.js` / `vinylsView.js`)

El perfil de artista construido en `app.js` y renderizado en `experiencesView.js` / `vinylsView.js`:
1. Resuelve el artista por id cacheado o remoto.
2. Obtiene sus vinilos vía `matchVinylsByArtistName` (REQ-MATCH-01) y sus experiencias relacionadas: toda `Experience` cuyo campo `vinylId` referencia un vinilo de la lista emparejada (`vinylId` es el campo obligatorio de vínculo Experience<->Vinyl).
3. Muestra imagen (cache `imageUrl` o `NormalizedArtist.imageUrl`), vinilos y experiencias.

**AC-UI-03-a**
- Given un artista con 3 vinilos que emparejan por nombre y 2 experiencias cuyos `vinylId` referencian dos de esos vinilos,
  When se abre el perfil del artista,
  Then se muestran 3 vinilos y 2 experiencias, cada una una única vez.

**AC-UI-03-b**
- Given un artista cuya imagen está en cache pero no en la respuesta remota (o viceversa),
  When se abre el perfil,
  Then se muestra la imagen disponible; si ninguna existe, se muestra placeholder sin error.

**AC-UI-03-c**
- Given el mismo artista accesible desde `experiencesView` y `vinylsView`,
  When se renderiza en ambas vistas,
  Then los datos provienen del mismo estado (`experiencesState`) y no hay doble renderizado ni duplicados visuales de vinilos.

### REQ-APP-01 — Integración en `app.js` (MODIFIED)

`app.js` orquesta: inicialización de repositorio de cache, flujo autocompletado (REQ-UI-01), construcción del perfil (REQ-UI-03) y propagación del estado de error del proveedor a la UI (nunca `catch` silencioso).

**AC-APP-01-a**
- Given la app arranca con el Worker no desplegado (`{PROXY_URL}` inválido),
  When el usuario usa autocompletado o perfil,
  Then la app funciona en modo cache-only con aviso visible, y ninguna promesa queda sin manejar (`unhandledrejection` = 0 en tests).

---

## 5. Verificación CSP (`index.html`)

### REQ-CSP-01 — Verificación sin cambio (ADDED)

**AC-CSP-01-a**
- Given `index.html`,
  When se revisa la directiva `connect-src` de la CSP,
  Then `*.workers.dev` (o el dominio equivalente de `{PROXY_URL}`) está permitido; si no lo está, se registra como hallazgo de tarea, no se edita código en este change.

---

## 6. Tests

### REQ-TEST-01 — Suite `tests/experiences/` (ADDED)

- Ficheros estilo `*.test.mjs` ejecutados con `node --test --experimental-test-module-mocks`.
- `fetch` siempre stub (módulo mock); **ninguna red real** en tests.
- Casos mínimos: normalización de respuesta (200/429/503/payload inválido), reglas owner-only (simulación), CRUD repositorio, normalización de nombres (acentos/espacios), emparejamiento, deduplicación cache+remoto, autocompletado cache-only ante proveedor caído.

**AC-TEST-01-a**
- Given `npm test` (o `node --test --experimental-test-module-mocks tests/experiences/`),
  When se ejecuta,
  Then todas las pruebas pasan sin realizar peticiones de red reales (verificado con stub de `fetch` que falla si se invoca con URL no stubbed).
