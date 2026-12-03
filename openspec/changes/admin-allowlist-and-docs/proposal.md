# Propuesta — Cambio «admin-allowlist-and-docs»

## 1. Por qué

Hoy la allowlist vive en **dos copias estáticas sincronizadas a mano**
(`js/allowed-emails.js` y `isAllowedUser()` en `firestore.rules`): cada alta o
baja exige tocar código, commitear y publicar reglas a mano. Además, el gate de
`js/app.js:872` es **síncrono** (`isEmailAllowed(user.email)`), la lectura del
perfil y de recetas/gimnasio sigue abierta a cualquier autorizado (reglas
legadas de «amigos» que ya no tienen UI), no existe cabecera CSP, el
`firestore-debug.log` puede colarse en git, `firebase.json` no configura
`hosting` y el `README.md` sigue describiendo el núcleo base de hace meses.

**Este cambio** convierte la allowlist en una colección Firestore gestionable
desde la propia app por un administrador principal fijo
(`ADMIN_EMAIL = "djoserralozanopinilla@gmail.com"`), endurece el aislamiento de
datos a `owner-only` estricto, añade CSP conservadora, endurece el despliegue
(`hosting`, `.gitignore`) y reescribe la documentación para que el proyecto sea
desplegable desde cero por alguien que llegue nuevo al repositorio.

## 2. Alcance

### 2.1 Incluido

1. **Administrador principal y colección `allowedUsers`** (`D-L01`):
   `ADMIN_EMAIL` es el único administrador embebido en las reglas
   (`isAdmin()`); la nueva colección raíz `allowedUsers/{normalizedEmail}`
   (docs inmutables con `email`, `addedBy`, `addedAt`, validados con `hasOnly`
   + regex) alberga al resto de usuarios. `isAllowedUser()` pasa a
   `isAdmin() || exists(/databases/$(database)/documents/allowedUsers/$(request.auth.token.email))`
   exigiendo `email_verified == true`.
2. **Reglas de `allowedUsers`**: `get` solo para el propio correo o admin;
   `list`, `create` y `delete` exclusivos de admin, con `delete` de
   `ADMIN_EMAIL` prohibido; `update` denegado (inmutabilidad).
3. **Aislamiento owner-only estricto, con catálogo compartido**: las reglas
   legadas de lectura cruzada
   (`users/{userId}` perfil, `recipes`, `ingredients`, `menus`, `tags`,
   `gym-workouts`, `gym-exercises`) pasan a estrictamente `owner-only`.
   Excepción declarada a propósito: el catálogo global `catalog/{mediaId}`
   **permanece compartido** (lectura para autorizados, escritura solo de
   consola/Admin SDK) porque es un catálogo de solo lectura común — no forma
   parte de los datos personales.
4. **Gate asíncrono *fail-closed*** en `js/app.js:872`: la decisión de acceso
   se toma contra Firestore vía `checkEmailAllowed(user.email, user.emailVerified)`;
   cualquier error (red,
   permiso, sin sesión) deniega y cierra sesión. `js/allowed-emails.js` queda
   deprecado con sus exports intactos (compatibilidad, `D-L02`) y los 6 tests
   de navegación que lo mockean se actualizan al nuevo gate.
5. **Panel admin UI**: `js/admin/{allowlistState,allowlistRepository,adminView}.js`
   + `css/admin.css`; botón en la barra superior visible solo si
   `isAdminEmail(user.email)` que abre `<dialog id="admin-users-dialog">`
   (mobile-first, objetivos táctiles >= 44px) para listar, añadir y eliminar
   correos autorizados, con la prevención de auto-borrado del admin en cliente
   y en reglas.
6. **Hardening**: cabecera CSP conservadora en `index.html` (allowlist exacta
   de hosts, sin `unsafe-inline` en `script-src`, migrando el `onerror` inline
   de `index.html:2702` a delegación JS), `firestore-debug.log` en
   `.gitignore`, bloque `hosting` en `firebase.json` y comentarios de
   restricción HTTP referrer + rotación del token histórico de Discogs en
   `js/config.js`.
7. **`README.md` integral**: reescritura en español con guía completa de uso
   (7 secciones de la app, mapa OpenStreetMap, gestión de usuarios por el
   admin), guía de despliegue paso a paso desde cero (Firebase Auth Google,
   Firestore, Hosting, `firebase deploy`, `ADMIN_EMAIL`), sección de seguridad
   y la suite `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`.
8. **Tests**: nueva suite `tests/allowlist/*.test.mjs`, actualización de los 6
   tests de navegación (`ac-v24-nav-vinyls`, `ac-s23-nav-series`,
   `ac-g25-nav-games`, `ac-b24-nav-books`, `ac-w14-nav-wishlist`,
   `ac-e13-nav-experiences`) y ejecución completa en verde.

### 2.2 Fuera de alcance

- Roles multi-admin, invitaciones por enlace, baja de cuentas de Google y
  auditoría/registro de cambios de la allowlist (solo `addedBy`/`addedAt`).
- Cambiar el flujo de login (sigue siendo Google popup, `REQ-A1` intacto).
- `firestore.indexes.json`: no se añaden índices (`DB-L03`).
- Migración automática de correos previos: `admin@admin.es` deja de tener
  acceso por defecto y se da de alta desde el panel o la consola (`D-L03`).
- Funcionalidad «Amigos»: la lectura cruzada de perfiles se elimina porque no
  tiene UI en el shell actual (`SEC-L04`).
- Edición de `specs/00-overview.md`: los deltas MODIFIED se aplican solo al
  aprobar/implementar el cambio.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `index.html` | MODIFICADO: `<meta http-equiv="Content-Security-Policy">` con la allowlist de SEC-L05; botón `#admin-users-open` en `.app-topbar__actions`; `<dialog id="admin-users-dialog">` con IDs estables; `<link>` a `css/admin.css`; se elimina el `onerror` inline de la plantilla de vinilo (línea 2702) en favor de delegación JS |
| `js/app.js` | MODIFICADO: gate asíncrono *fail-closed* en `watchAuthState` (línea 872) usando `checkEmailAllowed(user.email, user.emailVerified)`, wiring del botón/adminView en `allowed`, y listener capturado de `error` para portadas rotas (sustituye al `onerror` inline) |
| `js/allowed-emails.js` | MODIFICADO (solo cabecera/comentarios): deprecado — ya no es la puerta de acceso; `ALLOWED_EMAILS`, `normalizeEmail` e `isEmailAllowed` quedan intactos (`D-L02`) |
| `firestore.rules` | MODIFICADO: `isAdmin()`, `isAllowedUser()` reescrito, `match /allowedUsers/{allowedEmail}` con reglas de SEC-L01…SEC-L03, y los 7 matches legados de SEC-L04 convertidos a `owner-only` |
| `firestore.indexes.json` | SIN CAMBIOS (`DB-L03`) |
| `firebase.json` | MODIFICADO: bloque `hosting` (`public`, `ignore`, cabeceras de seguridad) |
| `.gitignore` | MODIFICADO: `firestore-debug.log` |
| `js/config.js` | MODIFICADO (solo comentarios): restricción HTTP referrer de las API keys y rotación del token histórico de Discogs |
| `README.md` | REESCRITO: 7 secciones (uso completo, admin, Firebase, despliegue, seguridad, tests, SDD) |
| `js/admin/*` | NUEVOS: `allowlistState.js`, `allowlistRepository.js`, `adminView.js` |
| `css/admin.css` | NUEVO: estilos mobile-first del diálogo y botón (>= 44px) |
| `tests/allowlist/*` | NUEVOS: `helpers.mjs` + suites (`node --test`) |
| `tests/*/ac-*-nav-*.test.mjs` | MODIFICADOS: 6 ficheros de navegación mockean el nuevo gate en lugar de `js/allowed-emails.js` |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED/MODIFIED + contratos TypeScript + tablas
  DB/SEC/UI/ALG/D/AC/NFR/Q con criterios Given-When-Then.
- `tasks.md`: micro-tareas de 1–2 ficheros, **un solo escritor por fichero**
  (`js/app.js` encadenado, `firestore.rules` y `README.md` con propietario
  único), dependencias explícitas, suites en `tests/allowlist/*.test.mjs`,
  ejecución completa y auditoría final `code-reviewer`.
- Namespace de este cambio: `REQ-L*`, `DB-L*`, `SEC-L*`, `UI-L*`, `ALG-L*`,
  `AC-L*`, `D-L*`, `NFR-L*`, `Q-L*`. Los requisitos MODIFIED conservan su ID
  base (`REQ-A2`, `REQ-A3`, `REQ-F2`).
- **Idioma**: código, ficheros, identificadores, campos y valores internos en
  inglés (`allowedUsers`, `addedBy`, `isAdminEmail`, `fail-closed`); UI visible
  y documentación en español (`es-ES`); UTF-8 sin BOM, tildes y enes
  correctas (REQ-C3).

## 5. Criterios de éxito

- `AC-L01`–`AC-L16` verificables (BDD en `specs-delta.md`): CRUD del panel por
  el admin con validación y cero escrituras inválidas, botón invisible para no
  admins, imposibilidad de borrar `ADMIN_EMAIL` (cliente + reglas),
  *fail-closed* del gate, docs inmutables, owner-only verificado por
  inspección estática en los 7 matches legados (con `catalog` declarado
  compartido a propósito en SEC-L04), CSP sin `unsafe-inline` en scripts y sin
  `onerror` inline, `git check-ignore` del log, `firebase.json` parseable con
  `hosting`, README de 7 secciones y suite completa en verde.
- `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en
  verde, incluidos los 6 tests de navegación actualizados y la nueva suite
  `tests/allowlist/`.
- Cero imports rotos ni errores de consola; sin dependencias nuevas; sin
  cambios en `firestore.indexes.json` ni en los módulos de bibliotecas.

## 6. Riesgos

- **Orden de despliegue**: publicadas las reglas nuevas, solo `ADMIN_EMAIL`
  entra hasta dar de alta al resto (mitigación: paso explícito de seed en el
  README y en `D-L03`; el panel admin es el mecanismo previsto).
- **CSP rompe hosts no listados**: mitigado con la allowlist verificada contra
  el repositorio (`Q-L01`) y con ejecución manual de la app tras el cambio
  (AC-L11/AC-L16); ampliaciones solo con evidencia de uso.
- **Gate asíncrono rompe los 6 tests de navegación**: encadenado en
  `tasks.md` (T-L06 → T-L14/T-L15/T-L16) con `mock.module` del repositorio; un fallo
  vuelve al owner con IDs de hallazgo.
- **Owner-only elimina la lectura de perfiles entre «amigos»**: aceptado —
  no existe UI de amigos en el shell actual; si vuelve, se replanteará con
  reglas dedicadas.
- **Token histórico de Discogs**: ya comprometido; la mitigación es la
  rotación documentada en `js/config.js` (`SEC-L08`), no este cambio.
- **Publicación manual de reglas** (convención existente): queda anotada en
  `REQ-F2` MODIFIED y en las tareas; un olvido = permisos denegados.
