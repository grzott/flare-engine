import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import {
  type AnySpriteEffect,
  CAVE_INTERIOR_SKSL,
  caveInterior,
  FOREST_CANOPY_SKSL,
  forestCanopy,
  MOON_CRATER_SKSL,
  MOUNTAIN_HILLS_SKSL,
  moonCrater,
  mountainHills,
  RIVER_WAVE_SKSL,
  ROOFS_CITY_SKSL,
  riverWave,
  roofsCity,
  type SpriteColor,
  updateEffect,
} from '../src/index.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import {
  callsOf,
  captureWarnings,
  makeCommand,
  makeRecordingSkia,
  type RuntimeEffectMode,
  type SkiaRecording,
} from './support/recording-skia.js';

const dark: SpriteColor = { r: 0.05, g: 0.05, b: 0.1, a: 1 };
const light: SpriteColor = { r: 0.8, g: 0.8, b: 0.9, a: 1 };
const green: SpriteColor = { r: 0.1, g: 0.5, b: 0.1, a: 1 };
const blue: SpriteColor = { r: 0.1, g: 0.3, b: 0.7, a: 1 };
const foam: SpriteColor = { r: 0.9, g: 0.9, b: 1.0, a: 1 };
const gray: SpriteColor = { r: 0.6, g: 0.6, b: 0.6, a: 1 };
const rust: SpriteColor = { r: 0.3, g: 0.2, b: 0.1, a: 1 };
const cave: SpriteColor = { r: 0.05, g: 0.03, b: 0.02, a: 1 };
const amber: SpriteColor = { r: 0.9, g: 0.6, b: 0.1, a: 1 };
const sky: SpriteColor = { r: 0.4, g: 0.6, b: 0.9, a: 1 };
const hill: SpriteColor = { r: 0.2, g: 0.4, b: 0.2, a: 1 };

// ---------------------------------------------------------------------------
// The six zone-bg factories share one shape: two colours, `scrollOffsetY`, one
// effect-specific scalar and the resolution pair. One table drives one set of
// tests; `make` forwards the optional fields under that factory's own names.
// ---------------------------------------------------------------------------

interface FactoryOptions {
  scrollOffsetY?: number;
  scalar?: number;
  resolutionW?: number;
  resolutionH?: number;
}

interface FactoryCase {
  type: AnySpriteEffect['type'];
  sksl: string;
  /** The two colour fields, in the order the SkSL declares them, with a colour for each. */
  colorFields: readonly [string, string];
  colors: readonly [SpriteColor, SpriteColor];
  scalarField: string;
  scalarDefault: number;
  make(options?: FactoryOptions): AnySpriteEffect;
}

const FACTORIES: readonly FactoryCase[] = [
  {
    type: 'roofs-city',
    sksl: ROOFS_CITY_SKSL,
    colorFields: ['skyColor', 'roofColor'],
    colors: [dark, light],
    scalarField: 'density',
    scalarDefault: 6,
    make: ({ scalar, ...rest } = {}) =>
      roofsCity({ skyColor: dark, roofColor: light, density: scalar, ...rest }),
  },
  {
    type: 'forest-canopy',
    sksl: FOREST_CANOPY_SKSL,
    colorFields: ['skyColor', 'leafColor'],
    colors: [sky, green],
    scalarField: 'density',
    scalarDefault: 5,
    make: ({ scalar, ...rest } = {}) =>
      forestCanopy({ skyColor: sky, leafColor: green, density: scalar, ...rest }),
  },
  {
    type: 'river-wave',
    sksl: RIVER_WAVE_SKSL,
    colorFields: ['waterColor', 'foamColor'],
    colors: [blue, foam],
    scalarField: 'waveScale',
    scalarDefault: 2,
    make: ({ scalar, ...rest } = {}) =>
      riverWave({ waterColor: blue, foamColor: foam, waveScale: scalar, ...rest }),
  },
  {
    type: 'moon-crater',
    sksl: MOON_CRATER_SKSL,
    colorFields: ['moonColor', 'craterColor'],
    colors: [gray, rust],
    scalarField: 'craterCount',
    scalarDefault: 4,
    make: ({ scalar, ...rest } = {}) =>
      moonCrater({ moonColor: gray, craterColor: rust, craterCount: scalar, ...rest }),
  },
  {
    type: 'cave-interior',
    sksl: CAVE_INTERIOR_SKSL,
    colorFields: ['caveColor', 'glowColor'],
    colors: [cave, amber],
    scalarField: 'stalactiteCount',
    scalarDefault: 8,
    make: ({ scalar, ...rest } = {}) =>
      caveInterior({ caveColor: cave, glowColor: amber, stalactiteCount: scalar, ...rest }),
  },
  {
    type: 'mountain-hills',
    sksl: MOUNTAIN_HILLS_SKSL,
    colorFields: ['skyColor', 'hillColor'],
    colors: [sky, hill],
    scalarField: 'ridgeScale',
    scalarDefault: 1.5,
    make: ({ scalar, ...rest } = {}) =>
      mountainHills({ skyColor: sky, hillColor: hill, ridgeScale: scalar, ...rest }),
  },
];

function fieldsOf(effect: AnySpriteEffect): Record<string, unknown> {
  return { ...effect };
}

/** Each `uniform <type> <name>;` declaration of an SkSL source, in source order. */
function uniformDeclarations(sksl: string): string[] {
  return [...sksl.matchAll(/^\s*uniform\s+(\w+)\s+(\w+)\s*;/gm)].map((m) => `${m[1]} ${m[2]}`);
}

describe('zone-bg effect factories', () => {
  for (const c of FACTORIES) {
    describe(c.type, () => {
      it('applies the defaults: no scroll, the scalar default and a 0×0 resolution', () => {
        expect(fieldsOf(c.make())).toEqual({
          type: c.type,
          [c.colorFields[0]]: c.colors[0],
          [c.colorFields[1]]: c.colors[1],
          scrollOffsetY: 0,
          [c.scalarField]: c.scalarDefault,
          resolutionW: 0,
          resolutionH: 0,
        });
      });

      it('passes explicit overrides through', () => {
        const e = c.make({ scrollOffsetY: 120, scalar: 10.5, resolutionW: 320, resolutionH: 240 });
        expect(fieldsOf(e)).toEqual({
          type: c.type,
          [c.colorFields[0]]: c.colors[0],
          [c.colorFields[1]]: c.colors[1],
          scrollOffsetY: 120,
          [c.scalarField]: 10.5,
          resolutionW: 320,
          resolutionH: 240,
        });
      });

      it('preserves color references', () => {
        const fields = fieldsOf(c.make());
        expect(fields[c.colorFields[0]]).toBe(c.colors[0]);
        expect(fields[c.colorFields[1]]).toBe(c.colors[1]);
      });

      it('updateEffect is time-invariant — returns same reference', () => {
        const e = c.make({ scrollOffsetY: 50 });
        expect(updateEffect(e, 0.016)).toBe(e);
        expect(updateEffect(e, 99)).toBe(e);
      });

      // The renderer writes its ten uniform floats in this order (pinned from
      // its side in zone-bg-uniforms.test.ts), so the declarations must match.
      it('its SkSL declares resolution, the two colours, scrollOffsetY and the scalar, in that order', () => {
        expect(uniformDeclarations(c.sksl)).toEqual([
          'float2 resolution',
          `float3 ${c.colorFields[0]}`,
          `float3 ${c.colorFields[1]}`,
          'float scrollOffsetY',
          `float ${c.scalarField}`,
        ]);
        expect(c.sksl).toContain('half4 main');
      });
    });
  }
});

// ---------------------------------------------------------------------------
// Frame-renderer zone-bg pass, against the recording module. `mode` selects
// the shape of `Skia.RuntimeEffect`: absent, present but failing to compile,
// or compiling.
// ---------------------------------------------------------------------------

/** Skia's numeric BlendMode values, as documented on `SpriteDrawCommand.blend`. */
const SRC_OVER = 3;
const PLUS = 12;

/** One `drawRect` call: the rect's geometry and the paint's state, copied at call time. */
interface RecordedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  alpha: number;
  blend: number;
}

interface DrawLog {
  /** Paint handed to each `drawRect`, in call order. */
  rectPaints: unknown[];
  /** Parallel to `rectPaints`. */
  rects: RecordedRect[];
  atlasCalls: number;
  imageRectCalls: number;
  /** Every paint the renderer created, in creation order — [0] is its default paint. */
  paints: unknown[];
  warnings: string[];
}

function toDrawLog(rec: SkiaRecording, warnings: string[]): DrawLog {
  const rectCalls = callsOf(rec, 'drawRect');
  return {
    rectPaints: rectCalls.map((call) => call.paint),
    rects: rectCalls.map((call) => ({
      x: call.rect?.x ?? Number.NaN,
      y: call.rect?.y ?? Number.NaN,
      width: call.rect?.width ?? Number.NaN,
      height: call.rect?.height ?? Number.NaN,
      alpha: call.paintState?.alpha ?? Number.NaN,
      blend: call.paintState?.blend ?? Number.NaN,
    })),
    atlasCalls: callsOf(rec, 'drawAtlas').length,
    imageRectCalls: callsOf(rec, 'drawImageRect').length,
    paints: rec.paints,
    warnings,
  };
}

function makeCmd(effect: AnySpriteEffect | undefined, stretch = false): SpriteDrawCommand {
  return makeCommand({ dstW: 320, dstH: 240, effect, stretch });
}

const ZONE_BG_EFFECTS: ReadonlyArray<readonly [string, AnySpriteEffect]> = FACTORIES.map(
  (c) => [c.type, c.make()] as const,
);

const FRAMES = 3;

/** Runs `draw` against a fresh renderer, capturing `console.warn` into the returned log. */
function record(
  mode: RuntimeEffectMode,
  draw: (renderer: ReturnType<typeof createFrameRenderer>) => void,
): DrawLog {
  const { module, rec } = makeRecordingSkia({ runtimeEffect: mode });
  const warnings = captureWarnings(() => draw(createFrameRenderer(module)));
  return toDrawLog(rec, warnings);
}

/**
 * FRAMES frames, each a plain two-sprite run, then a two-rect zone-bg run,
 * then a single zone-bg command flagged `stretch`.
 */
function renderZoneBgFrames(mode: RuntimeEffectMode, effect: AnySpriteEffect): DrawLog {
  return record(mode, (renderer) => {
    const image = {} as SkImageLike;
    for (let frame = 0; frame < FRAMES; frame++) {
      renderer.beginFrame(320, 240, frame / 60);
      renderer.drawAtlas(image, [makeCmd(undefined), makeCmd(undefined)]);
      renderer.drawAtlas(image, [makeCmd(effect), makeCmd(effect)]);
      renderer.drawAtlas(image, [makeCmd(effect, true)]);
      renderer.endFrame();
    }
  });
}

describe('frame-renderer zone-bg pass — compiled effect absent', () => {
  const LABELS = {
    absent: 'Skia.RuntimeEffect undefined',
    'make-null': 'RuntimeEffect.Make returns null',
    'make-throws': 'RuntimeEffect.Make throws',
  } as const;
  for (const mode of ['absent', 'make-null', 'make-throws'] as const) {
    const label = LABELS[mode];
    for (const [type, effect] of ZONE_BG_EFFECTS) {
      it(`${label}: ${type} run is skipped — no drawRect, no atlas draw`, () => {
        const log = renderZoneBgFrames(mode, effect);
        expect(log.rectPaints.length).toBe(0);
        expect(log.imageRectCalls).toBe(0);
        // Only the plain run reaches the canvas: one drawAtlas per frame.
        expect(log.atlasCalls).toBe(FRAMES);
      });

      it(`${label}: ${type} skip is logged once, not per frame`, () => {
        const log = renderZoneBgFrames(mode, effect);
        expect(log.warnings.length).toBe(1);
        expect(log.warnings[0]).toContain('zone-bg');
      });
    }
  }

  it('one renderer skipping all six effect types still logs once', () => {
    const log = record('absent', (renderer) => {
      renderer.beginFrame(320, 240);
      for (const [, effect] of ZONE_BG_EFFECTS) {
        renderer.drawAtlas({} as SkImageLike, [makeCmd(effect)]);
      }
      renderer.endFrame();
    });
    expect(log.warnings.length).toBe(1);
    expect(log.rectPaints.length).toBe(0);
    expect(log.atlasCalls).toBe(0);
  });
});

describe('frame-renderer zone-bg pass — compiled effect present', () => {
  for (const [type, effect] of ZONE_BG_EFFECTS) {
    it(`${type} run draws one shader rect per command and nothing else`, () => {
      const log = renderZoneBgFrames('compiled', effect);
      // 2 rects + 1 stretch-flagged rect per frame; zone-bg ignores the stretch flag.
      expect(log.rectPaints.length).toBe(3 * FRAMES);
      expect(log.imageRectCalls).toBe(0);
      expect(log.atlasCalls).toBe(FRAMES);
      expect(log.warnings.length).toBe(0);
      // One dedicated paint, reused every frame, never the renderer's default paint.
      const paint = log.rectPaints[0];
      expect(paint).toBeDefined();
      expect(paint).not.toBe(log.paints[0]);
      for (const p of log.rectPaints) expect(p).toBe(paint);
    });
  }

  const effect = roofsCity({ skyColor: dark, roofColor: light });

  function zoneCmd(
    dstX: number,
    dstY: number,
    dstW: number,
    dstH: number,
    alpha: number,
    blend: 'normal' | 'additive',
  ): SpriteDrawCommand {
    return makeCommand({ effect, dstX, dstY, dstW, dstH, alpha, blend });
  }

  it('draws each command at its own rect, at the run alpha', () => {
    const log = record('compiled', (renderer) => {
      renderer.beginFrame(320, 240);
      renderer.drawAtlas({} as SkImageLike, [
        zoneCmd(10, 20, 300, 200, 0.4, 'normal'),
        zoneCmd(-5, 64, 120, 90, 0.4, 'normal'),
      ]);
      renderer.endFrame();
    });
    expect(log.rects).toEqual([
      { x: 10, y: 20, width: 300, height: 200, alpha: 0.4, blend: SRC_OVER },
      { x: -5, y: 64, width: 120, height: 90, alpha: 0.4, blend: SRC_OVER },
    ]);
  });

  it('an additive run draws with Plus, and the next normal run is back on SrcOver', () => {
    const log = record('compiled', (renderer) => {
      renderer.beginFrame(320, 240);
      renderer.drawAtlas({} as SkImageLike, [zoneCmd(0, 0, 320, 240, 0.75, 'additive')]);
      renderer.drawAtlas({} as SkImageLike, [zoneCmd(8, 16, 32, 24, 1, 'normal')]);
      renderer.endFrame();
    });
    expect(log.rects).toEqual([
      { x: 0, y: 0, width: 320, height: 240, alpha: 0.75, blend: PLUS },
      { x: 8, y: 16, width: 32, height: 24, alpha: 1, blend: SRC_OVER },
    ]);
  });
});
