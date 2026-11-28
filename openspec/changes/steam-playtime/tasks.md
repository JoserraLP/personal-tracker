# tasks.md — Cambio «steam-playtime» (horas reales de Steam)

Plan de implementación del delta `openspec/changes/steam-playtime/` (fuente de
especificación: `specs-delta.md`). Reglas: 1–2 ficheros por tarea, propiedad
disjoint (un solo escritor por fichero), dependencias explícitas, owner único.
Los ID de spec se citan tal cual (`rg "API-SP01" openspec/changes/steam-playtime/`).
Estados: `todo` | `doing` | `review` | `fix` | `done` | `blocked`.

SP-T01 (adaptador) es independiente y puede ir en paralelo con SP-T03
(`index.html` + `css/games.css`). SP-T02 depende de SP-T01 porque el repositorio
consume `fetchOwnedSteamGames` ya normalizado. SP-T04 va tras SP-T02 y SP-T03
(usa el export nuevo y los IDs estables). SP-T05 se escribe después de las
cuatro y se ejecuta con `node --test tests/games/*.test.mjs`. SP-T06 audita en
solo lectura al final. `syncSteamLibrary` **no se modifica** (su merge ya es
conforme a ALG-SP01); el único cambio de repositorio es el export nuevo.

| Task | Owner | Files | Spec refs | Depends | Done when (BDD) | Status |
|---|---|---|---|---|---|---|
| SP-T01 | dev-backend | `js/games/gamesApiClient.js` | API-SP01, AC-SP1, AC-SP2, AC-SP3 | — | `normalizeSteamOwnedGame` lee `playtimeHours` y calcula `playtimeMinutes = Math.round(Number(playtimeHours) * 60)` (12,5 h ⇒ 750; 0,1 h ⇒ 6) con cadena de respaldo `playtime_forever` → `playtimeMinutes` sin reconvertir (90 ⇒ 90); `null`/ausente/no numérico cae al respaldo y, sin fuente, a `0` (nunca `NaN`); se conservan `appid\|appId` → `steamAppId`, `name` y `rtime_last_played` → `lastPlayedAt` ISO (`null` si falta); resto de API y errores intactos; AC-SP1, AC-SP2, AC-SP3 verificables | done |
| SP-T02 | dev-backend | `js/games/gamesRepository.js` | ALG-SP01, AC-SP4, AC-SP5, AC-SP6 | SP-T01 | Nuevo export `syncSteamPlaytime(gameId, steamId)`: `requireSession`, validación de ids y `validateSteamId` antes de red; `fetchOwnedSteamGames`; carga del doc objetivo; coincidencia por `steamAppId` primero y por `titleNormalized` después; parche reutilizando `buildSteamMergePatch` (`playtimeMinutes` máximo, `owned:true`, `steamAppId`, `lastPlayedAt` máximo) con `status`/`userRating`/`userReview`/`isFavorite`/`collectionIds` intactos; escritura con el helper existente; devuelve `{ updated:boolean, playtimeMinutes:number }`; `syncSteamLibrary` sin cambios de comportamiento; AC-SP4, AC-SP5, AC-SP6 | done |
| SP-T03 | dev-frontend | `index.html`, `css/games.css` | UI-SP01 (AC-SP7) | — | Botón `<button type="button" id="game-detail-steam-sync">` con etiqueta «Sincronizar horas con Steam» y área `game-detail-steam-sync-status` (`role="status"`) junto a `#game-detail-playtime-input` dentro de `#game-detail` (≈ línea 1325); estilos en `css/games.css` para el layout del campo y estado ocupado/deshabilitado, con contraste AA ≥4,5:1 y foco visible; resto de `#game-detail` intacto; AC-SP7 | done |
| SP-T04 | dev-frontend | `js/games/gamesView.js` | UI-SP01 (AC-SP8, AC-SP9, AC-SP10), D-G06 | SP-T02, SP-T03 | Cableado del botón: lee `localStorage["personal-tracker.steamId"]` sin pedirlo; si falta, mensaje es-ES en `game-detail-steam-sync-status` que remite al campo SteamID64 de la biblioteca y **cero** peticiones; con id, llama a `syncSteamPlaytime`, refresca el diálogo (horas con coma) y la biblioteca, informa «Horas actualizadas: 12,5 h.»; guarda de ocupado (`disabled` + `aria-busy`, sin peticiones duplicadas) y errores en español junto al campo; AC-SP8, AC-SP9, AC-SP10 | done |
| SP-T05 | qa-engineer | `tests/games/gamesApiClient.test.mjs`, `tests/games/gamesRepository.test.mjs`, `tests/games/gamesView.test.mjs` | AC-SP1, AC-SP2, AC-SP3, AC-SP4, AC-SP5, AC-SP6, AC-SP7, AC-SP8, AC-SP9, AC-SP10, NFR-SP01 | SP-T01, SP-T02, SP-T03, SP-T04 | Casos nuevos/actualizados: conversión de horas y respaldo sin doble conversión (AC-SP1, AC-SP2), mapeos de `steamAppId`/`name`/`lastPlayedAt` (AC-SP3), merge máximo con campos personales intactos (AC-SP4, AC-SP5), resumen creados/actualizados (AC-SP6) y botón de la ficha con estados vacío/ocupado/error (AC-SP7..AC-SP10); `node --test tests/games/*.test.mjs` en verde sin regresiones | done |
| SP-T06 | code-reviewer | (solo lectura) `openspec/changes/steam-playtime/*.md` + `git diff` | API-SP01, ALG-SP01, UI-SP01, NFR-SP01, AC-SP1..AC-SP10 | SP-T05 | Auditoría sin hallazgos abiertos de ambigüedad/testabilidad/cobertura: `AC-SP1..AC-SP10` con tarea propietaria, cero IDs huérfanos, cero inconsistencias entre `specs-delta.md` y las dos tablas de tareas, UTF-8 sin BOM ni tildes rotas; AC-SP completo (APPROVED, 2 rondas: fixes LOW punto final/cap + patch en transacción; nota AC-SP7 cubierta en el test AC-SP10) | done |

## Estado

- Delta creado: `proposal.md`, `specs-delta.md` y este `tasks.md` (namespace
  `SP`; MOD de API-G07 → API-SP01 y ALG-G04 → ALG-SP01; nuevo UI-SP01 y
  NFR-SP01). SP-T01..SP-T06 `done`, reflejadas en el `tasks.md` raíz.
- Sin cambios en `firestore.rules` ni `firestore.indexes.json`; sin commits ni
  `git push` (petición del usuario).