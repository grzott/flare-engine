import { expect, mock, test } from 'bun:test';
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
  const consoleCalls: unknown[][] = [];
  const originalError = console.error;
  console.error = ((...args: unknown[]) => consoleCalls.push(args)) as typeof console.error;

  try {
    const t = createSentryTransport({ dsn: 'https://key@sentry.io/42' });
    const payload = createCrashPayload(new Error('boom'));

    await expect(t.report(payload)).resolves.toBeUndefined();
    expect(importAttempts).toBe(1);
    expect(consoleCalls).toEqual([
      ['[@flare-engine/errors] Failed to load @sentry/react-native — degrading to noop'],
    ]);

    await expect(t.report(payload)).resolves.toBeUndefined();
    expect(importAttempts).toBe(1);
    expect(consoleCalls.length).toBe(1);
  } finally {
    console.error = originalError;
  }
});
