# Specs Delta: fix-search-add-sync

**Fecha:** 2026-12-30
**Namespaces:** `REQ-SAS*`, `ALG-SAS*`, `UI-SAS*`, `AC-SAS*`, `D-SAS*`, `NFR-SAS*`
**Idioma:** es-ES (UTF-8 sin BOM), identificadores en ingles.

---

## 1. ADDED — Liberacion determinista del estado busy

### REQ-SAS-01 — Busy release determinista en las 5 vistas (MODIFIED en `handleAdd*` existentes)

Toda accion de anadido desde catalogo (`handleAddMovie`, `handleAddSeries`, `handleAddToLibrary` en books/games, `handleAddToCollection` en vinyls) DEBE envolver la operacion asincrona en un bloque `try { ... } catch { ... } finally { ... }`:

- **`try`:** `await` del guardado (`addCatalogItemToLibrary` / `addCatalogGameToLibrary` / `addFromCatalog` / persistencia de movie-series) y, si procede, actualizacion de la fuente de verdad en memoria (ver REQ-SAS-02).
- **`catch`:** captura cualquier error (incluido el de red/validacion), muestra feedback de error en la seccion y NO deja la UI en estado busy.
- **`finally`:** restaura SIEMPRE el boton disparador capturado en una variable local **antes** del primer `await`: `disabled = false` y texto original (o `"En biblioteca"` si la fuente de verdad en memoria ya contiene el item).

Contrato TypeScript:

```ts
/** Patron obligatorio en cada handleAdd* de las 5 vistas */
type AddFlowContext = {
  button: HTMLButtonElement;          // capturado antes del await
  busyText: string;                   // "Anadiendo..."
  idleText: string;                   // texto original del boton
  viewRoot: HTMLElement;              // root de la vista/seccion (grilla + modal); ver REQ-SAS-03
};

type HandleAddResult = { ok: boolean; itemId: string | number; error?: Error };

async function handleAdd(ctx: AddFlowContext, model: CatalogModel): Promise<HandleAddResult> {
  const { button, busyText, idleText, viewRoot } = ctx;
  button.disabled = true;
  button.textContent = busyText;
  try {
    const result = await persistCatalogItem(model);      // guardado real
    commitInMemoryTruth(result);                          // ver REQ-SAS-02 (atomico)
    return { ok: true, itemId: result.id };
  } catch (error) {
    showSectionError(error instanceof Error ? error.message : "Error al anadir");
    return { ok: false, itemId: model.tmdbId ?? model.rawgId ?? model.id, error: toError(error) };
  } finally {
    // SIEMPRE se ejecuta: exito, error o cancelacion
    const inLibrary = isInLibraryInMemory(model);         // lookup con clave String(...)
    button.disabled = false;
    button.textContent = inLibrary ? "En biblioteca" : idleText;
    refreshCatalogAddButtons(viewRoot);                   // ver REQ-SAS-03: root de la vista, jamas querySelector global
  }
}
```

Restricciones:
- D-SAS-01: la referencia al boton se captura en una variable local antes del primer `await`; el `finally` NO re-queryea el boton (la tarjeta puede haberse re-renderizado).
- D-SAS-02: el `finally` no lanza excepciones; cualquier lookup defensivo (`isInLibraryInMemory`) falla hacia `false` y restaura el texto `idleText`.
- NFR-SAS-01: el `finally` se ejecuta en el mismo microtask-turn posterior al settle del guardado; sin timers ni `setTimeout` para desbloquear.

**AC-SAS-01a** — Given el usuario pulsa "Anadir" en una tarjeta de busqueda de movies, When el guardado resuelve con exito, Then el boton deja de estar `disabled` y muestra `"En biblioteca"` sin recargar la busqueda.
**AC-SAS-01b** — Given el guardado rechaza (HTTP 500 o excepcion), When el `finally` se ejecuta, Then el boton queda `disabled = false`, recupera su texto original y la seccion muestra el error; el texto `"Anadiendo..."` no persiste.
**AC-SAS-01c** — Given `vinylsView.handleAddToCollection` invocado desde el modal de detalle, When ocurre un error, Then SOLO el boton del modal (el que disparo la accion) se libera; el resto de la UI no cambia de estado.

---

## 2. ADDED — Normalizacion de claves y verdad atomica en memoria

### REQ-SAS-02 — Claves `String(...)` y commit atomico (MODIFIED)

Al completarse el guardado (punto unico posterior al `await` exitoso), la vista DEBE actualizar la fuente de verdad en memoria de forma atomica, sin esperar a un nuevo snapshot ni a repetir la busqueda:

| Vista | Estructura | Clave obligatoria | Escritura |
|---|---|---|---|
| `moviesView.js` | `state.libraryByTmdbId` | `String(movie.tmdbId)` (consistente con `moviesView.js:1912`) | `state.libraryByTmdbId.set(String(result.tmdbId), result.entry)` |
| `seriesView.js` | `state.libraryByTmdbId` | `String(series.tmdbId)` (consistente con `seriesView.js:1969`) | `state.libraryByTmdbId.set(String(result.tmdbId), result.entry)` |
| `booksView.js` | `addedItems` | `String(bookId)` | `push` idempotente (dedupe por `String(bookId)`) |
| `gamesView.js` | `tracked` | `String(rawgId)` | `tracked.set(String(rawgId), entry)` |
| `vinylsView.js` | `addedItems` | `String(vinylId)` | `push` idempotente (dedupe por `String(vinylId)`) |

Restricciones:
- D-SAS-03: TODOS los lookups posteriores (`hasLibraryEntry`, checks de `"En biblioteca"`, incluidos los puntos `moviesView.js:1057` y `moviesView.js:1166`) normalizan la sonda con `String(model.tmdbId)`; esta PROHIBIDO comparar `model.tmdbId` numerico contra claves del `Map`.
- D-SAS-04: el commit en memoria es un unico bloque sincrono (sin `await` intermedio entre escritura del `Map`/array y el `refreshCatalogAddButtons` del `finally`), garantizando que el `finally` ve el estado ya actualizado.
- D-SAS-05: las escrituras en arrays (`addedItems.push`) son idempotentes: si `String(id)` ya existe, no se duplica.
- NFR-SAS-02: no se fuerza `ensureLibrarySnapshot()` ni una nueva busqueda tras el anadido; la verdad en memoria es la fuente inmediata para los botones.

Contrato TypeScript:

```ts
type LibraryKey = string; // SIEMPRE String(id)

interface InMemoryTruth {
  /** movies / series */
  libraryByTmdbId?: Map<LibraryKey, LibraryEntry>;
  /** games */
  tracked?: Map<LibraryKey, TrackedEntry>;
  /** books / vinyls */
  addedItems?: { id: string | number; [k: string]: unknown }[];
}

function commitInMemoryTruth(result: PersistResult): void {
  // Un solo bloque sincrono: escritura + normalizacion, sin awaits
  switch (result.kind) {
    case "movie":
    case "series":
      state.libraryByTmdbId.set(String(result.tmdbId), result.entry); // clave String
      break;
    case "game":
      state.tracked.set(String(result.rawgId), result.entry);
      break;
    case "book":
    case "vinyl": {
      const key = String(result.id);
      if (!state.addedItems.some((it) => String(it.id) === key)) {
        state.addedItems.push({ id: key, ...result.entry });
      }
      break;
    }
  }
}

function isInLibraryInMemory(model: CatalogModel): boolean {
  switch (model.kind) {
    case "movie":
    case "series": return state.libraryByTmdbId.has(String(model.tmdbId)); // D-SAS-03
    case "game":   return state.tracked.has(String(model.rawgId));
    default:       return state.addedItems.some((it) => String(it.id) === String(model.id));
  }
}
```

**AC-SAS-02a** — Given un movie recien anadido, When se consulta `state.libraryByTmdbId`, Then contiene la clave `String(result.tmdbId)` y el lookup con `String(model.tmdbId)` devuelve `true` en `moviesView.js:1057` y `moviesView.js:1166`.
**AC-SAS-02b** — Given un game recien anadido, When se consulta `tracked`, Then la clave existe como `String(rawgId)` y `refreshCatalogAddButtons` pinta `"En biblioteca"` al instante.
**AC-SAS-02c** — Given un anadido repetido del mismo item (doble click mitigado + reintentos), When se confirma el commit, Then `addedItems` no contiene duplicados para `String(id)`.
**AC-SAS-02d** — Given un item anadido, When el usuario abre de nuevo el modal de detalle o re-lanza la busqueda, Then el boton aparece como `"En biblioteca"` sin llamada adicional a snapshot/refresh remoto.

---

## 3. ADDED — Alcance del refresh sobre el contenedor de la seccion

### REQ-SAS-03 — Refresh de botones a nivel de seccion (MODIFIED)

`refreshCatalogAddButtons()` (books, games, vinyls) y `syncCatalogAddButtons()` (movies, series) DEBEN operar sobre el **contenedor completo de la seccion** — `getSectionContainer()` — y no sobre un sub-arbol parcial:

| Vista | Hoy | Obligatorio |
|---|---|---|
| `booksView.js` | solo `els.catalogGrid` | contenedor de seccion: grilla de resultados **+** modal de detalle |
| `gamesView.js` | solo `els.root` | contenedor de seccion: grilla **+** modal de detalle |
| `vinylsView.js` | parcial | contenedor de seccion: grilla **+** modal de detalle |
| `moviesView.js` | parcial | contenedor de seccion: grilla **+** modal de detalle |
| `seriesView.js` | parcial | contenedor de seccion: grilla **+** modal de detalle |

Restricciones:
- D-SAS-06: el refresh actualiza unicamente estado de botones (`disabled`, `textContent`, `data-in-library`, `data-busy`, clases) y NO re-renderiza tarjetas ni modal (evita perder foco, scroll y listeners).
- D-SAS-07: la vista resuelve su root UNA vez (propiedad existente tipo `els.root` o el elemento de seccion) y lo pasa como argumento; el refresh hace un unico `querySelectorAll("[data-add-button]")` sobre ese root. PROHIBIDO `document.querySelector` global dentro del refresh.
- D-SAS-08: el refresh OMITE cualquier boton con `data-busy="true"` (operacion de anadido concurrente en curso): jamas hace `disabled = false` sobre un boton en `"Anadiendo..."` que no sea el del `finally` de REQ-SAS-01.
- D-SAS-09: en estado no-en-biblioteca, el refresh conserva la etiqueta original del boton (`data-add-label` capturado al render) en lugar de hardcodear `"Anadir"`, para no pisar etiquetas contextualizadas.
- UI-SAS-01: el modal de detalle y la tarjeta de busqueda DEBEN reflejar el mismo estado (`"En biblioteca"` / `"Anadir"`) para el mismo item en el mismo tick.
- NFR-SAS-03: coste O(botones de la seccion) por invocacion; sin llamadas de red dentro del refresh.

Contrato TypeScript:

```ts
/**
 * Cada vista pasa SU root ya resuelto (els.root / sectionEl), que DEBE abarcar
 * la grilla de resultados y el modal de detalle. PROHIBIDO un querySelector
 * global dentro del refresh: el root lo resuelve la vista, no la funcion.
 */
function refreshCatalogAddButtons(root: HTMLElement): void {
  const buttons = root.querySelectorAll<HTMLButtonElement>("[data-add-button]");
  buttons.forEach((button) => {
    if (button.dataset.busy === "true") return;       // D-SAS-08: no liberar botones en busy concurrente
    const rawId = button.dataset.tmdbId ?? button.dataset.rawgId ?? button.dataset.itemId ?? "";
    const key = String(rawId);                       // misma normalizacion que REQ-SAS-02
    const inLibrary = isKeyInLibrary(key);           // lookup String-based
    button.disabled = false;
    button.textContent = inLibrary
      ? "En biblioteca"
      : (button.dataset.addLabel ?? "Anadir");        // D-SAS-09: etiqueta original del boton
    button.toggleAttribute("data-in-library", inLibrary);
  });
}

/** Al montar/abrir el modal de detalle, sincronizar su boton con la verdad en memoria */
function syncModalAddButtonOnOpen(modalRoot: HTMLElement): void {
  refreshCatalogAddButtons(modalRoot);
}
```

Clausula de sincronizacion al abrir el modal (respaldo de AC-SAS-03b): cuando la vista abre el modal de detalle (mount/show), DEBE invocar `syncModalAddButtonOnOpen(modalRoot)` antes del primer paint del modal, de modo que su boton `"Anadir"` / `"En biblioteca"` derive de la verdad en memoria (`isInLibraryInMemory`), no de un estado cacheado.

**AC-SAS-03a** — Given un item anadido con exito desde la tarjeta, When corre el `finally` -> `refreshCatalogAddButtons`, Then la tarjeta y el modal de detalle muestran ambos `"En biblioteca"` en el mismo tick.
**AC-SAS-03b** — Given el modal de detalle de un item ya en biblioteca, When la vista invoca `syncModalAddButtonOnOpen` en el mount/show del modal, Then su boton aparece como `"En biblioteca"` antes del primer paint (estado coherente con la grilla).
**AC-SAS-03e** — Given dos botones para el mismo item (tarjeta + modal) y una operacion de anadido en curso en la tarjeta (`data-busy="true"`), When corre `refreshCatalogAddButtons` por cualquier motivo, Then el boton en busy NO se libera ni cambia de texto; solo el `finally` de REQ-SAS-01 lo restaura.
**AC-SAS-03c** — Given un fallo de guardado, When corre el `finally`, Then el refresh NO marca el item como `"En biblioteca"` (la verdad en memoria no se modifico en el `catch`).
**AC-SAS-03d** — Given el modal de detalle abierto, When el refresh corre, Then el foco del usuario, el scroll y los listeners del modal permanecen intactos (no hay re-render del DOM del modal).

---

## 4. Resumen de criterios (trazabilidad)

| Spec ID | Titulo | Criterios BDD |
|---|---|---|
| REQ-SAS-01 | Busy release determinista (`try/catch/finally`) | AC-SAS-01a, AC-SAS-01b, AC-SAS-01c |
| REQ-SAS-02 | Claves `String(...)` + commit atomico en memoria | AC-SAS-02a, AC-SAS-02b, AC-SAS-02c, AC-SAS-02d |
| REQ-SAS-03 | Refresh sobre contenedor completo de seccion (D-SAS-06..09) | AC-SAS-03a, AC-SAS-03b, AC-SAS-03c, AC-SAS-03d, AC-SAS-03e |
| ALG-SAS-01 | Normalizacion de claves: `String(id)` en escritura y lectura (D-SAS-03, D-SAS-05) | AC-SAS-02a, AC-SAS-02c |
| ALG-SAS-02 | Orden de operaciones: `await` -> commit sincrono -> `finally` (D-SAS-04) | AC-SAS-02b, AC-SAS-03a |
| UI-SAS-01 | Paridad visual tarjeta/modal en el mismo tick | AC-SAS-03a, AC-SAS-03b |
| NFR-SAS-01 | Sin timers para desbloquear; liberacion en el propio `finally` | AC-SAS-01b |
| NFR-SAS-02 | Sin snapshot ni re-busqueda tras anadido | AC-SAS-02d |
| NFR-SAS-03 | Refresh local O(n) sin red | AC-SAS-03a |
