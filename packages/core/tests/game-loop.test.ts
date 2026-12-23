import { describe, expect, it } from 'bun:test';
import { GameLoop } from '../src/game-loop.js';
import { captureFrameRequests, createStubbedLoop } from './support/stub-loop.js';

describe('GameLoop.step', () => {
  it('fires onUpdate with scaled dt', () => {
    const loop = new GameLoop();
    const dts: number[] = [];
    loop.onUpdate.add((dt) => {
      dts.push(dt);
    });
    loop.step(1 / 60);
    expect(dts.length).toBe(1);
    expect(dts[0]).toBeCloseTo(1 / 60);
  });

  it('fires onLateUpdate after onUpdate', () => {
    const loop = new GameLoop();
    const order: string[] = [];
    loop.onUpdate.add(() => {
      order.push('update');
    });
    loop.onLateUpdate.add(() => {
      order.push('late');
    });
    loop.step(1 / 60);
    expect(order).toEqual(['update', 'late']);
  });

  it('fires onPreRender and onPostRender', () => {
    const loop = new GameLoop();
    const order: string[] = [];
    loop.onUpdate.add(() => {
      order.push('update');
    });
    loop.onPreRender.add(() => {
      order.push('pre');
    });
    loop.onPostRender.add(() => {
      order.push('post');
    });
    loop.step(1 / 60);
    expect(order).toEqual(['update', 'pre', 'post']);
  });

  it('fires fixed updates at fixed rate', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60 });
    let fixedCount = 0;
    loop.onFixedUpdate.add(() => {
      fixedCount++;
    });
    // Step with 2.5 fixed steps worth of time
    loop.step(2.5 / 60);
    expect(fixedCount).toBe(2);
  });

  it('accumulates remainder for next fixed update', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60 });
    let fixedCount = 0;
    loop.onFixedUpdate.add(() => {
      fixedCount++;
    });
    loop.step(0.5 / 60); // Not enough for one fixed step
    expect(fixedCount).toBe(0);
    loop.step(0.6 / 60); // Now total > 1 fixedDt
    expect(fixedCount).toBe(1);
  });

  it('caps dt to prevent spiral of death', () => {
    const loop = new GameLoop({ maxDt: 0.1 });
    loop.step(1.0); // Huge dt
    expect(loop.clock.rawDt).toBeCloseTo(0.1);
  });

  it('does nothing when paused', () => {
    const loop = createStubbedLoop();
    let called = false;
    loop.onUpdate.add(() => {
      called = true;
    });
    loop.start();
    loop.pause();
    loop.step(1 / 60);
    expect(called).toBe(false);
    loop.stop();
  });

  it('respects timescale', () => {
    const loop = new GameLoop();
    loop.clock.timescale = 0.5;
    const dts: number[] = [];
    loop.onUpdate.add((dt) => {
      dts.push(dt);
    });
    loop.step(1 / 60);
    expect(dts[0]).toBeCloseTo(1 / 120);
  });

  it('fixed update receives fixedDt not variable dt', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60 });
    const fixedDts: number[] = [];
    loop.onFixedUpdate.add((dt) => {
      fixedDts.push(dt);
    });
    loop.step(2 / 60);
    expect(fixedDts.length).toBe(2);
    expect(fixedDts[0]).toBeCloseTo(1 / 60);
    expect(fixedDts[1]).toBeCloseTo(1 / 60);
  });
});

describe('GameLoop.start/stop', () => {
  it('sets isRunning', () => {
    const loop = createStubbedLoop();
    expect(loop.isRunning).toBe(false);
    loop.start();
    expect(loop.isRunning).toBe(true);
    loop.stop();
    expect(loop.isRunning).toBe(false);
  });

  it('start is idempotent', () => {
    const loop = createStubbedLoop();
    let requested = 0;
    loop.tick = () => ++requested;
    loop.start();
    loop.start();
    // A second frame request would start a second frame chain.
    expect(requested).toBe(1);
    loop.stop();
  });
});

describe('GameLoop.pause/resume', () => {
  it('sets isPaused', () => {
    const loop = createStubbedLoop();
    loop.start();
    expect(loop.isPaused).toBe(false);
    loop.pause();
    expect(loop.isPaused).toBe(true);
    loop.resume();
    expect(loop.isPaused).toBe(false);
    loop.stop();
  });

  it('pause before start is no-op', () => {
    const loop = new GameLoop();
    loop.pause();
    expect(loop.isPaused).toBe(false);
  });

  it('resume before pause is no-op', () => {
    const loop = new GameLoop();
    const callbacks = captureFrameRequests(loop);
    const dts: number[] = [];
    loop.onUpdate.add((dt) => {
      dts.push(dt);
    });

    loop.start();
    callbacks[0]!(1000); // seeds lastTime
    callbacks[1]!(1016);
    loop.resume(); // Not paused: must not reset lastTime
    callbacks[2]!(1032);

    // A reset would turn the frame after resume() into a seed frame with no update.
    expect(dts.length).toBe(2);
    expect(dts[1]).toBeCloseTo(0.016, 10);
    expect(loop.isPaused).toBe(false);
    loop.stop();
  });
});

describe('GameLoop with custom tick', () => {
  it('drives frames via custom tick', () => {
    const loop = new GameLoop();
    const callbacks = captureFrameRequests(loop);

    const dts: number[] = [];
    loop.onUpdate.add((dt) => {
      dts.push(dt);
    });

    loop.start();
    // First callback sets lastTime
    callbacks[0]!(1000);
    // Second callback produces a frame
    callbacks[1]!(1016.67);

    expect(dts.length).toBe(1);
    expect(dts[0]).toBeCloseTo(0.01667, 3);
    loop.stop();
  });
});

describe('GameLoop frame chain', () => {
  // Models rAF: a display frame runs every callback that was pending when it began,
  // and a cancelled callback never runs.
  const createDriver = (loop: GameLoop) => {
    const pending = new Map<number, (time: number) => void>();
    let nextId = 1;
    let time = 1000;
    loop.tick = (cb) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    };
    loop.cancelTick = (id) => {
      pending.delete(id);
    };
    return {
      pendingCount: () => pending.size,
      frame: () => {
        time += 16;
        for (const [id, cb] of [...pending]) {
          if (!pending.delete(id)) continue;
          cb(time);
        }
      },
      // Time passes with no frame delivered, as when the host stops calling back.
      skip: (ms: number) => {
        time += ms;
      },
    };
  };

  it('keeps rescheduling while paused, without firing updates', () => {
    const loop = new GameLoop();
    const driver = createDriver(loop);
    let updates = 0;
    loop.onUpdate.add(() => {
      updates++;
    });

    loop.start();
    driver.frame(); // seeds lastTime
    driver.frame();
    expect(updates).toBe(1);

    loop.pause();
    for (let i = 0; i < 3; i++) {
      driver.frame();
      expect(driver.pendingCount()).toBe(1);
    }
    expect(updates).toBe(1);
    loop.stop();
  });

  it('first update after resume() does not see the time spent paused', () => {
    const loop = new GameLoop();
    const driver = createDriver(loop);
    const dts: number[] = [];
    loop.onUpdate.add((dt) => {
      dts.push(dt);
    });

    loop.start();
    driver.frame(); // seeds lastTime
    driver.frame();
    driver.frame();
    expect(dts.length).toBe(2);

    loop.pause();
    driver.skip(10_000);
    loop.resume();
    driver.frame(); // seeds lastTime again after the resume
    expect(dts.length).toBe(2);
    driver.frame();

    // One 16 ms driver frame, not the 10 s gap capped to maxDt (0.25).
    expect(dts.length).toBe(3);
    expect(dts[2]).toBeCloseTo(0.016, 10);
    loop.stop();
  });

  it('keeps one frame chain after stop() + start() inside a handler', () => {
    const loop = new GameLoop();
    const driver = createDriver(loop);
    let updates = 0;
    let restarted = false;
    loop.onUpdate.add(() => {
      updates++;
      if (restarted) return;
      restarted = true;
      loop.stop();
      loop.start();
    });

    loop.start();
    driver.frame(); // seeds lastTime
    driver.frame(); // first update restarts the loop
    expect(updates).toBe(1);
    expect(driver.pendingCount()).toBe(1);

    driver.frame(); // seeds lastTime again after the restart
    expect(updates).toBe(1);

    for (let i = 0; i < 5; i++) {
      expect(driver.pendingCount()).toBe(1);
      const before = updates;
      driver.frame();
      expect(updates - before).toBe(1);
    }
    loop.stop();
    expect(driver.pendingCount()).toBe(0);
  });

  it('keeps one frame chain after stop() in a handler and start() before the next frame', () => {
    const loop = new GameLoop();
    const driver = createDriver(loop);
    let updates = 0;
    let stopOnUpdate = true;
    loop.onUpdate.add(() => {
      updates++;
      if (stopOnUpdate) loop.stop();
    });

    loop.start();
    driver.frame(); // seeds lastTime
    driver.frame(); // first update stops the loop
    expect(updates).toBe(1);
    expect(driver.pendingCount()).toBe(0);

    stopOnUpdate = false;
    loop.start();
    expect(driver.pendingCount()).toBe(1);

    driver.frame(); // seeds lastTime again after the restart
    expect(updates).toBe(1);

    for (let i = 0; i < 5; i++) {
      expect(driver.pendingCount()).toBe(1);
      const before = updates;
      driver.frame();
      expect(updates - before).toBe(1);
    }
    loop.stop();
    expect(driver.pendingCount()).toBe(0);
  });
});

describe('GameLoop.alpha', () => {
  it('returns 0 when no fixedDt configured (guard tested with nonzero residual)', () => {
    const loop = new GameLoop();
    // 0.5/60 leaves a nonzero accumulator; unguarded getter would return 0.5, guarded returns 0
    loop.step(0.5 / 60);
    expect(loop.alpha).toBe(0);
  });

  it('returns exact residual fraction after fixed steps drain', () => {
    const fixedDt = 1 / 60;
    const loop = new GameLoop({ fixedDt });
    // 2.5 fixed steps worth: 2 drain, 0.5 remains
    loop.step(2.5 / 60);
    expect(loop.alpha).toBeCloseTo(0.5, 10);
  });

  it('returns 0 after a full step with no remainder', () => {
    const fixedDt = 1 / 60;
    const loop = new GameLoop({ fixedDt });
    loop.step(2 / 60); // exactly 2 fixed steps, accumulator drains to 0
    expect(loop.alpha).toBeCloseTo(0, 10);
  });

  it('accumulates across steps', () => {
    const fixedDt = 1 / 60;
    const loop = new GameLoop({ fixedDt });
    loop.step(0.5 / 60); // 0.5 fixedDt in accumulator
    expect(loop.alpha).toBeCloseTo(0.5, 10);
    loop.step(0.5 / 60); // total 1.0 fixedDt — one step fires, accumulator → 0
    expect(loop.alpha).toBeCloseTo(0, 10);
  });

  it('is in [0, 1) during active fixed-step simulation', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60 });
    for (let i = 1; i <= 10; i++) {
      loop.step(i * 0.007); // varied dt
      expect(loop.alpha).toBeGreaterThanOrEqual(0);
      expect(loop.alpha).toBeLessThan(1);
    }
  });
});

describe('GameLoop input validation', () => {
  it('constructor throws if fixedDt is 0', () => {
    expect(() => new GameLoop({ fixedDt: 0 })).toThrow('GameLoop: fixedDt must be > 0');
  });

  it('constructor throws if fixedDt is negative', () => {
    expect(() => new GameLoop({ fixedDt: -1 })).toThrow('GameLoop: fixedDt must be > 0');
  });

  it('step() throws if clock.fixedDt is mutated to 0', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60 });
    loop.clock.fixedDt = 0;
    expect(() => loop.step(0.016)).toThrow('GameLoop: fixedDt must be > 0');
  });

  it('step() throws if clock.fixedDt is mutated to negative', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60 });
    loop.clock.fixedDt = -1;
    expect(() => loop.step(0.016)).toThrow('GameLoop: fixedDt must be > 0');
  });
});

describe('GameLoop frame callback reuse (#120)', () => {
  it('hands the same callback to tick on every frame', () => {
    const loop = new GameLoop();
    const seen: ((time: number) => void)[] = [];
    let queued: ((time: number) => void) | null = null;
    loop.tick = (cb) => {
      seen.push(cb);
      queued = cb;
      return seen.length;
    };
    loop.start();
    for (let i = 0; i < 9; i++) {
      const cb = queued as unknown as (time: number) => void;
      queued = null;
      cb(1000 + i * 16);
    }
    expect(seen.length).toBe(10);
    expect(new Set(seen).size).toBe(1);
  });

  it('reuses the callback across stop and start, and still runs one chain', () => {
    const loop = new GameLoop();
    const seen: ((time: number) => void)[] = [];
    const queue: ((time: number) => void)[] = [];
    loop.tick = (cb) => {
      seen.push(cb);
      queue.push(cb);
      return seen.length;
    };
    loop.cancelTick = () => {
      queue.length = 0;
    };
    let updates = 0;
    loop.onUpdate.add(() => {
      updates++;
    });
    loop.start();
    (queue.shift() as (time: number) => void)(1000);
    loop.stop();
    loop.start();
    (queue.shift() as (time: number) => void)(2000);
    (queue.shift() as (time: number) => void)(2016);
    expect(updates).toBe(1);
    expect(queue.length).toBe(1);
    expect(new Set(seen).size).toBe(1);
  });
});

describe('GameLoop after a handler throws', () => {
  it('is stopped once the frame chain has ended, and start() revives it', () => {
    const loop = new GameLoop();
    const callbacks = captureFrameRequests(loop);
    let updates = 0;
    loop.onUpdate.add(() => {
      updates++;
      if (updates === 1) throw new Error('boom');
    });
    loop.start();
    callbacks[0]!(1000);
    expect(() => callbacks[1]!(1016)).toThrow('boom');
    // No frame was requested after the throw.
    expect(callbacks.length).toBe(2);
    expect(loop.isRunning).toBe(false);

    loop.start();
    expect(callbacks.length).toBe(3);
    expect(loop.isRunning).toBe(true);
    callbacks[2]!(2000);
    callbacks[3]!(2016);
    expect(updates).toBe(2);
    loop.stop();
  });

  it('clears a pause made by the handler that threw', () => {
    const loop = new GameLoop();
    const callbacks = captureFrameRequests(loop);
    loop.onUpdate.add(() => {
      loop.pause();
      throw new Error('boom');
    });
    loop.start();
    callbacks[0]!(1000);
    expect(() => callbacks[1]!(1016)).toThrow('boom');
    expect(loop.isRunning).toBe(false);
    expect(loop.isPaused).toBe(false);
  });

  it('stays running when the handler restarted the loop before it threw', () => {
    const loop = new GameLoop();
    const callbacks = captureFrameRequests(loop);
    let updates = 0;
    loop.onUpdate.add(() => {
      updates++;
      if (updates > 1) return;
      loop.stop();
      loop.start();
      throw new Error('boom');
    });
    loop.start();
    callbacks[0]!(1000);
    expect(() => callbacks[1]!(1016)).toThrow('boom');
    // The restart requested the one frame that is pending.
    expect(callbacks.length).toBe(3);
    expect(loop.isRunning).toBe(true);
    callbacks[2]!(2000);
    callbacks[3]!(2016);
    expect(updates).toBe(2);
    expect(callbacks.length).toBe(5);
    loop.stop();
  });
});

describe('GameLoop.start when the frame request throws', () => {
  it('is not left running, so a later start() requests a frame', () => {
    const loop = new GameLoop();
    loop.tick = () => {
      throw new Error('no frames here');
    };
    expect(() => loop.start()).toThrow('no frames here');
    expect(loop.isRunning).toBe(false);

    const callbacks = captureFrameRequests(loop);
    loop.start();
    expect(loop.isRunning).toBe(true);
    expect(callbacks.length).toBe(1);
    loop.stop();
  });
});

describe('GameLoop.stop with a tick and no cancelTick', () => {
  const withCancelAnimationFrame = (stub: ((id: number) => void) | undefined, run: () => void) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
    if (stub === undefined) Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
    else {
      Object.defineProperty(globalThis, 'cancelAnimationFrame', {
        value: stub,
        configurable: true,
        writable: true,
      });
    }
    try {
      run();
    } finally {
      Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
      if (original !== undefined) {
        Object.defineProperty(globalThis, 'cancelAnimationFrame', original);
      }
    }
  };

  it('does not throw where cancelAnimationFrame does not exist', () => {
    withCancelAnimationFrame(undefined, () => {
      const loop = new GameLoop();
      loop.tick = () => 7;
      loop.start();
      expect(() => loop.stop()).not.toThrow();
      expect(loop.isRunning).toBe(false);
    });
  });

  it('does not hand the id of a custom tick to cancelAnimationFrame', () => {
    const cancelled: number[] = [];
    withCancelAnimationFrame(
      (id) => {
        cancelled.push(id);
      },
      () => {
        const loop = new GameLoop();
        loop.tick = () => 7;
        loop.start();
        loop.stop();
      },
    );
    expect(cancelled).toEqual([]);
  });

  it('ignores the frame it could not cancel when that frame arrives', () => {
    const loop = new GameLoop();
    const callbacks: ((time: number) => void)[] = [];
    loop.tick = (cb) => {
      callbacks.push(cb);
      return callbacks.length;
    };
    let updates = 0;
    loop.onUpdate.add(() => {
      updates++;
    });
    loop.start();
    callbacks[0]!(1000);
    loop.stop();
    callbacks[1]!(1016);
    expect(updates).toBe(0);
    expect(callbacks.length).toBe(2);
  });
});

describe('GameLoop.stop after tick was set or unset on a started loop', () => {
  type FrameCallback = (time: number) => void;

  /** Stands in for the two animation-frame globals while `run` executes. */
  const withAnimationFrames = (
    run: (frames: Map<number, FrameCallback>, cancelled: number[]) => void,
  ) => {
    const names = ['requestAnimationFrame', 'cancelAnimationFrame'] as const;
    const originals = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    const frames = new Map<number, FrameCallback>();
    const cancelled: number[] = [];
    let nextId = 100;
    const stubs = [
      (cb: FrameCallback) => {
        frames.set(++nextId, cb);
        return nextId;
      },
      (id: number) => {
        cancelled.push(id);
        frames.delete(id);
      },
    ];
    names.forEach((name, i) => {
      Object.defineProperty(globalThis, name, {
        value: stubs[i],
        configurable: true,
        writable: true,
      });
    });
    try {
      run(frames, cancelled);
    } finally {
      names.forEach((name, i) => {
        Reflect.deleteProperty(globalThis, name);
        const original = originals[i];
        if (original !== undefined) Object.defineProperty(globalThis, name, original);
      });
    }
  };

  it('cancels the animation frame it requested before tick was set, so a restart runs one chain', () => {
    withAnimationFrames((frames, cancelled) => {
      const loop = new GameLoop();
      let updates = 0;
      loop.onUpdate.add(() => {
        updates++;
      });
      loop.start();
      const requested = [...frames.keys()];
      expect(requested.length).toBe(1);

      const custom: FrameCallback[] = [];
      loop.tick = (cb) => {
        custom.push(cb);
        return custom.length;
      };
      loop.stop();
      expect(cancelled).toEqual(requested);
      expect(frames.size).toBe(0);

      loop.start();
      let time = 1000;
      const perFrame: number[] = [];
      for (let frame = 0; frame < 4; frame++) {
        time += 16;
        const before = updates;
        const fromGlobal = [...frames.values()];
        frames.clear();
        for (const cb of fromGlobal) cb(time);
        for (const cb of custom.splice(0)) cb(time);
        perFrame.push(updates - before);
      }
      // The first frame only records its timestamp
      expect(perFrame).toEqual([0, 1, 1, 1]);
      loop.stop();
    });
  });

  it('does not hand an animation frame id to a cancelTick set after the request', () => {
    withAnimationFrames((frames, cancelled) => {
      const loop = new GameLoop();
      loop.start();
      const requested = [...frames.keys()];
      const toCancelTick: number[] = [];
      loop.tick = () => 7;
      loop.cancelTick = (id) => {
        toCancelTick.push(id);
      };
      loop.stop();
      expect(cancelled).toEqual(requested);
      expect(toCancelTick).toEqual([]);
    });
  });

  it('hands the id of a tick frame to cancelTick after tick was unset', () => {
    withAnimationFrames((_frames, cancelled) => {
      const loop = new GameLoop();
      const toCancelTick: number[] = [];
      loop.tick = () => 7;
      loop.cancelTick = (id) => {
        toCancelTick.push(id);
      };
      loop.start();
      loop.tick = undefined;
      loop.stop();
      expect(toCancelTick).toEqual([7]);
      expect(cancelled).toEqual([]);
    });
  });
});

describe('GameLoop restarted inside onFixedUpdate', () => {
  it('leaves alpha at 0 and runs the next fixed step on time', () => {
    const fixedDt = 1 / 64;
    const loop = new GameLoop({ fixedDt });
    captureFrameRequests(loop);
    let fixedSteps = 0;
    loop.onFixedUpdate.add(() => {
      fixedSteps++;
      if (fixedSteps > 1) return;
      loop.stop();
      loop.start();
    });
    loop.start();

    loop.step(3 * fixedDt);
    // The restart emptied the accumulator, so the two steps left in that frame do not run.
    expect(fixedSteps).toBe(1);
    expect(loop.alpha).toBe(0);

    loop.step(fixedDt);
    expect(fixedSteps).toBe(2);
    expect(loop.alpha).toBe(0);
    loop.stop();
  });
});
