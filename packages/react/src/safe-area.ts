import { createContext, useContext } from 'react';

export interface SafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const SafeAreaContext: import("react").Context<SafeArea | null> =
  createContext<SafeArea | null>(null);

export function useSafeArea(): SafeArea {
  const value = useContext(SafeAreaContext);
  if (value === null) {
    throw new Error('useSafeArea must be used inside a <GameView>');
  }
  return value;
}
