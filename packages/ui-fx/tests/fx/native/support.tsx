import { act, cloneElement, type ReactElement, type ReactNode, useLayoutEffect } from 'react';
import type { RectLike } from '../../../src/core/placement';
import type { SnapshotPreset } from '../../../src/core/presets';
import type { EffectLayerProps, NativeEffect, NativeEffects } from '../../../src/fx/native/host';
import type { FxImage, FxRun, FxRuntime, ProgressSource } from '../../../src/runtime/contracts';
import type { FlareContextValue } from '../../../src/runtime/provider-context';
import { ContextProbe } from '../../support/context-probe';
import { type Rendered, render } from '../../support/dom';
import { createFakeTarget, type FakeTarget } from '../../support/fakes';
import { forgetSource } from '../../support/fresh';
import { reanimated } from '../../support/mock-reanimated';
import { createMockImage, skia } from '../../support/mock-skia';
import { settle } from '../../support/run';

/**
 * The native host, loaded anew together with the modules of `src` named in `also`, as
 * `'fx/native/layers/dust'`. The host and those modules keep a compiled shader, or what they have
 * warned of, for the life of the process and have no reset for it. A test file calls this before
 * each test, so that no test depends on what an earlier one compiled or warned of.
 *
 * Import a module named in `also` again after this, to reach the instance the new host uses.
 */
export async function freshHost(
  ...also: string[]
): Promise<typeof import('../../../src/fx/native/host')> {
  forgetSource('fx/native/host', ...also);
  return await import('../../../src/fx/native/host');
}

/**
 * The Expo module the host asks for the fast display mode. The mocked platform is Android, where
 * a host without the module warns on its first handoff, so a file that hands a run off installs
 * this next to its mocks: `console.warn` then stays unmocked, and a warning no test expects shows.
 */
export const displayMode = {
  /** The calls the module got, in order: `'set'` and `'clear'`. */
  calls: [] as string[],
  install(): void {
    Reflect.set(globalThis, 'expo', {
      modules: {
        FlareUiFxDisplayMode: {
          setFastest: () => displayMode.calls.push('set'),
          clear: () => displayMode.calls.push('clear'),
        },
      },
    });
  },
  remove(): void {
    Reflect.deleteProperty(globalThis, 'expo');
  },
};

/** The layers mounted now, oldest first. Shared by every `layerEffects` of a test file. */
export const layers: EffectLayerProps[] = [];

function TestLayer(props: EffectLayerProps): ReactNode {
  useLayoutEffect(() => {
    layers.push(props);
    return () => {
      // A test may have emptied `layers` already, and -1 would take the newest layer out.
      const at = layers.indexOf(props);
      if (at >= 0) layers.splice(at, 1);
    };
  }, [props]);
  return null;
}

/** Every preset draws with a layer that records itself, and claims `sprites` pool sprites. */
export const layerEffects =
  (sprites = 0): NativeEffects =>
  () => ({ sprites: () => sprites, Layer: TestLayer });

/**
 * `effect` for every preset, with what its layer gives `onDone` kept from the host and recorded
 * in `reported`. The host then neither ends the run nor unmounts the layer, so only the layer's
 * own worklet decides what a frame after its last one does: on a device the layer stays mounted
 * for some frames after it.
 */
export function withheldDone(effect: NativeEffect | null): {
  effects: NativeEffects;
  reported: boolean[];
} {
  if (effect === null) throw new Error('the effect is not available');
  const reported: boolean[] = [];
  const onDone = (finished: boolean): void => {
    reported.push(finished);
  };
  const { Layer } = effect;
  const withheld: NativeEffect = {
    sprites: effect.sprites,
    Layer: (props) => <Layer {...props} onDone={onDone} />,
  };
  return { effects: () => withheld, reported };
}

/** What a layer's first-frame worklet does on the UI thread, without the hop back to JS. */
export const drawFirstFrame = (layer: EffectLayerProps): void => {
  layer.run.hidden.value = 1;
};

/** The whole first frame: the UI thread hides the target, then JS hears of it. */
export const firstFrame = (layer: EffectLayerProps): void => {
  act(() => {
    drawFirstFrame(layer);
    layer.onFirstFrame();
  });
};

export const done = (layer: EffectLayerProps, finished: boolean): void => {
  act(() => {
    layer.onDone(finished);
  });
};

/** `run.cancel()`, with the unmount it may cause flushed. */
export const cancel = (run: FxRun): boolean => {
  let result = false;
  act(() => {
    result = run.cancel();
  });
  return result;
};

const mounted: Rendered[] = [];

/** Renders `tree`, and keeps it for `unmountAll`. */
export function mountTree(tree: ReactNode): Rendered {
  const view = render(tree);
  mounted.push(view);
  return view;
}

/** Unmounts one tree of `mountTree` before the test is over. */
export function unmountNow(view: Rendered): void {
  const at = mounted.indexOf(view);
  if (at >= 0) mounted.splice(at, 1);
  view.unmount();
}

/** Unmounts every tree of `mountTree` that is still up. A test file calls it after each test. */
export function unmountAll(): void {
  for (const view of mounted.splice(0)) view.unmount();
  layers.length = 0;
}

export interface MountedHost {
  fx: FxRuntime;
  /** The context the host provides, as its latest render gave it. */
  ctx(): FlareContextValue;
  view: Rendered;
}

/**
 * Mounts `host`, an FX host element without children, around a probe of the context it provides.
 * `within` wraps the host, as a provider above it does.
 */
export function mountHost(
  host: ReactElement,
  within: (host: ReactNode) => ReactNode = (inner) => inner,
): MountedHost {
  let seen: FlareContextValue | null = null;
  const probe = (
    <ContextProbe
      onContext={(ctx) => {
        seen = ctx;
      }}
    />
  );
  const view = mountTree(within(cloneElement(host, undefined, probe)));
  const ctx = (): FlareContextValue => {
    if (seen === null) throw new Error('the probe never rendered');
    return seen;
  };
  const fx = ctx().fx;
  if (fx === null) throw new Error('the host provided no runtime');
  return { fx, ctx, view };
}

/** Where the element of `playOn` is measured, unless a test gives another rect. */
export const RECT = { x: 10, y: 20, width: 100, height: 40 };
/** How far a capture of `captureOf` reaches beyond its element, in layout pixels. */
export const PADDING = 8;
export const PIXEL_RATIO = 2;

/** A capture of `rect` at `pixelRatio`, reaching `PADDING` layout pixels beyond it. */
export const captureOf = (rect: RectLike = RECT, pixelRatio = PIXEL_RATIO): FxImage => {
  const width = (rect.width + 2 * PADDING) * pixelRatio;
  const height = (rect.height + 2 * PADDING) * pixelRatio;
  return { width, height, pixelRatio, padding: PADDING, handle: createMockImage(width, height) };
};

export interface PlayOptions {
  /** -1, an exit, unless given. */
  direction?: 1 | -1;
  progress?: ProgressSource;
  press?: { x: number; y: number };
  swap?: boolean;
  rect?: RectLike;
  pixelRatio?: number;
  /** Stands in for the target's own `hidden`. */
  hidden?: { value: number };
}

export interface Played {
  target: FakeTarget;
  image: FxImage;
  run: FxRun;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/**
 * Starts a run of `preset` on `fx`, of a target whose capture is `captureOf` its rect, and waits
 * for the run's layer to mount.
 */
export async function playOn(
  fx: FxRuntime,
  preset: SnapshotPreset,
  o: PlayOptions = {},
): Promise<Played> {
  const rect = o.rect ?? RECT;
  const image = captureOf(rect, o.pixelRatio ?? PIXEL_RATIO);
  const target = createFakeTarget({ rect, image });
  if (o.hidden !== undefined) target.hidden = o.hidden;
  const events: string[] = [];
  const run = fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: o.press ?? null,
    progress: o.progress,
    swap: o.swap,
    onHandoff: () => events.push('handoff'),
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  await settle();
  return { target, image, run, events };
}

/** One UI frame at `seconds` on the frame clock. */
export const frame = (seconds: number): void => {
  act(() => {
    reanimated.frame(seconds * 1000);
  });
};

/**
 * Cancels `played` and runs one more UI frame, at `seconds` on the frame clock, of its layer,
 * which React has not unmounted yet. With `exitHid` the target is hidden between the two, as the
 * first frame of the exit that interrupts an enter hides it. Returns what `cancel()` returned.
 */
export const cancelThenLateFrame = (played: Played, seconds: number, exitHid: boolean): boolean => {
  let stopped = false;
  act(() => {
    stopped = played.run.cancel();
    if (exitHid) played.target.hidden.value = 1;
    reanimated.frame(seconds * 1000);
  });
  return stopped;
};

/** A prop of the latest node of one kind, as `skia.shader.props`: an animated one is read now. */
export const propOf = <T,>(props: Record<string, unknown> | null, name: string): T => {
  if (props === null) throw new Error(`nothing was rendered to read ${name} from`);
  const value = props[name];
  return (
    typeof value === 'object' && value !== null && 'value' in value ? value.value : value
  ) as T;
};

/** The offset a list of `translateX` and `translateY` transforms adds up to. */
export const offsetOf = (transform: Record<string, number>[]): { x: number; y: number } => {
  const at = { x: 0, y: 0 };
  for (const step of transform) {
    at.x += step.translateX ?? 0;
    at.y += step.translateY ?? 0;
  }
  return at;
};

export interface Xform {
  scos: number;
  ssin: number;
  tx: number;
  ty: number;
}

export interface SrcRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A prop of the pool's `<Atlas>`, the only one a host mounts, read now. */
export const atlasProp = <T,>(name: string): T => propOf<T>(skia.atlas.props, name);
export const transforms = (): Xform[] => atlasProp<Xform[]>('transforms');
export const sprites = (): SrcRect[] => atlasProp<SrcRect[]>('sprites');
export const colors = (): Float32Array[] => atlasProp<Float32Array[]>('colors');

/** How many pool sprites draw: the others sit at zero scale. */
export const drawn = (): number => transforms().filter((t) => t.scos !== 0 || t.ssin !== 0).length;
