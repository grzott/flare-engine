/**
 * Shape atlas bake tests against a recording stub Skia: cell sizing and
 * placement, the 2048 px cell cap, the re-raster band, and instance draws
 * through a real `SpriteBatch`. Real pixels are covered on CanvasKit by
 * `packages/render-web/tests/web-shape-skia.test.ts`.
 */

import { describe, expect, test } from 'bun:test';
import { Renderer, SpriteBatch, type SpriteDrawCommand } from '@flare-engine/render';
import {
  bakeShapeAtlas,
  drawBakedShape,
  rebakeShapeAtlas,
  SHAPE_ATLAS_MAX_CELL,
  type ShapeAtlasSkia,
  shapeAtlasNeedsRebake,
} from '../src/atlas.js';
import { shapeBoundsBox } from '../src/bounds.js';
import { friendlyGlowArgb } from '../src/draw.js';
import type { ShapeSpec } from '../src/types.js';

interface Call {
  readonly method: string;
  readonly args: readonly number[];
}

interface Stub {
  readonly Skia: ShapeAtlasSkia;
  readonly calls: Call[];
  readonly surfaces: { w: number; h: number; disposed: boolean }[];
  readonly images: object[];
}

function createStubSkia(surfaceIsNull = false): Stub {
  const calls: Call[] = [];
  const surfaces: { w: number; h: number; disposed: boolean }[] = [];
  const images: object[] = [];
  const rec = (method: string, ...args: number[]): void => {
    calls.push({ method, args });
  };

  const paint = {
    setColor: (c: Float32Array) => rec('paint.setColor', ...c),
    setStyle: (s: number) => rec('paint.setStyle', s),
    setStrokeWidth: (w: number) => rec('paint.setStrokeWidth', w),
  };
  const path = {
    moveTo: () => {},
    lineTo: () => {},
    close: () => {},
    addArc: () => {},
  };
  const canvas = {
    save: () => rec('save'),
    restore: () => rec('restore'),
    translate: (x: number, y: number) => rec('translate', x, y),
    scale: (x: number, y: number) => rec('scale', x, y),
    rotate: (deg: number) => rec('rotate', deg),
    clear: (c: Float32Array) => rec('clear', ...c),
    drawCircle: (cx: number, cy: number, r: number) => rec('drawCircle', cx, cy, r),
    drawRect: () => rec('drawRect'),
    drawPath: () => rec('drawPath'),
  };

  const Skia: ShapeAtlasSkia = {
    Surface: {
      Make(w, h) {
        if (surfaceIsNull) return null;
        const record = { w, h, disposed: false };
        surfaces.push(record);
        return {
          getCanvas: () => canvas,
          makeImageSnapshot() {
            const image = { width: () => w, height: () => h, readPixels: () => null };
            images.push(image);
            return image;
          },
          dispose() {
            record.disposed = true;
          },
        };
      },
    },
    Paint: () => paint,
    Path: { Make: () => path, MakeFromSVGString: () => path },
    XYWHRect: (x, y, w, h) => ({ x, y, w, h }),
  };
  return { Skia, calls, surfaces, images };
}

const CIRCLE: ShapeSpec = { kind: 'circle', r: 10, fill: 0xffff0000 };
const RECT: ShapeSpec = { kind: 'rect', w: 40, h: 12, fill: 0xff00ff00, ox: 6 };
const RING: ShapeSpec = {
  kind: 'ring',
  r: 8,
  stroke: 0xff0000ff,
  strokeWidth: 2,
  glow: { color: friendlyGlowArgb(), width: 3 },
};

describe('bakeShapeAtlas — cells', () => {
  test('sizes each cell from shapeBoundsBox times the raster scale', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT, RING], 2);
    expect(atlas.cells).toHaveLength(3);
    // The anchor is the spec's origin inside the cell.
    // CIRCLE: r 10 plus the 2-unit margin is 24 units a side, origin centred.
    expect(atlas.cells[0]).toMatchObject({
      frame: { w: 48, h: 48 },
      scale: 2,
      width: 24,
      height: 24,
      anchorX: 0.5,
      anchorY: 0.5,
    });
    // RECT: 40x12 plus the margin is 44x16; ox 6 leaves the origin 16 units from the left edge.
    expect(atlas.cells[1]).toMatchObject({
      frame: { w: 88, h: 32 },
      scale: 2,
      width: 44,
      height: 16,
      anchorX: 16 / 44,
      anchorY: 0.5,
    });
    // RING: r 8 + 2 margin + 2 stroke + 5.5 glow reaches 17.5 units each way.
    expect(atlas.cells[2]).toMatchObject({
      frame: { w: 70, h: 70 },
      scale: 2,
      width: 35,
      height: 35,
      anchorX: 0.5,
      anchorY: 0.5,
    });
  });

  test('returns the { image, sheet } pair with one named frame per distinct spec', () => {
    const { Skia, images, surfaces } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT], 1);
    expect(atlas.image).toBe(images[0] as never);
    expect(atlas.sheet.frames).toEqual([atlas.cells[0]!.frame, atlas.cells[1]!.frame]);
    expect(atlas.sheet.frameMap.get('0')).toBe(0);
    expect(atlas.sheet.frameMap.get('1')).toBe(1);
    expect(surfaces).toEqual([{ w: atlas.width, h: atlas.height, disposed: true }]);
    expect(atlas.scale).toBe(1);
  });

  test('packs cells with the default 2 px gap and no overlap', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT, RING], 1);
    const [a, b, c] = atlas.cells.map((cell) => cell.frame);
    expect(a!.x).toBe(0);
    expect(b!.x).toBe(a!.w + 2);
    expect(c!.x).toBe(b!.x + b!.w + 2);
    expect(atlas.width).toBe(c!.x + c!.w);
    expect(atlas.height).toBe(Math.max(a!.h, b!.h, c!.h));
  });

  test('honours padding and maxWidth', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT], 1, { padding: 5, maxWidth: 40 });
    const [a, b] = atlas.cells.map((cell) => cell.frame);
    expect(b!.x).toBe(0);
    expect(b!.y).toBe(a!.h + 5);
    expect(atlas.padding).toBe(5);
    expect(atlas.maxWidth).toBe(40);
  });

  test('bakes a spec object that repeats only once', () => {
    const { Skia, calls } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT, CIRCLE], 1);
    expect(atlas.cells).toHaveLength(3);
    expect(atlas.cells[2]).toBe(atlas.cells[0]!);
    expect(atlas.sheet.frames).toHaveLength(2);
    expect(calls.filter((c) => c.method === 'drawCircle')).toHaveLength(1);
  });

  test('copies the spec list, so a later edit of the caller array cannot change a re-bake', () => {
    const { Skia } = createStubSkia();
    const specs: ShapeSpec[] = [CIRCLE];
    const atlas = bakeShapeAtlas(Skia, specs, 1);
    specs.push(RECT);
    expect(atlas.specs).toEqual([CIRCLE]);
  });

  test('an empty spec list bakes a 1x1 atlas with no cells', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [], 1);
    expect(atlas.cells).toHaveLength(0);
    expect(atlas.width).toBe(1);
    expect(atlas.height).toBe(1);
  });
});

interface PaintedCircle {
  /** Index of the distinct spec whose cell was being drawn. */
  readonly cell: number;
  /** Atlas-pixel extents of the circle, its stroke included. */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * Replays a bake's recorded calls into the atlas-pixel extents of every
 * `drawCircle`. A rotation is ignored: `drawShape` only ever draws a circle
 * about the pivot it rotates on.
 */
function paintedCircles(calls: readonly Call[]): PaintedCircle[] {
  const circles: PaintedCircle[] = [];
  const stack: { tx: number; ty: number; s: number }[] = [];
  let tx = 0;
  let ty = 0;
  let s = 1;
  let stroked = false;
  let strokeWidth = 0;
  let cell = -1;
  for (const { method, args } of calls) {
    const a = args[0] ?? 0;
    const b = args[1] ?? 0;
    if (method === 'save') {
      if (stack.length === 0) cell++;
      stack.push({ tx, ty, s });
    } else if (method === 'restore') {
      const top = stack.pop();
      if (top !== undefined) ({ tx, ty, s } = top);
    } else if (method === 'translate') {
      tx += a * s;
      ty += b * s;
    } else if (method === 'scale') {
      s *= a;
    } else if (method === 'paint.setStyle') {
      stroked = a === 1;
    } else if (method === 'paint.setStrokeWidth') {
      strokeWidth = a;
    } else if (method === 'drawCircle') {
      const reach = ((args[2] ?? 0) + (stroked ? strokeWidth / 2 : 0)) * s;
      const cx = tx + a * s;
      const cy = ty + b * s;
      circles.push({
        cell,
        minX: cx - reach,
        minY: cy - reach,
        maxX: cx + reach,
        maxY: cy + reach,
      });
    }
  }
  return circles;
}

describe('bakeShapeAtlas — a cell holds its whole glow ring', () => {
  const GLOW = { color: 0xffff0000, width: 4 };
  const SMALL: ShapeSpec = { kind: 'circle', r: 3, fill: 0xff00ff00 };

  test('a glowing triangle gets a cell as wide and tall as its ring, not its body', () => {
    const { Skia } = createStubSkia();
    const hull: ShapeSpec = {
      kind: 'triangle',
      size: 28,
      fill: 0xff0000ff,
      glow: { color: 0xffff0000, width: 3 },
    };
    // The ring is a circle about the origin: 28 + 2.5 + 3 out, plus the 2-unit margin.
    const cell = bakeShapeAtlas(Skia, [hull, SMALL], 1).cells[0]!;
    expect(cell).toMatchObject({
      frame: { w: 71, h: 71 },
      width: 71,
      height: 71,
      anchorX: 0.5,
      anchorY: 0.5,
    });
    // The hitbox helper still reports the body's own extents.
    const box = shapeBoundsBox([hull]);
    expect(box.maxX - box.minX).toBeCloseTo(48.6, 10);
    expect(box.maxY - box.minY).toBeCloseTo(54.2, 10);
  });

  test('a glowing bar gets a square cell around its ring', () => {
    const { Skia } = createStubSkia();
    const bar: ShapeSpec = { kind: 'rect', w: 100, h: 10, fill: 0xff0000ff, glow: GLOW };
    // singleShapeRadius is 60: 60 + 2.5 + 4 + 2 each way.
    expect(bakeShapeAtlas(Skia, [bar], 1).cells[0]).toMatchObject({
      frame: { w: 137, h: 137 },
      anchorX: 0.5,
      anchorY: 0.5,
    });
  });

  test('a round kind keeps the cell it had', () => {
    const { Skia } = createStubSkia();
    const disc: ShapeSpec = { kind: 'circle', r: 10.1, fill: 0xff0000ff, glow: GLOW, ox: 3 };
    const box = shapeBoundsBox([disc]);
    const cell = bakeShapeAtlas(Skia, [disc], 3).cells[0]!;
    expect(cell.frame.w).toBe(Math.ceil((box.maxX - box.minX) * 3));
    expect(cell.frame.h).toBe(Math.ceil((box.maxY - box.minY) * 3));
    expect(cell.anchorX * cell.width).toBeCloseTo(-box.minX, 9);
  });

  const ship: ShapeSpec = {
    kind: 'ship',
    hull: { kind: 'triangle', size: 20, fill: 0xffffffff, oy: -10, glow: GLOW },
    weapons: [{ kind: 'rect', w: 6, h: 30, fill: 0xffffffff, ox: 30, oy: 5, glow: GLOW }],
    engine: { kind: 'square', size: 12, fill: 0xffffffff, oy: 22, glow: GLOW },
  };
  const glowing: readonly { name: string; spec: ShapeSpec }[] = [
    { name: 'rect', spec: { kind: 'rect', w: 100, h: 10, fill: 0xffffffff, glow: GLOW } },
    { name: 'offset rect', spec: { kind: 'rect', w: 8, h: 60, ox: -9, oy: 4, glow: GLOW } },
    {
      name: 'gradient-rect',
      spec: { kind: 'gradient-rect', w: 50, h: 6, colorA: 0, colorB: 0, axis: 0, glow: GLOW },
    },
    { name: 'triangle', spec: { kind: 'triangle', size: 28, fill: 0xffffffff, glow: GLOW } },
    { name: 'rotated triangle', spec: { kind: 'triangle', size: 28, rot: 0.7, glow: GLOW } },
    { name: 'ngon', spec: { kind: 'ngon', n: 3, r: 12, fill: 0xffffffff, glow: GLOW } },
    { name: 'star', spec: { kind: 'star', points: 5, rOuter: 12, rInner: 5, glow: GLOW } },
    { name: 'polyline', spec: { kind: 'polyline', points: [0, 0, 40, 0], glow: GLOW } },
    { name: 'trapezoid', spec: { kind: 'trapezoid', topW: 4, botW: 60, h: 8, glow: GLOW } },
    { name: 'circle', spec: { kind: 'circle', r: 9, fill: 0xffffffff, glow: GLOW } },
    { name: 'arc', spec: { kind: 'arc', r: 9, startAngle: 0, endAngle: 1, glow: GLOW } },
    { name: 'ship with glowing parts', spec: ship },
    { name: 'ship with a glow of its own', spec: { ...ship, ox: 4, glow: GLOW } },
  ];

  test.each(glowing)('$name: every ring is 2 units clear of its own cell edge', ({ spec }) => {
    const { Skia, calls } = createStubSkia();
    const scale = 1.5;
    const atlas = bakeShapeAtlas(Skia, [SMALL, spec, SMALL], scale, { maxWidth: 4096 });
    const frame = atlas.cells[1]!.frame;
    const rings = paintedCircles(calls).filter((c) => c.cell === 1);
    expect(rings.length).toBeGreaterThan(0);
    const clear = 2 * scale - 1e-9;
    for (const ring of rings) {
      expect(ring.minX - frame.x).toBeGreaterThanOrEqual(clear);
      expect(ring.minY - frame.y).toBeGreaterThanOrEqual(clear);
      expect(frame.x + frame.w - ring.maxX).toBeGreaterThanOrEqual(clear);
      expect(frame.y + frame.h - ring.maxY).toBeGreaterThanOrEqual(clear);
    }
  });

  test('a glow whose width paints no ring adds nothing to the cell', () => {
    const { Skia } = createStubSkia();
    const plain: ShapeSpec = { kind: 'rect', w: 100, h: 10, fill: 0xffffffff };
    const unpainted: ShapeSpec = { ...plain, glow: { color: 0xffff0000, width: Number.NaN } };
    const [a, b] = bakeShapeAtlas(Skia, [plain, unpainted], 1).cells;
    expect(b!.frame.w).toBe(a!.frame.w);
    expect(b!.frame.h).toBe(a!.frame.h);
  });
});

describe('bakeShapeAtlas — a cell holds the mitered corners of a stroke', () => {
  const STROKE = 0xffff0000;

  /** How far the cell reaches above and to the left of the spec origin, in spec units. */
  function reach(spec: ShapeSpec): { up: number; left: number } {
    const { Skia } = createStubSkia();
    const cell = bakeShapeAtlas(Skia, [spec], 1).cells[0]!;
    return { up: cell.anchorY * cell.height, left: cell.anchorX * cell.width };
  }

  /** The cell reaches exactly as far as `shapeBoundsBox` does: nothing was added for a miter. */
  function expectBodyCell(spec: ShapeSpec): void {
    const box = shapeBoundsBox([spec]);
    expect(reach(spec).up).toBeCloseTo(-box.minY, 9);
    expect(reach(spec).left).toBeCloseTo(-box.minX, 9);
  }

  test('triangle: the apex miter of a thick stroke is inside, 2 units clear', () => {
    const spec: ShapeSpec = { kind: 'triangle', size: 20, stroke: STROKE, strokeWidth: 10 };
    // The apex half-angle is atan(0.6 / 1.4), so the tip is 5 / sin of it past the vertex.
    const tip = 20 + 5 / Math.sin(Math.atan(0.6 / 1.4));
    expect(tip).toBeCloseTo(32.69, 2);
    expect(reach(spec).up).toBeGreaterThanOrEqual(tip + 2 - 1e-9);
    expect(reach(spec).up).toBeLessThan(tip + 3);
    // shapeBoundsBox keeps its value, which stops short of the tip.
    expect(shapeBoundsBox([spec]).minY).toBe(-27);
  });

  test('star: a sharp point of a thick stroke is inside', () => {
    const spec: ShapeSpec = {
      kind: 'star',
      points: 5,
      rOuter: 20,
      rInner: 8,
      stroke: STROKE,
      strokeWidth: 6,
    };
    const step = Math.PI / 5;
    const half = Math.atan2(8 * Math.sin(step), 20 - 8 * Math.cos(step));
    const tip = 20 + 3 / Math.sin(half);
    expect(tip).toBeCloseTo(29.14, 2);
    expect(reach(spec).up).toBeGreaterThanOrEqual(tip + 2);
  });

  test('ngon: the reach follows the corner angle, so a hexagon barely grows and a 3-gon does', () => {
    const hexagon: ShapeSpec = { kind: 'ngon', n: 6, r: 10, stroke: STROKE, strokeWidth: 6 };
    // Tip 3 / cos(30°) past the vertex, plus the 2-unit margin.
    expect(reach(hexagon).up).toBeCloseTo(10 + 3 / Math.cos(Math.PI / 6) + 2, 9);
    const threeGon: ShapeSpec = { kind: 'ngon', n: 3, r: 10, stroke: STROKE, strokeWidth: 6 };
    expect(reach(threeGon).up).toBeCloseTo(10 + 6 + 2, 9);
  });

  test.each<ShapeSpec>([
    { kind: 'trapezoid', topW: 0, botW: 30, h: 20, stroke: STROKE, strokeWidth: 6 },
    { kind: 'path', d: 'M 0 -10 L 3 10 L -3 10 Z', boundsR: 11, stroke: STROKE, strokeWidth: 6 },
  ])('$kind: the cell allows for the longest miter, twice the stroke width', (spec) => {
    const body = { ...spec, stroke: undefined };
    expect(reach(spec).up).toBeCloseTo(reach(body).up + 12, 9);
    expect(reach(spec).left).toBeCloseTo(reach(body).left + 12, 9);
  });

  test('polyline: a sharp bend of a thick stroke is inside', () => {
    const spec: ShapeSpec = {
      kind: 'polyline',
      points: [-3, 10, 0, -10, 3, 10],
      stroke: STROKE,
      strokeWidth: 6,
    };
    // The bend at (0, -10) can throw its miter twice the stroke width past the vertex.
    expect(reach(spec).up).toBeCloseTo(10 + 12 + 2, 9);
  });

  test('polyline: two points have no corner, so a thick stroke adds nothing', () => {
    expectBodyCell({ kind: 'polyline', points: [-20, 0, 20, 0], stroke: STROKE, strokeWidth: 6 });
    expectBodyCell({ kind: 'polyline', points: [-20, -7, 20, 9], strokeWidth: 12, rot: 0.7 });
    // A fifth number is a third point, at y 0: drawShape draws the bend.
    const bent: ShapeSpec = { kind: 'polyline', points: [-3, 10, 0, -10, 3], strokeWidth: 6 };
    expect(reach(bent).up).toBeCloseTo(10 + 12 + 2, 9);
  });

  test('trapezoid: with four real sides, the reach follows their slant', () => {
    // Sides 45° off the base. The tip of a lower corner is 5 / tan(22.5°) past it sideways.
    const spec: ShapeSpec = {
      kind: 'trapezoid',
      topW: 10,
      botW: 50,
      h: 20,
      stroke: STROKE,
      strokeWidth: 10,
    };
    // A rectangle: its miters are square, and the per-axis box already holds them.
    expectBodyCell({ ...spec, topW: 30, botW: 30, strokeWidth: 4 });
    expect(reach(spec).left).toBeCloseTo(25 + 5 / Math.tan(Math.PI / 8) + 2, 9);
    expect(reach({ ...spec, topW: 50, botW: 10 }).left).toBeCloseTo(reach(spec).left, 9);
    // Turned, the cell is radial, and the tip is 5 / sin(22.5°) from its vertex.
    expect(reach({ ...spec, rot: 1 }).left).toBeCloseTo(37.5 + 5 / Math.sin(Math.PI / 8) + 2, 9);
    // A slant sharper than the miter limit is bevelled; the cell keeps the limit's bound.
    const flat: ShapeSpec = { ...spec, topW: 4, botW: 60, h: 8, strokeWidth: 6 };
    expect(reach(flat).left).toBeCloseTo(30 + 12 + 2, 9);
  });

  test('trapezoid: a side under a unit long counts as an apex of any angle', () => {
    const spec: ShapeSpec = {
      kind: 'trapezoid',
      topW: 0.5,
      botW: 30,
      h: 40,
      stroke: STROKE,
      strokeWidth: 8,
    };
    expect(reach(spec).up).toBeCloseTo(20 + 16 + 2, 9);
    expect(reach({ ...spec, topW: 30, botW: -4 }).up).toBeCloseTo(20 + 16 + 2, 9);
  });

  test('rect: turned, the corner of a stroke wider than the rect is inside', () => {
    const spec: ShapeSpec = {
      kind: 'rect',
      w: 20,
      h: 20,
      stroke: STROKE,
      strokeWidth: 30,
      rot: Math.PI / 4,
    };
    // The outer corner of the stroke is that of a 50 by 50 square.
    const corner = Math.hypot(25, 25);
    expect(reach(spec).up).toBeCloseTo(corner + 2, 9);
    expect(shapeBoundsBox([spec]).minY).toBe(-32);
    // A stroke the radial cell already holds adds nothing.
    expectBodyCell({ ...spec, strokeWidth: 4 });
    expectBodyCell({ ...spec, w: 30, h: 8, strokeWidth: 20, rot: 0.3 });
  });

  test('ship: a turned engine holds the corner of a stroke wider than it is', () => {
    const corner = Math.hypot(25, 25);
    const engine = { kind: 'square', size: 20, stroke: STROKE, strokeWidth: 30 } as const;
    const hull = { kind: 'circle', r: 2 } as const;
    const own: ShapeSpec = { kind: 'ship', hull, weapons: [], engine: { ...engine, rot: 1 } };
    const whole: ShapeSpec = { kind: 'ship', hull, weapons: [], engine, rot: 1 };
    expect(reach(own).up).toBeGreaterThanOrEqual(corner + 2);
    expect(reach(whole).up).toBeCloseTo(reach(own).up, 9);
    // Unturned, the engine's own box holds its square corners.
    expectBodyCell({ kind: 'ship', hull, weapons: [], engine });
  });

  test('arc: a stroked sector holds the miter at its centre and the corners at the ends of its arc', () => {
    const base = { kind: 'arc', r: 5, startAngle: 0.3, sector: true, stroke: STROKE } as const;
    // A 40° wedge: the centre's miter tip is 5 / sin(20°) from the centre, past the arc.
    const wedge: ShapeSpec = { ...base, endAngle: 0.3 + (40 * Math.PI) / 180, strokeWidth: 10 };
    const tip = 5 / Math.sin((20 * Math.PI) / 180);
    expect(tip).toBeCloseTo(14.62, 2);
    expect(reach(wedge).up).toBeCloseTo(tip + 2, 9);
    expect(reach({ ...wedge, startAngle: wedge.endAngle, endAngle: 0.3 }).up).toBeCloseTo(
      tip + 2,
      9,
    );
    // A half disc: each end of the arc is a square corner, 13 out and 8 along.
    const half: ShapeSpec = { ...base, endAngle: 0.3 + Math.PI, strokeWidth: 16 };
    expect(reach(half).up).toBeCloseTo(Math.hypot(13, 8) + 2, 9);
    // Without `sector` nothing joins, and a full turn has no corner.
    expectBodyCell({ ...wedge, sector: false });
    expectBodyCell({ ...wedge, startAngle: 0, endAngle: Math.PI * 2 });
    // A thin stroke stays inside the margin it already had.
    expectBodyCell({ ...wedge, strokeWidth: 2 });
  });

  test('a stroke of 1 changes no cell', () => {
    const specs: readonly ShapeSpec[] = [
      { kind: 'triangle', size: 20, stroke: STROKE },
      { kind: 'star', points: 5, rOuter: 20, rInner: 8, stroke: STROKE },
      { kind: 'ngon', n: 6, r: 10, stroke: STROKE },
      { kind: 'polyline', points: [-3, 10, 0, -10, 3, 10], stroke: STROKE },
      { kind: 'trapezoid', topW: 0, botW: 30, h: 20, stroke: STROKE },
    ];
    for (const spec of specs) expectBodyCell(spec);
  });

  test('a corner that is not stroked, or is square, adds nothing', () => {
    const specs: readonly ShapeSpec[] = [
      { kind: 'triangle', size: 20, fill: STROKE, strokeWidth: 10 },
      { kind: 'rect', w: 20, h: 10, stroke: STROKE, strokeWidth: 10 },
      { kind: 'circle', r: 10, stroke: STROKE, strokeWidth: 10 },
    ];
    for (const spec of specs) expectBodyCell(spec);
  });
});

describe('bakeShapeAtlas — drawing', () => {
  test('clears to transparent, then draws each spec at its cell origin under the raster scale', () => {
    const { Skia, calls } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RING], 3);
    expect(calls[0]).toEqual({ method: 'clear', args: [0, 0, 0, 0] });

    const canvasCalls = calls.filter((c) => !c.method.startsWith('paint.'));
    const second = atlas.cells[1]!;
    const box = shapeBoundsBox([CIRCLE]);
    expect(canvasCalls.slice(1, 6)).toEqual([
      { method: 'save', args: [] },
      { method: 'translate', args: [-box.minX * 3, -box.minY * 3] },
      { method: 'scale', args: [3, 3] },
      { method: 'drawCircle', args: [0, 0, 10] },
      { method: 'restore', args: [] },
    ]);
    const ringBox = shapeBoundsBox([RING]);
    expect(canvasCalls[7]).toEqual({
      method: 'translate',
      args: [second.frame.x - ringBox.minX * 3, second.frame.y - ringBox.minY * 3],
    });
  });

  test('bakes the real fill, stroke and glow colours', () => {
    const { Skia, calls } = createStubSkia();
    bakeShapeAtlas(Skia, [RING], 1);
    const colours = calls.filter((c) => c.method === 'paint.setColor').map((c) => c.args);
    // Friendly glow ring first, then the ring's own stroke.
    expect(colours).toHaveLength(2);
    expect(colours[0]![1]).toBeCloseTo(0xa6 / 255);
    expect(colours[1]).toEqual([0, 0, 1, 1]);
  });

  test('throws on a raster scale that is not a positive finite number', () => {
    const { Skia } = createStubSkia();
    for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => bakeShapeAtlas(Skia, [CIRCLE], scale)).toThrow(/raster scale/);
    }
  });

  test('throws when Skia.Surface.Make returns null', () => {
    const { Skia } = createStubSkia(true);
    expect(() => bakeShapeAtlas(Skia, [CIRCLE], 1)).toThrow(/Surface\.Make returned null/);
  });

  test('throws the same error when Skia.Surface.Make throws', () => {
    const { Skia } = createStubSkia();
    Skia.Surface.Make = () => {
      throw new Error('no surface');
    };
    expect(() => bakeShapeAtlas(Skia, [CIRCLE], 1)).toThrow(
      /^bakeShapeAtlas: Skia\.Surface\.Make returned null for \d+x\d+$/,
    );
  });

  test('skips a path whose d makes MakeFromSVGString throw, and bakes the other shapes', () => {
    const { Skia, calls } = createStubSkia();
    const parsed = {};
    Skia.Path.MakeFromSVGString = (d) => {
      if (d === 'NOT A VALID PATH') throw new Error('Could not parse SVG path');
      return parsed;
    };
    const malformed: ShapeSpec = {
      kind: 'path',
      d: 'NOT A VALID PATH',
      boundsR: 6,
      fill: 0xffffffff,
    };
    const wellFormed: ShapeSpec = {
      kind: 'path',
      d: 'M 0 0 L 4 4 Z',
      boundsR: 6,
      fill: 0xffffffff,
    };

    const atlas = bakeShapeAtlas(Skia, [CIRCLE, malformed, wellFormed, RECT], 1);

    // The malformed path keeps its cell, which stays transparent.
    expect(atlas.cells).toHaveLength(4);
    const drawn = calls.map((c) => c.method).filter((m) => m.startsWith('draw'));
    expect(drawn).toEqual(['drawCircle', 'drawPath', 'drawRect']);
    // Every cell's save is restored, the skipped one included.
    expect(calls.filter((c) => c.method === 'save')).toHaveLength(
      calls.filter((c) => c.method === 'restore').length,
    );
  });
});

describe('bakeShapeAtlas — react-native-skia 3 module', () => {
  // The exported handle type declares the v2 name, so a v3-shaped handle is cast to it.
  function v3Skia(stub: Stub, fails: boolean): ShapeAtlasSkia {
    const { Surface, ...rest } = stub.Skia;
    return {
      ...rest,
      Surface: {
        MakeRaster(w: number, h: number) {
          if (fails) throw new Error('no surface');
          return Surface.Make(w, h);
        },
      },
    } as unknown as ShapeAtlasSkia;
  }

  test('bakes into the surface Surface.MakeRaster returns when Make is absent', () => {
    const stub = createStubSkia();
    const atlas = bakeShapeAtlas(v3Skia(stub, false), [CIRCLE], 1);
    expect(stub.surfaces).toEqual([{ w: atlas.width, h: atlas.height, disposed: true }]);
    expect(atlas.image).toBe(stub.images[0] as typeof atlas.image);
    expect(stub.calls.filter((c) => c.method === 'drawCircle')).toHaveLength(1);
  });

  test('throws the same error when Surface.MakeRaster throws', () => {
    const stub = createStubSkia();
    expect(() => bakeShapeAtlas(v3Skia(stub, true), [CIRCLE], 1)).toThrow(
      /^bakeShapeAtlas: Skia\.Surface\.Make returned null for \d+x\d+$/,
    );
  });
});

describe('bakeShapeAtlas — 2048 px cell cap', () => {
  const BIG: ShapeSpec = { kind: 'rect', w: 1000, h: 100, fill: 0xffffffff };

  test('a cell that would exceed the cap is baked at a lower scale of its own', () => {
    const { Skia, calls } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [BIG, CIRCLE], 4);
    const box = shapeBoundsBox([BIG]);
    const [big, small] = atlas.cells;

    expect(SHAPE_ATLAS_MAX_CELL).toBe(2048);
    expect(big!.frame.w).toBe(2048);
    expect(big!.scale).toBeCloseTo(2048 / (box.maxX - box.minX));
    expect(big!.scale).toBeLessThan(4);
    // Height follows the same reduced scale, so the cell keeps its aspect.
    expect(big!.frame.h).toBe(Math.ceil((box.maxY - box.minY) * big!.scale));
    // The logical size is unchanged: an instance draws as large as an uncapped one.
    expect(big!.width).toBeCloseTo(box.maxX - box.minX);
    expect(calls).toContainEqual({ method: 'scale', args: [big!.scale, big!.scale] });

    // Other cells keep the requested scale, and the atlas reports it.
    expect(small!.scale).toBe(4);
    expect(atlas.scale).toBe(4);
  });

  test('caps on the taller axis too', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [{ kind: 'rect', w: 10, h: 3000, fill: 0xffffffff }], 1);
    expect(atlas.cells[0]!.frame.h).toBe(2048);
    expect(atlas.cells[0]!.frame.w).toBeLessThan(20);
  });

  test('a cell exactly at the cap is not rescaled', () => {
    const { Skia } = createStubSkia();
    const spec: ShapeSpec = { kind: 'rect', w: 1020, h: 10, fill: 0xffffffff };
    const box = shapeBoundsBox([spec]);
    expect(box.maxX - box.minX).toBe(1024);
    const atlas = bakeShapeAtlas(Skia, [spec], 2);
    expect(atlas.cells[0]!.frame.w).toBe(2048);
    expect(atlas.cells[0]!.scale).toBe(2);
  });
});

describe('re-raster band', () => {
  test('a scale inside 0.75x to 1.5x of the baked scale needs no re-bake', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE], 2);
    for (const scale of [1.5, 1.6, 2, 2.9, 3]) {
      expect(shapeAtlasNeedsRebake(atlas, scale)).toBe(false);
    }
  });

  test('a scale outside the band needs one', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE], 2);
    for (const scale of [0.5, 1.49, 3.01, 8]) {
      expect(shapeAtlasNeedsRebake(atlas, scale)).toBe(true);
    }
  });

  test('a scale that is not a positive finite number never asks for a re-bake', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE], 2);
    for (const scale of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(shapeAtlasNeedsRebake(atlas, scale)).toBe(false);
    }
  });

  test('rebakeShapeAtlas returns the same atlas inside the band without touching Skia', () => {
    const { Skia, surfaces } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT], 2);
    expect(rebakeShapeAtlas(Skia, atlas, 1.5)).toBe(atlas);
    expect(rebakeShapeAtlas(Skia, atlas, 3)).toBe(atlas);
    expect(surfaces).toHaveLength(1);
  });

  test('rebakeShapeAtlas bakes the same specs and options at the new scale outside the band', () => {
    const { Skia, surfaces } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT], 1, { padding: 6, maxWidth: 512 });
    const next = rebakeShapeAtlas(Skia, atlas, 2);

    expect(next).not.toBe(atlas);
    expect(surfaces).toHaveLength(2);
    expect(next.scale).toBe(2);
    expect(next.specs).toEqual([CIRCLE, RECT]);
    expect(next.padding).toBe(6);
    expect(next.maxWidth).toBe(512);
    expect(next.image).not.toBe(atlas.image);
    expect(next.cells[0]!.frame.w).toBe(atlas.cells[0]!.frame.w * 2);
    // The logical size and anchor are scale-independent, so instance draws need no change.
    expect(next.cells[0]!.width).toBe(atlas.cells[0]!.width);
    expect(next.cells[0]!.anchorX).toBeCloseTo(atlas.cells[0]!.anchorX);
    // The band now follows the new baked scale.
    expect(shapeAtlasNeedsRebake(next, 3)).toBe(false);
    expect(shapeAtlasNeedsRebake(atlas, 3)).toBe(true);
  });

  test('a downward re-bake keeps each spec origin even when the cell size rounds differently', () => {
    const { Skia } = createStubSkia();
    // Non-whole bounds: each bake rounds its cell up to whole pixels at its own scale.
    const ODD: ShapeSpec = { kind: 'rect', w: 2.01, h: 1.37, fill: 0xffffffff, ox: 0.3 };
    const atlas = bakeShapeAtlas(Skia, [ODD], 4);
    const next = rebakeShapeAtlas(Skia, atlas, 1);
    const before = atlas.cells[0]!;
    const after = next.cells[0]!;

    expect(next).not.toBe(atlas);
    // The origin offset inside the cell, in spec units, is exactly the spec's -minX / -minY.
    expect(after.anchorX * after.width).toBeCloseTo(before.anchorX * before.width, 9);
    expect(after.anchorY * after.height).toBeCloseTo(before.anchorY * before.height, 9);
    // The cell itself may grow by the coarser bake's rounding margin, never shrink below the spec.
    expect(after.width).toBeGreaterThanOrEqual(before.width - 1e-9);
    expect(after.height).toBeGreaterThanOrEqual(before.height - 1e-9);
  });
});

describe('drawBakedShape', () => {
  function flushed(batch: SpriteBatch, renderer?: Renderer): SpriteDrawCommand[][] {
    const runs: SpriteDrawCommand[][] = [];
    batch.flush((_image, commands) => {
      runs.push(commands.map((c) => ({ ...c })));
    }, renderer);
    return runs;
  }

  test('N baked entities of mixed specs, rotations and scales draw in one run', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT, RING], 2);
    const batch = new SpriteBatch();
    const renderer = new Renderer();

    const N = 500;
    for (let i = 0; i < N; i++) {
      drawBakedShape(batch, atlas, i % 3, i * 3, i * 2, i * 0.1, 0.5 + (i % 4) * 0.5);
    }
    const runs = flushed(batch, renderer);

    expect(renderer.stats.drawCalls).toBe(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveLength(N);
    expect(runs[0]!.every((c) => c.image === atlas.image && !c.stretch)).toBe(true);
  });

  test('coloured instances also share one run, whatever their colours and alphas', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT], 1);
    const batch = new SpriteBatch();
    const renderer = new Renderer();
    for (let i = 0; i < 64; i++) {
      drawBakedShape(batch, atlas, i % 2, i, i, 0, 1, 0xff000000 | (i * 1000), 1 - i / 100);
    }
    batch.flush(() => {}, renderer);
    expect(renderer.stats.drawCalls).toBe(1);
  });

  test('two atlases draw in one run per atlas image', () => {
    const { Skia } = createStubSkia();
    const a = bakeShapeAtlas(Skia, [CIRCLE], 1);
    const b = bakeShapeAtlas(Skia, [RECT], 1);
    const batch = new SpriteBatch();
    const renderer = new Renderer();
    for (let i = 0; i < 10; i++) drawBakedShape(batch, a, 0, i, 0);
    for (let i = 0; i < 10; i++) drawBakedShape(batch, b, 0, i, 0);
    batch.flush(() => {}, renderer);
    expect(renderer.stats.drawCalls).toBe(2);
  });

  test('places the spec origin at (x, y) and scales the logical size uniformly', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [RECT], 2);
    const cell = atlas.cells[0]!;
    const batch = new SpriteBatch();
    drawBakedShape(batch, atlas, 0, 100, 50, 0.7, 3);
    const cmd = flushed(batch)[0]![0]!;

    expect(cmd.srcX).toBe(cell.frame.x);
    expect(cmd.srcY).toBe(cell.frame.y);
    expect(cmd.srcW).toBe(cell.frame.w);
    expect(cmd.srcH).toBe(cell.frame.h);
    expect(cmd.dstW).toBeCloseTo(cell.width * 3);
    expect(cmd.dstH).toBeCloseTo(cell.height * 3);
    // Uniform: both axes share one source-to-destination ratio.
    expect(cmd.dstW / cmd.srcW).toBeCloseTo(cmd.dstH / cmd.srcH);
    // The anchor point, which is the spec origin, lands on (x, y).
    expect(cmd.dstX + cmd.anchorX * cmd.dstW).toBeCloseTo(100);
    expect(cmd.dstY + cmd.anchorY * cmd.dstH).toBeCloseTo(50);
    expect(cmd.rotation).toBe(0.7);
    expect(cmd.alpha).toBe(1);
  });

  test('a capped cell draws at the same logical size as an uncapped one', () => {
    const { Skia } = createStubSkia();
    const spec: ShapeSpec = { kind: 'rect', w: 1000, h: 100, fill: 0xffffffff };
    const capped = bakeShapeAtlas(Skia, [spec], 4);
    const plain = bakeShapeAtlas(Skia, [spec], 1);
    const batch = new SpriteBatch();
    drawBakedShape(batch, capped, 0, 0, 0);
    drawBakedShape(batch, plain, 0, 0, 0);
    const [a, b] = flushed(batch).flat();
    expect(a!.dstW).toBeCloseTo(b!.dstW);
    expect(a!.dstX).toBeCloseTo(b!.dstX);
  });

  test('defaults draw unrotated, unscaled and uncoloured', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE], 1);
    const batch = new SpriteBatch();
    const seen: (Uint32Array | undefined)[] = [];
    drawBakedShape(batch, atlas, 0, 5, 5);
    batch.flush((_image, commands, colors) => {
      seen.push(colors);
      expect(commands[0]!.rotation).toBe(0);
      expect(commands[0]!.dstW).toBe(atlas.cells[0]!.width);
    });
    expect(seen).toEqual([undefined]);
  });

  test('passes the colour multiplier and alpha through to the batch', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE], 1);
    const batch = new SpriteBatch();
    const seen: number[] = [];
    drawBakedShape(batch, atlas, 0, 0, 0, 0, 1, 0xff336699, 0.5);
    batch.flush((_image, _commands, colors) => {
      seen.push(colors![0]!);
    });
    expect(seen).toEqual([0x80336699]);
  });

  test('an index with no cell draws nothing', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE], 1);
    const batch = new SpriteBatch();
    drawBakedShape(batch, atlas, 7, 0, 0);
    expect(batch.count).toBe(0);
  });

  test('queues without allocating a command once the batch pool is warm', () => {
    const { Skia } = createStubSkia();
    const atlas = bakeShapeAtlas(Skia, [CIRCLE, RECT], 1);
    const batch = new SpriteBatch();
    const frame = (): void => {
      for (let i = 0; i < 200; i++) drawBakedShape(batch, atlas, i % 2, i, i, i, 1, 0xffffffff);
      batch.flush(() => {});
    };
    frame();
    const warm = batch.allocCount;
    for (let i = 0; i < 20; i++) frame();
    expect(batch.allocCount).toBe(warm);
  });
});

describe('bakeShapeAtlas — builder-only handle (react-native-skia 2.14+)', () => {
  interface StubBuilder {
    moveTo(x: number, y: number): StubBuilder;
    lineTo(x: number, y: number): StubBuilder;
    close(): StubBuilder;
    addArc(oval: unknown, startDeg: number, sweepDeg: number): StubBuilder;
    detach(): object;
  }

  test('bakes path kinds on PathBuilder and draws the detached paths', () => {
    const base = createStubSkia();
    const built: string[] = [];
    const detached: object[] = [];
    const drawn: unknown[] = [];
    let pathMakes = 0;

    const builder: StubBuilder = {
      moveTo() {
        built.push('moveTo');
        return builder;
      },
      lineTo() {
        built.push('lineTo');
        return builder;
      },
      close() {
        built.push('close');
        return builder;
      },
      addArc() {
        built.push('addArc');
        return builder;
      },
      detach() {
        built.push('detach');
        const path = { detachedPath: detached.length };
        detached.push(path);
        return path;
      },
    };

    const Skia: ShapeAtlasSkia = {
      ...base.Skia,
      Surface: {
        Make(w, h) {
          const surface = base.Skia.Surface.Make(w, h);
          if (surface === null) return null;
          const canvas = {
            ...surface.getCanvas(),
            drawPath(path: unknown) {
              drawn.push(path);
            },
          };
          return { ...surface, getCanvas: () => canvas };
        },
      },
      // No mutators: what `Path.Make()` returns from react-native-skia 2.14.
      Path: {
        Make() {
          pathMakes++;
          return {};
        },
        MakeFromSVGString: () => ({}),
      },
      PathBuilder: { Make: () => builder },
    };

    const triangle: ShapeSpec = { kind: 'triangle', size: 10, fill: 0xffff0000 };
    const sector: ShapeSpec = {
      kind: 'arc',
      r: 12,
      startAngle: 0,
      endAngle: Math.PI,
      sector: true,
      fill: 0xff00ff00,
      stroke: 0xff0000ff,
    };

    let atlas: ReturnType<typeof bakeShapeAtlas> | undefined;
    expect(() => {
      atlas = bakeShapeAtlas(Skia, [triangle, sector], 2);
    }).not.toThrow();
    expect(atlas?.cells).toHaveLength(2);

    expect(built).toEqual([
      'moveTo',
      'lineTo',
      'lineTo',
      'close',
      'detach',
      'addArc',
      'lineTo',
      'close',
      'detach',
    ]);
    // The triangle fills once; the sector fills, then strokes, the same path.
    expect(drawn).toHaveLength(3);
    expect(drawn[0]).toBe(detached[0]);
    expect(drawn[1]).toBe(detached[1]);
    expect(drawn[2]).toBe(detached[1]);
    expect(pathMakes).toBe(0);
  });
});
