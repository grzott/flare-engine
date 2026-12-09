import { describe, expect, test } from 'bun:test';
import { GameLoop } from '@flare-engine/core';
import { createFakeClock } from '../src/fake-clock.js';

describe('createFakeClock', () => {
  test('starts at time 0', () => {
    const c = createFakeClock();
    expect(c.now).toBe(0);
  });

  test('advance moves time forward in milliseconds', () => {
    const c = createFakeClock();
    c.advance(1);
    expect(c.now).toBe(1000);
    c.advance(0.5);
    expect(c.now).toBe(1500);
  });

  test('advance fires pending callbacks with current time', () => {
    const c = createFakeClock();
    const seen: number[] = [];
    c.requestFrame((t) => seen.push(t));
    c.advance(1 / 60);
    expect(seen.length).toBe(1);
    expect(seen[0]).toBeCloseTo(1000 / 60);
  });

  test('callbacks scheduled during a flush run on the NEXT advance', () => {
    const c = createFakeClock();
    const order: string[] = [];
    c.requestFrame(() => {
      order.push('first');
      c.requestFrame(() => order.push('second'));
    });
    c.advance(0.016);
    expect(order).toEqual(['first']);
    c.advance(0.016);
    expect(order).toEqual(['first', 'second']);
  });

  test('cancelFrame removes a pending callback', () => {
    const c = createFakeClock();
    let fired = false;
    const id = c.requestFrame(() => {
      fired = true;
    });
    c.cancelFrame(id);
    c.advance(1);
    expect(fired).toBe(false);
  });

  test('a callback cancelled earlier in the same flush does not run', () => {
    const c = createFakeClock();
    const order: string[] = [];
    let b = 0;
    c.requestFrame(() => {
      order.push('a');
      c.cancelFrame(b);
    });
    b = c.requestFrame(() => order.push('b'));
    c.advance(0.016);
    expect(order).toEqual(['a']);
    c.advance(0.016);
    expect(order).toEqual(['a']);
  });

  test('a frame requested in a flush and cancelled in the same flush never runs', () => {
    const c = createFakeClock();
    const order: string[] = [];
    c.requestFrame(() => {
      order.push('a');
      c.cancelFrame(c.requestFrame(() => order.push('late')));
    });
    c.advance(0.016);
    c.advance(0.016);
    expect(order).toEqual(['a']);
  });

  test('reset() inside a flush ends it; a frame requested after it waits for the next advance', () => {
    const c = createFakeClock();
    const order: string[] = [];
    c.requestFrame(() => {
      order.push('a');
      c.reset();
      c.requestFrame(() => order.push('after-reset'));
    });
    c.requestFrame(() => order.push('b'));
    c.advance(0.016);
    expect(order).toEqual(['a']);
    c.advance(0.016);
    expect(order).toEqual(['a', 'after-reset']);
  });

  test('driving a GameLoop: the first positive advance after start or resume only seeds', () => {
    const c = createFakeClock();
    const loop = new GameLoop();
    loop.tick = c.requestFrame;
    loop.cancelTick = c.cancelFrame;
    const dts: number[] = [];
    loop.onUpdate.add((dt) => dts.push(dt));
    loop.start();

    c.advance(0);
    c.advance(1 / 60);
    expect(dts.length).toBe(0);
    c.advance(1 / 60);
    expect(dts.length).toBe(1);
    expect(dts[0]).toBeCloseTo(1 / 60);

    loop.pause();
    loop.resume();
    c.advance(1 / 60);
    expect(dts.length).toBe(1);
    c.advance(1 / 60);
    expect(dts.length).toBe(2);
    loop.stop();
  });

  test('advance backwards throws', () => {
    const c = createFakeClock();
    expect(() => c.advance(-1)).toThrow('[@flare-engine/testing] cannot advance backwards');
  });

  test('reset clears time and callbacks', () => {
    const c = createFakeClock();
    c.advance(1);
    let fired = false;
    c.requestFrame(() => {
      fired = true;
    });
    c.reset();
    expect(c.now).toBe(0);
    c.advance(1);
    expect(fired).toBe(false);
  });
});
