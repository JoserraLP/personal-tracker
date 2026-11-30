# specs-delta — Cambio «steam-playtime» (horas reales de Steam)

Base: `specs/00-overview.md` y
`openspec/changes/games/specs-delta.md` (namespace `*-G*`). Namespace de este
cambio: `SP`. Los requisitos MODIFIED conservan su ID base (**API-G07**,
**ALG-G04**) y se marcan como `API-SP01` / `ALG-SP01`. Textos explicativos y UI
en español (`es-ES`); identificadores, campos y valores internos en inglés.

---

## ADDED Requirements

### Resumen (REQ-SP)

| ID | Requisito | Prioridad |
|---|---|---|
| UI-SP01 | Botón «Sincronizar horas con Steam» en la ficha del juego: refresca las horas de **un** juego desde `GET /owned` usando el SteamID64 guardado (D-G06), con estados vacío/ocupado/error en español | must |
| NFR-SP01 | Codificación UTF-8 sin BOM, cero imports rotos y verificación con `node --test tests/games/*.test.mjs` | must |

---

### UI — Ficha: refresco de horas de un juego (UI-SP01)

Textos visibles en español (`es-ES`), IDs estables (REQ-C2). Ubicación: dentro
de `#game-detail` (`index.html` ≈ línea 1325), en el bloque de seguimiento,
junto a `#game-detail-playtime-input`.

| Elemento | Tipo | IDs estables | Comportamiento |
|---|---|---|---|
| Botón de sincronización | `<button type="button">` | `game-detail-steam-sync` | Etiqueta «Sincronizar horas con Steam». Colocado junto al campo de horas jugadas; usa el SteamID64 de `localStorage` (clave `personal-tracker.steamId`, D-G06), pide `GET /owned`, localiza el juego por `steamAppId` o `titleNormalized`, convierte `playtimeHours` a minutos, actualiza el documento en Firestore y refresca el diálogo y la biblioteca |
| Área de estado | `<p role="status">` | `game-detail-steam-sync-status` | Mensaje de resultado en español («Horas actualizadas: 12,5 h.»), aviso cuando falta el SteamID64 y errores de red/proxy en español. Nunca contiene trazas ni códigos internos |
| Estilo | — | `css/games.css` | Botón y área de estado integrados en el layout del campo de horas; contraste AA (≥4,5:1 texto normal, ≥3:1 texto grande) y anillo de foco visible |

Reglas de interacción:

1. **Fuente del SteamID64**: solo `localStorage` (`personal-tracker.steamId`);
   **nunca** se abre un diálogo ni se pide el id al usuario desde la ficha.
2. **Coincidencia**: primero `steamAppId` del documento; si es `null`, por
   `titleNormalized` (misma normalización que ALG-G10). Sin coincidencia ⇒ no
   se escribe nada y el estado informa en español.
3. **Conversión**: `playtimeMinutes` final = máximo entre el valor guardado y
   el recibido (nunca rebaja). La conversión de `playtimeHours` a minutos es
   responsabilidad del adaptador (API-SP01).
4. **Estado ocupado**: mientras la petición está en vuelo el botón queda
   `disabled` con `aria-busy="true"`; no se disparan peticiones duplicadas.
5. **Sin cambios de seguridad**: no se modifican `firestore.rules` ni
   `firestore.indexes.json`; el documento existente ya es owner-only.

---

### NFR — Codificación y verificación (NFR-SP01)

- Todos los ficheros tocados en **UTF-8 sin BOM**, con tildes y eñe íntegras (sin
  caracteres de reemplazo).
- Cero imports rotos: `js/games/gamesRepository.js` solo importa módulos ya
  existentes (`../firebase.js`, `./gamesApiClient.js`, `./gamesState.js`).
- Tests de la categoría con `node --test tests/games/*.test.mjs` (glob, no la
  forma de directorio) en verde.
- Sin dependencias nuevas ni cambios de `package.json`.

---

## MODIFIED Requirements

### API-SP01 (MODIFIED de API-G07) — normalización de `GET /owned`

Se mantiene el endpoint y sus errores; **cambia la lectura de las horas**. El
Steam Proxy devuelve las horas en **HORAS decimales** (`playtimeHours`), por lo
que el adaptador `normalizeSteamOwnedGame` (`js/games/gamesApiClient.js`, ≈ línea
539) debe:

1. Leer `playtimeHours` y convertir
   `playtimeMinutes = Math.round(Number(playtimeHours) * 60)`.
2. Si `playtimeHours` no está presente, no es numérico o es `null`, usar la
   **cadena de respaldo** `playtime_forever` → `playtimeMinutes` **sin**
   convertir (esos campos ya vienen en minutos).
3. No sumar nunca dos fuentes ni aplicar la conversión dos veces.
4. Valor final no negativo, entero y acotado a `MAX_PLAYTIME_MINUTES`; sin
   fuente válida ⇒ `0` (nunca `NaN` ni `undefined`).
5. Mantener intactos los mapeos existentes: `appid|appId` → `steamAppId`
   (entero positivo, `null` ⇒ descartar el ítem), `name` → `name` (`""` si no es
   texto) y `rtime_last_played|lastPlayedAt` (epoch en segundos) → `lastPlayedAt`
   como cadena ISO; ausente o inválido ⇒ `null`.

Contrato TypeScript resultante (`SteamOwnedGame`):

```ts
export interface SteamOwnedGame {
  steamAppId: number;
  name: string;
  playtimeMinutes: number;      // playtimeHours * 60 (redondeado) o legacy en minutos
  lastPlayedAt: string | null;  // rtime_last_played (epoch s) → ISO; null si falta
}
```

| Campo del proxy | Campo de salida | Transformación |
|---|---|---|
| `playtimeHours` | `playtimeMinutes` | `Math.round(Number(v) * 60)`; solo si presente y numérico |
| `playtime_forever` | `playtimeMinutes` | Tal cual (minutos), solo como respaldo |
| `playtimeMinutes` | `playtimeMinutes` | Tal cual (minutos), último respaldo |
| `appid` \| `appId` | `steamAppId` | Entero positivo |
| `name` | `name` | Texto; `""` si no es texto |
| `rtime_last_played` \| `lastPlayedAt` | `lastPlayedAt` | Epoch en segundos → ISO; inválido ⇒ `null` |

Errores sin cambios: `NO_STEAM_CONFIG`, `STEAM_ID_INVALID`, `HTTP_404`,
`NETWORK`, `PARSE` (ALG-G05).

### ALG-SP01 (MODIFIED de ALG-G04) — merge máximo al sincronizar

Se **fija** el comportamiento ya desplegado de `syncSteamLibrary` y se extiende
a una operación de un solo juego:

1. Coincidencia de un ítem del proxy con la biblioteca por `steamAppId` y, si no
   hay, por `titleNormalized` (ALG-G10).
2. Documento existente ⇒ **merge**, nunca reemplazo:
   - `playtimeMinutes = max(actual, entrante)` (nunca se reduce).
   - `lastPlayedAt = max(actual, entrante)` (nunca retrocede; `null` no pisa).
   - `owned: true` y `steamAppId` rellenados en el documento existente.
   - `status`, `userRating`, `userReview`, `isFavorite` y `collectionIds`
     **intactos**.
   - `platform`/`store` solo si estaban vacíos (`"Steam"`).
   - `updatedAt` con `serverTimestamp()`.
3. Documento inexistente ⇒ alta con `source:"steam"`, `status:"backlog"`,
   `owned:true`, `platform:"Steam"`, `store:"Steam"` (sin cambios respecto a
   ALG-G04).
4. El resumen de la sincronización masiva cuenta **creados** y **actualizados**
   por segmentos con regla de plural (`1 actualizado` / `2 actualizados`).
5. La operación puntual `syncSteamPlaytime(gameId, steamId)` reutiliza el mismo
   constructor de parche y devuelve `{ updated, playtimeMinutes }`; sin
   coincidencia no escribe (`updated:false`).

---

## REMOVED Requirements

Ninguno. Los requisitos de `games` se conservan; solo se modifica la lectura de
horas de API-G07 y se fija/verifica el merge de ALG-G04.

---

## Acceptance criteria (BDD) — AC-SP

- **AC-SP1 (API-SP01):** Dado un ítem de `/owned` con
  `{ playtimeHours: 12.5 }`, Cuando se normaliza, Entonces
  `playtimeMinutes === 750`; dado `{ playtimeHours: 0.1 }`, Entonces
  `playtimeMinutes === 6`; dado `{ playtimeHours: null }` o un ítem sin
  `playtimeHours`, Entonces se aplica la cadena de respaldo
  (`playtime_forever` → `playtimeMinutes`) y, sin fuente válida,
  `playtimeMinutes === 0`, nunca `NaN`.
- **AC-SP2 (API-SP01):** Dado un ítem con solo `{ playtime_forever: 90 }`
  (sin `playtimeHours`), Cuando se normaliza, Entonces
  `playtimeMinutes === 90` (no 5.400): no hay doble conversión; con
  `playtimeHours` y `playtime_forever` a la vez, gana `playtimeHours` y el
  resultado es `Math.round(playtimeHours * 60)`.
- **AC-SP3 (API-SP01):** Dado
  `{ appid: 730, name: "Counter-Strike 2", rtime_last_played: 1700000000 }`,
  Cuando se normaliza, Entonces `steamAppId === 730`, `name === "Counter-Strike 2"`
  y `lastPlayedAt === "2023-11-14T22:13:20.000Z"`; sin
  `rtime_last_played`/`lastPlayedAt` (o con valor inválido),
  `lastPlayedAt === null`.
- **AC-SP4 (ALG-SP01):** Dada una biblioteca con un juego de `steamAppId: 730` y
  `playtimeMinutes: 60`, `status:"playing"`, `userRating:8`, `userReview:"Genial"`,
  `isFavorite:true`, `collectionIds:["favs"]` y un proxy que devuelve ese juego
  con horas equivalentes a 750 minutos, Cuando se sincroniza, Entonces el
  documento queda con `playtimeMinutes === 750`, `owned === true`,
  `steamAppId === 730`, `lastPlayedAt` igual al máximo entre ambos, y
  `status`/`userRating`/`userReview`/`isFavorite`/`collectionIds` con sus valores
  previos.
- **AC-SP5 (ALG-SP01):** Dado el mismo juego con `playtimeMinutes: 60`, Cuando el
  proxy devuelve un valor menor (30 minutos), Entonces el documento **conserva
  60** (merge máximo, nunca rebaja); dado `lastPlayedAt` del proxy anterior al
  guardado, Entonces `lastPlayedAt` no retrocede.
- **AC-SP6 (ALG-SP01):** Dada una biblioteca con 1 juego coincidente y el proxy
  devolviendo ese juego más otro nuevo, Cuando se sincroniza, Entonces el
  resultado es `{ created: 1, updated: 1 }` y el resumen muestra «1 juego
  importado · 1 actualizado» (los segmentos de creados y actualizados se cuentan
  por separado, con singular para 1 y plural para el resto).
- **AC-SP7 (UI-SP01):** Dada la ficha abierta, Cuando se renderiza, Entonces
  existe un botón con `id="game-detail-steam-sync"` y etiqueta visible
  «Sincronizar horas con Steam» colocado junto a `#game-detail-playtime-input`,
  con estilos definidos en `css/games.css` y contraste AA verificado.
- **AC-SP8 (UI-SP01):** Dado `localStorage["personal-tracker.steamId"]` con un
  SteamID64 válido y un juego en la ficha, Cuando se pulsa el botón, Entonces se
  emite `GET /owned?steamid=<id>` una sola vez, el juego se localiza por
  `steamAppId` o `titleNormalized`, `playtimeMinutes` se escribe en Firestore
  con el valor convertido (máximo) y el diálogo muestra las horas nuevas (p. ej.
  «12,5 h») sin recargar la página.
- **AC-SP9 (UI-SP01, D-G06):** Dado `localStorage` sin
  `personal-tracker.steamId`, Cuando se pulsa el botón, Entonces **no se emite
  ninguna petición**, no hay excepción visible y `game-detail-steam-sync-status`
  muestra un mensaje en español que remite al campo SteamID64 de «Mi biblioteca».
- **AC-SP10 (UI-SP01):** Mientras la petición está en vuelo, Cuando el usuario
  vuelve a pulsar, Entonces el botón está `disabled` con `aria-busy="true"` y no
  se duplica la petición; dado un fallo de red o del proxy, Entonces el error se
  muestra en español en `game-detail-steam-sync-status` (junto al campo de
  horas), el botón vuelve a estar operativo y el valor guardado no cambia.
