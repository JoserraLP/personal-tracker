// =============================================================
// Pure viewport math for the Experiences world map.
//
// Plain ESM module: no DOM access, no network calls and no imports.
// It only computes the `{ scale, tx, ty }` transform used to pan and
// zoom the map inside its container, so the logic can be unit tested
// without a browser.
//
// Identifiers and comments are written in English; only user facing
// strings (none in this module) would use es-ES.
// =============================================================

/**
 * @typedef {Object} MapTransform
 * @property {number} scale Zoom factor applied to the map content.
 * @property {number} tx Horizontal translation in pixels.
 * @property {number} ty Vertical translation in pixels.
 */

/** Minimum allowed zoom level. */
export const MAP_ZOOM_MIN = 1;

/** Maximum allowed zoom level. */
export const MAP_ZOOM_MAX = 8;

/** Minimum pointer movement (px) that starts a drag gesture. */
export const MAP_DRAG_THRESHOLD_PX = 5;

/** Multiplier applied on every wheel zoom step. */
export const MAP_WHEEL_FACTOR = 1.2;

/**
 * Returns the neutral transform (no zoom, no translation).
 * @returns {MapTransform}
 */
export function initialMapTransform() {
  return { scale: 1, tx: 0, ty: 0 };
}

/**
 * Clamps a zoom level into the allowed range.
 * Non finite input falls back to the minimum zoom.
 * @param {number} scale
 * @returns {number}
 */
export function clampMapScale(scale) {
  if (typeof scale !== "number" || !Number.isFinite(scale)) {
    return MAP_ZOOM_MIN;
  }
  return Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, scale));
}

/**
 * Clamps the translation so the map never leaves its container.
 * When the scaled map is bigger than the viewport the translation is
 * limited to `[viewport - scaled, 0]`; when it is smaller the map is
 * kept inside the container, i.e. `[0, viewport - scaled]`.
 * Returns the transform untouched when the given sizes are not usable.
 * @param {MapTransform} t
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} mapW
 * @param {number} mapH
 * @returns {MapTransform}
 */
export function clampMapTranslation(t, viewportW, viewportH, mapW, mapH) {
  const sizes = [viewportW, viewportH, mapW, mapH];
  const sizesValid = sizes.every(
    (value) => typeof value === "number" && Number.isFinite(value) && value > 0
  );
  if (!sizesValid) {
    return t;
  }

  const scale = typeof t.scale === "number" && Number.isFinite(t.scale) ? t.scale : null;
  if (scale === null) {
    return t;
  }
  const scaledW = mapW * scale;
  const scaledH = mapH * scale;
  if (!Number.isFinite(scaledW) || !Number.isFinite(scaledH)) {
    return t;
  }

  const tx = clampAxis(t.tx, viewportW, scaledW);
  const ty = clampAxis(t.ty, viewportH, scaledH);

  return { scale: t.scale, tx, ty };
}

/**
 * Zooms the map keeping the given screen point anchored.
 * @param {MapTransform} t
 * @param {number} originX Screen X of the zoom origin.
 * @param {number} originY Screen Y of the zoom origin.
 * @param {number} factor Zoom multiplier (> 1 zooms in, < 1 zooms out).
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} mapW
 * @param {number} mapH
 * @returns {MapTransform}
 */
export function zoomAtPoint(
  t,
  originX,
  originY,
  factor,
  viewportW,
  viewportH,
  mapW,
  mapH
) {
  const baseScale =
    typeof t.scale === "number" && Number.isFinite(t.scale) && t.scale > 0 ? t.scale : 1;
  const zoomFactor = typeof factor === "number" && Number.isFinite(factor) ? factor : 1;
  const originXSafe = typeof originX === "number" && Number.isFinite(originX) ? originX : 0;
  const originYSafe = typeof originY === "number" && Number.isFinite(originY) ? originY : 0;
  const tx = typeof t.tx === "number" && Number.isFinite(t.tx) ? t.tx : 0;
  const ty = typeof t.ty === "number" && Number.isFinite(t.ty) ? t.ty : 0;

  const scale = clampMapScale(baseScale * zoomFactor);
  const ratio = scale / baseScale;
  const nextTx = originXSafe - (originXSafe - tx) * ratio;
  const nextTy = originYSafe - (originYSafe - ty) * ratio;

  return clampMapTranslation(
    { scale, tx: nextTx, ty: nextTy },
    viewportW,
    viewportH,
    mapW,
    mapH
  );
}

/**
 * Pans the map by the given pixel delta.
 * @param {MapTransform} t
 * @param {number} dx Horizontal delta in pixels.
 * @param {number} dy Vertical delta in pixels.
 * @param {number} viewportW
 * @param {number} viewportH
 * @param {number} mapW
 * @param {number} mapH
 * @returns {MapTransform}
 */
export function panBy(t, dx, dy, viewportW, viewportH, mapW, mapH) {
  const scale = typeof t.scale === "number" && Number.isFinite(t.scale) ? t.scale : 1;
  const deltaX = typeof dx === "number" && Number.isFinite(dx) ? dx : 0;
  const deltaY = typeof dy === "number" && Number.isFinite(dy) ? dy : 0;
  const tx = typeof t.tx === "number" && Number.isFinite(t.tx) ? t.tx : 0;
  const ty = typeof t.ty === "number" && Number.isFinite(t.ty) ? t.ty : 0;

  return clampMapTranslation(
    { scale, tx: tx + deltaX, ty: ty + deltaY },
    viewportW,
    viewportH,
    mapW,
    mapH
  );
}

/**
 * Clamps a single translation axis.
 * A non finite value is treated as `0` (the neutral translation), so
 * no `NaN` ever reaches the transform (ALG-E11).
 * @param {number} value
 * @param {number} viewport
 * @param {number} scaledSize
 * @returns {number}
 */
function clampAxis(value, viewport, scaledSize) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  if (scaledSize >= viewport) {
    return Math.min(0, Math.max(viewport - scaledSize, value));
  }
  return Math.min(viewport - scaledSize, Math.max(0, value));
}
