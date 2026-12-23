import { createContext, useContext } from 'react';
import { type IAPProvider, NoopIAPProvider } from './provider.js';

/** React context carrying the active `IAPProvider`. Defaults to `NoopIAPProvider`. */
// biome-ignore format: the declaration build copies this type as written, and api/ holds it with double quotes
export const IAPContext: import("react").Context<IAPProvider> =
  /* @__PURE__ */ createContext<IAPProvider>(NoopIAPProvider);

/** Hook returning the current `IAPProvider`. */
export function useIAP(): IAPProvider {
  return useContext(IAPContext);
}
