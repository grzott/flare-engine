import type { GameLoop } from '@flare-engine/core';
import { useEffect, useState } from 'react';

// At 60 updates per second this is 4 renders per second.
const REFRESH_EVERY = 15;

const bump = (version: number): number => version + 1;

/**
 * Re-renders the calling component every `REFRESH_EVERY` loop updates while
 * `active`, and whenever the returned function is called.
 *
 * What the devtools components display (buffer depth, pause state, the entity
 * list) lives in plain objects that the loop and the scrubber mutate in place,
 * so React is never told it changed. The components that show it poll instead,
 * each on its own state, which leaves the context value and its other
 * consumers alone.
 */
export function useLoopRefresh(loop: GameLoop, active: boolean): () => void {
  const [, setVersion] = useState(0);
  useEffect(() => {
    if (!active) return;
    let updates = 0;
    return loop.onUpdate.add(() => {
      updates++;
      if (updates % REFRESH_EVERY === 0) setVersion(bump);
    });
  }, [loop, active]);
  return () => setVersion(bump);
}
