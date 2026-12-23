import { createContext, type ReactNode, useContext } from 'react';
import { createPresetRegistry, type PresetRegistry } from '../core/registry';
import type { ElementCapture, FxRuntime, ReducedMotionSource } from './contracts';

/** Renders its children into the provider's overlay layer, above the app. */
export type OverlayPortal = (props: { children: ReactNode }) => ReactNode;

export interface FlareContextValue {
  registry: PresetRegistry;
  reducedMotion: ReducedMotionSource;
  /** The snapshot runtime of the nearest FX host, or `null` without one. */
  fx: FxRuntime | null;
  /** Captures an element for the nearest FX host's effects, or `null` without a host. */
  capture: ElementCapture | null;
  overlay: OverlayPortal | null;
  /**
   * Mounts a nested FX host around `children`, for content that draws above the app's own (a
   * modal). On the web `root` is the element its canvas is appended to, in place of
   * `document.body`: what is in the top layer covers a canvas outside it.
   */
  hostFactory: ((children?: ReactNode, root?: unknown) => ReactNode) | null;
  rtl: boolean;
}

const unsubscribe = (): void => {};

/**
 * The source of an element without a provider. It reports unreduced motion; an element whose
 * platform knows the setting reads `ElementPlatform.reducedAtLaunch` in its place.
 */
export const NO_REDUCED_MOTION_SOURCE: ReducedMotionSource = {
  get: () => false,
  subscribe: () => unsubscribe,
};

// What an element gets without a provider: live presets only.
const DEFAULT_CONTEXT: FlareContextValue = {
  registry: /* @__PURE__ */ createPresetRegistry(),
  reducedMotion: NO_REDUCED_MOTION_SOURCE,
  fx: null,
  capture: null,
  overlay: null,
  hostFactory: null,
  rtl: false,
};

export const FlareContext: import('react').Context<FlareContextValue> =
  /* @__PURE__ */ createContext<FlareContextValue>(DEFAULT_CONTEXT);

export function useFlareContext(): FlareContextValue {
  return useContext(FlareContext);
}
