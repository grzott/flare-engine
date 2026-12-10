import { act } from 'react';
import type { SnapshotPreset } from '../../src/core/presets';
import type { FxRun, FxRuntime, FxTarget } from '../../src/runtime/contracts';
import { createFakeTarget, type FakeTarget } from './fakes';

/** Lets the promises a run waits on settle, and flushes the renders they cause. */
export const settle = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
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
