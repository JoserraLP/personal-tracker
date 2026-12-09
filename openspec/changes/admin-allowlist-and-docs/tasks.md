# tasks — Cambio «admin-allowlist-and-docs»

Micro-tareas atómicas de 1–2 ficheros, un solo escritor por fichero. Las
cadenas (`T-L04 → T-L06`, `T-L02 → T-L06`, `T-L06 → T-L14/T-L15/T-L16`)
serializan los ficheros multi-tarea (`index.html`, `js/app.js`) y el gate
asíncrono. Nada se construye antes de aprobar el spec (puerta humana).

## Tareas

| ID | Owner | Ficheros | Spec IDs | Dep | Tarea | Estado |
|---|---|---|---|---|---|---|
| T-L01 | dev-backend | `js/admin/allowlistState.js` | REQ-L09, DB-L01, ALG-L01…ALG-L04, D-L01 | — | Módulo puro: `ADMIN_EMAIL`, `EMAIL_PATTERN` (`/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/`), `normalizeEmail`, `isValidEmail`, `isAdminEmail`, `canRemoveAllowedEmail` (actor admin y distinto de `ADMIN_EMAIL`) y `formatAddedAt` (`es-ES`); exportaciones exactas del contrato 4.2 | done (node --check OK; UTF-8 sin BOM) |
| T-L02 | dev-backend | `js/admin/allowlistRepository.js` | REQ-L01, DB-L01, DB-L02, SEC-L03, Q-L03, ALG-L05, ALG-L08, ALG-L09, D-L04, D-L05 | T-L01 | CRUD Firestore sobre `allowedUsers/{normalizedEmail}` vía `js/firebase.js`: `checkEmailAllowed(email, emailVerified)` *fail-closed* (`emailVerified !== true` ⇒ `false` como las reglas; admin sin red; vacío/sin sesión ⇒ `false`; rechazo ⇒ `false`), `listAllowedUsers` (`orderBy addedAt` desc en cliente), `getAllowlistEntry`, `addAllowedUser` (valida sin escrituras, doc existente ⇒ aviso, `serverTimestamp()`), `removeAllowedUser(email, actorEmail)` (guard `canRemoveAllowedEmail`, `not-found` ⇒ no-op); asume token de Google en minúsculas (Q-L03); `SESSION_EXPIRED` sin sesión en CRUD (patrón SEC-V03) | done (fallback ALG-L08 literal «—» verificado por QA; node --check OK) |
| T-L03 | dev-backend | `js/allowed-emails.js` | REQ-A2 (MOD), D-L02 | — | Solo comentarios: cabecera de deprecación — la puerta de acceso vive en Firestore `allowedUsers` y el gate asíncrono de `js/app.js`; `ALLOWED_EMAILS`, `normalizeEmail` e `isEmailAllowed` quedan byte intactos | done (exports byte intactos) |
| T-L04 | dev-frontend | `index.html` | REQ-L03, REQ-L05, SEC-L05, UI-L01, UI-L02, AC-L11 | — | Meta CSP de SEC-L05 (una línea, tras charset/viewport), botón `#admin-users-open` oculto en `.app-topbar__actions`, `<dialog id="admin-users-dialog">` con todos los IDs de UI-L02, `<link>` a `css/admin.css`, y **eliminación del `onerror` inline de la línea 2702** (dejar la portada preparada para ALG-L07) | done (0 coincidencias `onerror=`; Q-L01 PASS) |
| T-L05 | dev-frontend | `css/admin.css` | REQ-L09, UI-L02, UI-L03, AC-L01 | T-L04 | Estilos mobile-first del botón y del diálogo: objetivos táctiles >= 44px en botón/filas/inputs, lista con `data-allowed-email`, etiqueta «Administrador principal», estados vacío/error en español, `showModal()` con backdrop | done (43/43 llaves; sin BOM; AA verificado) |
| T-L06 | dev-frontend | `js/app.js` | REQ-L02, REQ-A2 (MOD), REQ-A3 (MOD), ALG-L06, ALG-L07, AC-L06, AC-L07, AC-L11 | T-L02, T-L04, T-L05 | Gate asíncrono *fail-closed* en `watchAuthState` (línea 872): permanecer en `loading`, `checkEmailAllowed(user.email, user.emailVerified)`, `false` (incluido `emailVerified !== true`) ⇒ `denied` + `logout()` con catch, `true` ⇒ `initAdminView(user.email)` + precarga + `renderAllowed`; quitar el import de `isEmailAllowed`; listener capturado de `error` sobre `document` que marca `dataset.missing` en `IMG` (sustituye al `onerror` inline) | done (node --check OK) |
| T-L07 | dev-frontend | `js/admin/adminView.js` | REQ-L03, UI-L01…UI-L03, D-L08, ALG-L04, ALG-L08, ALG-L09, AC-L01…AC-L05 | T-L01, T-L02, T-L04 | Vista del diálogo: `initAdminView` (muestra `#admin-users-open` solo si `isAdminEmail`, decisión por correo y no por claims, D-L08), `openAdminUsersDialog`/`closeAdminUsersDialog` con `showModal()`, `renderAdminUsers` (fila sintética de `ADMIN_EMAIL` inyectada en memoria con literales «—»; fecha `es-ES` con `formatAddedAt` solo en los docs reales; atributo `data-admin-remove` con guard `canRemoveAllowedEmail(actorEmail, email)`), alta con `#admin-users-error` en español y cero escrituras inválidas, baja con confirmación, `refreshAdminUsers` tras cada escritura y errores de red en español | done (2 fixes: sombra `actorEmail` → `currentActorEmail`; node --check OK) |
| T-L08 | devops | `firestore.rules` | REQ-L01, REQ-L04, REQ-A2 (MOD), REQ-F2 (MOD), SEC-L01…SEC-L04, DB-L02, Q-L02, AC-L08…AC-L10 | — | `isAdmin()` (SEC-L01), `isAllowedUser()` = `isAdmin() \|\| exists(...)` exigiendo `email_verified` (SEC-L02), `match /allowedUsers/{allowedEmail}` completo (SEC-L03: `get` propio/admin, `list`/`create`/`delete` admin, `update` denegado, `delete` de `ADMIN_EMAIL` prohibido, validación `hasOnly`+regex DB-L02) y los 7 matches legados a `owner-only` con rutas exactas `users/{userId}` + `users/{userId}/{recipes|ingredients|menus|tags|gym-workouts|gym-exercises}/{itemId}` (SEC-L04); lista hardcodeada eliminada; **validación de sintaxis** con `firebase deploy --only firestore:rules --dry-run` (patrón T-V14/T-W10; si no hay proyecto activo, waiver documentado con conteo de llaves como en T-W10) porque el grep no detecta errores de parseo; publicación manual anotada (patrón T-V14, Q-L02) | done (waiver T-V14: llaves 96/96; verificación estática 22/22 en T-L17b) |
| T-L09 | devops | `firebase.json`, `.gitignore` | REQ-L06, SEC-L06, SEC-L07, DB-L03, D-L06, D-L07, AC-L12 | — | Bloque `hosting` (`public: "."` con el `ignore` exhaustivo de SEC-L07: firebase.json, dotfiles, node_modules, openspec, specs, tests, scripts, cloudflare, `tasks.md`, `README.md`, `firestore.rules`, `firestore.indexes.json`, `firestore-debug.log`, `run-next-issues.ps1`, `_site/`, `temp-original-clone/`, logs de sesión y `__pycache__/` — para que nada interno se publique al CDN; cabeceras `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` — refuerzo anti-framing porque meta CSP no soporta `frame-ancestors`, D-L06) y línea `firestore-debug.log` en `.gitignore`; `firestore.indexes.json` queda intacto (DB-L03); JSON validado con parse y `ignore` contrastado contra AC-L12 | done (JSON.parse OK; `ignore` 21/21 vs AC-L12) |
| T-L10 | dev-backend | `js/config.js` | REQ-L06, SEC-L08 | — | Solo comentarios: para TMDB/RAWG/Google Books, restricción por HTTP referrer al dominio de despliegue (dónde configurarla y por qué); refuerzo de la rotación obligatoria del token histórico de Discogs con el valor nuevo solo como secreto del Worker, sin imprimir el valor antiguo | done (constantes intactas) |
| T-L11 | devops | `README.md` | REQ-L07, DB-L04, D-L03, AC-L13 | T-L04, T-L08, T-L09 | Reescritura integral en español con 7 secciones: (1) presentación, (2) guía de uso de las 7 secciones de la app con el mapa OpenStreetMap de Experiencias, (3) gestión de usuarios por el admin (panel, `ADMIN_EMAIL`, alta/baja, `admin@admin.es` como ejemplo, arranque con `allowedUsers` vacía en DB-L04), (4) configuración de Firebase, (5) despliegue paso a paso desde cero (Auth Google, Firestore, Hosting, `firebase deploy`, seed de `ADMIN_EMAIL`), (6) seguridad (CSP, allowlist, rotación de claves), (7) tests (`node --test --experimental-test-module-mocks "tests/**/*.test.mjs"`) y desarrollo SDD | done (7 secciones; UTF-8 sin BOM) |
| T-L12 | qa-engineer | `tests/allowlist/helpers.mjs`, `tests/allowlist/allowlistState.test.mjs` | REQ-L08, AC-L02, NFR-L01 | T-L01 | Suite del módulo puro con `node --test`: `normalizeEmail` (null/undefined/no-string ⇒ `""`), `isValidEmail` con el patrón exacto, `isAdminEmail` solo con `ADMIN_EMAIL` normalizado, `canRemoveAllowedEmail` denegando auto-borrado y actores no admin, `formatAddedAt` en `es-ES` (la comprobación UTF-8/sin BOM de AC-L15 no es de esta suite: la ejecuta T-L17) | done (11/11 en verde) |
| T-L13 | qa-engineer | `tests/allowlist/allowlistRepository.test.mjs`, `tests/allowlist/adminGate.test.mjs` | REQ-L08, AC-L02…AC-L07, NFR-L01 | T-L02, T-L06 | CRUD con `mock.module` de `js/firebase.js` (doble Firestore en memoria, patrón `tests/wishlist/`, **sin reglas** — AC-L09/AC-L10 las valida solo T-L17(b)): alta válida con `hasOnly` exacto, inválida sin escrituras, doc existente sin sobrescribir, baja con guard de `ADMIN_EMAIL` y `not-found` ⇒ no-op, `checkEmailAllowed` con `emailVerified !== true` ⇒ `false` (AC-L06), admin sin red / exists / missing / rechazo ⇒ `false` (*fail-closed*), gate `loading → allowed|denied` con logout | done (27/27 en verde; 1 ronda de fix de aserción) |
| T-L14 | qa-engineer | `tests/vinyls/ac-v24-nav-vinyls.test.mjs`, `tests/series/ac-s23-nav-series.test.mjs` | REQ-L08, AC-L06, AC-L14 | T-L06 | Actualizar ambos al nuevo gate: reemplazar el mock de `js/allowed-emails.js` por `mock.module` de `js/admin/allowlistRepository.js` (`checkEmailAllowed ⇒ true`) manteniendo la semántica de sección existente; verificar que siguen en verde sin red | done (93/93 vinilos, 107/107 series) |
| T-L15 | qa-engineer | `tests/games/ac-g25-nav-games.test.mjs`, `tests/books/ac-b24-nav-books.test.mjs` | REQ-L08, AC-L06, AC-L14 | T-L06 | Igual que T-L14 para games y books: mock del nuevo gate, semántica de sección intacta, sin red | done (87/87 games, 66/66 books) |
| T-L16 | qa-engineer | `tests/wishlist/ac-w14-nav-wishlist.test.mjs`, `tests/experiences/ac-e13-nav-experiences.test.mjs` | REQ-L08, AC-L06, AC-L14 | T-L06 | Igual que T-L14 para wishlist y experiences: mock del nuevo gate, semántica de sección intacta, sin red | done (44/44 wishlist, 89/89 experiences) |
| T-L17 | qa-engineer | `tests/**` (ejecución), `openspec/changes/admin-allowlist-and-docs/` (verificación Q-L01) | AC-L03, AC-L05, AC-L08…AC-L11, AC-L14, AC-L15, AC-L16, NFR-L01, Q-L01, Q-L03 | T-L08, T-L12…T-L16 | (a) Ejecutar la suite completa `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` en verde; (b) verificar AC-L03, AC-L05 y AC-L08…AC-L10 con el **método único de inspección estática** (sin dependencias nuevas, NFR-L01): comandos `grep`/`node -e` sobre `firestore.rules` que afirman `isAdmin()` con `email_verified` y `ADMIN_EMAIL`, el `exists(...)`, las 7 rutas owner-only de SEC-L04 (y que `catalog` sigue compartido), `hasOnly`+regex en `create`, `allow update: if false`, `isAdmin()` en `list`/`create`/`delete` (AC-L05) y `allowedEmail != "djoserralozanopinilla@gmail.com"` en `delete` (AC-L03) — AC-L09 y AC-L10 se validan **exclusivamente** aquí; (c) verificar AC-L15 (UTF-8 sin BOM de los ficheros del cambio) y Q-L01 (grep de hosts vs allowlist CSP), y que `onerror=` en `index.html` tiene 0 coincidencias; (d) **paso manual de navegador** para AC-L11 (cláusula runtime) y AC-L16: cargar la app, forzar una portada rota (URL inexistente en una tarjeta de vinilo) y confirmar que el listener delegado aplica `[data-missing]` y se muestra el placeholder de `css/vinyls.css`; además, en DevTools, que la consola no muestra errores ni peticiones bloqueadas por la CSP | done (batería 584/0; estático 22/22; AC-L15 y Q-L01 PASS; AC-L11/AC-L16 manuales pendientes del usuario) |
| T-L18 | code-reviewer | `openspec/changes/admin-allowlist-and-docs/` | todos | T-L01…T-L17 | Auditoría final sobre los 3 ficheros (`proposal.md`, `specs-delta.md`, `tasks.md`): ambigüedad, IDs huérfanos, criterios no testables, coherencia propuesta↔specs↔tareas y cobertura de los MODIFIED (`REQ-A2`, `REQ-A3`, `REQ-F2`); veredicto de cierre en `Estado` (sin crear issues ni código de aplicación) | done (APPROVED en ronda 2: 0 MAJOR, 0 MINOR abiertos; waiver T-E21 para el texto esperado de AC-L01) |

## Reglas de ejecución

- **Un escritor por fichero**: `js/admin/allowlistState.js` → `dev-backend`
  (T-L01); `js/admin/allowlistRepository.js` → `dev-backend` (T-L02);
  `js/allowed-emails.js` → `dev-backend` (T-L03); `js/config.js` →
  `dev-backend` (T-L10); `index.html` → solo T-L04; `css/admin.css` → solo
  T-L05; `js/app.js` → solo T-L06; `js/admin/adminView.js` → solo T-L07;
  `firestore.rules` → solo T-L08; `firebase.json`/`.gitignore` → solo T-L09;
  `README.md` → solo T-L11; tests de navegación → T-L14/T-L15/T-L16 sin
  solapes.
- **Cadenas**: `T-L04 → T-L06` (el gate necesita el markup y la meta CSP),
  `T-L02 → T-L06` (app.js importa el repositorio), `T-L06 → T-L14/T-L15/T-L16`
  (los tests mockean el gate ya existente).
- **Paralelizable tras T-L02**: T-L03, T-L08, T-L09 y T-L10 no comparten
  ficheros entre sí ni con las tareas encadenadas; T-L07 espera a T-L04
  (markup) y T-L12 espera a T-L01.
- **Tests**: ejecutar siempre con
  `node --test --experimental-test-module-mocks "tests/**/*.test.mjs"` (glob,
  por la incompatibilidad Windows/Node 24 de la forma de directorio).
- **Publicación de reglas**: manual en Firebase console tras T-L08 (REQ-F2
  MODIFIED); sin publicar ⇒ `allowedUsers` no existe y el gate *fail-closed*
  deniega a todos los no-admin (Q-L02). Tras publicar, dar de alta los correos
  previos desde el panel (D-L03).
- Fallo de revisión o de test ⇒ vuelta al owner de la tarea con IDs de
  hallazgo; máximo 2 rondas antes de escalar.

## Estado

- **Fase actual**: specs redactados (`proposal.md`, `specs-delta.md`,
  `tasks.md`); pendiente la **puerta humana** (aprobación del usuario) y el
  cierre de la auditoría final T-L18. Todas las tareas en `pending`; ninguna
  implementación iniciada.
- **Auditoría T-L18, ronda 1** (`code-reviewer`, 2026-12-03):
  **VEREDICTO: CHANGES REQUESTED** — 4 MAJOR y 12 MINOR, todos corregidos en
  esta misma ronda: `img-src` sin `https://unpkg.com` (marcadores Leaflet);
  `checkEmailAllowed` sin exigir `emailVerified`; AC-L08…AC-L10 sin método de
  verificación de reglas (ahora emulador o inspección estática en T-L17);
  rutas owner-only ambiguas (ahora las 7 rutas exactas en SEC-L04/T-L08);
  `addedAt` timestamp vs ISO aclarado; `removeAllowedUser` con `actorEmail`;
  `data-admin-remove` como atributo y no ID; fila sintética de `ADMIN_EMAIL`
  en `renderAdminUsers()`; selector `[data-missing]`; AC-L07 con secuencia
  observable; cadena `T-L06 → T-L14/T-L15/T-L16`; `REQ-L08` en T-L12/T-L13;
  huérfanos `DB-L03`, `DB-L04`, `D-L06`, `D-L08`, `Q-L02`, `Q-L03` asignados;
  paso manual de navegador para AC-L16 en T-L17.
- **Auditoría T-L18, ronda 2** (`code-reviewer`, 2026-12-03):
  **VEREDICTO: CHANGES REQUESTED** — 1 MAJOR y 5 MINOR, corregidos en esta
  misma ronda: método de verificación de reglas unificado a **inspección
  estática** (`grep`/`node -e` en T-L17, sin `@firebase/rules-unit-testing`
  ni emulador, respetando NFR-L01/proposal «sin dependencias nuevas»);
  `catalog/{mediaId}` declarado compartido a propósito en SEC-L04 y en los
  criterios de éxito de `proposal.md`; `ALG-L08` con lectura de vuelta tras
  `serverTimestamp()` (o `addedAt: ""`); fila sintética de `ADMIN_EMAIL` con
  `addedBy: "—"`/`addedAt: "—"` (UI-L02, D-L01, AC-L01 asertable); cadena
  obsoleta `T-L13…T-L15` → `T-L14/T-L15/T-L16` en `proposal.md`.
- **Auditoría T-L18, ronda 3** (`code-reviewer`, 2026-12-03):
  **VEREDICTO: CHANGES REQUESTED** — 0 MAJOR, 4 MINOR y 1 INFO, corregidos
  en esta misma ronda: AC-L06 extendido con `emailVerified !== true ⇒ denied`;
  literales `addedBy: "—"`/`addedAt: "—"` pintados directamente sin pasar por
  `formatAddedAt()` (4.1, UI-L02, D-L01, AC-L01); AC-L09/AC-L10 acotados en
  exclusividad a T-L17(b) (T-L13 ya no los reclama, con nota «sin reglas»);
  validación de sintaxis de `firestore.rules` añadida a T-L08 con
  `firebase deploy --only firestore:rules --dry-run` (patrón T-V14/T-W10);
  «owner-only total» → «owner-only estricto, con catálogo compartido» en
  `proposal.md`.
- **Auditoría T-L18, ronda 4** (`code-reviewer`, 2026-12-03):
  **VEREDICTO: CHANGES REQUESTED** — 0 MAJOR, 3 MINOR y 1 INFO, corregidos
  en esta misma ronda: fallback `addedAt: ""` → literal `"-"` con lectura de
  vuelta y anotación en el contrato 4.1 (nunca `formatAddedAt` sobre él);
  AC-L03 y AC-L05 con su método de verificación (T-L17(b), añadidas a sus
  Spec IDs); AC-L15 (UTF-8 sin BOM) movida de T-L12 a T-L17(c); aclaración en
  T-L07 de que la fila sintética usa literales «—» y la fecha `es-ES` aplica
  solo a docs reales.
- **Auditoría T-L18, ronda 5** (`code-reviewer`, 2026-12-03):
  **VEREDICTO: CHANGES REQUESTED** — 0 MAJOR, 1 MINOR y 1 INFO, corregidos
  en esta misma ronda: `ignore` de `hosting` ampliado en SEC-L07/T-L09 con
  todos los artefactos internos que existen en la raíz (`firestore-debug.log`,
  `tasks.md`, `run-next-issues.ps1`, `_site/`, `temp-original-clone/`, logs de
  sesión, `__pycache__/`, …) para que no se publiquen al CDN, y AC-L12
  reforzado para exigir la cobertura explícita de ese `ignore`.
- **Auditoría T-L18, ronda 7** (`code-reviewer`, 2026-12-03):
  **VEREDICTO: APPROVED** — 0 MAJOR, 0 MINOR, 2 INFO no bloqueantes
  resueltos en la misma ronda: (1) `proposal.md` alineado a
  `checkEmailAllowed(user.email, user.emailVerified)` (frase de alcance y
  fila de impacto de `js/app.js`); (2) contrato 4.1 con las dos notas de
  `addedAt: "—"` separadas — fila sintética del admin (D-L01) vs fallback de
  lectura de vuelta fallida (ALG-L08) —, ambas pintadas sin `formatAddedAt()`.
  Verificación final del auditor: cero IDs huérfanos en ambos sentidos
  (REQ/DB/SEC/UI/ALG/D/AC/NFR/Q ↔ T-L01…T-L18), cada AC con método único de
  verificación (unit / estático / manual), `ADMIN_EMAIL`/regex/rutas idénticos
  en los 3 ficheros, anclas `js/app.js:872` e `index.html:2702` correctas, CSP
  cubre `manifest.json`→`resources/icon.png` y Leaflet por unpkg sin que el
  `ignore` los excluya del CDN. Rondas totales: 7 (ronda 1: 4 MAJOR + 12
  MINOR → ronda 7: APPROVED).
- **Fase actual**: puerta humana superada (03/12/2026); **implementación
  ejecutada**: T-L01…T-L17 `done` (backend/frontend/devops/qa; ver estados en
  la tabla). Batería completa `node --test --experimental-test-module-mocks
  "tests/**/*.test.mjs"` 584/0; verificación estática de reglas 22/22 (T-L17b);
  AC-L15 y Q-L01 PASS. Waivers: dry-run de reglas sin proyecto activo (T-V14,
  llaves 96/96) y publicación manual en Firebase console (Q-L02). **Pendiente
  del usuario (manual)**: AC-L11 y AC-L16 (paso de navegador), publicación de
  reglas y alta inicial de correos (D-L03). **T-L18 cerrada (03/12/2026)**:
  auditoría APPROVED en ronda 2 (ronda 1: 1 MAJOR de alcance incompleto +
  4 MINOR; los 2 MINOR de código corregidos por `tech-lead` —comentario de
  idempotencia en `formatAddedAt` y estado vacío excluyente con la fila
  sintética—, el fallback `addedAt:"—"` de la tabla raíz alineado y el
  veredicto ronda 2: 0 hallazgos). Waiver T-E21: fix de redacción del texto
  esperado de AC-L01 en `specs-delta.md` aplazado por restricción de permisos
  (solo `tasks.md` editable). Delta `admin-allowlist-and-docs` completo.
- **Correcciones post-despliegue (09/12/2026, verificación en runtime del
  usuario)**: (1) CSP de SEC-L05 incompleta para el login de Google:
  añadidos `https://apis.google.com` en `script-src` y `connect-src` y
  `https://*.firebaseapp.com` en `frame-src` (T-L04; bloqueaba
  `apis.google.com/js/api.js` y el iframe `…firebaseapp.com`; el auditor no
  puede detectar bloqueos de recursos en runtime; waiver T-E21 para
  SEC-L05); (2) cláusula `create` de `allowedUsers` con
  `request.resource.data.hasOnly(...)` inválida —`rules.Map` no tiene ese
  método; la forma válida es `data.keys().hasOnly(...)`— que denegaba todo
  alta (T-L08; el compilador/dry-run no la detecta; descartada la hipótesis
  del sentinel `serverTimestamp()`, que evalúa como `request.time`, y
  revertida la variación tolerante). Diagnóstico con trazas temporales
  (#278/#274) eliminado en la limpieza final. Verificado por el usuario: alta
  operativa con las reglas publicadas.
