import {
  Atlas,
  Canvas,
  type CanvasProps,
  type SkColor,
  type SkHostRect,
  type SkImage,
  type SkRSXform,
  useColorBuffer,
  useRectBuffer,
  useRSXformBuffer,
} from '@shopify/react-native-skia';
import {
  type ComponentProps,
  type ComponentType,
  type Dispatch,
  memo,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Vec2Out } from '../../core/conventions';
import { isDevelopment } from '../../core/dev';
import type { RectLike } from '../../core/placement';
import type { SnapshotPreset } from '../../core/presets';
import { CAPTURE_PADDING } from '../../native/capture-root';
import type {
  ElementCapture,
  FxImage,
  FxRun,
  FxRunOptions,
  FxRuntime,
  FxTarget,
  ProgressSource,
} from '../../runtime/contracts';
import { CAPTURE_MAX_PX } from '../../runtime/element';
import { useHostOverlay } from '../../runtime/host-overlay';
import {
  FlareContext,
  type FlareContextValue,
  useFlareContext,
} from '../../runtime/provider-context';
import { isFragmentPreset } from '../fragments';
import { captureView } from './capture';
import { acquireFastDisplayMode } from './display-mode';
import { customShaderEffect } from './layers/custom-shader';
import { dustEffect } from './layers/dust';
import { emergeEffect } from './layers/emerge';
import { irisEffect } from './layers/iris';
import { fragmentEffect } from './layers/shatter';
import { createSpritePool, SPRITE_POOL_CAPACITY, type SpritePool } from './pool';

// Both live outside `./fx`, where the wrappers of `.` reach them without loading Skia.
export { CAPTURE_PADDING, FxCaptureRoot } from '../../native/capture-root';

/** The capture of every element under a native host: of its `FxCaptureRoot`, padding included. */
const captureElement: ElementCapture = (ref, maxPx) => captureView(ref, maxPx, CAPTURE_PADDING);

/**
 * How many more times a run asks for a capture that could not be taken, one animation frame
 * apart, before it falls back. `makeImageFromView` fails on a view that has no size yet, which an
 * element that has just mounted may not have for a frame or two.
 */
const CAPTURE_RETRIES = 5;

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });

/** What one run's layer draws from. Made once per run, on the JS thread. */
export interface NativeRunState {
  preset: SnapshotPreset;
  /** The element's box in window coordinates. */
  rect: RectLike;
  /** The capture. It reaches `image.padding` layout pixels beyond `rect` on every side. */
  image: FxImage;
  direction: 1 | -1;
  /** The press point in element pixels, or `null` without one. */
  press: Vec2Out | null;
  progress: ProgressSource | undefined;
  /**
   * The target's `hidden`. The first-frame worklet sets it to 1: see `handOff`. In a swap it is a
   * value nothing reads, so the target stays visible.
   */
  hidden: { value: number };
  /** The run is a content swap: its capture is the old content, drawn over the new. */
  swap: boolean;
  /**
   * 1 while a swap waits to be resumed, and 0 otherwise. A layer's frame worklet keeps the run at
   * its start for as long as it reads 1.
   */
  held: SharedValue<number>;
  /**
   * When the run started, in seconds on the UI thread's frame clock; -1 until its first frame,
   * whose worklet writes it. Every later pose is computed from it.
   */
  startTime: SharedValue<number>;
  /**
   * Whether the run has ended. The host sets it when it ends the run, before it frees the run's
   * pool sprites or shows the target of a cancelled run, and a layer's frame worklet sets it on
   * the frame the effect runs out. A frame worklet returns on it before it writes anything: its
   * layer stays mounted for some frames after the run ended, when the sprites are freed and
   * `hidden` is for the run that came next to write.
   */
  ended: SharedValue<boolean>;
  pool: SpritePool;
  /** The first pool sprite the run claimed, or -1 when it claimed none. */
  spriteStart: number;
  spriteCount: number;
}

/** The props of a layer that is mounted in the host's canvas for one run. */
export interface EffectLayerProps {
  run: NativeRunState;
  /** Call on the JS thread once the first frame is drawn and the target is hidden. */
  onFirstFrame(): void;
  /** Call on the JS thread when the effect ends. The host then unmounts the layer. */
  onDone(finished: boolean): void;
}

/** How one snapshot preset draws on native. */
export interface NativeEffect {
  /** How many pool sprites a run claims, or 0 when it draws none from the pool. */
  sprites(preset: SnapshotPreset, rect: RectLike, image: FxImage): number;
  /** Mounted in the canvas for the length of a run. It may draw nothing of its own. */
  Layer: ComponentType<EffectLayerProps>;
}

/** The effect a preset plays with, or `null` when native has none: the run then falls back. */
export type NativeEffects = (preset: SnapshotPreset) => NativeEffect | null;

export interface FlareFxHostProps {
  children?: ReactNode;
  /** Passed to the RN-Skia canvas. Without it Android draws on a TextureView. */
  android?: { surfaceType?: 'TextureView' | 'SurfaceView'; zOrderOnTop?: boolean };
}

interface MountedLayer {
  id: number;
  props: EffectLayerProps;
  Layer: ComponentType<EffectLayerProps>;
}

interface Host {
  alive: boolean;
  serial: number;
  effects: NativeEffects;
  pool: SpritePool;
  /** The capture the pool's `<Atlas>` draws from. */
  poolImage: SharedValue<SkImage | null>;
  /** How many runs hold pool sprites. */
  poolRuns: number;
  setLayers: Dispatch<SetStateAction<readonly MountedLayer[]>>;
  /** One per run that has not ended: ends it unfinished, for when the host goes away. */
  aborts: Set<() => void>;
}

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

// The workspace builds against an older RN-Skia than the peer floor, 2.14, whose canvas takes
// `android` (spec §3.3).
const FxCanvas = Canvas as ComponentType<CanvasProps & Pick<FlareFxHostProps, 'android'>>;

let warnedPoolFull = false;

function warnPoolFull(): void {
  if (warnedPoolFull) return;
  if (!isDevelopment()) return;
  warnedPoolFull = true;
  console.warn(
    `ui-fx: the snapshot effects playing at once need more than ${SPRITE_POOL_CAPACITY} sprites. Playing the live fallback.`,
  );
}

/**
 * For a layer's frame worklet, on the frame it first draws: hide the target on this UI frame,
 * then tell JS. The element and its overlay are therefore never both on screen, or both missing.
 */
export function handOff(hidden: { value: number }, onFirstFrame: () => void): void {
  'worklet';
  hidden.value = 1;
  scheduleOnRN(onFirstFrame);
}

function startRun(host: Host, t: FxTarget, p: SnapshotPreset, o: FxRunOptions): FxRun {
  let stage: 'capturing' | 'mounted' | 'handed' | 'ended' = 'capturing';
  let cancelled = false;
  let layer: MountedLayer | null = null;
  let releaseDisplayMode: (() => void) | null = null;
  const swap = o.swap === true;
  const held = makeMutable(swap ? 1 : 0);

  const end = (finished: boolean, reveal = false): void => {
    if (stage === 'ended') return;
    stage = 'ended';
    host.aborts.delete(abort);
    if (layer !== null) {
      const gone = layer;
      const { spriteStart, spriteCount } = gone.props.run;
      // Before the free and the reveal: the UI thread applies them in this order, so no frame of
      // the layer that is still mounted writes a freed sprite, or `hidden` after the reveal.
      gone.props.run.ended.value = true;
      host.setLayers((layers) => layers.filter((mounted) => mounted !== gone));
      if (spriteCount > 0) {
        host.pool.free(spriteStart, spriteCount);
        if (--host.poolRuns === 0) host.poolImage.value = null;
      }
    }
    if (reveal) t.hidden.value = 0;
    releaseDisplayMode?.();
    o.onEnd(finished);
  };

  function abort(): void {
    // The UI thread may have hidden the target already, with `onFirstFrame` still on its way.
    // An enter that was handed off has nothing left to reveal its element either.
    end(false, stage === 'mounted' || (stage === 'handed' && o.direction === 1));
  }

  const fallBack = (): void => {
    if (stage === 'ended') return;
    stage = 'ended';
    host.aborts.delete(abort);
    o.onFallback();
  };

  const land = (rect: RectLike | null, image: FxImage | null): void => {
    // The host ended the run when its effects were cleaned up, and may be alive again since.
    if (stage === 'ended') return;
    if (cancelled || !host.alive) {
      end(false);
      return;
    }
    const effect = rect === null || image === null ? null : host.effects(p);
    if (rect === null || image === null || effect === null) {
      fallBack();
      return;
    }
    const spriteCount = effect.sprites(p, rect, image);
    let spriteStart = -1;
    if (spriteCount > 0) {
      spriteStart = host.pool.claim(spriteCount);
      if (spriteStart < 0) {
        warnPoolFull();
        fallBack();
        return;
      }
      host.poolRuns++;
      // `captureView` puts an `SkImage` in `handle`.
      host.poolImage.value = image.handle as SkImage | null;
    }
    layer = {
      id: ++host.serial,
      Layer: effect.Layer,
      props: {
        run: {
          preset: p,
          rect,
          image,
          direction: o.direction,
          press: o.press,
          progress: o.progress,
          hidden: swap ? makeMutable(0) : t.hidden,
          swap,
          held,
          startTime: makeMutable(-1),
          ended: makeMutable(false),
          pool: host.pool,
          spriteStart,
          spriteCount: spriteStart < 0 ? 0 : spriteCount,
        },
        onFirstFrame() {
          if (stage !== 'mounted') return;
          stage = 'handed';
          releaseDisplayMode = acquireFastDisplayMode();
          o.onHandoff();
        },
        onDone(finished) {
          if (stage === 'mounted' || stage === 'handed') end(finished);
        },
      },
    };
    stage = 'mounted';
    const mounted = layer;
    host.setLayers((layers) => [...layers, mounted]);
  };

  const capture = async (): Promise<void> => {
    let rect: RectLike | null = null;
    let image: FxImage | null = null;
    try {
      rect = await t.measure();
      if (rect !== null && rect.width > 0 && rect.height > 0) {
        for (let retries = 0; ; retries++) {
          image = await t.capture(CAPTURE_MAX_PX).catch(() => null);
          if (image !== null || retries === CAPTURE_RETRIES) break;
          await nextFrame();
          // `land` ends a run that was cancelled, or whose host went away, while it waited.
          if (cancelled || !host.alive || stage === 'ended') break;
        }
      }
    } catch {
      image = null;
    }
    land(rect, image);
  };

  host.aborts.add(abort);
  capture();

  return {
    cancel() {
      if (cancelled || stage === 'ended') return false;
      // An exit that was handed off has no live view to cut back to. An enter still has its own.
      if (stage === 'handed' && o.direction !== 1) return false;
      cancelled = true;
      // A capture still in flight ends the run when it lands.
      if (stage !== 'capturing') abort();
      return true;
    },
    resume() {
      held.value = 0;
    },
  };
}

// The workspace builds against an older RN-Skia than the peer floor, 2.14, whose `<Atlas>` has
// no `colorBlendMode` in its types.
const SpriteAtlas: ComponentType<ComponentProps<typeof Atlas> & { colorBlendMode: 'modulate' }> =
  Atlas;

/** The pool's one `<Atlas>`. Its props never change, so it mounts once and never re-renders. */
const PoolAtlas = memo(function PoolAtlas({
  pool,
  image,
}: {
  pool: SpritePool;
  image: SharedValue<SkImage | null>;
}): ReactNode {
  const { transforms, rects, colors } = pool;
  const xforms = useRSXformBuffer(pool.capacity, (xform: SkRSXform, i: number) => {
    'worklet';
    const buffer = transforms.value;
    const o = i * 4;
    xform.set(buffer[o]!, buffer[o + 1]!, buffer[o + 2]!, buffer[o + 3]!);
  });
  const sprites = useRectBuffer(pool.capacity, (rect: SkHostRect, i: number) => {
    'worklet';
    const buffer = rects.value;
    const o = i * 4;
    rect.setXYWH(buffer[o]!, buffer[o + 1]!, buffer[o + 2]!, buffer[o + 3]!);
  });
  const tints = useColorBuffer(pool.capacity, (color: SkColor, i: number) => {
    'worklet';
    const buffer = colors.value;
    const o = i * 4;
    color[0] = buffer[o]!;
    color[1] = buffer[o + 1]!;
    color[2] = buffer[o + 2]!;
    color[3] = buffer[o + 3]!;
  });
  return (
    <SpriteAtlas
      image={image}
      sprites={sprites}
      transforms={xforms}
      colors={tints}
      // How a sprite takes its colour: the native default, dstOver, would ignore the colours.
      // `blendMode` is not that. It is the blend of the draw itself, and `modulate` there draws
      // nothing on a clear canvas.
      colorBlendMode="modulate"
    />
  );
});

/** `FlareFxHost` with the effect table given. `FlareFxHost` is the public form. */
export function NativeFxHost({
  children,
  android,
  effects,
}: FlareFxHostProps & { effects: NativeEffects }): ReactNode {
  const parent = useFlareContext();
  const [layers, setLayers] = useState<readonly MountedLayer[]>([]);

  const created = useRef<{ host: Host; fx: FxRuntime } | null>(null);
  if (created.current === null) {
    const host: Host = {
      alive: true,
      serial: 0,
      effects,
      pool: createSpritePool(SPRITE_POOL_CAPACITY),
      poolImage: makeMutable<SkImage | null>(null),
      poolRuns: 0,
      setLayers,
      aborts: new Set(),
    };
    created.current = { host, fx: { run: (t, p, o) => startRun(host, t, p, o) } };
  }
  const { host, fx } = created.current;

  useLayoutEffect(() => {
    host.effects = effects;
  });

  useLayoutEffect(() => {
    host.alive = true;
    return () => {
      host.alive = false;
      for (const abort of [...host.aborts]) abort();
    };
  }, [host]);

  const surfaceType = android?.surfaceType;
  const zOrderOnTop = android?.zOrderOnTop;
  const surface = useMemo(
    () =>
      surfaceType === undefined && zOrderOnTop === undefined
        ? undefined
        : { surfaceType, zOrderOnTop },
    [surfaceType, zOrderOnTop],
  );
  const hostFactory = useCallback(
    (nested?: ReactNode): ReactNode => nestedHost(surface, effects, nested),
    [surface, effects],
  );
  const overlay = useHostOverlay(parent.overlay);
  const value = useMemo<FlareContextValue>(
    () => ({ ...parent, fx, capture: captureElement, overlay, hostFactory }),
    [parent, fx, overlay, hostFactory],
  );

  return (
    <FlareContext.Provider value={value}>
      {children}
      <FxCanvas
        style={FILL}
        pointerEvents="none"
        {...(surface === undefined ? undefined : { android: surface })}
      >
        {layers.map(({ id, Layer, props }) => (
          <Layer key={id} {...props} />
        ))}
        {/* Last, so the grains at a dust run's front draw over its rect. */}
        <PoolAtlas pool={host.pool} image={host.poolImage} />
      </FxCanvas>
    </FlareContext.Provider>
  );
}

function nestedHost(
  android: FlareFxHostProps['android'],
  effects: NativeEffects,
  children: ReactNode,
): ReactNode {
  return (
    <NativeFxHost android={android} effects={effects}>
      {children}
    </NativeFxHost>
  );
}

// A preset without a native effect plays its live fallback.
const EFFECTS: NativeEffects = (preset) => {
  if (isFragmentPreset(preset)) return fragmentEffect;
  if (preset.kind === 'custom-shader') return customShaderEffect(preset);
  if (preset.kind === 'iris') return irisEffect();
  return preset.kind === 'dust' ? dustEffect() : emergeEffect();
};

/**
 * The snapshot-effect host on React Native: it gives the elements below it the runtime that
 * plays `shatter`, `disintegrate`, `dust`, `iris`, shader `emerge` and `shaderEffect`, and draws them on
 * one RN-Skia canvas, an absolute fill above `children` that takes no touches.
 *
 * Mount it inside `FlareProvider`, where it fills the screen. The nearest host plays an element's
 * effects. Until a preset has a native effect, its run plays the preset's live fallback.
 */
export function FlareFxHost({ children, android }: FlareFxHostProps): ReactNode {
  return (
    <NativeFxHost android={android} effects={EFFECTS}>
      {children}
    </NativeFxHost>
  );
}
