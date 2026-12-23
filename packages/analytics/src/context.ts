import { createContext, useContext } from 'react';
import { type AnalyticsProvider, NoopAnalyticsProvider } from './provider.js';

/**
 * React context carrying the active `AnalyticsProvider`. Defaults to
 * `NoopAnalyticsProvider`.
 */
// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const AnalyticsContext: import("react").Context<AnalyticsProvider> =
  /* @__PURE__ */ createContext<AnalyticsProvider>(NoopAnalyticsProvider);

/** Hook returning the current `AnalyticsProvider`. */
export function useAnalytics(): AnalyticsProvider {
  return useContext(AnalyticsContext);
}
