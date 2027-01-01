import { expect, mock, spyOn, test } from 'bun:test';
import { createCrashPayload } from '../src/crash-payload.js';
import { createSentryTransport } from '../src/transports/sentry.js';

// In its own file because bun's `mock.module` is process-global: the errors
// package runs one process per test file, so this throwing factory cannot leak
// into the suite that mocks a working SDK. Forcing the failure keeps the test
// independent of whether the optional peer happens to be installed.
let importAttempts = 0;
mock.module('@sentry/react-native', () => {
  importAttempts++;
  throw new Error('peer unavailable');
});

test('import failure is logged once, degrades to noop, and is not retried', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => {});

  try {
    const t = createSentryTransport({ dsn: 'https://key@sentry.io/42' });
    const payload = createCrashPayload(new Error('boom'));

    await expect(t.report(payload)).resolves.toBeUndefined();
    expect(importAttempts).toBe(1);
    expect(log.mock.calls).toEqual([
      ['[@flare-engine/errors] Failed to load @sentry/react-native — degrading to noop'],
    ]);

    await expect(t.report(payload)).resolves.toBeUndefined();
    expect(importAttempts).toBe(1);
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});

test('reports started together log the import failure once', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => {});

  try {
    const t = createSentryTransport({ dsn: 'https://key@sentry.io/43' });
    const reports = [1, 2, 3].map((n) => t.report(createCrashPayload(new Error(`boot ${n}`))));

    await expect(Promise.all(reports)).resolves.toEqual([undefined, undefined, undefined]);
    expect(log.mock.calls).toEqual([
      ['[@flare-engine/errors] Failed to load @sentry/react-native — degrading to noop'],
    ]);
  } finally {
    log.mockRestore();
  }
});

test('preload() and flush() resolve when the import fails, and the failure is logged once', async () => {
  const log = spyOn(console, 'error').mockImplementation(() => {});

  try {
    const t = createSentryTransport({ dsn: 'https://key@sentry.io/44' });

    await expect(t.preload?.()).resolves.toBeUndefined();
    await expect(t.flush?.(50)).resolves.toBeUndefined();
    await expect(t.preload?.()).resolves.toBeUndefined();
    expect(log.mock.calls).toEqual([
      ['[@flare-engine/errors] Failed to load @sentry/react-native — degrading to noop'],
    ]);
  } finally {
    log.mockRestore();
  }
});
