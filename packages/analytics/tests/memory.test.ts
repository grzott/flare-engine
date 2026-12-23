import { describe, expect, spyOn, test } from 'bun:test';
import { createConsoleAnalytics, createMemoryAnalytics } from '../src/memory.js';
import type { AnalyticsEvent } from '../src/provider.js';

function counterNow(): () => number {
  let n = 0;
  return () => ++n;
}

describe('createMemoryAnalytics', () => {
  test('captures track/identify/screen in order with correct shape', async () => {
    const mem = createMemoryAnalytics({ now: counterNow() });
    await mem.track('a', { k: 1 });
    await mem.identify('u', { plan: 'pro' });
    await mem.screen('s');

    const events = mem.getEvents();
    expect(events).toHaveLength(3);

    const [first, second, third] = events;
    expect(first).toEqual({ type: 'track', name: 'a', props: { k: 1 }, timestamp: 1 });
    expect(second).toEqual({
      type: 'identify',
      userId: 'u',
      traits: { plan: 'pro' },
      timestamp: 2,
    });
    expect(third).toEqual({ type: 'screen', name: 's', timestamp: 3 });
  });

  test('screen carries its props', async () => {
    const mem = createMemoryAnalytics({ now: () => 42 });
    await mem.screen('s', { a: 1 });

    expect(mem.getEvents()).toEqual([
      { type: 'screen', name: 's', props: { a: 1 }, timestamp: 42 },
    ]);
  });

  test('default capacity keeps the newest 256 events', async () => {
    const mem = createMemoryAnalytics({ now: counterNow() });
    for (let i = 0; i < 257; i++) await mem.track(`e${i}`);

    const events = mem.getEvents();
    expect(events).toHaveLength(256);
    expect(events[0]).toEqual({ type: 'track', name: 'e1', timestamp: 2 });
    expect(events[255]).toEqual({ type: 'track', name: 'e256', timestamp: 257 });
  });

  test('omits props/traits when the arg is undefined', async () => {
    const mem = createMemoryAnalytics({ now: counterNow() });
    await mem.track('a');
    await mem.identify('u');
    await mem.screen('s');

    const events = mem.getEvents();
    for (const event of events) {
      expect(Object.hasOwn(event, 'props')).toBe(false);
      expect(Object.hasOwn(event, 'traits')).toBe(false);
    }
  });

  test('ring buffer drops the oldest event over capacity', async () => {
    const mem = createMemoryAnalytics({ capacity: 2, now: counterNow() });
    await mem.track('a');
    await mem.track('b');
    await mem.track('c');

    const events = mem.getEvents();
    expect(events).toHaveLength(2);
    expect(events.map((e) => (e.type === 'track' ? e.name : ''))).toEqual(['b', 'c']);
    expect(events.map((e) => e.timestamp)).toEqual([2, 3]);
  });

  test('a NaN capacity falls back to the default 256', async () => {
    const mem = createMemoryAnalytics({ capacity: Number.NaN, now: counterNow() });
    for (let i = 0; i < 300; i++) await mem.track('e');

    const events = mem.getEvents();
    expect(events).toHaveLength(256);
    expect(events[0]?.timestamp).toBe(45);
    expect(events[255]?.timestamp).toBe(300);
  });

  test('capacity smaller than 1 is clamped to 1', async () => {
    const mem = createMemoryAnalytics({ capacity: 0, now: counterNow() });
    await mem.track('a');
    await mem.track('b');

    const events = mem.getEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'track', name: 'b', timestamp: 2 });
  });

  test('clear empties the buffer', async () => {
    const mem = createMemoryAnalytics({ now: counterNow() });
    await mem.track('a');
    await mem.track('b');
    mem.clear();
    expect(mem.getEvents()).toHaveLength(0);
  });

  test('getEvents returns a defensive copy', async () => {
    const mem = createMemoryAnalytics({ now: counterNow() });
    await mem.track('a');

    const snapshot = mem.getEvents() as AnalyticsEvent[];
    snapshot.push({ type: 'track', name: 'injected', timestamp: 999 });
    snapshot.length = 0;

    expect(mem.getEvents()).toHaveLength(1);
    expect(mem.getEvents()[0]).toEqual({ type: 'track', name: 'a', timestamp: 1 });
  });

  test('flush resolves without throwing', async () => {
    const mem = createMemoryAnalytics();
    expect(await mem.flush()).toBeUndefined();
  });
});

describe('createConsoleAnalytics', () => {
  test('logs each captured event to the injected sink', async () => {
    const calls: unknown[][] = [];
    const provider = createConsoleAnalytics({
      log: (...args: unknown[]) => {
        calls.push(args);
      },
      now: counterNow(),
    });

    await provider.track('x');

    expect(calls).toHaveLength(1);
    const [label, event] = calls[0] as [unknown, AnalyticsEvent];
    expect(label).toBe('[analytics]');
    expect(event.type).toBe('track');
    if (event.type !== 'track') throw new Error('expected track event');
    expect(event.name).toBe('x');
    expect(event.timestamp).toBe(1);
  });

  test('logs track, identify and screen as their own event shapes, payloads included', async () => {
    const calls: unknown[][] = [];
    const provider = createConsoleAnalytics({
      log: (...args: unknown[]) => {
        calls.push(args);
      },
      now: counterNow(),
    });

    await provider.track('t', { k: 1 });
    await provider.identify('u', { plan: 'pro' });
    await provider.screen('s', { a: 1 });
    await provider.identify('v');
    await provider.screen('bare');

    expect(calls).toEqual([
      ['[analytics]', { type: 'track', name: 't', props: { k: 1 }, timestamp: 1 }],
      ['[analytics]', { type: 'identify', userId: 'u', traits: { plan: 'pro' }, timestamp: 2 }],
      ['[analytics]', { type: 'screen', name: 's', props: { a: 1 }, timestamp: 3 }],
      ['[analytics]', { type: 'identify', userId: 'v', timestamp: 4 }],
      ['[analytics]', { type: 'screen', name: 'bare', timestamp: 5 }],
    ]);
  });

  test('logs to console.log when no sink is injected', async () => {
    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    try {
      const provider = createConsoleAnalytics({ now: () => 9 });
      await provider.track('x');

      expect(logSpy.mock.calls).toEqual([
        ['[analytics]', { type: 'track', name: 'x', timestamp: 9 }],
      ]);
    } finally {
      logSpy.mockRestore();
    }
  });
});
