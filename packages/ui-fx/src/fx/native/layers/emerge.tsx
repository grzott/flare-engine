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
import { EMERGE_SKSL, EMERGE_UNIFORM_SIZES, EMERGE_UNIFORMS } from '../../../core/sksl';
import { timingAt } from '../../../core/timing';
import { createEmergeRun, type EmergeRunPreset } from '../../emerge';
import { type EffectLayerProps, handOff, type NativeEffect } from '../host';
import { Unplayed } from './shatter';

/** The shader's uniforms as `<Shader>` takes them: by name, a vector as a list of numbers. */
type EmergeUniforms = Record<(typeof EMERGE_UNIFORMS)[number], number | number[]>;

let compiled: SkRuntimeEffect | null = null;

/** The compiled emerge shader, made on first use and kept, or `null` when it does not compile. */
function emergeSource(): SkRuntimeEffect | null {
  if (compiled === null) {
    try {
      compiled = Skia.RuntimeEffect.Make(EMERGE_SKSL);
    } catch {
      compiled = null;
    }
  }
  return compiled;
}

function namedUniforms(packed: Float32Array): EmergeUniforms {
  const named: Partial<EmergeUniforms> = {};
  let o = 0;
  for (let i = 0; i < EMERGE_UNIFORMS.length; i++) {
    const size = EMERGE_UNIFORM_SIZES[i]!;
    named[EMERGE_UNIFORMS[i]!] = size === 1 ? packed[o]! : Array.from(packed.subarray(o, o + size));
    o += size;
  }
  return named as EmergeUniforms;
}

/** For `modify`: the value was written in place, and this tells whoever reads it. */
function written<T>(value: T): T {
  'worklet';
  return value;
}

/**
 * The emerge of one run: a rect around the element, filled by the emerge shader with the capture
 * as its child. The rect reaches as far as the capture, the way the element comes and its long
 * shadow do. It is a `<Shader>`, never the `RuntimeShader` image filter, which the web does not
 * implement (spec §3.3).
 *
 * An enter comes out of the shadow, and an exit sinks back into it.
 */
function EmergeRect({
  run,
  preset,
  source,
  onFirstFrame,
  onDone,
}: EffectLayerProps & { preset: EmergeRunPreset; source: SkRuntimeEffect }): ReactNode {
  const { rect, image, hidden, held, startTime, ended, progress, direction } = run;
  const emerge = useMemo(() => createEmergeRun(preset, rect, image), [preset, rect, image]);
  const { samples, delay, duration, total, reach } = emerge;
  const scale = 1 / image.pixelRatio;

  const uniforms = useSharedValue(useMemo(() => namedUniforms(emerge.uniforms), [emerge]));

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

    // Written in place: `modify` then marks the uniforms as changed. An exit is the emerge
    // backwards: it starts at rest and ends unseen.
    uniforms.value.u_progress = direction === 1 ? eased : 1 - eased;
    uniforms.modify(written);

    if (first) handOff(hidden, onFirstFrame);
    if (!over) return;
    ended.value = true;
    // An enter ends whole: the element takes over on this same frame.
    if (direction === 1) hidden.value = 0;
    scheduleOnRN(onDone, true);
  });

  // The shader measures from the element's corner, so the group moves the origin there.
  const corner = useMemo(() => [{ translateX: rect.x }, { translateY: rect.y }], [rect.x, rect.y]);
  // Image pixels to layout pixels from the element's corner, where the shader samples.
  const sampling = useMemo(
    () => [{ translateX: -image.padding }, { translateY: -image.padding }, { scale }],
    [image.padding, scale],
  );

  return (
    <Group transform={corner}>
      <Rect x={-reach} y={-reach} width={rect.width + 2 * reach} height={rect.height + 2 * reach}>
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

function EmergeLayer(props: EffectLayerProps): ReactNode {
  const { preset } = props.run;
  const source = emergeSource();
  if (preset.kind !== 'emerge' || source === null) return <Unplayed onDone={props.onDone} />;
  return <EmergeRect {...props} preset={preset} source={source} />;
}

const EFFECT: NativeEffect = {
  sprites: () => 0,
  Layer: EmergeLayer,
};

/**
 * How the shader `emerge` draws on native, or `null` when the shader does not compile: the run
 * then plays its live fallback. A run claims no pool sprite.
 */
export function emergeEffect(): NativeEffect | null {
  return emergeSource() === null ? null : EFFECT;
}
