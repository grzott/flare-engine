import { describe, expect, it } from 'bun:test';
import { installGameViewMocks } from './support/game-view-mocks.js';

const rig = await installGameViewMocks();

function mountAt(platformOS: string, width: number, height: number): void {
  rig.env.platformOS = platformOS;
  rig.mount();
  const camera = rig.run.camera!;
  camera.viewportWidth = width;
  camera.viewportHeight = height;
}

describe('GameView — scene capture thread', () => {
  // The regression these tests exist to prevent is invisible to assertions about
  // *what* the capture draws: a capture that built the offscreen surface on the
  // JS thread drew correctly and still rendered a black frame on device, because
  // the on-screen <Canvas> cannot sample a surface from the JS thread's GL
  // context. So these assert *where* the work is scheduled. Device evidence:
  // external-review §11.4b.

  it('native: the capture is dispatched to the UI thread once per frame', () => {
    mountAt('ios', 320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.scheduledOnUI).toHaveLength(3);
    rig.unmount();
  });

  it('native: no offscreen surface is built on the JS thread', () => {
    // The precise defect: a surface made here belongs to the JS thread's
    // context and renders black.
    mountAt('ios', 320, 240);
    for (let i = 0; i < 60; i++) rig.tick();
    expect(rig.run.makeOffscreenCalls.length).toBe(0);
    rig.unmount();
  });

  it('native: every frame dispatches the same function reference, not a per-frame closure', () => {
    mountAt('ios', 320, 240);
    rig.tick();
    const first = rig.run.scheduledOnUI.at(-1)?.fn;
    rig.tick();
    expect(rig.run.scheduledOnUI).toHaveLength(2);
    expect(typeof first).toBe('function');
    expect(rig.run.scheduledOnUI.at(-1)?.fn).toBe(first);
    rig.unmount();
  });

  // NOT asserted here, deliberately: that the shipped function still carries its
  // `'worklet'` directive. Bun's test transpile strips the directive from source
  // (observed 2026-09-01 — `String(fn)` shows a bare arrow), while the build's
  // output keeps it, so any source-level assertion tests the transpiler rather
  // than the artifact and would fail while the artifact is correct. Reanimated
  // only hops a function to the UI thread if its Babel plugin saw that directive;
  // lose it in bundling and native silently returns to the black frame with every
  // test here still green. worklet-directive.test.ts guards it on the built dist.

  it('native: makeNonTextureImage not called — no GPU→CPU readback', () => {
    // Forcing the readback also fixes the black frame, at a per-frame cost.
    // This asserts we took the threading fix, not the readback workaround.
    mountAt('ios', 320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.makeNonTextureImageCount).toBe(0);
    rig.unmount();
  });

  it('native: the loop does not redraw the canvas itself — the shared value does', () => {
    // The capture writes sceneImage, and Skia redraws the canvas on that change.
    // A redraw() on top presents every frame twice, and on a Pixel 7 the UI
    // thread then waited a third of its time for a free buffer (#1134).
    mountAt('android', 320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.redrawCount).toBe(0);
    rig.unmount();
  });

  it('web: the loop redraws the canvas once per frame', () => {
    mountAt('web', 320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.redrawCount).toBe(3);
    rig.unmount();
  });

  it('web: still captures on the JS thread — one context, no dispatch', () => {
    // Web has a single thread, so the JS-thread capture is same-context by
    // construction. The native fix must not drag it onto a dispatch it does
    // not need.
    mountAt('web', 320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.scheduledOnUI).toHaveLength(0);
    expect(rig.run.makeOffscreenCalls.length).toBe(1);
    expect(rig.run.makeNonTextureImageCount).toBe(3);
    rig.unmount();
  });
});

// ---------------------------------------------------------------------------
// The native capture's body. The mocked scheduleOnUI only records the dispatch,
// so these run it by hand against the mocked Skia, once per frame, the way the
// UI thread would. run.sharedValues[0] is sceneImage, the value <Image> samples.
// ---------------------------------------------------------------------------

function mountNativeAt(width: number, height: number): { value: unknown } {
  mountAt('ios', width, height);
  return rig.run.sharedValues[0]!;
}

function captureFrame(): void {
  rig.tick();
  rig.runScheduledCapture();
}

describe('GameView — native capture worklet body', () => {
  it('three frames at one size share one offscreen surface, draw each frame picture and publish its snapshot', () => {
    const sceneImage = mountNativeAt(320, 240);
    const published: unknown[] = [];

    for (let i = 0; i < 3; i++) {
      captureFrame();
      published.push(sceneImage.value);
    }

    expect(rig.run.makeOffscreenCalls).toEqual([{ width: 320, height: 240 }]);
    expect(rig.run.finishedPictures).toHaveLength(3);
    expect(rig.run.drawnPictures).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      expect(rig.run.drawnPictures[i]).toBe(rig.run.finishedPictures[i]);
      expect((published[i] as { kind: string }).kind).toBe('snapshot');
    }
    expect(new Set(published).size).toBe(3);
    expect(rig.run.surfaceFlushCount).toBe(3);
    expect(rig.run.makeNonTextureImageCount).toBe(0);
    rig.unmount();
  });

  it('a pixel-ratio change reallocates the surface once at the new physical size', () => {
    mountNativeAt(320, 240);
    captureFrame();

    rig.env.pixelRatio = 2;
    rig.fireDimensionsChange();
    captureFrame();
    captureFrame();

    expect(rig.run.makeOffscreenCalls).toEqual([
      { width: 320, height: 240 },
      { width: 640, height: 480 },
    ]);
    expect(rig.run.drawPictureCount).toBe(3);
    rig.unmount();
  });

  it('a rotation that swaps width and height reallocates the surface', () => {
    mountNativeAt(320, 240);
    captureFrame();

    const camera = rig.run.camera!;
    camera.viewportWidth = 240;
    camera.viewportHeight = 320;
    captureFrame();

    expect(rig.run.makeOffscreenCalls).toEqual([
      { width: 320, height: 240 },
      { width: 240, height: 320 },
    ]);
    rig.unmount();
  });

  it.each([
    ['returns null', true],
    ['throws', 'throws'],
  ] as const)(
    'a surface allocation that %s draws nothing and keeps the last published image; the next frame retries',
    (_label, failure) => {
      const sceneImage = mountNativeAt(320, 240);
      captureFrame();
      const lastGood = sceneImage.value;
      expect((lastGood as { kind: string }).kind).toBe('snapshot');

      rig.run.camera!.viewportWidth = 400;
      rig.env.makeOffscreenFails = failure;
      captureFrame();

      expect(rig.run.makeOffscreenCalls).toHaveLength(2);
      expect(rig.run.drawPictureCount).toBe(1);
      expect(sceneImage.value).toBe(lastGood);

      rig.env.makeOffscreenFails = false;
      captureFrame();

      expect(rig.run.makeOffscreenCalls).toEqual([
        { width: 320, height: 240 },
        { width: 400, height: 240 },
        { width: 400, height: 240 },
      ]);
      expect(rig.run.drawPictureCount).toBe(2);
      expect((sceneImage.value as { kind: string }).kind).toBe('snapshot');
      expect(sceneImage.value).not.toBe(lastGood);
      rig.unmount();
    },
  );
});
