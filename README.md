# Personal Tracker

Aplicación web para llevar tu **registro personal de ocio y vida**: películas, series,
juegos, libros, vinilos, wishlist de compras y experiencias con mapa. Es una SPA sin
build step (`index.html` carga `js/app.js` como módulo ESM nativo) servida por Firebase
Hosting, con acceso restringido por allowlist en Firestore y administración dinámica de
usuarios desde el propio panel. La especificación viva está en `specs/` y los cambios
en `openspec/changes/`.

## 1. Presentación

- **Stack**: HTML + CSS + JavaScript (ESM) sobre Firebase (Auth con Google, Firestore,
  Hosting). Sin framework ni paso de compilación.
- **Acceso**: solo entra quien está en la allowlist dinámica `allowedUsers` (o el
  administrador principal). El gate es asíncrono y *fail-closed* contra Firestore.
- **Privacidad**: todos los datos personales son *owner-only*; solo `/catalog` es de
  lectura compartida (catálogo global).
- **Servir en local**: abre la raíz con un servidor estático (p. ej. Live Server de
  VS Code) y entra en `http://localhost:5500`. Para emulator: `firebase emulators:start`.

## 2. Guía de uso (las 7 secciones)

Navegación por pestañas desde el dashboard; cada sección lee/escribe solo tus datos.

1. **Películas**: ficha TMDB, estado (pendiente/viendo/vista/abandonada), nota 0–10,
   reseña, etiquetas, colecciones y favoritas.
2. **Series**: series y episodios favoritos con progreso, estado y puntuación.
3. **Juegos**: catálogo RAWG, estado, horas jugadas (playtime de Steam), DLCs y
   colecciones.
4. **Libros**: registro tipo OpenLibrary, páginas, formato, notas y estanterías.
5. **Vinilos**: colección con portada (Cover Art Archive), estado de pressing,
   precio, tracks y estanterías (`vinyl_collections`).
6. **Wishlist**: cosas que comprar con precio, descripción, URL y foto; lista privada
   con categorías propias.
7. **Experiencias**: cosas vividas o pendientes con título, fecha, marcar hecho y
   categorías. Incluye **mapa OpenStreetMap** con la ubicación de cada experiencia
   (pan/zoom); las coordenadas se resuelven vía geocodificación de Open-Meteo.

Además: notificaciones privadas y perfil editable (nombre, foto, email).

## 3. Gestión de usuarios (admin)

- **ADMIN_EMAIL**: `djoserralozanopinilla@gmail.com` está embebido en `firestore.rules`
  como administrador principal vía `isAdmin()` (SEC-L01). Entra siempre con sesión
  verificada y es el único que puede listar, dar de alta y bajar correos.
- **Colección**: los demás usuarios viven en la colección raíz
  `allowedUsers/{normalizedEmail}` con campos exactos `email`, `addedBy` y `addedAt`
  (documentos **inmutables**: cambiar un correo = borrar + volver a dar de alta; el
  `update` lo deniega Firestore).
- **Panel**: el admin abre «Gestión de usuarios» (`#admin-users-open`, visible solo si
  es `isAdmin()`), da de alta, corrige o elimina correos validados con el mismo patrón
  de email que las reglas, y elimina con confirmación. El botón de borrar `ADMIN_EMAIL`
  está oculto y Firestore prohíbe ese `delete`.
- **Ejemplo**: `admin@admin.es` es un correo típico de invitado que el alta desde el
  panel (o desde la consola con `addedBy: "system"`).
- **Arranque (migración)**: `allowedUsers` empieza **vacía**; solo `ADMIN_EMAIL` tiene
  acceso inicial (no requiere documento, basta `isAdmin()`). Los correos de la antigua
  lista estática se dan de alta desde el panel. Un correo fuera de la lista ve
  «Acceso no autorizado» y se cierra su sesión (*fail-closed*, sin fallback).

## 4. Configuración de Firebase

1. Crea un proyecto en [Firebase console](https://console.firebase.google.com/).
2. **Authentication → Sign-in method**: habilita **Google**.
3. **Firestore Database**: crea la base de datos (modo producción; las reglas hacen de
   firewall — no existe modo «abierto» útil aquí).
4. **Project settings → Your apps → Web app**: copia el objeto de configuración
   (`apiKey`, `authDomain`, `projectId`, …) a `js/config.js` (`firebaseConfig`). Son
   identificadores públicos; la protección real la ejercen `firestore.rules`.
5. `firebase login` y, en la raíz del repo, `firebase use --add` para apuntar el CLI al
   proyecto (no hay `.firebaserc` versionado).

## 5. Despliegue paso a paso (desde cero)

1. **Auth Google** y **Firestore** creados (sección 4).
2. **Hosting**: `firebase.json` ya define `hosting` con `"public": "."` (sin build
   step), `ignore` exhaustivo para que nada interno (`openspec/`, `specs/`, `tests/`,
   `scripts/`, `cloudflare/`, reglas, logs, `.git`, `node_modules`, etc.) llegue al CDN
   y cabeceras `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` y
   `X-Frame-Options: DENY`.
3. Despliega: `firebase deploy` (o `firebase deploy --only hosting`).
4. **Publica las reglas manualmente** (convención del proyecto): Firebase console →
   Firestore Database → Reglas, y pega `firestore.rules`. *Sin publicarlas,
   `allowedUsers` no existe y el gate deniega a todos los no-admin.*
5. **Seed de `ADMIN_EMAIL`**: entra una vez con Google usando `ADMIN_EMAIL` (verifica
   `email_verified`); no necesita documento. Da de alta tu correo de prueba (p. ej.
   `admin@admin.es`) desde el panel y comprueba acceso/aislamiento.
6. Añade el dominio de Hosting a los **authorized domains** de Auth.

## 6. Seguridad

- **Allowlist dinámica**: `isAdmin()` + `allowedUsers` en `firestore.rules`;
  `isAllowedUser()` exige sesión con `email_verified == true`. Datos *owner-only*
  excepto `/catalog` (solo lectura).
- **CSP**: meta `Content-Security-Policy` estricta en `index.html` (sin `unsafe-inline`
  en `script-src`); el anti-framing se refuerza con `X-Frame-Options: DENY` en hosting
  porque `frame-ancestors` no funciona en `<meta>`.
- **Claves de APIs**: restringidas por **HTTP referrer** al dominio de despliegue
  (Google Cloud Console → Credentials para TMDB/Open-Meteo; dashboard de RAWG). Ver
  comentarios en `js/config.js`.
- **Rotación obligatoria — token histórico de Discogs**: un token antiguo quedó
  publicado en el histórico de git; **rota el token** en Discogs y usa el nuevo solo
  como secreto del Worker Cloudflare (`wrangler secret put DISCOGS_TOKEN`), nunca en
  código ni logs.
- **Artefactos locales**: `firestore-debug.log`, logs de sesión y `.wrangler/` (contiene
  PII) están en `.gitignore` y excluidos del CDN.

## 7. Tests y desarrollo SDD

- **Suite completa**: `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`.
- **Desarrollo SDD**: especificación por deltas en `openspec/changes/*/{proposal.md,
  specs-delta.md,tasks.md}` con IDs trazables (`REQ-*`, `SEC-*`, `DB-*`, `AC-*`); cola
  de tareas en `tasks.md`; tooling en `.opencode/` y `opencode.jsonc` (roles devops,
  dev-frontend, dev-backend, qa-engineer, tech-lead, code-reviewer).
- **Verificación de reglas**: inspección estática (`grep`/`node -e`) de `firestore.rules`
  (dry-run del CLI solo con proyecto activo; waiver documentado con conteo de llaves).
