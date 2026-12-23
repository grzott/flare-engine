import { createContext, useContext } from 'react';
import { type HapticsProvider, NoopHapticsProvider } from './provider.js';

/**
 * React context carrying the active `HapticsProvider`. Defaults to
 * `NoopHapticsProvider`.
 */
// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const HapticsContext: import("react").Context<HapticsProvider> =
  /* @__PURE__ */ createContext<HapticsProvider>(NoopHapticsProvider);

/** Hook returning the current `HapticsProvider`. */
export function useHaptics(): HapticsProvider {
  return useContext(HapticsContext);
}
