import { createContext, useContext } from 'react';
import { type LeaderboardsProvider, NoopLeaderboardsProvider } from './provider.js';

/**
 * React context carrying the active `LeaderboardsProvider`. Defaults to
 * `NoopLeaderboardsProvider` so `useLeaderboards()` never throws on a bare
 * tree — consumers wrap their app in a `<LeaderboardsContext.Provider>` with
 * a real adapter when they need one.
 */
// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const LeaderboardsContext: import("react").Context<LeaderboardsProvider> =
  /* @__PURE__ */ createContext<LeaderboardsProvider>(NoopLeaderboardsProvider);

/** Hook returning the current `LeaderboardsProvider`. */
export function useLeaderboards(): LeaderboardsProvider {
  return useContext(LeaderboardsContext);
}
