import {
  Group,
  ImageShader,
  Rect,
  Shader,
  type SkImage,
  Skia,
  type SkRuntimeEffect,
} from '@shopify/react-native-skia';
import { type ReactNode, useMemo } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { IRIS_SKSL, IRIS_UNIFORM_SIZES, IRIS_UNIFORMS } from '../../../core/sksl';
import { timingAt } from '../../../core/timing';
import { createIrisRun, type IrisRunPreset } from '../../iris';
import { type EffectLayerProps, handOff, type NativeEffect } from '../host';
import { Unplayed } from './shatter';

/** The shader's uniforms as `<Shader>` takes them: by name, a vector as a list of numbers. */
type IrisUniforms = Record<(typeof IRIS_UNIFORMS)[number], number | number[]>;

let compiled: SkRuntimeEffect | null = null;

/** The compiled iris shader, made on first use and kept, or `null` when it does not compile. */
function irisSource(): SkRuntimeEffect | null {
  if (compiled === null) {
    try {
      compiled = Skia.RuntimeEffect.Make(IRIS_SKSL);
    } catch {
      compiled = null;
    }
  }
  return compiled;
}

function namedUniforms(packed: Float32Array): IrisUniforms {
  const named: Partial<IrisUniforms> = {};
  let o = 0;
  for (let i = 0; i < IRIS_UNIFORMS.length; i++) {
    const size = IRIS_UNIFORM_SIZES[i]!;
    named[IRIS_UNIFORMS[i]!] = size === 1 ? packed[o]! : Array.from(packed.subarray(o, o + size));
    o += size;
  }
  return named as IrisUniforms;
}

/** For `modify`: the value was written in place, and this tells whoever reads it. */
function written<T>(value: T): T {
  'worklet';
  return value;
}

/**
 * The iris of one run: the capture's rect, filled by the iris shader with the capture as its
 * child. It is a `<Shader>`, never the `RuntimeShader` image filter, which the web does not
 * implement (spec §3.3).
 *
 * An enter opens the shape over the capture and an exit closes it. In a swap the shape is a hole
 * that opens in the capture, and stays closed for as long as the run is held.
 */
function IrisRect({
  run,
  preset,
  source,
  onFirstFrame,
  onDone,
}: EffectLayerProps & { preset: IrisRunPreset; source: SkRuntimeEffect }): ReactNode {
  const { rect, image, hidden, held, startTime, ended, progress, direction, press, swap } = run;
  const iris = useMemo(
    () => createIrisRun(preset, rect, image, press, swap),
    [preset, rect, image, press, swap],
  );
  const { samples, delay, duration, total } = iris;
  const { padding } = image;
  const scale = 1 / image.pixelRatio;

  const uniforms = useSharedValue(useMemo(() => namedUniforms(iris.uniforms), [iris]));

  useFrameCallback((frame) => {
    'worklet';
    // The host ends a run that is cancelled: nothing of it may write `hidden` after.
    if (ended.value) return;
    const now = frame.timestamp / 1000;
    const first = startTime.value < 0;
    if (first || held.value === 1) startTime.value = now;
    let seconds = now - startTime.value;
    let over = false;
    if (progress !== undefined) seconds = progress.value * total;
    else if (seconds >= total) {
      seconds = total;
      over = true;
    }
    const eased = timingAt(samples, delay, duration, seconds);

    // Written in place: `modify` then marks the uniforms as changed. The hole of a swap and the
    // shape of an enter open. An exit's shape closes.
    uniforms.value.u_progress = swap || direction === 1 ? eased : 1 - eased;
    uniforms.modify(written);

    if (first) handOff(hidden, onFirstFrame);
    if (!over) return;
    ended.value = true;
    // An enter ends whole: the element takes over on this same frame.
    if (direction === 1) hidden.value = 0;
    scheduleOnRN(onDone, true);
  });

  // The shader measures from the capture's corner, so the group moves the origin there.
  const corner = useMemo(
    () => [{ translateX: rect.x - padding }, { translateY: rect.y - padding }],
    [rect.x, rect.y, padding],
  );
  // Image pixels to layout pixels.
  const sampling = useMemo(() => [{ scale }], [scale]);

  return (
    <Group transform={corner}>
      <Rect x={0} y={0} width={rect.width + 2 * padding} height={rect.height + 2 * padding}>
        <Shader source={source} uniforms={uniforms}>
          {/* `captureView` puts an `SkImage` in `handle`. */}
          <ImageShader
            image={image.handle as SkImage | null}
            tx="decal"
            ty="decal"
            transform={sampling}
          />
        </Shader>
      </Rect>
    </Group>
  );
}

function IrisLayer(props: EffectLayerProps): ReactNode {
  const { preset } = props.run;
  const source = irisSource();
  if (preset.kind !== 'iris' || source === null) return <Unplayed onDone={props.onDone} />;
  return <IrisRect {...props} preset={preset} source={source} />;
}

const EFFECT: NativeEffect = {
  sprites: () => 0,
  Layer: IrisLayer,
};

/**
 * How `iris` draws on native, or `null` when the shader does not compile: the run then plays its
 * live fallback. A run claims no pool sprite.
 */
export function irisEffect(): NativeEffect | null {
  return irisSource() === null ? null : EFFECT;
}
