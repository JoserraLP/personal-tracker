# tasks.md — Cambio «dlc-rawg-resolve» (DLCs por título)

Plan de implementación del delta `openspec/changes/dlc-rawg-resolve/` (fuente
de especificación: `specs-delta.md`). Reglas: 1—2 ficheros por tarea, propiedad
disjunta (un solo escritor por fichero), dependencias explícitas, owner único.
Los IDs de spec se citan tal cual (`rg "API-DR01" openspec/changes/dlc-rawg-resolve/`).
Estados: `todo` | `doing` | `review` | `fix` | `done` | `blocked`.

Convenciones: identificadores, campos y comentarios de código en **inglés**;
UI visible, mensajes y documentación en **español** (`es-ES`); todos los
ficheros en **UTF-8 sin BOM** (tildes y eñe íntegra), sin caracteres de
reemplazo. Sin dependencias nuevas ni cambios de `package.json`, de
`firestore.rules` ni de `firestore.indexes.json`.

Orden: DR-T01 (cliente) no tiene dependencias. DR-T02 consume el export nuevo y
va después. DR-T03 usa los avisos del repositorio y va tras DR-T02. DR-T04
escribe los tests después de las tres y se ejecuta con
`node --test tests/games/*.test.mjs`. DR-T05 sincroniza issues y hace commit
local **sin** `git push`.

| Task | Owner | Files | Spec refs | Depends | Done when (BDD) | Status |
|---|---|---|---|---|---|---|
| DR-T01 | dev-backend | `js/games/gamesApiClient.js` | API-DR01, API-DR02, AC-DR4 (parcial) | — | Nuevo export `searchRawgGames(query, page = 1)` con el contrato de `searchGames` (`GET /games?search=&page=&page_size=20`, `key=RAWG_API_KEY`; sin clave ⇒ `GamesApiError("NO_API_KEY")` sin red; <2 caracteres ⇒ página vacía tras el check de clave); `searchGames` delega sin cambiar firma ni comportamiento; cada `RawgGameSummary` expone `rawgUrl` = `https://rawg.io/games/{slug}` o `null` sin slug, sin inventar URLs por id; suite `tests/games/gamesApiClient.test.mjs` en verde | done |
| DR-T02 | dev-backend | `js/games/gamesRepository.js` | ALG-DR01, DB-DR01, AC-DR1, AC-DR2, AC-DR3, AC-DR6 | DR-T01 | `importGameAdditions` mantiene el flujo actual con `rawgId` válido y, si es `null`/inválido con RAWG configurado y título no vacío, resuelve con `searchRawgGames(title)`: candidato = título normalizado igual (`normalizeGameTitle`) o el único resultado; sin candidato cero escrituras, existentes y `imported:false` sin `dlcsSyncedAt`; con candidato `fetchRawgAdditions(candidate.id)` e importación como hoy (lotes, contadores, `owned:false`, sin duplicados, marcador solo tras éxito); patch del padre con `rawgId` y `rawgUrl` (solo si no es `null`), `updatedAt: serverTimestamp()` y backfill ALG-G11, sin campos personales; fallo de red/búsqueda se propaga sin escribir; `force:true` resuelve igual; AC-DR1, AC-DR2, AC-DR3, AC-DR6 | done |
| DR-T03 | dev-frontend | `js/games/gamesView.js` | UI-DR01, AC-DR4, AC-DR5 | DR-T02 | «Buscar expansiones» funciona con `rawgId` conocido o resuelto por título (incluida la vía force); sin `RAWG_API_KEY` no hay peticiones y el bloque muestra aviso informativo es-ES que nombra la clave y recuerda el alta manual de DLC (no el error genérico); respuesta de additions vacía ⇒ aviso informativo es-ES que recuerda el alta manual; busy/`disabled`/`aria-busy` y textos existentes intactos; AC-DR4, AC-DR5 | done |
| DR-T04 | qa-engineer | `tests/games/` | AC-DR1, AC-DR2, AC-DR3, AC-DR4, AC-DR5, AC-DR6 | DR-T01, DR-T02, DR-T03 | Nuevo test en `tests/games/` de un juego Steam sin `rawgId` que resuelve por título y carga DLCs (con `owned:false`, sin duplicados y persistiendo `rawgId`/`rawgUrl`), más casos de cero candidato, clave ausente, additions vacío y vía force; `node --test tests/games/*.test.mjs` en verde sin regresiones; sin `git push` | done |
| DR-T05 | devops | (issues GitHub + commit local) `openspec/changes/dlc-rawg-resolve/*.md`, `tasks.md` | todos los `*-DR*` | DR-T04 | Issues del cambio creadas/actualizadas con etiqueta `ready`/`blocked` según dependencias y cerradas al completar; commit local con los ficheros del delta y del código, **sin** `git push`; `tasks.md` raíz y del delta sincronizados | done |

## Estado

- Delta creado (`proposal.md`, `specs-delta.md`, este `tasks.md`): namespace
  `DR`, MOD de API-G01/ALG-G08/DB-G04/UI-G07 y campo aditivo `rawgUrl` en
  `RawgGameSummary`. DR-T01..DR-T05 en `done` (implementados y auditados; DR-T05 cierra el delta); reflejo sincronizado en el
  `tasks.md` raíz.
