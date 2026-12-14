import { act } from 'react';
import type { SnapshotPreset } from '../../src/core/presets';
import type { FxRun, FxRuntime, FxTarget } from '../../src/runtime/contracts';
import { flushFrames } from './dom';
import { createFakeTarget, type FakeTarget } from './fakes';

/**
 * Microtask turns `settle` waits. A native run awaits `measure()`, then `capture()`, then lands
 * (`capture` in `src/fx/native/host.tsx`), and a target's own capture may chain a few promises
 * more. Eight covers that chain with room to spare, and still runs under a fake clock.
 */
const SETTLE_TICKS = 8;

/** Lets the promises a run waits on settle, and flushes the renders they cause. */
export const settle = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < SETTLE_TICKS; i++) await Promise.resolve();
  });
};

/**
 * Lets every promise already pending resolve, however long its chain, and flushes the renders
 * they cause. It waits for a task, which a fake clock never runs: use `settle` under one.
 */
export const settleAll = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

/**
 * Runs `n` animation frames of the queue `installDom` puts in place, and after each lets the
 * promises it resolved settle. A native run whose capture failed asks again a frame later.
 */
export const settleFrames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await flushFrames(1);
    await settle();
  }
};

export interface Started {
  target: FakeTarget;
  run: FxRun;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/** Starts a run of `preset` on a new fake target, recording what the run reports. */
export const start = (
  fx: FxRuntime,
  preset: SnapshotPreset,
  o: { deferCapture?: boolean; target?: FxTarget & FakeTarget; direction?: 1 | -1 } = {},
): Started => {
  const target = o.target ?? createFakeTarget({ deferCapture: o.deferCapture });
  const events: string[] = [];
  const run = fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: null,
    onHandoff: () => events.push('handoff'),
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  return { target, run, events };
};
