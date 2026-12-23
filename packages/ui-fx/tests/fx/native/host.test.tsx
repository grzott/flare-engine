import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Activity, createRef, type ReactNode, StrictMode } from 'react';
import type { View } from 'react-native';
import { shatter } from '../../../src/core/presets';
import type { NativeEffects } from '../../../src/fx/native/host';
import type { FxRuntime } from '../../../src/runtime/contracts';
import { FlareContext, type FlareContextValue } from '../../../src/runtime/provider-context';
import { ContextProbe } from '../../support/context-probe';
import { expectSameNode, expectSameNodes, installDom } from '../../support/dom';
import { createFakeTarget, createTestContext, staticReducedMotion } from '../../support/fakes';
import { installReanimatedMock } from '../../support/mock-reanimated';
import { installRnMock } from '../../support/mock-rn';
import { createMockImage, installSkiaMock } from '../../support/mock-skia';
import { settle, settleFrames, start } from '../../support/run';
import {
  cancel,
  displayMode,
  done,
  drawFirstFrame,
  firstFrame,
  layerEffects,
  layers,
  type MountedHost,
  mountHost,
  mountTree,
  unmountAll,
  unmountNow,
} from './support';

installDom();
const rn = installRnMock();
installReanimatedMock();
const skia = installSkiaMock();
displayMode.install();

// Loaded after the mocks, so the host never reaches the real Skia.
const { CAPTURE_PADDING, FlareFxHost, FxCaptureRoot, handOff, NativeFxHost } = await import(
  '../../../src/fx/native/host'
);
const { captureView } = await import('../../../src/fx/native/capture');

beforeEach(() => {
  rn.reset();
  skia.reset();
});

afterEach(unmountAll);

/** A host whose every preset draws with a layer that records itself in `layers`. */
const mount = (): MountedHost => mountHost(<NativeFxHost effects={layerEffects()} />);

/** How many more times a run asks for a capture that failed, a frame apart, before it falls back. */
const RETRIES = 5;

describe('FlareFxHost', () => {
  test('renders its children and one absolute-fill canvas that takes no touches', () => {
    const view = mountTree(
      <FlareFxHost>
        <span data-testid="app" />
      </FlareFxHost>,
    );

    expect(view.container.querySelector('[data-testid="app"]')).not.toBeNull();
    expect(view.container.querySelectorAll('[data-skia="canvas"]')).toHaveLength(1);
    // The canvas comes last, so it draws above the app.
    expect(view.container.lastElementChild?.getAttribute('data-skia')).toBe('canvas');
    expect(skia.canvas.mounts).toBe(1);
    expect(skia.canvas.props?.pointerEvents).toBe('none');
    expect(skia.canvas.props?.style).toEqual({
      position: 'absolute',
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
    });
  });

  test('provides the runtime and the nested-host factory, and keeps the rest of the context', () => {
    // No field the host leaves alone is at its default, so a host that reset one would show.
    const parent = createTestContext({ reducedMotion: staticReducedMotion(true), rtl: true });
    const { ctx } = mountHost(<NativeFxHost effects={layerEffects()} />, (host) => (
      <FlareContext.Provider value={parent}>{host}</FlareContext.Provider>
    ));

    expect(typeof ctx().fx?.run).toBe('function');
    expect(typeof ctx().hostFactory).toBe('function');
    expect(ctx().overlay).toBeNull();
    expect(ctx().rtl).toBe(true);
    expect(ctx().registry).toBe(parent.registry);
    expect(ctx().reducedMotion).toBe(parent.reducedMotion);
  });

  test('provides a capture of the view behind a ref, which carries the capture padding', async () => {
    const { capture } = mount().ctx();
    if (capture === null) throw new Error('the host provided no capture');
    const ref = { current: {} };
    skia.nextImage = createMockImage(148, 88);

    const image = await capture(ref, 2048);

    expect(skia.captured).toHaveLength(1);
    expect(skia.captured[0]).toBe(ref.current);
    expect(image?.handle).toBe(skia.nextImage);
    expect(image?.padding).toBe(CAPTURE_PADDING);
  });

  test('the runtime is the same object on every render', () => {
    const { fx, view } = mount();
    const after: FlareContextValue[] = [];
    view.rerender(
      <NativeFxHost effects={layerEffects()}>
        <ContextProbe onContext={(ctx) => after.push(ctx)} />
      </NativeFxHost>,
    );
    // The probe has to have rendered again, or this compares the first render with itself.
    expect(after.length).toBeGreaterThan(0);
    expect(after.at(-1)?.fx).toBe(fx);
  });

  test('the nested-host factory mounts a second canvas', () => {
    const { ctx } = mount();
    const factory = ctx().hostFactory;
    if (factory === null) throw new Error('no factory');
    mountTree(factory());

    expect(skia.canvas.mounts).toBe(2);
  });

  test('the nested host wraps the children it is given, with a runtime of its own', () => {
    const { ctx, fx } = mount();
    const factory = ctx().hostFactory;
    if (factory === null) throw new Error('no factory');
    let inner: FlareContextValue | null = null;
    const nested = mountTree(
      factory(
        <ContextProbe
          onContext={(seen) => {
            inner = seen;
          }}
        />,
      ),
    );
    const within = inner as FlareContextValue | null;

    expect(within?.fx).not.toBeNull();
    expect(within?.fx).not.toBe(fx);
    // The canvas comes after the children, so it draws above them.
    expect(nested.container.lastElementChild?.getAttribute('data-skia')).toBe('canvas');
  });

  test('passes the android surface options to the canvas, and omits them without any', () => {
    mount();
    expect(skia.canvas.props !== null && 'android' in skia.canvas.props).toBe(false);

    const android = { surfaceType: 'SurfaceView', zOrderOnTop: true } as const;
    mountTree(<FlareFxHost android={android}>{null}</FlareFxHost>);
    expect(skia.canvas.props?.android).toEqual(android);
  });
});

describe('a run', () => {
  test('measures, captures at 2048 px, mounts, hands off, ends and unmounts, in that order', async () => {
    const { fx } = mount();
    const preset = shatter();
    const { target, events } = start(fx, preset);

    expect(target.measures).toBe(1);
    expect(target.captures).toEqual([]);
    expect(layers).toHaveLength(0);

    await settle();
    expect(target.captures).toEqual([2048]);
    expect(layers).toHaveLength(1);
    const layer = layers[0]!;
    expect(layer.run.preset).toBe(preset);
    expect(layer.run.rect).toEqual({ x: 10, y: 20, width: 100, height: 40 });
    expect(layer.run.image).toBe(target.images[0]!);
    expect(layer.run.direction).toBe(-1);
    expect(layer.run.hidden).toBe(target.hidden);
    expect(layer.run.startTime.value).toBe(-1);
    expect(events).toEqual([]);
    expect(target.hidden.value).toBe(0);

    firstFrame(layer);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);

    done(layer, true);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(layers).toHaveLength(0);
  });

  test('the first-frame worklet hides the target and reports to JS in one call', async () => {
    const { fx } = mount();
    const { target, events } = start(fx, shatter());
    await settle();
    const layer = layers[0]!;

    handOff(layer.run.hidden, () => {
      // `onHandoff` sees the target already hidden: the same tick, never a frame later.
      expect(target.hidden.value).toBe(1);
      layer.onFirstFrame();
    });

    expect(events).toEqual(['handoff']);
  });

  test('a capture that lands after the target unmounted mounts no layer and ends unfinished', async () => {
    const { fx } = mount();
    const { target, run, events } = start(fx, shatter(), { deferCapture: true });
    await settle();
    expect(target.captures).toEqual([2048]);

    // An unmounting element cancels its run.
    expect(cancel(run)).toBe(true);
    expect(events).toEqual([]);

    target.landCaptures();
    await settle();
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['end:false']);
    expect(target.hidden.value).toBe(0);
  });

  test('a capture that lands after the host unmounted mounts no layer and ends unfinished', async () => {
    const { fx, view } = mount();
    const { target, events } = start(fx, shatter(), { deferCapture: true });
    await settle();

    unmountNow(view);
    target.landCaptures();
    await settle();

    expect(layers).toHaveLength(0);
    expect(events).toEqual(['end:false']);
  });

  test('a capture that cannot be taken falls back once and never hands off', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    target.capture = (maxPx) => {
      target.captures.push(maxPx);
      return Promise.resolve(null);
    };
    const { events } = start(fx, shatter(), { target });
    await settle();
    await settleFrames(RETRIES);

    expect(target.captures).toHaveLength(1 + RETRIES);
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['fallback']);
  });

  test('a rejected makeImageFromView falls back once and never hands off', async () => {
    const { fx } = mount();
    const ref = { current: {} };
    const target = createFakeTarget();
    target.capture = (maxPx) => captureView(ref, maxPx, CAPTURE_PADDING);
    skia.nextImage = null;
    const { events } = start(fx, shatter(), { target });
    await settle();
    await settleFrames(RETRIES);

    expect(skia.captured).toEqual(Array(1 + RETRIES).fill(ref.current));
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['fallback']);
  });

  test('a capture that fails once is taken again on the next frame, and the effect plays', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    const capture = target.capture;
    target.capture = (maxPx) => {
      if (target.captures.length > 0) return capture(maxPx);
      target.captures.push(maxPx);
      return Promise.reject(new Error('the view has no size yet'));
    };
    const { events } = start(fx, shatter(), { target, direction: 1 });
    await settle();

    // The run waits for a frame: it has neither fallen back nor captured again.
    expect(target.captures).toEqual([2048]);
    expect(events).toEqual([]);
    expect(layers).toHaveLength(0);

    await settleFrames(1);
    expect(target.captures).toEqual([2048, 2048]);
    expect(target.measures).toBe(1);
    expect(layers).toHaveLength(1);
    expect(layers[0]!.run.image).toBe(target.images[0]!);

    firstFrame(layers[0]!);
    done(layers[0]!, true);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('a capture that fails on every frame is given up after five more, and falls back once', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    target.capture = (maxPx) => {
      target.captures.push(maxPx);
      return Promise.reject(new Error('the capture failed'));
    };
    const { events } = start(fx, shatter(), { target, direction: 1 });
    await settle();

    for (let retry = 1; retry <= RETRIES; retry++) {
      expect(events).toEqual([]);
      await settleFrames(1);
      expect(target.captures).toHaveLength(1 + retry);
    }
    expect(events).toEqual(['fallback']);
    expect(layers).toHaveLength(0);

    // Nothing is left waiting for a frame.
    await settleFrames(2);
    expect(target.captures).toHaveLength(1 + RETRIES);
    expect(events).toEqual(['fallback']);
  });

  test('a run cancelled while it waits for a frame captures no more and ends unfinished', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    target.capture = (maxPx) => {
      target.captures.push(maxPx);
      return Promise.resolve(null);
    };
    const { run, events } = start(fx, shatter(), { target, direction: 1 });
    await settle();
    expect(events).toEqual([]);

    expect(cancel(run)).toBe(true);
    // Not before the frame: the run ends when what it waits for lands, as with a capture.
    expect(events).toEqual([]);
    await settleFrames(1);

    expect(target.captures).toEqual([2048]);
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['end:false']);
  });

  test('the host unmounting while a run waits for a frame ends it once, and captures no more', async () => {
    const { fx, view } = mount();
    const target = createFakeTarget();
    target.capture = (maxPx) => {
      target.captures.push(maxPx);
      return Promise.resolve(null);
    };
    const { events } = start(fx, shatter(), { target, direction: 1 });
    await settle();

    unmountNow(view);
    expect(events).toEqual(['end:false']);
    await settleFrames(1);

    expect(target.captures).toEqual([2048]);
    expect(events).toEqual(['end:false']);
  });

  /** A host under an `<Activity>` that `show` hides and shows again, with its layout effects. */
  const mountUnderActivity = (
    effects: NativeEffects = layerEffects(),
  ): { fx: FxRuntime; show(visible: boolean): void } => {
    const tree = (visible: boolean): ReactNode => (
      <Activity mode={visible ? 'visible' : 'hidden'}>
        <NativeFxHost effects={effects}>
          <ContextProbe
            onContext={(ctx) => {
              seen = ctx.fx;
            }}
          />
        </NativeFxHost>
      </Activity>
    );
    let seen: FxRuntime | null = null;
    const view = mountTree(tree(true));
    if (seen === null) throw new Error('the host provided no runtime');
    return { fx: seen, show: (visible) => view.rerender(tree(visible)) };
  };

  test('a capture that lands after the host was hidden and shown again mounts no layer', async () => {
    const { fx, show } = mountUnderActivity();
    const { target, events } = start(fx, shatter(), { deferCapture: true });
    await settle();

    show(false);
    expect(events).toEqual(['end:false']);
    show(true);
    target.landCaptures();
    await settle();

    // The run ended with the host's effects: its capture has nothing left to start.
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['end:false']);
    expect(target.hidden.value).toBe(0);
  });

  test('with no effect for a preset, such a capture reports no fallback after the end', async () => {
    const { fx, show } = mountUnderActivity(() => null);
    const { target, events } = start(fx, shatter(), { deferCapture: true });
    await settle();

    show(false);
    show(true);
    target.landCaptures();
    await settle();

    expect(events).toEqual(['end:false']);
  });

  test('a host hidden and shown again while a run waits for a frame captures no more', async () => {
    const { fx, show } = mountUnderActivity();
    const target = createFakeTarget();
    target.capture = (maxPx) => {
      target.captures.push(maxPx);
      return Promise.resolve(null);
    };
    const { events } = start(fx, shatter(), { target, direction: 1 });
    await settle();

    show(false);
    show(true);
    await settleFrames(RETRIES);

    expect(target.captures).toEqual([2048]);
    expect(events).toEqual(['end:false']);
  });

  test('a target that measures null is never captured and falls back', async () => {
    const { fx } = mount();
    const target = createFakeTarget({ rect: null });
    const { events } = start(fx, shatter(), { target });
    await settle();

    expect(target.captures).toEqual([]);
    expect(events).toEqual(['fallback']);
  });

  test.each([
    ['width', { x: 0, y: 0, width: 0, height: 40 }],
    ['height', { x: 0, y: 0, width: 100, height: 0 }],
  ])('a target of no %s is never captured and falls back', async (_side, rect) => {
    const { fx } = mount();
    const target = createFakeTarget({ rect });
    const { events } = start(fx, shatter(), { target });
    await settle();

    expect(target.measures).toBe(1);
    expect(target.captures).toEqual([]);
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['fallback']);
  });

  test('a capture that rejects falls back once, and leaves the host nothing to end', async () => {
    const { fx, view } = mount();
    const target = createFakeTarget();
    target.capture = (maxPx) => {
      target.captures.push(maxPx);
      return Promise.reject(new Error('the capture failed'));
    };
    const { events } = start(fx, shatter(), { target });
    await settle();
    await settleFrames(RETRIES);

    expect(target.captures).toHaveLength(1 + RETRIES);
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['fallback']);

    // A run the host still held would end unfinished here.
    unmountNow(view);
    expect(events).toEqual(['fallback']);
  });

  test('a measure that rejects is never captured, and falls back the same way', async () => {
    const { fx, view } = mount();
    const target = createFakeTarget();
    target.measure = () => Promise.reject(new Error('the view is gone'));
    const { events } = start(fx, shatter(), { target });
    await settle();

    expect(target.captures).toEqual([]);
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['fallback']);

    unmountNow(view);
    expect(events).toEqual(['fallback']);
  });

  test('with no effect for a preset, the run is captured and then falls back', async () => {
    const { fx } = mountHost(<NativeFxHost effects={() => null} />);
    const { target, events } = start(fx, shatter());
    await settle();

    expect(target.captures).toEqual([2048]);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
  });

  test('a cancel between the UI-thread hide and onHandoff undoes the hide and ends the run', async () => {
    const { fx } = mount();
    const { target, run, events } = start(fx, shatter());
    await settle();
    const layer = layers[0]!;

    drawFirstFrame(layer);
    expect(target.hidden.value).toBe(1);

    expect(cancel(run)).toBe(true);
    expect(target.hidden.value).toBe(0);
    expect(layers).toHaveLength(0);
    expect(events).toEqual(['end:false']);

    // The first frame's report reaches JS late: the run is over, so nothing is handed off.
    layer.onFirstFrame();
    layer.onDone(true);
    expect(events).toEqual(['end:false']);
    expect(target.hidden.value).toBe(0);
  });

  test('a cancel after onHandoff returns false and leaves the run playing', async () => {
    const { fx } = mount();
    const { target, run, events } = start(fx, shatter());
    await settle();
    const layer = layers[0]!;
    firstFrame(layer);

    expect(cancel(run)).toBe(false);
    await settle();
    expect(layers).toHaveLength(1);
    expect(target.hidden.value).toBe(1);
    expect(events).toEqual(['handoff']);

    done(layer, true);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('a cancel of an enter after onHandoff unmounts its layer, shows the target and ends the run once', async () => {
    const { fx } = mount();
    const { target, run, events } = start(fx, shatter(), { direction: 1 });
    await settle();
    const layer = layers[0]!;
    firstFrame(layer);
    expect(target.hidden.value).toBe(1);
    expect(displayMode.calls.at(-1)).toBe('set');

    expect(cancel(run)).toBe(true);
    expect(layers).toHaveLength(0);
    expect(target.hidden.value).toBe(0);
    expect(layer.run.ended.value).toBe(true);
    expect(events).toEqual(['handoff', 'end:false']);
    expect(displayMode.calls.at(-1)).toBe('clear');

    // The layer's own end reaches JS late, and so does a second cancel: the run is over.
    layer.onDone(true);
    expect(cancel(run)).toBe(false);
    expect(events).toEqual(['handoff', 'end:false']);
  });

  test('a cancelled enter is marked as ended before its target is shown', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    const seen: boolean[] = [];
    let value = 0;
    target.hidden = {
      get value(): number {
        return value;
      },
      set value(next: number) {
        // The UI thread applies the two writes in the order JS made them.
        if (next === 0) seen.push(layers[0]?.run.ended.value === true);
        value = next;
      },
    };
    const { run } = start(fx, shatter(), { target, direction: 1 });
    await settle();
    firstFrame(layers[0]!);

    expect(cancel(run)).toBe(true);
    expect(value).toBe(0);
    expect(seen).toEqual([true]);
  });

  test('a second cancel returns false and ends nothing twice', async () => {
    const { fx } = mount();
    const { run, events } = start(fx, shatter());
    await settle();

    expect(cancel(run)).toBe(true);
    expect(cancel(run)).toBe(false);
    expect(events).toEqual(['end:false']);
  });

  test('the host unmounting ends a playing run unfinished, and an exit stays hidden', async () => {
    const { fx, view } = mount();
    const { target, events } = start(fx, shatter());
    await settle();
    firstFrame(layers[0]!);
    expect(target.hidden.value).toBe(1);

    unmountNow(view);
    expect(events).toEqual(['handoff', 'end:false']);
    // The element is on its way out: showing it again would flash it.
    expect(target.hidden.value).toBe(1);
  });

  test('the host unmounting after the handoff of an enter shows the target again', async () => {
    const { fx, view } = mount();
    const { target, events } = start(fx, shatter(), { direction: 1 });
    await settle();
    expect(layers[0]!.run.direction).toBe(1);
    firstFrame(layers[0]!);
    expect(target.hidden.value).toBe(1);
    expect(events).toEqual(['handoff']);

    unmountNow(view);
    // Only the overlay's last frame would have revealed the element, and that frame never comes.
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:false']);
  });

  test('the host unmounting before handoff shows the target again', async () => {
    const { fx, view } = mount();
    const { target, events } = start(fx, shatter());
    await settle();
    drawFirstFrame(layers[0]!);

    unmountNow(view);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['end:false']);
  });

  test('runs under StrictMode', async () => {
    const { fx } = mountHost(<NativeFxHost effects={layerEffects()} />, (host) => (
      <StrictMode>{host}</StrictMode>
    ));
    const { events } = start(fx, shatter());
    await settle();
    expect(layers).toHaveLength(1);

    firstFrame(layers[0]!);
    done(layers[0]!, true);
    expect(events).toEqual(['handoff', 'end:true']);
  });
});

describe('captureView', () => {
  test('captures the view behind the ref and reports its size, pixel ratio and padding', async () => {
    rn.pixelRatio = 3;
    const handle = createMockImage(444, 276);
    skia.nextImage = handle;
    const ref = { current: {} };

    const image = await captureView(ref, 2048, 24);

    expect(skia.captured).toEqual([ref.current]);
    expect(image).toEqual({ width: 444, height: 276, pixelRatio: 3, padding: 24, handle });
    expect(skia.surfaces).toHaveLength(0);
    expect(handle.disposed).toBe(false);
  });

  test('downscales a 1080x1920 capture at pixel ratio 3 to 2048 px on its longer side', async () => {
    rn.pixelRatio = 3;
    const full = createMockImage(3240, 5760);
    skia.nextImage = full;

    const image = await captureView({ current: {} }, 2048, 24);

    expect(image).not.toBeNull();
    expect(Math.max(image!.width, image!.height)).toBe(2048);
    expect(image!.width).toBe(1152);
    // The image still covers the same layout box, so its pixel ratio shrinks with it.
    expect(image!.pixelRatio).toBeCloseTo((3 * 2048) / 5760, 10);
    expect(image!.padding).toBe(24);

    expect(skia.surfaces).toHaveLength(1);
    const surface = skia.surfaces[0]!;
    expect([surface.width, surface.height]).toEqual([1152, 2048]);
    expect(surface.draws).toHaveLength(1);
    const draw = surface.draws[0]!;
    expect(draw.image).toBe(full);
    expect([draw.src.x, draw.src.y, draw.src.width, draw.src.height]).toEqual([0, 0, 3240, 5760]);
    expect([draw.dest.x, draw.dest.y, draw.dest.width, draw.dest.height]).toEqual([
      0, 0, 1152, 2048,
    ]);
    expect(draw.filter).toBe(1);
    expect(image!.handle).toBe(surface.snapshot);
    // The full-size bitmap is tens of megabytes, so it is released at once.
    expect(full.disposed).toBe(true);
    // The surface it was redrawn on goes too. The snapshot is the caller's to keep.
    expect(surface.disposes).toBe(1);
    expect(surface.snapshot?.disposed).toBe(false);
  });

  test('a wide capture is limited by its width', async () => {
    skia.nextImage = createMockImage(4096, 1000);
    const image = await captureView({ current: {} }, 2048, 0);
    expect([image!.width, image!.height]).toEqual([2048, 500]);
  });

  test('a capture at the limit is not redrawn', async () => {
    skia.nextImage = createMockImage(2048, 100);
    await captureView({ current: {} }, 2048, 0);
    expect(skia.surfaces).toHaveLength(0);
  });

  test('resolves null when makeImageFromView rejects', async () => {
    skia.nextImage = null;
    expect(await captureView({ current: {} }, 2048, 24)).toBeNull();
  });

  test('resolves null when makeImageFromView resolves null', async () => {
    skia.captureResult = 'null';
    const ref = { current: {} };

    expect(await captureView(ref, 2048, 24)).toBeNull();
    expect(skia.captured).toEqual([ref.current]);
    expect(skia.surfaces).toHaveLength(0);
  });

  test('resolves null when the downscale surface cannot be made', async () => {
    skia.nextImage = createMockImage(3240, 5760);
    skia.failSurface = true;
    expect(await captureView({ current: {} }, 2048, 24)).toBeNull();
  });

  test('resolves null, with the full-size capture released, when Surface.Make throws', async () => {
    const full = createMockImage(3240, 5760);
    skia.nextImage = full;
    skia.failSurface = 'throws';
    expect(await captureView({ current: {} }, 2048, 24)).toBeNull();
    expect(full.disposed).toBe(true);
  });

  describe('on react-native-skia 3, where the factory is Surface.MakeRaster and throws', () => {
    test('downscales on the surface MakeRaster returns', async () => {
      const full = createMockImage(3240, 5760);
      skia.nextImage = full;
      skia.surfaceFactory = 'MakeRaster';

      const image = await captureView({ current: {} }, 2048, 24);

      expect(skia.surfaces).toHaveLength(1);
      const surface = skia.surfaces[0]!;
      expect([surface.width, surface.height]).toEqual([1152, 2048]);
      expect(surface.draws).toHaveLength(1);
      expect(image?.handle).toBe(surface.snapshot);
      expect(surface.disposes).toBe(1);
    });

    test('resolves null, with the full-size capture released, when MakeRaster throws', async () => {
      const full = createMockImage(3240, 5760);
      skia.nextImage = full;
      skia.surfaceFactory = 'MakeRaster';
      skia.failSurface = 'throws';
      expect(await captureView({ current: {} }, 2048, 24)).toBeNull();
      expect(skia.surfaces).toHaveLength(1);
      expect(full.disposed).toBe(true);
    });
  });
});

describe('FxCaptureRoot', () => {
  test('is a view Fabric may not flatten, larger than its child by the padding on every side', () => {
    const ref = createRef<View>();
    const view = mountTree(
      <FxCaptureRoot ref={ref} padding={24}>
        <span data-testid="element" />
      </FxCaptureRoot>,
    );

    const root = view.container.firstElementChild;
    expectSameNode(ref.current, root);
    const props = rn.props(root);
    expect(props.collapsable).toBe(false);
    // The margin takes back what the padding adds, so the element stays where it was.
    expect(props.style).toEqual({ padding: 24, margin: -24 });
    expect(props.pointerEvents).toBe('box-none');
    expect(root?.querySelector('[data-testid="element"]')).not.toBeNull();
  });

  test('pads by 24 px unless told otherwise', () => {
    const view = mountTree(<FxCaptureRoot ref={createRef<View>()}>{null}</FxCaptureRoot>);
    expect(CAPTURE_PADDING).toBe(24);
    expect(rn.props(view.container.firstElementChild).style).toEqual({ padding: 24, margin: -24 });
  });

  test('a capture through it is of the padded root, and carries the padding', async () => {
    const ref = createRef<View>();
    const view = mountTree(
      <FxCaptureRoot ref={ref} padding={16}>
        <span />
      </FxCaptureRoot>,
    );
    skia.nextImage = createMockImage(132, 72);

    const image = await captureView(ref, 2048, 16);

    expectSameNodes(skia.captured, [view.container.firstElementChild]);
    expect(image?.padding).toBe(16);
  });
});
