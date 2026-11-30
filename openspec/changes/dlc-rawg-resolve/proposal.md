# Propuesta — Cambio «dlc-rawg-resolve» (resolución de `rawgId` para DLCs)

## 1. Por qué

Los juegos importados por **Steam Sync** (`steamAppId` presente, `rawgId: null`)
no obtienen DLCs. La importación automática de expansiones llama a
`GET /games/{rawgId}/additions` de RAWG (API-G06), que **exige un `rawgId`
válido**; el proxy de Steam solo expone `/owned` (D-G02), que no devuelve DLCs.
Resultado: para cualquier juego añadido desde Steam, `ensureDlcsLoaded` termina
sin petición de red, no escribe `dlcsSyncedAt` y el bloque «DLCs y Expansiones»
queda vacío para siempre, aunque el juego tenga expansiones en RAWG y el usuario
tenga la clave configurada.

Hoy la única salida es editar la base de datos o dar de alta cada DLC a mano.

## 2. Alcance

### 2.1 Incluido

1. **API-DR01 (MOD de API-G01)** — nuevo export
   `searchRawgGames(query, page = 1)` en `js/games/gamesApiClient.js` con el
   mismo contrato que `searchGames`
   (`GET /games?search=&page=&page_size=20`, `key=RAWG_API_KEY`; sin clave ⇒
   `GamesApiError("NO_API_KEY")` sin red; menos de 2 caracteres ⇒ página vacía
   tras el check de clave). `searchGames` puede delegar en él sin cambiar su
   firma. Sirve para resolver por título el `rawgId` de un juego de Steam.
2. **API-DR02 (MOD del contrato `RawgGameSummary`)** — campo aditivo `rawgUrl`
   en cada summary, derivado de `slug` (`https://rawg.io/games/{slug}`),
   `null` si no hay slug.
3. **ALG-DR01 (MOD de ALG-G08)** — en `importGameAdditions` (vía
   `ensureDlcsLoaded` e `importAdditions`), si el documento del juego tiene
   `rawgId` válido se mantiene el flujo actual; si es `null`/inválido, RAWG está
   configurado y el título no está vacío, se resuelve con
   `searchRawgGames(game.title)`: mejor candidato = (1) título normalizado igual
   vía `normalizeGameTitle`, (2) si hay exactamente un resultado, ese. Sin
   candidato ⇒ cero escrituras, se devuelven los existentes con `imported:false`
   y **sin** `dlcsSyncedAt` (permite reintento). Con candidato ⇒ continuar con
   `fetchRawgAdditions(candidate.id)` e importar como hoy (lotes, contadores,
   `dlcsSyncedAt` solo tras éxito, `owned:false` por defecto, sin duplicar
   existentes). Un fallo de red/búsqueda se propaga sin escribir nada.
4. **DB-DR01 (MOD de DB-G04)** — el `rawgId` resuelto se guarda en
   `users/{uid}/games/{gameId}` junto con el `rawgUrl` del candidato si existe;
   nunca campos personales; `updatedAt: serverTimestamp()`; backfill ALG-G11
   intacto en el mismo patch.
5. **UI-DR01 (MOD de UI-G07)** — «Buscar expansiones» funciona igual con
   `rawgId` conocido o resuelto por título. Mensajes es-ES en el área del bloque:
   `RAWG_API_KEY` vacía ⇒ aviso informativo (no genérico) que recuerda el alta
   manual de DLC; RAWG sin expansiones ⇒ aviso informativo que recuerda el alta
   manual de DLC. Busy/`aria-busy`/textos existentes intactos.
6. **Tests** en `tests/games/` ejecutables con
   `node --test tests/games/*.test.mjs`.

### 2.2 Fuera de alcance

- El worker/proxy de Steam y `/owned`: no devuelve DLCs y no se modifica.
- `firestore.rules` y `firestore.indexes.json`: sin cambios (owner-only y
  campos ya permitidos).
- Importación masiva de DLCs durante la sincronización de biblioteca: la
  resolución ocurre por juego al abrir la ficha o pulsar «Buscar expansiones».
- Heurísticas difusas de títulos, alias regionales y desempate manual de
  candidatos.
- `git push`.

## 3. Impacto en ficheros existentes

| Fichero | Cambio |
|---|---|
| `js/games/gamesApiClient.js` | AÑADIDO `searchRawgGames(query, page = 1)`; `searchGames` delega sin cambiar firma; `rawgUrl` derivado de `slug` en cada summary |
| `js/games/gamesRepository.js` | MODIFICADO `importGameAdditions`: resolución de `rawgId` por título antes de `fetchRawgAdditions`; patch con `rawgId`/`rawgUrl` resueltos y backfill ALG-G11 |
| `js/games/gamesView.js` | MODIFICADO el bloque DLCs: avisos es-ES de clave ausente y de cero expansiones que recuerdan el alta manual |
| `tests/games/*.test.mjs` | EXTENDIDOS: nuevo test de juego de Steam sin `rawgId` que resuelve por título y carga DLCs, más casos `AC-DR1..AC-DR6` |
| `index.html`, `css/games.css` | SIN CAMBIOS (los IDs estables del bloque ya existen) |
| `firestore.rules`, `firestore.indexes.json` | SIN CAMBIOS |

## 4. Artefactos y convención de IDs

- `specs-delta.md`: requisitos MODIFIED con contratos TypeScript y criterios de
  aceptación BDD (`AC-DR1..AC-DR6`).
- `tasks.md`: 5 micro-tareas (1—2 ficheros, propiedad disjunta, dependencias
  explícitas), de las cuales una es tests y otra es la sincronización de issues.
- Namespace de este cambio: `DR`. Los requisitos MODIFIED conservan su ID base:
  **API-G01**, **ALG-G08**, **DB-G04**, **UI-G07**; el contrato `RawgGameSummary`
  es aditivo.
- **Idioma**: identificadores, campos y comentarios de código en inglés
  (`searchRawgGames`, `rawgId`, `rawgUrl`, `candidate`); descripción, UI visible
  y documentación en español (`es-ES`); UTF-8 sin BOM.

## 5. Criterios de éxito

- Un juego de Steam sin `rawgId` carga sus DLCs al abrir la ficha, con
  `owned:false` y sin duplicados (`AC-DR1`).
- El `rawgId` (y `rawgUrl` si aplica) queda persistido sin tocar campos
  personales (`AC-DR2`).
- Sin candidato no hay escrituras, se devuelve `imported:false` y no se marca
  `dlcsSyncedAt` (`AC-DR3`).
- Sin `RAWG_API_KEY` no hay peticiones y el bloque muestra un aviso informativo
  (`AC-DR4`).
- Respuesta de additions vacía ⇒ aviso es-ES que recuerda el alta manual
  (`AC-DR5`).
- La vía `force` («Buscar expansiones») también resuelve `rawgId` ausente
  (`AC-DR6`).
- `node --test tests/games/*.test.mjs` en verde sin regresiones; ficheros en
  UTF-8 sin BOM.

## 6. Riesgos

- **Falsos positivos de búsqueda**: dos juegos con título parecido. Mitigado con
  comparación exacta tras `normalizeGameTitle` y, solo si hay un único
  resultado, aceptarlo; en caso ambiguo no se escribe ni se marca nada.
- **Persistencia de un `rawgId` erróneo**: el candidato se guarda en el
  documento del juego y un id incorrecto traería DLCs de otro juego. Mitigado
  porque la primera regla exige igualdad de título normalizado; aceptar un único
  resultado es el único camino heurístico y queda cubierto por tests.
- **Reintentos repetidos**: si nunca hay candidato, cada apertura repite la
  búsqueda. Coste acotado (una petición de catálogo) y deliberado: no marcar
  `dlcsSyncedAt` permite reintentar cuando RAWG complete su catálogo.
- **Regresión del flujo actual**: los juegos con `rawgId` válido no deben pagar
  ninguna petición extra; el camino nuevo solo se activa cuando `rawgId` es
  `null`/inválido.
