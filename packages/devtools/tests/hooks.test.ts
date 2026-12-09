import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { GameLoop } from '@flare-engine/core';
import { World } from '@flare-engine/ecs';
import * as RealReact from 'react';
import type { DevtoolsContextValue } from '../src/context.js';
import { createSnapshotRingBuffer } from '../src/ring-buffer.js';
import { TimeScrubber } from '../src/time-scrubber.js';

// Each hook reads only a few fields off the context, so a minimal fake suffices.
// Mock ONLY react.useContext (createContext stays real via the spread) to feed it
// in — no React renderer needed. Self-contained: the package's test script runs
// every file in its own process, so this cannot pollute the others.
type MinimalCtx = Partial<
  Pick<DevtoolsContextValue, 'world' | 'selectedEntity' | 'select' | 'scrubber'>
>;
let currentCtx: MinimalCtx | null = null;
mock.module('react', () => ({ ...RealReact, useContext: () => currentCtx }));

const { useDevtools, useEntityInspector, useTimeScrub } = await import('../src/hooks.js');

beforeEach(() => {
  currentCtx = null;
});

describe('useDevtools', () => {
  test('throws the documented error when no provider is mounted', () => {
    expect(() => useDevtools()).toThrow('useDevtools must be used inside a <DevtoolsProvider>');
    expect(() => useEntityInspector()).toThrow(
      'useDevtools must be used inside a <DevtoolsProvider>',
    );
    expect(() => useTimeScrub()).toThrow('useDevtools must be used inside a <DevtoolsProvider>');
  });

  test('returns the mounted context value itself', () => {
    const ctx: MinimalCtx = { world: new World(), selectedEntity: null, select: () => {} };
    currentCtx = ctx;
    expect(useDevtools() as MinimalCtx).toBe(ctx);
  });
});

describe('useEntityInspector', () => {
  test('lists live entities from the world (no id-range scan)', () => {
    const world = new World();
    const e1 = world.spawn();
    const e2 = world.spawn();
    const e3 = world.spawn();
    world.destroy(e2);
    currentCtx = { world, selectedEntity: null, select: () => {} };

    const view = useEntityInspector();
    expect([...view.entities].sort((a, b) => a - b)).toEqual([e1, e3]);
  });

  test('exposes the current selection and select callback', () => {
    const world = new World();
    world.spawn();
    const selectCalls: (number | null)[] = [];
    currentCtx = { world, selectedEntity: 7, select: (e) => selectCalls.push(e) };

    const view = useEntityInspector();
    expect(view.selected).toBe(7);
    view.select(null);
    expect(selectCalls).toEqual([null]);
  });
});

describe('useTimeScrub', () => {
  // A real TimeScrubber over a real ring buffer; only the loop is a stub, since
  // the scrubber touches nothing but `loop.clock.timescale`.
  function mountScrubber(captures: number) {
    const loop = { clock: { timescale: 1 } };
    let frame = 0;
    const buffer = createSnapshotRingBuffer<unknown>(8, () => ({ frame: ++frame }));
    const restored: unknown[] = [];
    const scrubber = new TimeScrubber<unknown>({
      loop: loop as unknown as GameLoop,
      buffer,
      restore: (s) => restored.push(s),
    });
    for (let i = 0; i < captures; i++) buffer.capture();
    currentCtx = { scrubber };
    return { loop, scrubber, restored };
  }

  test('reads paused / scrubbing / available off the scrubber', () => {
    mountScrubber(3);
    const view = useTimeScrub();
    expect(view.paused).toBe(false);
    expect(view.scrubbing).toBe(false);
    expect(view.available).toBe(3);
  });

  test('pause stops the loop and resume restores the pre-pause speed', () => {
    const { loop, scrubber } = mountScrubber(1);
    loop.clock.timescale = 0.5;

    useTimeScrub().pause();
    expect(loop.clock.timescale).toBe(0);
    expect(scrubber.consumeStep()).toBe(false);
    expect(useTimeScrub().paused).toBe(true);

    useTimeScrub().resume();
    expect(loop.clock.timescale).toBe(0.5);
    expect(useTimeScrub().paused).toBe(false);
  });

  test('step requests exactly one step and leaves the loop running', () => {
    const { loop, scrubber, restored } = mountScrubber(3);

    useTimeScrub().step();
    expect(scrubber.consumeStep()).toBe(true);
    expect(scrubber.consumeStep()).toBe(false);
    expect(loop.clock.timescale).toBe(1);
    expect(restored).toEqual([]);
  });

  test('rewind restores the snapshot framesAgo captures back and pauses', () => {
    const { loop, scrubber, restored } = mountScrubber(3);

    // Captures are frames 1, 2, 3; one back from the latest is frame 2.
    useTimeScrub().rewind(1);
    expect(restored).toEqual([{ frame: 2 }]);
    expect(scrubber.scrubOffset).toBe(1);
    expect(loop.clock.timescale).toBe(0);
    expect(scrubber.consumeStep()).toBe(false);

    const view = useTimeScrub();
    expect(view.paused).toBe(true);
    expect(view.scrubbing).toBe(true);

    view.resume();
    expect(loop.clock.timescale).toBe(1);
    expect(useTimeScrub().scrubbing).toBe(false);
  });
});
