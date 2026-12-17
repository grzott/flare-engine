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
import type { SnapshotPreset } from '../../../core/presets';
import { timingAt } from '../../../core/timing';
import {
  type CustomShaderRunPreset,
  type CustomUniformLayout,
  createCustomShaderRun,
  customUniformLayout,
  customUniformsFor,
  shaderEffectError,
  warnShaderEffectOnce,
} from '../../custom-shader';
import { type EffectLayerProps, handOff, type NativeEffect } from '../host';
import { Unplayed } from './shatter';

/** A shader effect's SkSL, compiled, and where its uniforms sit. */
export interface CompiledCustomShader {
  source: SkRuntimeEffect;
  layout: CustomUniformLayout;
}

/** The shader's uniforms as `<Shader>` takes them: by name, a vector as a list of numbers. */
type NamedUniforms = Record<string, number | number[]>;

// By SkSL text, so a preset made anew on every render compiles once. A failure is remembered as
// well, so SkSL that does not compile is not compiled again on every run.
const sources = new Map<string, SkRuntimeEffect | RangeError>();

// By preset, since the layout carries the preset's own `uniforms`.
const compiled = new WeakMap<object, CompiledCustomShader | RangeError>();

function sourceOf(sksl: string): SkRuntimeEffect {
  let source = sources.get(sksl);
  if (source === undefined) {
    try {
      source = Skia.RuntimeEffect.Make(sksl) ?? shaderEffectError('the shader did not compile');
    } catch (error) {
      source = shaderEffectError(error instanceof Error ? error.message : String(error));
    }
    sources.set(sksl, source);
  }
  if (source instanceof RangeError) throw source;
  return source;
}

function compile(preset: CustomShaderRunPreset): CompiledCustomShader {
  const source = sourceOf(preset.sksl);
  return { source, layout: customUniformLayout(preset, source) };
}

/**
 * The compiled SkSL of `preset` and the layout of its uniforms. The SkSL is compiled on the first
 * run of any preset with that text and kept; the layout is made on the preset's first run and
 * kept. Throws `RangeError('ui-fx: shaderEffect SkSL failed: …')` when the SkSL does not compile
 * or breaks the `shaderEffect` contract, on the first run and on every later one.
 */
export function compileCustomShader(preset: CustomShaderRunPreset): CompiledCustomShader {
  let made = compiled.get(preset);
  if (made === undefined) {
    try {
      made = compile(preset);
    } catch (error) {
      made = error instanceof RangeError ? error : shaderEffectError(String(error));
    }
    compiled.set(preset, made);
  }
  if (made instanceof RangeError) throw made;
  return made;
}

function namedUniforms(layout: CustomUniformLayout, packed: Float32Array): NamedUniforms {
  const named: NamedUniforms = {};
  let o = 0;
  for (let i = 0; i < layout.names.length; i++) {
    const size = layout.sizes[i]!;
    named[layout.names[i]!] = size === 1 ? packed[o]! : Array.from(packed.subarray(o, o + size));
    o += size;
  }
  return named;
}

/** For `modify`: the value was written in place, and this tells whoever reads it. */
function written<T>(value: T): T {
  'worklet';
  return value;
}

/**
 * The shader of one run: a rect that reaches `spread` beyond the element on every side, filled
 * by the preset's shader with the capture as its child. The group's origin is the element's
 * corner, which is where the shader measures from. It is a `<Shader>`, never the `RuntimeShader`
 * image filter, which the web does not implement (spec §3.3).
 */
function CustomShaderRect({
  run,
  preset,
  shader,
  onFirstFrame,
  onDone,
}: EffectLayerProps & {
  preset: CustomShaderRunPreset;
  shader: CompiledCustomShader;
}): ReactNode {
  const { rect, image, hidden, held, startTime, ended, progress, direction } = run;
  const { samples, delay, duration, total } = useMemo(
    () => createCustomShaderRun(preset),
    [preset],
  );
  const { spread } = preset;
  const scale = 1 / image.pixelRatio;

  const uniforms = useSharedValue(
    useMemo(
      () => namedUniforms(shader.layout, customUniformsFor(shader.layout, rect.width, rect.height)),
      [shader, rect],
    ),
  );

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

    // Written in place: `modify` then marks the uniforms as changed. An enter runs backwards,
    // from gone to whole.
    uniforms.value.u_progress = direction === 1 ? 1 - eased : eased;
    uniforms.modify(written);

    if (first) handOff(hidden, onFirstFrame);
    if (!over) return;
    ended.value = true;
    // An enter ends whole: the element takes over on this same frame.
    if (direction === 1) hidden.value = 0;
    scheduleOnRN(onDone, true);
  });

  const corner = useMemo(() => [{ translateX: rect.x }, { translateY: rect.y }], [rect.x, rect.y]);
  // Image pixels to layout pixels from the element's corner, where the shader samples.
  const sampling = useMemo(
    () => [{ translateX: -image.padding }, { translateY: -image.padding }, { scale }],
    [image.padding, scale],
  );

  return (
    <Group transform={corner}>
      <Rect
        x={-spread}
        y={-spread}
        width={rect.width + 2 * spread}
        height={rect.height + 2 * spread}
      >
        <Shader source={shader.source} uniforms={uniforms}>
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

/** The compiled shader of `preset`, or `null` when it is no shader effect or cannot draw. */
function shaderOf(preset: SnapshotPreset): CompiledCustomShader | null {
  if (preset.kind !== 'custom-shader') return null;
  try {
    return compileCustomShader(preset);
  } catch {
    return null;
  }
}

function CustomShaderLayer(props: EffectLayerProps): ReactNode {
  const { preset } = props.run;
  const shader = shaderOf(preset);
  if (preset.kind !== 'custom-shader' || shader === null) {
    return <Unplayed onDone={props.onDone} />;
  }
  return <CustomShaderRect {...props} preset={preset} shader={shader} />;
}

const EFFECT: NativeEffect = {
  sprites: () => 0,
  Layer: CustomShaderLayer,
};

/**
 * How a `shaderEffect` preset draws on native, or `null` when `preset` is none or its SkSL does
 * not compile or breaks the contract: the run then plays its live fallback. The first failure of
 * an SkSL text is reported as a warning outside production. A run claims no pool sprite.
 */
export function customShaderEffect(preset: SnapshotPreset): NativeEffect | null {
  if (preset.kind !== 'custom-shader') return null;
  try {
    compileCustomShader(preset);
  } catch (error) {
    warnShaderEffectOnce(preset.sksl, error);
    return null;
  }
  return EFFECT;
}
