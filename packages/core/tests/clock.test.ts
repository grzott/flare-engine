import { describe, expect, it } from 'bun:test';
import { Clock } from '../src/clock.js';

describe('Clock.update', () => {
  it('sets dt with timescale', () => {
    const clock = new Clock();
    clock.timescale = 0.5;
    clock.update(1 / 60);
    expect(clock.rawDt).toBeCloseTo(1 / 60);
    expect(clock.dt).toBeCloseTo(1 / 120);
  });

  it('accumulates elapsed time', () => {
    const clock = new Clock();
    clock.update(0.016);
    clock.update(0.016);
    clock.update(0.016);
    expect(clock.elapsed).toBeCloseTo(0.048);
  });

  it('increments frame counter', () => {
    const clock = new Clock();
    clock.update(0.016);
    clock.update(0.016);
    expect(clock.frame).toBe(2);
  });

  it('computes fps', () => {
    const clock = new Clock();
    // First frame initializes fps from instant value
    clock.update(1 / 60);
    expect(clock.fps).toBeCloseTo(60, 0);
    // Subsequent frames smooth
    clock.update(1 / 60);
    expect(clock.fps).toBeCloseTo(60, 0);
    // A slower frame moves the average a tenth of the way: 60 * 0.9 + 30 * 0.1
    clock.update(1 / 30);
    expect(clock.fps).toBeCloseTo(57, 6);
  });

  it('fps handles zero dt gracefully', () => {
    const clock = new Clock();
    clock.update(0);
    expect(clock.fps).toBe(0);
  });

  it('timescale 0 stops elapsed', () => {
    const clock = new Clock();
    clock.timescale = 0;
    clock.update(0.016);
    expect(clock.dt).toBe(0);
    expect(clock.elapsed).toBe(0);
  });
});

describe('Clock.schedule', () => {
  it('fires after delay', () => {
    const clock = new Clock();
    let fired = false;
    clock.schedule(0.1, () => {
      fired = true;
    });
    clock.update(0.05);
    expect(fired).toBe(false);
    clock.update(0.06);
    expect(fired).toBe(true);
  });

  it('fires only once', () => {
    const clock = new Clock();
    let count = 0;
    clock.schedule(0.05, () => {
      count++;
    });
    clock.update(0.1);
    clock.update(0.1);
    expect(count).toBe(1);
  });

  it('can be cancelled', () => {
    const clock = new Clock();
    let fired = false;
    const cancel = clock.schedule(0.05, () => {
      fired = true;
    });
    cancel();
    clock.update(0.1);
    expect(fired).toBe(false);
  });

  it('respects timescale', () => {
    const clock = new Clock();
    clock.timescale = 2;
    let fired = false;
    clock.schedule(0.1, () => {
      fired = true;
    });
    // rawDt=0.04 → scaled dt=0.08 (not enough)
    clock.update(0.04);
    expect(fired).toBe(false);
    // rawDt=0.02 → scaled dt=0.04, total=0.12 (enough)
    clock.update(0.02);
    expect(fired).toBe(true);
  });
});

describe('Clock.repeat', () => {
  it('fires repeatedly', () => {
    const clock = new Clock();
    let count = 0;
    clock.repeat(0.1, () => {
      count++;
    });
    clock.update(0.15);
    expect(count).toBe(1);
    clock.update(0.1);
    expect(count).toBe(2);
  });

  it('can be cancelled', () => {
    const clock = new Clock();
    let count = 0;
    const cancel = clock.repeat(0.1, () => {
      count++;
    });
    clock.update(0.15);
    expect(count).toBe(1);
    cancel();
    clock.update(0.15);
    expect(count).toBe(1);
  });

  it('fires at most once per update, paying a multi-interval dt back one fire per later update', () => {
    const clock = new Clock();
    let count = 0;
    // Binary fractions, so the remaining-time arithmetic below is exact.
    clock.repeat(0.25, () => {
      count++;
    });
    // Four intervals elapse in one update: one fire, three still owed.
    clock.update(1);
    expect(count).toBe(1);
    // The debt is carried, so each later update fires once even with no time passing.
    clock.update(0);
    expect(count).toBe(2);
    clock.update(0);
    expect(count).toBe(3);
    clock.update(0);
    expect(count).toBe(4);
    // Debt paid: the next fire needs a full interval again.
    clock.update(0);
    expect(count).toBe(4);
    clock.update(0.25);
    expect(count).toBe(5);
  });

  it('repeat(0) fires once on the next update and never again, like a one-shot', () => {
    const clock = new Clock();
    let count = 0;
    clock.repeat(0, () => {
      count++;
    });
    expect(count).toBe(0);
    clock.update(0.1);
    expect(count).toBe(1);
    clock.update(0.1);
    clock.update(0.1);
    expect(count).toBe(1);
  });
});

describe('Clock.reset', () => {
  it('resets all state', () => {
    const clock = new Clock();
    clock.update(0.016);
    clock.update(0.016);
    clock.timescale = 2;
    clock.reset();
    expect(clock.dt).toBe(0);
    expect(clock.rawDt).toBe(0);
    expect(clock.elapsed).toBe(0);
    expect(clock.fps).toBe(0);
    expect(clock.frame).toBe(0);
    expect(clock.timescale).toBe(1);
  });

  it('clears scheduled callbacks', () => {
    const clock = new Clock();
    let fired = false;
    clock.schedule(0.05, () => {
      fired = true;
    });
    clock.reset();
    clock.update(0.1);
    expect(fired).toBe(false);
  });
});

describe('Clock re-entrancy', () => {
  it('schedule added inside a callback does not fire in the same tick', () => {
    const clock = new Clock();
    let secondFired = false;
    clock.schedule(0.01, () => {
      clock.schedule(0.01, () => {
        secondFired = true;
      });
    });
    clock.update(0.1);
    expect(secondFired).toBe(false);
    clock.update(0.1);
    expect(secondFired).toBe(true);
  });

  it('cancelling another schedule inside a callback does not double-fire the current one', () => {
    const clock = new Clock();
    let aCount = 0;
    let bCount = 0;
    // A and B both fire in the same tick. B's callback cancels A.
    // With backward iteration, B (higher index) fires first.
    const cancelA = clock.schedule(0.01, () => {
      aCount++;
    });
    clock.schedule(0.01, () => {
      bCount++;
      cancelA();
    });
    clock.update(0.1);
    // B fired once; A was cancelled by B before A could fire (B has higher index, fires first).
    expect(bCount).toBe(1);
    expect(aCount).toBe(0);
    // Neither fires again next tick.
    clock.update(0.1);
    expect(bCount).toBe(1);
    expect(aCount).toBe(0);
  });

  it('a repeat that cancels an earlier schedule ticks once in that update', () => {
    const clock = new Clock();
    let aCount = 0;
    let bCount = 0;
    // Every value is a binary fraction, so the arithmetic below is exact.
    const cancelA = clock.schedule(0.25, () => {
      aCount++;
    });
    clock.repeat(0.5, () => {
      bCount++;
      cancelA();
    });
    // Cancelling A moves the repeat from index 1 to index 0, the slot the loop visits next.
    clock.update(0.75);
    expect(bCount).toBe(1);
    expect(aCount).toBe(0);
    // One dt consumed: 0.5 - 0.75 + 0.5 leaves 0.25. A second decrement would leave 0.
    clock.update(0.125);
    expect(bCount).toBe(1);
    clock.update(0.125);
    expect(bCount).toBe(2);
    expect(aCount).toBe(0);
  });

  it('a one-shot that cancels an earlier schedule does not re-tick a later repeat', () => {
    const clock = new Clock();
    let aCount = 0;
    let repeatCount = 0;
    const cancelA = clock.schedule(0.25, () => {
      aCount++;
    });
    clock.schedule(0.25, () => {
      cancelA();
    });
    clock.repeat(1, () => {
      repeatCount++;
    });
    // The repeat is visited first (0.5 left). The one-shot then removes A and itself,
    // which moves the repeat from index 2 to index 0.
    clock.update(0.5);
    expect(repeatCount).toBe(0);
    expect(aCount).toBe(0);
    clock.update(0.5);
    expect(repeatCount).toBe(1);
  });
});

describe('a timer armed from a callback that also cancels another', () => {
  it.each([
    ['schedule', false],
    ['repeat', true],
  ])('%s starts counting on the next update', (_label, repeating) => {
    const clock = new Clock();
    let fired = 0;
    const arm = (): void => {
      const count = (): void => {
        fired++;
      };
      if (repeating) clock.repeat(0.25, count);
      else clock.schedule(0.25, count);
    };
    const cancelA = clock.schedule(5, () => {});
    // The firing one-shot is last, so cancelling A moves the new timer into a slot the walk
    // has yet to visit.
    clock.schedule(0.125, () => {
      cancelA();
      arm();
    });
    clock.update(0.5);
    expect(fired).toBe(0);
    clock.update(0.125);
    expect(fired).toBe(0);
    clock.update(0.125);
    expect(fired).toBe(1);
  });

  it('a timer armed between updates still fires on time', () => {
    const clock = new Clock();
    let fired = 0;
    clock.update(0.5);
    clock.schedule(0.25, () => {
      fired++;
    });
    clock.update(0.25);
    expect(fired).toBe(1);
  });
});

describe('a scheduled callback that throws', () => {
  it('a one-shot is removed, and the timers below it fire on the next update', () => {
    const clock = new Clock();
    let lowerFired = 0;
    let calls = 0;
    clock.schedule(0.25, () => {
      lowerFired++;
    });
    clock.schedule(0.25, () => {
      calls++;
      throw new Error('boom');
    });
    expect(() => clock.update(0.25)).toThrow('boom');
    expect(() => clock.update(0.25)).not.toThrow();
    expect(() => clock.update(0.25)).not.toThrow();
    expect(calls).toBe(1);
    expect(lowerFired).toBe(1);
  });

  it('a repeat keeps its interval', () => {
    const clock = new Clock();
    let calls = 0;
    clock.repeat(1, () => {
      calls++;
      if (calls === 1) throw new Error('boom');
    });
    expect(() => clock.update(1)).toThrow('boom');
    clock.update(0.5);
    expect(calls).toBe(1);
    clock.update(0.5);
    expect(calls).toBe(2);
  });
});
