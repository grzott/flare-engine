import { type Context, createContext, useContext, useSyncExternalStore } from 'react';

/** The part of each screen edge the system covers, in pixels. */
export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_INSETS = /* @__PURE__ */ createContext<SafeAreaInsets | null>(null);

let context = NO_INSETS;
let asked = false;
const listeners = new Set<() => void>();

const current = (): Context<SafeAreaInsets | null> => context;

// The package is an optional peer. A dynamic import whose rejection is handled is the form a
// bundler lets stay unresolved when the app does not have it (Metro: `allowOptionalDependencies`),
// where a static import fails the bundle.
function ask(): void {
  asked = true;
  import('react-native-safe-area-context').then(
    (lib) => {
      context = lib.SafeAreaInsetsContext;
      for (const listener of listeners) listener();
    },
    () => {},
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // From the first effect that needs it, so neither an import nor a server render asks.
  if (!asked) ask();
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The insets the nearest `SafeAreaProvider` of `react-native-safe-area-context` gives, or `null`
 * when there is none above, or the app does not have that package. The package is loaded on the
 * first mount that asks, so the first render answers `null` and the insets follow in a render of
 * their own.
 */
export function useOptionalSafeAreaInsets(): SafeAreaInsets | null {
  return useContext(useSyncExternalStore(subscribe, current, current));
}
