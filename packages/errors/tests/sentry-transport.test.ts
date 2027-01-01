import { beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { createCrashPayload } from '../src/crash-payload.js';
import { installGlobalErrorCapture } from '../src/global-capture.js';
import { createConsoleTransport, createNoopTransport } from '../src/transport.js';
import { createSentryTransport } from '../src/transports/sentry.js';

type FakeIntegration = { name: string };
type IntegrationsFn = (defaults: FakeIntegration[]) => FakeIntegration[];

// The order the SDK hands its defaults over in; mixes capture-side
// integrations, collectors, event processors and a name the allowlist has
// never seen.
const SDK_DEFAULTS: FakeIntegration[] = [
  { name: 'ReactNativeErrorHandlers' },
  { name: 'InboundFilters' },
  { name: 'Breadcrumbs' },
  { name: 'Release' },
  { name: 'DeviceContext' },
  { name: 'RewriteFrames' },
  { name: 'HttpContext' },
  { name: 'DebugMeta' },
  { name: 'ModulesLoader' },
  { name: 'SdkInfo' },
  { name: 'ReactNativeInfo' },
  { name: 'Dedupe' },
  { name: 'FutureCaptureThing' },
  { name: 'NativeLinkedErrors' },
  { name: 'EventOrigin' },
];
const ALLOWLIST = [
  'InboundFilters',
  'Release',
  'RewriteFrames',
  'DebugMeta',
  'SdkInfo',
  'Dedupe',
  'NativeLinkedErrors',
  'EventOrigin',
];

/** Crosses a macrotask boundary, so an import started by a `report()` has settled and logged. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('createSentryTransport', () => {
  // The real transport's `report` is async and starts the SDK import; when
  // that import fails it logs. A synchronous `undefined` with nothing logged
  // is therefore the noop, which never reaches the import.
  test('no DSN returns noop — report returns undefined synchronously and logs nothing', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const t = createSentryTransport({});
      expect(t.report(createCrashPayload(new Error('x')))).toBeUndefined();
      await flush();
      expect(log).not.toHaveBeenCalled();
      expect(t.close).toBeUndefined();
    } finally {
      log.mockRestore();
    }
  });

  test('enabled: false returns noop even when DSN is supplied', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/123', enabled: false });
      expect(t.report(createCrashPayload(new Error('x')))).toBeUndefined();
      await flush();
      expect(log).not.toHaveBeenCalled();
      expect(t.close).toBeUndefined();
    } finally {
      log.mockRestore();
    }
  });

  test('noop paths leave flush and preload undefined', () => {
    for (const t of [
      createSentryTransport({}),
      createSentryTransport({ dsn: 'https://key@sentry.io/123', enabled: false }),
    ]) {
      expect(t.flush).toBeUndefined();
      expect(t.preload).toBeUndefined();
    }
  });

  test('noop paths leave close undefined', () => {
    expect(createSentryTransport({}).close).toBeUndefined();
    expect(createSentryTransport({ dsn: 'https://key@sentry.io/1', enabled: false }).close).toBe(
      undefined,
    );
    expect(createNoopTransport().close).toBeUndefined();
    expect(createConsoleTransport().close).toBeUndefined();
  });

  // bun's `mock.module` is process-global and evaluates its factory once, on
  // the first import, so every test below shares one fake whose recorders are
  // reset per test. The import-failure case needs a factory that throws, so it
  // lives in sentry-import-failure.test.ts, which runs in its own process.
  describe('with mocked Sentry module', () => {
    const captured: Array<{ err: unknown; hint: unknown }> = [];
    const initCalls: Array<{ integrations: IntegrationsFn } & Record<string, unknown>> = [];
    const initResolved: FakeIntegration[][] = [];
    let closeCalls = 0;
    let closeImpl: () => Promise<void> = () => Promise.resolve();
    const flushCalls: Array<{ timeout: unknown; capturedBefore: number }> = [];
    let flushImpl: () => Promise<boolean> = () => Promise.resolve(true);
    let importGate: Promise<void> | null = null;

    const fakeSentry = {
      captureException(err: unknown, hint: unknown) {
        captured.push({ err, hint });
      },
      init(opts: { integrations: IntegrationsFn } & Record<string, unknown>) {
        initCalls.push(opts);
        // The SDK applies the `integrations` function to its default list
        // inside `init`, so a hook that throws surfaces here, not later.
        initResolved.push(opts.integrations(SDK_DEFAULTS));
      },
      close() {
        closeCalls++;
        return closeImpl();
      },
      flush(timeout?: number) {
        flushCalls.push({ timeout, capturedBefore: captured.length });
        return flushImpl();
      },
    };

    beforeAll(() => {
      mock.module('@sentry/react-native', async () => {
        if (importGate !== null) await importGate;
        return fakeSentry;
      });
    });

    beforeEach(() => {
      captured.length = 0;
      initCalls.length = 0;
      initResolved.length = 0;
      closeCalls = 0;
      closeImpl = () => Promise.resolve();
      flushCalls.length = 0;
      flushImpl = () => Promise.resolve(true);
      importGate = null;
    });

    // First in this block on purpose: the module factory runs once per
    // process, so only the first import can be held behind the gate. In any
    // other position `await import()` still resumes in a microtask, so the
    // synchronous `close()` below lands before `init` either way.
    test('close during a pending import: init never runs and no client is left behind', async () => {
      let release: () => void = () => {};
      importGate = new Promise<void>((r) => {
        release = r;
      });

      const t = createSentryTransport({ dsn: 'https://key@sentry.io/7' });
      const pending = t.report(createCrashPayload(new Error('in flight')));
      try {
        const closing = t.close?.();
        expect(closing).toBeInstanceOf(Promise);
        await closing;
        expect(initCalls.length).toBe(0);
      } finally {
        // An import left waiting on the gate would hang the process.
        release();
      }
      await pending;

      expect(initCalls.length).toBe(0);
      expect(captured.length).toBe(0);
      expect(closeCalls).toBe(0);

      await t.report(createCrashPayload(new Error('after')));
      expect(initCalls.length).toBe(0);
      expect(captured.length).toBe(0);
    });

    test('payload reaches captureException with mapped fields', async () => {
      const t = createSentryTransport({
        dsn: 'https://key@sentry.io/99',
        environment: 'test',
        release: '1.0.0',
        sampleRate: 1,
      });

      // A capture time in the past: a buffered payload is reported later than
      // it was captured, and `capturedAt` must carry the capture time.
      const payload = {
        ...createCrashPayload(new TypeError('test error'), { scene: 'play' }),
        timestamp: 1_700_000_000_000,
      };
      await t.report(payload);

      expect(initCalls.length).toBe(1);
      expect(initCalls[0]).toStrictEqual({
        dsn: 'https://key@sentry.io/99',
        environment: 'test',
        release: '1.0.0',
        sampleRate: 1,
        integrations: expect.any(Function),
        enableAutoSessionTracking: false,
        enableNativeCrashHandling: false,
        enableAppHangTracking: false,
        enableWatchdogTerminationTracking: false,
        sendClientReports: false,
      });

      // The allowlist keeps only event processors, in the SDK's original order,
      // and drops every capture-side integration including names it has never
      // seen — the fail-safe direction (ADR-0008).
      const { integrations } = initCalls[0] as { integrations: IntegrationsFn };
      const defaults = SDK_DEFAULTS;
      const kept = integrations(defaults);
      expect(kept.map((i) => i.name)).toStrictEqual(ALLOWLIST);
      expect(kept[0]).toBe(defaults[1]);
      expect(kept[7]).toBe(defaults[14]);
      expect(integrations([])).toStrictEqual([]);

      expect(captured.length).toBe(1);
      expect(captured[0]?.hint).toEqual({
        extra: { scene: 'play', capturedAt: 1_700_000_000_000 },
      });

      const capturedErr = captured[0]?.err as Error;
      expect(capturedErr).toBeInstanceOf(Error);
      expect(capturedErr.message).toBe('test error');
      expect(capturedErr.name).toBe('TypeError');
      expect(capturedErr.stack).toBe(payload.stack as string);
    });

    test('reports started before the SDK has loaded share one init', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/12' });

      // What `setTransport` does when it drains buffered boot errors: every
      // report starts before the first import has resolved.
      const reports = [1, 2, 3, 4, 5].map((n) =>
        t.report(createCrashPayload(new Error(`boot ${n}`))),
      );
      await Promise.all(reports);

      expect(initCalls.length).toBe(1);
      expect(captured.map((c) => (c.err as Error).message)).toStrictEqual([
        'boot 1',
        'boot 2',
        'boot 3',
        'boot 4',
        'boot 5',
      ]);

      await t.close?.();
      expect(closeCalls).toBe(1);
    });

    test('close while several first reports wait on the import: no init, nothing sent', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/13' });

      const reports = [1, 2, 3].map((n) => t.report(createCrashPayload(new Error(`boot ${n}`))));
      await t.close?.();
      await Promise.all(reports);

      expect(initCalls.length).toBe(0);
      expect(captured.length).toBe(0);
      expect(closeCalls).toBe(0);
    });

    test('integrations hook receives kept + defaults and its return reaches init', async () => {
      const hookCalls: Array<{ kept: FakeIntegration[]; defaults: FakeIntegration[] }> = [];
      const t = createSentryTransport({
        dsn: 'https://key@sentry.io/5',
        integrations: (kept, defaults) => {
          hookCalls.push({ kept, defaults });
          return defaults;
        },
      });

      await t.report(createCrashPayload(new Error('x')));

      expect(initCalls.length).toBe(1);
      expect(initResolved[0]).toBe(SDK_DEFAULTS);
      expect(hookCalls.length).toBe(1);
      expect(hookCalls[0]?.defaults).toBe(SDK_DEFAULTS);
      expect(hookCalls[0]?.kept.map((i) => i.name)).toStrictEqual(ALLOWLIST);

      const own: FakeIntegration[] = [{ name: 'ReactNativeErrorHandlers' }, { name: 'Release' }];
      const { integrations } = initCalls[0] as { integrations: IntegrationsFn };
      expect(integrations(own)).toBe(own);
      expect(hookCalls[1]?.kept.map((i) => i.name)).toStrictEqual(['Release']);
      expect(captured.length).toBe(1);
    });

    test('throwing integrations hook is logged, falls back to the allowlist, and reporting continues', async () => {
      const log = spyOn(console, 'error').mockImplementation(() => {});
      try {
        const boom = new Error('hook exploded');
        const t = createSentryTransport({
          dsn: 'https://key@sentry.io/6',
          integrations: () => {
            throw boom;
          },
        });

        await t.report(createCrashPayload(new Error('first')));

        expect(initCalls.length).toBe(1);
        expect(initResolved[0]?.map((i) => i.name)).toStrictEqual(ALLOWLIST);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0]?.[0]).toBe(
          '[@flare-engine/errors] SentryTransportOptions.integrations threw — using the default allowlist',
        );
        expect(log.mock.calls[0]?.[1]).toBe(boom);
        expect(captured.length).toBe(1);

        await t.report(createCrashPayload(new Error('second')));
        expect(captured.length).toBe(2);
        expect(initCalls.length).toBe(1);
      } finally {
        log.mockRestore();
      }
    });

    test('close() calls the SDK close once; a second close() returns the same promise', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/8' });
      await t.report(createCrashPayload(new Error('x')));
      expect(captured.length).toBe(1);

      const first = t.close?.();
      expect(first).toBeInstanceOf(Promise);
      await first;
      expect(closeCalls).toBe(1);

      const second = t.close?.();
      expect(second).toBe(first);
      await second;
      expect(closeCalls).toBe(1);
    });

    test('report() after close() calls neither captureException nor init', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/9' });
      await t.report(createCrashPayload(new Error('before')));
      expect(initCalls.length).toBe(1);
      expect(captured.length).toBe(1);

      await t.close?.();
      await t.report(createCrashPayload(new Error('after')));

      expect(initCalls.length).toBe(1);
      expect(captured.length).toBe(1);
    });

    test('close() before any report never calls init; a later report sends nothing', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/10' });
      await t.close?.();

      expect(initCalls.length).toBe(0);
      expect(closeCalls).toBe(0);

      await t.report(createCrashPayload(new Error('after')));
      expect(initCalls.length).toBe(0);
      expect(captured.length).toBe(0);
    });

    test('a rejecting SDK close is logged; the transport stays closed and close() resolves', async () => {
      const log = spyOn(console, 'error').mockImplementation(() => {});
      try {
        const rejection = new Error('native refused');
        closeImpl = () => Promise.reject(rejection);

        const t = createSentryTransport({ dsn: 'https://key@sentry.io/11' });
        await t.report(createCrashPayload(new Error('x')));

        await expect(t.close?.()).resolves.toBeUndefined();
        expect(closeCalls).toBe(1);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0]?.[0]).toBe('[@flare-engine/errors] Sentry close failed');
        expect(log.mock.calls[0]?.[1]).toBe(rejection);

        await t.report(createCrashPayload(new Error('after')));
        expect(captured.length).toBe(1);

        await expect(t.close?.()).resolves.toBeUndefined();
        expect(closeCalls).toBe(1);
      } finally {
        log.mockRestore();
      }
    });

    test('preload() loads and starts the SDK once and sends nothing', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/20' });

      await expect(t.preload?.()).resolves.toBeUndefined();
      expect(initCalls.length).toBe(1);
      expect(captured.length).toBe(0);

      await t.preload?.();
      await t.report(createCrashPayload(new Error('after preload')));
      expect(initCalls.length).toBe(1);
      expect(captured.length).toBe(1);
    });

    test('preload() after close() never calls init', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/21' });
      await t.close?.();

      await expect(t.preload?.()).resolves.toBeUndefined();
      expect(initCalls.length).toBe(0);
    });

    test('flush() before anything was reported starts no SDK and resolves', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/22' });

      await expect(t.flush?.(50)).resolves.toBeUndefined();
      expect(initCalls.length).toBe(0);
      expect(flushCalls.length).toBe(0);
    });

    test('flush() right after the first report() runs once that report reached the SDK', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/23' });

      const reported = t.report(createCrashPayload(new Error('first of the session')));
      await t.flush?.(1500);
      await reported;

      expect(initCalls.length).toBe(1);
      expect(flushCalls).toEqual([{ timeout: 1500, capturedBefore: 1 }]);
    });

    test('a rejecting SDK flush is logged and flush() resolves', async () => {
      const log = spyOn(console, 'error').mockImplementation(() => {});
      try {
        flushImpl = () => Promise.reject(new Error('native refused'));
        const t = createSentryTransport({ dsn: 'https://key@sentry.io/24' });
        await t.report(createCrashPayload(new Error('x')));

        await expect(t.flush?.(50)).resolves.toBeUndefined();
        expect(flushCalls.length).toBe(1);
        expect(log.mock.calls).toEqual([['[@flare-engine/errors] Sentry flush failed']]);
      } finally {
        log.mockRestore();
      }
    });

    test('flush() after close() does not reach the SDK', async () => {
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/26' });
      await t.report(createCrashPayload(new Error('x')));
      await t.close?.();

      await expect(t.flush?.(50)).resolves.toBeUndefined();
      expect(flushCalls.length).toBe(0);
    });

    test('a fatal that is the first error of the session is captured and flushed before the previous handler runs', async () => {
      const order: string[] = [];
      let handler: ((error: unknown, isFatal?: boolean) => void) | undefined = () => {
        order.push(`previous:captured=${captured.length},flushed=${flushCalls.length}`);
      };
      const t = createSentryTransport({ dsn: 'https://key@sentry.io/27' });
      installGlobalErrorCapture(
        {
          ErrorUtils: {
            getGlobalHandler: () => handler,
            setGlobalHandler(next) {
              handler = next;
            },
          },
        },
        { transport: t },
      );

      handler?.(new Error('cold start'), true);
      expect(order).toEqual([]);
      await flush();

      expect(initCalls.length).toBe(1);
      expect(order).toEqual(['previous:captured=1,flushed=1']);
      expect(flushCalls).toEqual([{ timeout: 2000, capturedBefore: 1 }]);
    });
  });
});
