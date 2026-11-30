# Proxy unificado — Cloudflare Worker (`cloudflare/proxy/`)

Worker único que centraliza las credenciales de **Steam**, **IGDB** y **Discogs**
para que el SPA estático nunca las expose. Rutas: `/` (health), `/login`,
`/callback`, `/owned?steamid=` (Steam), `/igdb/*` (IGDB, desplegado pero no
cableado en la app) y `/discogs/*` (Discogs, usado por los vinilos).

Documentación de despliegue e higiene de secretos conforme a **NFR-PX07**,
**SEC-PX01**, **AC-PX22** y **AC-PX27**. Codificación UTF-8 sin BOM en código y
documentos (**NFR-PX06**). Sin dependencias npm ni build: `wrangler.toml` +
`src/index.js` en ESM plano.

> **Regla de oro (SEC-PX01):** en este repositorio **solo se documentan los
> nombres** de los secretos, nunca sus valores. Los valores viajan únicamente
> por `wrangler secret put` y por `wrangler.toml` solo pueden figurar `name`,
> `main`, `compatibility_date` y `[vars] ALLOWED_ORIGIN`.

## Estructura

```
cloudflare/proxy/
├── wrangler.toml    # name, main, compatibility_date y [vars] ALLOWED_ORIGIN (SEC-PX01)
├── src/index.js     # Worker ESM sin bundler ni dependencias
└── README.md        # este documento (NFR-PX07)
```

## Despliegue (`wrangler deploy`)

Desde `cloudflare/proxy/`, la primera vez:

```bash
cd cloudflare/proxy
npx wrangler login
```

Configurar los secretos (ver sección siguiente) y desplegar fijando el origen
real en `ALLOWED_ORIGIN`:

```bash
npx wrangler deploy --var "ALLOWED_ORIGIN:https://<tu-usuario>.github.io,http://localhost:5500"
```

`wrangler deploy` imprime la URL del Worker, del estilo
`https://personal-tracker-proxy.<subdominio>.workers.dev`. Esa URL **es** el
valor de `PROXY_URL`: cópiala literalmente en `js/config.js` (`PROXY_URL`, que
además alimenta al alias deprecado `STEAM_PROXY_URL`). Es un dato público de
configuración, no un secreto; lo que protege el Worker son sus secretos del
lado servidor.

Prueba rápida tras el despliegue (debe devolver `200` con `{ok:true,
service:"unified-proxy", routes:[…]}`):

```bash
curl -sS https://personal-tracker-proxy.<subdominio>.workers.dev/
```

Para probar en local: `npx wrangler dev`. Si usas `.dev.vars` para simular
secretos en desarrollo, **no lo commitees nunca** (el repo ya excluye
`.wrangler/`; añade `.dev.vars` a `git ignore` si no figura).

## Secretos (solo nombres — SEC-PX01, AC-PX22)

Los cuatro secretos del Worker se gestoran **exclusivamente** con
`wrangler secret put`, que los cifra en la cuenta de Cloudflare y **no** los
escribe en el repo ni en `wrangler.toml`. Ejecuta uno por uno y pega el valor
en el prompt interactivo (el valor no se guarda en el historial de la shell si
usas el prompt, nunca como argumento en la línea de órdenes):

```bash
cd cloudflare/proxy
npx wrangler secret put STEAM_API_KEY        # clave de la Web API de Steam
npx wrangler secret put IGDB_CLIENT_ID       # Client-ID de la app Twitch/IGDB
npx wrangler secret put IGDB_CLIENT_SECRET   # Client-Secret de la app Twitch/IGDB
npx wrangler secret put DISCOGS_TOKEN        # token personal de Discogs (rotado, ver abajo)
```

Ninguna respuesta, log ni mensaje de error del Worker incluye el valor de estos
secretos; los errores pueden **nombrar** la variable (p. ej. `500 «Falta
STEAM_API_KEY en el Worker.»`) pero jamás imprimir su contenido. Para auditar
qué está configurado, usa `npx wrangler secret list`: muestra nombres, no
valores.

## `ALLOWED_ORIGIN`

CORS por lista blanca, coincidente con el contrato del Worker:

- **Formato:** lista de orígenes separada por comas; cada valor se recorta con
  `trim()` y las entradas vacías se descartan. Coincidencia **exacta** de
  `Origin`, eco del origen permitido y `Vary: Origin`; origen fuera de lista ⇒
  `403` sin cabeceras CORS.
- **Ejemplo** (producción + desarrollo local con Live Server):

  ```toml
  # wrangler.toml (placeholder)
  [vars]
  ALLOWED_ORIGIN = "https://tu-usuario.github.io,http://localhost:5500"
  ```

- **Obligatorio en producción:** sin `ALLOWED_ORIGIN` el Worker **falla
  cerrado** y devuelve `403` a toda petición con `Origin` (decisión deliberada
  del diseño: un proxy público que relee secretos no puede quedar abierto por
  una variable sin configurar). El valor del `wrangler.toml` versionado es un
  **placeholder**; fija el real en el despliegue con `--var` como se muestra
  arriba.

## Rotación e higiene de secretos (AC-PX27)

- **Token de Discogs comprometido:** el valor histórico del token estuvo
  commiteado en `js/config.js` y se publicó en GitHub (commit `e57a2f9`). Se
  considera **comprometido**: hay que **revocarlo/rotarlo en Discogs** (Discogs
  → Developers → Tokens) **antes** de desplegar el cambio de cliente, y el
  nuevo valor solo debe existir como secreto del Worker, registrado con
  `npx wrangler secret put DISCOGS_TOKEN`. Este README **no imprime ni describe
  el valor antiguo** (AC-PX27).
- **Estado del historial:** aunque el fichero ya no contenga el token, el valor
  sigue visible en `git log`. Reescribir el historial (`git filter-repo` o BFG)
  es **opcional**: si no se hace, la rotación es la mitigación aceptada y queda
  anotada. Si algún día se publica el repo o se rota por sospecha de abuso,
  repite el procedimiento con los demás secretos.
- **Política general (SEC-PX01):**
  1. Nunca escribir secretos en `js/config.js`, `wrangler.toml`, tests, logs ni
     mensajes de error: solo nombres.
  2. Nunca pasar valores como argumentos de comando (`wrangler secret put X` +
     prompt, o stdin); nunca pegar valores en issues, PRs ni chats.
  3. Rotar ante cualquier fuga o salida del equipo; revisar periódicamente con
     `wrangler secret list` que solo existen los cuatro nombres de arriba.
  4. No commitear `.wrangler/` ni `.dev.vars` (contienen estado local).

## Verificación de higiene (cero valores en el árbol)

Comprobación reproducible desde la raíz del repo (los resultados esperados son
**0 coincidencias**; las menciones a los nombres en comentarios, tests y este
README son documentación permitida, no valores):

```bash
# 1) Ninguna asignación literal de los secretos del Worker:
grep -rnE "(STEAM_API_KEY|IGDB_CLIENT_SECRET|DISCOGS_TOKEN)[\"']?\s*[:=]\s*[\"'][A-Za-z0-9]{8,}" \
  --exclude-dir=node_modules --exclude-dir=.git .

# 2) Ninguna cabecera Discogs con token incrustado fuera del Worker:
grep -rn "Discogs token=[A-Za-z0-9]" --exclude-dir=node_modules --exclude-dir=.git .

# 3) Ningún client_secret literal de Twitch/IGDB:
grep -rniE "client[_-]?secret\s*[:=]\s*[\"'][A-Za-z0-9]{12,}" \
  --exclude-dir=node_modules --exclude-dir=.git .
```

> **Nota (patrón deliberado):** el punto 1 **omite a propósito**
> `IGDB_CLIENT_ID`: el Client-ID de Twitch/IGDB es un identificador **público**
> de la app, no un secreto (SEC-PX01); la auditoría busca solo los tres valores
> confidenciales (`STEAM_API_KEY`, `IGDB_CLIENT_SECRET`, `DISCOGS_TOKEN`). Que
> no aparezca en el patrón no significa que falte: su inclusión generaría falsos
> positivos en documentación permitida.

> **Nota (fixtures de test):** `tests/proxy/helpers.mjs` (líneas 35-38) define
> secretos de prueba **obviamente falsos** y autorreconocibles (p. ej.
> `discogs-token-value`). El patrón del punto 1 busca formatos **reales** de
> token —cadena alfanumérica continua de ≥8 caracteres, sin guiones—, así que
> esos fixtures no cuentan como coincidencias y el resultado esperado sigue
> siendo 0.

Además, el valor del token comprometido en `e57a2f9` se extrae de su
`js/config.js` (que lo definía como `export const DISCOGS_TOKEN = "…"`) y se
busca en el árbol **sin imprimirlo nunca**. Si la extracción falla (valor
vacío), el script **aborta** en lugar de ejecutar `git grep -F` con patrón
vacío — lo que, como se comprobó, casa todas las líneas del repo:

```bash
old=$(git show e57a2f9:js/config.js \
  | grep -oE 'export const DISCOGS_TOKEN[[:space:]]*=[[:space:]]*"[^"]+"' \
  | cut -d'"' -f2)
if [ -z "$old" ]; then
  echo 'ERROR: no se pudo extraer el token de e57a2f9 (formato esperado: export const DISCOGS_TOKEN = "…"); se aborta sin ejecutar git grep.' >&2
else
  git grep -F "$old" -- .
fi
unset old
# esperado: sin resultados (exit 1, 0 coincidencias) en el árbol versionado actual
```

`unset old` garantiza que el valor comprometido **no permanezca** en el entorno
de la shell tras la comprobación. No actives `set -x` ni hagas `echo "$old"`
durante esta verificación: volcar el token a la terminal o al log contravendría
AC-PX27 (este documento y los comandos nunca deben imprimir el valor).

**NFR-PX06:** todos los ficheros de este cambio (incluido este README) son
UTF-8 sin BOM; acentos y eñe intactos.
