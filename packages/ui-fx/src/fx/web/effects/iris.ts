import type { CanvasKit, Paint, RuntimeEffect, Shader } from 'canvaskit-wasm';
import { IRIS_SKSL } from '../../../core/sksl';
import { timingAt } from '../../../core/timing';
import type { WebEffect, WebRunState } from '../../../web/fx-runtime';
import { createIrisRun, type IrisRun } from '../../iris';

/** What one run draws its iris from. */
interface IrisDrawing {
  iris: IrisRun;
  /** The rect the shader fills, the whole capture, from its own corner: left, top, right, bottom. */
  box: Float32Array;
  /** Made by `prepare`, and `null` before it and after `release`. */
  effect: RuntimeEffect | null;
  capture: Shader | null;
  paint: Paint | null;
}

const runs = new WeakMap<WebRunState, IrisDrawing>();

const compiled = new WeakMap<CanvasKit, RuntimeEffect>();

/** The iris shader compiled by `kit`, made on first use and kept for the kit's life. */
function irisEffectOf(kit: CanvasKit): RuntimeEffect {
  let effect = compiled.get(kit);
  if (effect === undefined) {
    const made = kit.RuntimeEffect.Make(IRIS_SKSL);
    if (made === null) throw new Error('the iris shader did not compile');
    effect = made;
    compiled.set(kit, effect);
  }
  return effect;
}

function drawingOf(run: WebRunState): IrisDrawing {
  const { preset, rect, image } = run;
  if (preset.kind !== 'iris') {
    throw new Error(`the iris effect cannot draw a ${preset.kind} preset`);
  }
  const box = Float32Array.of(
    0,
    0,
    rect.width + 2 * image.padding,
    rect.height + 2 * image.padding,
  );
  return {
    iris: createIrisRun(preset, rect, image, run.press, run.swap),
    box,
    effect: null,
    capture: null,
    paint: null,
  };
}

/**
 * How `iris` draws on the web: the capture's rect, filled by the iris shader with the capture as
 * its child. The shader is compiled once per CanvasKit; a run whose shader does not compile falls
 * back. It draws no sprite.
 *
 * An enter opens the shape over the capture and an exit closes it. In a swap the shape is a hole
 * that opens in the capture.
 */
export const irisEffect: WebEffect = {
  sprites(run) {
    runs.set(run, drawingOf(run));
    return 0;
  },

  prepare(run, kit, image) {
    const drawing = runs.get(run);
    if (drawing === undefined) throw new Error('the iris run was not set up');
    drawing.effect = irisEffectOf(kit);
    const scale = 1 / run.image.pixelRatio;
    // Image pixels to layout pixels from the capture's corner, where the shader samples. Past
    // the capture's edges there is nothing.
    drawing.capture = image.makeShaderOptions(
      kit.TileMode.Decal,
      kit.TileMode.Decal,
      kit.FilterMode.Linear,
      kit.MipmapMode.None,
      [scale, 0, 0, 0, scale, 0, 0, 0, 1],
    );
    drawing.paint = new kit.Paint();
  },

  frame(run, _pool, time) {
    const drawing = runs.get(run);
    if (drawing === undefined) return false;
    const { iris } = drawing;
    const { total } = iris;
    const { progress } = run;
    const playing = progress !== undefined || time < total;
    let seconds = total;
    if (progress !== undefined) seconds = progress.value * total;
    else if (playing) seconds = time;
    const eased = timingAt(iris.samples, iris.delay, iris.duration, seconds);
    // The hole of a swap and the shape of an enter open. An exit's shape closes.
    iris.uniforms[0] = run.swap || run.direction === 1 ? eased : 1 - eased;
    return playing;
  },

  paint(run, canvas) {
    const drawing = runs.get(run);
    if (drawing === undefined) return;
    const { effect, capture, paint } = drawing;
    if (effect === null || capture === null || paint === null) return;
    // CanvasKit binds uniforms when a shader is made, so each frame makes its own.
    const shader = effect.makeShaderWithChildren(drawing.iris.uniforms, [capture]);
    paint.setShader(shader);
    canvas.drawRect(drawing.box, paint);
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
