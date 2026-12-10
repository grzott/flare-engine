import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { shaderEffect } from '../../../src/core/custom';
import { disintegrate, dust, type SnapshotPreset, shatter } from '../../../src/core/presets';
import { installDom } from '../../support/dom';
import { installReanimatedMock } from '../../support/mock-reanimated';
import { installRnMock } from '../../support/mock-rn';
import { installSkiaMock } from '../../support/mock-skia';
import { settle } from '../../support/run';
import {
  displayMode,
  frame,
  freshHost,
  mountHost,
  type Played,
  playOn,
  propOf,
  unmountAll,
} from './support';

installDom();
installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();
displayMode.install();

// Loaded after the mocks, so the host never reaches the real Reanimated or Skia.
let { FlareFxHost } = await import('../../../src/fx/native/host');

beforeEach(async () => {
  // The shader layers keep what they compiled for the life of the process, so each test takes
  // new ones: they have compiled nothing, whatever ran before.
  ({ FlareFxHost } = await freshHost(
    'fx/native/layers/dust',
    'fx/custom-shader',
    'fx/native/layers/custom-shader',
  ));
  skia.reset();
  reanimated.reset();
});

afterEach(unmountAll);

/** Starts a swap run of `preset` on a new public host, and waits for its layer to mount. */
const swap = (preset: SnapshotPreset): Promise<Played> =>
  playOn(mountHost(<FlareFxHost />).fx, preset, { swap: true });

/** The `u_progress` the shader of the run's layer was last given. */
const progress = (): number =>
  propOf<Record<string, number | number[]>>(skia.shader.props, 'uniforms').u_progress as number;

// The swap of an iris, which draws the old content through a hole, is in iris.test.tsx.
describe('a swap with a snapshot preset that is no iris', () => {
  test('dust is held at its start until it is resumed, and never hides its target', async () => {
    const { run, target } = await swap(dust({ duration: 1, easing: 'linear' }));
    frame(0);
    frame(2);
    expect(progress()).toBe(0);
    expect(target.hidden.value).toBe(0);
    act(() => run.resume());
    frame(2.5);
    expect(progress()).toBeCloseTo(0.5, 5);
    expect(target.hidden.value).toBe(0);
  });

  test('a shader effect is held at its start until it is resumed', async () => {
    const preset = shaderEffect({
      sksl: 'uniform shader image; uniform float u_progress; uniform float2 u_size; half4 main(float2 xy) { return image.eval(xy); }',
      duration: 1,
      easing: 'linear',
    });
    const { run, target } = await swap(preset);
    frame(0);
    frame(2);
    expect(progress()).toBe(0);
    act(() => run.resume());
    frame(2.5);
    expect(progress()).toBeCloseTo(0.5, 5);
    expect(target.hidden.value).toBe(0);
  });

  test.each([
    ['shards', shatter()],
    ['grains', disintegrate()],
  ])('%s are held too: the run lasts its length from the resume', async (_name, preset) => {
    const { run, target, events } = await swap(preset);
    frame(0);
    // Long past the run's length.
    frame(50);
    expect(events).toEqual(['handoff']);
    act(() => run.resume());
    frame(50.1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(0);
    frame(60);
    await settle();
    expect(events).toEqual(['handoff', 'end:true']);
  });
});
