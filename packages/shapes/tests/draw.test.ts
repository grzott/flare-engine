/**
 * Draw dispatch tests using a stub Skia. Verifies that each ShapeSpec kind
 * produces the expected draw-call sequence (counts + arg values), so a
 * regression in the dispatcher fails loudly.
 *
 * Real Skia rendering (pixel output) cannot be exercised in Bun's test
 * environment without the native module. Visual parity is verified at
 * runtime via the capture-scene workflow described in the plan.
 */

import { heapStats } from 'bun:jsc';
import { describe, expect, test } from 'bun:test';
import type { ShapeAtlasCanvas, ShapeAtlasPaint, ShapeDrawSkia } from '../src/atlas.js';
import {
  applyFriendlyGlow,
  applyGlow,
  applyHazardGlow,
  argbTo,
  drawShape,
  friendlyGlowArgb,
  hazardGlowArgb,
} from '../src/draw.js';
import type { ShapeSpec } from '../src/types.js';

interface Call {
  readonly method: string;
  readonly args: readonly unknown[];
}

/**
 * Paint calls are kept out of `calls` so the canvas-sequence assertions stay
 * exact; `setColor` copies the shared colour buffer at call time. `timeline`
 * holds both lists in the one order `drawShape` issued them, so a test can pin
 * which paint state each draw was made with.
 */
function createStubSkia(svgPathReturnsNull = false): {
  Skia: ShapeDrawSkia;
  canvas: ShapeAtlasCanvas;
  paint: ShapeAtlasPaint;
  calls: Call[];
  paintCalls: Call[];
  timeline: Call[];
} {
  const calls: Call[] = [];
  const paintCalls: Call[] = [];
  const timeline: Call[] = [];

  function emit(list: Call[], method: string, args: readonly unknown[]): void {
    const call: Call = { method, args };
    list.push(call);
    timeline.push(call);
  }

  const path = {
    moveTo: (x: number, y: number) => emit(calls, 'path.moveTo', [x, y]),
    lineTo: (x: number, y: number) => emit(calls, 'path.lineTo', [x, y]),
    close: () => emit(calls, 'path.close', []),
    addArc: (oval: unknown, startDeg: number, sweepDeg: number) =>
      emit(calls, 'path.addArc', [oval, startDeg, sweepDeg]),
  };

  const canvas: ShapeAtlasCanvas = {
    save: () => emit(calls, 'canvas.save', []),
    restore: () => emit(calls, 'canvas.restore', []),
    translate: (x, y) => emit(calls, 'canvas.translate', [x, y]),
    scale: (sx, sy) => emit(calls, 'canvas.scale', [sx, sy]),
    rotate: (deg, px, py) => emit(calls, 'canvas.rotate', [deg, px, py]),
    clear: (c) => emit(calls, 'canvas.clear', [...c]),
    drawCircle: (cx, cy, r) => emit(calls, 'canvas.drawCircle', [cx, cy, r]),
    drawRect: (rect) => emit(calls, 'canvas.drawRect', [rect]),
    drawPath: () => emit(calls, 'canvas.drawPath', []),
  };

  const paint: ShapeAtlasPaint = {
    setColor: (c) => emit(paintCalls, 'paint.setColor', [...c]),
    setStyle: (s) => emit(paintCalls, 'paint.setStyle', [s]),
    setStrokeWidth: (w) => emit(paintCalls, 'paint.setStrokeWidth', [w]),
  };

  const Skia: ShapeDrawSkia = {
    Path: {
      Make: () => path,
      MakeFromSVGString: (d) => {
        emit(calls, 'Skia.Path.MakeFromSVGString', [d]);
        return svgPathReturnsNull ? null : path;
      },
    },
    XYWHRect: (x, y, w, h) => ({ x, y, w, h }),
  };

  return { Skia, canvas, paint, calls, paintCalls, timeline };
}

/** Every canvas and paint call `drawShape` makes for `spec` turned by `rot` at (x, y), the origin by default. */
function record(
  spec: ShapeSpec,
  rot = 0,
  x = 0,
  y = 0,
): { calls: Call[]; paintCalls: Call[]; timeline: Call[] } {
  const { Skia, canvas, paint, calls, paintCalls, timeline } = createStubSkia();
  drawShape(Skia, canvas, paint, spec, x, y, rot);
  return { calls, paintCalls, timeline };
}

function callsOf(calls: readonly Call[], method: string): Call[] {
  return calls.filter((c) => c.method === method);
}

/** A path-building step: the sink method and the point it was given. */
type PathStep = readonly ['moveTo' | 'lineTo', number, number] | readonly ['close'];

/**
 * Asserts the `moveTo` / `lineTo` / `close` calls in `calls` are exactly
 * `expected`, in order. Coordinates compare to 5 decimals: the vertices come
 * from `cos` / `sin`, and a zero may be signed.
 */
function expectPathSteps(calls: readonly Call[], expected: readonly PathStep[]): void {
  const steps = calls.filter(
    (c) => c.method === 'path.moveTo' || c.method === 'path.lineTo' || c.method === 'path.close',
  );
  expect(steps.map((c) => c.method)).toEqual(expected.map((step) => `path.${step[0]}`));
  for (let i = 0; i < expected.length; i++) {
    const step = expected[i];
    if (step === undefined || step[0] === 'close') continue;
    expect(steps[i]?.args[0]).toBeCloseTo(step[1], 5);
    expect(steps[i]?.args[1]).toBeCloseTo(step[2], 5);
  }
}

// Opaque colours whose channels are 0 or 1, so the `[r, g, b, a]` floats a paint receives are exact.
const BLACK = 0xff000000;
const RED = 0xffff0000;
const GREEN = 0xff00ff00;
const BLUE = 0xff0000ff;
const BLACK_RGBA = [0, 0, 0, 1];
const RED_RGBA = [1, 0, 0, 1];
const GREEN_RGBA = [0, 1, 0, 1];
const BLUE_RGBA = [0, 0, 1, 1];

/** The paint calls of one stroke in `rgba` at `width`, in the order `drawShape` issues them. */
function strokePaint(rgba: readonly number[], width: number): Call[] {
  return [
    { method: 'paint.setColor', args: rgba },
    { method: 'paint.setStyle', args: [1] },
    { method: 'paint.setStrokeWidth', args: [width] },
  ];
}

/** The paint calls of one fill in `rgba`. */
function fillPaint(rgba: readonly number[]): Call[] {
  return [
    { method: 'paint.setColor', args: rgba },
    { method: 'paint.setStyle', args: [0] },
  ];
}

function argb(value: number): number[] {
  const out = new Float32Array(4);
  argbTo(out, value);
  return [...out];
}

function methodCounts(calls: readonly Call[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of calls) counts[c.method] = (counts[c.method] ?? 0) + 1;
  return counts;
}

// =============================================================================

describe('drawShape — circle', () => {
  test('filled circle invokes drawCircle once at (cx, cy, r)', () => {
    const { calls } = record({ kind: 'circle', r: 10, fill: 0xff0000ff }, 0, 5, 7);
    const drawCalls = callsOf(calls, 'canvas.drawCircle');
    expect(drawCalls).toHaveLength(1);
    expect(drawCalls[0]?.args).toEqual([5, 7, 10]);
  });

  test('stroked-only circle draws once, with a stroke paint of its colour and width', () => {
    const { timeline } = record({ kind: 'circle', r: 10, stroke: BLUE, strokeWidth: 2 });
    expect(timeline).toEqual([
      ...strokePaint(BLUE_RGBA, 2),
      { method: 'canvas.drawCircle', args: [0, 0, 10] },
    ]);
  });

  test('a circle stroke without strokeWidth is 1 wide', () => {
    const { timeline } = record({ kind: 'circle', r: 10, stroke: BLUE });
    expect(timeline).toEqual([
      ...strokePaint(BLUE_RGBA, 1),
      { method: 'canvas.drawCircle', args: [0, 0, 10] },
    ]);
  });

  test('fill+stroke circle invokes drawCircle twice', () => {
    const { calls } = record({ kind: 'circle', r: 10, fill: 0xffff0000, stroke: 0xff000000 });
    expect(callsOf(calls, 'canvas.drawCircle')).toHaveLength(2);
  });

  test('ox/oy translate the draw position', () => {
    const { calls } = record(
      { kind: 'circle', r: 10, fill: 0xff0000ff, ox: 3, oy: -4 },
      0,
      100,
      100,
    );
    const drawCalls = callsOf(calls, 'canvas.drawCircle');
    expect(drawCalls[0]?.args).toEqual([103, 96, 10]);
  });
});

describe('drawShape — rect / triangle / ngon / star', () => {
  test('rect emits save/translate/drawRect/restore', () => {
    const { calls } = record({ kind: 'rect', w: 20, h: 10, fill: 0xff112233 }, 0, 50, 60);
    const sequence = calls.map((c) => c.method);
    expect(sequence).toEqual([
      'canvas.save',
      'canvas.translate',
      'canvas.drawRect',
      'canvas.restore',
    ]);
    const trans = calls.find((c) => c.method === 'canvas.translate');
    expect(trans?.args).toEqual([50, 60]);
  });

  test('rect with rotation emits canvas.rotate', () => {
    const { calls } = record({ kind: 'rect', w: 20, h: 10, fill: 0xff112233 }, Math.PI / 2);
    const rotate = calls.find((c) => c.method === 'canvas.rotate');
    expect(rotate?.args[0]).toBeCloseTo(90, 5);
  });

  test('triangle is apex-up: (0, -size), then a base 1.2·size wide at +0.4·size', () => {
    const { calls } = record({ kind: 'triangle', size: 10, fill: 0xff00ff00 });
    expectPathSteps(calls, [['moveTo', 0, -10], ['lineTo', -6, 4], ['lineTo', 6, 4], ['close']]);
    expect(methodCounts(calls)['canvas.drawPath']).toBe(1);
  });

  test('ngon (n=6) starts at the top vertex and steps 60° at radius r', () => {
    const { calls } = record({ kind: 'ngon', n: 6, r: 10, fill: 0xffffffff });
    // 10·cos 30° = 8.660254, 10·sin 30° = 5
    expectPathSteps(calls, [
      ['moveTo', 0, -10],
      ['lineTo', 8.660254, -5],
      ['lineTo', 8.660254, 5],
      ['lineTo', 0, 10],
      ['lineTo', -8.660254, 5],
      ['lineTo', -8.660254, -5],
      ['close'],
    ]);
  });

  test('ngon (n=4) is a diamond, not an axis-aligned square', () => {
    const { calls } = record({ kind: 'ngon', n: 4, r: 10, fill: 0xffffffff });
    expectPathSteps(calls, [
      ['moveTo', 0, -10],
      ['lineTo', 10, 0],
      ['lineTo', 0, 10],
      ['lineTo', -10, 0],
      ['close'],
    ]);
  });

  test('star with 5 points alternates outer and inner vertices every 36°, outer first at the top', () => {
    const { calls } = record({ kind: 'star', points: 5, rOuter: 10, rInner: 4, fill: 0xff8844ff });
    // cos 18° = 0.9510565, sin 18° = 0.3090170, cos 54° = 0.5877853, sin 54° = 0.8090170;
    // outer vertices scale those by 10, inner ones by 4.
    expectPathSteps(calls, [
      ['moveTo', 0, -10],
      ['lineTo', 2.351141, -3.236068],
      ['lineTo', 9.510565, -3.09017],
      ['lineTo', 3.804226, 1.236068],
      ['lineTo', 5.877853, 8.09017],
      ['lineTo', 0, 4],
      ['lineTo', -5.877853, 8.09017],
      ['lineTo', -3.804226, 1.236068],
      ['lineTo', -9.510565, -3.09017],
      ['lineTo', -2.351141, -3.236068],
      ['close'],
    ]);
  });
});

describe('drawShape — rotation', () => {
  test('spec.rot adds to the entity rotation', () => {
    // 90° + 30°: ignoring either term gives 30 or 90, subtracting gives 60.
    const { calls } = record(
      { kind: 'rect', w: 20, h: 10, fill: 0xff112233, rot: Math.PI / 6 },
      Math.PI / 2,
    );
    const rotates = callsOf(calls, 'canvas.rotate');
    expect(rotates).toHaveLength(1);
    expect(rotates[0]?.args[0]).toBeCloseTo(120, 5);
    expect(rotates[0]?.args.slice(1)).toEqual([0, 0]);
  });

  test('spec.rot alone rotates, in degrees', () => {
    const { calls } = record({ kind: 'rect', w: 20, h: 10, fill: 0xff112233, rot: Math.PI / 4 });
    const rotates = callsOf(calls, 'canvas.rotate');
    expect(rotates).toHaveLength(1);
    expect(rotates[0]?.args[0]).toBeCloseTo(45, 5);
  });

  const rotatingKinds: readonly { name: string; spec: ShapeSpec }[] = [
    { name: 'rect', spec: { kind: 'rect', w: 20, h: 10, fill: RED } },
    { name: 'triangle', spec: { kind: 'triangle', size: 10, fill: RED } },
    { name: 'ngon', spec: { kind: 'ngon', n: 6, r: 10, fill: RED } },
    { name: 'star', spec: { kind: 'star', points: 5, rOuter: 10, rInner: 4, fill: RED } },
    { name: 'polyline', spec: { kind: 'polyline', points: [0, 0, 5, 5, 10, 0], stroke: RED } },
    {
      name: 'gradient-rect',
      spec: { kind: 'gradient-rect', w: 40, h: 10, colorA: RED, colorB: GREEN, axis: 0 },
    },
    {
      name: 'arc',
      spec: { kind: 'arc', r: 10, startAngle: 0, endAngle: Math.PI, sector: true, fill: RED },
    },
    { name: 'annulus (full)', spec: { kind: 'annulus', rOuter: 30, rInner: 20, fill: RED } },
    {
      name: 'annulus (partial)',
      spec: {
        kind: 'annulus',
        rOuter: 30,
        rInner: 20,
        startAngle: 0,
        endAngle: Math.PI,
        fill: RED,
      },
    },
    { name: 'trapezoid', spec: { kind: 'trapezoid', topW: 10, botW: 30, h: 20, fill: RED } },
    { name: 'path', spec: { kind: 'path', d: 'M 0 0 L 10 10 Z', boundsR: 14, fill: RED } },
  ];

  test.each(rotatingKinds)(
    '$name turns the canvas once by rot + spec.rot in degrees, about its own centre, before drawing',
    ({ spec }) => {
      // 60° from the entity + 30° from the spec, drawn off the origin so the
      // pivot (0, 0) of the translated canvas differs from the shape's position.
      const { calls } = record({ ...spec, rot: Math.PI / 6 }, Math.PI / 3, 7, -3);
      const canvasCalls = calls.filter((c) => c.method.startsWith('canvas.'));
      expect(canvasCalls.slice(0, 3).map((c) => c.method)).toEqual([
        'canvas.save',
        'canvas.translate',
        'canvas.rotate',
      ]);
      expect(canvasCalls[1]?.args).toEqual([7, -3]);
      const rotates = callsOf(canvasCalls, 'canvas.rotate');
      expect(rotates).toHaveLength(1);
      expect(rotates[0]?.args[0]).toBeCloseTo(90, 5);
      expect(rotates[0]?.args.slice(1)).toEqual([0, 0]);
    },
  );
});

describe('drawShape — ring / polyline / gradient-rect', () => {
  test('ring emits one stroked drawCircle, no fill', () => {
    // `fill` is set to prove a ring ignores it.
    const { timeline } = record({ kind: 'ring', r: 12, fill: RED, stroke: BLUE, strokeWidth: 2 });
    expect(timeline).toEqual([
      ...strokePaint(BLUE_RGBA, 2),
      { method: 'canvas.drawCircle', args: [0, 0, 12] },
    ]);
  });

  test('ring without stroke or strokeWidth is a 1-wide black stroke', () => {
    const { timeline } = record({ kind: 'ring', r: 12 });
    expect(timeline).toEqual([
      ...strokePaint(BLACK_RGBA, 1),
      { method: 'canvas.drawCircle', args: [0, 0, 12] },
    ]);
  });

  test('polyline passes its points through as moveTo + lineTos, no close, and strokes them', () => {
    const { calls, timeline } = record({
      kind: 'polyline',
      points: [0, 0, 5, 5, 10, 0, 5, -5],
      fill: RED,
      stroke: GREEN,
      strokeWidth: 3,
    });
    expectPathSteps(calls, [
      ['moveTo', 0, 0],
      ['lineTo', 5, 5],
      ['lineTo', 10, 0],
      ['lineTo', 5, -5],
    ]);
    // One stroked draw; `fill` is ignored.
    expect(timeline.filter((c) => !c.method.startsWith('path.'))).toEqual([
      { method: 'canvas.save', args: [] },
      { method: 'canvas.translate', args: [0, 0] },
      ...strokePaint(GREEN_RGBA, 3),
      { method: 'canvas.drawPath', args: [] },
      { method: 'canvas.restore', args: [] },
    ]);
  });

  test('polyline without stroke or strokeWidth is a 1-wide black stroke', () => {
    const { paintCalls, calls } = record({ kind: 'polyline', points: [0, 0, 5, 5] });
    expect(paintCalls).toEqual(strokePaint(BLACK_RGBA, 1));
    expect(methodCounts(calls)['canvas.drawPath']).toBe(1);
  });

  test('polyline with <2 points is a no-op', () => {
    const { calls } = record({ kind: 'polyline', points: [0, 0], stroke: 0xffffffff });
    // No draw calls reach the canvas at all.
    expect(callsOf(calls, 'canvas.drawPath')).toHaveLength(0);
  });

  test('gradient-rect axis=0 draws two halves side-by-side: colorA left, colorB right', () => {
    const { timeline } = record({
      kind: 'gradient-rect',
      w: 40,
      h: 10,
      colorA: RED,
      colorB: GREEN,
      axis: 0,
    });
    expect(timeline).toEqual([
      { method: 'canvas.save', args: [] },
      { method: 'canvas.translate', args: [0, 0] },
      ...fillPaint(RED_RGBA),
      { method: 'canvas.drawRect', args: [{ x: -20, y: -5, w: 20, h: 10 }] },
      ...fillPaint(GREEN_RGBA),
      { method: 'canvas.drawRect', args: [{ x: 0, y: -5, w: 20, h: 10 }] },
      { method: 'canvas.restore', args: [] },
    ]);
  });

  test('gradient-rect axis=1 draws two halves stacked: colorA top, colorB bottom', () => {
    const { timeline } = record({
      kind: 'gradient-rect',
      w: 40,
      h: 10,
      colorA: RED,
      colorB: GREEN,
      axis: 1,
    });
    expect(timeline).toEqual([
      { method: 'canvas.save', args: [] },
      { method: 'canvas.translate', args: [0, 0] },
      ...fillPaint(RED_RGBA),
      { method: 'canvas.drawRect', args: [{ x: -20, y: -5, w: 40, h: 5 }] },
      ...fillPaint(GREEN_RGBA),
      { method: 'canvas.drawRect', args: [{ x: -20, y: 0, w: 40, h: 5 }] },
      { method: 'canvas.restore', args: [] },
    ]);
  });
});

describe('drawShape — new primitives (arc, annulus, trapezoid, path)', () => {
  /** The path-building calls for `spec`, in order, without the oval `addArc` is given. */
  function pathSteps(spec: ShapeSpec): unknown[][] {
    return record(spec)
      .calls.filter((c) => c.method.startsWith('path.'))
      .map((c) => (c.method === 'path.addArc' ? [c.method] : [c.method, ...c.args]));
  }

  // `addArc` starts a contour of its own, so a `moveTo(0, 0)` before it is dropped and
  // `close` joins the arc's ends with a chord. The centre has to follow the arc.
  test.each([
    { name: 'a quarter', startAngle: 0, endAngle: Math.PI / 2 },
    { name: 'a half', startAngle: 0, endAngle: Math.PI },
    { name: 'an eighth across +X', startAngle: -Math.PI / 8, endAngle: Math.PI / 8 },
    { name: 'three quarters, swept backwards', startAngle: Math.PI * 1.5, endAngle: 0 },
  ])('arc as sector of $name builds the arc, then a line to the centre, then closes', (angles) => {
    expect(pathSteps({ kind: 'arc', r: 20, ...angles, sector: true, fill: 0xffff0000 })).toEqual([
      ['path.addArc'],
      ['path.lineTo', 0, 0],
      ['path.close'],
    ]);
  });

  test.each([
    { name: 'a full turn', endAngle: Math.PI * 2 },
    { name: 'more than a full turn', endAngle: Math.PI * 3 },
    { name: 'a full turn backwards', endAngle: -Math.PI * 2 },
  ])('arc as sector of $name gets no line to the centre', ({ endAngle }) => {
    expect(
      pathSteps({ kind: 'arc', r: 20, startAngle: 0, endAngle, sector: true, stroke: BLACK }),
    ).toEqual([['path.addArc'], ['path.close']]);
  });

  test('a full turn whose sweep is just under 360°, and 360° as the float Skia reads, gets no line', () => {
    const startAngle = 5.266934914885;
    const endAngle = startAngle + Math.PI * 2;
    const { calls } = record({ kind: 'arc', r: 20, startAngle, endAngle, sector: true, fill: RED });
    const sweepDeg = calls.find((c) => c.method === 'path.addArc')?.args[2];
    expect(sweepDeg).toBeLessThan(360);
    expect(sweepDeg).toBeCloseTo(360, 9);
    expect(callsOf(calls, 'path.lineTo')).toHaveLength(0);
  });

  test('a sector just short of a full turn still gets its line to the centre', () => {
    const { calls } = record({
      kind: 'arc',
      r: 20,
      startAngle: 0,
      endAngle: (359.9 * Math.PI) / 180,
      sector: true,
      fill: RED,
    });
    expect(callsOf(calls, 'path.lineTo').map((c) => c.args)).toEqual([[0, 0]]);
  });

  test('arc as open arc has no moveTo or close', () => {
    const { calls } = record({
      kind: 'arc',
      r: 20,
      startAngle: 0,
      endAngle: Math.PI / 2,
      stroke: 0xff000000,
      strokeWidth: 2,
    });
    const c = methodCounts(calls);
    expect(c['path.addArc']).toBe(1);
    expect(c['path.moveTo'] ?? 0).toBe(0);
    expect(c['path.close'] ?? 0).toBe(0);
  });

  test('arc converts radians to degrees (sweep = endAngle - startAngle)', () => {
    const { calls } = record({
      kind: 'arc',
      r: 10,
      startAngle: Math.PI / 6,
      endAngle: Math.PI,
      fill: 0xff000000,
      sector: true,
    });
    const arc = calls.find((c) => c.method === 'path.addArc');
    // A non-zero start, so the start (30°), the end (180°) and the sweep (150°) all differ.
    expect(arc?.args[1]).toBeCloseTo(30, 5);
    expect(arc?.args[2]).toBeCloseTo(150, 5);
  });

  test('arc oval is the square of side 2r centred on the origin', () => {
    const { calls } = record({
      kind: 'arc',
      r: 20,
      startAngle: 0,
      endAngle: Math.PI / 2,
      stroke: BLACK,
    });
    const arc = calls.find((c) => c.method === 'path.addArc');
    expect(arc?.args[0]).toEqual({ x: -20, y: -20, w: 40, h: 40 });
  });

  test('annulus (full) emits one drawCircle at midRadius, stroked rOuter - rInner wide in the fill colour', () => {
    // `strokeWidth` is set to prove the band width does not come from it.
    const { timeline } = record({
      kind: 'annulus',
      rOuter: 30,
      rInner: 20,
      fill: RED,
      strokeWidth: 3,
    });
    // midR = (30 + 20) / 2 = 25, band = 30 - 20 = 10
    expect(timeline).toEqual([
      { method: 'canvas.save', args: [] },
      { method: 'canvas.translate', args: [0, 0] },
      ...strokePaint(RED_RGBA, 10),
      { method: 'canvas.drawCircle', args: [0, 0, 25] },
      { method: 'canvas.restore', args: [] },
    ]);
  });

  test('annulus colour is fill, else stroke, else black', () => {
    const ring = { kind: 'annulus', rOuter: 30, rInner: 20 } as const;
    expect(record({ ...ring, fill: RED, stroke: BLUE }).paintCalls).toEqual(
      strokePaint(RED_RGBA, 10),
    );
    expect(record({ ...ring, stroke: BLUE }).paintCalls).toEqual(strokePaint(BLUE_RGBA, 10));
    expect(record(ring).paintCalls).toEqual(strokePaint(BLACK_RGBA, 10));
  });

  test('annulus (partial — half-donut) emits addArc with stroked path, no drawCircle', () => {
    const { calls, timeline } = record({
      kind: 'annulus',
      rOuter: 30,
      rInner: 20,
      startAngle: 0,
      endAngle: Math.PI,
      fill: RED,
      strokeWidth: 3,
    });
    expect(callsOf(calls, 'path.addArc')).toHaveLength(1);
    expect(callsOf(calls, 'canvas.drawCircle')).toHaveLength(0);
    // The arc runs along the mid-radius 25 and is stroked 30 - 20 = 10 wide.
    const arc = calls.find((c) => c.method === 'path.addArc');
    expect(arc?.args[0]).toEqual({ x: -25, y: -25, w: 50, h: 50 });
    expect(timeline.filter((c) => !c.method.startsWith('path.'))).toEqual([
      { method: 'canvas.save', args: [] },
      { method: 'canvas.translate', args: [0, 0] },
      ...strokePaint(RED_RGBA, 10),
      { method: 'canvas.drawPath', args: [] },
      { method: 'canvas.restore', args: [] },
    ]);
  });

  test('annulus (partial) converts radians to degrees (sweep = endAngle - startAngle)', () => {
    const { calls } = record({
      kind: 'annulus',
      rOuter: 30,
      rInner: 20,
      startAngle: Math.PI / 6,
      endAngle: Math.PI,
      fill: 0xff8844cc,
    });
    const arc = calls.find((c) => c.method === 'path.addArc');
    expect(arc?.args[1]).toBeCloseTo(30, 5);
    expect(arc?.args[2]).toBeCloseTo(150, 5);
  });

  test('trapezoid has its topW edge at -h/2 and its botW edge at +h/2', () => {
    const { calls } = record({ kind: 'trapezoid', topW: 10, botW: 30, h: 20, fill: 0xff442211 });
    expectPathSteps(calls, [
      ['moveTo', -5, -10],
      ['lineTo', 5, -10],
      ['lineTo', 15, 10],
      ['lineTo', -15, 10],
      ['close'],
    ]);
  });

  test('path calls Skia.Path.MakeFromSVGString with the d string', () => {
    const d = 'M 0 0 L 10 10 Z';
    const { calls } = record({ kind: 'path', d, boundsR: 14, fill: 0xffff8800 });
    const parse = calls.find((c) => c.method === 'Skia.Path.MakeFromSVGString');
    expect(parse?.args).toEqual([d]);
    expect(callsOf(calls, 'canvas.drawPath')).toHaveLength(1);
  });

  test('path with malformed d (Skia returns null) silently skips draw', () => {
    const { Skia, canvas, paint, calls } = createStubSkia(true);
    const spec: ShapeSpec = { kind: 'path', d: 'NOT A VALID PATH', boundsR: 10, fill: 0xff000000 };
    drawShape(Skia, canvas, paint, spec, 0, 0, 0);
    expect(callsOf(calls, 'canvas.drawPath')).toHaveLength(0);
    expect(callsOf(calls, 'canvas.save')).toHaveLength(0);
  });

  test('path with malformed d (Skia throws, as on native) silently skips draw', () => {
    const { Skia, canvas, paint, calls } = createStubSkia();
    Skia.Path.MakeFromSVGString = () => {
      throw new Error('Could not parse SVG path');
    };
    const spec: ShapeSpec = { kind: 'path', d: 'NOT A VALID PATH', boundsR: 10, fill: 0xff000000 };
    expect(() => drawShape(Skia, canvas, paint, spec, 0, 0, 0)).not.toThrow();
    expect(callsOf(calls, 'canvas.drawPath')).toHaveLength(0);
    expect(callsOf(calls, 'canvas.save')).toHaveLength(0);
  });
});

describe('drawShape — ship composite', () => {
  test("ship draws engine → hull → weapons in order (painter's algorithm)", () => {
    const { calls } = record({
      kind: 'ship',
      hull: { kind: 'circle', r: 14, fill: 0xff336699 },
      weapons: [
        { kind: 'rect', w: 4, h: 8, fill: 0xff993300, ox: -8 },
        { kind: 'rect', w: 4, h: 8, fill: 0xff993300, ox: 8 },
      ],
      engine: { kind: 'square', size: 20, fill: 0xff000000 },
    });
    // engine = drawRect (square delegates to rect), hull = drawCircle, 2 weapon = 2× drawRect
    expect(calls.map((c) => c.method).filter((m) => m.startsWith('canvas.draw'))).toEqual([
      'canvas.drawRect',
      'canvas.drawCircle',
      'canvas.drawRect',
      'canvas.drawRect',
    ]);
  });

  test('ship engine paints at its ox/oy offset, not the hull centre (F016)', () => {
    const { calls } = record(
      {
        kind: 'ship',
        hull: { kind: 'circle', r: 14 },
        weapons: [],
        engine: { kind: 'square', size: 10, oy: 40 },
      },
      0,
      5,
      7,
    );
    // The engine is the only rect drawn here (no weapons, hull is a circle),
    // so its translate must land at (cx, cy + 40), not (cx, cy).
    const translate = calls.find((c) => c.method === 'canvas.translate');
    expect(translate?.args).toEqual([5, 47]);
  });

  test('ship engine glow emits a ring at the engine offset (F016)', () => {
    const { calls } = record({
      kind: 'ship',
      hull: { kind: 'circle', r: 14 },
      weapons: [],
      engine: {
        kind: 'square',
        size: 10,
        oy: 40,
        glow: { color: friendlyGlowArgb(), width: 3 },
      },
    });
    // Hull has no fill/stroke, so it draws nothing — the only drawCircle is
    // the engine's glow ring. gr = max(10,10)*0.6 = 6; ring = gr + 2.5 + 3/2 = 10.
    const drawCircles = callsOf(calls, 'canvas.drawCircle');
    expect(drawCircles).toHaveLength(1);
    expect(drawCircles[0]?.args).toEqual([0, 40, 10]);
  });

  test('ship with no weapons still emits engine + hull', () => {
    const { calls } = record({
      kind: 'ship',
      hull: { kind: 'circle', r: 14, fill: 0xff336699 },
      weapons: [],
      engine: { kind: 'square', size: 20, fill: 0xff000000 },
    });
    expect(callsOf(calls, 'canvas.drawRect')).toHaveLength(1);
    expect(callsOf(calls, 'canvas.drawCircle')).toHaveLength(1);
  });

  test('ship engine draws exactly what a rect of its size, offset, turn, paint and glow draws', () => {
    const paintAndPlace = {
      fill: RED,
      stroke: BLUE,
      strokeWidth: 3,
      ox: 4,
      oy: -9,
      rot: 0.4,
      glow: { color: GREEN, width: 2 },
    } as const;
    const asEngine = record(
      {
        kind: 'ship',
        hull: { kind: 'circle', r: 14 },
        weapons: [],
        engine: { kind: 'square', size: 12, ...paintAndPlace },
      },
      0.3,
      5,
      7,
    );
    const asRect = record({ kind: 'rect', w: 12, h: 12, ...paintAndPlace }, 0.3, 5, 7);
    expect(asRect.timeline.length).toBeGreaterThan(10);
    expect(asEngine.timeline).toEqual(asRect.timeline);
  });

  test('a ship draw creates no object of its own', () => {
    // Stubs that allocate nothing, so every cell counted below is drawShape's.
    const rect = {};
    const path = {};
    const Skia: ShapeDrawSkia = {
      Path: { Make: () => path, MakeFromSVGString: () => path },
      XYWHRect: () => rect,
    };
    const canvas: ShapeAtlasCanvas = {
      save() {},
      restore() {},
      translate() {},
      scale() {},
      rotate() {},
      clear() {},
      drawCircle() {},
      drawRect() {},
      drawPath() {},
    };
    const paint: ShapeAtlasPaint = { setColor() {}, setStyle() {}, setStrokeWidth() {} };
    const ship: ShapeSpec = {
      kind: 'ship',
      hull: { kind: 'circle', r: 14, fill: 0xff336699 },
      weapons: [{ kind: 'rect', w: 4, h: 8, fill: 0xff993300, ox: -8 }],
      engine: {
        kind: 'square',
        size: 20,
        fill: 0xff000000,
        stroke: 0xffffffff,
        oy: 12,
        glow: { color: friendlyGlowArgb(), width: 3 },
      },
    };
    let x = 0;
    const draw = (): void => drawShape(Skia, canvas, paint, ship, x++, 0, 0.1);
    for (let i = 0; i < 20_000; i++) draw();

    // Live JS cells of every type, read with no collection in between, so a cell
    // made by a call is still counted when nothing references it.
    const liveCells = (): number => {
      let total = 0;
      for (const count of Object.values(heapStats().objectTypeCounts)) total += count;
      return total;
    };
    const CALLS = 2_000;
    let fewest = Number.POSITIVE_INFINITY;
    for (let window = 0; window < 5; window++) {
      Bun.gc(true);
      const before = liveCells();
      for (let i = 0; i < CALLS; i++) draw();
      fewest = Math.min(fewest, liveCells() - before);
    }
    // One object per draw would be 2000; the two readings cost about 100 themselves.
    expect(fewest).toBeLessThan(CALLS / 4);
  });
});

describe('drawShape — glow halo', () => {
  test('a glow emits one extra drawCircle behind the body', () => {
    const { calls } = record({
      kind: 'circle',
      r: 10,
      fill: 0xff00ff00,
      glow: { color: friendlyGlowArgb(), width: 3 },
    });
    // 1 glow ring + 1 body = 2 drawCircle
    const drawCircles = callsOf(calls, 'canvas.drawCircle');
    expect(drawCircles).toHaveLength(2);
    // First is the glow, centred at r + 2.5 + 3/2
    expect(drawCircles[0]?.args).toEqual([0, 0, 14]);
  });

  test('applyFriendlyGlow paints one 3 px #6FA66B@0x40 stroke at r + 4', () => {
    const { canvas, paint, calls, paintCalls } = createStubSkia();
    applyFriendlyGlow(canvas, paint, 0, 0, 10);
    expect(calls).toEqual([{ method: 'canvas.drawCircle', args: [0, 0, 14] }]);
    expect(paintCalls).toEqual([
      { method: 'paint.setColor', args: argb(0x406fa66b) },
      { method: 'paint.setStyle', args: [1] },
      { method: 'paint.setStrokeWidth', args: [3] },
    ]);
  });

  test('applyHazardGlow paints two 0.5 px #E84B2A@0x99 strokes at r + 1 and r + 2', () => {
    const { canvas, paint, calls, paintCalls } = createStubSkia();
    applyHazardGlow(canvas, paint, 0, 0, 10);
    expect(calls).toEqual([
      { method: 'canvas.drawCircle', args: [0, 0, 11] },
      { method: 'canvas.drawCircle', args: [0, 0, 12] },
    ]);
    expect(paintCalls).toEqual([
      { method: 'paint.setColor', args: argb(0x99e84b2a) },
      { method: 'paint.setStyle', args: [1] },
      { method: 'paint.setStrokeWidth', args: [0.5] },
    ]);
  });

  test('{ color: hazardGlowArgb(), width: 1 } paints one 1 px ring at r + 3, not the two hazard rings', () => {
    const { calls, paintCalls } = record({
      kind: 'circle',
      r: 10,
      glow: { color: hazardGlowArgb(), width: 1 },
    });
    // inner edge r + 2.5, outer edge r + 3.5
    expect(calls).toEqual([{ method: 'canvas.drawCircle', args: [0, 0, 13] }]);
    expect(paintCalls).toEqual([
      { method: 'paint.setColor', args: argb(0x99e84b2a) },
      { method: 'paint.setStyle', args: [1] },
      { method: 'paint.setStrokeWidth', args: [1] },
    ]);
  });

  // The strings `glow` took before 0.5.0 no longer typecheck. Untyped code that
  // still passes one reads an undefined width, which paints nothing.
  test.each(['friendly', 'hazard'])(
    'an untyped glow: %p paints no ring and does not throw',
    (glow) => {
      const spec = { kind: 'circle', r: 10, fill: 0xff00ff00, glow } as unknown as ShapeSpec;
      const { calls, paintCalls } = record(spec);
      // only the body
      expect(calls).toEqual([{ method: 'canvas.drawCircle', args: [0, 0, 10] }]);
      expect(callsOf(paintCalls, 'paint.setStrokeWidth')).toHaveLength(0);
    },
  );
});

describe('drawShape — glow object form', () => {
  test('paints one stroke of the given colour and width, inner edge 2.5 px outside the body', () => {
    const { calls, paintCalls } = record({
      kind: 'circle',
      r: 10,
      glow: { color: 0x80ff00ff, width: 8 },
    });
    // ring centre = r + 2.5 + width/2 = 16.5; inner edge 12.5, outer edge 20.5
    expect(calls).toEqual([{ method: 'canvas.drawCircle', args: [0, 0, 16.5] }]);
    expect(paintCalls).toEqual([
      { method: 'paint.setColor', args: argb(0x80ff00ff) },
      { method: 'paint.setStyle', args: [1] },
      { method: 'paint.setStrokeWidth', args: [8] },
    ]);
  });

  test('draws at the spec offset, behind the body, using singleShapeRadius', () => {
    const { calls } = record(
      { kind: 'rect', w: 20, h: 10, fill: 0xff112233, ox: 3, oy: -4, glow: { color: 1, width: 1 } },
      0,
      100,
      100,
    );
    // gr = max(20,10)*0.6 = 12; ring = 12 + 2.5 + 0.5 = 15
    expect(calls[0]).toEqual({ method: 'canvas.drawCircle', args: [103, 96, 15] });
    expect(calls.map((c) => c.method)).toEqual([
      'canvas.drawCircle',
      'canvas.save',
      'canvas.translate',
      'canvas.drawRect',
      'canvas.restore',
    ]);
  });

  test('{ color: friendlyGlowArgb(), width: 3 } issues the same calls as applyFriendlyGlow', () => {
    const named = createStubSkia();
    applyFriendlyGlow(named.canvas, named.paint, 0, 0, 10);
    const themed = record({
      kind: 'circle',
      r: 10,
      glow: { color: friendlyGlowArgb(), width: 3 },
    });
    expect(named.calls).toHaveLength(1);
    expect(themed.calls).toEqual(named.calls);
    expect(themed.paintCalls).toEqual(named.paintCalls);
  });

  test.each([Number.NaN, -1, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'width %p paints no ring',
    (width) => {
      const { calls, paintCalls } = record({
        kind: 'circle',
        r: 10,
        fill: 0xff00ff00,
        glow: { color: 0xffffffff, width },
      });
      // only the body
      expect(calls).toEqual([{ method: 'canvas.drawCircle', args: [0, 0, 10] }]);
      expect(callsOf(paintCalls, 'paint.setStrokeWidth')).toHaveLength(0);
    },
  );

  test('applyGlow is exported for custom compositing and skips an invalid width', () => {
    const { canvas, paint, calls } = createStubSkia();
    applyGlow(canvas, paint, 5, 7, 10, 0xffffffff, 2);
    applyGlow(canvas, paint, 5, 7, 10, 0xffffffff, -2);
    expect(calls).toEqual([{ method: 'canvas.drawCircle', args: [5, 7, 13.5] }]);
  });
});

describe('color plumbing', () => {
  test('argbTo extracts ARGB into a Float32Array in [r,g,b,a] order, normalized', () => {
    const out = new Float32Array(4);
    argbTo(out, 0xff_80_40_20); // alpha=255, r=128, g=64, b=32
    expect(out[0]).toBeCloseTo(128 / 255, 5);
    expect(out[1]).toBeCloseTo(64 / 255, 5);
    expect(out[2]).toBeCloseTo(32 / 255, 5);
    expect(out[3]).toBeCloseTo(1, 5);
  });

  test('friendlyGlowArgb is safe-green at α=0.25', () => {
    expect(friendlyGlowArgb()).toBe(0x406fa66b);
  });

  test('hazardGlowArgb is hazard-orange at α=0.6', () => {
    expect(hazardGlowArgb()).toBe(0x99e84b2a);
  });

  test('hazardGlowArgb paints the colour its signed int32 form painted', () => {
    const painted = argb(hazardGlowArgb());
    expect(painted).toEqual([0xe8 / 255, 0x4b / 255, 0x2a / 255, 0x99 / 255].map(Math.fround));
    // 0x99e84b2a - 2^32: what the function returned while it left the sign bit set.
    expect(painted).toEqual(argb(-1712829654));
  });
});

describe('drawShape — fill/stroke epilogue', () => {
  const FILL = 0xff336699;
  const STROKE = 0x80ffcc00;

  /**
   * Paint state changes and `drawPath` in the one order `drawShape` issues them.
   * Every path the handle makes is a new object, and a `drawPath` records which
   * one it was given, counted from 0 in the order they were made.
   */
  function recordOrdered(spec: ShapeSpec): Call[] {
    const ordered: Call[] = [];
    const made: unknown[] = [];
    const makePath = (): unknown => {
      const path = { moveTo: () => {}, lineTo: () => {}, close: () => {}, addArc: () => {} };
      made.push(path);
      return path;
    };
    const canvas: ShapeAtlasCanvas = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {},
      clear: () => {},
      drawCircle: () => {},
      drawRect: () => {},
      drawPath: (path) => {
        ordered.push({ method: 'canvas.drawPath', args: [made.indexOf(path)] });
      },
    };
    const paint: ShapeAtlasPaint = {
      setColor: (c) => {
        ordered.push({ method: 'paint.setColor', args: [...c] });
      },
      setStyle: (s) => {
        ordered.push({ method: 'paint.setStyle', args: [s] });
      },
      setStrokeWidth: (w) => {
        ordered.push({ method: 'paint.setStrokeWidth', args: [w] });
      },
    };
    const Skia: ShapeDrawSkia = {
      Path: { Make: makePath, MakeFromSVGString: makePath },
      XYWHRect: (x, y, w, h) => ({ x, y, w, h }),
    };
    drawShape(Skia, canvas, paint, spec, 0, 0, 0);
    return ordered;
  }

  // Path 0 is the only one each body makes, so every draw below is of that one path.
  const fillCalls: Call[] = [
    { method: 'paint.setColor', args: argb(FILL) },
    { method: 'paint.setStyle', args: [0] },
    { method: 'canvas.drawPath', args: [0] },
  ];

  function strokeCalls(width: number): Call[] {
    return [
      { method: 'paint.setColor', args: argb(STROKE) },
      { method: 'paint.setStyle', args: [1] },
      { method: 'paint.setStrokeWidth', args: [width] },
      { method: 'canvas.drawPath', args: [0] },
    ];
  }

  const bodies: readonly ShapeSpec[] = [
    { kind: 'triangle', size: 10 },
    { kind: 'ngon', n: 6, r: 10 },
    { kind: 'star', points: 5, rOuter: 10, rInner: 4 },
    { kind: 'arc', r: 10, startAngle: 0, endAngle: Math.PI, sector: true },
    { kind: 'trapezoid', topW: 10, botW: 30, h: 20 },
    { kind: 'path', d: 'M 0 0 L 10 10 Z', boundsR: 14 },
  ];

  interface PaintCase {
    readonly name: string;
    readonly paint: { fill?: number; stroke?: number; strokeWidth?: number };
    readonly expected: readonly Call[];
  }

  const paints: readonly PaintCase[] = [
    { name: 'paints nothing without fill or stroke', paint: {}, expected: [] },
    { name: 'paints a fill only', paint: { fill: FILL }, expected: fillCalls },
    {
      name: 'strokes 1 wide when strokeWidth is omitted',
      paint: { stroke: STROKE },
      expected: strokeCalls(1),
    },
    {
      name: 'strokes at the given strokeWidth',
      paint: { stroke: STROKE, strokeWidth: 2.5 },
      expected: strokeCalls(2.5),
    },
    {
      name: 'paints fill, then a 1-wide stroke, on the same path',
      paint: { fill: FILL, stroke: STROKE },
      expected: [...fillCalls, ...strokeCalls(1)],
    },
    {
      name: 'paints fill, then a stroke of the given width, on the same path',
      paint: { fill: FILL, stroke: STROKE, strokeWidth: 4 },
      expected: [...fillCalls, ...strokeCalls(4)],
    },
  ];

  const cases = bodies.flatMap((body) =>
    paints.map(({ name, paint, expected }) => ({
      kind: body.kind,
      name,
      spec: { ...body, ...paint },
      expected,
    })),
  );

  test.each(cases)('$kind $name', ({ spec, expected }) => {
    expect(recordOrdered(spec)).toEqual([...expected]);
  });
});

describe('drawShape — path building across react-native-skia versions', () => {
  const FILL = 0xff336699;
  const STROKE = 0x80ffcc00;

  /**
   * A handle with `Skia.PathBuilder`. With `mutablePath` false it is shaped like
   * react-native-skia 2.14+, whose `Path.Make()` result has no mutators; with it
   * true, like 2.6 to 2.13, which still had them.
   */
  function createBuilderSkia(mutablePath: boolean): {
    Skia: ShapeDrawSkia;
    canvas: ShapeAtlasCanvas;
    paint: ShapeAtlasPaint;
    builderCalls: Call[];
    mutableCalls: Call[];
    detached: object[];
    drawn: unknown[];
    pathMakes: () => number;
  } {
    const builderCalls: Call[] = [];
    const mutableCalls: Call[] = [];
    const detached: object[] = [];
    const drawn: unknown[] = [];
    let pathMakeCount = 0;

    const builder = {
      moveTo: (x: number, y: number) => {
        builderCalls.push({ method: 'path.moveTo', args: [x, y] });
        return builder;
      },
      lineTo: (x: number, y: number) => {
        builderCalls.push({ method: 'path.lineTo', args: [x, y] });
        return builder;
      },
      close: () => {
        builderCalls.push({ method: 'path.close', args: [] });
        return builder;
      },
      addArc: (oval: unknown, startDeg: number, sweepDeg: number) => {
        builderCalls.push({ method: 'path.addArc', args: [oval, startDeg, sweepDeg] });
        return builder;
      },
      detach: () => {
        builderCalls.push({ method: 'builder.detach', args: [] });
        const path = { detachedPath: detached.length };
        detached.push(path);
        return path;
      },
    };

    const mutable = {
      moveTo: (x: number, y: number) => mutableCalls.push({ method: 'path.moveTo', args: [x, y] }),
      lineTo: (x: number, y: number) => mutableCalls.push({ method: 'path.lineTo', args: [x, y] }),
      close: () => mutableCalls.push({ method: 'path.close', args: [] }),
      addArc: (oval: unknown, startDeg: number, sweepDeg: number) =>
        mutableCalls.push({ method: 'path.addArc', args: [oval, startDeg, sweepDeg] }),
    };

    const canvas: ShapeAtlasCanvas = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {},
      clear: () => {},
      drawCircle: () => {},
      drawRect: () => {},
      drawPath: (path) => {
        drawn.push(path);
      },
    };
    const paint: ShapeAtlasPaint = {
      setColor: () => {},
      setStyle: () => {},
      setStrokeWidth: () => {},
    };

    const Skia: ShapeDrawSkia = {
      PathBuilder: { Make: () => builder },
      Path: {
        Make: () => {
          pathMakeCount++;
          return mutablePath ? mutable : {};
        },
        MakeFromSVGString: () => ({}),
      },
      XYWHRect: (x, y, w, h) => ({ x, y, w, h }),
    };

    return {
      Skia,
      canvas,
      paint,
      builderCalls,
      mutableCalls,
      detached,
      drawn,
      pathMakes: () => pathMakeCount,
    };
  }

  /** The path-building calls the mutable-path stub records for `spec`. */
  function mutablePathCalls(spec: ShapeSpec): Call[] {
    return record(spec).calls.filter((c) => c.method.startsWith('path.'));
  }

  const cases: readonly { name: string; spec: ShapeSpec; draws: number }[] = [
    {
      name: 'triangle',
      spec: { kind: 'triangle', size: 10, fill: FILL, stroke: STROKE },
      draws: 2,
    },
    { name: 'ngon', spec: { kind: 'ngon', n: 6, r: 10, fill: FILL, stroke: STROKE }, draws: 2 },
    {
      name: 'star',
      spec: { kind: 'star', points: 5, rOuter: 10, rInner: 4, fill: FILL, stroke: STROKE },
      draws: 2,
    },
    {
      name: 'polyline (no close)',
      spec: { kind: 'polyline', points: [0, 0, 5, 5, 10, 0, 5, -5], stroke: STROKE },
      draws: 1,
    },
    {
      name: 'open arc (no moveTo)',
      spec: { kind: 'arc', r: 20, startAngle: 0.25, endAngle: Math.PI / 2, stroke: STROKE },
      draws: 1,
    },
    {
      name: 'sector arc',
      spec: {
        kind: 'arc',
        r: 20,
        startAngle: 0,
        endAngle: Math.PI,
        sector: true,
        fill: FILL,
        stroke: STROKE,
      },
      draws: 2,
    },
    {
      name: 'annulus arc',
      spec: {
        kind: 'annulus',
        rOuter: 30,
        rInner: 20,
        startAngle: 0,
        endAngle: Math.PI,
        fill: FILL,
      },
      draws: 1,
    },
    {
      name: 'trapezoid',
      spec: { kind: 'trapezoid', topW: 10, botW: 30, h: 20, fill: FILL, stroke: STROKE },
      draws: 2,
    },
  ];

  test.each(cases)(
    '$name builds on PathBuilder when Path.Make() has no mutators (2.14+)',
    ({ spec, draws }) => {
      const stub = createBuilderSkia(false);
      expect(() => drawShape(stub.Skia, stub.canvas, stub.paint, spec, 0, 0, 0)).not.toThrow();

      const expected = mutablePathCalls(spec);
      expect(expected.length).toBeGreaterThan(0);
      expect(stub.builderCalls).toEqual([...expected, { method: 'builder.detach', args: [] }]);

      expect(stub.detached).toHaveLength(1);
      expect(stub.drawn).toHaveLength(draws);
      for (const path of stub.drawn) expect(path).toBe(stub.detached[0]);
      expect(stub.pathMakes()).toBe(0);
    },
  );

  test.each(cases)(
    '$name prefers PathBuilder over a mutable Path.Make() (2.6 to 2.13)',
    ({ spec, draws }) => {
      const stub = createBuilderSkia(true);
      drawShape(stub.Skia, stub.canvas, stub.paint, spec, 0, 0, 0);

      expect(stub.builderCalls).toEqual([
        ...mutablePathCalls(spec),
        { method: 'builder.detach', args: [] },
      ]);
      expect(stub.mutableCalls).toEqual([]);
      expect(stub.pathMakes()).toBe(0);
      expect(stub.drawn).toHaveLength(draws);
      for (const path of stub.drawn) expect(path).toBe(stub.detached[0]);
    },
  );

  test('kinds that build no path never touch PathBuilder or Path.Make', () => {
    const stub = createBuilderSkia(false);
    const specs: readonly ShapeSpec[] = [
      { kind: 'circle', r: 10, fill: FILL, glow: { color: hazardGlowArgb(), width: 1 } },
      { kind: 'ring', r: 10, stroke: STROKE },
      { kind: 'rect', w: 20, h: 10, fill: FILL },
      { kind: 'gradient-rect', w: 40, h: 10, colorA: FILL, colorB: STROKE, axis: 0 },
      { kind: 'annulus', rOuter: 30, rInner: 20, fill: FILL },
      { kind: 'path', d: 'M 0 0 L 10 10 Z', boundsR: 14, fill: FILL },
    ];
    for (const spec of specs) {
      drawShape(stub.Skia, stub.canvas, stub.paint, spec, 0, 0, 0);
    }
    expect(stub.builderCalls).toEqual([]);
    expect(stub.pathMakes()).toBe(0);
    // Only the SVG path reaches drawPath, and it is not a detached builder path.
    expect(stub.drawn).toHaveLength(1);
    expect(stub.detached).toHaveLength(0);
  });
});
