import { describe, expect, spyOn, test } from 'bun:test';
import { createCrashPayload } from '../src/crash-payload.js';
import { createConsoleTransport, createNoopTransport } from '../src/transport.js';

describe('transport', () => {
  test('noop transport discards payloads: report returns undefined and logs nothing', () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const t = createNoopTransport();
      expect(t.report(createCrashPayload(new Error('x')))).toBeUndefined();
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  test('console transport logs the tag and the payload via console.error', () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const t = createConsoleTransport();
      const payload = createCrashPayload(new Error('boom'));
      t.report(payload);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe('[@flare-engine/errors]');
      expect(log.mock.calls[0]?.[1]).toBe(payload);
    } finally {
      log.mockRestore();
    }
  });
});
