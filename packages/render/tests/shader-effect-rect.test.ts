/**
 * Call-shape tests for the shader sprite effects (`custom`, `water`, `fog`,
 * `fire`) against a recording stub — which draw call each run reaches and with
 * what state. Whether the shader's output reaches the pixels is proved against
 * real Skia in `packages/react/tests/sprite-shader-effect-pixels.test.ts`.
 */
import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type { RuntimeEffectLike } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { type AnySpriteEffect, custom, fire, fog, water } from '../src/sprite-effects.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  type RecordedCall,
  type RecordingPaint,
  type RuntimeEffectMode,
  type SkiaRecording,
} from './support/recording-skia.js';

interface Log {
  /** One entry per canvas call, in order: `save`, `rotate 90 16 8`, `drawRect 0 0 8 8`, … */
  ops: string[];
  /** Alpha of the paint at each `drawRect`. */
  rectAlphas: number[];
  /** Blend mode of the paint at each `drawRect`. */
  rectBlends: number[];
  /** Uniforms handed to each built-in `makeShader`. */
  uniforms: number[][];
  paints: RecordingPaint[];
  rec: SkiaRecording;
}

function describeCall(call: RecordedCall): string {
  const [a, b, c] = call.args as number[];
  switch (call.method) {
    case 'translate':
    case 'scale':
      return `${call.method} ${a} ${b}`;
    case 'rotate':
      return `rotate ${Math.round(a ?? Number.NaN)} ${b} ${c}`;
    case 'drawAtlas':
    case 'drawImageRect':
      return `${call.method} shader=${call.paintState?.shader !== undefined}`;
    case 'drawRect':
      return `drawRect ${call.rect?.x} ${call.rect?.y} ${call.rect?.width} ${call.rect?.height}`;
    default:
      return call.method;
  }
}

function toLog(rec: SkiaRecording): Log {
  const rects = callsOf(rec, 'drawRect');
  return {
    ops: callsOf(rec).map(describeCall),
    rectAlphas: rects.map((call) => call.paintState?.alpha ?? Number.NaN),
    rectBlends: rects.map((call) => call.paintState?.blend ?? Number.NaN),
    uniforms: rec.shaderCalls.map((call) => call.values),
    paints: rec.paints,
    rec,
  };
}

function cmd(effect: AnySpriteEffect, partial: Partial<SpriteDrawCommand> = {}): SpriteDrawCommand {
  return makeCommand({ srcW: 8, srcH: 8, dstX: 12, dstY: 4, dstW: 8, dstH: 8, effect, ...partial });
}

const RED = { r: 1, g: 0, b: 0, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/** A custom effect whose compiled shader builds `built` for every run. */
function customEffect(built: unknown = {}): AnySpriteEffect {
  const shader: RuntimeEffectLike = {
    makeShader() {
      return built;
    },
    getUniformCount() {
      return 0;
    },
    getUniformFloatCount() {
      return 0;
    },
    getUniformName() {
      return '';
    },
    getUniform() {
      return { columns: 1, rows: 1, slot: 0 };
    },
  };
  return custom(shader, {});
}

const BUILT_INS: ReadonlyArray<readonly [string, () => AnySpriteEffect]> = [
  ['water', () => water(RED, WHITE, 1, 0.05)],
  ['fog', () => fog(RED)],
  ['fire', () => fire({ color: RED, tipColor: WHITE })],
];

function run(mode: RuntimeEffectMode, commands: SpriteDrawCommand[], colors?: Uint32Array): Log {
  const { module, rec } = makeRecordingSkia({ runtimeEffect: mode });
  const renderer = createFrameRenderer(module);
  renderer.beginFrame(64, 64, 0, 1);
  renderer.drawAtlas({} as SkImageLike, commands, colors);
  return toLog(rec);
}

describe('shader sprite effects — drawn as a rect at the sprite-local origin', () => {
  for (const [label, make] of [['custom', () => customEffect()] as const, ...BUILT_INS]) {
    it(`${label}: translate to the sprite, then drawRect(0, 0, w, h) — no image draw`, () => {
      const log = run('compiled', [cmd(make())]);
      expect(log.ops).toEqual(['save', 'translate 12 4', 'drawRect 0 0 8 8', 'restore']);
    });
  }

  it('rotation turns about the anchor pivot, outside the translate', () => {
    const log = run('compiled', [
      cmd(customEffect(), { rotation: Math.PI / 2, anchorX: 0.5, anchorY: 0.5 }),
    ]);
    expect(log.ops).toEqual([
      'save',
      'rotate 90 16 8',
      'translate 12 4',
      'drawRect 0 0 8 8',
      'restore',
    ]);
  });

  it('flip mirrors about the centre of the local rect', () => {
    const log = run('compiled', [cmd(customEffect(), { flipX: true })]);
    expect(log.ops).toEqual([
      'save',
      'translate 12 4',
      'translate 4 4',
      'scale -1 1',
      'translate -4 -4',
      'drawRect 0 0 8 8',
      'restore',
    ]);
  });

  it('alpha and additive blend are on the paint at the draw, and reset after it', () => {
    const log = run('compiled', [cmd(customEffect(), { alpha: 0.25, blend: 'additive' })]);
    expect(log.rectAlphas).toEqual([0.25]);
    expect(log.rectBlends).toEqual([12]);
    expect(log.paints.length).toBeGreaterThan(0);
    for (const p of log.paints) {
      expect(p.state.alpha).toBe(1);
      // SrcOver: what a new paint starts on and what the renderer resets to.
      expect(p.state.blend).toBe(3);
    }
  });

  it('a coloured run takes each sprite alpha from its colour; the rgb is not applied', () => {
    const effect = customEffect();
    const log = run(
      'compiled',
      [cmd(effect), cmd(effect, { dstX: 30 })],
      new Uint32Array([0xffff0000, 0x8000ff00]),
    );
    expect(log.rectAlphas).toHaveLength(2);
    expect(log.rectAlphas[0]).toBe(1);
    expect(log.rectAlphas[1]).toBeCloseTo(0x80 / 255, 5);
    // The rgb has only three ways onto the surface: a paint colour, a colour
    // filter, or drawAtlas's per-sprite colours. None is used.
    expect(callsOf(log.rec, 'setColor', 'setColorFilter', 'drawAtlas')).toEqual([]);
  });
});

describe('built-in shader sprite effects — resolution per sprite', () => {
  for (const [label, make] of BUILT_INS) {
    it(`${label}: a sprite of another size in the run gets a shader built for its size`, () => {
      const effect = make();
      const log = run('compiled', [
        cmd(effect, { dstW: 8, dstH: 8 }),
        cmd(effect, { dstW: 8, dstH: 8 }),
        cmd(effect, { dstW: 32, dstH: 16 }),
      ]);
      expect(log.uniforms.map((u) => [u[0], u[1]])).toEqual([
        [8, 8],
        [32, 16],
      ]);
      expect(log.ops.filter((op) => op.startsWith('drawRect'))).toEqual([
        'drawRect 0 0 8 8',
        'drawRect 0 0 8 8',
        'drawRect 0 0 32 16',
      ]);
    });
  }
});

describe('shader sprite effects — compile and paint', () => {
  it('custom: the rect is drawn with a paint of its own, carrying the shader makeShader built', () => {
    const built = { built: true };
    const log = run('compiled', [cmd(customEffect(built))]);
    const rects = callsOf(log.rec, 'drawRect');
    expect(rects).toHaveLength(1);
    expect(rects[0]?.paintState?.shader).toBe(built);
    expect(rects[0]?.paint).not.toBe(log.paints[0]);
  });

  for (const [label, make] of BUILT_INS) {
    it(`${label}: compiled on the first draw; the rect is drawn with a paint of its own, carrying a shader`, () => {
      const log = run('compiled', [cmd(make())]);
      expect(log.rec.makeCalls).toHaveLength(1);
      expect(log.rec.shaderCalls).toHaveLength(1);
      const rects = callsOf(log.rec, 'drawRect');
      expect(rects).toHaveLength(1);
      expect(rects[0]?.paintState?.shader).toBeDefined();
      expect(rects[0]?.paint).not.toBe(log.paints[0]);
    });

    it(`${label}: compiled once across runs and frames, with one shader built per run`, () => {
      const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
      const renderer = createFrameRenderer(module);
      const commands = [cmd(make())];
      renderer.beginFrame(64, 64);
      renderer.drawAtlas({} as SkImageLike, commands);
      renderer.drawAtlas({} as SkImageLike, commands);
      renderer.endFrame();
      renderer.beginFrame(64, 64);
      renderer.drawAtlas({} as SkImageLike, commands);
      renderer.endFrame();

      expect(rec.makeCalls).toHaveLength(1);
      expect(rec.shaderCalls).toHaveLength(3);
    });
  }
});

describe('built-in shader sprite effects — shader unavailable', () => {
  for (const mode of ['absent', 'make-null', 'make-throws'] as const) {
    for (const [label, make] of BUILT_INS) {
      it(`${label}, RuntimeEffect ${mode}: the plain sprite is drawn with the default paint, never a bare rect`, () => {
        const plain = run(mode, [cmd(make())]);
        expect(plain.ops).toEqual(['drawAtlas shader=false']);
        expect(callsOf(plain.rec, 'drawAtlas')[0]?.paint).toBe(plain.paints[0]);
        expect(run(mode, [cmd(make(), { stretch: true })]).ops).toEqual([
          'drawImageRect shader=false',
        ]);
      });
    }
  }
});
