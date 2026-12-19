import { type ReactNode, useMemo, useRef } from 'react';
import { createPresetRegistry, type PresetRegistry } from '../core/registry';
import type { ReducedMotionSource } from '../runtime/contracts';
import { FlareContext, type FlareContextValue } from '../runtime/provider-context';
import { webReducedMotionSource } from '../web/reduced-motion';
import { BodyPortal } from './body-portal';

export interface FlareProviderProps {
  children?: ReactNode;
  /** Resolves the preset names its elements use. Defaults to an empty registry of its own. */
  registry?: PresetRegistry;
  /** Defaults to the `prefers-reduced-motion` media query. */
  reducedMotion?: ReducedMotionSource;
  /** Whether `'start'` is the right edge. Defaults to `false`. */
  rtl?: boolean;
}

// The source's media-query listener is never removed, so every provider shares the one made here.
let defaultReducedMotion: ReducedMotionSource | null = null;

/**
 * The root of ui-fx in a React DOM app: it gives the elements below it their preset registry,
 * reduced-motion source and writing direction, and an overlay that portals into `document.body`.
 * It renders no element of its own.
 *
 * It imports no CanvasKit: snapshot presets play their live fallback until a `FlareFxHost`, which
 * comes from `./fx`, is mounted inside it.
 */
export function FlareProvider({
  children,
  registry,
  reducedMotion,
  rtl = false,
}: FlareProviderProps): ReactNode {
  const ownRegistry = useRef<PresetRegistry | null>(null);

  let resolvedRegistry = registry;
  if (resolvedRegistry === undefined) {
    ownRegistry.current ??= createPresetRegistry();
    resolvedRegistry = ownRegistry.current;
  }
  let source = reducedMotion;
  if (source === undefined) {
    defaultReducedMotion ??= webReducedMotionSource();
    source = defaultReducedMotion;
  }

  const value = useMemo<FlareContextValue>(
    () => ({
      registry: resolvedRegistry,
      reducedMotion: source,
      fx: null,
      capture: null,
      overlay: BodyPortal,
      hostFactory: null,
      rtl,
    }),
    [resolvedRegistry, source, rtl],
  );

  return <FlareContext.Provider value={value}>{children}</FlareContext.Provider>;
}
