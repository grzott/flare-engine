import { useSyncExternalStore } from 'react';

const unsubscribe = (): void => {};
const subscribe = (): (() => void) => unsubscribe;
const onClient = (): boolean => false;
const onServer = (): boolean => true;

/**
 * Whether this render is on a server, or is the one that hydrates what a server rendered. That
 * render has to give what the server gave. The component renders again, with `false`, once it has
 * hydrated. In a component that mounts in the browser it is always `false`.
 */
export function useHydrating(): boolean {
  return useSyncExternalStore(subscribe, onClient, onServer);
}
