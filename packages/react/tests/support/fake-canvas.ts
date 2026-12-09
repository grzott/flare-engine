import type { ContextLossEvent, ContextLossTarget } from '../../src/context-loss.js';

/** A `<canvas>` stand-in that holds its listeners and can fire an event at them. */
export interface FakeCanvas extends ContextLossTarget {
  fire(type: string): { defaultPrevented: boolean };
  listenerCount(): number;
}

// The same shape as packages/render-web/tests/postfx-surface.test.ts's fake canvas.
export function makeFakeCanvas(): FakeCanvas {
  const listeners = new Map<string, Set<(event: ContextLossEvent) => void>>();
  return {
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    fire(type) {
      const ev = {
        defaultPrevented: false,
        preventDefault() {
          ev.defaultPrevented = true;
        },
      };
      for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
      return ev;
    },
    listenerCount: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
}
