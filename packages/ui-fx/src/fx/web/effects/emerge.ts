import type { CanvasKit, Paint, RuntimeEffect, Shader } from 'canvaskit-wasm';
import { EMERGE_SKSL } from '../../../core/sksl';
import { timingAt } from '../../../core/timing';
import type { WebEffect, WebRunState } from '../../../web/fx-runtime';
import { createEmergeRun, type EmergeRun } from '../../emerge';

/** What one run draws its emerge from. */
interface EmergeDrawing {
  emerge: EmergeRun;
  /** The rect the shader fills, from the element's corner: left, top, right, bottom. */
  box: Float32Array;
  /** Made by `prepare`, and `null` before it and after `release`. */
  effect: RuntimeEffect | null;
  capture: Shader | null;
  paint: Paint | null;
}

const runs = new WeakMap<WebRunState, EmergeDrawing>();

const compiled = new WeakMap<CanvasKit, RuntimeEffect>();

/** The emerge shader compiled by `kit`, made on first use and kept for the kit's life. */
function emergeEffectOf(kit: CanvasKit): RuntimeEffect {
  let effect = compiled.get(kit);
  if (effect === undefined) {
    const made = kit.RuntimeEffect.Make(EMERGE_SKSL);
    if (made === null) throw new Error('the emerge shader did not compile');
    effect = made;
    compiled.set(kit, effect);
  }
  return effect;
}

function drawingOf(run: WebRunState): EmergeDrawing {
  const { preset, rect, image } = run;
  if (preset.kind !== 'emerge') {
    throw new Error(`the emerge effect cannot draw a ${preset.kind} preset`);
  }
  const emerge = createEmergeRun(preset, rect, image);
  const { reach } = emerge;
  const box = Float32Array.of(-reach, -reach, rect.width + reach, rect.height + reach);
  return { emerge, box, effect: null, capture: null, paint: null };
}

/**
 * How the shader `emerge` draws on the web: a rect around the element, filled by the emerge
 * shader with the capture as its child. The rect reaches as far as the capture, the way the
 * element comes and its long shadow do. The shader is compiled once per CanvasKit; a run whose
 * shader does not compile falls back. It draws no sprite.
 *
 * An enter comes out of the shadow, and an exit sinks back into it.
 */
export const emergeEffect: WebEffect = {
  sprites(run) {
    runs.set(run, drawingOf(run));
    return 0;
  },

  prepare(run, kit, image) {
    const drawing = runs.get(run);
    if (drawing === undefined) throw new Error('the emerge run was not set up');
    drawing.effect = emergeEffectOf(kit);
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
    const { emerge } = drawing;
    const { total } = emerge;
    const { progress } = run;
    const playing = progress !== undefined || time < total;
    let seconds = total;
    if (progress !== undefined) seconds = progress.value * total;
    else if (playing) seconds = time;
    const eased = timingAt(emerge.samples, emerge.delay, emerge.duration, seconds);
    // An exit is the emerge backwards: it starts at rest and ends unseen.
    emerge.uniforms[0] = run.direction === 1 ? eased : 1 - eased;
    return playing;
  },

  paint(run, canvas) {
    const drawing = runs.get(run);
    if (drawing === undefined) return;
    const { effect, capture, paint } = drawing;
    if (effect === null || capture === null || paint === null) return;
    // CanvasKit binds uniforms when a shader is made, so each frame makes its own.
    const shader = effect.makeShaderWithChildren(drawing.emerge.uniforms, [capture]);
    paint.setShader(shader);
    const corner = run.image.padding;
    canvas.save();
    // The shader measures from the element's corner.
    canvas.translate(corner, corner);
    canvas.drawRect(drawing.box, paint);
    canvas.restore();
    shader.delete();
  },

  release(run) {
    const drawing = runs.get(run);
    if (drawing === undefined) return;
    drawing.capture?.delete();
    drawing.capture = null;
    drawing.paint?.delete();
    drawing.paint = null;
    drawing.effect = null;
  },
};
