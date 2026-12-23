import { expect, test } from 'bun:test';
import { slide } from '../../src/core/presets';
import { installDom } from '../support/dom';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMounts, installSafeAreaMock } from '../support/rn-harness';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
installSafeAreaMock();

// Reduce motion is on when the app starts, and the OS never answers: the first screen mounts
// before it can.
reanimated.reducedAtLaunch = true;
rn.reduceMotionAnswer = () => new Promise(() => {});

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const { FlareProvider, FlareView } = await import('../../src/index');

const { mount } = createMounts();

const ENTER = slide({ from: 'right', duration: 0.6 });
const FALLBACK_MS = 150;

/** The duration in ms of each timing started since the last call. */
const started = (): (number | undefined)[] => reanimated.timings.splice(0).map((t) => t.duration);

test('an enter on the first screen plays its fallback, before the OS has answered', () => {
  mount(
    <FlareProvider>
      <FlareView enter={ENTER} />
    </FlareProvider>,
  );
  expect(started()).toEqual([FALLBACK_MS]);
});

test('an element without a provider plays its fallback', () => {
  mount(<FlareView enter={ENTER} />);
  expect(started()).toEqual([FALLBACK_MS]);
});

test("reduceMotion: 'never' plays the preset itself, with and without a provider", () => {
  mount(
    <FlareProvider>
      <FlareView enter={ENTER} reduceMotion="never" />
    </FlareProvider>,
  );
  mount(<FlareView enter={ENTER} reduceMotion="never" />);
  expect(started()).toEqual([600, 600]);
});

test('a source given to the provider is the only one read', () => {
  mount(
    <FlareProvider reducedMotion={{ get: () => false, subscribe: () => () => {} }}>
      <FlareView enter={ENTER} />
    </FlareProvider>,
  );
  expect(started()).toEqual([600]);
});

test('without a provider and with reduce motion off at launch, the preset itself plays', () => {
  reanimated.reducedAtLaunch = false;
  try {
    mount(<FlareView enter={ENTER} />);
    expect(started()).toEqual([600]);
  } finally {
    reanimated.reducedAtLaunch = true;
  }
});
