import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { GameContextValue } from '../src/game-context.js';

// ---- Inline stub types (no @flare-engine/ecs dependency) ----

type Unsubscribe = () => void;

class InlineSignal<T = void> {
  readonly handlers = new Set<(v: T) => void>();
  addCalls = 0;
  add(fn: (v: T) => void): Unsubscribe {
    this.addCalls++;
    this.handlers.add(fn);
    return () => {
      this.handlers.delete(fn);
    };
  }
  emit(v: T): void {
    for (const h of [...this.handlers]) h(v);
  }
}

class InlineQuery {
  readonly onEntityAdded = new InlineSignal<number>();
  readonly onEntityRemoved = new InlineSignal<number>();
  private entities: number[] = [];
  addEntity(id: number): void {
    this.entities.push(id);
    this.onEntityAdded.emit(id);
  }
  removeEntity(id: number): void {
    const i = this.entities.indexOf(id);
    if (i !== -1) {
      this.entities.splice(i, 1);
      this.onEntityRemoved.emit(id);
    }
  }
  [Symbol.iterator]() {
    return this.entities[Symbol.iterator]();
  }
}

class InlineGameLoop {
  readonly onUpdate = new InlineSignal<number>();
}

// ---- React mock ----
let mockContextValue: unknown = null;
const pendingEffects: (() => (() => void) | undefined)[] = [];

/** Every value a useState setter was called with, in call order. */
const setStateCalls: unknown[] = [];

// Per-call-site hook slots, so calling the same hook again models a re-render:
// refs persist, and useCallback / useEffect honour their deps the way React
// does (unchanged deps -> same callback, effect not re-run).
const hookSlots: unknown[] = [];
let hookIndex = 0;

interface DepsSlot {
  deps: readonly unknown[] | undefined;
  value: unknown;
}

function depsEqual(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  return a.every((v, i) => Object.is(v, b[i]));
}

/** Starts a re-render of the same component: slots persist, the cursor rewinds. */
function rerender(): void {
  hookIndex = 0;
}

mock.module('react', () => ({
  createContext: (def: unknown) => ({ _default: def }),
  useContext: (_ctx: unknown) => mockContextValue,
  useEffect: (fn: () => (() => void) | undefined, deps?: readonly unknown[]) => {
    const idx = hookIndex++;
    const prev = hookSlots[idx] as DepsSlot | undefined;
    if (prev !== undefined && depsEqual(prev.deps, deps)) return;
    hookSlots[idx] = { deps, value: undefined };
    pendingEffects.push(fn);
  },
  useRef: (init: unknown) => {
    const idx = hookIndex++;
    if (hookSlots[idx] === undefined) hookSlots[idx] = { current: init };
    return hookSlots[idx];
  },
  useMemo: (fn: () => unknown) => fn(),
  useCallback: (fn: unknown, deps?: readonly unknown[]) => {
    const idx = hookIndex++;
    const prev = hookSlots[idx] as DepsSlot | undefined;
    if (prev !== undefined && depsEqual(prev.deps, deps)) return prev.value;
    hookSlots[idx] = { deps, value: fn };
    return fn;
  },
  useState: (init: unknown) => {
    const val = typeof init === 'function' ? (init as () => unknown)() : init;
    return [
      val,
      (next: unknown) => {
        setStateCalls.push(next);
      },
    ];
  },
}));

beforeEach(() => {
  mockContextValue = null;
  pendingEffects.length = 0;
  setStateCalls.length = 0;
  hookSlots.length = 0;
  hookIndex = 0;
});

/** Flush all pending effects (simulates React commit phase). */
function flushEffects(): (() => void)[] {
  const cleanups: (() => void)[] = [];
  while (pendingEffects.length > 0) {
    const fn = pendingEffects.shift()!;
    const cleanup = fn();
    if (typeof cleanup === 'function') cleanups.push(cleanup);
  }
  return cleanups;
}

const { useGame, useEntity, useGameLoop } = await import('../src/hooks.js');

// ---- Tests ----

describe('useGame', () => {
  it('throws when context is null', () => {
    mockContextValue = null;
    expect(() => useGame()).toThrow('useGame must be used inside a <GameView>');
  });

  it('returns context when provided', () => {
    const fakeCtx = {
      world: {},
      camera: {},
      input: {},
      audio: {},
      assets: {},
      scenes: {},
      loop: {},
    } as unknown as GameContextValue;
    mockContextValue = fakeCtx;
    const result = useGame();
    expect(result).toBe(fakeCtx);
  });
});

describe('useEntity', () => {
  it('returns initial empty entity list for empty query', () => {
    const query = new InlineQuery();
    const entities = useEntity(query as never);
    expect(entities).toEqual([]);
  });

  it('subscribes to query signals after effects flush', () => {
    const query = new InlineQuery();
    useEntity(query as never);
    flushEffects();

    expect(query.onEntityAdded.handlers.size).toBeGreaterThan(0);
    expect(query.onEntityRemoved.handlers.size).toBeGreaterThan(0);
  });

  it('unsubscribes on cleanup', () => {
    const query = new InlineQuery();
    useEntity(query as never);
    const cleanups = flushEffects();

    for (const cleanup of cleanups) cleanup();

    expect(query.onEntityAdded.handlers.size).toBe(0);
    expect(query.onEntityRemoved.handlers.size).toBe(0);
  });

  it('returns a snapshot of a populated query on the first render', () => {
    const query = new InlineQuery();
    query.addEntity(3);
    query.addEntity(7);

    const entities = useEntity(query as never);

    expect(entities).toEqual([3, 7]);
    // A snapshot, not the live query: a later membership change does not reach it.
    query.addEntity(9);
    expect(entities).toEqual([3, 7]);
  });

  it('sets a fresh snapshot each time an entity is added or removed', () => {
    const query = new InlineQuery();
    query.addEntity(3);
    query.addEntity(7);
    useEntity(query as never);
    flushEffects();
    // The effect's initial sync.
    expect(setStateCalls).toEqual([[3, 7]]);

    query.addEntity(9);
    expect(setStateCalls).toHaveLength(2);
    expect(setStateCalls[1]).toEqual([3, 7, 9]);

    query.removeEntity(3);
    expect(setStateCalls).toHaveLength(3);
    expect(setStateCalls[2]).toEqual([7, 9]);

    // Each value is its own array: the earlier ones were not mutated in place.
    expect(setStateCalls[0]).toEqual([3, 7]);
    expect(setStateCalls[1]).toEqual([3, 7, 9]);
    expect(setStateCalls[1]).not.toBe(setStateCalls[0]);
    expect(setStateCalls[2]).not.toBe(setStateCalls[1]);
  });

  it('picks up an entity added between render and effect', () => {
    const query = new InlineQuery();
    query.addEntity(3);
    query.addEntity(7);
    expect(useEntity(query as never)).toEqual([3, 7]);

    // No handler is subscribed yet, so only the effect's own sync can see this.
    query.addEntity(9);
    expect(setStateCalls).toEqual([]);

    flushEffects();
    expect(setStateCalls).toEqual([[3, 7, 9]]);
  });
});

describe('useGameLoop', () => {
  it('registers callback on loop.onUpdate after effects flush', () => {
    const loop = new InlineGameLoop();
    mockContextValue = {
      world: {},
      camera: {},
      input: {},
      audio: {},
      assets: {},
      scenes: {},
      loop,
    };

    let called = false;
    useGameLoop(() => {
      called = true;
    });
    flushEffects();

    loop.onUpdate.emit(0.016);
    expect(called).toBe(true);
  });

  it('unregisters callback on cleanup', () => {
    const loop = new InlineGameLoop();
    mockContextValue = {
      world: {},
      camera: {},
      input: {},
      audio: {},
      assets: {},
      scenes: {},
      loop,
    };

    let callCount = 0;
    useGameLoop(() => {
      callCount++;
    });
    const cleanups = flushEffects();

    loop.onUpdate.emit(0.016);
    expect(callCount).toBe(1);

    for (const cleanup of cleanups) cleanup();

    loop.onUpdate.emit(0.016);
    expect(callCount).toBe(1);
  });

  it('forwards the dt the loop emits to the callback', () => {
    const loop = new InlineGameLoop();
    mockContextValue = { loop };

    const received: number[] = [];
    useGameLoop((dt) => {
      received.push(dt);
    });
    flushEffects();

    loop.onUpdate.emit(0.016);
    loop.onUpdate.emit(0.033);

    expect(received).toEqual([0.016, 0.033]);
  });

  it('invokes the latest callback after a re-render, without re-subscribing', () => {
    const loop = new InlineGameLoop();
    mockContextValue = { loop };

    const first: number[] = [];
    const second: number[] = [];
    useGameLoop((dt) => {
      first.push(dt);
    });
    flushEffects();
    expect(loop.onUpdate.addCalls).toBe(1);

    rerender();
    useGameLoop((dt) => {
      second.push(dt);
    });
    flushEffects();

    loop.onUpdate.emit(0.016);

    expect(first).toEqual([]);
    expect(second).toEqual([0.016]);
    expect(loop.onUpdate.addCalls).toBe(1);
    expect(loop.onUpdate.handlers.size).toBe(1);
  });
});
