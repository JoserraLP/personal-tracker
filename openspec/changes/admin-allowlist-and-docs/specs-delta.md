# specs-delta — Cambio «admin-allowlist-and-docs»

Delta sobre `specs/00-overview.md`. Idioma del documento: español (`es-ES`),
UTF-8 sin BOM; código, identificadores, campos y valores internos en inglés.

## 1. Formato del cambio

| Tipo | Requisitos |
|---|---|
| ADDED | `REQ-L01` … `REQ-L09` |
| MODIFIED | `REQ-A2`, `REQ-A3`, `REQ-F2` |
| REMOVED | Ninguno |

## 2. Requisitos ADDED

| ID | Requisito | Prioridad |
|---|---|---|
| REQ-L01 | Administración dinámica de la allowlist: `ADMIN_EMAIL = "djoserralozanopinilla@gmail.com"` como administrador principal embebido en reglas (`isAdmin()`) y colección raíz `allowedUsers/{normalizedEmail}` (docs inmutables, esquema DB-L01) para el resto de usuarios, con CRUD exclusivo del admin desde la app | must |
| REQ-L02 | Gate de acceso asíncrono *fail-closed* en `js/app.js` (línea 872): la decisión `allowed|denied` se toma con `checkEmailAllowed(user.email, user.emailVerified)` contra Firestore; cualquier error o `emailVerified !== true` deniega y cierra sesión (ALG-L06) | must |
| REQ-L03 | Panel de administración UI: botón `#admin-users-open` en la barra superior visible solo si `isAdminEmail(user.email)` que abre `<dialog id="admin-users-dialog">` para listar, añadir y eliminar correos autorizados (UI-L01…UI-L03) | must |
| REQ-L04 | Aislamiento `owner-only` estricto de las reglas legadas de lectura cruzada: `users/{userId}` (perfil), `recipes`, `ingredients`, `menus`, `tags`, `gym-workouts` y `gym-exercises` (SEC-L04) | must |
| REQ-L05 | Cabecera CSP conservadora en `index.html` con la allowlist exacta de hosts de SEC-L05, sin `unsafe-inline` en `script-src`, y migración del `onerror` inline de `index.html:2702` a delegación JS (ALG-L07) | must |
| REQ-L06 | Hardening de despliegue: `firestore-debug.log` en `.gitignore`, bloque `hosting` en `firebase.json` y comentarios de restricción HTTP referrer + rotación del token histórico de Discogs en `js/config.js` (SEC-L06…SEC-L08) | must |
| REQ-L07 | `README.md` integral en español: 7 secciones — guía de uso completa (las 7 secciones de la app, mapa OpenStreetMap, gestión de usuarios por el admin), configuración de Firebase, despliegue paso a paso desde cero (Auth Google, Firestore, Hosting, `firebase deploy`, `ADMIN_EMAIL`), seguridad, tests (`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`) y desarrollo SDD | must |
| REQ-L08 | Tests: nueva suite `tests/allowlist/*.test.mjs` y actualización de los 6 tests de navegación (`ac-v24-nav-vinyls`, `ac-s23-nav-series`, `ac-g25-nav-games`, `ac-b24-nav-books`, `ac-w14-nav-wishlist`, `ac-e13-nav-experiences`) para mockear el nuevo gate | must |
| REQ-L09 | Modularidad: `js/admin/{allowlistState,allowlistRepository,adminView}.js` + `css/admin.css` sin frameworks ni build step; español de UI, inglés de código, UTF-8 sin BOM (REQ-C3) | must |

## 3. Requisitos MODIFIED

| ID | Redacción tras este cambio |
|---|---|
| REQ-A2 | La allowlist **deja de ser una lista estática en dos copias**: vive en la colección Firestore `allowedUsers/{normalizedEmail}` administrada desde la app por `ADMIN_EMAIL` (REQ-L01). `js/allowed-emails.js` queda deprecado con sus exports intactos (`D-L02`), ya no es la puerta de acceso. En `firestore.rules`, `isAllowedUser()` exige sesión + `email_verified == true` y evalúa `isAdmin() || exists(/databases/$(database)/documents/allowedUsers/$(request.auth.token.email))`. La web comprueba el acceso de forma asíncrona y *fail-closed* contra Firestore (REQ-L02) |
| REQ-A3 | `js/app.js` registra `watchAuthState` y resuelve una única vista visible: `loading → login | allowed | denied`. La transición a `allowed` o `denied` espera a la comprobación asíncrona *fail-closed* (se permanece en `loading` durante la consulta); un error de red/permiso o ausencia de correo produce `denied`. Tras denegar se ejecuta `logout()`, pero el estado `denied` **persiste** (no se cae a `login`) hasta que se pulsa «Volver» |
| REQ-F2 | La infraestructura SDD y de despliegue se conserva, **con la extensión deliberada** de este cambio: `firestore.rules` gana `isAdmin()`, el nuevo `isAllowedUser()`, el `match /allowedUsers/{allowedEmail}` (SEC-L01…SEC-L03) y convierte 7 matches legados a `owner-only` (SEC-L04); `firebase.json` gana el bloque `hosting`; `.gitignore` gana `firestore-debug.log`; `index.html` gana la CSP (SEC-L05); `firestore.indexes.json` queda intacto (`DB-L03`). La publicación manual de reglas se anota en las tareas (patrón T-V14/T-W10) |

## 4. Contratos TypeScript

### 4.1 Modelo de datos (referencia de DB-L01)

```ts
export interface AllowlistEntry {
  email: string;      // normalizado (trim + minúsculas), idéntico al ID del documento
  addedBy: string;    // correo normalizado del admin que lo añadió ("system" en altas por consola)
  addedAt: string;    // ISO YYYY-MM-DDTHH:MM:SSZ — en Firestore es timestamp (serverTimestamp()); se convierte a ISO al leer. Dos notas aparte: (a) fila sintética del admin (D-L01): literales "—" que renderAdminUsers() pinta directamente; (b) fallback de lectura de vuelta fallida (ALG-L08): "—" en lugar de "". En ambos casos formatAddedAt() no se aplica — solo recibe ISO reales de docs
}
```

### 4.2 `js/admin/allowlistState.js` (funciones puras)

```ts
export const ADMIN_EMAIL = "djoserralozanopinilla@gmail.com";
export const EMAIL_PATTERN: RegExp; // /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/

export function normalizeEmail(email: unknown): string;        // ALG-L01
export function isValidEmail(email: unknown): boolean;         // ALG-L02
export function isAdminEmail(email: unknown): boolean;         // ALG-L03
export function canRemoveAllowedEmail(actorEmail: unknown, targetEmail: unknown): boolean; // ALG-L04
export function formatAddedAt(iso: string): string;            // fecha `es-ES` para el listado
```

### 4.3 `js/admin/allowlistRepository.js`

```ts
export function checkEmailAllowed(email: unknown, emailVerified: unknown): Promise<boolean>; // ALG-L05: fail-closed
export function listAllowedUsers(): Promise<AllowlistEntry[]>;       // orderBy addedAt desc (cliente)
export function getAllowlistEntry(email: unknown): Promise<AllowlistEntry | null>;
export function addAllowedUser(email: unknown, addedBy: string): Promise<AllowlistEntry>; // ALG-L08
export function removeAllowedUser(email: unknown, actorEmail: unknown): Promise<void>; // ALG-L09 (actor = correo de la sesión)
```

Sin sesión ⇒ `SESSION_EXPIRED` (patrón SEC-V03) en las funciones de CRUD; solo
`checkEmailAllowed` degrada a `false` (es la puerta, ALG-L05).

### 4.4 `js/admin/adminView.js`

```ts
export function initAdminView(actorEmail: string | null): void; // oculta/muestra #admin-users-open y ata handlers
export function renderAdminUsers(entries: AllowlistEntry[]): void; // #admin-users-list
export function openAdminUsersDialog(): void;
export function closeAdminUsersDialog(): void;
export function refreshAdminUsers(): Promise<void>;             // list + render + errores en español
```

### 4.5 Gate en `js/app.js` (esquema, ALG-L06)

```ts
watchAuthState(async (user) => {
  if (!user) { resetSections(); show(deniedAccess ? "denied" : "login"); return; }
  const allowed = await checkEmailAllowed(user.email, user.emailVerified); // cualquier rechazo o emailVerified !== true ⇒ false
  if (!allowed) { deniedAccess = true; show("denied"); await logout().catch(() => {}); return; }
  deniedAccess = false;
  resetSections();
  initAdminView(user.email);       // botón solo si isAdminEmail(user.email)
  void loadWishlistView();
  void loadExperiencesView();
  renderAllowed(user);
  show("allowed");
});
```

## 5. Base de datos

| ID | Especificación |
|---|---|
| DB-L01 | Colección raíz `allowedUsers/{normalizedEmail}`: el ID del documento es el correo normalizado (`trim` + minúsculas). Campos exactos: `email` (string, idéntico al ID), `addedBy` (string, correo normalizado del admin que dio de alta, `"system"` para altas por consola), `addedAt` (timestamp de Firestore con `serverTimestamp()` en el alta; en cliente se lee y expresa como ISO 8601 `string`, contrato 4.1). Sin subcolecciones; documentos **inmutables** (sin `update`: cambiar un correo = borrar y volver a dar de alta) |
| DB-L02 | Validación en `create`: `data.hasOnly(["email", "addedBy", "addedAt"])`, `data.email is string && data.email.matches('^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$')`, `data.email == allowedEmail` (ID == campo), `data.addedBy is string`, `data.addedAt is timestamp`. Toda validación de formato también en cliente (ALG-L02) con cero escrituras si falla |
| DB-L03 | Sin índices nuevos: `getDoc` por ID y `list` de una colección pequeña no requieren índices compuestos; `firestore.indexes.json` queda byte a byte intacto |
| DB-L04 | Migración: `allowedUsers` arranca vacía; solo `ADMIN_EMAIL` tiene acceso inicial (vía `isAdmin()`, no requiere doc). Correos previos de la lista estática (p. ej. `admin@admin.es`) se dan de alta desde el panel o la consola (`D-L03`) |

## 6. Seguridad

| ID | Especificación |
|---|---|
| SEC-L01 | Nueva helper `isAdmin()`: `request.auth != null && request.auth.token.email_verified == true && request.auth.token.email == "djoserralozanopinilla@gmail.com"` |
| SEC-L02 | `isAllowedUser()` reescrito: `request.auth != null && request.auth.token.email_verified == true && (isAdmin() \|\| exists(/databases/$(database)/documents/allowedUsers/$(request.auth.token.email)))`. La lista hardcodeada se elimina |
| SEC-L03 | `match /allowedUsers/{allowedEmail}`: `get` permitido solo si `isAllowedUser() && (isAdmin() \|\| request.auth.token.email == allowedEmail)`; `list` solo `isAdmin()`; `create` solo `isAdmin() &&` validación DB-L02; `update` denegado (`allow update: if false`); `delete` solo `isAdmin() && allowedEmail != "djoserralozanopinilla@gmail.com"` |
| SEC-L04 | Aislamiento owner-only estricto en los 7 matches exactos: `users/{userId}` (perfil: `allow read` pasa a `isAllowedUser() && isOwner(userId)`), `users/{userId}/recipes/{itemId}`, `users/{userId}/ingredients/{itemId}`, `users/{userId}/menus/{itemId}`, `users/{userId}/tags/{itemId}`, `users/{userId}/gym-workouts/{itemId}` y `users/{userId}/gym-exercises/{itemId}` — estos 6 pasan de `allow read: if isAllowedUser()` a `allow read, write: if isAllowedUser() && isOwner(userId)`. El resto de matches owner-only existentes quedan intactos. **Excepción declarada a propósito**: `match /catalog/{mediaId}` (y su subárbore `/{document=**}`) permanece compartido — `allow read: if isAllowedUser()`, `allow write: if false` — por ser catálogo global de solo lectura, no un dato personal |
| SEC-L05 | CSP en `<meta http-equiv="Content-Security-Policy" content="…">` como primera etiqueta tras `<meta charset>`/viewport en `<head>`, con `content` exacto (una sola línea): `default-src 'self'; script-src 'self' https://www.gstatic.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: blob: https://unpkg.com https://image.tmdb.org https://tile.openstreetmap.org https://openlibrary.org https://covers.openlibrary.org https://coverartarchive.org https://flagcdn.com https://api.open-meteo.com https://media.rawg.io https://cdn.akamai.steamstatic.com https://shared.akamai.steamstatic.com https://*.googleusercontent.com; connect-src 'self' https://www.gstatic.com https://*.googleapis.com https://api.themoviedb.org https://api.rawg.io https://openlibrary.org https://covers.openlibrary.org https://coverartarchive.org https://api.open-meteo.com https://geocoding-api.open-meteo.com https://musicbrainz.org https://*.workers.dev; font-src 'self' data:; frame-src https://accounts.google.com; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`. **Sin `unsafe-inline` en `script-src`**; el `onerror` inline de `index.html:2702` se elimina (ALG-L07). `frame-ancestors` no va en meta (D-L06) |
| SEC-L06 | `.gitignore` incluye `firestore-debug.log` (verificable con `git check-ignore`) |
| SEC-L07 | `firebase.json` gana `"hosting"`: `"public": "."`, `ignore` que excluye del CDN todos los artefactos internos: `firebase.json`, `**/.*` (incluye `.wrangler/`, `.git/`, `.opencode/`), `**/node_modules/**`, `openspec/**`, `specs/**`, `tests/**`, `scripts/**`, `cloudflare/**`, `tasks.md`, `README.md`, `firestore.rules`, `firestore.indexes.json`, `firestore-debug.log`, `run-next-issues.ps1`, `_site/**`, `temp-original-clone/**`, `opencode-session.log`, `session-failure.txt`, `candidate.json`, `sdd_prompt.md`, `__pycache__/**`; y cabeceras `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` |
| SEC-L08 | `js/config.js` (solo comentarios): para cada API key, instrucción de restringirla por HTTP referrer al dominio de despliegue (Google Cloud Console → Credentials / RAWG dashboard); y refuerzo de la rotación obligatoria del token histórico de Discogs (ya publicado en git) con el valor nuevo solo como secreto del Worker (`wrangler secret put DISCOGS_TOKEN`), sin imprimir el valor antiguo |

## 7. UI

| ID | Especificación |
|---|---|
| UI-L01 | Botón `#admin-users-open` «Usuarios» en `.app-topbar__actions` (junto a `#btn-logout`): `type="button"`, `hidden` por defecto, se muestra solo con `isAdminEmail(user.email)` en `initAdminView`; en `login`/`denied`/`loading` no existe visible (la topbar solo vive en `allowed`, REQ-A4 intacto) |
| UI-L02 | `<dialog id="admin-users-dialog" aria-labelledby="admin-users-title">` con: `#admin-users-title` («Usuarios autorizados»), `#admin-users-list` (lista de correos con `data-allowed-email`, fecha con `formatAddedAt` y, si corresponde, la etiqueta «Administrador principal» para `ADMIN_EMAIL` sin botón de baja — fila sintética que inyecta `renderAdminUsers()` en memoria con el **literal de texto** `addedBy: "—"` y `addedAt: "—"` (sin doc, D-L01; el literal se pinta directamente y **no pasa por `formatAddedAt()`**, que solo recibe ISO reales de docs), `#admin-users-form` con `#admin-users-email` (input `type="email"`), `#admin-users-add` («Añadir») y `#admin-users-error` (`role="alert"`, avisos en español), `#admin-users-close` («Cerrar»). Cada fila de no-admin lleva un botón «Eliminar» con el atributo **repetible** `data-admin-remove` (no un ID, que solo puede existir una vez por documento) |
| UI-L03 | Mobile-first con objetivos táctiles >= 44px en botón, filas e inputs (`css/admin.css`); el diálogo usa `showModal()`; el listado muestra estado vacío en español («Todavía no hay usuarios autorizados.»), errores de red («No se pudo consultar la lista. Inténtalo de nuevo.») y confirmación en español tras alta/baja; `refreshAdminUsers()` relee la colección tras cada escritura |

## 8. Algoritmos

| ID | Función | Especificación |
|---|---|---|
| ALG-L01 | `normalizeEmail(email)` (puro) | `typeof email === "string" ? email.trim().toLowerCase() : ""` (mismo contrato histórico de `js/allowed-emails.js`) |
| ALG-L02 | `isValidEmail(email)` (puro) | `EMAIL_PATTERN.test(normalizeEmail(email))`; patrón único compartido con DB-L02 (cliente y reglas usan la misma forma) |
| ALG-L03 | `isAdminEmail(email)` (puro) | `normalizeEmail(email) === ADMIN_EMAIL` |
| ALG-L04 | `canRemoveAllowedEmail(actor, target)` (puro) | `isAdminEmail(actor) && normalizeEmail(target) !== ADMIN_EMAIL`; la vista oculta/deshabilita el botón y el repositorio vuelve a comprobarlo antes de escribir (defensa en profundidad; la regla SEC-L03 es la autoridad) |
| ALG-L05 | `checkEmailAllowed(email, emailVerified)` | `normalizeEmail`; `emailVerified !== true` ⇒ `false` (mismo criterio que las reglas SEC-L01/SEC-L02); si `isAdminEmail` ⇒ `true` sin red; si vacío ⇒ `false`; si no hay sesión ⇒ `false`; `getDoc(doc(db, "allowedUsers", normalized))` ⇒ `exists() ? true : false`; **cualquier rechazo** (red, `permission-denied`) ⇒ `false` (*fail-closed*), sin fallback a la lista estática (D-L04) |
| ALG-L06 | Gate en `watchAuthState` | Sin usuario ⇒ comportamiento actual (`resetSections` + `login`/`denied` persistente). Con usuario ⇒ permanecer en `loading` hasta resolver `checkEmailAllowed`; `false` ⇒ `deniedAccess = true`, `show("denied")` y `logout()` con `catch` vacío; `true` ⇒ `initAdminView(user.email)`, precarga diferida de vistas, `renderAllowed(user)` y `show("allowed")`. El estado `denied` sigue persistiendo hasta «Volver» (AC-A3 intacto) |
| ALG-L07 | Delegación del `onerror` de portadas | Listener en fase de captura sobre `document`: `error` sobre un `IMG` ⇒ `target.dataset.missing = "true"` (sustituye al atributo inline eliminado de `index.html:2702`); el CSS existente reacciona al atributo `[data-missing]` (selector ya presente en las hojas de estilo), sin cambios en las vistas |
| ALG-L08 | `addAllowedUser(email, addedBy)` | `isValidEmail` o `throw` con aviso en español y **cero escrituras**; si el doc ya existe ⇒ aviso «Ese correo ya está autorizado.» sin escribir; `setDoc` con `{ email: normalized, addedBy: normalizeEmail(addedBy), addedAt: serverTimestamp() }` y, como `serverTimestamp()` es pendiente de resolver, **lectura de vuelta** con `getAllowlistEntry(normalized)` para devolver la `AllowlistEntry` real con `addedAt` ya convertido a ISO; si la lectura de vuelta falla, el valor de `addedAt` es el literal `"—"` (nunca `""`), que el render pinta directamente sin `formatAddedAt()` (contrato 4.1) |
| ALG-L09 | `removeAllowedUser(email, actorEmail)` | `canRemoveAllowedEmail(actorEmail, email)` (el caller rellena `actorEmail` con el correo de la sesión) o `throw` «No puedes eliminar al administrador principal.» sin escritura; `deleteDoc`; segura ante doc inexistente (`ignoreUndefined`/catch de `not-found` ⇒ no-op) |

## 9. Decisiones

| ID | Decisión |
|---|---|
| D-L01 | `ADMIN_EMAIL` es el único admin embebido en `firestore.rules` (`isAdmin()`); no necesita doc en `allowedUsers`. El diálogo lo muestra siempre: `renderAdminUsers()` inyecta una fila sintética en memoria para `ADMIN_EMAIL` (etiqueta «Administrador principal», literales `addedBy: "—"` y `addedAt: "—"` pintados directamente sin `formatAddedAt()`, sin botón de baja), aunque no exista doc en la colección |
| D-L02 | `js/allowed-emails.js` se conserva **deprecado** con `ALLOWED_EMAILS`, `normalizeEmail` e `isEmailAllowed` intactos para no romper imports ni referencias documentales durante la transición; nada lo usa ya como puerta (REQ-A2 MODIFIED). Los 6 tests de navegación dejan de mockearlo a favor del nuevo gate |
| D-L03 | Arranque: `allowedUsers` vacía ⇒ solo `ADMIN_EMAIL` entra; `admin@admin.es` y cualquier correo previo se dan de alta desde el panel (o la consola) y aparecen reflejados en el README |
| D-L04 | *Fail-closed* sin excepciones: error de red, `permission-denied`, correo nulo o sin sesión ⇒ `denied` + `logout()`; nunca se degrada a la lista estática ni a `allowed` |
| D-L05 | Documentos inmutables: no hay `update` en `allowedUsers`; modificar un correo es baja + alta (DB-L01) |
| D-L06 | La CSP va en `<meta>` (no hay servidor propio en local); `frame-ancestors` no es soportado por meta, por lo que la protección anti-framing se refuerza con `X-Frame-Options: DENY` en las cabeceras de `hosting` (SEC-L07) |
| D-L07 | Hosting en la raíz del repo (`public: "."`) con `ignore` explícito: sin build step (REQ-C1 intacto) y sin subir specs, tests ni scripts al CDN |
| D-L08 | El botón de administración se decide por correo (`isAdminEmail`), no por claims/custom claims: coincide con la autoridad de las reglas y evita dependencias de Auth admin |

## 10. Criterios de aceptación (Given-When-Then)

| ID | Criterio |
|---|---|
| AC-L01 | **Given** `ADMIN_EMAIL` autenticado, **when** pulsa `#admin-users-open`, **then** se abre `#admin-users-dialog` con `#admin-users-list` mostrando los docs de `allowedUsers` (correo, `addedBy`, fecha `es-ES`) y su propio correo etiquetado «Administrador principal» con los literales `addedBy: "—"` y `addedAt: "—"`, sin botón de baja |
| AC-L02 | **Given** el diálogo abierto, **when** se añade `nuevo@example.com` (válido), **then** existe `allowedUsers/nuevo@example.com` con `hasOnly` exacto (`email`, `addedBy`, `addedAt`) y aparece en el listado; **when** se introduce `no-es-correo`, **then** `#admin-users-error` muestra aviso en español y hay **cero escrituras** |
| AC-L03 | **Given** el panel, **when** se intenta eliminar `ADMIN_EMAIL` (botón oculto o llamada forzada), **then** el cliente no escribe y Firestore deniega el `delete` (SEC-L03; verificación en T-L17(b): `grep` afirma `allowedEmail != "djoserralozanopinilla@gmail.com"` en la cláusula `delete`) |
| AC-L04 | **Given** un correo en la lista, **when** el admin lo elimina desde el panel, **then** desaparece del listado tras `refreshAdminUsers()` y el siguiente login de ese correo termina en `denied` |
| AC-L05 | **Given** un usuario no admin autenticado, **when** se renderiza la barra superior, **then** `#admin-users-open` está oculto y, si fuerza `list`/`create`/`delete` sobre `allowedUsers`, Firestore los deniega (verificación en T-L17(b): `grep` afirma `isAdmin()` en esas cláusulas; mismo método que AC-L09) |
| AC-L06 | **Given** un usuario con sesión y correo sin doc en `allowedUsers`, **when** el gate ejecuta `checkEmailAllowed`, **then** termina en `denied` con el aviso existente y `logout()`; **when** `getDoc` rechaza por red caída, **then** también termina en `denied` (*fail-closed*), nunca en `allowed`; **when** la sesión tiene `emailVerified !== true` (incluso con doc en la lista o siendo `ADMIN_EMAIL`), **then** termina en `denied` — criterio idéntico a `email_verified` en SEC-L01/SEC-L02 |
| AC-L07 | **Given** un correo en `allowedUsers`, **when** el gate lo comprueba, **then** se llega a `allowed` y `deniedAccess` queda en `false`; **when** se pulsa «Salir» y se vuelve a entrar, **then** se observa la secuencia `loading → allowed` (o `loading → denied` si el correo ya no está en la lista), sin render de `allowed` antes de resolver la consulta |
| AC-L08 | **Given** reglas publicadas, **when** el usuario B intenta leer `users/A` (perfil), `users/A/recipes/…`, `users/A/ingredients/…`, `users/A/menus/…`, `users/A/tags/…`, `users/A/gym-workouts/…` o `users/A/gym-exercises/…` de A, **then** Firestore deniega; **when** B lee los suyos propios, **then** permite. **Método de verificación único** (sin dependencias nuevas): inspección estática de `firestore.rules` con comandos `grep`/`node -e` de T-L17 que afirman las 7 rutas exactas con `isOwner(userId)` de SEC-L04 |
| AC-L09 | **Given** un usuario no admin, **when** intenta `get` de su propio doc permitido existe, **then** lo lee; **when** intenta `get` de otro correo, **then** deniega; **when** `ADMIN_EMAIL` hace `list`, **then** ve la colección; **when** un no admin hace `list`/`create`/`delete`, **then** deniega (inspección estática de SEC-L03 en T-L17, mismo método que AC-L08) |
| AC-L10 | **Given** un doc existente en `allowedUsers`, **when** se intenta `update` de cualquier campo, **then** Firestore deniega (inmutabilidad DB-L01; inspección estática de `allow update: if false` en T-L17, mismo método que AC-L08) |
| AC-L11 | **Given** `index.html`, **when** se inspecciona el `<head>`, **then** existe la meta CSP de SEC-L05 sin `unsafe-inline` en `script-src`, hay **0** coincidencias de `onerror=` en el fichero y, con una portada rota, la tarjeta de vinilo sigue mostrando su placeholder (ALG-L07; cláusula runtime verificada en el paso manual T-L17(d)) |
| AC-L12 | **Given** el repo, **when** se ejecuta `git check-ignore firestore-debug.log` y se parsea `firebase.json`, **then** el log está ignorado, el bloque `hosting` existe con `public`, `ignore` y cabeceras de SEC-L07, y el `ignore` cubre explícitamente los artefactos internos locales (`firestore-debug.log`, `tasks.md`, `run-next-issues.ps1`, `_site/`, `temp-original-clone/`, `**/.*`, `**/node_modules/**`, `openspec/`, `specs/`, `tests/`, `scripts/`, `cloudflare/`) para que no se publiquen al CDN |
| AC-L13 | **Given** `README.md`, **when** se lee, **then** tiene 7 secciones que incluyen guía de uso de las 7 secciones de la app con el mapa OpenStreetMap, gestión de usuarios por el admin, despliegue paso a paso (Auth Google → Firestore → Hosting → `firebase deploy` → alta de `ADMIN_EMAIL`) y la suite completa de tests |
| AC-L14 | **Given** el repo tras implementar, **when** se ejecuta `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`, **then** todas las suites pasan, incluidos `tests/allowlist/` y los 6 tests de navegación actualizados |
| AC-L15 | **Given** los ficheros del cambio, **when** se inspeccionan, **then** están en UTF-8 sin BOM, con UI y docs en español e identificadores/código en inglés |
| AC-L16 | **Given** la app cargada en el navegador, **when** se abre la página, **then** todos los imports ESM resuelven y la consola no muestra errores (AC-F1 intacto) pese a la CSP |

## 11. Calidad y riesgos técnicos

| ID | Especificación |
|---|---|
| NFR-L01 | Todos los ficheros nuevos en UTF-8 sin BOM con tildes/enes correctas; suite completa en verde; sin dependencias nuevas. Tarea propietaria: aplicada fila a fila por T-L01…T-L16 y verificada al cierre por T-L17 |
| Q-L01 | Verificación de la allowlist CSP contra el repositorio antes de cerrar (grep de hosts en `js/`, `index.html`, `css/`): los hosts del bloque SEC-L05 son la línea base; toda ampliación (p. ej. `musicbrainz.org` y `geocoding-api.open-meteo.com` ya incluidos por uso verificado) exige evidencia de uso real. Si la app muestra una petición bloqueada en consola tras AC-L11, se amplía con esa evidencia |
| Q-L02 | Publicación manual de reglas (convención del proyecto): sin publicar tras implementar, `allowedUsers` no existe y el gate *fail-closed* deniega a todos los no-admin; anotado en REQ-F2 MODIFIED y en las tareas |
| Q-L03 | Id de documento == correo normalizado: Firestore no normaliza `request.auth.token.email`; se asume que el token de Google va en minúsculas (comportamiento habitual). Si un correo llegara con mayúsculas, `exists()` no encontraría el doc y el usuario quedaría denegado (*fail-closed*, recuperable re-dando de alta el correo en su forma normalizada) |
