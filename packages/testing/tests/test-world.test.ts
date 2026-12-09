import { describe, expect, test } from 'bun:test';
import { GameLoop } from '@flare-engine/core';
import { defineComponent, World } from '@flare-engine/ecs';
import { createTestWorld } from '../src/test-world.js';

describe('createTestWorld', () => {
  test('returns a wired World + GameLoop + FakeClock', () => {
    const t = createTestWorld();
    expect(t.world).toBeInstanceOf(World);
    expect(t.loop).toBeInstanceOf(GameLoop);
    expect(t.clock.now).toBe(0);
    expect(t.loop.tick).toBe(t.clock.requestFrame);
    expect(t.loop.cancelTick).toBe(t.clock.cancelFrame);
  });

  test('the fake clock drives a started loop: the first advance seeds, the second runs a frame', () => {
    const t = createTestWorld();
    const dts: number[] = [];
    t.loop.onUpdate.add((dt) => dts.push(dt));

    t.loop.start();
    // The loop has no previous timestamp yet, so this frame only records one.
    t.clock.advance(1 / 60);
    expect(dts).toEqual([]);

    t.clock.advance(1 / 60);
    expect(dts.length).toBe(1);
    expect(dts[0]).toBeCloseTo(1 / 60, 10);

    t.clock.advance(1 / 30);
    expect(dts.length).toBe(2);
    expect(dts[1]).toBeCloseTo(1 / 30, 10);

    t.loop.stop();
    t.clock.advance(1 / 60);
    t.clock.advance(1 / 60);
    expect(dts.length).toBe(2);
  });

  test('step drives onUpdate deterministically', () => {
    const t = createTestWorld();
    const dts: number[] = [];
    t.loop.onUpdate.add((dt) => dts.push(dt));
    t.step(1 / 60);
    t.step(1 / 60);
    expect(dts.length).toBe(2);
    expect(dts[0]).toBeCloseTo(1 / 60);
  });

  test('stepFrames runs N frames of equal dt', () => {
    const t = createTestWorld();
    let frames = 0;
    t.loop.onUpdate.add(() => {
      frames++;
    });
    t.stepFrames(5);
    expect(frames).toBe(5);
  });

  test('ECS systems see expected dt', () => {
    const Tag = defineComponent<{ n: number }>('test:Tag', () => ({ n: 0 }));
    const t = createTestWorld();
    const id = t.world.spawn();
    t.world.add(id, Tag, { n: 0 });
    t.loop.onUpdate.add((dt) => {
      const tag = t.world.get(id, Tag);
      if (tag) tag.n += dt;
    });
    t.stepFrames(3, 0.1);
    expect(t.world.get(id, Tag)?.n).toBeCloseTo(0.3);
  });

  test('forwards fixedDt and maxDt to the loop', () => {
    const t = createTestWorld({ fixedDt: 1 / 30, maxDt: 0.1 });
    expect(t.loop.clock.fixedDt).toBeCloseTo(1 / 30);
    // A 1 s frame is capped to maxDt before the clock sees it.
    t.step(1);
    expect(t.loop.clock.rawDt).toBe(0.1);
  });
});
