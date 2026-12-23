import { createContext, useContext } from 'react';
import type { FocusManager } from './focus.js';

export interface FocusContextValue {
  manager: FocusManager;
  focusedId: string | null;
}

// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const FocusContext: import("react").Context<FocusContextValue | null> =
  createContext<FocusContextValue | null>(null);

export function useFocusManager(): FocusManager | null {
  const ctx = useContext(FocusContext);
  return ctx ? ctx.manager : null;
}

export function useFocusedId(): string | null {
  const ctx = useContext(FocusContext);
  return ctx ? ctx.focusedId : null;
}
