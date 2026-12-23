import { describe, expect, it } from 'bun:test';
import type { CoroutineHandle } from '../src/coroutine.js';
import { CoroutineManager } from '../src/coroutine.js';

describe('CoroutineManager.start', () => {
  it('runs generator to completion', () => {
    const mgr = new CoroutineManager();
    let step = 0;
    mgr.start(
      (function* () {
        step = 1;
        yield undefined;
        step = 2;
        yield undefined;
        step = 3;
      })(),
    );
    // start() advances to first yield
    expect(step).toBe(1);
    mgr.update(0);
    expect(step).toBe(2);
    mgr.update(0);
    expect(step).toBe(3);
  });

  it('an empty generator finishes inside start(): done, not cancelled, not failed', () => {
    const mgr = new CoroutineManager();
    const handle = mgr.start((function* () {})());
    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(false);
    expect(handle.failed).toBe(false);
  });
});

describe('yield undefined (wait 1 frame)', () => {
  it('waits exactly one frame', () => {
    const mgr = new CoroutineManager();
    let reached = false;
    mgr.start(
      (function* () {
        yield undefined;
        reached = true;
      })(),
    );
    expect(reached).toBe(false);
    mgr.update(0);
    expect(reached).toBe(true);
  });
});

describe('yield number (wait seconds)', () => {
  it('waits specified time', () => {
    const mgr = new CoroutineManager();
    let reached = false;
    mgr.start(
      (function* () {
        yield 0.5;
        reached = true;
      })(),
    );
    mgr.update(0.3);
    expect(reached).toBe(false);
    mgr.update(0.3);
    expect(reached).toBe(true);
  });

  it('handles zero wait', () => {
    const mgr = new CoroutineManager();
    let reached = false;
    mgr.start(
      (function* () {
        yield 0;
        reached = true;
      })(),
    );
    // 0 seconds — should advance on next update
    mgr.update(0);
    expect(reached).toBe(true);
  });
});

/** Frames each numeric wait in `waits` takes when `update` gets the `dts` in turn, the last one repeating. */
function framesPerWait(waits: readonly number[], dts: readonly number[]): number[] {
  const mgr = new CoroutineManager();
  const taken: number[] = [];
  let frame = 0;
  let resumedAt = 0;
  const handle = mgr.start(
    (function* () {
      for (const wait of waits) {
        yield wait;
        taken.push(frame - resumedAt);
        resumedAt = frame;
      }
    })(),
  );
  while (!handle.done && frame < 10_000) {
    mgr.update(dts[Math.min(frame++, dts.length - 1)] ?? 0);
  }
  return taken;
}

describe('consecutive numeric waits', () => {
  for (const hz of [60, 90, 120, 144, 165, 240]) {
    it(`three hundred waits of 1/30 s take 10 s to within one frame at ${hz} Hz`, () => {
      const frames = framesPerWait(new Array(300).fill(1 / 30), [1 / hz]);
      expect(frames.length).toBe(300);
      const total = frames.reduce((sum, n) => sum + n, 0) / hz;
      expect(Math.abs(total - 10)).toBeLessThanOrEqual(1 / hz + 1e-9);
    });
  }

  it('equal waits never differ by more than one frame', () => {
    for (const hz of [60, 90, 120, 144, 165, 240]) {
      const frames = framesPerWait(new Array(300).fill(1 / 30), [1 / hz]);
      expect(Math.max(...frames) - Math.min(...frames)).toBeLessThanOrEqual(1);
    }
  });

  it('takes the time the last frame ran over off the next wait', () => {
    // 0.5 s ends 0.1 s late on the third 0.2 s frame, so 0.5 s more needs two frames, not three.
    expect(framesPerWait([0.5, 0.5], [0.2])).toEqual([3, 2]);
  });

  it('one long frame ends one wait: the waits after it last their full time', () => {
    expect(framesPerWait([1, 2, 2], [30, 0.5])).toEqual([1, 4, 4]);
  });

  it('an endless or NaN frame does not shorten the waits after it', () => {
    expect(framesPerWait([1, 2, 2], [Number.POSITIVE_INFINITY, 0.5])).toEqual([1, 4, 4]);
    expect(framesPerWait([1, 2, 2], [Number.NaN, 0.5])).toEqual([1, 4, 4]);
  });

  it('a zero, negative or NaN wait takes one frame, and the wait after it starts there', () => {
    for (const wait of [0, -1, Number.NaN]) {
      expect(framesPerWait([0.5, wait, 2], [0.375])).toEqual([2, 1, 6]);
    }
  });

  it('a wait after yield undefined starts on the frame it resumed on', () => {
    const mgr = new CoroutineManager();
    let reached = false;
    mgr.start(
      (function* () {
        yield 0.5;
        yield undefined;
        yield 1;
        reached = true;
      })(),
    );
    // 0.3 s over on the second frame; the third is the one-frame wait.
    for (let i = 0; i < 3; i++) mgr.update(0.4);
    mgr.update(0.75);
    expect(reached).toBe(false);
    mgr.update(0.25);
    expect(reached).toBe(true);
  });

  it('a wait after a promise starts on the frame it resumed on', async () => {
    const mgr = new CoroutineManager();
    const p = Promise.resolve();
    let reached = false;
    mgr.start(
      (function* () {
        yield 0.5;
        yield p;
        yield 1;
        reached = true;
      })(),
    );
    for (let i = 0; i < 2; i++) mgr.update(0.4);
    await p;
    mgr.update(0.4);
    mgr.update(0.75);
    expect(reached).toBe(false);
    mgr.update(0.25);
    expect(reached).toBe(true);
  });
});

describe('yield Promise (wait async)', () => {
  it('waits for promise resolution', async () => {
    const mgr = new CoroutineManager();
    let reached = false;
    let resolve!: () => void;
    const p = new Promise<void>((r) => {
      resolve = r;
    });

    mgr.start(
      (function* () {
        yield p;
        reached = true;
      })(),
    );

    mgr.update(0);
    expect(reached).toBe(false);

    resolve();
    await p;

    mgr.update(0);
    expect(reached).toBe(true);
  });

  it('cancels on promise rejection', async () => {
    const mgr = new CoroutineManager();
    let reached = false;
    let reject!: () => void;
    const p = new Promise<void>((_, r) => {
      reject = r;
    });

    const handle = mgr.start(
      (function* () {
        yield p;
        reached = true;
      })(),
    );

    reject();
    try {
      await p;
    } catch {}

    mgr.update(0);
    expect(reached).toBe(false);
    expect(handle.done).toBe(true);
    expect(handle.failed).toBe(true);
    expect(handle.error).toBeUndefined();
  });
});

describe('CoroutineHandle', () => {
  it('reports done when completed', () => {
    const mgr = new CoroutineManager();
    const handle = mgr.start(
      (function* () {
        yield undefined;
      })(),
    );
    expect(handle.done).toBe(false);
    mgr.update(0);
    expect(handle.done).toBe(true);
  });

  it('can be cancelled', () => {
    const mgr = new CoroutineManager();
    let reached = false;
    const handle = mgr.start(
      (function* () {
        yield undefined;
        reached = true;
      })(),
    );
    handle.cancel();
    mgr.update(0);
    expect(reached).toBe(false);
    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(true);
    expect(handle.failed).toBe(false);
  });
});

describe('CoroutineManager.clear', () => {
  it('cancels all coroutines', () => {
    const mgr = new CoroutineManager();
    let a = false;
    let b = false;
    const handleA = mgr.start(
      (function* () {
        yield undefined;
        a = true;
      })(),
    );
    const handleB = mgr.start(
      (function* () {
        yield undefined;
        b = true;
      })(),
    );
    expect(mgr.count).toBe(2);
    mgr.clear();
    expect(mgr.count).toBe(0);
    mgr.update(0);
    expect(a).toBe(false);
    expect(b).toBe(false);
    // clear() is a cancel from each coroutine's point of view, not a distinct end state
    expect(handleA.cancelled).toBe(true);
    expect(handleA.failed).toBe(false);
    expect(handleB.cancelled).toBe(true);
    expect(handleB.failed).toBe(false);
  });
});

describe('CoroutineManager.count', () => {
  it('tracks active coroutine count', () => {
    const mgr = new CoroutineManager();
    expect(mgr.count).toBe(0);
    mgr.start(
      (function* () {
        yield undefined;
      })(),
    );
    expect(mgr.count).toBe(1);
    mgr.update(0);
    expect(mgr.count).toBe(0);
  });
});

describe('multiple coroutines', () => {
  it('runs multiple coroutines concurrently', () => {
    const mgr = new CoroutineManager();
    const log: string[] = [];
    mgr.start(
      (function* () {
        log.push('a1');
        yield undefined;
        log.push('a2');
      })(),
    );
    mgr.start(
      (function* () {
        log.push('b1');
        yield undefined;
        log.push('b2');
      })(),
    );
    expect(log).toEqual(['a1', 'b1']);
    mgr.update(0);
    // Both resume in the same update; which one resumes first is not documented.
    expect(log.length).toBe(4);
    expect(log.slice(2).sort()).toEqual(['a2', 'b2']);
  });
});

describe('CoroutineManager re-entrancy', () => {
  it('clear() from the first coroutine update() resumes cancels the ones it has not reached', () => {
    const mgr = new CoroutineManager();
    const resumed: string[] = [];
    const handleA = mgr.start(
      (function* () {
        yield undefined;
        resumed.push('a');
      })(),
    );
    const handleB = mgr.start(
      (function* () {
        yield undefined;
        resumed.push('b');
      })(),
    );
    // Started last, so update() resumes it first, while A and B are still paused
    // at their yield: clear() empties the list under the walk that is in progress.
    mgr.start(
      (function* () {
        yield undefined;
        mgr.clear();
      })(),
    );
    expect(mgr.count).toBe(3);
    expect(() => mgr.update(0)).not.toThrow();
    expect(mgr.count).toBe(0);
    expect(resumed).toEqual([]);
    expect(handleA.cancelled).toBe(true);
    expect(handleB.cancelled).toBe(true);
  });
});

describe('generator cleanup on cancel/clear', () => {
  it('cancel() runs the finally block', () => {
    const mgr = new CoroutineManager();
    let disposed = false;
    const handle = mgr.start(
      (function* () {
        try {
          yield 2;
        } finally {
          disposed = true;
        }
      })(),
    );
    expect(disposed).toBe(false);
    handle.cancel();
    expect(disposed).toBe(true);
    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(true);
    expect(handle.failed).toBe(false);
  });

  it('clear() runs every finally block and reports cancelled on each handle', () => {
    const mgr = new CoroutineManager();
    const disposed: string[] = [];
    const handles: CoroutineHandle[] = [];
    for (const name of ['a', 'b', 'c']) {
      handles.push(
        mgr.start(
          (function* () {
            try {
              yield 10;
            } finally {
              disposed.push(name);
            }
          })(),
        ),
      );
    }
    mgr.clear();
    expect(disposed.sort()).toEqual(['a', 'b', 'c']);
    expect(mgr.count).toBe(0);
    for (const h of handles) {
      expect(h.cancelled).toBe(true);
      expect(h.failed).toBe(false);
    }
  });

  it('a coroutine that cancels itself from inside is closed once it suspends', () => {
    const mgr = new CoroutineManager();
    const log: string[] = [];
    let self!: CoroutineHandle;
    self = mgr.start(
      (function* () {
        try {
          yield undefined;
          log.push('body');
          self.cancel();
          log.push('after-cancel');
          yield undefined;
          log.push('resumed');
        } finally {
          log.push('finally');
        }
      })(),
    );
    expect(() => mgr.update(0)).not.toThrow();
    expect(log).toEqual(['body', 'after-cancel', 'finally']);
    expect(self.done).toBe(true);
    // Same end state as a cancel issued from outside — the deferred close is not a different outcome
    expect(self.cancelled).toBe(true);
    expect(self.failed).toBe(false);
    expect(mgr.count).toBe(0);
    mgr.update(0);
    expect(log).toEqual(['body', 'after-cancel', 'finally']);
  });

  it('clear() called inside a running coroutine still runs every finally block, same end state as an outside cancel', () => {
    const mgr = new CoroutineManager();
    const disposed: string[] = [];
    const handleA = mgr.start(
      (function* () {
        try {
          yield undefined;
          mgr.clear();
          yield undefined;
        } finally {
          disposed.push('a');
        }
      })(),
    );
    const handleB = mgr.start(
      (function* () {
        try {
          yield 10;
        } finally {
          disposed.push('b');
        }
      })(),
    );
    expect(() => mgr.update(0)).not.toThrow();
    expect(disposed.sort()).toEqual(['a', 'b']);
    expect(mgr.count).toBe(0);
    // A's clear() ran from inside its own running body (the deferred-close path); B's was an
    // ordinary clear from outside. Both must report the same shape.
    expect(handleA.cancelled).toBe(true);
    expect(handleA.failed).toBe(false);
    expect(handleB.cancelled).toBe(true);
    expect(handleB.failed).toBe(false);
  });

  it('cancel() is idempotent, including from its own finally block', () => {
    const mgr = new CoroutineManager();
    let closes = 0;
    let handle!: CoroutineHandle;
    handle = mgr.start(
      (function* () {
        try {
          yield undefined;
        } finally {
          closes++;
          handle.cancel();
        }
      })(),
    );
    expect(() => handle.cancel()).not.toThrow();
    handle.cancel();
    expect(closes).toBe(1);
    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(true);
  });

  it('clear() called from a finally block during clear() closes everything once', () => {
    const mgr = new CoroutineManager();
    const disposed: string[] = [];
    mgr.start(
      (function* () {
        try {
          yield 10;
        } finally {
          disposed.push('a');
          mgr.clear();
        }
      })(),
    );
    mgr.start(
      (function* () {
        try {
          yield 10;
        } finally {
          disposed.push('b');
        }
      })(),
    );
    expect(() => mgr.clear()).not.toThrow();
    expect(disposed.sort()).toEqual(['a', 'b']);
    expect(mgr.count).toBe(0);
  });

  it('a coroutine started from a finally block during clear() is closed too', () => {
    const mgr = new CoroutineManager();
    const log: string[] = [];
    mgr.start(
      (function* () {
        try {
          yield 10;
        } finally {
          mgr.start(
            (function* () {
              try {
                log.push('spawned');
                yield 10;
              } finally {
                log.push('spawned-closed');
              }
            })(),
          );
        }
      })(),
    );
    mgr.clear();
    expect(log).toEqual(['spawned', 'spawned-closed']);
    expect(mgr.count).toBe(0);
  });
});

describe('yield Promise rejection', () => {
  it('exposes the rejection reason on the handle', async () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    const p = Promise.reject(boom);
    const handle = mgr.start(
      (function* () {
        yield p;
      })(),
    );
    expect(handle.failed).toBe(false);
    expect(handle.error).toBeUndefined();
    await p.catch(() => {});
    expect(handle.done).toBe(true);
    expect(handle.failed).toBe(true);
    expect(handle.cancelled).toBe(false);
    expect(handle.error).toBe(boom);
  });

  it('runs the finally block when the generator does not catch', async () => {
    const mgr = new CoroutineManager();
    let disposed = false;
    const p = Promise.reject(new Error('boom'));
    const handle = mgr.start(
      (function* () {
        try {
          yield p;
        } finally {
          disposed = true;
        }
      })(),
    );
    await p.catch(() => {});
    expect(disposed).toBe(true);
    expect(handle.failed).toBe(true);
  });

  it('a generator that catches the rejection keeps running', async () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    const p = Promise.reject(boom);
    let caught: unknown;
    let reached = false;
    const handle = mgr.start(
      (function* () {
        try {
          yield p;
        } catch (e) {
          caught = e;
        }
        yield undefined;
        reached = true;
      })(),
    );
    await p.catch(() => {});
    expect(caught).toBe(boom);
    expect(handle.failed).toBe(false);
    expect(handle.done).toBe(false);
    mgr.update(0);
    expect(reached).toBe(true);
    expect(handle.done).toBe(true);
  });

  it('a caught rejection can yield a number and waits for it', async () => {
    const mgr = new CoroutineManager();
    const p = Promise.reject(new Error('boom'));
    let reached = false;
    mgr.start(
      (function* () {
        try {
          yield p;
        } catch {}
        yield 0.5;
        reached = true;
      })(),
    );
    await p.catch(() => {});
    mgr.update(0.3);
    expect(reached).toBe(false);
    mgr.update(0.3);
    expect(reached).toBe(true);
  });

  it('a caught rejection can yield another promise and waits for it', async () => {
    const mgr = new CoroutineManager();
    const p = Promise.reject(new Error('boom'));
    let resolve!: () => void;
    const p2 = new Promise<void>((r) => {
      resolve = r;
    });
    let reached = false;
    mgr.start(
      (function* () {
        try {
          yield p;
        } catch {}
        yield p2;
        reached = true;
      })(),
    );
    await p.catch(() => {});
    mgr.update(0);
    expect(reached).toBe(false);
    resolve();
    await p2;
    mgr.update(0);
    expect(reached).toBe(true);
  });

  it('an error thrown from the catch block becomes the handle error', async () => {
    const mgr = new CoroutineManager();
    const p = Promise.reject(new Error('boom'));
    const wrapped = new Error('wrapped');
    const handle = mgr.start(
      (function* () {
        try {
          yield p;
        } catch {
          throw wrapped;
        }
      })(),
    );
    await p.catch(() => {});
    expect(handle.failed).toBe(true);
    expect(handle.error).toBe(wrapped);
  });

  it('a body that catches the rejection, cancels itself, then throws stays cancelled', async () => {
    const mgr = new CoroutineManager();
    const p = Promise.reject(new Error('boom'));
    let handle: CoroutineHandle | undefined;
    handle = mgr.start(
      (function* () {
        try {
          yield p;
        } catch {
          handle?.cancel();
          throw new Error('after cancel');
        }
      })(),
    );
    await p.catch(() => {});
    mgr.update(0);

    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(true);
    expect(handle.failed).toBe(false);
    expect(handle.error).toBeUndefined();
    expect(mgr.count).toBe(0);
  });

  it('a coroutine cancelled while waiting is not failed when the promise later rejects', async () => {
    const mgr = new CoroutineManager();
    let reject!: (e: unknown) => void;
    const p = new Promise<void>((_, r) => {
      reject = r;
    });
    let disposed = false;
    const handle = mgr.start(
      (function* () {
        try {
          yield p;
        } finally {
          disposed = true;
        }
      })(),
    );
    handle.cancel();
    expect(disposed).toBe(true);
    expect(handle.cancelled).toBe(true);
    reject(new Error('late'));
    await p.catch(() => {});
    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(true);
    expect(handle.failed).toBe(false);
    expect(handle.error).toBeUndefined();
  });

  it('an uncaught rejection does not escape as an unhandled rejection', async () => {
    // bun's runner fails the test on any unhandled rejection raised while it runs, so the
    // macrotask wait below is the assertion: a manager that rethrew would fail here.
    const mgr = new CoroutineManager();
    const p = Promise.reject(new Error('boom'));
    const handle = mgr.start(
      (function* () {
        yield p;
      })(),
    );
    await p.catch(() => {});
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(handle.failed).toBe(true);
  });
});

describe('end state is not retroactively overwritten by clear()', () => {
  it('a coroutine that completed synchronously in start() stays completed if clear() runs before update() splices it', () => {
    const mgr = new CoroutineManager();
    // Completes immediately inside start() — its state entry is still in the internal array,
    // not yet spliced out (that only happens in update()).
    const handle = mgr.start((function* () {})());
    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(false);

    mgr.clear();

    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(false);
    expect(handle.failed).toBe(false);
  });

  it('a coroutine that already failed stays failed if clear() runs before update() splices it', async () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    const p = Promise.reject(boom);
    const handle = mgr.start(
      (function* () {
        yield p;
      })(),
    );
    await p.catch(() => {});
    expect(handle.failed).toBe(true);

    // failed was set asynchronously via the promise rejection handler; the state entry is still
    // in the array, so clear() reaches it too.
    mgr.clear();

    expect(handle.failed).toBe(true);
    expect(handle.cancelled).toBe(false);
    expect(handle.error).toBe(boom);
  });
});

describe('synchronous throw in the body', () => {
  it('a throw after a yield ends the coroutine failed with the thrown value', () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    const handle = mgr.start(
      (function* () {
        yield undefined;
        throw boom;
      })(),
    );
    expect(handle.done).toBe(false);

    expect(() => mgr.update(0)).not.toThrow();

    expect(handle.done).toBe(true);
    expect(handle.failed).toBe(true);
    expect(handle.error).toBe(boom);
    expect(handle.cancelled).toBe(false);
    expect(mgr.count).toBe(0);
  });

  it('the other coroutines still advance in the update() where one throws', () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    let first = 0;
    let last = 0;
    const a = mgr.start(
      (function* () {
        yield undefined;
        first = 1;
        yield undefined;
      })(),
    );
    const b = mgr.start(
      (function* () {
        yield undefined;
        throw boom;
      })(),
    );
    const c = mgr.start(
      (function* () {
        yield undefined;
        last = 1;
        yield undefined;
      })(),
    );

    expect(() => mgr.update(0)).not.toThrow();

    expect(first).toBe(1);
    expect(last).toBe(1);
    expect(a.done).toBe(false);
    expect(c.done).toBe(false);
    expect(b.done).toBe(true);
    expect(b.failed).toBe(true);
    expect(b.error).toBe(boom);
    expect(mgr.count).toBe(2);
  });

  it('a throw before the first yield returns an already-failed handle from start()', () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    let handle: CoroutineHandle | undefined;

    expect(() => {
      handle = mgr.start(
        (function* () {
          if (boom) throw boom;
          yield undefined;
        })(),
      );
    }).not.toThrow();

    expect(handle?.done).toBe(true);
    expect(handle?.failed).toBe(true);
    expect(handle?.error).toBe(boom);
    expect(handle?.cancelled).toBe(false);

    mgr.update(0);
    expect(mgr.count).toBe(0);
    expect(handle?.failed).toBe(true);
    expect(handle?.error).toBe(boom);
  });

  it('a body that cancels itself after a yield, then throws, stays cancelled', () => {
    const mgr = new CoroutineManager();
    let handle: CoroutineHandle | undefined;
    handle = mgr.start(
      (function* () {
        yield undefined;
        handle?.cancel();
        throw new Error('after cancel');
      })(),
    );

    expect(() => mgr.update(0)).not.toThrow();

    expect(handle.done).toBe(true);
    expect(handle.cancelled).toBe(true);
    expect(handle.failed).toBe(false);
    expect(handle.error).toBeUndefined();
    expect(mgr.count).toBe(0);
  });

  it('cancel() on a failed handle changes nothing', () => {
    const mgr = new CoroutineManager();
    const boom = new Error('boom');
    const handle = mgr.start(
      (function* () {
        yield undefined;
        throw boom;
      })(),
    );
    mgr.update(0);
    expect(handle.failed).toBe(true);

    handle.cancel();

    expect(handle.done).toBe(true);
    expect(handle.failed).toBe(true);
    expect(handle.error).toBe(boom);
    expect(handle.cancelled).toBe(false);
  });
});

describe('start() after clear() inside a running body', () => {
  function* twoFrames(log: string[], name: string): Generator<undefined, void, unknown> {
    try {
      log.push(`${name}:start`);
      yield undefined;
      log.push(`${name}:resumed`);
      yield undefined;
    } finally {
      log.push(`${name}:closed`);
    }
  }

  it('keeps the replacement and first resumes it on the next update', () => {
    const mgr = new CoroutineManager();
    const log: string[] = [];
    let next: CoroutineHandle | undefined;
    mgr.start(
      (function* () {
        yield undefined;
        mgr.clear();
        next = mgr.start(twoFrames(log, 'b'));
      })(),
    );

    mgr.update(0);
    expect(mgr.count).toBe(1);
    expect(next?.done).toBe(false);
    expect(log).toEqual(['b:start']);

    mgr.update(0);
    expect(log).toEqual(['b:start', 'b:resumed']);
    mgr.update(0);
    expect(log).toEqual(['b:start', 'b:resumed', 'b:closed']);
    expect(next?.done).toBe(true);
    expect(next?.cancelled).toBe(false);
  });

  it.each([1, 2])(
    'keeps both replacements with %d older coroutines below the one that cleared',
    (older) => {
      const mgr = new CoroutineManager();
      const log: string[] = [];
      for (let i = 0; i < older; i++) mgr.start(twoFrames([], 'old'));
      mgr.start(
        (function* () {
          yield undefined;
          mgr.clear();
          mgr.start(twoFrames(log, 'b'));
          mgr.start(twoFrames(log, 'c'));
        })(),
      );

      mgr.update(0);
      expect(mgr.count).toBe(2);
      expect(log).toEqual(['b:start', 'c:start']);

      mgr.update(0);
      expect(mgr.count).toBe(2);
      expect([...log].sort()).toEqual(['b:resumed', 'b:start', 'c:resumed', 'c:start']);
    },
  );

  it('keeps a replacement started from a finally block that cleared during the deferred close', () => {
    const mgr = new CoroutineManager();
    const log: string[] = [];
    let self: CoroutineHandle | undefined;
    mgr.start(twoFrames([], 'old'));
    self = mgr.start(
      (function* () {
        try {
          yield undefined;
          self?.cancel();
          yield undefined;
        } finally {
          mgr.clear();
          mgr.start(twoFrames(log, 'b'));
        }
      })(),
    );

    mgr.update(0);
    expect(mgr.count).toBe(1);
    expect(log).toEqual(['b:start']);
    mgr.update(0);
    expect(log).toEqual(['b:start', 'b:resumed']);
  });
});

describe('a finally block that throws while its coroutine is closed', () => {
  it('does not escape update() after a self-cancel, and the other coroutines still advance', () => {
    const mgr = new CoroutineManager();
    const resumed: string[] = [];
    mgr.start(
      (function* () {
        yield undefined;
        resumed.push('other');
      })(),
    );
    let self: CoroutineHandle | undefined;
    self = mgr.start(
      (function* () {
        try {
          yield undefined;
          self?.cancel();
          yield undefined;
        } finally {
          // biome-ignore lint/correctness/noUnsafeFinally: the throwing cleanup is the case under test
          throw new Error('cleanup failed');
        }
      })(),
    );

    expect(() => mgr.update(0)).not.toThrow();
    expect(resumed).toEqual(['other']);
    expect(self.cancelled).toBe(true);
    expect(self.failed).toBe(false);
    expect(self.error).toBeUndefined();
    expect(mgr.count).toBe(0);
  });

  it('cancel() from outside still passes the error to its caller, and the coroutine is cancelled', () => {
    const mgr = new CoroutineManager();
    const cleanupFailed = new Error('cleanup failed');
    const handle = mgr.start(
      (function* () {
        try {
          yield undefined;
        } finally {
          // biome-ignore lint/correctness/noUnsafeFinally: the throwing cleanup is the case under test
          throw cleanupFailed;
        }
      })(),
    );

    expect(() => handle.cancel()).toThrow(cleanupFailed);
    expect(handle.cancelled).toBe(true);
    expect(handle.failed).toBe(false);
    expect(() => mgr.update(0)).not.toThrow();
    expect(mgr.count).toBe(0);
  });

  it('clear() still closes every coroutine, then throws the first error', () => {
    const mgr = new CoroutineManager();
    const disposed: string[] = [];
    const cleanupFailed = new Error('cleanup failed');
    const handleA = mgr.start(
      (function* () {
        try {
          yield undefined;
          disposed.push('a resumed');
        } finally {
          disposed.push('a');
        }
      })(),
    );
    const handleB = mgr.start(
      (function* () {
        try {
          yield undefined;
        } finally {
          // biome-ignore lint/correctness/noUnsafeFinally: the throwing cleanup is the case under test
          throw new Error('second cleanup failed');
        }
      })(),
    );
    // Started last, so clear() closes it first.
    const handleC = mgr.start(
      (function* () {
        try {
          yield undefined;
        } finally {
          // biome-ignore lint/correctness/noUnsafeFinally: the throwing cleanup is the case under test
          throw cleanupFailed;
        }
      })(),
    );

    expect(() => mgr.clear()).toThrow(cleanupFailed);
    expect(mgr.count).toBe(0);
    expect(disposed).toEqual(['a']);
    expect(handleA.cancelled).toBe(true);
    expect(handleB.cancelled).toBe(true);
    expect(handleC.cancelled).toBe(true);
    mgr.update(0);
    expect(disposed).toEqual(['a']);
  });
});
