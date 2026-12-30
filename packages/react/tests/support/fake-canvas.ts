import type { ContextLossEvent, ContextLossTarget } from '../../src/context-loss.js';

/** A `<canvas>` stand-in that holds its listeners and can fire an event at them. */
export interface FakeCanvas extends ContextLossTarget {
  fire(type: string): { defaultPrevented: boolean };
  listenerCount(): number;
}

/** A fake canvas that also has a WebGL context, which `WEBGL_lose_context` can take away. */
export interface FakeGLCanvas extends FakeCanvas {
  getContext(type: string): unknown;
  /** True once the context is lost, by `loseContext()` or by `loseFromOutside()`. */
  isLost(): boolean;
  /** How many listeners the canvas had at each `loseContext()` call. */
  readonly loseCalls: number[];
  /** The browser takes the context away, as it does when a page holds too many. */
  loseFromOutside(): void;
}

/**
 * `makeFakeCanvas()` with a context. Only the type the context was made with returns it; `log`
 * receives `'lose'` at each `loseContext()`.
 */
export function makeFakeGLCanvas(contextType: string, log: (entry: string) => void): FakeGLCanvas {
  const canvas = makeFakeCanvas();
  const loseCalls: number[] = [];
  let lost = false;
  const lossControl = {
    loseContext(): void {
      loseCalls.push(canvas.listenerCount());
      log('lose');
      lost = true;
    },
  };
  const gl = {
    isContextLost: () => lost,
    getExtension: (name: string) => (name === 'WEBGL_lose_context' ? lossControl : null),
  };
  return Object.assign(canvas, {
    getContext: (type: string) => (type === contextType ? gl : null),
    isLost: () => lost,
    loseCalls,
    loseFromOutside(): void {
      lost = true;
    },
  });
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
