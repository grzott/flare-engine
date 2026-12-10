import type { Context } from 'react';

export interface ContextReader {
  /** Drop-in for `react`'s `useContext`: the provided value, else the context's own default. */
  useContext<T>(context: Context<T>): T;
  /** Stand in for a `<Context.Provider value>` above the caller. */
  provide<T>(context: Context<T>, value: T): void;
  /** Forget every provided value, so each context reads its default again. */
  reset(): void;
}

/**
 * The default a real `createContext(defaultValue)` stored. React keeps it on the context object
 * as `_currentValue`, which is not public API, so a React that renames it fails here by name.
 */
function defaultOf<T>(context: Context<T>): T {
  if (!('_currentValue' in context)) {
    throw new Error('React no longer stores a context default on `_currentValue`');
  }
  return context._currentValue as T;
}

/**
 * Lets a test run a `useContext`-based hook without a renderer: mock only `react`'s `useContext`
 * with `reader.useContext` and keep `createContext` real.
 */
export function createContextReader(): ContextReader {
  const provided = new Map<unknown, unknown>();
  return {
    useContext<T>(context: Context<T>): T {
      return provided.has(context) ? (provided.get(context) as T) : defaultOf(context);
    },
    provide<T>(context: Context<T>, value: T): void {
      provided.set(context, value);
    },
    reset(): void {
      provided.clear();
    },
  };
}
