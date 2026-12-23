import { describe, expect, test } from 'bun:test';
import { createCrashPayload, payloadToError } from '../src/crash-payload.js';

describe('createCrashPayload', () => {
  test('captures Error instance with message, name, and stack', () => {
    const err = new TypeError('boom');
    const p = createCrashPayload(err);
    expect(p.message).toBe('boom');
    expect(p.name).toBe('TypeError');
    expect(p.stack).toBeTruthy();
  });

  test('timestamp is Date.now() at capture, for an Error, a string and any other value', () => {
    for (const thrown of [new Error('boom'), 'ouch', { code: 42 }]) {
      const before = Date.now();
      const p = createCrashPayload(thrown);
      const after = Date.now();
      expect(p.timestamp).toBeGreaterThanOrEqual(before);
      expect(p.timestamp).toBeLessThanOrEqual(after);
    }
  });

  test('captures string throw as Error-shaped payload', () => {
    const p = createCrashPayload('ouch');
    expect(p.message).toBe('ouch');
    expect(p.name).toBe('Error');
    expect(p.stack).toBeNull();
  });

  test('captures arbitrary non-error values via JSON.stringify', () => {
    const p = createCrashPayload({ code: 42 });
    expect(p.message).toBe('{"code":42}');
    expect(p.name).toBe('NonError');
  });

  test('falls back to String() when JSON.stringify throws', () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    const p = createCrashPayload(circular);
    expect(p.name).toBe('NonError');
    expect(p.message).toBe('[object Object]');
  });

  test('falls back to String() when JSON.stringify returns undefined', () => {
    expect(createCrashPayload(undefined).message).toBe('undefined');
    expect(createCrashPayload(Symbol('boom')).message).toBe('Symbol(boom)');
    const thrown = () => 1;
    const p = createCrashPayload(thrown);
    expect(p.message).toBe(String(thrown));
    expect(p.name).toBe('NonError');
  });

  test('a value neither JSON.stringify nor String() can convert still yields a payload', () => {
    const bare: Record<string, unknown> = Object.create(null);
    bare.self = bare;
    const p = createCrashPayload(bare);
    expect(p.name).toBe('NonError');
    expect(p.message).toBe('[object Object]');

    const hostile = {
      toJSON(): never {
        throw new Error('toJSON exploded');
      },
      toString(): never {
        throw new Error('toString exploded');
      },
    };
    expect(createCrashPayload(hostile).message).toBe('[object Object]');
  });

  test('a value whose every conversion throws gets a fixed message', () => {
    const bare: Record<string | symbol, unknown> = Object.create(null);
    bare.self = bare;
    Object.defineProperty(bare, Symbol.toStringTag, {
      get(): never {
        throw new Error('tag exploded');
      },
    });

    const p = createCrashPayload(bare, { scene: 'play' });
    expect(p).toStrictEqual({
      message: '[unserializable thrown value]',
      name: 'NonError',
      stack: null,
      timestamp: p.timestamp,
      context: { scene: 'play' },
    });
  });

  test('merges caller context', () => {
    const p = createCrashPayload(new Error('x'), { userId: 'abc', scene: 'menu' });
    expect(p.context).toEqual({ userId: 'abc', scene: 'menu' });
  });

  test('context defaults to empty object', () => {
    const p = createCrashPayload(new Error('x'));
    expect(p.context).toEqual({});
  });

  test('payload is JSON-serializable', () => {
    const p = createCrashPayload(new Error('x'), { a: 1 });
    const roundtrip = JSON.parse(JSON.stringify(p));
    expect(roundtrip.message).toBe('x');
    expect(roundtrip.context).toEqual({ a: 1 });
  });
});

describe('payloadToError', () => {
  test('preserves name, message and stack', () => {
    const stack = 'TypeError: boom\n    at original (game.ts:1:1)';
    const err = payloadToError({
      message: 'boom',
      name: 'TypeError',
      stack,
      timestamp: 1,
      context: {},
    });
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('boom');
    expect(err.name).toBe('TypeError');
    expect(err.stack).toBe(stack);
  });

  test("a null stack leaves the Error's own", () => {
    const err = payloadToError({
      message: 'ouch',
      name: 'NonError',
      stack: null,
      timestamp: 1,
      context: {},
    });
    expect(err.name).toBe('NonError');
    expect(typeof err.stack).toBe('string');
    expect(err.stack).toContain('payloadToError');
  });
});
