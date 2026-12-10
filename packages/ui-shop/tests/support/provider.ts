// `@flare-engine/iap` resolves through its package exports to its built `dist/`, not its `src/`.
// `turbo test` builds it first; a direct `bun test` here runs against whatever dist is on disk.
import type { IAPProvider } from '@flare-engine/iap';
import { NoopIAPProvider } from '@flare-engine/iap';

/** `NoopIAPProvider` with `overrides` on top; a new identity on every call. */
export function makeProvider(overrides: Partial<IAPProvider> = {}): IAPProvider {
  return { ...NoopIAPProvider, ...overrides };
}
