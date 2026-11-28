# specs-delta — Cambio «dlc-rawg-resolve» (resolución de `rawgId` para DLCs)

Base: `specs/00-overview.md` y
`openspec/changes/games/specs-delta.md` (namespace `*-G*`). Namespace de este
cambio: `DR`. Los requisitos MODIFIED conservan su ID base (**API-G01**,
**ALG-G08**, **DB-G04**, **UI-G07**) y se marcan como `API-DR01`, `ALG-DR01`,
`DB-DR01` y `UI-DR01`; el contrato `RawgGameSummary` recibe un campo aditivo
(`API-DR02`). Descripción y UI en español (`es-ES`); identificadores, campos y
comentarios de código en inglés.

---

## Resumen (REQ-DR)

| ID | Requisito | Prioridad |
|---|---|---|
| API-DR01 | Búsqueda RAWG reutilizable: `searchRawgGames(query, page = 1)` con el contrato de `searchGames` (sin clave ⇒ `NO_API_KEY`; <2 caracteres ⇒ página vacía) | must |
| API-DR02 | `RawgGameSummary` expone `rawgUrl` derivado de `slug` (`https://rawg.io/games/{slug}`); `null` sin slug | should |
| ALG-DR01 | `importGameAdditions` resuelve por título el `rawgId` ausente antes de `fetchRawgAdditions`, sin escribir nada si no hay candidato | must |
| DB-DR01 | El `rawgId` resuelto (y `rawgUrl` del candidato) se persiste en el doc del juego sin tocar campos personales, con `updatedAt` y backfill ALG-G11 | must |
| UI-DR01 | Bloque DLCs: avisos es-ES de clave ausente y de cero expansiones que recuerdan el alta manual; busy/`aria-busy` intactos | must |

---

## MODIFIED Requirements

### API-DR01 (MODIFIED de API-G01) — búsqueda RAWG reutilizable

Se añade un export nuevo en `js/games/gamesApiClient.js` con el **mismo
contrato** que `searchGames` (misma URL, mismos errores, misma caché de
catálogo ALG-G07 si aplica), pensado para resolver un `rawgId` a partir de un
título:

```ts
export function searchRawgGames(
  query: string,
  page?: number
): Promise<RawgPagedResult>;
```

Reglas:

1. `GET /games?search=<query>&page=<page>&page_size=20` con `key=RAWG_API_KEY`.
2. `page` por defecto `1`; valores no positivos o no numéricos se normalizan
   como hoy en `searchGames`.
3. Sin clave configurada ⇒ rechaza con `GamesApiError` y `code === "NO_API_KEY"`
   **sin emitir ninguna petición de red** (ALG-G05).
4. `query` con menos de 2 caracteres tras `trim()` ⇒ página vacía
   (`{ page, totalPages: 0, results: [] }`) **después** del check de clave: sin
   clave la respuesta sigue siendo `NO_API_KEY`.
5. Errores idénticos a API-G01: `NO_API_KEY`, `NETWORK`, `HTTP_401`,
   `HTTP_429`, `PARSE`.
6. `searchGames` puede delegar en `searchRawgGames` sin cambiar su firma, su
   comportamiento observable ni sus tests.

### API-DR02 (MODIFIED del contrato `RawgGameSummary`) — campo `rawgUrl`

Campo **aditivo** en cada summary de `RawgPagedResult.results`, derivado de
`slug`; no altera los campos existentes:

```ts
// Aditivo sobre el RawgGameSummary real (openspec/changes/games/specs-delta.md):
// solo se añade `rawgUrl`; los campos existentes no cambian de nombre ni de tipo.
export interface RawgGameSummary {
  id: number;                    // rawg id
  title: string;                 // name
  coverUrl: string | null;       // background_image
  releaseDate: string | null;    // "YYYY-MM-DD" (released)
  releaseYear: number | null;    // derivado; null si no hay fecha
  platformNames: string[];       // platforms[].platform.name, ≤20
  genreNames: string[];          // genres[].name (RAWG, en)
  metacritic: number | null;     // 0–100
  rating: number | null;         // 0–5
  ratingCount: number | null;    // ratings_count
  rawgUrl: string | null;        // `slug` → https://rawg.io/games/{slug}
}
```

`rawgUrl === null` cuando `slug` falta, no es texto o queda vacío tras `trim()`.
No se inventan URLs con el id del juego.

### ALG-DR01 (MODIFIED de ALG-G08) — resolución de `rawgId` ausente

`importGameAdditions(gameOrId, { force })` (usado por `ensureDlcsLoaded` con
`force:false` e `importAdditions` con `force:true`) mantiene sus precondiciones
y contadores, y **añade** un paso de resolución antes de la red:

1. Las guardas actuales no cambian: `requireSession`, existencia del doc,
   `dlcsSyncedAt`/subcolección con `force:false`, e `isRawgConfigured()`.
2. Si el doc tiene `rawgId` válido (entero positivo), flujo actual:
   `fetchRawgAdditions(rawgId)`.
3. Si `rawgId` es `null`/inválido, RAWG está configurado y `title` no es vacío
   tras `trim()`:
   - `const page = await searchRawgGames(title)` (API-DR01).
   - Mejor candidato, en este orden:
     1. primer resultado cuyo `normalizeGameTitle(result.title)` sea **igual** a
        `normalizeGameTitle(title)`;
     2. si no hay igualdad y `page.results.length === 1`, ese único resultado.
   - Sin candidato ⇒ **cero escrituras** (ni DLCs ni `rawgId` ni
     `dlcsSyncedAt`), devolver los DLCs existentes con
     `{ imported: false, added: 0 }`: el siguiente intento vuelve a resolver.
4. Con candidato ⇒ `fetchRawgAdditions(candidate.rawgId)` e importar como hoy:
   lotes vía `commitOperations`, `owned:false` por defecto, `status:"pending"`,
   contadores `dlcCount`/`ownedDlcCount` recalculados, sin duplicar existentes
   (por id de doc `String(rawgId)` y por `rawgId` del DLC) y `dlcsSyncedAt`
   escrito **solo** si la petición termina bien (aunque devuelva `[]`).
5. Un fallo de red, de búsqueda o de parseo se **propaga** sin escribir nada:
   no se persiste `rawgId`, no se tocan DLCs y no se marca `dlcsSyncedAt`.
6. `force:true` («Buscar expansiones») aplica exactamente la misma resolución
   cuando `rawgId` falta; la nica diferencia con `force:false` sigue siendo
   ignorar el marcador y la subcolección al decidir si se consulta RAWG.

### DB-DR01 (MODIFIED de DB-G04) — persistencia del `rawgId` resuelto

Cuando ALG-DR01 obtiene candidato, el patch del documento padre
(`users/{uid}/games/{gameId}`) incluye, **en el mismo `writeBatch`** que los
DLCs:

- `rawgId: candidate.rawgId` (entero positivo),
- `rawgUrl: candidate.rawgUrl` solo si no es `null` (nunca se escribe `null`
  encima de un valor existente),
- `updatedAt: serverTimestamp()` y backfill de ALG-G11 sin cambios
  (`buildBackfillPatch`),
- contadores `dlcCount`/`ownedDlcCount` y `dlcsSyncedAt` con las reglas de
  ALG-DR01.

Nunca se escriben campos personales (`status`, `userRating`, `userReview`,
`isFavorite`, `owned`, `collectionIds`, `playtimeMinutes`, fechas). Con `rawgId`
ya válido no se añade ningún campo nuevo al patch. El id de documento y
`source` siguen siendo inmutables (DB-G04).

### UI-DR01 (MODIFIED de UI-G07) — mensajes del bloque DLCs

El bloque `#game-detail-dlcs` no cambia de estructura ni de IDs estables.
«Buscar expansiones» (`game-detail-dlcs-refresh`) funciona igual con `rawgId`
conocido o resuelto por título (ALG-DR01, incluida la vía `force`). Mensajes
nuevos, en `game-detail-dlcs-error`/`game-detail-dlcs-empty` según el estado, en
español:

1. **Clave RAWG vacía** (sin peticiones): aviso informativo, no genérico, que
   explica que falta `RAWG_API_KEY` y recuerda que se puede dar de alta el DLC
   manualmente con «Añadir DLC manualmente».
2. **RAWG sin expansiones** (respuesta válida con lista vacía): aviso
   informativo que indica que RAWG no registra expansiones y recuerda el alta
   manual de DLC.

Se conservan intactos los textos existentes de error de red
(«No se pudieron cargar los DLCs. Inténtalo de nuevo.»), el estado vacío
«Este juego no tiene DLCs registrados.» y los estados ocupado
(`disabled` + `aria-busy="true"` sobre `game-detail-dlcs-refresh`).

---

## REMOVED Requirements

Ninguno. Se conservan todos los requisitos de `games`; solo se añade un export,
un campo de contrato y la resolución de `rawgId` con su persistencia y sus
avisos.

---

## Acceptance criteria (BDD) — AC-DR

- **AC-DR1 (ALG-DR01, DB-DR01):** Dado un juego importado de Steam con
  `steamAppId:730`, `rawgId:null` y RAWG configurado, Cuando se abre su ficha
  (o se pulsa «Buscar expansiones») y la búsqueda por título devuelve un
  candidato, Entonces se cargan sus DLCs con `owned:false`, `status:"pending"`,
  sin duplicados (los existentes se conservan y los ya presentes en RAWG no se
  repiten) y el bloque muestra «N de M DLCs en propiedad».
- **AC-DR2 (DB-DR01):** En el caso de AC-DR1, Cuando termina la importación,
  Entonces el doc del juego tiene `rawgId` del candidato y `rawgUrl` si el
  candidato trae `slug`, con `updatedAt` actualizado y
  `status`/`userRating`/`userReview`/`isFavorite`/`owned`/`collectionIds`
  exactamente como estaban; sin `rawgUrl` en el candidato no se escribe el campo.
- **AC-DR3 (ALG-DR01):** Dado un juego sin `rawgId`, Cuando la búsqueda no
  devuelve ningún candidato (cero resultados o varios sin título normalizado
  igual), Entonces no se escribe ningún documento (ni DLC ni juego) y el
  resultado es `imported:false` con `dlcsSyncedAt` ausente, de modo que la
  próxima apertura vuelve a intentar la resolución.
- **AC-DR4 (UI-DR01, API-DR01):** Dado `RAWG_API_KEY` vacía, Cuando se abre la
  ficha de un juego sin DLCs o se pulsa «Buscar expansiones», Entonces no se
  emite ninguna petición (ni de búsqueda ni de additions) y el bloque muestra
  un aviso informativo en español que nombra la clave ausente y recuerda el alta
  manual de DLC (no el mensaje genérico de error).
- **AC-DR5 (UI-DR01):** Dado un juego con `rawgId` resuelto y una respuesta de
  additions válida con `results: []`, Cuando termina la carga, Entonces
  `dlcsSyncedAt` queda escrito, no hay filas de DLC y el bloque muestra un aviso
  informativo en español que indica que RAWG no registra expansiones y recuerda
  el alta manual.
- **AC-DR6 (ALG-DR01):** Dado un juego con `rawgId:null` y `dlcsSyncedAt` ya
  escrito, Cuando se pulsa «Buscar expansiones» (`force:true`), Entonces se
  resuelve el `rawgId` por título igual que en AC-DR1, se importan las
  expansiones y se actualizan contadores y marcador sin duplicar DLCs.
