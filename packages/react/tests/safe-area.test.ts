import { afterEach, describe, expect, it } from 'bun:test';
import type { SafeArea } from '../src/safe-area.js';
import { findByType, installGameViewMocks } from './support/game-view-mocks.js';

// The shared mocks make useContext return rig.env.contextValue, which stands in
// for what a <SafeAreaProvider> (or, for useSafeArea, a <GameView>) would
// supply, and make useSafeAreaInsets() throw as it does with no provider.
const rig = await installGameViewMocks();
const { useSafeArea } = await import('../src/safe-area.js');

const RN_SAC_INSETS: SafeArea = { top: 44, right: 0, bottom: 34, left: 0 };

/** The value GameView's outermost Provider, the safe-area one, was rendered with. */
function providedSafeArea(): unknown {
  const provider = findByType(rig.run.tree, 'Provider');
  expect(provider).not.toBeNull();
  return provider?.props.value;
}

afterEach(() => {
  rig.unmount();
});

describe('useSafeArea', () => {
  it('returns the context value when a provider supplies one', () => {
    const expected: SafeArea = { top: 10, right: 5, bottom: 20, left: 5 };
    rig.env.contextValue = expected;
    expect(useSafeArea()).toBe(expected);
  });

  it('throws when the context is null (outside GameView)', () => {
    rig.env.contextValue = null;
    expect(() => useSafeArea()).toThrow('useSafeArea must be used inside a <GameView>');
  });
});

describe('GameView safe-area integration', () => {
  it('provides the context insets when no safeArea prop is given', () => {
    rig.env.contextValue = RN_SAC_INSETS;
    rig.mount({});
    expect(providedSafeArea()).toBe(RN_SAC_INSETS);
  });

  it('provides the explicit safeArea prop, ignoring context insets', () => {
    rig.env.contextValue = RN_SAC_INSETS;
    const explicit: SafeArea = { top: 99, right: 1, bottom: 88, left: 2 };
    rig.mount({ safeArea: explicit });
    expect(providedSafeArea()).toBe(explicit);
  });

  it('an explicit zero-insets prop beats non-zero context insets', () => {
    // Non-zero context insets and an identity check: an all-zero prop that is
    // treated as "unset" resolves to the context value or the fallback object.
    rig.env.contextValue = RN_SAC_INSETS;
    const explicitZero: SafeArea = { top: 0, right: 0, bottom: 0, left: 0 };
    rig.mount({ safeArea: explicitZero });
    expect(providedSafeArea()).toBe(explicitZero);
  });
});

// GameView reads SafeAreaInsetsContext through useContext, which is null here.
// A GameView that called useSafeAreaInsets() instead would throw on mount.
describe('GameView safe-area — no provider', () => {
  it('no provider + explicit safeArea: mounts without throwing and provides the explicit value', () => {
    rig.env.contextValue = null;
    const explicit: SafeArea = { top: 20, right: 0, bottom: 0, left: 0 };
    expect(() => rig.mount({ safeArea: explicit })).not.toThrow();
    expect(providedSafeArea()).toBe(explicit);
  });

  it('no provider + no safeArea: mounts without throwing and falls back to zero insets', () => {
    rig.env.contextValue = null;
    expect(() => rig.mount({})).not.toThrow();
    expect(providedSafeArea()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });
});
