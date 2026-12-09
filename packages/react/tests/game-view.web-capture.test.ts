import { describe, expect, it } from 'bun:test';
import { installGameViewMocks } from './support/game-view-mocks.js';

const rig = await installGameViewMocks();

// ---------------------------------------------------------------------------
// On web the scene capture is driven from the frame callback, not a passive
// effect: onPreRender captures the frame's picture into one cached offscreen
// surface and assigns the image to a shared value. A setState-in-a-passive-effect
// chain here trips React's NESTED_PASSIVE_UPDATE_LIMIT and costs two React
// renders per frame. The surface is w*pd × h*pd; that size is asserted in
// game-view.test.ts with the other pixel-density cases.
// ---------------------------------------------------------------------------

function mountWebAt(width: number, height: number): void {
  rig.env.platformOS = 'web';
  rig.mount();
  const camera = rig.run.camera!;
  camera.viewportWidth = width;
  camera.viewportHeight = height;
}

describe('GameView — web scene capture', () => {
  it('web: each frame draws one capture', () => {
    mountWebAt(320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.drawPictureCount).toBe(3);
    rig.unmount();
  });

  it('web: the scene image shared value is assigned once per frame', () => {
    mountWebAt(320, 240);
    rig.tick();
    rig.tick();
    rig.tick();
    expect(rig.run.sharedValueSetCount).toBe(3);
    rig.unmount();
  });

  it('web: one offscreen surface across a long run', () => {
    mountWebAt(320, 240);
    for (let i = 0; i < 60; i++) rig.tick();
    expect(rig.run.makeOffscreenCalls.length).toBe(1);
    rig.unmount();
  });

  it('web: unmount disposes the offscreen surface', () => {
    mountWebAt(320, 240);
    rig.tick();
    expect(rig.run.surfaceDisposeCount).toBe(0);
    rig.unmount();
    expect(rig.run.surfaceDisposeCount).toBe(1);
  });
});
