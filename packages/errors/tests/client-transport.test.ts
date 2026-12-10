import { describe, expect, spyOn, test } from 'bun:test';
import { createClientTransport } from '../src/transports/client.js';

// The end-to-end case through `installGlobalErrorCapture` is in global-capture.test.ts.
describe('createClientTransport', () => {
  test('rebuilds an Error the client can group, preserving name and stack', () => {
    const calls: { error: unknown; hint: unknown }[] = [];
    const transport = createClientTransport({
      captureException(error, hint) {
        calls.push({ error, hint });
        return 'event-id';
      },
    });

    transport.report({
      message: 'render failed',
      name: 'RangeError',
      stack: 'RangeError: render failed\n    at frame (game.ts:12:3)',
      timestamp: 0,
      context: { scene: 'zone-3' },
    });

    expect(calls.length).toBe(1);
    const sent = calls[0]!.error as Error;
    expect(sent).toBeInstanceOf(Error);
    expect(sent.name).toBe('RangeError');
    expect(sent.message).toBe('render failed');
    expect(sent.stack).toContain('at frame (game.ts:12:3)');
    expect(calls[0]!.hint).toEqual({ extra: { scene: 'zone-3' } });
  });

  test('a throwing client is logged and does not propagate', () => {
    const thrown = new Error('client is down');
    const transport = createClientTransport({
      captureException() {
        throw thrown;
      },
    });
    const log = spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() =>
        transport.report({ message: 'm', name: 'Error', stack: null, timestamp: 0, context: {} }),
      ).not.toThrow();

      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe('[@flare-engine/errors] client.captureException threw');
      expect(log.mock.calls[0]?.[1]).toBe(thrown);
    } finally {
      log.mockRestore();
    }
  });
});
