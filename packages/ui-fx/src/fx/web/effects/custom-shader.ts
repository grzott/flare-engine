import type { CanvasKit, Paint, RuntimeEffect, Shader } from 'canvaskit-wasm';
import { timingAt } from '../../../core/timing';
import type { WebEffect, WebRunState } from '../../../web/fx-runtime';
import {
  type CustomShaderRun,
  type CustomShaderRunPreset,
  type CustomUniformLayout,
  createCustomShaderRun,
  customUniformLayout,
  customUniformsFor,
  shaderEffectError,
  warnShaderEffectOnce,
} from '../../custom-shader';

/** A shader effect's SkSL, compiled by one CanvasKit, and where its uniforms sit. */
interface CompiledCustomShader {
  effect: RuntimeEffect;
  layout: CustomUniformLayout;
}

/** What one run draws from. */
interface CustomShaderDrawing {
  preset: CustomShaderRunPreset;
  timing: CustomShaderRun;
  /** The rect the shader fills, from the element's corner: left, top, right, bottom. */
  box: Float32Array;
  /** Made by `prepare`, and `null` before it and after `release`. */
  shader: CompiledCustomShader | null;
  /** The run's uniforms, in the order the SkSL declares them. */
  uniforms: Float32Array | null;
  capture: Shader | null;
  paint: Paint | null;
}

const runs = new WeakMap<WebRunState, CustomShaderDrawing>();

/** What one CanvasKit has compiled. A failure is remembered as well, so it is not made again. */
interface KitShaders {
  /** By SkSL text, so a preset made anew on every render compiles once per kit. */
  effects: Map<string, RuntimeEffect | RangeError>;
  /** By preset, since the layout carries the preset's own `uniforms`. */
  shaders: WeakMap<object, CompiledCustomShader | RangeError>;
}

const compiled = new WeakMap<CanvasKit, KitShaders>();

function effectOf(kit: CanvasKit, effects: KitShaders['effects'], sksl: string): RuntimeEffect {
  let effect = effects.get(sksl);
  if (effect === undefined) {
    let text = 'the shader did not compile';
    effect =
      kit.RuntimeEffect.Make(sksl, (error) => {
        text = error;
      }) ?? shaderEffectError(text);
    effects.set(sksl, effect);
  }
  if (effect instanceof RangeError) throw effect;
  return effect;
}

/**
 * The SkSL of `preset` compiled by `kit` and the layout of its uniforms. The SkSL is compiled on
 * the first run of any preset with that text, the layout is made on the preset's first run, and
 * both are kept for the kit's life. Throws `RangeError('ui-fx: shaderEffect SkSL failed: …')`
 * when the SkSL does not compile or breaks the `shaderEffect` contract, on the first run and on
 * every later one.
 */
function compiledOf(kit: CanvasKit, preset: CustomShaderRunPreset): CompiledCustomShader {
  let ofKit = compiled.get(kit);
  if (ofKit === undefined) {
    ofKit = { effects: new Map(), shaders: new WeakMap() };
    compiled.set(kit, ofKit);
  }
  let made = ofKit.shaders.get(preset);
  if (made === undefined) {
    try {
      const effect = effectOf(kit, ofKit.effects, preset.sksl);
      made = { effect, layout: customUniformLayout(preset, effect) };
    } catch (error) {
      made = error instanceof RangeError ? error : shaderEffectError(String(error));
    }
    ofKit.shaders.set(preset, made);
  }
  if (made instanceof RangeError) throw made;
  return made;
}

/**
 * How a `shaderEffect` preset draws on the web: a rect that reaches `spread` beyond the element
 * on every side, filled by the preset's shader with the capture as its child. The shader measures
 * from the element's corner. It draws no sprite.
 *
 * `compile` returns `false` when the SkSL does not compile or breaks the contract, so the run
 * falls back before its capture is uploaded. The first failure of an SkSL text is reported as a
 * warning outside production. An enter plays the effect backwards.
 */
export const customShaderEffect: WebEffect = {
  compile(preset, kit) {
    // Another preset is refused by `sprites`.
    if (preset.kind !== 'custom-shader') return true;
    try {
      compiledOf(kit, preset);
    } catch (error) {
      warnShaderEffectOnce(preset.sksl, error);
      return false;
    }
    return true;
  },

  sprites(run) {
    const { preset, rect } = run;
    if (preset.kind !== 'custom-shader') {
      throw new Error(`the shader effect cannot draw a ${preset.kind} preset`);
    }
    const { spread } = preset;
    runs.set(run, {
      preset,
      timing: createCustomShaderRun(preset),
      box: Float32Array.of(-spread, -spread, rect.width + spread, rect.height + spread),
      shader: null,
      uniforms: null,
      capture: null,
      paint: null,
    });
    return 0;
  },

  prepare(run, kit, image) {
    const drawing = runs.get(run);
    if (drawing === undefined) throw new Error('the shader effect run was not set up');
    const shader = compiledOf(kit, drawing.preset);
    drawing.shader = shader;
    drawing.uniforms = customUniformsFor(shader.layout, run.rect.width, run.rect.height);
    const scale = 1 / run.image.pixelRatio;
    const inset = -run.image.padding;
    // Image pixels to layout pixels from the element's corner, where the shader samples. Past
    // the capture's edges there is nothing.
    drawing.capture = image.makeShaderOptions(
      kit.TileMode.Decal,
      kit.TileMode.Decal,
      kit.FilterMode.Linear,
      kit.MipmapMode.None,
      [scale, 0, inset, 0, scale, inset, 0, 0, 1],
    );
    drawing.paint = new kit.Paint();
  },

  frame(run, _pool, time) {
    const drawing = runs.get(run);
    if (drawing === undefined) return false;
    const { shader, uniforms } = drawing;
    if (shader === null || uniforms === null) return false;
    const { samples, delay, duration, total } = drawing.timing;
    const { progress } = run;
    const playing = progress !== undefined || time < total;
    let seconds = total;
    if (progress !== undefined) seconds = progress.value * total;
    else if (playing) seconds = time;
    const eased = timingAt(samples, delay, duration, seconds);
    // An enter runs backwards, from gone to whole.
    uniforms[shader.layout.progressAt] = run.direction === 1 ? 1 - eased : eased;
    return playing;
  },

  paint(run, canvas) {
    const drawing = runs.get(run);
    if (drawing === undefined) return;
    const { shader, uniforms, capture, paint } = drawing;
    if (shader === null || uniforms === null || capture === null || paint === null) return;
    // CanvasKit binds uniforms when a shader is made, so each frame makes its own.
    const made = shader.effect.makeShaderWithChildren(uniforms, [capture]);
    paint.setShader(made);
    canvas.save();
    // The runtime's origin is the capture's corner, and the shader measures from the element's.
    canvas.translate(run.image.padding, run.image.padding);
    canvas.drawRect(drawing.box, paint);
    canvas.restore();
    made.delete();
  },

  release(run) {
    const drawing = runs.get(run);
    if (drawing === undefined) return;
    drawing.capture?.delete();
    drawing.capture = null;
    drawing.paint?.delete();
    drawing.paint = null;
    drawing.shader = null;
    drawing.uniforms = null;
  },
};
