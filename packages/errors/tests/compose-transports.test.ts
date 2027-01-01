import { describe, expect, spyOn, test } from 'bun:test';
import { composeTransports } from '../src/compose.js';
import { createCrashPayload } from '../src/crash-payload.js';
import { installGlobalErrorCapture } from '../src/global-capture.js';
import type { CrashTransport } from '../src/transport.js';

describe('composeTransports', () => {
  test('calls all children in order', async () => {
    const order: number[] = [];
    const a: CrashTransport = {
      report() {
        order.push(1);
      },
    };
    const b: CrashTransport = {
      report() {
        order.push(2);
      },
    };
    const c: CrashTransport = {
      report() {
        order.push(3);
      },
    };

    const t = composeTransports(a, b, c);
    await t.report(createCrashPayload(new Error('x')));

    expect(order).toEqual([1, 2, 3]);
  });

  test('throwing child does not block subsequent children and error is logged', async () => {
    const visited: string[] = [];
    const log = spyOn(console, 'error').mockImplementation(() => {});

    try {
      const good1: CrashTransport = {
        report() {
          visited.push('before');
        },
      };
      const thrown = new Error('transport exploded');
      const bad: CrashTransport = {
        report() {
          visited.push('bad');
          throw thrown;
        },
      };
      const good2: CrashTransport = {
        report() {
          visited.push('after');
        },
      };

      const t = composeTransports(good1, bad, good2);
      await t.report(createCrashPayload(new Error('crash')));

      expect(visited).toEqual(['before', 'bad', 'after']);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe(
        '[@flare-engine/errors] composeTransports: child transport threw',
      );
      expect(log.mock.calls[0]?.[1]).toBe(thrown);
    } finally {
      log.mockRestore();
    }
  });

  test('report() awaits each async child in turn; a rejecting one is logged and the rest still run', async () => {
    const events: string[] = [];
    const log = spyOn(console, 'error').mockImplementation(() => {});

    try {
      const rejected = new Error('async report exploded');
      const recorder = (id: string): CrashTransport => ({
        async report() {
          events.push(`${id}:start`);
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          events.push(`${id}:end`);
        },
      });
      const rejects: CrashTransport = {
        async report() {
          events.push('bad:start');
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          throw rejected;
        },
      };

      const t = composeTransports(recorder('a'), rejects, recorder('b'));
      await expect(t.report(createCrashPayload(new Error('crash')))).resolves.toBeUndefined();

      expect(events).toEqual(['a:start', 'a:end', 'bad:start', 'b:start', 'b:end']);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe(
        '[@flare-engine/errors] composeTransports: child transport threw',
      );
      expect(log.mock.calls[0]?.[1]).toBe(rejected);
    } finally {
      log.mockRestore();
    }
  });

  test('empty array produces a valid noop transport', async () => {
    const t = composeTransports();
    await expect(t.report(createCrashPayload(new Error('x')))).resolves.toBeUndefined();
  });

  test('close() closes every closable child once, in order', async () => {
    const closed: string[] = [];
    const closable = (id: string): CrashTransport => ({
      report() {},
      async close() {
        closed.push(id);
      },
    });

    const t = composeTransports(closable('a'), closable('b'), closable('c'));
    await expect(t.close?.()).resolves.toBeUndefined();

    expect(closed).toEqual(['a', 'b', 'c']);
  });

  test('close() skips children without close', async () => {
    const closed: string[] = [];
    const plain: CrashTransport = {
      report() {},
    };
    const closable: CrashTransport = {
      report() {},
      async close() {
        closed.push('closable');
      },
    };

    const t = composeTransports(plain, closable, plain);
    await t.close?.();

    expect(closed).toEqual(['closable']);
  });

  test('a child whose close throws or rejects is logged and later children still close', async () => {
    const closed: string[] = [];
    const log = spyOn(console, 'error').mockImplementation(() => {});

    try {
      const thrown = new Error('sync close exploded');
      const rejected = new Error('async close exploded');
      const good1: CrashTransport = {
        report() {},
        async close() {
          closed.push('before');
        },
      };
      const throws: CrashTransport = {
        report() {},
        close() {
          throw thrown;
        },
      };
      const rejects: CrashTransport = {
        report() {},
        close() {
          return Promise.reject(rejected);
        },
      };
      const good2: CrashTransport = {
        report() {},
        async close() {
          closed.push('after');
        },
      };

      const t = composeTransports(good1, throws, rejects, good2);
      await expect(t.close?.()).resolves.toBeUndefined();

      expect(closed).toEqual(['before', 'after']);
      expect(log).toHaveBeenCalledTimes(2);
      expect(log.mock.calls[0]?.[0]).toBe(
        '[@flare-engine/errors] composeTransports: child transport close threw',
      );
      expect(log.mock.calls[0]?.[1]).toBe(thrown);
      expect(log.mock.calls[1]?.[1]).toBe(rejected);
    } finally {
      log.mockRestore();
    }
  });

  test('report() after close() reaches no child, closable or not', async () => {
    const sent: string[] = [];
    const plain: CrashTransport = {
      report(payload) {
        sent.push(`plain:${payload.message}`);
      },
    };
    const closable: CrashTransport = {
      report(payload) {
        sent.push(`closable:${payload.message}`);
      },
      async close() {},
    };

    const t = composeTransports(plain, closable);
    await t.report(createCrashPayload(new Error('before')));
    await t.close?.();
    await expect(t.report(createCrashPayload(new Error('after')))).resolves.toBeUndefined();

    expect(sent).toEqual(['plain:before', 'closable:before']);
  });

  test('report() is silent from the moment close() is called, not from when it resolves', async () => {
    const sent: string[] = [];
    let releaseClose: () => void = () => {};
    const slowClose: CrashTransport = {
      report() {},
      close: () =>
        new Promise<void>((resolve) => {
          releaseClose = resolve;
        }),
    };
    const plain: CrashTransport = {
      report(payload) {
        sent.push(payload.message);
      },
    };

    const t = composeTransports(slowClose, plain);
    const closing = t.close?.();
    await t.report(createCrashPayload(new Error('during close')));
    releaseClose();
    await closing;

    expect(sent).toEqual([]);
  });

  test('a report in flight when close() is called stops before the next child', async () => {
    const sent: string[] = [];
    let releaseFirst: () => void = () => {};
    const slow: CrashTransport = {
      report: () =>
        new Promise<void>((resolve) => {
          sent.push('slow');
          releaseFirst = resolve;
        }),
    };
    const plain: CrashTransport = {
      report() {
        sent.push('plain');
      },
    };

    const t = composeTransports(slow, plain);
    const reporting = t.report(createCrashPayload(new Error('in flight')));
    const closing = t.close?.();
    releaseFirst();
    await reporting;
    await closing;

    expect(sent).toEqual(['slow']);
  });

  test('a second close() returns the same promise and closes no child twice', async () => {
    let closes = 0;
    const closable: CrashTransport = {
      report() {},
      async close() {
        closes++;
      },
    };

    const t = composeTransports(closable);
    const first = t.close?.();
    const second = t.close?.();
    expect(second).toBe(first);
    await second;
    await t.close?.();

    expect(closes).toBe(1);
  });

  test('flush() reaches every child that has one at once, with the same timeout', async () => {
    const events: string[] = [];
    let releaseSlow: () => void = () => {};
    const slow: CrashTransport = {
      report() {},
      flush(timeoutMs) {
        events.push(`slow:${timeoutMs}`);
        return new Promise<void>((resolve) => {
          releaseSlow = resolve;
        });
      },
    };
    const plain: CrashTransport = { report() {} };
    const fast: CrashTransport = {
      report() {},
      async flush(timeoutMs) {
        events.push(`fast:${timeoutMs}`);
      },
    };

    const flushed = composeTransports(slow, plain, fast).flush?.(750);
    expect(events).toEqual(['slow:750', 'fast:750']);

    let settled = false;
    void flushed?.then(() => {
      settled = true;
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    releaseSlow();
    await expect(flushed).resolves.toBeUndefined();
  });

  test('a child whose flush throws or rejects is logged and the others still flush', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const thrown = new Error('flush threw');
      const rejected = new Error('flush rejected');
      let flushed = 0;
      const t = composeTransports(
        {
          report() {},
          flush() {
            throw thrown;
          },
        },
        { report() {}, flush: () => Promise.reject(rejected) },
        {
          report() {},
          async flush() {
            flushed += 1;
          },
        },
      );

      await expect(t.flush?.(100)).resolves.toBeUndefined();
      expect(flushed).toBe(1);
      expect(log.mock.calls).toEqual([
        ['[@flare-engine/errors] composeTransports: child transport flush threw', thrown],
        ['[@flare-engine/errors] composeTransports: child transport flush threw', rejected],
      ]);
    } finally {
      log.mockRestore();
    }
  });

  test('preload() reaches every child that has one; a rejecting one is logged', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const rejected = new Error('preload rejected');
      const loaded: string[] = [];
      const t = composeTransports(
        { report() {}, preload: () => Promise.reject(rejected) },
        { report() {} },
        {
          report() {},
          async preload() {
            loaded.push('b');
          },
        },
      );

      await expect(t.preload?.()).resolves.toBeUndefined();
      expect(loaded).toEqual(['b']);
      expect(log.mock.calls).toEqual([
        ['[@flare-engine/errors] composeTransports: child transport preload threw', rejected],
      ]);
    } finally {
      log.mockRestore();
    }
  });

  test('flush() and preload() after close() reach no child', async () => {
    const calls: string[] = [];
    const t = composeTransports({
      report() {},
      async flush() {
        calls.push('flush');
      },
      async preload() {
        calls.push('preload');
      },
    });

    await t.close?.();
    await expect(t.flush?.(100)).resolves.toBeUndefined();
    await expect(t.preload?.()).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  // `report()` waits for each child before the next, so on a fatal the child
  // listed first is the one sure to have the error when the wait ends.
  test('on a fatal, a slow child holds back only the children listed after it', async () => {
    const run = async (order: 'reporter first' | 'slow first'): Promise<string[]> => {
      const events: string[] = [];
      const reporter: CrashTransport = {
        report() {
          events.push('reporter:report');
        },
        async flush() {
          events.push('reporter:flush');
        },
      };
      const slow: CrashTransport = { report: () => new Promise<void>(() => {}) };
      let handler: ((error: unknown, isFatal?: boolean) => void) | undefined = () => {
        events.push('previous');
      };
      let cap: () => void = () => {};
      const timers = spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
        cap = fn;
        return 0;
      }) as unknown as typeof setTimeout);
      try {
        installGlobalErrorCapture(
          {
            ErrorUtils: {
              getGlobalHandler: () => handler,
              setGlobalHandler(next) {
                handler = next;
              },
            },
          },
          {
            transport:
              order === 'reporter first'
                ? composeTransports(reporter, slow)
                : composeTransports(slow, reporter),
          },
        );
        handler?.(new Error('fatal'), true);
        for (let i = 0; i < 20; i += 1) await Promise.resolve();
        cap();
      } finally {
        timers.mockRestore();
      }
      return events;
    };

    expect(await run('reporter first')).toEqual(['reporter:report', 'previous']);
    expect(await run('slow first')).toEqual(['previous']);
  });
});
