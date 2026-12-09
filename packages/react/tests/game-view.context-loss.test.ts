import { describe, expect, it } from 'bun:test';
import { type FakeCanvas, makeFakeCanvas } from './support/fake-canvas.js';
import { findByType, installGameViewMocks } from './support/game-view-mocks.js';

const rig = await installGameViewMocks();

// ---------------------------------------------------------------------------
// A lost WebGL context on the web leaves the field black for good. GameView
// finds the on-screen <canvas> under its container View, listens for
// webglcontextlost / webglcontextrestored on it, and on a loss drops the scene
// capture and remounts <Canvas> under a new key.
//
// The mocked state setter stores the new epoch and does not render, so a test
// that needs the remount calls rig.rerender(), as React would after the setter.
// ---------------------------------------------------------------------------

interface Host {
  /** The canvas the container's querySelector returns. A remount swaps it. */
  canvas: FakeCanvas | null;
  querySelector(selector: string): FakeCanvas | null;
}

/** Mount with the container View's ref pointing at a DOM-like node that holds `canvas`. */
function mountWithCanvas(canvas: FakeCanvas | null): { host: Host; selectors: string[] } {
  const selectors: string[] = [];
  const host: Host = {
    canvas,
    querySelector(selector) {
      selectors.push(selector);
      return host.canvas;
    },
  };
  rig.mount({}, { host });
  const camera = rig.run.camera!;
  camera.viewportWidth = 320;
  camera.viewportHeight = 240;
  return { host, selectors };
}

/** Apply what the epoch setter was last handed to `from`, as React would. */
function lastEpochFrom(from: number): unknown {
  const arg = rig.run.setArgs.canvasEpoch.at(-1);
  return typeof arg === 'function' ? (arg as (n: number) => number)(from) : arg;
}

describe('GameView — WebGL context loss on the web', () => {
  it('web: listens for both events on the canvas found under the container View', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    const { selectors } = mountWithCanvas(canvas);

    expect(selectors).toEqual(['canvas']);
    expect(canvas.listenerCount()).toBe(2);
    rig.unmount();
  });

  it('web: calls preventDefault on the loss', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    mountWithCanvas(canvas);

    expect(canvas.fire('webglcontextlost').defaultPrevented).toBe(true);
    rig.unmount();
  });

  it('web: loss then restore drops the capture, bumps the <Canvas> epoch and removes the old listeners', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    mountWithCanvas(canvas);
    rig.tick();
    expect(rig.run.makeOffscreenCalls).toHaveLength(1);
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(0);

    canvas.fire('webglcontextlost');
    canvas.fire('webglcontextrestored');

    // The capture went with its surface, and the shared value no longer holds
    // an image that dispose() released.
    expect(rig.run.surfaceDisposeCount).toBe(1);
    expect(rig.run.sharedValues[0]?.value).toBeNull();
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(1);
    expect(lastEpochFrom(0)).toBe(1);
    expect(canvas.listenerCount()).toBe(0);

    // The next frame captures into a new offscreen surface.
    rig.tick();
    expect(rig.run.makeOffscreenCalls).toHaveLength(2);
    expect(rig.run.sharedValues[0]?.value).not.toBeNull();
    rig.unmount();
  });

  it('web: a loss with no restore recovers on the next frame, and that frame draws into a new surface', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    mountWithCanvas(canvas);
    rig.tick();

    canvas.fire('webglcontextlost');
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(0);
    expect(canvas.listenerCount()).toBe(2);

    rig.tick();

    expect(rig.run.surfaceDisposeCount).toBe(1);
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(1);
    expect(lastEpochFrom(3)).toBe(4);
    expect(canvas.listenerCount()).toBe(0);
    expect(rig.run.makeOffscreenCalls).toHaveLength(2);
    expect(rig.run.sharedValues[0]?.value).not.toBeNull();
    rig.unmount();
  });

  it('web: the loss RN-Skia causes as it unmounts the old canvas starts no second remount', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    mountWithCanvas(canvas);
    rig.tick();
    canvas.fire('webglcontextlost');
    rig.tick();
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(1);

    // What the unmounting <canvas> reports after its loseContext().
    canvas.fire('webglcontextlost');
    rig.tick();
    rig.tick();

    expect(rig.run.setArgs.canvasEpoch).toHaveLength(1);
    expect(rig.run.makeOffscreenCalls).toHaveLength(2);
    rig.unmount();
  });

  it('web: frames with no loss never touch the epoch or the capture', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    mountWithCanvas(canvas);

    for (let i = 0; i < 10; i++) rig.tick();

    expect(rig.run.setArgs.canvasEpoch).toHaveLength(0);
    expect(rig.run.makeOffscreenCalls).toHaveLength(1);
    expect(rig.run.surfaceDisposeCount).toBe(0);
    rig.unmount();
  });

  it('web: unmount removes the listeners', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    mountWithCanvas(canvas);
    expect(canvas.listenerCount()).toBe(2);

    rig.unmount();

    expect(canvas.listenerCount()).toBe(0);
  });

  it('web: a container with no canvas under it mounts and runs without listening', () => {
    rig.env.platformOS = 'web';
    mountWithCanvas(null);
    expect(() => rig.tick()).not.toThrow();
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(0);
    rig.unmount();
  });

  it('<Canvas> is keyed by the epoch, so a changed epoch remounts it', () => {
    rig.env.viewport = { w: 320, h: 240 };
    const first = findByType(rig.mount().tree, 'Canvas');
    rig.unmount();
    rig.env.canvasEpoch = 1;
    const second = findByType(rig.mount().tree, 'Canvas');
    rig.unmount();

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.key).toBe(0);
    expect(second!.key).toBe(1);
  });

  it('web: the render after a recovery keys <Canvas> anew and watches the canvas it mounted', () => {
    rig.env.platformOS = 'web';
    const first = makeFakeCanvas();
    const { host, selectors } = mountWithCanvas(first);
    rig.tick();
    first.fire('webglcontextlost');
    first.fire('webglcontextrestored');

    // The remounted <Canvas> puts a new <canvas> element under the container.
    const second = makeFakeCanvas();
    host.canvas = second;
    rig.rerender();

    expect(findByType(rig.run.tree, 'Canvas')?.key).toBe(1);
    expect(selectors).toEqual(['canvas', 'canvas']);
    expect(first.listenerCount()).toBe(0);
    expect(second.listenerCount()).toBe(2);

    // The new canvas is watched like the first: its loss recovers on the next frame.
    second.fire('webglcontextlost');
    rig.tick();
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(2);
    expect(second.listenerCount()).toBe(0);
    rig.rerender();
    expect(findByType(rig.run.tree, 'Canvas')?.key).toBe(2);
    rig.unmount();
  });

  it('web: a render between a loss and its restore keeps the watch and the pending loss', () => {
    rig.env.platformOS = 'web';
    const canvas = makeFakeCanvas();
    const { selectors } = mountWithCanvas(canvas);
    canvas.fire('webglcontextlost');

    rig.rerender();

    expect(selectors).toEqual(['canvas']);
    expect(canvas.listenerCount()).toBe(2);
    canvas.fire('webglcontextrestored');
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(1);
    rig.unmount();
  });

  it('native: the container is never queried and no listener is added', () => {
    rig.env.platformOS = 'ios';
    const canvas = makeFakeCanvas();
    const { selectors } = mountWithCanvas(canvas);
    rig.tick();

    expect(selectors).toEqual([]);
    expect(canvas.listenerCount()).toBe(0);
    expect(rig.run.setArgs.canvasEpoch).toHaveLength(0);
    rig.unmount();
  });
});
