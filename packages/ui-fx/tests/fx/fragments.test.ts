import { describe, expect, test } from 'bun:test';
import { generateFracture } from '../../src/core/fracture/generate';
import { fragmentStateLength } from '../../src/core/motion/collide';
import {
  COLLIDE,
  FRAG_STRIDE,
  HX,
  HY,
  PHYS_LEN,
  REVERSE_MODE,
  SIM,
  TOTAL,
} from '../../src/core/motion/layout';
import { fragmentPoseInto } from '../../src/core/motion/pose';
import { disintegrate, dust, emerge, presetDuration, shatter } from '../../src/core/presets';
import {
  createFragmentRun,
  fragmentMesh,
  grainCells,
  isFragmentPreset,
} from '../../src/fx/fragments';
import { newPose } from '../support/motion';

describe('isFragmentPreset', () => {
  test('is true for shatter and disintegrate only', () => {
    expect(isFragmentPreset(shatter())).toBe(true);
    expect(isFragmentPreset(disintegrate())).toBe(true);
    expect(isFragmentPreset(dust())).toBe(false);
    expect(isFragmentPreset(emerge({ variant: 'shader' }))).toBe(false);
  });
});

describe('fragmentMesh', () => {
  const PATTERNS = ['radial-glass', 'triangles', 'jittered-grid', 'grid'] as const;

  test('without a press point, a press focus is the centre', () => {
    const preset = shatter();
    const mesh = fragmentMesh(preset, 100, 40, null, 1);
    expect(mesh.vertices).toEqual(generateFracture(preset.fragment, 100, 40).vertices);
  });

  test('breaks around the press point when the focus is the press', () => {
    const preset = shatter();
    const mesh = fragmentMesh(preset, 100, 40, { x: 25, y: 30 }, 1);
    const around = generateFracture({ ...preset.fragment, focus: { x: 0.25, y: 0.75 } }, 100, 40);
    expect(mesh.vertices).toEqual(around.vertices);
    expect(mesh.vertices).not.toEqual(generateFracture(preset.fragment, 100, 40).vertices);
  });

  test('a focus that is not the press ignores the press point', () => {
    const preset = shatter({ fragment: { focus: { x: 0.1, y: 0.9 } } });
    const mesh = fragmentMesh(preset, 100, 40, { x: 25, y: 30 }, 1);
    expect(mesh.vertices).toEqual(generateFracture(preset.fragment, 100, 40).vertices);
  });

  describe.each(PATTERNS)('%s', (pattern) => {
    // Radial glass has 8 pieces at the least, whatever the count.
    test.each([8, 13, 20])('asks for no more than maxFragments pieces: %i', (maxFragments) => {
      const preset = shatter({ fragment: { pattern, count: 40 }, maxFragments });
      const mesh = fragmentMesh(preset, 100, 40, null, 1);
      expect(mesh.count).toBeGreaterThan(0);
      expect(mesh.count).toBeLessThanOrEqual(maxFragments);
    });

    test('does not read the pixel ratio: only cells do', () => {
      const preset = shatter({ fragment: { pattern } });
      expect(fragmentMesh(preset, 100, 40, null, 3)).toBe(fragmentMesh(preset, 100, 40, null, 1));
    });
  });

  test('gives the same mesh for the same run, from its cache', () => {
    const preset = shatter();
    expect(fragmentMesh(preset, 100, 40, null, 1)).toBe(fragmentMesh(preset, 100, 40, null, 1));
  });

  test('cells are cell pixels of the capture', () => {
    const preset = disintegrate();
    expect(preset.fragment.cell).toBe(4);
    // 100 by 40 layout pixels at 2x is 200 by 80 image pixels: 50 by 20 cells of 4.
    const mesh = fragmentMesh(preset, 100, 40, null, 2);
    expect(mesh.count).toBe(1000);
    expect(mesh.rectangular).toBe(true);
    expect(mesh.vertices).toEqual(generateFracture(preset.fragment, 200, 80).vertices);
    expect(fragmentMesh(preset, 100, 40, null, 1).count).toBe(250);
  });

  test('a 360x64 element at 3x with cell 4 has at most 3,000 cells: the cell grows to 9', () => {
    const preset = disintegrate({ maxFragments: 3000 });
    const mesh = fragmentMesh(preset, 360, 64, null, 3);
    expect(mesh.count).toBe(120 * 22);
    expect(mesh.vertices).toEqual(
      generateFracture({ ...preset.fragment, cell: 9 }, 1080, 192).vertices,
    );
  });

  test('a 96x64 element at pixel ratio 2.625 has 864 grains by default: the cell grows to 7', () => {
    const preset = disintegrate();
    // 252 by 168 image pixels. 4 px cells would be 63 by 42, which is 2,646.
    const mesh = fragmentMesh(preset, 96, 64, null, 2.625);
    expect(mesh.count).toBe(36 * 24);
    expect(mesh.vertices).toEqual(
      generateFracture({ ...preset.fragment, cell: 7 }, 252, 168).vertices,
    );
  });

  test('a cell or a count asking for more than the default 1,000 needs a higher maxFragments', () => {
    const cells = disintegrate({ maxFragments: 3000 });
    expect(fragmentMesh(cells, 96, 64, null, 2.625).count).toBe(63 * 42);

    // A grid has at most `count` pieces, near-square for the element's aspect.
    const grid = { pattern: 'grid', count: 2000 } as const;
    const lowered = fragmentMesh(disintegrate({ fragment: grid }), 100, 80, null, 1).count;
    expect(lowered).toBeGreaterThan(900);
    expect(lowered).toBeLessThanOrEqual(1000);
    const raised = disintegrate({ fragment: grid, maxFragments: 3000 });
    expect(fragmentMesh(raised, 100, 80, null, 1).count).toBe(50 * 40);
  });

  test.each([1, 7, 500, 2999])(
    'cells grow until there are no more than maxFragments: %i',
    (maxFragments) => {
      const mesh = fragmentMesh(disintegrate({ maxFragments }), 360, 64, null, 3);
      expect(mesh.count).toBeGreaterThan(0);
      expect(mesh.count).toBeLessThanOrEqual(maxFragments);
    },
  );
});

describe('grainCells', () => {
  const rect = { x: 10, y: 20, width: 100, height: 40 };
  const image = { width: 232, height: 112, pixelRatio: 2, padding: 8, handle: null };

  test('each cell is its rect of the capture, the padding included, and turns about its centre', () => {
    const mesh = fragmentMesh(disintegrate(), rect.width, rect.height, null, image.pixelRatio);
    const { rects, pivots } = grainCells(mesh, rect, image);

    expect(rects).toHaveLength(mesh.count * 4);
    expect(pivots).toHaveLength(mesh.count * 2);
    // Row by row, 50 to a row: the first cell, and the second of the second row.
    expect([...rects.subarray(0, 4)]).toEqual([16, 16, 4, 4]);
    for (const [k, value] of [20, 20, 4, 4].entries()) {
      expect(rects[51 * 4 + k]).toBeCloseTo(value, 3);
    }
    for (let i = 0; i < mesh.count; i++) {
      expect(pivots[i * 2]).toBeCloseTo(2, 3);
      expect(pivots[i * 2 + 1]).toBeCloseTo(2, 3);
    }
  });

  test('a gap shrinks the cell cut from the capture, not only where it is drawn', () => {
    const preset = shatter({ fragment: { pattern: 'grid', count: 4, gap: 2 } });
    const mesh = fragmentMesh(preset, rect.width, rect.height, null, image.pixelRatio);
    const { rects } = grainCells(mesh, rect, image);

    for (let i = 0; i < mesh.count; i++) {
      const width = (mesh.bounds[i * 4 + 2]! - mesh.bounds[i * 4]!) * rect.width;
      expect(rects[i * 4 + 2]).toBeCloseTo(width * image.pixelRatio, 3);
      expect(rects[i * 4]).toBeCloseTo((8 + mesh.bounds[i * 4]! * rect.width) * 2, 3);
    }

    const whole = shatter({ fragment: { pattern: 'grid', count: 4, gap: 0 } });
    const tiled = grainCells(
      fragmentMesh(whole, rect.width, rect.height, null, image.pixelRatio),
      rect,
      image,
    ).rects;
    expect(tiled).toHaveLength(rects.length);
    // Half the gap comes off every side: 1 layout pixel, which is 2 image pixels at 2x.
    for (let i = 0; i < mesh.count; i++) {
      const o = i * 4;
      expect(rects[o]! - tiled[o]!).toBeCloseTo(2, 3);
      expect(rects[o + 1]! - tiled[o + 1]!).toBeCloseTo(2, 3);
      expect(tiled[o + 2]! - rects[o + 2]!).toBeCloseTo(4, 3);
      expect(tiled[o + 3]! - rects[o + 3]!).toBeCloseTo(4, 3);
    }
  });
});

describe('createFragmentRun', () => {
  const preset = shatter({ delay: 0.25 });
  const mesh = fragmentMesh(preset, 100, 40, null, 1);

  test('holds a state row per piece and the physics block', () => {
    const run = createFragmentRun(preset, mesh, 100, 40, -1, null);
    expect(run.mesh).toBe(mesh);
    expect(run.state).toHaveLength(mesh.count * FRAG_STRIDE);
    expect(run.phys).toHaveLength(PHYS_LEN);
  });

  test('lasts the preset duration, the delay included', () => {
    const run = createFragmentRun(preset, mesh, 100, 40, -1, null);
    expect(run.delay).toBe(0.25);
    expect(run.duration).toBeCloseTo(presetDuration(preset), 6);
    expect(run.duration - run.delay).toBeCloseTo(run.phys[TOTAL]!, 6);
  });

  test('an exit plays forward, and an enter plays the reverse mode of the preset', () => {
    expect(createFragmentRun(preset, mesh, 100, 40, -1, null).phys[REVERSE_MODE]).toBe(0);
    const modes = { rewind: 1, home: 2, 'spring-home': 3 } as const;
    for (const reverse of ['rewind', 'home', 'spring-home'] as const) {
      const p = shatter({ reverse });
      expect(createFragmentRun(p, mesh, 100, 40, 1, null).phys[REVERSE_MODE]).toBe(modes[reverse]);
      expect(createFragmentRun(p, mesh, 100, 40, -1, null).phys[REVERSE_MODE]).toBe(0);
    }
  });

  test('a run without collision moves by the closed form', () => {
    expect(createFragmentRun(preset, mesh, 100, 40, -1, null).phys[COLLIDE]).toBe(0);
    const unknown = shatter({ physics: { collide: 'walls' as never } });
    const run = createFragmentRun(unknown, mesh, 100, 40, -1, null);
    expect(run.phys[COLLIDE]).toBe(0);
    // The same poses as a run of the default, which collides with nothing.
    const closed = createFragmentRun(shatter(), mesh, 100, 40, -1, null);
    expect(closed.phys[COLLIDE]).toBe(0);
    for (let i = 0; i < mesh.count; i++) {
      expect(fragmentPoseInto(run.state, i, 0.5, run.phys, newPose())).toEqual(
        fragmentPoseInto(closed.state, i, 0.5, closed.phys, newPose()),
      );
    }
  });

  test('a colliding run carries its collision block and keeps every piece above the floor', () => {
    const p = shatter({ physics: { collide: 'floor' }, life: { lifetime: 3 } });
    const run = createFragmentRun(p, mesh, 100, 40, -1, null);
    // A checkpoint each 16 steps of the longest life: 3 × 1.25 s is 450 steps.
    expect(run.state).toHaveLength(fragmentStateLength(mesh.count, 'floor') + 1 + mesh.count * 169);
    expect(run.phys[COLLIDE]).toBe(1);
    expect(run.phys[SIM]).toBe(mesh.count * FRAG_STRIDE);
    const out = newPose();
    let landed = 0;
    for (let i = 0; i < mesh.count; i++) {
      for (let t = 0; t <= run.duration; t += 1 / 60) {
        expect(fragmentPoseInto(run.state, i, t, run.phys, out).y).toBeLessThanOrEqual(40);
      }
      // A piece on the floor is at the element's height exactly: the clamp writes the wall itself.
      if (out.y === 40) landed++;
    }
    expect(landed).toBeGreaterThan(0);
  });

  test('a colliding run spaces its checkpoints for its longest life, the variance included', () => {
    const p = shatter({
      physics: { collide: 'floor' },
      life: { lifetime: 10, lifetimeVariance: 0.25 },
    });
    const run = createFragmentRun(p, mesh, 100, 40, -1, null);
    // The longest life is 12.5 s, 1,500 steps: more than 64 checkpoints of 16 steps cover.
    const block = fragmentStateLength(mesh.count, 'floor');
    expect(run.state).toHaveLength(block + 1 + mesh.count * (1 + 64 * 6));
    // The first float of the checkpoint block is the spacing: 1,500 / 65 rounded down, and one
    // more. The lifetime alone, 1,200 steps, would give 19, and 64 checkpoints 19 steps apart end
    // 284 steps before the longest life does.
    expect(run.state[block]).toBe(24);
  });

  test('the state of 3,000 colliding pieces living up to 60 seconds stays under 5 MB', () => {
    const p = disintegrate({
      fragment: { pattern: 'grid', count: 3000 },
      maxFragments: 3000,
      physics: { collide: 'bounds' },
      life: { lifetime: 30, lifetimeVariance: 1 },
    });
    const pieces = fragmentMesh(p, 120, 100, null, 1);
    expect(pieces.count).toBe(3000);
    const run = createFragmentRun(p, pieces, 120, 100, -1, null);
    expect(run.phys[COLLIDE]).toBe(2);
    expect(run.state.byteLength).toBeLessThan(5_000_000);
  });

  test("'bounds' keeps every piece of an enter inside the element until it is home", () => {
    const p = shatter({ physics: { collide: 'bounds' }, reverse: 'rewind' });
    const run = createFragmentRun(p, mesh, 100, 40, 1, null);
    expect(run.phys[COLLIDE]).toBe(2);
    const out = newPose();
    for (let i = 0; i < mesh.count; i++) {
      for (let t = 0; t < run.duration; t += 1 / 60) {
        fragmentPoseInto(run.state, i, t, run.phys, out);
        expect(out.x).toBeGreaterThanOrEqual(0);
        expect(out.x).toBeLessThanOrEqual(100);
        expect(out.y).toBeGreaterThanOrEqual(0);
        expect(out.y).toBeLessThanOrEqual(40);
      }
      fragmentPoseInto(run.state, i, run.duration, run.phys, out);
      expect(out.x).toBe(run.state[i * FRAG_STRIDE + HX]!);
      expect(out.y).toBe(run.state[i * FRAG_STRIDE + HY]!);
    }
  });
});
