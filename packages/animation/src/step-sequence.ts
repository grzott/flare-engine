export interface StepSequenceStep {
  readonly duration: number;
}

export interface StepSequence {
  readonly steps: readonly StepSequenceStep[];
  current: number;
  elapsed: number;
}

export function createStepSequence(steps: readonly StepSequenceStep[]): StepSequence {
  if (steps.length === 0) throw new Error('createStepSequence: steps must not be empty');
  for (let i = 0; i < steps.length; i++) {
    if (!((steps[i]?.duration ?? 0) > 0))
      throw new Error('createStepSequence: each step duration must be > 0');
  }
  return { steps, current: 0, elapsed: 0 };
}

/**
 * Advance by `dt` seconds and return the current step index.
 * A `dt` that is not finite is ignored.
 */
export function tickStepSequence(seq: StepSequence, dt: number): number {
  // Infinity would never drain below a step's duration, and NaN would stay in elapsed for good.
  if (!Number.isFinite(dt)) return seq.current;
  seq.elapsed += dt;
  while (seq.elapsed >= (seq.steps[seq.current]?.duration ?? 0)) {
    seq.elapsed -= seq.steps[seq.current]!.duration;
    seq.current = (seq.current + 1) % seq.steps.length;
  }
  return seq.current;
}

export function resetStepSequence(seq: StepSequence): void {
  seq.current = 0;
  seq.elapsed = 0;
}
