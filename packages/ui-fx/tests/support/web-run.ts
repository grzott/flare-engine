/**
 * The harness of the web effect tests: a web FX runtime over a mock CanvasKit, a run of one preset
 * on it, and readers for what the run drew.
 *
 * A test file calls `freshWebRuntime()` before each test and `closeStages()` after each, and
 * `installDom()` before either.
 */
import type { Vec2Out } from '../../src/core/conventions';
import type { RectLike } from '../../src/core/placement';
import type { SnapshotPreset } from '../../src/core/presets';
import type { FxImage, FxRun, FxRuntime, ProgressSource } from '../../src/runtime/contracts';
import type { WebEffect, WebRunState } from '../../src/web/fx-runtime';
import { createFakeTarget, type FakeTarget } from './fakes';
import { forgetSource } from './fresh';
import { type CallRecord, type MockKit, makeMockKit } from './mock-kit';
import { settle } from './run';

/** Where the element of a run is, unless the run names another rect. */
export const RECT = { x: 10, y: 20, width: 100, height: 40 };
/** How far a capture reaches beyond its element, in layout pixels. */
export const PADDING = 8;
export const PIXEL_RATIO = 2;

type WebFxModule = typeof import('../../src/web/fx-runtime');
type WebFx = FxRuntime & { dispose(): void };

let runtime: WebFxModule | null = null;
const stages: WebFx[] = [];

/** Sets the window's size in layout pixels and the screen's pixel ratio. */
export function setViewport(width = 400, height = 300, pixelRatio = PIXEL_RATIO): void {
  Reflect.set(globalThis, 'innerWidth', width);
  Reflect.set(globalThis, 'innerHeight', height);
  Reflect.set(globalThis, 'devicePixelRatio', pixelRatio);
}

/**
 * Loads the web runtime anew, with the modules of `src` named in `also`, and sets the viewport to
 * 400 by 300 at 2x. The runtime remembers what it has warned of for the life of the process, so
 * each test takes a new one: it has warned of nothing, whatever ran before.
 *
 * Import a module named in `also` again after this, to reach the instance the new runtime uses.
 */
export async function freshWebRuntime(...also: string[]): Promise<void> {
  forgetSource('web/fx-runtime', ...also);
  runtime = await import('../../src/web/fx-runtime');
  setViewport();
}

/** Disposes every runtime `stage` made and takes its canvas out of the document. */
export function closeStages(): void {
  for (const fx of stages.splice(0)) fx.dispose();
  for (const canvas of [...document.body.querySelectorAll('canvas')]) canvas.remove();
}

/** A capture of `rect` at `pixelRatio`, reaching `padding` layout pixels beyond it. */
export const captureOf = (
  rect: RectLike = RECT,
  padding = PADDING,
  pixelRatio = PIXEL_RATIO,
): FxImage => ({
  width: (rect.width + 2 * padding) * pixelRatio,
  height: (rect.height + 2 * padding) * pixelRatio,
  pixelRatio,
  padding,
  handle: document.createElement('canvas'),
});

/** The state the runtime gives an effect for an exit of `preset` captured as `image`. */
export const runStateOf = (
  preset: SnapshotPreset,
  image: FxImage,
  rect: RectLike = RECT,
): WebRunState => ({
  preset,
  rect,
  image,
  direction: -1,
  press: null,
  progress: undefined,
  swap: false,
});

export interface WebStage {
  mk: MockKit;
  fx: WebFx;
}

/** A runtime on a canvas of its own, whose every run draws with `effect` on the kit of `mk`. */
export function stage(effect: WebEffect, mk: MockKit = makeMockKit()): WebStage {
  if (runtime === null) throw new Error('web-run: call freshWebRuntime() before each test');
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const fx = runtime.createWebFxRuntime({
    kit: () => Promise.resolve(mk.kit),
    canvas,
    effects: () => effect,
  });
  stages.push(fx);
  return { mk, fx };
}

export interface PlayOptions {
  direction?: 1 | -1;
  progress?: ProgressSource;
  /** The press point in element pixels. */
  press?: Vec2Out;
  swap?: boolean;
  /** The element's rect: `RECT` when left out. */
  rect?: RectLike;
  /** The capture's pixel ratio: 2 when left out. */
  pixelRatio?: number;
  /** The capture's padding: 8 when left out. */
  padding?: number;
  /** A stage made earlier, to play on instead of a new one. It draws with its own effect. */
  on?: WebStage;
  /** Called from the run's `onHandoff`, after `'handoff'` is recorded. */
  onHandoff?(mk: MockKit): void;
}

export interface Played {
  mk: MockKit;
  target: FakeTarget;
  image: FxImage;
  run: FxRun;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/**
 * Starts a run of `preset` that draws with `effect`, up to its first frame request: an exit of
 * `RECT`, captured at 2x with 8 layout pixels around it, unless `o` says otherwise.
 */
export async function playWith(
  effect: WebEffect,
  preset: SnapshotPreset,
  o: PlayOptions = {},
): Promise<Played> {
  const { mk, fx } = o.on ?? stage(effect);
  const rect = o.rect ?? RECT;
  const image = captureOf(rect, o.padding, o.pixelRatio);
  const target = createFakeTarget({ rect, image });
  const events: string[] = [];
  const run = fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: o.press ?? null,
    progress: o.progress,
    swap: o.swap,
    onHandoff() {
      events.push('handoff');
      o.onHandoff?.(mk);
    },
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  await settle();
  return { mk, target, image, run, events };
}

/** The `n`th call of `method`. */
export const callOf = (mk: MockKit, method: string, n: number): CallRecord => {
  const call = mk.callsOf(method)[n];
  if (call === undefined) throw new Error(`there was no ${method} call ${n}`);
  return call;
};

/**
 * The uniforms the `n`th frame's shader was made with: a copy the mock kit took at the call, so it
 * holds that frame's values whatever was drawn since.
 */
export const uniformsOf = (mk: MockKit, n: number): Float32Array =>
  callOf(mk, 'makeShaderWithChildren', n).args[0] as Float32Array;

/** The buffer the `n`th frame's shader was given its uniforms in, which holds the latest frame's. */
export const uniformBufferOf = (mk: MockKit, n: number): Float32Array => {
  const given = callOf(mk, 'makeShaderWithChildren', n).given?.[0];
  if (!(given instanceof Float32Array)) throw new Error(`frame ${n} was given no uniform buffer`);
  return given;
};

/** `u_progress` on the `n`th frame. */
export const progressOf = (mk: MockKit, n: number): number => uniformsOf(mk, n)[0]!;

/**
 * The index of the first float of the uniform `name`, where `names` are a shader's uniforms in
 * declaration order and `sizes` the floats each takes.
 */
export const uniformSlot = <Name extends string>(
  names: readonly Name[],
  sizes: readonly number[],
  name: Name,
): number => {
  let slot = 0;
  for (let i = 0; i < names.indexOf(name); i++) slot += sizes[i]!;
  return slot;
};

export interface AtlasDraw {
  atlas: unknown;
  srcs: Float32Array;
  xforms: Float32Array;
  blend: unknown;
  colors: Uint32Array;
}

/** The arguments of the `n`th `drawAtlas` call. */
export const atlasOf = (mk: MockKit, n: number): AtlasDraw => {
  const [atlas, srcs, xforms, , blend, colors] = callOf(mk, 'drawAtlas', n).args;
  return {
    atlas,
    srcs: srcs as Float32Array,
    xforms: xforms as Float32Array,
    blend,
    colors: colors as Uint32Array,
  };
};

/** How many sprites of `xforms` draw: the others sit at zero scale. */
export const drawn = (xforms: Float32Array): number => {
  let count = 0;
  for (let o = 0; o < xforms.length; o += 4) if (xforms[o] !== 0 || xforms[o + 1] !== 0) count++;
  return count;
};
