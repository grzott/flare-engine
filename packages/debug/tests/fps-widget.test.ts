import { describe, expect, test } from 'bun:test';
import { createFpsWidget } from '../src/fps-widget.js';
import { createStatsTracker } from '../src/stats.js';

describe('FpsWidget', () => {
  test('update formats compact one-line summary from stats', () => {
    const widget = createFpsWidget();
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 1 / 60, 1 / 60, 123);
    tracker.setEntityCount(42);
    tracker.setDrawCalls(8);
    widget.update(tracker.stats);
    expect(widget.line).toBe('60 FPS | 16.7ms | e:42 d:8');
  });

  test('rounds fps and rounds dt to configurable precision', () => {
    const widget = createFpsWidget({ msPrecision: 2 });
    const tracker = createStatsTracker();
    // 59.6 separates round (60) from floor / truncation (59).
    tracker.updateFromClock(59.6, 0.01678, 0.01678, 1);
    widget.update(tracker.stats);
    expect(widget.line).toBe('60 FPS | 16.78ms | e:0 d:0');
    expect(widget.lines).toEqual(['FPS: 60', 'dt: 16.78ms', 'frame: 1', 'entities: 0', 'draws: 0']);
  });

  test('rounds fps down below the half', () => {
    const widget = createFpsWidget();
    const tracker = createStatsTracker();
    // 59.4 separates round (59) from ceil (60); 0.0166 s is 16.6 ms at the default precision.
    tracker.updateFromClock(59.4, 0.0166, 0.0166, 1);
    widget.update(tracker.stats);
    expect(widget.line).toBe('59 FPS | 16.6ms | e:0 d:0');
  });

  test('optional flags suppress entity / draw call segments', () => {
    const widget = createFpsWidget({ showEntities: false, showDrawCalls: false });
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 1 / 60, 1 / 60, 1);
    tracker.setEntityCount(999);
    tracker.setDrawCalls(999);
    widget.update(tracker.stats);
    expect(widget.line).toBe('60 FPS | 16.7ms');
  });

  test('showDrawCalls: false alone keeps the entity segment', () => {
    const widget = createFpsWidget({ showDrawCalls: false });
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 1 / 60, 1 / 60, 1);
    tracker.setEntityCount(42);
    tracker.setDrawCalls(8);
    widget.update(tracker.stats);
    expect(widget.line).toBe('60 FPS | 16.7ms | e:42');
  });

  test('showEntities: false alone appends the draw segment with no " | " separator', () => {
    const widget = createFpsWidget({ showEntities: false });
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 1 / 60, 1 / 60, 1);
    tracker.setEntityCount(42);
    tracker.setDrawCalls(8);
    widget.update(tracker.stats);
    // Pins what the source emits today; the draw segment only carries a space of its own.
    expect(widget.line).toBe('60 FPS | 16.7ms d:8');
  });

  test('multi-line breakdown exposes every stat', () => {
    const widget = createFpsWidget();
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 1 / 60, 1 / 60, 7);
    tracker.setEntityCount(3);
    tracker.setDrawCalls(2);
    widget.update(tracker.stats);
    expect(widget.lines).toEqual(['FPS: 60', 'dt: 16.7ms', 'frame: 7', 'entities: 3', 'draws: 2']);
  });

  test('lines array identity is stable across updates', () => {
    const widget = createFpsWidget();
    const first = widget.lines;
    const tracker = createStatsTracker();
    tracker.updateFromClock(60, 1 / 60, 1 / 60, 1);
    widget.update(tracker.stats);
    widget.update(tracker.stats);
    expect(widget.lines).toBe(first);
  });
});
