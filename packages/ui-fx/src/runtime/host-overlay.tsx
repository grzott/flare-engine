import { type ReactNode, useMemo } from 'react';
import { FlareContext, type OverlayPortal, useFlareContext } from './provider-context';

function hostOverlay(Parent: OverlayPortal): OverlayPortal {
  return function HostOverlay({ children }: { children: ReactNode }): ReactNode {
    // Read where the content is sent from, below the host, so it is the host's value as of this
    // render. The layer `Parent` renders into may be outside the host, where the value is not.
    const value = useFlareContext();
    return (
      <Parent>
        <FlareContext.Provider value={value}>{children}</FlareContext.Provider>
      </Parent>
    );
  };
}

/**
 * The `overlay` an FX host provides in place of `parent`, the one above it: what is sent through
 * it is rendered by `parent`, under the context of the component that sent it. So overlay content
 * finds the host it was sent from under, as the content of a DOM portal does.
 *
 * It is the same component for as long as `parent` is, so the content stays mounted when the host
 * renders again. Without a `parent` there is none.
 */
export function useHostOverlay(parent: OverlayPortal | null): OverlayPortal | null {
  return useMemo(() => (parent === null ? null : hostOverlay(parent)), [parent]);
}
