// =============================================================
// MP-T04 — pure viewport maths of `js/experiences/mapViewport.js`
// (AC-E20, AC-E21, AC-E22, AC-E25; ALG-E11).
//
// The module is plain ESM with no DOM access, so the tests import it
// for real and exercise only its maths: anchored zoom, wheel-step
// scaling, the scale/translation clamps, the drag threshold constant,
// the button maths (×1.2 / ÷1.2 around the container centre and the
// reset) and the pinch ratio around the midpoint of two pointers.
//
// No FakeElement harness is needed here, so waiver Q-E06 does not
// apply to this file. The manual wiring of real two-pointer hardware
// events is out of scope for automation (AC-E25 waiver: the pinch is
// covered by the pure maths below, not by synthetic hardware events).
//
// Code and identifiers are English; UTF-8 without BOM; no application
// file is modified.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  MAP_DRAG_THRESHOLD_PX,
  MAP_WHEEL_FACTOR,
  MAP_ZOOM_MAX,
  MAP_ZOOM_MIN,
  clampMapScale,
  clampMapTranslation,
  initialMapTransform,
  panBy,
  zoomAtPoint,
} from "../../js/experiences/mapViewport.js";

/** Viewport == intrinsic map ⇒ the `w2 >= vw` regime (tx ∈ [vw−w2, 0]). */
const VW = 1000;
const VH = 500;
const MW = 1000;
const MH = 500;

/** Map point (1-D) that sits under `origin` for a given transform. */
function pointUnder(t, origin, axis = "x") {
  const offset = axis === "y" ? t.ty : t.tx;
  return (origin - offset) / t.scale;
}

/* ------------------------------------------------------------------ */
/* Declared constants                                                  */
/* ------------------------------------------------------------------ */

test("AC-E20/AC-E21/AC-E22 · declared constants: zoom [1,8], wheel ×1.2, drag threshold 5 px", () => {
  assert.equal(MAP_ZOOM_MIN, 1, "escala mínima");
  assert.equal(MAP_ZOOM_MAX, 8, "escala máxima");
  assert.equal(MAP_WHEEL_FACTOR, 1.2, "factor por muesca (AC-E22)");
  assert.equal(MAP_DRAG_THRESHOLD_PX, 5, "umbral de arrastre (AC-E21)");
});

/* ------------------------------------------------------------------ */
/* AC-E20 — anchored zoom, scaling and clamps                          */
/* ------------------------------------------------------------------ */

test("AC-E20 · zoomAtPoint keeps the anchored point fixed (tx′ = origin − (origin − tx)·ratio)", () => {
  const before = initialMapTransform();
  const originX = 300;
  const originY = 200;
  const ratio = MAP_WHEEL_FACTOR; // base scale 1 ⇒ ratio == factor

  const after = zoomAtPoint(before, originX, originY, MAP_WHEEL_FACTOR, VW, VH, MW, MH);

  // The translation follows the anchor formula exactly (no clamp bites:
  // tx′ = −60 ∈ [VW − MW·1.2, 0] = [−200, 0]).
  assert.equal(after.scale, MAP_WHEEL_FACTOR, "una muesca = ×1.2");
  assert.equal(after.tx, originX - (originX - before.tx) * ratio, "fórmula del ancla en X");
  assert.equal(after.ty, originY - (originY - before.ty) * ratio, "fórmula del ancla en Y");
  assert.equal(after.tx, -60);
  assert.equal(after.ty, -40);

  // The map point under the origin stays at the same screen position.
  assert.ok(
    Math.abs(pointUnder(after, originX) - pointUnder(before, originX)) < 1e-9,
    "el punto anclado no se mueve en X"
  );
  assert.ok(
    Math.abs(pointUnder(after, originY, "y") - pointUnder(before, originY, "y")) <
      1e-9,
    "el punto anclado no se mueve en Y"
  );
});

test("AC-E20 · one notch scales ×1.2 up and ÷1.2 down (round trip returns to scale 1)", () => {
  const center = { x: VW / 2, y: VH / 2 };

  const up = zoomAtPoint(initialMapTransform(), center.x, center.y, MAP_WHEEL_FACTOR, VW, VH, MW, MH);
  assert.equal(up.scale, MAP_WHEEL_FACTOR, "sube a 1.2");
  assert.equal(up.tx, -100, "ancla en el centro: 500 − 500·1.2");
  assert.equal(up.ty, -50);

  const down = zoomAtPoint(up, center.x, center.y, 1 / MAP_WHEEL_FACTOR, VW, VH, MW, MH);
  // IEEE-754 can leave a final bit on 1.2 × (1/1.2); the assertion
  // allows it, the clamp still guarantees the [1, 8] range.
  assert.ok(Math.abs(down.scale - MAP_ZOOM_MIN) < 1e-9, "vuelve a la escala mínima");
  assert.ok(Math.abs(down.tx) < 1e-9 && Math.abs(down.ty) < 1e-9, "vuelve a la posición inicial");
});

test("AC-E20 · the scale stays clamped to [1,8] no matter how many notches", () => {
  const center = { x: VW / 2, y: VH / 2 };

  let zoomedIn = initialMapTransform();
  for (let notch = 0; notch < 60; notch += 1) {
    zoomedIn = zoomAtPoint(zoomedIn, center.x, center.y, MAP_WHEEL_FACTOR, VW, VH, MW, MH);
  }
  assert.equal(zoomedIn.scale, MAP_ZOOM_MAX, "60 muescas hacia arriba tocan el techo 8");
  assert.ok(zoomedIn.tx >= VW - MW * MAP_ZOOM_MAX && zoomedIn.tx <= 0, "tx dentro de [vw−w2, 0]");
  assert.ok(zoomedIn.ty >= VH - MH * MAP_ZOOM_MAX && zoomedIn.ty <= 0, "ty dentro de [vh−h2, 0]");

  let zoomedOut = { scale: MAP_ZOOM_MAX, tx: -500, ty: -250 };
  for (let notch = 0; notch < 60; notch += 1) {
    zoomedOut = zoomAtPoint(zoomedOut, center.x, center.y, 1 / MAP_WHEEL_FACTOR, VW, VH, MW, MH);
  }
  assert.equal(zoomedOut.scale, MAP_ZOOM_MIN, "60 muescas hacia abajo tocan el suelo 1");
});

test("AC-E20 · clampMapScale: non-finite or non-number scale falls back to 1", () => {
  assert.equal(clampMapScale(NaN), MAP_ZOOM_MIN, "NaN ⇒ mínimo");
  assert.equal(clampMapScale(Infinity), MAP_ZOOM_MIN, "Infinity ⇒ mínimo");
  assert.equal(clampMapScale(-Infinity), MAP_ZOOM_MIN);
  assert.equal(clampMapScale("2"), MAP_ZOOM_MIN, "no numérico ⇒ mínimo");
  assert.equal(clampMapScale(null), MAP_ZOOM_MIN);
  assert.equal(clampMapScale(undefined), MAP_ZOOM_MIN);
  assert.equal(clampMapScale(0.5), MAP_ZOOM_MIN, "por debajo del rango");
  assert.equal(clampMapScale(99), MAP_ZOOM_MAX, "por encima del rango");
  assert.equal(clampMapScale(4), 4, "dentro del rango se respeta");
});

test("AC-E20 · clampMapTranslation keeps the scaled map inside (regime w2 >= vw)", () => {
  // scale 2 ⇒ scaled 2000×1000 > viewport 1000×500 ⇒ tx ∈ [−1000, 0], ty ∈ [−500, 0].
  const over = clampMapTranslation({ scale: 2, tx: 500, ty: -999 }, VW, VH, MW, MH);
  assert.equal(over.tx, 0, "por la derecha se detiene en 0");
  assert.equal(over.ty, -500, "por arriba se detiene en vw−w2");
  assert.equal(over.scale, 2, "la escala no cambia");

  const under = clampMapTranslation({ scale: 2, tx: -9999, ty: -10 }, VW, VH, MW, MH);
  assert.equal(under.tx, -1000, "por la izquierda se detiene en viewport−escalado");
  assert.equal(under.ty, -10, "dentro del rango se respeta");
});

test("AC-E20 · clampMapTranslation keeps the scaled map inside (regime w2 < vw)", () => {
  // Viewport 2000×800 > scaled 1000×500 ⇒ tx ∈ [0, 1000], ty ∈ [0, 300].
  const vw = 2000;
  const vh = 800;
  const small = clampMapTranslation({ scale: 1, tx: -50, ty: 9999 }, vw, vh, MW, MH);
  assert.equal(small.tx, 0, "no puede salir por la izquierda");
  assert.equal(small.ty, 300, "no puede salir por abajo");

  const far = clampMapTranslation({ scale: 1, tx: 5000, ty: -80 }, vw, vh, MW, MH);
  assert.equal(far.tx, 1000, "no puede salir por la derecha");
  assert.equal(far.ty, 0, "no puede salir por arriba");
});

test("AC-E20 · initialMapTransform satisfies its own clamp in every regime", () => {
  const neutral = initialMapTransform();
  assert.deepEqual(neutral, { scale: 1, tx: 0, ty: 0 }, "transformación neutra");

  // w2 == vw (borde), w2 < vw and w2 > vw: the neutral transform is
  // already inside the allowed range, so the clamp returns it as is.
  const regimes = [
    [1000, 500, 1000, 500],
    [2000, 800, 1000, 500],
    [500, 300, 1000, 500],
  ];
  for (const [vw, vh, mw, mh] of regimes) {
    assert.deepEqual(
      clampMapTranslation(neutral, vw, vh, mw, mh),
      { scale: 1, tx: 0, ty: 0 },
      `satisfacción de la autoclausa (${vw}×${vh} / ${mw}×${mh})`
    );
  }
});

test("AC-E20 · panBy moves the map and clamps at the container edges", () => {
  // w2 < vw regime: the translation range is [0, viewport − scaled].
  const vw = 2000;
  const vh = 800;

  const moved = panBy(initialMapTransform(), 30, 20, vw, vh, MW, MH);
  assert.deepEqual(moved, { scale: 1, tx: 30, ty: 20 }, "pan libre dentro del rango");

  const edge = panBy(moved, 5000, 5000, vw, vh, MW, MH);
  assert.equal(edge.tx, vw - MW, "borde derecho");
  assert.equal(edge.ty, vh - MH, "borde inferior");

  const back = panBy(moved, -5000, -5000, vw, vh, MW, MH);
  assert.equal(back.tx, 0, "borde izquierdo");
  assert.equal(back.ty, 0, "borde superior");
});

/* ------------------------------------------------------------------ */
/* AC-E21 — drag threshold semantics                                   */
/* ------------------------------------------------------------------ */

test("AC-E21 · MAP_DRAG_THRESHOLD_PX === 5 and 5 px is already a pan (boundary inclusive)", () => {
  assert.equal(MAP_DRAG_THRESHOLD_PX, 5, "el umbral declarado es 5 px");

  // The view compares `Math.hypot(totalDx, totalDy) >=
  // MAP_DRAG_THRESHOLD_PX`, so the boundary is inclusive: a movement of
  // exactly 5 px starts the pan and a smaller one does not. The pointer
  // flow that applies this constant (suppress the click after a pan,
  // clean state on pointercancel) is exercised at view level in
  // `experiencesView.test.mjs` (waiver Q-E06 for the harness gaps).
  assert.ok(Math.hypot(5, 0) >= MAP_DRAG_THRESHOLD_PX, "exactamente 5 px ⇒ pan");
  assert.ok(Math.hypot(3, 4) >= MAP_DRAG_THRESHOLD_PX, "triángulo 3-4-5 ⇒ pan");
  assert.ok(Math.hypot(4.99, 0) < MAP_DRAG_THRESHOLD_PX, "4.99 px ⇒ aún no");
  assert.ok(
    Math.hypot(3, 3) < MAP_DRAG_THRESHOLD_PX,
    "diagonal de 3-3 (hypot ≈ 4.24) ⇒ aún no"
  );
});

/* ------------------------------------------------------------------ */
/* AC-E22 — button maths                                               */
/* ------------------------------------------------------------------ */

test("AC-E22 · ×1.2 / ÷1.2 anchored at the container centre and reset ⇒ {scale:1, tx:0, ty:0}", () => {
  const centerX = VW / 2;
  const centerY = VH / 2;

  const zoomIn = zoomAtPoint(
    initialMapTransform(),
    centerX,
    centerY,
    MAP_WHEEL_FACTOR,
    VW,
    VH,
    MW,
    MH
  );
  assert.equal(zoomIn.scale, MAP_WHEEL_FACTOR, "«Acercar» = ×1.2");
  assert.equal(zoomIn.tx, -100, "ancla en el centro en X");
  assert.equal(zoomIn.ty, -50, "ancla en el centro en Y");
  assert.ok(
    Math.abs(pointUnder(zoomIn, centerX) - centerX) < 1e-9 &&
      Math.abs(pointUnder(zoomIn, centerY, "y") - centerY) < 1e-9,
    "el centro del contenedor queda fijo en pantalla"
  );

  const zoomOut = zoomAtPoint(zoomIn, centerX, centerY, 1 / MAP_WHEEL_FACTOR, VW, VH, MW, MH);
  assert.ok(Math.abs(zoomOut.scale - MAP_ZOOM_MIN) < 1e-9, "«Alejar» = ÷1.2 de vuelta a 1");
  assert.ok(Math.abs(zoomOut.tx) < 1e-9 && Math.abs(zoomOut.ty) < 1e-9, "vuelve al origen");

  // «Restablecer vista» assigns the neutral transform directly.
  const reset = initialMapTransform();
  assert.deepEqual(reset, { scale: 1, tx: 0, ty: 0 }, "el restablecer devuelve exactamente el neutro");
  assert.deepEqual(
    clampMapTranslation(reset, VW, VH, MW, MH),
    reset,
    "y ese neutro satisface la clusa de traducción"
  );
});

/* ------------------------------------------------------------------ */
/* AC-E25 — pinch maths (ratio of distances at the midpoint)           */
/* ------------------------------------------------------------------ */

test("AC-E25 · pinch ratio is anchored at the pointer midpoint and clamped to [1,8]", () => {
  // Two pointers 100 px apart with midpoint (150, 100); the fingers
  // spread to 150 px ⇒ ratio 1.5 applied around the midpoint.
  const ax = 100;
  const ay = 100;
  const bx = 200;
  const by = 100;
  const previousDistance = Math.hypot(bx - ax, by - ay);
  const distance = 150;
  const ratio = distance / previousDistance;
  const midX = (ax + bx) / 2;
  const midY = (ay + by) / 2;

  const pinched = zoomAtPoint(initialMapTransform(), midX, midY, ratio, VW, VH, MW, MH);
  assert.equal(pinched.scale, 1.5, "la razón de distancias manda la escala");
  assert.ok(
    Math.abs(pointUnder(pinched, midX) - midX) < 1e-9 &&
      Math.abs(pointUnder(pinched, midY, "y") - midY) < 1e-9,
    "el punto medio queda fijo en pantalla"
  );
  assert.equal(pinched.tx, -75, "tx = 150 − 150·1.5");
  assert.equal(pinched.ty, -50, "ty = 100 − 100·1.5");

  // A huge spread clamps at the maximum zoom, still inside the container.
  const spread = zoomAtPoint(initialMapTransform(), midX, midY, 100, VW, VH, MW, MH);
  assert.equal(spread.scale, MAP_ZOOM_MAX, "tope superior 8");
  assert.ok(spread.tx >= VW - MW * MAP_ZOOM_MAX && spread.tx <= 0, "tx clampado");
  assert.ok(spread.ty >= VH - MH * MAP_ZOOM_MAX && spread.ty <= 0, "ty clampado");

  // Pinching closed clamps at the minimum zoom (w2 < vw regime so the
  // translation range is [0, viewport − scaled]).
  const closed = zoomAtPoint(
    { scale: 2, tx: -100, ty: -50 },
    midX,
    midY,
    0.1,
    2000,
    800,
    MW,
    MH
  );
  assert.equal(closed.scale, MAP_ZOOM_MIN, "tope inferior 1");
});
