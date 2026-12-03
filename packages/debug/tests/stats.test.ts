import { describe, expect, test } from 'bun:test';
import { createStatsTracker } from '../src/stats.js';

describe('createStatsTracker', () => {
  test('starts with zero stats', () => {
    const tracker = createStatsTracker();
    expect(tracker.stats).toEqual({
      fps: 0,
      rawDt: 0,
      dt: 0,
      frame: 0,
      entityCount: 0,
      drawCalls: 0,
    });
  });

  test('each setter writes only its own fields', () => {
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 0.02, 0.01, 42);
    expect(tracker.stats).toEqual({
      fps: 60,
      rawDt: 0.02,
      dt: 0.01,
      frame: 42,
      entityCount: 0,
      drawCalls: 0,
    });
    tracker.setEntityCount(150);
    tracker.setDrawCalls(8);
    expect(tracker.stats).toEqual({
      fps: 60,
      rawDt: 0.02,
      dt: 0.01,
      frame: 42,
      entityCount: 150,
      drawCalls: 8,
    });
  });

  test('reset clears every field', () => {
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 0.016, 0.016, 100);
    tracker.setEntityCount(50);
    tracker.setDrawCalls(4);
    tracker.reset();
    expect(tracker.stats).toEqual({
      fps: 0,
      rawDt: 0,
      dt: 0,
      frame: 0,
      entityCount: 0,
      drawCalls: 0,
    });
  });

  test('updates the same stats object in place', () => {
    const tracker = createStatsTracker();
    const snapshot = tracker.stats;
    tracker.updateFromClock(30, 0.033, 0.033, 1);
    tracker.setEntityCount(3);
    tracker.setDrawCalls(2);
    tracker.reset();
    expect(tracker.stats).toBe(snapshot);
  });

  test('two trackers do not share stats', () => {
    const a = createStatsTracker();
    const b = createStatsTracker();
    a.updateFromClock(60, 0.016, 0.016, 7);
    a.setEntityCount(9);
    expect(b.stats.fps).toBe(0);
    expect(b.stats.frame).toBe(0);
    expect(b.stats.entityCount).toBe(0);
    expect(a.stats).not.toBe(b.stats);
  });

  test('exposes stats and the four methods, and nothing else', () => {
    const handle = createStatsTracker();
    const methods = ['updateFromClock', 'setEntityCount', 'setDrawCalls', 'reset'] as const;
    for (const name of methods) expect(typeof handle[name]).toBe('function');
    expect(Object.keys(handle).sort()).toEqual([...methods, 'stats'].sort());
    expect(Object.keys(handle.stats).sort()).toEqual(
      ['fps', 'rawDt', 'dt', 'frame', 'entityCount', 'drawCalls'].sort(),
    );
  });
});
