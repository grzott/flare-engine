import { createContext, useContext } from 'react';
import { type AchievementsProvider, NoopAchievementsProvider } from './provider.js';

/**
 * React context carrying the active `AchievementsProvider`. Defaults to
 * `NoopAchievementsProvider`.
 */
// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const AchievementsContext: import("react").Context<AchievementsProvider> =
  /* @__PURE__ */ createContext<AchievementsProvider>(NoopAchievementsProvider);

/** Hook returning the current `AchievementsProvider`. */
export function useAchievements(): AchievementsProvider {
  return useContext(AchievementsContext);
}
