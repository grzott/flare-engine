import { describe, expect, it } from 'bun:test';
import { Signal } from '../src/index.js';

describe('Signal.add', () => {
  it('calls handler on emit', () => {
    const signal = new Signal<number>();
    let received = 0;
    signal.add((v) => {
      received = v;
    });
    signal.emit(42);
    expect(received).toBe(42);
  });

  it('supports multiple handlers', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.add(() => {
      count++;
    });
    signal.add(() => {
      count++;
    });
    signal.emit();
    expect(count).toBe(2);
  });

  it('calling the returned function stops delivery to that handler', () => {
    const signal = new Signal<number>();
    let count = 0;
    const unsub = signal.add(() => {
      count++;
    });
    signal.emit(1);
    unsub();
    signal.emit(2);
    expect(count).toBe(1);
  });
});

describe('Signal.once', () => {
  it('fires only once', () => {
    const signal = new Signal<number>();
    let count = 0;
    signal.once(() => {
      count++;
    });
    signal.emit(1);
    signal.emit(2);
    expect(count).toBe(1);
  });

  it('calling the returned function before any emit keeps the handler from firing', () => {
    const signal = new Signal<number>();
    let called = false;
    const unsub = signal.once(() => {
      called = true;
    });
    unsub();
    signal.emit(1);
    expect(called).toBe(false);
  });

  it('passes value', () => {
    const signal = new Signal<string>();
    let received = '';
    signal.once((v) => {
      received = v;
    });
    signal.emit('hello');
    expect(received).toBe('hello');
  });

  it('fires once when a sibling registered after it nests an emit', () => {
    const signal = new Signal<void>();
    let count = 0;
    let nested = false;
    signal.once(() => {
      count++;
    });
    signal.add(() => {
      if (!nested) {
        nested = true;
        signal.emit();
      }
    });
    signal.emit();
    expect(count).toBe(1);
  });

  it('fires once when a sibling registered before it nests an emit', () => {
    const signal = new Signal<void>();
    let count = 0;
    let nested = false;
    signal.add(() => {
      if (!nested) {
        nested = true;
        signal.emit();
      }
    });
    signal.once(() => {
      count++;
    });
    signal.emit();
    expect(count).toBe(1);
  });

  it('fires once and does not overflow when the handler re-emits', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.once(() => {
      count++;
      signal.emit();
    });
    expect(() => signal.emit()).not.toThrow();
    expect(count).toBe(1);
  });

  it('a once() re-armed from its own handler runs once per emit', () => {
    const signal = new Signal<void>();
    let calls = 0;
    const tick = () => {
      calls++;
      // Ends the run if the emit keeps visiting the re-armed handler.
      if (calls > 10) throw new Error('once() re-armed in its handler ran again in the same emit');
      signal.once(tick);
    };
    signal.once(tick);
    signal.emit();
    expect(calls).toBe(1);
    signal.emit();
    expect(calls).toBe(2);
  });

  it('a once() added by another handler during an emit waits for the next emit', () => {
    const signal = new Signal<void>();
    let count = 0;
    let armed = false;
    signal.add(() => {
      if (armed) return;
      armed = true;
      signal.once(() => {
        count++;
      });
    });
    signal.emit();
    expect(count).toBe(0);
    signal.emit();
    expect(count).toBe(1);
    signal.emit();
    expect(count).toBe(1);
  });

  it('a once() added during an emit fires in a nested emit that starts after it', () => {
    const signal = new Signal<void>();
    let count = 0;
    let nested = false;
    signal.add(() => {
      if (nested) return;
      nested = true;
      signal.once(() => {
        count++;
      });
      signal.emit();
      expect(count).toBe(1);
    });
    signal.emit();
    expect(count).toBe(1);
    signal.emit();
    expect(count).toBe(1);
  });
});

describe('Signal.remove', () => {
  it('removes specific handler', () => {
    const signal = new Signal<void>();
    let count = 0;
    const handler = () => {
      count++;
    };
    signal.add(handler);
    signal.emit();
    signal.remove(handler);
    signal.emit();
    expect(count).toBe(1);
  });

  it('no-op for non-existent handler', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.add(() => {
      count++;
    });
    signal.remove(() => {});
    signal.emit();
    expect(count).toBe(1);
  });
});

describe('Signal.emit', () => {
  it('no-op with no handlers', () => {
    const signal = new Signal<number>();
    expect(() => signal.emit(42)).not.toThrow();
    // The empty emit must unwind fully: a remove after it applies at once
    // instead of being deferred as if an emit were still running.
    let count = 0;
    const handler = () => {
      count++;
    };
    signal.add(handler);
    signal.remove(handler);
    signal.emit(1);
    expect(count).toBe(0);
  });

  it('allows removal during emit', () => {
    const signal = new Signal<void>();
    const calls: number[] = [];
    let unsub2: (() => void) | undefined;
    signal.add(() => {
      calls.push(1);
      unsub2?.();
    });
    unsub2 = signal.add(() => {
      calls.push(2);
    });
    signal.emit();
    expect(calls).toEqual([1, 2]);
    calls.length = 0;
    signal.emit();
    expect(calls).toEqual([1]);
  });
});

describe('Signal.emit re-entrancy and throw-safety', () => {
  it('a throwing handler does not wedge future removals', () => {
    const signal = new Signal<void>();
    let count = 0;
    const bad = () => {
      throw new Error('boom');
    };
    const good = () => {
      count++;
    };
    signal.add(bad);
    signal.add(good);
    expect(() => signal.emit()).toThrow('boom');
    // With the old boolean flag the throw left `iterating` true forever, so these
    // removes would defer forever and the next emit would re-throw.
    signal.remove(bad);
    signal.remove(good);
    signal.emit();
    expect(count).toBe(0);
  });

  it("a nested emit does not flush the outer emit's deferred removals early", () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    const h2 = () => seen.push(2);
    let nested = false;
    const h1 = () => {
      seen.push(1);
      if (!nested) {
        nested = true;
        signal.remove(h2); // deferred until the outermost emit ends
        signal.emit(); // nested emit must NOT flush the pending remove(h2)
      }
    };
    signal.add(h1);
    signal.add(h2);
    signal.emit();
    // outer h1 -> [1]; nested emit -> h1 [1] (nested) + h2 [2]; back to outer -> h2 [2].
    // Old code flushed remove(h2) at the nested emit's end, so the outer loop skipped
    // h2 and produced [1, 1, 2].
    expect(seen).toEqual([1, 1, 2, 2]);
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([1]); // h2 removed once the outer emit completed
  });

  it('a handler added during emit runs in the same emit (live-set semantics)', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    let added = false;
    signal.add(() => {
      seen.push(1);
      if (!added) {
        added = true;
        signal.add(() => seen.push(2));
      }
    });
    signal.emit();
    expect(seen).toEqual([1, 2]);
  });
});

describe('Signal.clear', () => {
  it('removes all handlers', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.add(() => {
      count++;
    });
    signal.add(() => {
      count++;
    });
    signal.clear();
    signal.emit();
    expect(count).toBe(0);
  });

  it('during emit leaves no handler for any later emit', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.add(() => {
      count++;
      signal.clear();
    });
    signal.add(() => {
      count++;
    });
    signal.emit();
    // Only later emits are checked: whether the second handler still runs in
    // the emit that called clear() is not documented.
    count = 0;
    signal.emit();
    expect(count).toBe(0);
  });
});

describe('Signal re-add during emit', () => {
  it('a handler removed and re-added in the same emit stays subscribed', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    const h2 = () => {
      seen.push(2);
    };
    let first = true;
    signal.add(() => {
      seen.push(1);
      if (!first) return;
      first = false;
      signal.remove(h2);
      signal.add(h2);
    });
    signal.add(h2);
    signal.emit();
    expect(seen).toEqual([1, 2]);
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([1, 2]);
  });

  it('a re-add cancels every removal of that handler queued so far', () => {
    const signal = new Signal<void>();
    let count = 0;
    let first = true;
    const h2 = () => {
      count++;
    };
    signal.add(() => {
      if (!first) return;
      first = false;
      signal.remove(h2);
      signal.remove(h2);
      signal.add(h2);
    });
    signal.add(h2);
    signal.emit();
    signal.emit();
    expect(count).toBe(2);
  });

  it('a re-add leaves the pending removals of other handlers in place', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    const h2 = () => {
      seen.push(2);
    };
    const h3 = () => {
      seen.push(3);
    };
    const h4 = () => {
      seen.push(4);
    };
    let first = true;
    signal.add(() => {
      seen.push(1);
      if (!first) return;
      first = false;
      signal.remove(h2);
      signal.remove(h3);
      signal.remove(h4);
      signal.add(h2);
    });
    signal.add(h2);
    signal.add(h3);
    signal.add(h4);
    signal.emit();
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([1, 2]);
  });

  it('a handler removed, re-added and removed again in one emit ends up removed', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    const h2 = () => {
      seen.push(2);
    };
    let first = true;
    signal.add(() => {
      seen.push(1);
      if (!first) return;
      first = false;
      signal.remove(h2);
      signal.add(h2);
      signal.remove(h2);
    });
    signal.add(h2);
    signal.emit();
    expect(seen).toEqual([1, 2]);
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([1]);
  });

  it('a re-add in a nested emit cancels a removal queued by the outer emit', () => {
    const signal = new Signal<void>();
    let count = 0;
    let depth = 0;
    const h2 = () => {
      count++;
    };
    signal.add(() => {
      depth++;
      if (depth === 1) {
        signal.remove(h2);
        signal.emit();
      } else if (depth === 2) {
        signal.add(h2);
      }
    });
    signal.add(h2);
    signal.emit();
    count = 0;
    signal.emit();
    expect(count).toBe(1);
  });
});

describe('Signal.clear during emit', () => {
  it('lets the emit finish; a handler added after the clear stays subscribed', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    let first = true;
    signal.add(() => {
      seen.push(1);
      if (!first) return;
      first = false;
      signal.clear();
      signal.add(() => {
        seen.push(3);
      });
    });
    signal.add(() => {
      seen.push(2);
    });
    signal.emit();
    expect(seen).toEqual([1, 2, 3]);
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([3]);
  });

  it('a handler subscribed before the clear and re-added after it stays subscribed', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    const h2 = () => {
      seen.push(2);
    };
    const h3 = () => {
      seen.push(3);
    };
    signal.add(() => {
      seen.push(1);
      signal.clear();
      signal.add(h3);
    });
    signal.add(h2);
    signal.add(h3);
    signal.emit();
    expect(seen).toEqual([1, 2, 3]);
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([3]);
  });

  it('cleared handlers still run in a nested emit, like removed ones', () => {
    const signal = new Signal<void>();
    const seen: number[] = [];
    let nested = false;
    signal.add(() => {
      seen.push(1);
      if (!nested) {
        nested = true;
        signal.clear();
        signal.emit();
      }
    });
    signal.add(() => {
      seen.push(2);
    });
    signal.emit();
    expect(seen).toEqual([1, 1, 2, 2]);
    seen.length = 0;
    signal.emit();
    expect(seen).toEqual([]);
  });

  it('a pending once() still fires in the emit that cleared it, and never again', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.add(() => {
      signal.clear();
    });
    signal.once(() => {
      count++;
    });
    signal.emit();
    signal.emit();
    expect(count).toBe(1);
  });

  it('a throwing handler after the clear does not keep the cleared handlers', () => {
    const signal = new Signal<void>();
    let count = 0;
    signal.add(() => {
      count++;
      signal.clear();
    });
    signal.add(() => {
      throw new Error('boom');
    });
    expect(() => signal.emit()).toThrow('boom');
    count = 0;
    expect(() => signal.emit()).not.toThrow();
    expect(count).toBe(0);
  });
});
