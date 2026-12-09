export type EventfulCanvas = HTMLCanvasElement & {
  /** Dispatches a `type` event to its listeners and returns it, so `defaultPrevented` can be read. */
  fire: (type: string) => Event;
  /** Listeners currently registered, over every event type. */
  listenerCount: () => number;
};

/** A stand-in `<canvas>`: a size and an event target, enough for `createPostFxSurface`. */
export function makeEventfulCanvas(width = 100, height = 100): EventfulCanvas {
  const listeners = new Map<string, Set<EventListener>>();
  const canvas = {
    width,
    height,
    addEventListener(type: string, fn: EventListener) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type: string, fn: EventListener) {
      listeners.get(type)?.delete(fn);
    },
    fire(type: string) {
      let defaultPrevented = false;
      const ev = {
        type,
        preventDefault: () => {
          defaultPrevented = true;
        },
        get defaultPrevented() {
          return defaultPrevented;
        },
      } as unknown as Event;
      for (const fn of listeners.get(type) ?? []) fn(ev);
      return ev;
    },
    listenerCount: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
  return canvas as unknown as EventfulCanvas;
}
