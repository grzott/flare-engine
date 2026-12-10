import type { ReactNode } from 'react';
import { type FlareContextValue, useFlareContext } from '../../src/runtime/provider-context';

/** Renders nothing and hands the context it sees to `onContext`. */
export function ContextProbe({
  onContext,
}: {
  onContext(ctx: FlareContextValue): void;
}): ReactNode {
  onContext(useFlareContext());
  return null;
}
