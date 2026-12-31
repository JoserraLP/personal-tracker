// =============================================================
// Estado y lógica pura de la sección Experiencias.
//
// Módulo ESM puro: no toca el DOM, no hace red y no importa Firebase
// ni nada de otras categorías. Es la capa que `experiencesRepository.js`,
// `experiencesView.js` y los tests comparten sin efectos secundarios.
//
//   - ALG-E01: `normalizeExperience` / `normalizeExperienceCategory`
//     completan los documentos (incluidos los legados con `done`/`date`/
//     `description`) para que filtros, orden, estadísticas y render nunca
//     vean `undefined` ni `NaN`. `computeDaysCount` cuenta días
//     inclusive y devuelve `null` si el fin es anterior al inicio.
//   - ALG-E05: `filterExperiences` y `sortExperiences` filtran y ordenan
//     en cliente (nulls al final, colación es-ES, `recent`/`desc` por
//     defecto).
//   - ALG-E06: `computeExperienceStats` resume viajes y conciertos con
//     eje único `status`.
//   - ALG-E08: `getVisitedCountryCodes` y `deriveCountrySummaries`
//     alimentan mapa, banderas y modal de país.
//   - ALG-E09: `computeRoulettePool` y `pickRandomExperience` (con
//     `random` inyectable) alimentan el Modo Ruleta.
//   - ALG-NORM-01 / REQ-MATCH-01: `normalizeName` y
//     `matchVinylsByArtistName` emparejan artista y vinilos en tiempo de
//     lectura sin persistir `artistId` ni migrar datos.
//   - D-E09: el dinero viaja como número en EUR; la vista lo formatea.
//   - DB-E03: los documentos con campos nulos o parciales se toleran en
//     lectura y nunca bloquean.
//
// La denominación visible es española (es-ES); los identificadores,
// campos y valores internos van en inglés (REQ-E12, AC-E18).
// =============================================================

import { WORLD_COUNTRY_COUNT } from "./worldCountriesData.js";

const DEFAULT_CATEGORY_ID = "cat_challenges_other";
const DEFAULT_MODAL_TYPE = "general";
const DEFAULT_STATUS = "wishlist";
const DEFAULT_CURRENCY = "EUR";
const DEFAULT_TICKET_STATUS = "pending_ticket";

const STATUS_VALUES = new Set(["wishlist", "done"]);
const MODAL_TYPE_VALUES = new Set(["travel", "concert", "general"]);
const TICKET_STATUS_VALUES = new Set([
  "pending_ticket",
  "ticket_bought",
  "attended",
]);

/** Claves de orden admitidas (REQ-E09, ALG-E05). */
const SORT_KEYS = new Set(["date", "rating", "cost", "recent"]);

/** Clave de orden por defecto (ALG-E05). */
const DEFAULT_SORT_KEY = "recent";

/** Sentido por defecto de cada clave (ALG-E05): `desc` en las 4. */
const DEFAULT_SORT_DIRECTIONS = Object.freeze({
  date: "desc",
  rating: "desc",
  cost: "desc",
  recent: "desc",
});

/** Formato obligatorio de los slugs de categoría (REQ-E01). */
const CATEGORY_SLUG_PATTERN = /^cat_[a-z0-9_]+$/;

const DAY_MILLIS = 86400000;

const titleCollator = new Intl.Collator("es-ES");

// -------------------------------------------------------------
// Helpers de normalización (ALG-E01, DB-E03)
// -------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Texto recortado o null (los vacíos no se guardan como cadena). */
function toTrimmedString(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Texto recortado o "" (campos obligatorios como `title`). */
function toTitle(value) {
  return typeof value === "string" ? value.trim() : "";
}

/** Número opcional (acepta coma decimal); lo no numérico es null. */
function toOptionalNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/** Número finito dentro de un rango inclusivo, o null. */
function toOptionalNumberInRange(value, min, max) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < min || parsed > max) return null;
  return parsed;
}

/** Importe opcional: número finito >= 0 o null (nunca NaN). */
function toOptionalNonNegativeNumber(value) {
  const parsed = toOptionalNumber(value);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

/** Booleano defensivo: solo se acepta un booleano real. */
function toBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/** Identificador como texto no vacío o "" (nunca undefined). */
function normalizeId(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/**
 * Texto comparable: NFD, sin marcas diacríticas, minúsculas es-ES y
 * espacios colapsados (ALG-E05).
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeText(value) {
  return toTitle(String(value ?? ""))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-ES")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Convierte timestamps de Firestore (`toMillis`/`toDate`), `Date`,
 * números o cadenas ISO a milisegundos ordenables. Lo no reconocido
 * se considera null.
 */
function toSortableMillis(value) {
  if (value === null || value === undefined) return null;

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string") {
    const millis = Date.parse(value);
    return Number.isFinite(millis) ? millis : null;
  }

  if (value instanceof Date) {
    const millis = value.getTime();
    return Number.isFinite(millis) ? millis : null;
  }

  if (isPlainObject(value)) {
    if (typeof value.toMillis === "function") {
      try {
        const millis = value.toMillis();
        return Number.isFinite(millis) ? millis : null;
      } catch {
        return null;
      }
    }
    if (typeof value.toDate === "function") {
      try {
        const millis = value.toDate().getTime();
        return Number.isFinite(millis) ? millis : null;
      } catch {
        return null;
      }
    }
    if (Number.isFinite(value.seconds)) {
      const fraction = Number.isFinite(value.nanoseconds)
        ? value.nanoseconds / 1e6
        : 0;
      return value.seconds * 1000 + fraction;
    }
  }

  return null;
}

/** Formatea milisegundos como fecha UTC `YYYY-MM-DD`. */
function millisToDateOnly(millis) {
  const date = new Date(millis);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Comprueba que año/mes/día formen una fecha de calendario válida. */
function isValidYmd(year, month, day) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1
  ) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Fecha normalizada `YYYY-MM-DD` o null (ALG-E01). Acepta cadenas ISO
 * (con o sin hora), `Date` y timestamps de Firestore.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function toDateOnly(value) {
  if (value === null || value === undefined) return null;

  if (typeof value === "string") {
    const text = value.trim();
    if (text === "") return null;

    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(text);
    if (match !== null) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (!isValidYmd(year, month, day)) return null;
      return `${match[1]}-${match[2]}-${match[3]}`;
    }

    const millis = Date.parse(text);
    return Number.isFinite(millis) ? millisToDateOnly(millis) : null;
  }

  const millis = toSortableMillis(value);
  return millis === null ? null : millisToDateOnly(millis);
}

/** Estado válido o derivado del legado `done` o `wishlist` (ALG-E01). */
function normalizeStatus(value, done) {
  if (typeof value === "string" && STATUS_VALUES.has(value.trim())) {
    return value.trim();
  }
  if (typeof done === "boolean") return done ? "done" : "wishlist";
  return DEFAULT_STATUS;
}

/** Tipo de modal válido o `general` (ALG-E01). */
function normalizeModalType(value) {
  if (typeof value !== "string") return DEFAULT_MODAL_TYPE;
  const key = value.trim();
  return MODAL_TYPE_VALUES.has(key) ? key : DEFAULT_MODAL_TYPE;
}

/** Estado de entrada válido o `pending_ticket` (ALG-E01). */
function normalizeTicketStatus(value) {
  if (typeof value !== "string") return DEFAULT_TICKET_STATUS;
  const key = value.trim();
  return TICKET_STATUS_VALUES.has(key) ? key : DEFAULT_TICKET_STATUS;
}

/** Código ISO-2 en mayúsculas o null (D-E04, ALG-E01). */
function normalizeCountryCode(value) {
  const text = toTrimmedString(value);
  if (text === null) return null;
  const upper = text.toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : null;
}

/** Importe redondeado a 2 decimales para evitar errores binarios. */
function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// -------------------------------------------------------------
// Subdocumentos: viajes y conciertos (contrato 4.1, ALG-E01)
// -------------------------------------------------------------

function normalizeTravelData(value) {
  if (!isPlainObject(value)) return null;

  return {
    ...value,
    city: toTitle(value.city),
    country: toTitle(value.country),
    countryCode: normalizeCountryCode(value.countryCode),
    lat: toOptionalNumberInRange(value.lat, -90, 90),
    lon: toOptionalNumberInRange(value.lon, -180, 180),
    transport: toTrimmedString(value.transport),
  };
}

function normalizeArtist(value) {
  const doc = isPlainObject(value) ? value : {};
  const name = toTitle(doc.name);
  const source =
    doc.source === "discogs" || doc.source === "manual"
      ? doc.source
      : "manual";

  return {
    ...doc,
    id: toTrimmedString(doc.id),
    name,
    source,
    imageUrl: toTrimmedString(doc.imageUrl),
  };
}

function normalizeConcertData(value) {
  if (!isPlainObject(value)) return null;

  const artists = Array.isArray(value.artists)
    ? value.artists
        .filter(isPlainObject)
        .map(normalizeArtist)
        .filter((artist) => artist.name !== "")
    : [];

  return {
    ...value,
    artists,
    venue: toTrimmedString(value.venue),
    city: toTrimmedString(value.city),
    tourName: toTrimmedString(value.tourName),
    ticketStatus: normalizeTicketStatus(value.ticketStatus),
    favoriteSong: toTrimmedString(value.favoriteSong),
    setlistUrl: toTrimmedString(value.setlistUrl),
  };
}

// -------------------------------------------------------------
// ALG-E01 — Normalización de documentos (contrato 4.1, DB-E03)
// -------------------------------------------------------------

/**
 * @typedef {Object} Experience
 * @property {string} id
 * @property {string} title
 * @property {string} categoryId
 * @property {"travel"|"concert"|"general"} modalType
 * @property {"wishlist"|"done"} status
 * @property {string|null} startDate
 * @property {string|null} endDate
 * @property {number|null} daysCount
 * @property {number|null} cost
 * @property {string} currency
 * @property {number|null} rating
 * @property {string|null} companions
 * @property {string|null} notes
 * @property {string|null} imageUrl
 * @property {boolean} isRepeatable
 * @property {Record<string, unknown>|null} travelData
 * @property {Record<string, unknown>|null} concertData
 * @property {unknown} createdAt
 * @property {unknown} updatedAt
 */

/**
 * Copia normalizada de un documento de `experiences` (ALG-E01, DB-E03).
 *
 * Completa los campos ausentes o inválidos con sus valores por
 * defecto para que filtros, orden, estadísticas y render nunca vean
 * `undefined` ni `NaN`. Tolera documentos legados con `done` (boolean),
 * `date` y `description`: deriva `status`, `startDate` y `notes` sin
 * borrar los campos originales (D-E11, AC-E19). `daysCount` siempre se
 * recalcula. **Solo lectura**: no escribe en Firestore.
 *
 * @param {unknown} raw
 * @returns {Experience}
 */
export function normalizeExperience(raw) {
  const doc = isPlainObject(raw) ? raw : {};

  const startDate =
    toDateOnly(doc.startDate) ?? toDateOnly(doc.date) ?? null;
  const endDate = toDateOnly(doc.endDate);
  const notes =
    toTrimmedString(doc.notes) ?? toTrimmedString(doc.description);

  return {
    ...doc,
    id: normalizeId(doc.id),
    title: toTitle(doc.title),
    categoryId: toTrimmedString(doc.categoryId) ?? DEFAULT_CATEGORY_ID,
    modalType: normalizeModalType(doc.modalType),
    status: normalizeStatus(doc.status, doc.done),
    startDate,
    endDate,
    daysCount: computeDaysCount(startDate, endDate),
    cost: toOptionalNonNegativeNumber(doc.cost),
    currency: toTrimmedString(doc.currency) ?? DEFAULT_CURRENCY,
    rating: toOptionalNumberInRange(doc.rating, 1, 10),
    companions: toTrimmedString(doc.companions),
    notes,
    imageUrl: toTrimmedString(doc.imageUrl),
    isRepeatable: toBoolean(doc.isRepeatable, false),
    travelData: normalizeTravelData(doc.travelData),
    concertData: normalizeConcertData(doc.concertData),
    createdAt: doc.createdAt ?? doc.updatedAt ?? null,
    updatedAt: doc.updatedAt ?? doc.createdAt ?? null,
  };
}

/**
 * @typedef {Object} ExperienceCategory
 * @property {string} id
 * @property {string} name
 * @property {"travel"|"concert"|"general"} modalType
 * @property {boolean} isSystem
 * @property {unknown} createdAt
 * @property {unknown} updatedAt
 */

/**
 * Copia normalizada de un documento de `experience_categories`
 * (ALG-E01, DB-E01). Nunca devuelve `undefined`: los textos ausentes
 * quedan como `""` y los booleanos como `false`.
 *
 * @param {unknown} raw
 * @returns {ExperienceCategory}
 */
export function normalizeExperienceCategory(raw) {
  const doc = isPlainObject(raw) ? raw : {};

  return {
    ...doc,
    id: normalizeId(doc.id),
    name: toTitle(doc.name),
    modalType: normalizeModalType(doc.modalType),
    isSystem: toBoolean(doc.isSystem, false),
    createdAt: doc.createdAt ?? doc.updatedAt ?? null,
    updatedAt: doc.updatedAt ?? doc.createdAt ?? null,
  };
}

/**
 * Cuenta de días inclusive entre dos fechas `YYYY-MM-DD` (ALG-E01).
 *
 * - Sin `startDate` válido ⇒ `null`.
 * - Con `startDate` y sin `endDate` ⇒ `1`.
 * - Con ambas y `endDate >= startDate` ⇒ `(end - start) / 86400000 + 1`
 *   (del 2026-03-10 al 2026-03-15 son 6 días).
 * - Con `endDate < startDate` (o un fin inválido) ⇒ `null`.
 *
 * @param {string|null|undefined} startDate
 * @param {string|null|undefined} endDate
 * @returns {number|null}
 */
export function computeDaysCount(startDate, endDate) {
  const start = toDateOnly(startDate);
  if (start === null) return null;

  const hasEnd = endDate !== null && endDate !== undefined && endDate !== "";
  if (!hasEnd) return 1;

  const end = toDateOnly(endDate);
  if (end === null) return null;

  const startMillis = Date.parse(`${start}T00:00:00Z`);
  const endMillis = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(startMillis) || !Number.isFinite(endMillis)) {
    return null;
  }
  if (endMillis < startMillis) return null;

  return Math.round((endMillis - startMillis) / DAY_MILLIS) + 1;
}

/**
 * Valida un slug de categoría con el formato obligatorio
 * `^cat_[a-z0-9_]+$` (REQ-E01, ALG-E04).
 *
 * @param {unknown} id
 * @returns {boolean}
 */
export function isValidCategorySlug(id) {
  return typeof id === "string" && CATEGORY_SLUG_PATTERN.test(id);
}

// -------------------------------------------------------------
// ALG-E05 — Filtros de cliente (REQ-E09)
// -------------------------------------------------------------

/**
 * @typedef {Object} ExperienceFilters
 * @property {string} [query]
 * @property {"all"|"wishlist"|"done"} [status]
 * @property {string} [categoryId]
 * @property {"all"|"pending_ticket"|"ticket_bought"|"attended"} [ticketStatus]
 */

/** Texto de búsqueda de una experiencia (ALG-E05, REQ-E09). */
function experienceSearchText(experience) {
  const parts = [normalizeText(experience.title)];

  if (experience.travelData !== null) {
    parts.push(normalizeText(experience.travelData.city));
    parts.push(normalizeText(experience.travelData.country));
  }

  if (experience.concertData !== null) {
    for (const artist of experience.concertData.artists) {
      parts.push(normalizeText(artist.name));
    }
    parts.push(normalizeText(experience.concertData.venue));
  }

  parts.push(normalizeText(experience.companions));
  parts.push(normalizeText(experience.notes));

  return parts.join(" ");
}

/**
 * Filtra la lista en cliente (ALG-E05, REQ-E09). Todos los criterios
 * se combinan con AND:
 *
 * - `status`: igualdad; «all»/"" no filtra.
 * - `categoryId`: igualdad; «all»/"" no filtra.
 * - `ticketStatus`: igualdad sobre `concertData.ticketStatus`; «all»/
 *   "" no filtra (las experiencias sin concierto no cumplen un filtro
 *   de entrada).
 * - `query`: búsqueda NFD sin tildes sobre título, ciudad y país del
 *   viaje, artistas y recinto del concierto, compañeros y notas.
 *
 * Colección vacía o no-array ⇒ `[]` (sin lanzar).
 *
 * @param {Experience[]} items
 * @param {ExperienceFilters} [filters]
 * @returns {Experience[]}
 */
export function filterExperiences(items, filters = {}) {
  const list = Array.isArray(items) ? items : [];
  const input = isPlainObject(filters) ? filters : {};

  const categoryFilter =
    typeof input.categoryId === "string" ? input.categoryId.trim() : "";
  const statusFilter =
    typeof input.status === "string" ? input.status.trim() : "";
  const ticketFilter =
    typeof input.ticketStatus === "string" ? input.ticketStatus.trim() : "";
  const query = normalizeText(input.query);

  const result = [];

  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const experience = normalizeExperience(raw);

    if (
      statusFilter !== "" &&
      statusFilter !== "all" &&
      experience.status !== statusFilter
    ) {
      continue;
    }

    if (
      categoryFilter !== "" &&
      categoryFilter !== "all" &&
      experience.categoryId !== categoryFilter
    ) {
      continue;
    }

    if (ticketFilter !== "" && ticketFilter !== "all") {
      if (
        experience.concertData === null ||
        experience.concertData.ticketStatus !== ticketFilter
      ) {
        continue;
      }
    }

    if (query !== "" && !experienceSearchText(experience).includes(query)) {
      continue;
    }

    result.push(experience);
  }

  return result;
}

// -------------------------------------------------------------
// ALG-E05 — Orden de cliente (REQ-E09)
// -------------------------------------------------------------

/** Título comparable o null (los vacíos van al final del orden). */
function titleOrNull(experience) {
  const title = toTitle(isPlainObject(experience) ? experience.title : "");
  return title === "" ? null : title;
}

/** Compara dos textos opcionales con colación es-ES y nulls al final. */
function compareNullableText(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return titleCollator.compare(a, b);
}

/** Compara títulos con colación es-ES; los vacíos quedan al final. */
function compareTitles(a, b) {
  return compareNullableText(titleOrNull(a), titleOrNull(b));
}

/** Valor primario de ordenación para una clave de ALG-E05. */
function sortableValue(experience, key) {
  if (key === "date") return toSortableMillis(experience.startDate);
  if (key === "rating") return toOptionalNumber(experience.rating);
  if (key === "cost") return toOptionalNumber(experience.cost);
  return toSortableMillis(experience.createdAt);
}

/**
 * Ordena una copia de la lista (ALG-E05, REQ-E09).
 *
 * - Claves `date`, `rating`, `cost` y `recent`, todas con sentido
 *   descendente por defecto; `recent` (`createdAt`) es la clave por
 *   defecto.
 * - Los valores ausentes o null quedan siempre al final, en ambos
 *   sentidos; ningún ítem desaparece.
 * - Desempate estable: título ascendente con `Intl.Collator("es-ES")`.
 *
 * Colección vacía o no-array ⇒ `[]`; no muta la lista recibida.
 *
 * @param {Experience[]} items
 * @param {"date"|"rating"|"cost"|"recent"} [key]
 * @param {"asc"|"desc"} [dir]
 * @returns {Experience[]}
 */
export function sortExperiences(items, key = DEFAULT_SORT_KEY, dir) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeExperience)
    : [];
  const sortKey = SORT_KEYS.has(key) ? key : DEFAULT_SORT_KEY;
  const direction =
    dir === "asc" || dir === "desc" ? dir : DEFAULT_SORT_DIRECTIONS[sortKey];

  return list.sort((a, b) => {
    const valueA = sortableValue(a, sortKey);
    const valueB = sortableValue(b, sortKey);

    // Nulls siempre al final, en ambos sentidos.
    if (valueA === null && valueB === null) return compareTitles(a, b);
    if (valueA === null) return 1;
    if (valueB === null) return -1;

    if (valueA === valueB) return compareTitles(a, b);

    const comparison = valueA < valueB ? -1 : 1;
    return direction === "asc" ? comparison : -comparison;
  });
}

// -------------------------------------------------------------
// ALG-E06 — Estadísticas (REQ-E07)
// -------------------------------------------------------------

/** Códigos de país visitados de una lista ya normalizada (ALG-E08). */
function visitedCountryCodesOf(experiences) {
  const codes = new Set();

  for (const experience of experiences) {
    if (experience.modalType !== "travel") continue;
    if (experience.status !== "done") continue;
    if (experience.travelData === null) continue;
    const code = experience.travelData.countryCode;
    if (code !== null) codes.add(code);
  }

  return [...codes].sort();
}

/**
 * Calcula el panel de estadísticas (ALG-E06, REQ-E07). Usa un único
 * eje `status` para todos los totales, sin dobles recuentos.
 *
 * **Viajes**: `done`/`pending` cuentan experiencias con
 * `modalType === "travel"`; los países visitados salen de los viajes
 * `done` con `countryCode`; el porcentaje mundial se redondea con
 * `WORLD_COUNTRY_COUNT`; las ciudades se deduplican sin tildes; los
 * días suman `daysCount` (null ⇒ 0); `topCountry` desempata con
 * colación es-ES.
 *
 * **Conciertos**: `attended`/`pending` cuentan experiencias con
 * `concertData` por `status`; los pendientes se desglosan de forma
 * exhaustiva por `ticketStatus`; `topArtist` cuenta solo conciertos
 * `done`; `ticketsCost` suma `cost` de todas las experiencias con
 * `concertData` (null ⇒ no suma).
 *
 * La lista vacía devuelve ceros (nunca `NaN`).
 *
 * @param {Experience[]} items
 * @returns {{
 *   travel: {
 *     done: number,
 *     pending: number,
 *     countriesVisited: number,
 *     worldPercent: number,
 *     distinctCities: number,
 *     totalDays: number,
 *     topCountry: { code: string, nameEs: string, count: number } | null
 *   },
 *   concerts: {
 *     attended: number,
 *     pending: number,
 *     pendingWithTicket: number,
 *     pendingWithoutTicket: number,
 *     topArtist: { name: string, count: number } | null,
 *     ticketsCost: number
 *   }
 * }}
 */
export function computeExperienceStats(items) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeExperience)
    : [];

  const visitedCodes = visitedCountryCodesOf(list);
  const visitedSet = new Set(visitedCodes);

  let travelDone = 0;
  let travelPending = 0;
  let totalDays = 0;
  const cities = new Set();
  const countryCounts = new Map();

  for (const experience of list) {
    if (experience.modalType !== "travel") continue;

    if (experience.status === "done") {
      travelDone += 1;
      if (experience.daysCount !== null) totalDays += experience.daysCount;

      if (experience.travelData !== null) {
        const cityKey = normalizeText(experience.travelData.city);
        if (cityKey !== "") cities.add(cityKey);

        const code = experience.travelData.countryCode;
        if (code !== null && visitedSet.has(code)) {
          const current = countryCounts.get(code);
          const nameEs =
            toTrimmedString(experience.travelData.country) ?? code;
          if (current === undefined) {
            countryCounts.set(code, { code, nameEs, count: 1 });
          } else {
            current.count += 1;
            if (current.nameEs === current.code && nameEs !== code) {
              current.nameEs = nameEs;
            }
          }
        }
      }
    } else if (experience.status === "wishlist") {
      travelPending += 1;
    }
  }

  let topCountry = null;
  for (const entry of countryCounts.values()) {
    if (topCountry === null) {
      topCountry = entry;
      continue;
    }
    if (entry.count > topCountry.count) {
      topCountry = entry;
    } else if (entry.count === topCountry.count) {
      const comparison = titleCollator.compare(entry.nameEs, topCountry.nameEs);
      if (comparison < 0) topCountry = entry;
    }
  }

  let attended = 0;
  let pending = 0;
  let pendingWithTicket = 0;
  let pendingWithoutTicket = 0;
  const artistCounts = new Map();
  let ticketsCost = 0;

  for (const experience of list) {
    if (experience.concertData === null) continue;

    if (experience.cost !== null) ticketsCost += experience.cost;

    if (experience.status === "done") {
      attended += 1;
      for (const artist of experience.concertData.artists) {
        const current = artistCounts.get(artist.name);
        if (current === undefined) {
          artistCounts.set(artist.name, { name: artist.name, count: 1 });
        } else {
          current.count += 1;
        }
      }
    } else if (experience.status === "wishlist") {
      pending += 1;
      if (experience.concertData.ticketStatus === "pending_ticket") {
        pendingWithoutTicket += 1;
      } else {
        pendingWithTicket += 1;
      }
    }
  }

  let topArtist = null;
  for (const entry of artistCounts.values()) {
    if (topArtist === null) {
      topArtist = entry;
      continue;
    }
    if (entry.count > topArtist.count) {
      topArtist = entry;
    } else if (entry.count === topArtist.count) {
      const comparison = titleCollator.compare(entry.name, topArtist.name);
      if (comparison < 0) topArtist = entry;
    }
  }

  const worldTotal =
    Number.isFinite(WORLD_COUNTRY_COUNT) && WORLD_COUNTRY_COUNT > 0
      ? WORLD_COUNTRY_COUNT
      : 0;
  const worldPercent =
    worldTotal > 0
      ? Math.round((visitedCodes.length / worldTotal) * 100)
      : 0;

  return {
    travel: {
      done: travelDone,
      pending: travelPending,
      countriesVisited: visitedCodes.length,
      worldPercent,
      distinctCities: cities.size,
      totalDays,
      topCountry,
    },
    concerts: {
      attended,
      pending,
      pendingWithTicket,
      pendingWithoutTicket,
      topArtist,
      ticketsCost: roundMoney(ticketsCost),
    },
  };
}

// -------------------------------------------------------------
// ALG-E08 — Mapa, banderas y resúmenes de país (REQ-E06)
// -------------------------------------------------------------

/**
 * Códigos ISO-2 de los países visitados (ALG-E08, REQ-E06).
 *
 * Solo viajes (`modalType === "travel"`) con `status === "done"` y
 * `travelData.countryCode` no nulo; deduplicados en mayúsculas y
 * devueltos como array ordenado.
 *
 * @param {Experience[]} items
 * @returns {string[]}
 */
export function getVisitedCountryCodes(items) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeExperience)
    : [];
  return visitedCountryCodesOf(list);
}

/** Bandera por defecto según D-E04 (sin depender del catálogo). */
function defaultFlagUrl(code) {
  return `https://flagcdn.com/w80/${code.toLowerCase()}.png`;
}

/**
 * Resúmenes agregados por país visitado (ALG-E08, REQ-E06).
 *
 * Para cada `countryCode` visitado agrega sus viajes `done`:
 * `tripCount`, ciudades distintas ordenadas con colación es-ES,
 * `totalDays`, `totalCost` (solo `cost` no nulo) y `experiences`
 * ordenadas por `startDate` descendente. Los países sin viajes no
 * generan entrada. El array resultante se ordena por nombre es-ES.
 *
 * @param {Experience[]} items
 * @param {Array<{ code: string, nameEs: string, flagUrl: string }>} countries
 * @returns {Array<{
 *   code: string,
 *   nameEs: string,
 *   flagUrl: string,
 *   tripCount: number,
 *   cities: string[],
 *   totalDays: number,
 *   totalCost: number,
 *   experiences: Experience[]
 * }>}
 */
export function deriveCountrySummaries(items, countries) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeExperience)
    : [];
  const countryList = Array.isArray(countries)
    ? countries.filter(isPlainObject)
    : [];

  const countryByCode = new Map();
  for (const country of countryList) {
    const code = normalizeCountryCode(country.code);
    if (code !== null && !countryByCode.has(code)) {
      countryByCode.set(code, country);
    }
  }

  const groups = new Map();
  for (const experience of list) {
    if (experience.modalType !== "travel") continue;
    if (experience.status !== "done") continue;
    if (experience.travelData === null) continue;

    const code = experience.travelData.countryCode;
    if (code === null) continue;

    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(experience);
  }

  const summaries = [];

  for (const [code, trips] of groups) {
    const ref = countryByCode.get(code);
    const firstTravelData = trips[0].travelData;
    const nameEs =
      toTrimmedString(isPlainObject(ref) ? ref.nameEs : null) ??
      toTrimmedString(firstTravelData ? firstTravelData.country : null) ??
      code;
    const flagUrl =
      toTrimmedString(isPlainObject(ref) ? ref.flagUrl : null) ??
      defaultFlagUrl(code);

    const cityMap = new Map();
    let totalDays = 0;
    let totalCost = 0;

    for (const trip of trips) {
      const travelData = trip.travelData;
      if (travelData.city !== "") {
        const key = normalizeText(travelData.city);
        if (key !== "" && !cityMap.has(key)) cityMap.set(key, travelData.city);
      }
      if (trip.daysCount !== null) totalDays += trip.daysCount;
      if (trip.cost !== null) totalCost += trip.cost;
    }

    const cities = [...cityMap.values()].sort((a, b) =>
      titleCollator.compare(a, b)
    );

    summaries.push({
      code,
      nameEs,
      flagUrl,
      tripCount: trips.length,
      cities,
      totalDays,
      totalCost: roundMoney(totalCost),
      experiences: sortExperiences(trips, "date", "desc"),
    });
  }

  summaries.sort((a, b) => {
    const comparison = titleCollator.compare(a.nameEs, b.nameEs);
    return comparison !== 0 ? comparison : titleCollator.compare(a.code, b.code);
  });

  return summaries;
}

// -------------------------------------------------------------
// ALG-E09 — Modo Ruleta (REQ-E08)
// -------------------------------------------------------------

/**
 * @typedef {Object} RouletteOptions
 * @property {string} [categoryId]
 * @property {number|null} [maxBudget]
 */

/**
 * Pool de pendientes elegibles para la ruleta (ALG-E09, REQ-E08).
 *
 * Parte de `status === "wishlist"`, aplica el filtro de categoría
 * («all»/"" = todas) y, si hay presupuesto válido, exige
 * `cost != null && cost <= maxBudget` (los `cost: null` quedan fuera
 * solo cuando hay límite).
 *
 * @param {Experience[]} items
 * @param {RouletteOptions} [opts]
 * @returns {Experience[]}
 */
export function computeRoulettePool(items, opts = {}) {
  const list = Array.isArray(items)
    ? items.filter(isPlainObject).map(normalizeExperience)
    : [];
  const options = isPlainObject(opts) ? opts : {};

  const categoryFilter =
    typeof options.categoryId === "string" ? options.categoryId.trim() : "";
  const maxBudget = toOptionalNonNegativeNumber(options.maxBudget);

  const pool = [];

  for (const experience of list) {
    if (experience.status !== "wishlist") continue;

    if (
      categoryFilter !== "" &&
      categoryFilter !== "all" &&
      experience.categoryId !== categoryFilter
    ) {
      continue;
    }

    if (maxBudget !== null) {
      if (experience.cost === null || experience.cost > maxBudget) continue;
    }

    pool.push(experience);
  }

  return pool;
}

/**
 * Elige una experiencia al azar del pool (ALG-E09, REQ-E08).
 *
 * Usa `Math.floor(random() * pool.length)` con `random` inyectable
 * (por defecto `Math.random`) para que los tests no dependan del azar.
 * El índice se acota a `[0, pool.length - 1]`. Pool vacío o no-array
 * ⇒ `null`. No normaliza ni copia: devuelve la referencia del pool.
 *
 * @param {Experience[]} pool
 * @param {() => number} [random]
 * @returns {Experience|null}
 */
export function pickRandomExperience(pool, random = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) return null;

  const randomFn = typeof random === "function" ? random : Math.random;
  const raw = randomFn();
  const value = Number.isFinite(raw) ? raw : 0;
  const index = Math.min(
    Math.max(Math.floor(value * pool.length), 0),
    pool.length - 1
  );

  return pool[index];
}

// -------------------------------------------------------------
// ALG-NORM-01 / REQ-MATCH-01 — Emparejamiento por nombre
// -------------------------------------------------------------

/**
 * Normaliza un nombre de artista para compararlo (ALG-NORM-01).
 *
 * 1) `trim`; 2) NFD y se quitan diacríticos (`/\p{Diacritic}/gu`);
 * 3) `toLowerCase`; 4) se colapsan las secuencias de espacios internos
 * a un solo espacio y se recorta el final. Los símbolos no se tocan:
 * `"AC/DC"` ⇒ `"ac/dc"`; `"Man eskin"` ⇒ `"man eskin"`.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeName(raw) {
  const text = typeof raw === "string" ? raw : "";
  return text
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Empareja vinilos con un artista por nombre normalizado (REQ-MATCH-01).
 *
 * Comparación pura en tiempo de lectura: `normalizeName(vinyl.artist)`
 * frente a `normalizeName(artist.name)`. **No** escribe `artistId` en
 * vinilos ni migra datos (AC-MATCH-01-d). Los vinilos sin campo
 * `artist` o con `artist` vacío se omiten sin lanzar
 * (AC-MATCH-01-c).
 *
 * `relatedExperiences` son las experiencias cuyo campo `vinylId`
 * (vínculo obligatorio Experience<->Vinyl) referencia alguno de los
 * vinilos emparejados.
 *
 * @param {{ name?: string }} artist
 * @param {Array<Record<string, unknown>>} vinyls
 * @param {Array<Record<string, unknown>>} experiences
 * @returns {{
 *   artist: { name?: string },
 *   vinyls: Array<Record<string, unknown>>,
 *   relatedExperiences: Array<Record<string, unknown>>
 * }}
 */
export function matchVinylsByArtistName(artist, vinyls, experiences) {
  const target = normalizeName(isPlainObject(artist) ? artist.name : "");
  const vinylList = Array.isArray(vinyls) ? vinyls : [];
  const experienceList = Array.isArray(experiences) ? experiences : [];

  const matched = [];
  const matchedIds = new Set();

  if (target !== "") {
    for (const vinyl of vinylList) {
      if (!isPlainObject(vinyl)) continue;
      const vinylArtist = normalizeName(vinyl.artist);
      if (vinylArtist === "" || vinylArtist !== target) continue;
      matched.push(vinyl);
      const id = normalizeId(vinyl.id);
      if (id !== "") matchedIds.add(id);
    }
  }

  const relatedExperiences = [];
  if (matchedIds.size > 0) {
    for (const experience of experienceList) {
      if (!isPlainObject(experience)) continue;
      const vinylId = normalizeId(experience.vinylId);
      if (vinylId !== "" && matchedIds.has(vinylId)) {
        relatedExperiences.push(experience);
      }
    }
  }

  return {
    artist,
    vinyls: matched,
    relatedExperiences,
  };
}
