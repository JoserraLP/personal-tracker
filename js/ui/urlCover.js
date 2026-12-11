// =============================================================
// js/ui/urlCover.js — helpers compartidos de portada externa.
//
// Spec: REQ-CX04, ALG-CX03, D-CX03, Q-CX01
// (openspec/changes/catalog-ux-and-pending-filters/specs-delta.md)
//
// Módulo PURO: no toca el DOM, no hace fetch ni efectos colaterales.
// Se importa desde movies/series/games/books/vinyls/wishlist y es
// testeable en aislamiento (Q-CX01).
// =============================================================

/** Longitud máxima admitida para una URL de portada (ALG-CX03-R3). */
export const MAX_COVER_URL_LENGTH = 1000;

/** Base de imágenes de TMDB, usada como fallback (D-CX03). */
export const TMDB_IMAGE_BASE_URL = "https://image.tmdb.org/t/p";

/** Tamaño por defecto de la portada (coincide con POSTER_SIZE de las vistas). */
export const DEFAULT_COVER_SIZE = "w500";

/**
 * @typedef {object} CoverUrlValid
 * @property {true} ok
 * @property {URL} url URL absoluta ya parseada y normalizada.
 */

/**
 * @typedef {object} CoverUrlInvalid
 * @property {false} ok
 * @property {string} reason Motivo descriptivo del rechazo.
 */

/**
 * @typedef {CoverUrlValid | CoverUrlInvalid} CoverUrlValidation
 */

/**
 * Valida una URL externa de portada (ALG-CX03-R1..R4).
 *
 * Reglas:
 *  - R1: el valor debe ser parseable como URL absoluta (`new URL`).
 *  - R2: solo se admite `https:` (se rechazan `http:`, `javascript:`,
 *       `data:` y cualquier otro esquema; la comparación es
 *       case-insensitive porque el parser normaliza el esquema).
 *  - R3: la longitud del valor no puede superar 1000 caracteres.
 *  - R4: cuando el valor no es válido se devuelve un `reason`
 *       descriptivo y no debe persistirse ni previsualizarse.
 *
 * @param {unknown} value Valor de entrada (normalmente un string del form).
 * @returns {CoverUrlValidation} Resultado con `url` o con `reason`.
 */
export function validateCoverUrl(value) {
  if (typeof value !== "string") {
    return { ok: false, reason: "La URL de portada debe ser un texto." };
  }

  const trimmed = value.trim();

  if (trimmed === "") {
    return { ok: false, reason: "La URL de portada está vacía." };
  }

  // R3: el límite se mide sobre el valor recibido.
  if (value.length > MAX_COVER_URL_LENGTH) {
    return {
      ok: false,
      reason: `La URL de portada no puede superar ${MAX_COVER_URL_LENGTH} caracteres.`,
    };
  }

  // R1: URL absoluta parseable.
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason: "La URL de portada no es una URL absoluta válida.",
    };
  }

  // R2: únicamente https:.
  if (url.protocol.toLowerCase() !== "https:") {
    return {
      ok: false,
      reason: `La URL de portada debe usar el protocolo https: (se recibió ${url.protocol}).`,
    };
  }

  if (url.hostname === "") {
    return { ok: false, reason: "La URL de portada debe incluir un dominio." };
  }

  return { ok: true, url };
}

/**
 * Resuelve la URL definitiva de una portada (D-CX03).
 *
 * Prioriza el campo local `posterUrl`/`coverUrl` y, si no existe o no
 * es válido, hace fallback al `posterPath` de TMDB.
 *
 * El valor devuelto es una URL absoluta lista para usarse como `src`
 * (en el fallback se expande la ruta de TMDB con su base pública).
 *
 * @param {unknown} posterUrl Campo local de portada (`posterUrl`/`coverUrl`).
 * @param {unknown} posterPath Ruta de póster en TMDB (`posterPath`).
 * @param {{ size?: string, baseUrl?: string }} [options] Tamaño y base del fallback.
 * @returns {string|null} URL absoluta o `null` si no hay ninguna portada.
 */
export function resolveCoverUrl(posterUrl, posterPath, options = {}) {
  const { size = DEFAULT_COVER_SIZE, baseUrl = TMDB_IMAGE_BASE_URL } = options || {};
  const tmdbSize = typeof size === "string" && size.trim() !== "" ? size.trim() : DEFAULT_COVER_SIZE;
  const tmdbBase = typeof baseUrl === "string" && baseUrl.trim() !== "" ? baseUrl.trim() : TMDB_IMAGE_BASE_URL;

  // 1) Campo local: se respeta la validación de ALG-CX03.
  if (typeof posterUrl === "string" && posterUrl.trim() !== "") {
    const validation = validateCoverUrl(posterUrl);
    if (validation.ok) return validation.url.href;
  }

  // 2) Fallback: póster de TMDB.
  if (typeof posterPath === "string" && posterPath.trim() !== "") {
    const path = posterPath.trim();

    // Una ruta ya absoluta se valida igual que el campo local.
    if (path.includes("://")) {
      const validation = validateCoverUrl(path);
      return validation.ok ? validation.url.href : null;
    }

    const relative = path.startsWith("/") ? path : `/${path}`;
    return `${tmdbBase}/${tmdbSize}${relative}`;
  }

  return null;
}
