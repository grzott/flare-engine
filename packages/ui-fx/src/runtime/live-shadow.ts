import { cloneElement, type ReactElement, type ReactNode } from 'react';
import type { LiveShadow } from '../core/live';
import type { LiveDriver } from './contracts';

/**
 * `driver`, telling `apply` the shadow of each preset before it plays: that of a live emerge, or
 * `null` for a preset that has none.
 */
export function withShadow(
  driver: LiveDriver,
  apply: (shadow: LiveShadow | null) => void,
): LiveDriver {
  return {
    ...driver,
    play(c, direction, o) {
      apply(c.shadow);
      driver.play(c, direction, o);
    },
  };
}

/**
 * `host` with `overlay` as its last child, after the `children` it was given. A host whose
 * children are a function, as a pressable's may be, is returned as it is.
 *
 * The children keep their places among the host's children, so they stay mounted when the overlay
 * comes and goes. `overlay` needs a `key`.
 */
export function withOverlayChild(
  host: ReactElement,
  children: unknown,
  overlay: ReactElement,
): ReactElement {
  if (typeof children === 'function') return host;
  const own: ReactNode[] = Array.isArray(children) ? children : [children as ReactNode];
  return cloneElement(host, undefined, ...own, overlay);
}
