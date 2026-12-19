import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHydrating } from '../runtime/hydrating';

/**
 * Renders `children` into `document.body`. A server sends no portal and React cannot hydrate one,
 * so it renders nothing on a server, and nothing in the browser until the page has hydrated.
 */
export function BodyPortal({ children }: { children: ReactNode }): ReactNode {
  return useHydrating() ? null : createPortal(children, document.body);
}
