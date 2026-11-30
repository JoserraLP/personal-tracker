# tasks.md — Cambio «proxy-unificado» (Worker Cloudflare)

Plan de implementación del delta `openspec/changes/proxy-unificado/` (fuente de
especificación: `specs-delta.md`, namespace `PX`). Reglas: 1–2 ficheros por
tarea, propiedad disjoint (un solo escritor por fichero), dependencias
explícitas, owner único. Los ID de spec se citan tal cual
(`rg "API-PX01" openspec/changes/proxy-unificado/`).
Estados: `todo` | `doing` | `review` | `fix` | `done` | `blocked`.

T-PX01..T-PX05 comparten `cloudflare/proxy/src/index.js`: van **en cadena** (un
solo escritor por fichero), no en paralelo. T-PX01 y T-PX05 tocan además
`cloudflare/proxy/wrangler.toml`, sin solaparse en el tiempo por la cadena.
T-PX06 y T-PX07 comparten `js/config.js` y van también en cadena
(T-PX06→T-PX07). T-PX08 se escribe tras T-PX06 y T-PX07; T-PX09 solo depende de
T-PX05. Suites con glob (la forma `node --test --experimental-test-module-mocks
"tests/**/*.test.mjs"` no aplica aquí): cada suite se ejecuta por directorio
con glob, `tests/vinyls/*.test.mjs` y `tests/proxy/*.test.mjs`, por la
incompatibilidad Windows/Node 24 de la forma de directorio (preexistente
también en `tests/games/`).

| Task | Owner | Files | Spec refs | Depends | Done when (BDD) | Status |
|---|---|---|---|---|---|---|
| T-PX01 | devops | `cloudflare/proxy/wrangler.toml`, `cloudflare/proxy/src/index.js` | AC-PX01, AC-PX20, REQ-PX01, D-PX01 | — | Dado `cloudflare/proxy/`, cuando se revisa el árbol, entonces existe el Worker en JS plano/ESM sin `package.json` de build ni `node_modules`: `src/index.js` con `export default { fetch }`, rutas esqueleto (`/`, `/login`, `/callback`, `/owned`, `/igdb/*`, `/discogs/*`) y vars `ALLOWED_ORIGIN` documentadas en `wrangler.toml`; sin secretos ni valores reales en ficheros versionados; UTF-8 sin BOM; AC-PX01 y AC-PX20 verificables | done (health JSON API-PX01 + stubs 404 con TODO(T-PX02..T-PX05); `ALLOWED_ORIGIN` placeholder documentado; CORS fail-closed D-PX09a y log sin objeto de error SEC-PX04 tras 1 hallazgo LOW; `node --check` OK; UTF-8 sin BOM) |
| T-PX02 | dev-backend | `cloudflare/proxy/src/index.js` | AC-PX02..AC-PX07, AC-PX24 | T-PX01 | Dado el Worker desplegable, cuando se comparan las rutas `/`, `/login`, `/callback` y `/owned` con `cloudflare/steam-proxy-original.js`, entonces la paridad es exacta: mismo contrato JSON (`{ok:true, service:"unified-proxy", routes}`), `302` de OpenID, validación de callback, `400` sin `steamid`, mapeo de `playtime_forever` y errores/normalización idénticos (AC-PX02..AC-PX07, AC-PX24); sin comportamientos nuevos ni regresiones de forma | done (paridad de `/owned` verificada contra el original función a función: fórmula `round(f/60*10)/10`, fallback `App {appid}`, `lastPlayedAt` date-only, sort desc, total sin filtrar — AC-PX24 PASS; `/callback` y `/owned` divergen del original con respaldo de spec API-PX03/ALG-PX02/API-PX04/API-PX08; `/login` según API-PX02/AC-PX03 con `openid.return_to={origen}/callback` y `realm`=primer `ALLOWED_ORIGIN`, 1 ronda de fixes: MAJOR `return_to` sin validar eliminado (sin vector de open-redirect) + `realm`/`return_to` sobre `primaryOrigin` + helper muerto `steamidFromIdentity` eliminado; `node --check` OK; UTF-8 sin BOM) |
| T-PX03 | dev-backend | `cloudflare/proxy/src/index.js` | AC-PX08..AC-PX10, AC-PX23, AC-PX25 | T-PX02 | Dado `POST /igdb/games`, entonces hace passthrough a IGDB con `Client-ID`/`Authorization: Bearer` y caché del token Twitch en memoria hasta `expires_in` (5 peticiones ⇒ 1 token); `/igdb/` sin path responde `400`; los secretos solo llegan por `env` (cero referencias en `js/` ni en ficheros versionados, AC-PX23); payloads con tildes/eñes preservados sin mojibake (AC-PX25); AC-PX08..AC-PX10 verificables | done (el trabajo existía sin commitear en el árbol; auditado y verificado: code-reviewer APPROVED en 1 ronda de fixes —1 LOW: TTL por defecto de 300 s cuando Twitch omite `expires_in`—; qa: AC-PX08/PX09/PX10/PX25 PASS con fetch simulado en harness ad-hoc y AC-PX23 con waiver —el bloque `IGDB_PROXY_URL` de `js/config.js` es preexistente, congelado por el usuario en P-4 y su retirada es de T-PX06 según AC-PX16—; `node --check` OK; UTF-8 sin BOM) |
| T-PX04 | dev-backend | `cloudflare/proxy/src/index.js` | AC-PX11, AC-PX12 | T-PX03 | Dado `/discogs/*`, entonces hace passthrough a `api.discogs.com` añadiendo `Authorization` desde el secret `DISCOGS_TOKEN`; `401`, `404` y `429` se mapean al cliente con el mismo código y sin cuerpo interno; solo métodos de la lista blanca (`GET`, `POST`, `PUT`, `DELETE`) y `405` para el resto; AC-PX11 y AC-PX12 verificables | done (lista blanca ALG-PX03 + métodos GET/POST/PUT/DELETE, 405 el resto; 500 sin token tras validar path/método; passthrough byte a byte con `Authorization: Discogs token=` + User-Agent propio y 401/404/429 propagados; 502 es sin loguear el error; 1 ronda de fixes MAJOR de URL —prefijo `/discogs` al upstream, corregido—; code-reviewer APPROVED; qa 8/8 con fetch simulado; `node --check` OK; UTF-8 sin BOM) |
| T-PX05 | devops | `cloudflare/proxy/src/index.js`, `cloudflare/proxy/wrangler.toml` | AC-PX13..AC-PX15 | T-PX04 | Dado un `Origin` no autorizado, entonces CORS fail-closed (`ALLOWED_ORIGIN` único, sin `*` ni reflexión); las peticiones preflight permitidas responden con las cabeceras correctas; upstream sin respuesta en 10 s ⇒ `504` con timeout de `AbortController`; ningún log ni respuesta contiene valores de secretos (AC-PX13..AC-PX15) | done (CORS fail-closed exact-match sin `*` ni reflexión, sin `ALLOWED_ORIGIN` ⇒ 403 (SEC-PX02/D-PX09a); OPTIONS ⇒ 204 con Allow-Methods `GET, POST, OPTIONS`, Allow-Headers `Content-Type, Accept`, Max-Age 600, `Vary: Origin` y ACAO eco (API-PX07); `fetchWithTimeout` (AbortController, 10 s, `clearTimeout` en finally) en los 5 fetch salientes ⇒ 502 con mensaje de contrato (NFR-PX01/AC-PX15; la mención `504` de esta fila era una errata, la spec manda 502); sin secretos en logs/respuestas (SEC-PX04/AC-PX14); `wrangler.toml` placeholder `https://tu-usuario.github.io,http://localhost:5500`; code-reviewer APPROVED; qa 73/73 ad-hoc con fetch simulado (AC-PX13 26, AC-PX14 35, AC-PX15 12); `node --check` OK; UTF-8 sin BOM) |
| T-PX06 | dev-backend | `js/config.js`, `js/vinyls/vinylsApiClient.js` | AC-PX16, AC-PX17, REQ-PX05, REQ-PX07 | T-PX05 | Dado `js/config.js`, entonces existe una única `PROXY_URL` documentada; dado el cliente de vinilos, cuando busca en Discogs, entonces enruta vía proxy (`${PROXY_URL}/discogs/...`) y MusicBrainz sigue directo; token vacío ⇒ aviso y catálogo operativo; AC-PX16 y AC-PX17 verificables | done (PROXY_URL canónico con el valor del Worker Steam actual hasta desplegar el unificado; STEAM_PROXY_URL = PROXY_URL como alias deprecado D-PX08; IGDB_PROXY_URL y DISCOGS_TOKEN retirados (REM-PX02, AC-PX16, cero apariciones en js/); API-PX11 discogsBaseUrl()/isDiscogsConfigured() exactos; búsqueda y detalle Discogs vía {base}/database/search y {base}/releases/{id} sin cabecera Authorization (AC-PX17); MusicBrainz/CAA directos; PROXY_URL vacío ⇒ NO_TOKEN antes de construir URL y 0 fetch; smoke PASS (AC-PX16/AC-PX17 + 0 fetch vacío) y node --check OK en los 3 ficheros (touch-up declarado de un comentario en js/vinyls/vinylsView.js:1965, hallazgo LOW del review); 2 LOW del review: helpers de tests/vinyls aún con DISCOGS_TOKEN (waiver, migración es de T-PX08) y el comentario de vinylsView corregido; sin git push) |
| T-PX07 | tech-lead | `js/config.js` | AC-PX18, AC-PX21, AC-PX26 | T-PX06 | Dado `PROXY_URL = ""`, entonces `DISCOGS_TOKEN` ya no existe en el cliente y el catálogo no falla (aviso de MusicBrainz); nota de rotación del token comprometido (SEC-PX07) y de historial aceptado sin imprimir el valor; cualquier archivo tocado es UTF-8 sin BOM con tildes/eñes intactas; AC-PX18, AC-PX21 y AC-PX26 verificables | done (DISCOGS_TOKEN/IGDB_PROXY_URL ya ausentes de `js/` (0 apariciones, retirada de T-PX06); nota SEC-PX07/AC-PX26/REQ-PX11 añadida junto a `PROXY_URL` (+8 líneas, solo comentario): token de `e57a2f9` comprometido, revocar/rotar en Discogs ANTES de desplegar, valor nuevo solo vía `wrangler secret put DISCOGS_TOKEN`, BFG/filter-repo opcional con rotación como mitigación aceptada, sin imprimir el valor; exports y valores byte-idénticos (REM-PX01); AC-PX18 verificado en `vinylsApiClient.js` sin tocar el fichero (NO_TOKEN antes de construir URL, 0 fetch); AC-PX21 UTF-8 sin BOM sin mojibake; code-reviewer APPROVED sin hallazgos; waiver: rotación real pendiente de confirmación del usuario antes del despliegue y migración de `tests/vinyls/*` (AC-PX18, tests) es de T-PX08) |
| T-PX08 | qa-engineer | `tests/vinyls/`, `tests/proxy/` | AC-PX19, AC-V01 | T-PX06, T-PX07 | Dada la suite, cuando se ejecuta con glob (`tests/vinyls/*.test.mjs`, `tests/proxy/*.test.mjs`), entonces pasa en verde y offline con `fetch` simulado y `mock.module`: los tests del Worker cubren AC-PX02..AC-PX15 sin red real y los de `tests/vinyls/` ya no referencian `DISCOGS_TOKEN` (actualizados a la ruta de proxy); AC-V01 sigue en verde; AC-PX19 verificable | done (doble de `js/config.js` migrado a `proxyUrl` con espejo `STEAM_PROXY_URL`, sin `DISCOGS_TOKEN` ni `IGDB_PROXY_URL`; `isDiscogsUrl`/`assertDiscogsSearchUrl` sobre `{PROXY_URL}/discogs/...` sin cabecera `Authorization`; AC-V01 con 0 peticiones a Discogs y a PROXY_URL; suite nueva `tests/proxy/` 25 tests offline con fetch simulado cubriendo AC-PX02..AC-PX15 y reloj falso en AC-PX09 (1 sola llamada de token); code-reviewer APPROVED tras 1 ronda de fixes (4 LOW: `isDiscogsUrl` con origen, `isProxyUrl` contra la config cargada, conteo exacto AC-PX15, aserción tautológica AC-PX13); suites `tests/vinyls/` 93/93 y `tests/proxy/` 25/25 en verde; cero `DISCOGS_TOKEN` en tests/vinyls; UTF-8 sin BOM; waivers: paridad de T-PX02 (`rtime_last_played` date-only, `openid.identity` = `identifier_select` según AC-PX03) y errata 504 de esta fila ⇒ 502 según NFR-PX01) |
| T-PX09 | devops | `cloudflare/proxy/README.md` | AC-PX22, AC-PX27 | T-PX05 | Dado `cloudflare/proxy/README.md`, entonces documenta `wrangler deploy`, `wrangler secret put` con los **nombres** de los cuatro secretos (nunca valores), las vars de `wrangler.toml`, la rotación del token comprometido y el estado del historial; el árbol no contiene ningún valor real versionado; AC-PX22 y AC-PX27 verificables | done |

## Estado

- T-PX01 `done` (#189): scaffolding `cloudflare/proxy/` (`wrangler.toml` +
  `src/index.js` ESM, health `GET /` y stubs con `TODO(T-PX02..T-PX05)`),
  `ALLOWED_ORIGIN` placeholder (SEC-PX03), CORS fail-closed y log sin objeto de
  error (SEC-PX04); `node --check` OK, UTF-8 sin BOM. Pendiente de verificar
  por el usuario: `npx wrangler deploy --dry-run` (no ejecutado en el agente).
- T-PX02 `done` (#190): rutas Steam portadas en `src/index.js` (305 líneas):
  `/login` 302 con OpenID (`return_to`=callback del primer `ALLOWED_ORIGIN`,
  `realm` igual, sin eco de parámetros del usuario), `/callback`
  `check_authentication` POST solo `is_valid:true` ⇒ 302
  `{primer origen}/#steamid={id}` (401/400/502 con textos es de API-PX03),
  `/owned` con trim+`^\d{17}$`⇒400 sin red, 500 `Falta STEAM_API_KEY en el
  Worker.`, 502 `No se pudo contactar con Steam.`/`Respuesta no válida de
  Steam.` y normalización idéntica al original (AC-PX24). Divergencias
  respecto al original justificadas por IDs (API-PX02/03/04/08, AC-PX04,
  NFR-PX05). `node --check` OK; UTF-8 sin BOM; sin `git push`. Liberada #191
  (T-PX03) con etiqueta `ready`.
- T-PX03 `done` (#191): ruta IGDB en `src/index.js` — passthrough siempre POST
  a `api.igdb.com/v4/{path}` con `Client-ID` + `Authorization: Bearer` de
  `env.IGDB_CLIENT_ID`/`env.IGDB_CLIENT_SECRET`, body y query verbatim sin
  re-serializar (NFR-PX04/AC-PX25), caché del token Twitch en memoria con
  single-flight, margen 60 s y TTL por defecto de 300 s si `expires_in`
  falta (1 fix LOW), `/igdb/` sin path ⇒ 400, sin config ⇒ 500, fallo Twitch ⇒
  502 `No se pudo autenticar con IGDB.`, fallo red IGDB ⇒ 502 `No se pudo
  contactar con IGDB.` (API-PX05/AC-PX08..AC-PX10); errores text/plain utf-8
  es (API-PX09); cero secretos en respuestas/logs (ALG-PX04). El trabajo
  existía sin commitear en el árbol; code-reviewer APPROVED (1 ronda: 1 LOW)
  y qa PASS (AC-PX08/PX09/PX10/PX25, fetch simulado; AC-PX23 con waiver: el
  bloque `IGDB_PROXY_URL` de `js/config.js` es preexistente y congelado por
  el usuario en P-4; su retirada es de T-PX06 según AC-PX16). `node --check`
  OK; UTF-8 sin BOM; sin `git push`. Liberada #192 (T-PX04) con `ready`.
- T-PX04 `done` (#192): ruta `/discogs/*` en `src/index.js` con
  `handleDiscogs`: lista blanca ALG-PX03 (`/database/search`, `/release/{n}`,
  `/releases/{n}`; otros subpaths ⇒ 400 sin upstream), métodos
  GET/POST/PUT/DELETE (405 el resto), 500 `Falta DISCOGS_TOKEN en el Worker.`
  tras path/método, passthrough byte a byte a `api.discogs.com` (NFR-PX04)
  con `Authorization: Discogs token=` del secret y User-Agent propio, query
  reenviada, 401/404/429 propagados (AC-PX12) y 502 es sin loguear el error
  (SEC-PX04); token jamás en respuestas/logs (SEC-PX05, ALG-PX04). 1 ronda de
  fixes (MAJOR de URL: prefijo `/discogs` al upstream, corregido con el
  patrón de `handleIgdb`). code-reviewer APPROVED; qa 8/8 con fetch simulado
  (AC-PX11/PX12, CORS fail-closed y smoke de rutas previas). `node --check`
  OK; UTF-8 sin BOM. Liberada #193 (T-PX05) con etiqueta `ready`.
- T-PX05 `done` (#193): CORS fail-closed en `fetch()` (lista blanca exact-match,
  sin `*`/reflexión; sin `ALLOWED_ORIGIN` ⇒ 403 `Origen no permitido.` sin ACAO,
  D-PX09a), preflight `OPTIONS` ⇒ 204 con `Access-Control-Allow-Methods: GET,
  POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Accept`,
  `Access-Control-Max-Age: 600` y `Vary: Origin` (API-PX07), y
  `fetchWithTimeout` (AbortController + setTimeout 10 s + `clearTimeout` en
  `finally`) envolviendo los cinco fetch salientes (Steam verify, `/owned`,
  token Twitch, IGDB, Discogs) ⇒ 502 con el mensaje de contrato al agotarse
  (NFR-PX01/AC-PX15; la fila de esta tarea decía 504 por errata, la spec manda
  502). Sin secretos en logs/respuestas (SEC-PX04/AC-PX14). `wrangler.toml`:
  placeholder `ALLOWED_ORIGIN = "https://tu-usuario.github.io,
  http://localhost:5500"` con comentario de origen de desarrollo. code-reviewer
  APPROVED (sin hallazgos); qa 73/73 con fetch simulado (AC-PX13: 26/26,
  AC-PX14: 35/35, AC-PX15: 12/12). `node --check` OK; UTF-8 sin BOM; sin
  `git push`. Liberadas #194 (T-PX06) y #197 (T-PX09) con etiqueta `ready`.
- T-PX06 `done` (#194): `PROXY_URL` canónico en `js/config.js` (D-PX08) con
  `STEAM_PROXY_URL = PROXY_URL` como alias deprecado (`gamesApiClient` sigue
  operando sin cambios de código, AC-PX16); `IGDB_PROXY_URL` y `DISCOGS_TOKEN`
  retirados, 0 apariciones en `js/` y 0 llamadas del navegador a
  `api.discogs.com`; API-PX11 `discogsBaseUrl()`/`isDiscogsConfigured()` y ruta
  Discogs `{PROXY_URL}/discogs/...` sin cabecera `Authorization` (AC-PX17);
  MusicBrainz/Cover Art Archive directos; `PROXY_URL` vacío ⇒ `NO_TOKEN` antes
  de construir URL y 0 fetch. Touch-up declarado de un comentario en
  `js/vinyls/vinylsView.js:1965` (hallazgo LOW). code-reviewer APPROVED sin
  hallazgos (waiver: `tests/vinyls/helpers.mjs` aún con `DISCOGS_TOKEN`,
  migración de T-PX08). Smoke AC-PX16/AC-PX17 PASS; `node --check` OK;
  UTF-8 sin BOM; sin `git push`. Cerrada; liberada #195 (T-PX07) con etiqueta
  `ready`.
- T-PX07 `done` (#195): `DISCOGS_TOKEN`/`IGDB_PROXY_URL` ausentes de `js/`
  (0 apariciones); nota de rotación SEC-PX07/AC-PX26/REQ-PX11 añadida en
  `js/config.js` junto a `PROXY_URL` (+8 líneas de comentario, solo
  comentarios): token de `e57a2f9` comprometido, revocar/rotar ANTES de
  desplegar, valor nuevo solo vía `wrangler secret put DISCOGS_TOKEN`,
  BFG/filter-repo opcional con rotación como mitigación aceptada, sin
  imprimir el valor. Exports/valores byte-idénticos (REM-PX01); AC-PX18
  verificado en `vinylsApiClient.js` (NO_TOKEN antes de construir URL, 0
  fetch) sin tocar el fichero; AC-PX21 UTF-8 sin BOM. code-reviewer APPROVED
  sin hallazgos. Waivers: rotación real pendiente de confirmación del
  usuario antes del despliegue; migración de `tests/vinyls/*` es de T-PX08.
  Commit local sin `git push`. Cerrada; liberada #196 (T-PX08) con etiqueta
  `ready` (dependencias T-PX06 y T-PX07 cerradas).
- T-PX08 `done` (#196): `tests/vinyls/` migrados fuera de `DISCOGS_TOKEN`
  (doble de config a `PROXY_URL`/`STEAM_PROXY_URL`, URLs a
  `{PROXY_URL}/discogs/...` sin `Authorization`, AC-V01 con 0 peticiones a
  Discogs y a PROXY_URL) y suite nueva `tests/proxy/proxyWorker.test.mjs`
  (25 tests offline con fetch simulado, AC-PX02..AC-PX15, reloj falso en
  AC-PX09). code-reviewer APPROVED tras 1 ronda de fixes (4 LOW). Suites:
  vinyls 93/93 y proxy 25/25 en verde; cero `DISCOGS_TOKEN` en
  `tests/vinyls/`; UTF-8 sin BOM. T-PX09 (#197) completada:
  `cloudflare/proxy/README.md` (179 líneas, es-ES, UTF-8 sin BOM) con
  despliegue `npx wrangler deploy` (+`--var ALLOWED_ORIGIN:...`, URL
  resultante → `PROXY_URL` en `js/config.js`), los 4 secretos por nombre vía
  `wrangler secret put` (nunca valores), `ALLOWED_ORIGIN` (coma+trim,
  fail-closed) y rotación/higiene del token comprometido en `e57a2f9`
  (revocar/rotar antes de desplegar; extracción con guard anti-vacío,
  `unset old`, nunca impreso). Verificado: `git grep -F <valor e57a2f9>`
  exit 1 / 0 coincidencias; los 3 snippets del README exit 1 / 0; fixtures
  de `tests/proxy/helpers.mjs` dummy. code-reviewer APPROVED (2 rondas:
  2 LOW + patrón grep-1 y snippet de extracción); qa AC-PX22/PX27 PASS.
  Bloqueante de negocio restante (solo usuario): SEC-PX07/AC-PX26 exige revocar o rotar el token de
  Discogs comprometido **antes** de desplegar el cliente.
- Specs citadas por ID: `rg "API-PX01" openspec/changes/proxy-unificado/`
  (AC-PX01..AC-PX27, API-PX01..API-PX11, REQ-PX01..REQ-PX11, D-PX01..D-PX08,
  SEC-PX01..SEC-PX07, NFR-PX01..NFR-PX07, ALG-PX01..ALG-PX04, REM-PX01).
- Mapa de issues (cambio `proxy-unificado`): T-PX01=#189, T-PX02=#190, T-PX03=#191, T-PX04=#192, T-PX05=#193, T-PX06=#194, T-PX07=#195, T-PX08=#196, T-PX09=#197. Las issues bloqueadas se liberan cerrando su dependencia.
- Cadenas: `cloudflare/proxy/src/index.js` T-PX01→T-PX02→T-PX03→T-PX04→
  T-PX05; `cloudflare/proxy/wrangler.toml` T-PX01→T-PX05 (sin solape por la
  cadena); `js/config.js` T-PX06→T-PX07. Ficheros con un solo escritor:
  `js/vinyls/vinylsApiClient.js` (T-PX06), `tests/vinyls/` y `tests/proxy/`
  (T-PX08), `cloudflare/proxy/README.md` (T-PX09).
- Ejecución de suites: glob por directorio
  (`node --test --experimental-test-module-mocks "tests/vinyls/*.test.mjs"` y
  `node --test --experimental-test-module-mocks "tests/proxy/*.test.mjs"`);
  la forma `"tests/**/*.test.mjs"` no aplica a este delta.
- Convención de idioma: commits y mensajes ASCII en inglés
  (`feat(T-PXxx): …`), código/identificadores/campos en inglés, UI y
  documentación explicativa en español (`es-ES`), UTF-8 sin BOM y sin
  caracteres de reemplazo.