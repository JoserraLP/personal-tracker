# specs-delta — Cambio «proxy-unificado» (Proxy Cloudflare unificado)

Base: `specs/00-overview.md` y `openspec/changes/vinyls/specs-delta.md`. Namespace
de este cambio: `*-PX*` (`REQ-PX`, `API-PX`, `SEC-PX`, `ALG-PX`, `NFR-PX`,
`AC-PX`). Este documento **modifica** el delta de `vinyls` (REQ-V01, API-V01,
API-V02, API-V06, AC-V01/V02/V03/V06 y la prosa introductoria + ALG-V03, líneas
~41-45 y ~319-321, que aún citan `DISCOGS_TOKEN` y `api.discogs.com`) y
**elimina** constantes de `js/config.js`. Textos explicativos en español;
identificadores, campos y valores internos en inglés.

Referencia de comportamiento Steam: `cloudflare/steam-proxy-original.js`
(código original del Worker de Steam, sin bundler). El nuevo Worker vive en
`cloudflare/proxy/` y **porta** esa lógica sin cambios funcionales.

---

## Decisiones aprobadas (30/11/2026)

| ID | Decisión |
|---|---|
| D-PX01 | Un único Worker nuevo en el repo: `cloudflare/proxy/` con `wrangler.toml` + `src/index.js` en JS plano (sin bundler). |
| D-PX02 | Ruta Steam portada **exactamente** del Worker original: `/`, `/login`, `/callback`, `/owned?steamid=`, con la misma normalización, CORS y semántica de errores. |
| D-PX03 | Ruta IGDB `/igdb/*`: passthrough a `api.igdb.com` con `Client-ID` + Bearer de Twitch OAuth, token cacheado en memoria hasta `expires_in`. **No** se cablea en la app. |
| D-PX04 | Ruta Discogs `/discogs/*`: passthrough a `api.discogs.com` añadiendo `Authorization: Discogs token=…` desde el secreto `DISCOGS_TOKEN`. |
| D-PX05 | El token de Discogs **sale del cliente**: `js/config.js` deja de exportar `DISCOGS_TOKEN` y `js/vinyls/vinylsApiClient.js` enruta Discogs por el proxy (MusicBrainz sigue directo). |
| D-PX06 | CORS por lista blanca `ALLOWED_ORIGIN` (lista separada por comas: dominio de usuario + `http://localhost:5500`). |
| D-PX07 | Secretos solo vía `wrangler secret put`: `STEAM_API_KEY`, `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET`, `DISCOGS_TOKEN`. |
| D-PX08 | Unificación de config con mínimo churn: nueva constante `PROXY_URL`; `STEAM_PROXY_URL` se mantiene como alias deprecado de `PROXY_URL` y `IGDB_PROXY_URL` se elimina (no la usa la app). |
| D-PX09 | Desviaciones intencionales frente a `cloudflare/steam-proxy-original.js` (declaradas, no regresiones): (a) CORS **fail-closed** si falta `ALLOWED_ORIGIN`; (b) IGDB siempre hace `POST` al upstream; (c) la lista blanca de Discogs acepta `/release/{id}` (paridad con el original) y `/releases/{id}` (lo que consume la app), ambos numéricos. |

**Nota de diseño (D-PX08).** Se descarta renombrar todo a `PROXY_URL` de golpe
porque obligaría a tocar `js/games/gamesApiClient.js` y `tests/games/*` sin
beneficio funcional. En su lugar: `PROXY_URL` es la constante canónica que usan
los módulos nuevos (vinilos), y `STEAM_PROXY_URL = PROXY_URL` se conserva como
alias de compatibilidad para el módulo de juegos y sus tests. Así el cambio de
URL real se hace en **una sola línea** y la retirada del alias queda para un
cambio futuro. `IGDB_PROXY_URL` se elimina porque ningún módulo lo importa.

**Nota de diseño (desviaciones intencionales, D-PX09).** El original falla
abierto en CORS: sin `ALLOWED_ORIGIN` devuelve `Access-Control-Allow-Origin: *`
(`cloudflare/steam-proxy-original.js`, `corsHeaders`/`isAllowedOrigin`). Aquí se
mantiene **fail-closed** a propósito (SEC-PX02): un Worker público que relee
secretos no debe quedar abierto por una variable sin configurar. Además el
original siempre hace `POST` a IGDB, así que el contrato fija ese método, y en
Discogs el original acepta `/release/{id}` (singular) mientras la app usa
`/releases/{id}`: se aceptan ambos para no romper paridad ni el cliente.

---

## ADDED Requirements

### Resumen (REQ-PX)

| ID | Requisito | Prioridad | Decisión |
|---|---|---|---|
| REQ-PX01 | Worker unificado en `cloudflare/proxy/` (`wrangler.toml` + `src/index.js`), JS plano sin bundler, ESM, UTF-8 sin BOM, sin dependencias npm | must | D-PX01 |
| REQ-PX02 | Ruta Steam con paridad funcional respecto a `cloudflare/steam-proxy-original.js` (desviaciones solo las declaradas en D-PX09): health, login/callback OpenID, `/owned`, normalización `{total, games[{appid,name,playtimeHours,lastPlayedAt}]}`, CORS y errores 400/403/404/500/502 con los mismos textos en español | must | D-PX02 |
| REQ-PX03 | Ruta IGDB `/igdb/*` de solo passthrough con `Client-ID` + `Bearer`, token Twitch cacheado en memoria hasta `expires_in` (margen de 60 s) y renovado al expirar; no se consume desde la app en este cambio | must | D-PX03 |
| REQ-PX04 | Ruta Discogs `/discogs/*` de solo passthrough con `Authorization` inyectada desde el secreto `DISCOGS_TOKEN` y `User-Agent` propio; lista blanca de paths | must | D-PX04 |
| REQ-PX05 | Eliminación del token de Discogs en cliente: sin `DISCOGS_TOKEN` en `js/config.js`, sin cabecera `Authorization` en el navegador, y `vinylsApiClient` construyendo URLs `{PROXY_URL}/discogs/...` | must | D-PX05 |
| REQ-PX06 | CORS por lista blanca `ALLOWED_ORIGIN`: coincidencia exacta de `Origin`, eco del origen permitido, `Vary: Origin`, preflight `OPTIONS` 204 y `403` fuera de lista | must | D-PX06 |
| REQ-PX07 | Config unificada `PROXY_URL` + alias `STEAM_PROXY_URL`; retirada de `IGDB_PROXY_URL` | must | D-PX08 |
| REQ-PX08 | Gestión de secretos exclusivamente por `wrangler secret put`; el repo solo documenta nombres, nunca valores; ningún secreto en logs, respuestas ni mensajes de error | must | D-PX07 |
| REQ-PX09 | Sin regresión del contrato consumido por la app: `GET {PROXY_URL}/owned?steamid=` sigue devolviendo la misma forma y los mismos códigos que hoy consume `fetchOwnedSteamGames` | must | D-PX02 |
| REQ-PX10 | Tests de vinilos actualizados a la nueva ruta y tests del Worker para contratos Steam/IGDB/Discogs/CORS (sin red real) | must | D-PX05 |
| REQ-PX11 | El token de Discogs comprometido se **revoca/rota en Discogs antes** de desplegar el cambio de cliente; la retirada del repo incluye nota de limpieza de historial (el valor sigue en `git log`; BFG/filter-repo o aceptar la rotación como mitigación) | must | D-PX05 |

### API contracts (API-PX)

Base del Worker: `PROXY_URL` (p. ej. `https://proxy.<subdominio>.workers.dev`).
Todas las respuestas llevan `Content-Type` explícito y cabeceras CORS de
SEC-PX02.

| ID | Método | Path | Request | Response | Errores |
|---|---|---|---|---|---|
| API-PX01 | GET | `/` | — | `200` JSON `{ok:true, service:"unified-proxy", routes:string[]}` | — |
| API-PX02 | GET | `/login` | — | `302` a `https://steamcommunity.com/openid/login` con `openid.ns`, `openid.mode=checkid_setup`, `openid.return_to={origin}/callback`, `openid.realm` (primer origen de `ALLOWED_ORIGIN`), `openid.identity` y `openid.claimed_id` = `https://steamcommunity.com/openid/id` | — |
| API-PX03 | GET | `/callback` | Query OpenID (`openid.*`) | `302` a `{primer origen permitido}/#steamid={steamid64}` tras validar `is_valid:true` contra Steam | `401` texto `No se pudo verificar la sesión de Steam.`; `400` `SteamID64 no válido.`; `502` si falla la verificación |
| API-PX04 | GET | `/owned` | `steamid` (17 dígitos, obligatorio) | `200` `{total:number, games:[{appid:number, name:string, playtimeHours:number, lastPlayedAt:string\|null}]}` | `400` `SteamID64 no válido.` si falta o no son 17 dígitos; `500` `Falta STEAM_API_KEY en el Worker.`; `502` `No se pudo contactar con Steam.` / `Respuesta no válida de Steam.` |
| API-PX05 | POST | `/igdb/{path}` | `path` destino (`games`, `genres`, …); body APICalypse reenviado tal cual; query string reenviada; el Worker llama **siempre** por `POST` al upstream (paridad con el original, D-PX09b) | Status y cuerpo del upstream `https://api.igdb.com/v4/{path}` con `Client-ID: {IGDB_CLIENT_ID}` y `Authorization: Bearer {access_token}` | `400` `Ruta IGDB no válida.` (path vacío); `500` `Falta la configuración de IGDB en el Worker.`; `502` `No se pudo autenticar con IGDB.` / `No se pudo contactar con IGDB.` |
| API-PX06 | GET | `/discogs/{path}` | `path` de la lista blanca: `/database/search`, `/release/{id}` (paridad con el original) y `/releases/{id}` (app), con `{id}` numérico; query string reenviada | Status y cuerpo del upstream `https://api.discogs.com{path}` con `Authorization: Discogs token={DISCOGS_TOKEN}` y `User-Agent` propio | `400` `Ruta Discogs no válida.`; `500` `Falta DISCOGS_TOKEN en el Worker.`; `502` `No se pudo contactar con Discogs.`; el `404`/`401`/`429` del upstream se propaga sin reescribir |
| API-PX07 | OPTIONS | cualquiera | Preflight con `Origin` | `204` sin cuerpo, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Accept`, `Access-Control-Max-Age`, `Vary: Origin` | `403` `Origen no permitido.` si el origen no está en la lista |
| API-PX08 | — | Normalización de `/owned` | `response.games[]` de `IPlayerService/GetOwnedGames/v1` | `playtimeHours = round(playtime_forever / 60 * 10) / 10`; `lastPlayedAt = last_played ? ISO8601(last_played * 1000) : null`; `total = games.length`; `games` ausente ⇒ `{total:0, games:[]}` | — |
| API-PX09 | — | Formato de error | Cualquier ruta nueva | Texto plano `text/plain; charset=utf-8` con el mensaje en español del contrato (sin detalles internos) | — |
| API-PX10 | — | Caché de token IGDB | Módulo del Worker | Token en memoria con expiración `expires_in - 60` s; una sola petición de token para N llamadas concurrentes dentro de la ventana | `502` si Twitch no devuelve `access_token` |
| API-PX11 | — | `js/vinyls/vinylsApiClient.js` (nuevo contrato) | `discogsBaseUrl(): string`, `isDiscogsConfigured(): boolean` | URL base `{PROXY_URL}/discogs` o `""`; configurado ⇔ `PROXY_URL.trim() !== ""` | — |

### Algoritmos (ALG-PX)

| ID | Algoritmo | Descripción |
|---|---|---|
| ALG-PX01 | Parseo de `steamid` | `trim()` del query param y validación `/^\d{17}$/`; inválido ⇒ `400` antes de tocar la red (no se llama a Steam). |
| ALG-PX02 | Validación del OpenID de Steam | Reenviar los `openid.*` recibidos con `openid.mode=check_authentication` por `POST` `application/x-www-form-urlencoded` a Steam; aceptar solo si la respuesta casa `is_valid:true`; extraer el SteamID64 con `/(\d{17})$/` sobre `openid.claimed_id`. |
| ALG-PX03 | Lista blanca Discogs | Aceptar únicamente `/discogs/database/search`, `/discogs/release/{id numérico}` (paridad con el original) y `/discogs/releases/{id numérico}` (consumo real de la app), con query opcional; cualquier otro path ⇒ `400` sin llamar al upstream ni revelar el token. La diferencia con el original (que solo admite `/release/`) queda declarada en D-PX09c. |
| ALG-PX04 | Inyección de secretos | El Worker lee secretos de `env`; ninguna respuesta, log ni mensaje de error incluye `STEAM_API_KEY`, `IGDB_CLIENT_SECRET`, `DISCOGS_TOKEN` ni el `access_token` de Twitch. |

### Seguridad (SEC-PX)

| ID | Requisito |
|---|---|
| SEC-PX01 | Los cuatro secretos (`STEAM_API_KEY`, `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET`, `DISCOGS_TOKEN`) se configuran con `wrangler secret put`; `wrangler.toml` solo contiene `name`, `main`, `compatibility_date` y `[vars] ALLOWED_ORIGIN`. |
| SEC-PX02 | CORS: `Origin` permitido ⇒ se devuelve ese origen exacto en `Access-Control-Allow-Origin` + `Vary: Origin`; fuera de lista ⇒ `403` y **sin** cabecera `Access-Control-Allow-Origin`. Sin `ALLOWED_ORIGIN` configurada el Worker **falla cerrado** (todas las peticiones con `Origin` ⇒ `403`); divergencia intencional con el original, que respondía `*` (D-PX09a). La lista es obligatoria en el README y en producción. |
| SEC-PX03 | `ALLOWED_ORIGIN` admite lista separada por comas con `trim()` y descarte de entradas vacías (p. ej. `https://usuario.github.io,http://localhost:5500`). |
| SEC-PX04 | Ningún secreto se escribe en el repositorio, en `js/config.js`, en logs (`console.log`) ni en cuerpos de error; los errores son mensajes fijos en español. |
| SEC-PX05 | `/discogs/*` no acepta path arbitrario (ALG-PX03): evita SSRF hacia otros hosts de Discogs y limita la superficie a los dos endpoints que consume la app. |
| SEC-PX06 | `/igdb/*` solo añade `Client-ID`/`Bearer` del servidor; el cliente nunca recibe el token de Twitch (`access_token` no se refleja en la respuesta). |
| SEC-PX07 | El token de Discogs real estuvo commiteado en `js/config.js:56` y se publicó en GitHub (commit `e57a2f9`): se considera **comprometido**. Antes de publicar el cambio de cliente, el usuario lo revoca/rota en Discogs y registra el nuevo valor solo con `wrangler secret put DISCOGS_TOKEN`. La limpieza del historial (BFG/filter-repo) es opcional: si no se reescribe, la rotación es la mitigación aceptada y queda anotada. Nunca se imprime ni se registra el valor del token. |

### No funcionales (NFR-PX)

| ID | Requisito |
|---|---|
| NFR-PX01 | Timeout de 10 s (`AbortSignal.timeout` o `AbortController`) en cada `fetch` saliente; al agotarse ⇒ `502` con el mensaje del contrato, sin excepción sin capturar. |
| NFR-PX02 | Ninguna petición del navegador a `api.discogs.com`, `api.igdb.com`, `id.twitch.tv` ni `api.steampowered.com`; todo pasa por `PROXY_URL` (Discogs/IGDB/Steam). |
| NFR-PX03 | El Worker no añade dependencias npm ni build: un único `src/index.js` ESM desplegable con `wrangler deploy`. |
| NFR-PX04 | Respuestas de passthrough IGDB/Discogs no se re-serializan (se reenvía el cuerpo como texto) para no alterar payloads ni perder precisión. |
| NFR-PX05 | Paridad Steam: mismos códigos y mismos textos en español que el Worker original; cualquier diferencia debe justificarse en una nota del PR. |
| NFR-PX06 | Código y documentación en UTF-8 sin BOM; los acentos y la eñe se conservan intactos. |
| NFR-PX07 | README de `cloudflare/proxy/` con despliegue (`wrangler deploy`), lista de secretos (solo nombres) y ejemplo de `ALLOWED_ORIGIN`. |

---

## MODIFIED Requirements

### Delta `vinyls` (afectado por D-PX05)

**REQ-V01 (modificado).** Integración doble de catálogo: **Discogs API a través
del Worker unificado** (`GET {PROXY_URL}/discogs/...`, token `DISCOGS_TOKEN`
solo en el Worker; sin token en el cliente) + **MusicBrainz API** directa
(`ws/2/release`, sin clave, cola serializada ≥1000 ms) como respaldo automático
+ **Cover Art Archive** para portadas de MusicBrainz + alta manual por
formulario, siempre operativa sin red. Con `PROXY_URL` vacía se cortocircuita
con `NO_TOKEN` **antes** de construir ninguna URL (**0 peticiones** a Discogs y
a `PROXY_URL`, sin `new URL("")`), y el catálogo sigue funcional vía
MusicBrainz.

**API-V01 / API-V02 (modificados).** La base deja de ser
`https://api.discogs.com` y pasa a ser `{PROXY_URL}/discogs`, conservando los
mismos paths (`/database/search`, `/releases/{releaseId}`), query y formas de
respuesta. El cliente **no** envía `Authorization`; solo `Accept` y
`User-Agent`. Los códigos de error se mantienen (`NO_TOKEN`, `NETWORK`,
`HTTP_401`, `HTTP_404`, `HTTP_429`, `PARSE`), donde `NO_TOKEN` significa ahora
«proxy no configurado» (`PROXY_URL` vacía).

**API-V06 (modificado).** `isDiscogsConfigured()` devuelve
`PROXY_URL.trim() !== ""` (ya no depende de `DISCOGS_TOKEN`).
`isMusicBrainzConfigured()` sigue siendo siempre `true`.

**AC-V01 (modificado).** Dado `PROXY_URL = ""` en `js/config.js`, cuando se
busca «Pink Floyd», entonces aparecen resultados de MusicBrainz,
`vinyls-mb-warning` muestra «Discogs no está configurado: se usa MusicBrainz.»,
hay **0 peticiones** a `api.discogs.com` **y 0 a `PROXY_URL`**, no se lanza
excepción por `new URL("")` (cortocircuito `NO_TOKEN` antes de construir la URL)
y el alta manual sigue operativa.

**AC-V02 (modificado).** Dado `PROXY_URL` con valor, cuando se busca en el
catálogo, entonces las peticiones de Discogs van a
`{PROXY_URL}/discogs/database/search?...` **sin** cabecera `Authorization`, la
respuesta llega con CORS correcto y se pintan tarjetas con portada (o
placeholder), artista, título y año.

**AC-V03 (modificado).** Se mantiene el enrutado `barcode`/`catno`/`q`, pero la
comprobación de red verifica que los tres casos salen por
`{PROXY_URL}/discogs/database/search`.

**AC-V06 (modificado).** Dado `PROXY_URL` con valor y una búsqueda donde el
proxy devuelve `HTTP_429` (Discogs), entonces MusicBrainz responde
automáticamente sin aviso de error de Discogs; si MusicBrainz también falla, se
muestra el mensaje en español y el alta manual sigue operativa.

**AC-V07 (no modificado).** MusicBrainz sigue igual: directo desde el navegador,
serializado ≥1000 ms y con `User-Agent` propio. No figura en la lista MODIFIED
(L2): sin cambios, no requiere re-test en este cambio.

---

## REMOVED Requirements

| ID | Elemento retirado | Motivo |
|---|---|---|
| REM-PX01 | Export `DISCOGS_TOKEN` de `js/config.js` y su comentario asociado (valor real en la línea 56, publicado en `e57a2f9`) | D-PX05 + SEC-PX07: el token deja de existir en el cliente; el valor expuesto se rota antes del despliegue y el historial se limpia o se acepta la rotación como mitigación. |
| REM-PX02 | Export `IGDB_PROXY_URL` de `js/config.js` | D-PX08: ningún módulo lo importa; el Worker unificado cubre IGDB. |
| REM-PX03 | Cabecera `Authorization: Discogs token=…` en `js/vinyls/vinylsApiClient.js` | D-PX05: la inyecta el Worker. |
| REM-PX04 | Referencias a `cloudflare/steam-proxy/README.md` como destino de despliegue en `js/config.js` | Sustituidas por `cloudflare/proxy/README.md`. |

`STEAM_PROXY_URL` **no** se retira en este cambio: queda como alias deprecado
de `PROXY_URL` (D-PX08).

---

## Acceptance criteria (BDD) — AC-PX

- **AC-PX01 (REQ-PX01, D-PX01) → T-PX01:** Dado el repo limpio, cuando se
  inspecciona `cloudflare/proxy/`, entonces existen `wrangler.toml` y
  `src/index.js`, el Worker es ESM sin bundler ni dependencias npm, ambos
  archivos son UTF-8 sin BOM y `wrangler deploy --dry-run` no falla por
  configuración.
- **AC-PX02 (API-PX01, REQ-PX02, NFR-PX05) → T-PX02:** Dado el módulo del
  Worker importado con `fetch` global simulado (sin despliegue ni red), cuando
  se hace `GET /`, entonces responde `200` JSON con `ok:true` y la lista de
  rutas; `GET /desconocida` responde `404` con `Ruta no encontrada.` y ambos
  códigos/textos coinciden con la tabla de paridad del original.
- **AC-PX03 (API-PX02) → T-PX02:** Dado `GET /login`, entonces responde `302`
  hacia `steamcommunity.com/openid/login` con `openid.mode=checkid_setup`,
  `openid.return_to` acabando en `/callback` y `openid.realm` igual al primer
  origen de `ALLOWED_ORIGIN`.
- **AC-PX04 (API-PX03, ALG-PX02) → T-PX02:** Dado un callback con OpenID válido
  (`is_valid:true`), entonces redirige a `{origen}/#steamid={id}` con 17
  dígitos; con `is_valid:false` responde `401` con el texto español; con
  `claimed_id` sin 17 dígitos responde `400` `SteamID64 no válido.`.
- **AC-PX05 (API-PX04, ALG-PX01) → T-PX02:** Dado `GET /owned` sin `steamid` o
  con uno de 16/18 dígitos, entonces `400` y **0** llamadas a Steam; con 17
  dígitos y `STEAM_API_KEY` presente, entonces una llamada a
  `IPlayerService/GetOwnedGames/v1` y respuesta normalizada.
- **AC-PX06 (API-PX08) → T-PX02:** Dado un juego con `playtime_forever=90` y
  `last_played=1700000000`, entonces `playtimeHours=1.5` y `lastPlayedAt` es el
  ISO 8601 equivalente; con `playtime_forever=0`/sin `last_played`, entonces
  `0` y `null`; si Steam no devuelve `games`, entonces `{total:0, games:[]}`.
- **AC-PX07 (API-PX04, SEC-PX01, REQ-PX09) → T-PX02:** Dado un Worker sin
  `STEAM_API_KEY`, cuando se pide `/owned` válido, entonces `500`
  `Falta STEAM_API_KEY en el Worker.` (el mensaje **nombra** la variable a
  propósito) y el cuerpo no contiene el **valor** de ningún secreto; dado un
  fallo de red con Steam, entonces `502` `No se pudo contactar con Steam.` con
  la misma forma que hoy consume `fetchOwnedSteamGames`.
- **AC-PX08 (API-PX05, SEC-PX06, REQ-PX03) → T-PX03:** Dado `POST /igdb/games`
  con body APICalypse y `IGDB_CLIENT_ID`/`IGDB_CLIENT_SECRET` válidos (fetch
  simulado, sin red), entonces el upstream recibe **POST**, el body intacto,
  `Client-ID` y `Authorization: Bearer`; la respuesta se devuelve con su status
  original y **sin** exponer el `access_token`.
- **AC-PX09 (API-PX10, ALG-PX04) → T-PX03:** Dadas 5 peticiones IGDB
  consecutivas dentro de `expires_in`, entonces `id.twitch.tv/oauth2/token` se
  llama **una sola vez** (caché en memoria); tras expirar (margen 60 s), se
  renueva una vez.
- **AC-PX10 (API-PX05) → T-PX03:** Dado `/igdb/` sin path, entonces `400`; sin
  secretos IGDB, entonces `500`; con Twitch devolviendo error, entonces `502`
  `No se pudo autenticar con IGDB.`.
- **AC-PX11 (API-PX06, ALG-PX03, SEC-PX05, REQ-PX04, NFR-PX04) → T-PX04:**
  Dado `GET /discogs/database/search?q=Pink+Floyd&type=release`, entonces el
  upstream recibe `Authorization: Discogs token=…` y `User-Agent` propio, y el
  status y el cuerpo se propagan **byte a byte** (sin re-serializar JSON);
  `/discogs/release/123` y `/discogs/releases/123` también se aceptan; dado
  `/discogs/users/algo` o `/discogs/`, entonces `400` sin llamada al upstream.
- **AC-PX12 (API-PX06, API-PX09, REQ-PX04) → T-PX04:** Dado un `404`/`401`/`429` de
  Discogs, entonces el Worker devuelve el mismo status (no lo convierte) y el
  cliente lo mapea a `HTTP_404`/`HTTP_401`/`HTTP_429`; sin `DISCOGS_TOKEN`,
  entonces `500` `Falta DISCOGS_TOKEN en el Worker.`.
- **AC-PX13 (SEC-PX02, SEC-PX03, API-PX07, REQ-PX06) → T-PX05:** Dado
  `ALLOWED_ORIGIN="https://usuario.github.io, http://localhost:5500"`, cuando
  llega `Origin: http://localhost:5500`, entonces `Access-Control-Allow-Origin`
  es ese valor y `Vary: Origin`; con `Origin: https://evil.example`, entonces
  `403` `Origen no permitido.` **sin** cabecera CORS; `OPTIONS` del origen
  permitido responde `204`; y **sin** `ALLOWED_ORIGIN`, una petición con
  `Origin` responde `403` (fail-closed, divergencia declarada en D-PX09a).
- **AC-PX14 (SEC-PX04, NFR-PX02, REQ-PX08) → T-PX05:** Dado el Worker en
  ejecución con todos los secretos, cuando se revisan logs y cuerpos de error,
  entonces ninguno contiene el **valor** de `STEAM_API_KEY`,
  `IGDB_CLIENT_SECRET`, `DISCOGS_TOKEN` ni el `access_token` (los mensajes
  pueden nombrar la variable, como el 500 de API-PX04); y en el navegador no
  hay peticiones a `api.discogs.com` ni `id.twitch.tv` en ningún flujo
  (NFR-PX02).
- **AC-PX15 (NFR-PX01) → T-PX05:** Dado un upstream que no responde en 10 s,
  cuando se llama a `/owned`, `/igdb/*` o `/discogs/*`, entonces la respuesta es
  `502` con el mensaje del contrato y no se produce excepción sin capturar.
- **AC-PX16 (REQ-PX07, D-PX08) → T-PX06:** Dado `js/config.js`, entonces
  exporta `PROXY_URL` y `STEAM_PROXY_URL = PROXY_URL`, **no** exporta
  `IGDB_PROXY_URL` ni `DISCOGS_TOKEN`, y `js/games/gamesApiClient.js` sigue
  funcionando sin cambios de código.
- **AC-PX17 (REQ-PX05, API-PX11) → T-PX06:** Dado el cliente de vinilos, cuando
  se busca en Discogs, entonces `fetch` se llama con
  `{PROXY_URL}/discogs/database/search...`, **sin** cabecera `Authorization`,
  con `isDiscogsConfigured()` derivado de `PROXY_URL` y `discogsBaseUrl()`
  devolviendo la base correcta.
- **AC-PX18 (REQ-PX05, AC-V01) → T-PX07:** Dado `PROXY_URL = ""`, cuando se
  busca en vinilos, entonces se cortocircuita con `NO_TOKEN` antes de construir
  la URL (sin `new URL("")`, sin excepción), **0** peticiones de red a Discogs y
  a `PROXY_URL`, aviso de MusicBrainz y catálogo operativo; los tests de
  `tests/vinyls/*` no referencian `DISCOGS_TOKEN`.
- **AC-PX19 (REQ-PX10) → T-PX08:** Dada la suite, cuando se ejecuta
  `node --test tests/vinyls`, entonces pasa actualizada a la ruta de proxy; y
  los tests del Worker cubren AC-PX02…AC-PX15 con `fetch` simulado, sin red
  real.
- **AC-PX20 (NFR-PX03) → T-PX01:** Dado `cloudflare/proxy/`, cuando se revisa
  el árbol, entonces no hay `package.json` de build, ni `node_modules`, ni paso
  de bundling; solo `wrangler.toml`, `src/index.js` y `README.md`.
- **AC-PX21 (NFR-PX06) → T-PX07:** Dado cualquier archivo tocado por este
  cambio, cuando se comprueba su codificación, entonces es UTF-8 sin BOM y los
  textos en español conservan tildes y eñes (sin caracteres de reemplazo).
- **AC-PX22 (NFR-PX07, SEC-PX01) → T-PX09:** Dado `cloudflare/proxy/README.md`,
  entonces documenta `wrangler deploy`, los nombres de los cuatro secretos con
  `wrangler secret put`, el formato de `ALLOWED_ORIGIN` y la URL resultante para
  `PROXY_URL`, sin incluir ningún valor de secreto.
- **AC-PX23 (REQ-PX03) → T-PX03:** Dado `js/`, cuando se buscan referencias a
  `/igdb` o `IGDB_PROXY_URL`, entonces hay **0** importaciones y **0** usos: IGDB
  queda desplegado pero no cableado en la app.
- **AC-PX24 (REQ-PX09, NFR-PX05) → T-PX02:** Dada la misma respuesta de Steam
  (fixture) y la misma petición, cuando se compara el Worker nuevo con
  `cloudflare/steam-proxy-original.js`, entonces `/owned` devuelve el mismo
  JSON normalizado para los mismos casos (sin juegos, juego sin nombre, sin
  `rtime_last_played`), con los mismos códigos HTTP y textos de error; solo
  difieren las desviaciones declaradas en D-PX09.
- **AC-PX25 (NFR-PX04, REQ-PX03) → T-PX03:** Dado un payload IGDB/Discogs con
  claves en orden no alfabético y números de coma flotante, cuando el Worker lo
  reenvía, entonces el cuerpo de salida es idéntico al de entrada (no se
  re-serializa) y `Content-Type` se conserva.
- **AC-PX26 (SEC-PX07, REQ-PX11) → T-PX07:** Antes de mergear el cambio de
  cliente, cuando se revisa la checklist del PR, entonces consta la revocación o
  rotación del token expuesto (captura o declaración del usuario) y el nuevo
  valor solo existe como secreto del Worker; si no se reescribió el historial,
  se anota BFG/filter-repo como pendiente aceptado.
- **AC-PX27 (SEC-PX07, SEC-PX04) → T-PX09:** Dado el árbol del repo y
  `cloudflare/proxy/README.md`, cuando se buscan tokens de Discogs, entonces no
  hay ningún valor real en archivos versionados y el README explica la rotación
  y el estado del historial sin imprimir el valor antiguo.

### Mapa AC → tarea futura

| Tarea | Alcance | ACs |
|---|---|---|
| T-PX01 | Scaffolding `cloudflare/proxy/` + `wrangler.toml` | AC-PX01, AC-PX20 |
| T-PX02 | Rutas Steam portadas del original | AC-PX02…AC-PX07, AC-PX24 |
| T-PX03 | Ruta IGDB + caché de token | AC-PX08…AC-PX10, AC-PX23, AC-PX25 |
| T-PX04 | Ruta Discogs + lista blanca | AC-PX11, AC-PX12 |
| T-PX05 | CORS, secretos, timeouts y no filtración | AC-PX13…AC-PX15 |
| T-PX06 | Config `PROXY_URL` + cliente vinilos | AC-PX16, AC-PX17 |
| T-PX07 | Retirada de `DISCOGS_TOKEN`, rotación y UTF-8 | AC-PX18, AC-PX21, AC-PX26 |
| T-PX08 | Tests actualizados (vinilos + Worker) | AC-PX19 |
| T-PX09 | README de despliegue e higiene de secretos | AC-PX22, AC-PX27 |

---

## Estado

`todo` — pendiente de aprobación del usuario tras la revisión de los 10
hallazgos (H1, H2, M1–M6, L1–L2), todos resueltos en este documento. Bloqueante
de negocio: SEC-PX07/AC-PX26 exige revocar o rotar el token de Discogs
comprometido **antes** de desplegar el cliente. Sin `tasks.md`, issues, commits
ni cambios de código de aplicación en este paso.
