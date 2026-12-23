/**
 * Shape drawing dispatcher — consumes a `ShapeSpec` and emits Skia draw
 * calls on a canvas. All shapes draw relative to (x + ox, y + oy), rotated
 * by (rot + spec.rot).
 *
 * The dispatcher is allocation-free per call except where Skia itself
 * allocates: the path objects, and whatever `XYWHRect` returns for a rect or
 * an arc's oval. Glow ring is emitted before the shape body so it renders
 * behind the geometry.
 */

import { argbToFloat4Into } from '@flare-engine/math';
import type { ShapeAtlasCanvas, ShapeAtlasPaint, ShapeDrawSkia } from './atlas.js';
import { singleShapeRadius } from './bounds.js';
import type {
  AnnulusSpec,
  ArcSpec,
  GradientRectSpec,
  NgonSpec,
  PathSpec,
  PolylineSpec,
  ShapeSpec,
  ShipSpec,
  SquareSpec,
  StarSpec,
  TrapezoidSpec,
  TriangleSpec,
} from './types.js';

// ---- Glow recipes -----------------------------------------------------------

/** ARGB for safe #6FA66B at α ≈ 0.25 (0x40 / 255). */
export function friendlyGlowArgb(): number {
  return ((0x40 << 24) | 0x6fa66b) >>> 0;
}

/** ARGB for hazardOrange #E84B2A at α ≈ 0.6 (0x99 / 255). */
export function hazardGlowArgb(): number {
  // `|` yields a signed int32 and alpha 0x99 sets its top bit; `>>> 0` makes it 0x99e84b2a.
  return ((0x99 << 24) | 0xe84b2a) >>> 0;
}

export function applyFriendlyGlow(
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  cx: number,
  cy: number,
  r: number,
): void {
  applyStroke(paint, friendlyGlowArgb(), 3);
  canvas.drawCircle(cx, cy, r + 4, paint);
}

export function applyHazardGlow(
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  cx: number,
  cy: number,
  r: number,
): void {
  const argb = hazardGlowArgb();
  applyStroke(paint, argb, 0.5);
  canvas.drawCircle(cx, cy, r + 1, paint);
  canvas.drawCircle(cx, cy, r + 2, paint);
}

/**
 * One stroked ring of `width` px in `color` (ARGB) whose inner edge sits
 * 2.5 px outside `r` — the gap `applyFriendlyGlow` uses, so `width: 3` with
 * `friendlyGlowArgb()` paints exactly the friendly ring. A non-finite or
 * negative `width` paints nothing.
 */
export function applyGlow(
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  cx: number,
  cy: number,
  r: number,
  color: number,
  width: number,
): void {
  if (!Number.isFinite(width) || width < 0) return;
  applyStroke(paint, color, width);
  canvas.drawCircle(cx, cy, r + (2.5 + width / 2), paint);
}

// ---- Color plumbing ---------------------------------------------------------

const COLOR = new Float32Array(4);

/** Same as `argbToFloat4Into` from `@flare-engine/math`, kept as the shapes entry point. */
export function argbTo(out: Float32Array, argb: number): void {
  argbToFloat4Into(out, argb);
}

function applyFill(paint: ShapeAtlasPaint, argb: number): void {
  argbToFloat4Into(COLOR, argb);
  paint.setColor(COLOR);
  paint.setStyle(0); // Fill
}

function applyStroke(paint: ShapeAtlasPaint, argb: number, width: number): void {
  argbToFloat4Into(COLOR, argb);
  paint.setColor(COLOR);
  paint.setStyle(1); // Stroke
  paint.setStrokeWidth(width);
}

/** Fill, then stroke, the same path; `strokeWidth` defaults to 1. */
function fillStrokePath(
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  path: unknown,
  fill: number | undefined,
  stroke: number | undefined,
  strokeWidth: number | undefined,
): void {
  if (fill !== undefined) {
    applyFill(paint, fill);
    canvas.drawPath(path, paint);
  }
  if (stroke !== undefined) {
    applyStroke(paint, stroke, strokeWidth ?? 1);
    canvas.drawPath(path, paint);
  }
}

// ---- Path building ----------------------------------------------------------

/** The building calls `SkPathBuilder` and the mutable `SkPath` have in common. */
interface PathSink {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  close(): unknown;
  addArc(oval: unknown, startDeg: number, sweepDeg: number): unknown;
}

interface PathBuilderSink extends PathSink {
  detach(): unknown;
}

// react-native-skia 2.6 added `Skia.PathBuilder` and 2.14 removed the `SkPath`
// mutators, so the builder is used wherever the handle has one. Read from the
// handle on every call: native and web handles coexist in one process.
function beginPath(Skia: ShapeDrawSkia): PathSink {
  const builders = Skia.PathBuilder;
  // `Path.Make()` is declared `unknown`; without a builder it is the mutable path.
  return builders !== undefined ? builders.Make() : (Skia.Path.Make() as PathSink);
}

/** The drawable path for a sink `beginPath` returned from the same handle. */
function endPath(Skia: ShapeDrawSkia, sink: PathSink): unknown {
  return Skia.PathBuilder !== undefined ? (sink as PathBuilderSink).detach() : sink;
}

// ---- Dispatcher -------------------------------------------------------------

export function drawShape(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: ShapeSpec,
  x: number,
  y: number,
  rot: number,
): void {
  const cx = x + (spec.ox ?? 0);
  const cy = y + (spec.oy ?? 0);
  const r = rot + (spec.rot ?? 0);

  if (spec.glow !== undefined) {
    applyGlow(canvas, paint, cx, cy, singleShapeRadius(spec), spec.glow.color, spec.glow.width);
  }

  switch (spec.kind) {
    case 'circle': {
      if (spec.fill !== undefined) {
        applyFill(paint, spec.fill);
        canvas.drawCircle(cx, cy, spec.r, paint);
      }
      if (spec.stroke !== undefined) {
        applyStroke(paint, spec.stroke, spec.strokeWidth ?? 1);
        canvas.drawCircle(cx, cy, spec.r, paint);
      }
      return;
    }
    case 'ring': {
      applyStroke(paint, spec.stroke ?? 0xff000000, spec.strokeWidth ?? 1);
      canvas.drawCircle(cx, cy, spec.r, paint);
      return;
    }
    case 'rect':
      drawRect(
        Skia,
        canvas,
        paint,
        spec.w,
        spec.h,
        spec.fill,
        spec.stroke,
        spec.strokeWidth,
        cx,
        cy,
        r,
      );
      return;
    case 'triangle':
      drawTriangle(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'ngon':
      drawNgon(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'star':
      drawStar(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'polyline':
      drawPolyline(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'gradient-rect':
      drawGradientRect(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'arc':
      drawArc(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'annulus':
      drawAnnulus(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'trapezoid':
      drawTrapezoid(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'path':
      drawPath(Skia, canvas, paint, spec, cx, cy, r);
      return;
    case 'ship':
      drawShip(Skia, canvas, paint, spec, cx, cy, r);
      return;
  }
}

// ---- Per-primitive renderers -----------------------------------------------

/** The body of a `rect` and of a ship's engine, from fields so the engine needs no spec. */
function drawRect(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  w: number,
  h: number,
  fill: number | undefined,
  stroke: number | undefined,
  strokeWidth: number | undefined,
  cx: number,
  cy: number,
  rot: number,
): void {
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate((rot * 180) / Math.PI, 0, 0);
  const rect = Skia.XYWHRect(-w / 2, -h / 2, w, h);
  if (fill !== undefined) {
    applyFill(paint, fill);
    canvas.drawRect(rect, paint);
  }
  if (stroke !== undefined) {
    applyStroke(paint, stroke, strokeWidth ?? 1);
    canvas.drawRect(rect, paint);
  }
  canvas.restore();
}

function drawTriangle(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: TriangleSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  const s = spec.size;
  const sink = beginPath(Skia);
  sink.moveTo(0, -s);
  sink.lineTo(-s * 0.6, s * 0.4);
  sink.lineTo(s * 0.6, s * 0.4);
  sink.close();
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate((rot * 180) / Math.PI, 0, 0);
  fillStrokePath(canvas, paint, endPath(Skia, sink), spec.fill, spec.stroke, spec.strokeWidth);
  canvas.restore();
}

function drawNgon(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: NgonSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  const sink = beginPath(Skia);
  for (let i = 0; i < spec.n; i++) {
    const a = (i / spec.n) * Math.PI * 2 - Math.PI / 2;
    const px = Math.cos(a) * spec.r;
    const py = Math.sin(a) * spec.r;
    if (i === 0) sink.moveTo(px, py);
    else sink.lineTo(px, py);
  }
  sink.close();
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate((rot * 180) / Math.PI, 0, 0);
  fillStrokePath(canvas, paint, endPath(Skia, sink), spec.fill, spec.stroke, spec.strokeWidth);
  canvas.restore();
}

function drawStar(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: StarSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  const sink = beginPath(Skia);
  const total = spec.points * 2;
  for (let i = 0; i < total; i++) {
    const a = (i / total) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? spec.rOuter : spec.rInner;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) sink.moveTo(px, py);
    else sink.lineTo(px, py);
  }
  sink.close();
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate((rot * 180) / Math.PI, 0, 0);
  fillStrokePath(canvas, paint, endPath(Skia, sink), spec.fill, spec.stroke, spec.strokeWidth);
  canvas.restore();
}

function drawPolyline(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: PolylineSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  const pts = spec.points;
  if (pts.length < 4) return;
  const sink = beginPath(Skia);
  sink.moveTo(pts[0] ?? 0, pts[1] ?? 0);
  for (let i = 2; i < pts.length; i += 2) {
    sink.lineTo(pts[i] ?? 0, pts[i + 1] ?? 0);
  }
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate((rot * 180) / Math.PI, 0, 0);
  applyStroke(paint, spec.stroke ?? 0xff000000, spec.strokeWidth ?? 1);
  canvas.drawPath(endPath(Skia, sink), paint);
  canvas.restore();
}

function drawGradientRect(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: GradientRectSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  // Cheap two-half approximation; true shader gradient is overkill at atlas-build time.
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate((rot * 180) / Math.PI, 0, 0);
  const half = spec.axis === 1 ? spec.h / 2 : spec.w / 2;
  if (spec.axis === 1) {
    applyFill(paint, spec.colorA);
    canvas.drawRect(Skia.XYWHRect(-spec.w / 2, -spec.h / 2, spec.w, half), paint);
    applyFill(paint, spec.colorB);
    canvas.drawRect(Skia.XYWHRect(-spec.w / 2, 0, spec.w, half), paint);
  } else {
    applyFill(paint, spec.colorA);
    canvas.drawRect(Skia.XYWHRect(-spec.w / 2, -spec.h / 2, half, spec.h), paint);
    applyFill(paint, spec.colorB);
    canvas.drawRect(Skia.XYWHRect(0, -spec.h / 2, half, spec.h), paint);
  }
  canvas.restore();
}

// Skia takes degrees, 0° at +X, increasing clockwise on its y-down canvas.
// Spec angles are radians in the same sense, so only the unit changes.
function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function drawArc(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: ArcSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  const sink = beginPath(Skia);
  const oval = Skia.XYWHRect(-spec.r, -spec.r, spec.r * 2, spec.r * 2);
  const startDeg = radToDeg(spec.startAngle);
  const sweepDeg = radToDeg(spec.endAngle - spec.startAngle);
  sink.addArc(oval, startDeg, sweepDeg);
  if (spec.sector === true) {
    // The centre has to follow the arc: addArc starts a contour of its own, so a
    // moveTo before it is dropped and close() joins the arc's ends with a chord.
    // At a full turn or more there is no wedge: from a quarter-turn start Skia
    // adds the whole oval, and a line would only add a spoke to it.
    // Skia reads the sweep as a 32-bit float, so that is the value compared.
    if (Math.abs(Math.fround(sweepDeg)) < 360) sink.lineTo(0, 0);
    sink.close();
  }
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate(radToDeg(rot), 0, 0);
  fillStrokePath(canvas, paint, endPath(Skia, sink), spec.fill, spec.stroke, spec.strokeWidth);
  canvas.restore();
}

function drawAnnulus(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: AnnulusSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  // Render as a thick stroked circle/arc at the mid-radius. The fill colour
  // becomes the ring colour (more ergonomic than even-odd path subtraction).
  const midR = (spec.rOuter + spec.rInner) / 2;
  const thickness = spec.rOuter - spec.rInner;
  const ringColor = spec.fill ?? spec.stroke ?? 0xff000000;

  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate(radToDeg(rot), 0, 0);

  if (spec.startAngle !== undefined && spec.endAngle !== undefined) {
    const sink = beginPath(Skia);
    const oval = Skia.XYWHRect(-midR, -midR, midR * 2, midR * 2);
    sink.addArc(oval, radToDeg(spec.startAngle), radToDeg(spec.endAngle - spec.startAngle));
    applyStroke(paint, ringColor, thickness);
    canvas.drawPath(endPath(Skia, sink), paint);
  } else {
    applyStroke(paint, ringColor, thickness);
    canvas.drawCircle(0, 0, midR, paint);
  }

  canvas.restore();
}

function drawTrapezoid(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: TrapezoidSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  const sink = beginPath(Skia);
  const halfTopW = spec.topW / 2;
  const halfBotW = spec.botW / 2;
  const halfH = spec.h / 2;
  // Apex up: narrow top edge at -h/2, wide bottom edge at +h/2.
  sink.moveTo(-halfTopW, -halfH);
  sink.lineTo(halfTopW, -halfH);
  sink.lineTo(halfBotW, halfH);
  sink.lineTo(-halfBotW, halfH);
  sink.close();
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate(radToDeg(rot), 0, 0);
  fillStrokePath(canvas, paint, endPath(Skia, sink), spec.fill, spec.stroke, spec.strokeWidth);
  canvas.restore();
}

function drawPath(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: PathSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  // Malformed SVG returns null on the web and throws on native — skip silently either way.
  let path: unknown;
  try {
    path = Skia.Path.MakeFromSVGString(spec.d);
  } catch {
    return;
  }
  if (path === null) return;
  canvas.save();
  canvas.translate(cx, cy);
  if (rot !== 0) canvas.rotate(radToDeg(rot), 0, 0);
  fillStrokePath(canvas, paint, path, spec.fill, spec.stroke, spec.strokeWidth);
  canvas.restore();
}

/**
 * A ship's engine: a `rect` of side `size` with the spec's own `ox`/`oy`/`rot`
 * and glow (F016), drawn without building that rect spec.
 */
function drawSquare(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: SquareSpec,
  x: number,
  y: number,
  rot: number,
): void {
  const cx = x + (spec.ox ?? 0);
  const cy = y + (spec.oy ?? 0);
  if (spec.glow !== undefined) {
    // 0.6 is the rect face factor of singleShapeRadius
    applyGlow(canvas, paint, cx, cy, spec.size * 0.6, spec.glow.color, spec.glow.width);
  }
  const r = rot + (spec.rot ?? 0);
  drawRect(
    Skia,
    canvas,
    paint,
    spec.size,
    spec.size,
    spec.fill,
    spec.stroke,
    spec.strokeWidth,
    cx,
    cy,
    r,
  );
}

/**
 * Draw a ShipSpec by painting engine → hull → weapons (engine deepest,
 * weapons foremost — painter's algorithm). Builds no object of its own:
 * the weapons loop is indexed and the engine is drawn from its fields.
 */
function drawShip(
  Skia: ShapeDrawSkia,
  canvas: ShapeAtlasCanvas,
  paint: ShapeAtlasPaint,
  spec: ShipSpec,
  cx: number,
  cy: number,
  rot: number,
): void {
  drawSquare(Skia, canvas, paint, spec.engine, cx, cy, rot);
  drawShape(Skia, canvas, paint, spec.hull, cx, cy, rot);
  for (let i = 0; i < spec.weapons.length; i++) {
    const w = spec.weapons[i];
    if (w !== undefined) {
      drawShape(Skia, canvas, paint, w, cx, cy, rot);
    }
  }
}
