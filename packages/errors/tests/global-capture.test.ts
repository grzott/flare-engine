import { describe, expect, spyOn, test } from 'bun:test';
import type { CrashPayload } from '../src/crash-payload.js';
import type { ErrorUtilsLike, GlobalErrorTarget } from '../src/global-capture.js';
import { installGlobalErrorCapture } from '../src/global-capture.js';
import type { CrashTransport } from '../src/transport.js';
import { createClientTransport } from '../src/transports/client.js';

/**
 * OSS-M7. Everything here runs against hand-built fake globals — no `window`,
 * no React Native runtime — which is the point of the structural target types.
 */

function recorder(): CrashTransport & { readonly seen: CrashPayload[] } {
  const seen: CrashPayload[] = [];
  return {
    seen,
    report(payload) {
      seen.push(payload);
    },
  };
}

/** A transport whose `report` rejects, as an `async report` awaiting `fetch` does offline. */
function rejecting(): CrashTransport & { readonly reports: number; readonly reason: Error } {
  const reason = new Error('offline');
  let reports = 0;
  return {
    reason,
    get reports() {
      return reports;
    },
    report() {
      reports += 1;
      return Promise.reject(reason);
    },
  };
}

/** Crosses a macrotask boundary so every microtask, and the unhandled-rejection check, has run. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A fake global exposing the web half. */
function fakeWebTarget(): GlobalErrorTarget & {
  fire(type: string, event: unknown): void;
  readonly listenerCount: number;
} {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  return {
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    fire(type, event) {
      for (const l of listeners.get(type) ?? []) l(event);
    },
    get listenerCount() {
      let n = 0;
      for (const set of listeners.values()) n += set.size;
      return n;
    },
  };
}

/** A fake global exposing the React Native half. */
function fakeErrorUtils(initial?: (error: unknown, isFatal?: boolean) => void): ErrorUtilsLike & {
  readonly current: ((error: unknown, isFatal?: boolean) => void) | undefined;
  throwFatal(error: unknown): void;
} {
  let handler = initial;
  return {
    getGlobalHandler: () => handler,
    setGlobalHandler(next) {
      handler = next;
    },
    get current() {
      return handler;
    },
    throwFatal(error) {
      handler?.(error, true);
    },
  };
}

describe('installGlobalErrorCapture — web target', () => {
  test('captures a synchronous throw reported as an error event', () => {
    const target = fakeWebTarget();
    const transport = recorder();
    installGlobalErrorCapture(target, { transport });

    target.fire('error', { error: new TypeError('loop exploded') });

    expect(transport.seen.length).toBe(1);
    expect(transport.seen[0]!.name).toBe('TypeError');
    expect(transport.seen[0]!.message).toBe('loop exploded');
    expect(transport.seen[0]!.context.source).toBe('error');
  });

  test('captures an unhandled rejection via its reason', () => {
    const target = fakeWebTarget();
    const transport = recorder();
    installGlobalErrorCapture(target, { transport });

    target.fire('unhandledrejection', { reason: new Error('asset 404') });

    expect(transport.seen.length).toBe(1);
    expect(transport.seen[0]!.message).toBe('asset 404');
    expect(transport.seen[0]!.context.source).toBe('unhandledrejection');
  });

  test('a rejection with no reason says so instead of reporting the event object', () => {
    const target = fakeWebTarget();
    const transport = recorder();
    installGlobalErrorCapture(target, { transport });

    target.fire('unhandledrejection', {
      type: 'unhandledrejection',
      isTrusted: true,
      reason: undefined,
    });
    target.fire('unhandledrejection', { type: 'unhandledrejection', reason: null });

    expect(transport.seen.map((p) => p.message)).toEqual([
      'Promise rejected with undefined',
      'Promise rejected with null',
    ]);
    expect(transport.seen.map((p) => p.context.source)).toEqual([
      'unhandledrejection',
      'unhandledrejection',
    ]);
  });

  test('a falsy but present rejection reason is reported as that value', () => {
    const target = fakeWebTarget();
    const transport = recorder();
    installGlobalErrorCapture(target, { transport });

    target.fire('unhandledrejection', { reason: 0 });
    target.fire('unhandledrejection', { reason: '' });
    target.fire('unhandledrejection', { reason: false });

    expect(transport.seen.map((p) => p.message)).toEqual(['0', '', 'false']);
  });

  test('falls back to the event message when no error object is attached', () => {
    // Cross-origin script errors arrive with `error: null`.
    const target = fakeWebTarget();
    const transport = recorder();
    installGlobalErrorCapture(target, { transport });

    target.fire('error', { error: null, message: 'Script error.' });

    expect(transport.seen.length).toBe(1);
    expect(transport.seen[0]!.message).toBe('Script error.');
  });

  test('uninstall removes every listener it added', () => {
    const target = fakeWebTarget();
    const transport = recorder();
    const capture = installGlobalErrorCapture(target, { transport });
    expect(target.listenerCount).toBe(2);

    capture.uninstall();

    expect(target.listenerCount).toBe(0);
    target.fire('error', { error: new Error('after uninstall') });
    expect(transport.seen.length).toBe(0);
  });

  test('uninstall is idempotent', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target, { transport: recorder() });
    capture.uninstall();
    expect(() => capture.uninstall()).not.toThrow();
  });
});

describe('installGlobalErrorCapture — React Native target', () => {
  test('captures through the ErrorUtils global handler', () => {
    const errorUtils = fakeErrorUtils();
    const transport = recorder();
    installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });

    errorUtils.throwFatal(new Error('native boom'));

    expect(transport.seen.length).toBe(1);
    expect(transport.seen[0]!.message).toBe('native boom');
    expect(transport.seen[0]!.context.source).toBe('errorUtils');
    expect(transport.seen[0]!.context.isFatal).toBe(true);
  });

  test('chains to the previous handler rather than replacing it', () => {
    // On RN the prior handler is what shows the red box and ends the process.
    // Swallowing it would turn a visible crash into a silent one.
    const prior: unknown[] = [];
    const errorUtils = fakeErrorUtils((error) => prior.push(error));
    const transport = recorder();
    installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });

    const err = new Error('still reaches the platform');
    errorUtils.throwFatal(err);

    expect(transport.seen.length).toBe(1);
    expect(prior).toEqual([err]);
  });

  test('uninstall restores the previous handler', () => {
    const prior = (): void => {};
    const errorUtils = fakeErrorUtils(prior);
    const capture = installGlobalErrorCapture(
      { ErrorUtils: errorUtils },
      { transport: recorder() },
    );
    expect(errorUtils.current).not.toBe(prior);

    capture.uninstall();

    expect(errorUtils.current).toBe(prior);
  });

  test('uninstall detaches the handler when no previous handler existed', () => {
    // With nothing to restore, the installed closure used to stay live and
    // keep reporting to a transport the consumer believed was detached.
    const errorUtils = fakeErrorUtils();
    const transport = recorder();
    const capture = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });

    capture.uninstall();
    errorUtils.throwFatal(new Error('after uninstall'));

    expect(transport.seen.length).toBe(0);
  });

  test('uninstall with no transport and no previous handler stops buffering', () => {
    const errorUtils = fakeErrorUtils();
    const capture = installGlobalErrorCapture({ ErrorUtils: errorUtils });

    capture.uninstall();
    errorUtils.throwFatal(new Error('after uninstall'));

    expect(capture.buffered).toBe(0);
  });

  test('a handler reference kept past uninstall only forwards to the previous handler', () => {
    const prior: [unknown, boolean | undefined][] = [];
    const errorUtils = fakeErrorUtils((error, isFatal) => prior.push([error, isFatal]));
    const transport = recorder();
    const capture = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });
    const stale = errorUtils.current;

    capture.uninstall();
    const err = new Error('through a stale reference');
    stale?.(err, true);

    expect(transport.seen.length).toBe(0);
    expect(prior).toEqual([[err, true]]);
    expect(prior[0]?.[0]).toBe(err);
  });

  test('a thrown value no conversion can describe still reaches the previous handler', () => {
    const prior: unknown[] = [];
    const errorUtils = fakeErrorUtils((error) => prior.push(error));
    const transport = recorder();
    installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });

    const bare: Record<string, unknown> = Object.create(null);
    bare.self = bare;
    expect(() => errorUtils.throwFatal(bare)).not.toThrow();

    expect(prior).toEqual([bare]);
    expect(prior[0]).toBe(bare);
    expect(transport.seen.map((p) => p.message)).toEqual(['[object Object]']);
  });

  test('a value that cannot be turned into a payload is logged, not rethrown, and still chains', () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const prior: unknown[] = [];
      const errorUtils = fakeErrorUtils((error) => prior.push(error));
      const web = fakeWebTarget();
      const transport = recorder();
      installGlobalErrorCapture({ ...web, ErrorUtils: errorUtils }, { transport });

      // `instanceof` itself throws on a revoked proxy.
      const { proxy, revoke } = Proxy.revocable({}, {});
      revoke();
      expect(() => errorUtils.throwFatal(proxy)).not.toThrow();
      expect(() => web.fire('error', { error: proxy })).not.toThrow();
      expect(() => web.fire('unhandledrejection', { reason: proxy })).not.toThrow();

      expect(prior.length).toBe(1);
      expect(prior[0]).toBe(proxy);
      expect(transport.seen.length).toBe(0);
      expect(log).toHaveBeenCalledTimes(3);
      expect(log.mock.calls[0]?.[0]).toBe('[@flare-engine/errors] could not build a crash payload');
      expect(log.mock.calls[0]?.[1]).toBeInstanceOf(TypeError);
    } finally {
      log.mockRestore();
    }
  });

  test('uninstalling out of order leaves a handler installed later in the chain', () => {
    const platform: unknown[] = [];
    const errorUtils = fakeErrorUtils((error) => platform.push(error));
    const first = recorder();
    const second = recorder();
    const a = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport: first });
    const b = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport: second });
    const handlerOfB = errorUtils.current;

    a.uninstall();
    expect(errorUtils.current).toBe(handlerOfB);

    const err = new Error('after a.uninstall()');
    errorUtils.throwFatal(err);
    expect(first.seen.length).toBe(0);
    expect(second.seen.map((p) => p.message)).toEqual(['after a.uninstall()']);
    expect(platform).toEqual([err]);

    b.uninstall();
    const later = new Error('after both');
    errorUtils.throwFatal(later);
    expect(first.seen.length).toBe(0);
    expect(second.seen.length).toBe(1);
    expect(platform).toEqual([err, later]);
  });

  test('uninstalling in reverse order restores the original handler', () => {
    const platform = (): void => {};
    const errorUtils = fakeErrorUtils(platform);
    const a = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport: recorder() });
    const b = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport: recorder() });

    b.uninstall();
    a.uninstall();

    expect(errorUtils.current).toBe(platform);
  });

  test('an ErrorUtils without getGlobalHandler still captures and detaches on uninstall', () => {
    let handler: ((error: unknown, isFatal?: boolean) => void) | undefined;
    const errorUtils: ErrorUtilsLike = {
      setGlobalHandler(next) {
        handler = next;
      },
    };
    const transport = recorder();
    const capture = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });

    handler?.(new Error('native boom'));
    expect(transport.seen.map((p) => p.message)).toEqual(['native boom']);
    expect(transport.seen[0]?.context.isFatal).toBe(false);

    capture.uninstall();
    handler?.(new Error('after uninstall'));
    expect(transport.seen.length).toBe(1);
  });
});

describe('installGlobalErrorCapture — early-error buffer', () => {
  test('errors raised before a transport attaches drain into it', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target); // no transport yet

    target.fire('error', { error: new Error('boot 1') });
    target.fire('error', { error: new Error('boot 2') });
    expect(capture.buffered).toBe(2);

    const transport = recorder();
    capture.setTransport(transport);

    expect(capture.buffered).toBe(0);
    expect(transport.seen.map((p) => p.message)).toEqual(['boot 1', 'boot 2']);
  });

  test('a full buffer keeps the first bufferSize errors, in order', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target, { bufferSize: 2 });

    target.fire('error', { error: new Error('a') });
    target.fire('error', { error: new Error('b') });
    target.fire('error', { error: new Error('c') });
    target.fire('error', { error: new Error('d') });
    expect(capture.buffered).toBe(2);

    const transport = recorder();
    capture.setTransport(transport);
    // 'c' and 'd' dropped — in a boot loop the error that started it is the one to keep.
    expect(transport.seen.map((p) => p.message)).toEqual(['a', 'b']);
  });

  test('the default buffer holds 20 errors', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target);

    for (let i = 1; i <= 21; i++) target.fire('error', { error: new Error(`boot ${i}`) });
    expect(capture.buffered).toBe(20);

    const transport = recorder();
    capture.setTransport(transport);
    expect(transport.seen.length).toBe(20);
  });

  test('a negative bufferSize disables buffering like 0', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target, { bufferSize: -1 });
    target.fire('error', { error: new Error('dropped') });
    expect(capture.buffered).toBe(0);

    const transport = recorder();
    capture.setTransport(transport);
    expect(transport.seen.length).toBe(0);
  });

  test('a NaN bufferSize disables buffering like a negative value', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target, { bufferSize: Number.NaN });
    target.fire('error', { error: new Error('dropped') });
    expect(capture.buffered).toBe(0);

    const transport = recorder();
    capture.setTransport(transport);
    expect(transport.seen.length).toBe(0);
  });

  test('an Infinity bufferSize never drops an error', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target, {
      bufferSize: Number.POSITIVE_INFINITY,
    });

    // Well past the default of 20, so a fallback to it would show.
    const messages: string[] = [];
    for (let i = 1; i <= 100; i++) {
      messages.push(`boot ${i}`);
      target.fire('error', { error: new Error(`boot ${i}`) });
    }
    expect(capture.buffered).toBe(100);

    const transport = recorder();
    capture.setTransport(transport);
    expect(transport.seen.map((p) => p.message)).toEqual(messages);
  });

  test('bufferSize 0 disables buffering entirely', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target, { bufferSize: 0 });
    target.fire('error', { error: new Error('dropped') });
    expect(capture.buffered).toBe(0);

    const transport = recorder();
    capture.setTransport(transport);
    expect(transport.seen.length).toBe(0);
  });

  test('errors after attach go straight through', () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target);
    const transport = recorder();
    capture.setTransport(transport);

    target.fire('error', { error: new Error('live') });

    expect(capture.buffered).toBe(0);
    expect(transport.seen.map((p) => p.message)).toEqual(['live']);
  });
});

describe('installGlobalErrorCapture — misc', () => {
  test('merges caller context into every payload', () => {
    const target = fakeWebTarget();
    const transport = recorder();
    installGlobalErrorCapture(target, { transport, context: { build: '1.2.3' } });

    target.fire('error', { error: new Error('x') });

    expect(transport.seen[0]!.context.build).toBe('1.2.3');
  });

  test('a target with neither capability installs and uninstalls harmlessly', () => {
    const capture = installGlobalErrorCapture({}, { transport: recorder() });
    expect(capture.buffered).toBe(0);
    expect(() => capture.uninstall()).not.toThrow();
  });

  test('a throwing transport is logged and does not escape into the error handler', () => {
    // The handler runs inside the platform's crash path; throwing there would
    // replace the real error with ours.
    const target = fakeWebTarget();
    const thrown = new Error('transport is down');
    const thrower: CrashTransport = {
      report() {
        throw thrown;
      },
    };
    installGlobalErrorCapture(target, { transport: thrower });
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => target.fire('error', { error: new Error('original') })).not.toThrow();

      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe('[@flare-engine/errors] transport threw while reporting');
      expect(log.mock.calls[0]?.[1]).toBe(thrown);
    } finally {
      log.mockRestore();
    }
  });
});

describe('installGlobalErrorCapture — rejecting transport', () => {
  // bun's runner claims any rejection nobody handles and fails the running test,
  // so these pass only when the capture handles it itself. In a browser an
  // unhandled one surfaces as `unhandledrejection` on the same global, re-enters
  // `emit`, and rejects again for as long as the transport stays down.
  test('one unhandledrejection yields one report and a logged, handled rejection', async () => {
    const target = fakeWebTarget();
    const transport = rejecting();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      installGlobalErrorCapture(target, { transport });
      target.fire('unhandledrejection', { reason: new Error('asset 404') });
      await flush();

      expect(transport.reports).toBe(1);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]![0]).toContain('[@flare-engine/errors]');
      expect(log.mock.calls[0]![1]).toBe(transport.reason);
    } finally {
      log.mockRestore();
    }
  });

  test('draining the buffer into a rejecting transport reports once per entry', async () => {
    const target = fakeWebTarget();
    const capture = installGlobalErrorCapture(target);
    target.fire('unhandledrejection', { reason: new Error('boot') });
    const transport = rejecting();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      capture.setTransport(transport);
      await flush();

      expect(capture.buffered).toBe(0);
      expect(transport.reports).toBe(1);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]![0]).toContain('[@flare-engine/errors]');
      expect(log.mock.calls[0]![1]).toBe(transport.reason);
    } finally {
      log.mockRestore();
    }
  });
});

// createClientTransport's own tests are in client-transport.test.ts.
describe('installGlobalErrorCapture — with createClientTransport', () => {
  test('end to end: capture installed with a client transport reports once', () => {
    const target = fakeWebTarget();
    const seen: unknown[] = [];
    const transport = createClientTransport({
      captureException(error) {
        seen.push(error);
      },
    });
    installGlobalErrorCapture(target, { transport });

    target.fire('unhandledrejection', { reason: new Error('async died') });

    expect(seen.length).toBe(1);
    expect((seen[0] as Error).message).toBe('async died');
  });
});

/** A promise the test settles by hand. */
function deferred(): {
  readonly promise: Promise<void>;
  resolve(): void;
  reject(reason: unknown): void;
} {
  let resolve: () => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Replaces `setTimeout` with a recorder so a test can fire the cap itself. */
function captureTimers(): {
  readonly delays: number[];
  readonly cleared: number;
  fire(index: number): void;
  restore(): void;
} {
  const callbacks: Array<() => void> = [];
  const delays: number[] = [];
  let cleared = 0;
  const set = spyOn(globalThis, 'setTimeout').mockImplementation(((
    callback: () => void,
    delay?: number,
  ) => {
    callbacks.push(callback);
    delays.push(delay ?? 0);
    return callbacks.length;
  }) as unknown as typeof setTimeout);
  const clear = spyOn(globalThis, 'clearTimeout').mockImplementation((() => {
    cleared += 1;
  }) as unknown as typeof clearTimeout);
  return {
    delays,
    get cleared() {
      return cleared;
    },
    fire(index) {
      callbacks[index]?.();
    },
    restore() {
      set.mockRestore();
      clear.mockRestore();
    },
  };
}

/** Lets every pending microtask run without crossing a timer. */
const microtasks = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('installGlobalErrorCapture — fatal errors wait for the transport', () => {
  type Call = [error: unknown, isFatal: boolean | undefined];

  function setup(transport: CrashTransport): {
    readonly prior: Call[];
    readonly errorUtils: ReturnType<typeof fakeErrorUtils>;
    readonly capture: ReturnType<typeof installGlobalErrorCapture>;
  } {
    const prior: Call[] = [];
    const errorUtils = fakeErrorUtils((error, isFatal) => prior.push([error, isFatal]));
    const capture = installGlobalErrorCapture({ ErrorUtils: errorUtils }, { transport });
    return { prior, errorUtils, capture };
  }

  test('the previous handler runs only after the report and the flush settle', async () => {
    const timers = captureTimers();
    try {
      const reported = deferred();
      const flushed = deferred();
      const order: string[] = [];
      const { prior, errorUtils } = setup({
        report() {
          order.push('report');
          return reported.promise;
        },
        flush(timeoutMs) {
          order.push(`flush:${timeoutMs}`);
          return flushed.promise;
        },
      });

      const err = new Error('fatal on cold start');
      errorUtils.throwFatal(err);
      expect(prior).toEqual([]);
      expect(order).toEqual(['report']);
      expect(timers.delays).toEqual([2000]);

      reported.resolve();
      await microtasks();
      expect(order).toEqual(['report', 'flush:2000']);
      expect(prior).toEqual([]);

      flushed.resolve();
      await microtasks();
      expect(prior).toEqual([[err, true]]);
      expect(timers.cleared).toBe(1);

      // The cap firing late must not chain a second time.
      timers.fire(0);
      await microtasks();
      expect(prior).toEqual([[err, true]]);
    } finally {
      timers.restore();
    }
  });

  test('a flush that never settles is cut off at the cap, and chains once', async () => {
    const timers = captureTimers();
    try {
      let flushes = 0;
      const { prior, errorUtils } = setup({
        report() {},
        flush() {
          flushes += 1;
          return new Promise<void>(() => {});
        },
      });

      const err = new Error('flush hangs');
      errorUtils.throwFatal(err);
      await microtasks();
      expect(flushes).toBe(1);
      expect(prior).toEqual([]);

      timers.fire(0);
      expect(prior).toEqual([[err, true]]);
      timers.fire(0);
      await microtasks();
      expect(prior).toEqual([[err, true]]);
    } finally {
      timers.restore();
    }
  });

  test('a report that never settles is cut off at the cap', async () => {
    const timers = captureTimers();
    try {
      const { prior, errorUtils } = setup({ report: () => new Promise<void>(() => {}) });

      const err = new Error('report hangs');
      errorUtils.throwFatal(err);
      await microtasks();
      expect(prior).toEqual([]);

      timers.fire(0);
      expect(prior).toEqual([[err, true]]);
    } finally {
      timers.restore();
    }
  });

  test('a rejected flush is logged and still chains once', async () => {
    const timers = captureTimers();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reason = new Error('flush failed');
      const { prior, errorUtils } = setup({
        report() {},
        flush: () => Promise.reject(reason),
      });

      const err = new Error('boom');
      errorUtils.throwFatal(err);
      await microtasks();

      expect(prior).toEqual([[err, true]]);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe('[@flare-engine/errors] transport threw while flushing');
      expect(log.mock.calls[0]?.[1]).toBe(reason);
    } finally {
      log.mockRestore();
      timers.restore();
    }
  });

  test('a flush that throws synchronously is logged and still chains once', async () => {
    const timers = captureTimers();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reason = new Error('flush threw');
      const { prior, errorUtils } = setup({
        report() {},
        flush() {
          throw reason;
        },
      });

      const err = new Error('boom');
      errorUtils.throwFatal(err);
      await microtasks();

      expect(prior).toEqual([[err, true]]);
      expect(log.mock.calls[0]?.[1]).toBe(reason);
    } finally {
      log.mockRestore();
      timers.restore();
    }
  });

  test('a rejected report still flushes and chains once', async () => {
    const timers = captureTimers();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      let flushes = 0;
      const { prior, errorUtils } = setup({
        report: () => Promise.reject(new Error('offline')),
        flush() {
          flushes += 1;
          return Promise.resolve();
        },
      });

      const err = new Error('boom');
      errorUtils.throwFatal(err);
      await microtasks();

      expect(flushes).toBe(1);
      expect(prior).toEqual([[err, true]]);
    } finally {
      log.mockRestore();
      timers.restore();
    }
  });

  test('a non-fatal error chains in the same tick and flushes nothing', () => {
    const timers = captureTimers();
    try {
      let flushes = 0;
      const { prior, errorUtils } = setup({
        report: () => new Promise<void>(() => {}),
        flush() {
          flushes += 1;
          return Promise.resolve();
        },
      });

      const err = new Error('soft');
      errorUtils.current?.(err, false);
      const unflagged = new Error('no flag');
      errorUtils.current?.(unflagged);

      expect(prior).toEqual([
        [err, false],
        [unflagged, undefined],
      ]);
      expect(flushes).toBe(0);
      expect(timers.delays).toEqual([]);
    } finally {
      timers.restore();
    }
  });

  test('a fatal through a synchronous transport with no flush chains in the same tick', () => {
    const timers = captureTimers();
    try {
      const transport = recorder();
      const { prior, errorUtils } = setup(transport);

      const err = new Error('sync');
      errorUtils.throwFatal(err);

      expect(transport.seen.length).toBe(1);
      expect(prior).toEqual([[err, true]]);
      expect(timers.delays).toEqual([]);
    } finally {
      timers.restore();
    }
  });

  test('a fatal with no transport attached is buffered and chains in the same tick', () => {
    const timers = captureTimers();
    try {
      const prior: Call[] = [];
      const errorUtils = fakeErrorUtils((error, isFatal) => prior.push([error, isFatal]));
      const capture = installGlobalErrorCapture({ ErrorUtils: errorUtils });

      const err = new Error('too early');
      errorUtils.throwFatal(err);

      expect(capture.buffered).toBe(1);
      expect(prior).toEqual([[err, true]]);
      expect(timers.delays).toEqual([]);
    } finally {
      timers.restore();
    }
  });

  test('uninstall during the wait still chains the fatal once', async () => {
    const timers = captureTimers();
    try {
      const flushed = deferred();
      const { prior, errorUtils, capture } = setup({
        report() {},
        flush: () => flushed.promise,
      });

      const err = new Error('boom');
      errorUtils.throwFatal(err);
      capture.uninstall();
      expect(prior).toEqual([]);

      flushed.resolve();
      await microtasks();
      expect(prior).toEqual([[err, true]]);
    } finally {
      timers.restore();
    }
  });

  test('a second fatal during the wait chains each error once, in order', async () => {
    const timers = captureTimers();
    try {
      const flushes = [deferred(), deferred()];
      let calls = 0;
      const { prior, errorUtils } = setup({
        report() {},
        flush() {
          calls += 1;
          return flushes[calls - 1]!.promise;
        },
      });

      const first = new Error('first');
      const second = new Error('second');
      errorUtils.throwFatal(first);
      errorUtils.throwFatal(second);
      await microtasks();
      expect(calls).toBe(2);
      expect(prior).toEqual([]);

      flushes[0]!.resolve();
      await microtasks();
      expect(prior).toEqual([[first, true]]);

      flushes[1]!.resolve();
      await microtasks();
      expect(prior).toEqual([
        [first, true],
        [second, true],
      ]);
    } finally {
      timers.restore();
    }
  });

  test('a previous handler that throws after the wait does not become an unhandled rejection', async () => {
    const timers = captureTimers();
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const thrown = new Error('platform handler threw');
      let calls = 0;
      const errorUtils = fakeErrorUtils(() => {
        calls += 1;
        throw thrown;
      });
      installGlobalErrorCapture(
        { ErrorUtils: errorUtils },
        { transport: { report() {}, flush: () => Promise.resolve() } },
      );

      errorUtils.throwFatal(new Error('boom'));
      await microtasks();
      timers.fire(0);

      expect(calls).toBe(1);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[1]).toBe(thrown);
    } finally {
      log.mockRestore();
      timers.restore();
    }
  });
});
