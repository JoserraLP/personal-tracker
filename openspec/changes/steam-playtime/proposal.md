# Propuesta — Cambio «steam-playtime» (horas reales de Steam)

## 1. Por qué

El **Steam Proxy** (`GET /owned?steamid=<SteamID64>`) cambió su contrato: ahora
devuelve las horas jugadas en **HORAS decimales** (`playtimeHours: 12.5`), no en
los minutos históricos de `playtime_forever`. El adaptador
`normalizeSteamOwnedGame` de `js/games/gamesApiClient.js` (≈ línea 539) solo lee
`playtime_forever` / `playtimeMinutes`, así que **todos los juegos importados o
sincronizados entran con `playtimeMinutes: 0`**: la biblioteca muestra «0 h»,
las estadísticas de horas totales quedan a cero y el merge máximo de
`syncSteamLibrary` no tiene de dónde tomar un valor mayor.

Además, la ficha no permite refrescar **un solo juego**. Si el usuario añadió un
juego manualmente (o lo sincronizó antes del cambio del proxy), la única vía para
actualizar sus horas es volver a sincronizar toda la biblioteca, y el valor
corregido no se puede recuperar desde el diálogo.

Por último, `syncSteamLibrary` ya actualiza los documentos existentes
(coincidencia por `steamAppId` o título normalizado, `playtimeMinutes` con
máximo, `owned:true`, `steamAppId`, `lastPlayedAt` con máximo y preservación de
`status`/`userRating`/`userReview`/`isFavorite`/`collectionIds`), y ya resume
creados y actualizados; pero ese comportamiento **no está fijado** en la
especificación ni cubierto por tests de regresión, por lo que una refactorización
del adaptador podría romperlo sin que nadie lo note.

## 2. Alcance

### 2.1 Incluido

1. **API-G07 (MOD) — normalización de `GET /owned`**:
   `normalizeSteamOwnedGame` pasa a leer `playtimeHours` y a convertir
   `playtimeMinutes = Math.round(Number(playtimeHours) * 60)` con **cadena de
   respaldo** `playtimeHours → playtime_forever → playtimeMinutes` (nunca se
   suman dos fuentes ni se convierte dos veces). Se conservan intactos los
   mapeos existentes: `appid|appId` → `steamAppId`, `name` → `name`,
   `rtime_last_played` (epoch en segundos) → `lastPlayedAt` (ISO) y `null` si el
   campo falta o es inválido.
2. **ALG-G04 (MOD) — verificación del merge de la sincronización**:
   `syncSteamLibrary` ya actualiza los juegos existentes (coincidencia por
   `steamAppId` o título normalizado) escribiendo `playtimeMinutes` con máximo,
   `steamAppId`, `owned:true`, `lastPlayedAt` con máximo y preservando
   `status`, `userRating`, `userReview`, `isFavorite` y `collectionIds`; el
   resumen ya cuenta creados y actualizados. Este cambio **lo fija en la
   especificación y lo blinda con tests**, sin alterar su comportamiento
   observable.
3. **UI-G14 (NEW; UI-SP01 en specs-delta.md) — botón «Sincronizar horas con Steam» en la ficha**:
   botón `game-detail-steam-sync` junto a `#game-detail-playtime-input` dentro
   de `#game-detail` (`index.html` ≈ línea 1325), con área de estado
   `game-detail-steam-sync-status`. Usa el SteamID64 guardado en `localStorage`
   (clave `personal-tracker.steamId`, D-G06), pide `GET /owned`, localiza el
   juego por `steamAppId` o `titleNormalized`, convierte `playtimeHours` a
   minutos, actualiza el documento de Firestore y refresca la vista y la
   biblioteca. Mensajes en `es-ES`; **sin** cambios en `firestore.rules` y
   **sin** `git push` (petición del usuario).
4. **Tests**: casos nuevos en `tests/games/gamesApiClient.test.mjs`,
   `tests/games/gamesRepository.test.mjs` y `tests/games/gamesView.test.mjs`,
   ejecutables con `node --test tests/games/*.test.mjs`.

### 2.2 Fuera de alcance

- **El worker del proxy**: no se modifica ni se despliega; se consume el
  contrato actual (`playtimeHours` en horas) y se tolera el contrato anterior
  (`playtime_forever` en minutos) por compatibilidad.
- **`firestore.rules` y `firestore.indexes.json`**: sin cambios; los campos ya
  existen y las reglas son owner-only sin validaciones restrictivas.
- **Sincronización masiva**: el botón de la ficha refresca **un** juego; el
  botón «Sincronizar con Steam» de la biblioteca conserva su comportamiento.
- Otras categorías (películas, series), logros de Steam, horas por sesión y
  `git push`/commits.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `js/games/gamesApiClient.js` | MODIFICADO: `normalizeSteamOwnedGame` lee `playtimeHours` y convierte a minutos con respaldo `playtime_forever`/`playtimeMinutes`; resto de mapeos y errores intactos |
| `js/games/gamesRepository.js` | EXTENDIDO: nuevo export `syncSteamPlaytime(gameId, steamId)` (reutiliza `buildSteamMergePatch`); `syncSteamLibrary` sin cambios de comportamiento |
| `index.html` | MODIFICADO: botón `game-detail-steam-sync` y área `game-detail-steam-sync-status` junto a `#game-detail-playtime-input` (≈ línea 1325) |
| `css/games.css` | EXTENDIDO: estilos del botón, del área de estado y del layout del campo de horas (contraste AA) |
| `js/games/gamesView.js` | MODIFICADO: cableado del botón, lectura del SteamID64 guardado, mensajes `es-ES`, estado ocupado y refresco del diálogo/biblioteca |
| `tests/games/*.test.mjs` | EXTENDIDOS: casos `AC-SP1..AC-SP6` en apiClient/repositorio y `AC-SP7..AC-SP10` en vista |
| `firestore.rules`, `firestore.indexes.json` | SIN CAMBIOS |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos ADDED/MODIFIED con contratos TypeScript y
  criterios de aceptación BDD (`AC-SP1..AC-SP10`).
- `tasks.md`: 6 micro-tareas (1–2 ficheros, propiedad disjoint, dependencias
  explícitas), de las cuales una son tests y una es la auditoría
  `code-reviewer`.
- Namespace de este cambio: `SP`. Los requisitos MODIFIED conservan su ID base:
  **API-G07** y **ALG-G04**. Nuevos: `UI-SP01`, `NFR-SP01`, `AC-SP*`; se
  reutiliza `D-G06` (SteamID64 en `localStorage`).
- **Idioma**: identificadores, campos y valores internos en inglés
  (`playtimeHours`, `playtimeMinutes`, `steamAppId`, `titleNormalized`); UI
  visible y documentación en español (`es-ES`); UTF-8 sin BOM.

## 5. Criterios de éxito

- `AC-SP1`–`AC-SP10` verificables (BDD en `specs-delta.md`): horas decimales
  del proxy convertidas a minutos sin doble conversión, respaldo a campos
  heredados, merge máximo que no rebaja el valor guardado, y botón de la ficha
  con estados vacío/ocupado/error en español.
- `node --test tests/games/*.test.mjs` en verde, sin dependencias nuevas.
- Cero imports rotos, cero errores de consola y ficheros en UTF-8 sin BOM.

## 6. Riesgos

- **Doble conversión**: si el proxy devolviera minutos y se multiplicara por 60,
  las horas se dispararían ×60. Mitigado con la cadena de respaldo explícita
  (`playtimeHours` solo se convierte cuando existe) y tests `AC-SP1`/`AC-SP2`.
- **Redondeo**: `0,1 h → 6 min` y `12,5 h → 750 min` se fijan con valores
  exactos en `AC-SP1`; `undefined`/`null`/texto no numérico caen al respaldo y,
  en último término, a `0` (nunca `NaN`).
- **Contrato futuro del proxy**: la lectura queda concentrada en un único
  adaptador; un nuevo cambio de nombre de campo solo toca esa función.
- **SteamID64 ausente o perfil no público**: el botón informa en español y no
  emite peticiones (`AC-SP9`); no se pide el id por diálogo.
- **Escritura parcial del doc**: se reutiliza `buildSteamMergePatch` con merge
  máximo, de forma que un valor menor del proxy nunca rebaja lo guardado
  (`AC-SP5`).