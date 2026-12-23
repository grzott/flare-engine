import { describe, expect, it } from 'bun:test';
import { type Body, createBody } from '../src/body.js';
import type { SleepOptions } from '../src/pool.js';
import {
  addBody,
  createWorld,
  isAtRest,
  isSleeping,
  step,
  type World,
  wakeBody,
} from '../src/world.js';
import {
  addDroppedBox,
  addFloor,
  box,
  DT,
  floorWorld,
  recordStates,
  settle,
  stackWorld,
} from './support.js';

// A half-5 box resting on two contact points rocks at ±1.12 rad/s peaks in
// this solver's limit cycle (5.8 px/s edge speed over a 5 px half-width), so
// the consumer's 0.6 rad/s would never see 30 consecutive quiet steps here.
// 1.5 clears the measured peak; 14 px/s clears the 5.8 px/s linear peak.
const SLEEP: SleepOptions = { linearThreshold: 14, angularThreshold: 1.5, steps: 30 };

/** Steps until `pred()` holds, returning the step count, or -1 past `max`. */
function stepsUntil(world: World, pred: () => boolean, max: number): number {
  for (let n = 1; n <= max; n++) {
    step(world, DT);
    if (pred()) return n;
  }
  return -1;
}

describe('sleeping', () => {
  it('puts a box dropped on the floor to sleep with exactly zero velocity', () => {
    const world = floorWorld(SLEEP);
    const b = addBody(world, box(0, 0));

    // Measured 91 at these thresholds; the bound leaves headroom for solver drift.
    const slept = stepsUntil(world, () => isSleeping(world, b), 120);
    expect(slept).toBeGreaterThan(30);
    expect(slept).toBeLessThanOrEqual(120);

    expect(b.velocity.x).toBe(0);
    expect(b.velocity.y).toBe(0);
    expect(b.angularVelocity).toBe(0);
    expect(isAtRest(world)).toBe(true);

    // Same band the sleep-off floor test asserts, and it stays put while asleep.
    expect(b.position.y).toBeLessThan(96);
    expect(b.position.y).toBeGreaterThan(78);
    const rested = b.position.y;
    settle(world, 600);
    expect(b.position.y).toBe(rested);
    expect(b.velocity.y).toBe(0);
    expect(isSleeping(world, b)).toBe(true);
  });

  it('sleeps a resting stack, wakes it when a box lands on it, and sleeps again', () => {
    const { world, stack } = stackWorld(SLEEP);
    const [bottom, middle, top] = stack as [Body, Body, Body];

    // Measured 36.
    const rested = stepsUntil(world, () => isAtRest(world), 60);
    expect(rested).toBeGreaterThan(0);
    for (const b of stack) expect(isSleeping(world, b)).toBe(true);

    const dropped = addDroppedBox(world);
    expect(isAtRest(world)).toBe(false);

    // Measured: top wakes at 40 (impact), middle at 41, bottom at 42 — no
    // islands, so the wake walks down the stack one contact per step.
    const topWoke = stepsUntil(world, () => !isSleeping(world, top), 60);
    expect(topWoke).toBeGreaterThan(0);
    expect(isSleeping(world, middle)).toBe(true);
    expect(isSleeping(world, bottom)).toBe(true);
    step(world, DT);
    expect(isSleeping(world, middle)).toBe(false);
    step(world, DT);
    expect(isSleeping(world, bottom)).toBe(false);

    // Measured 121 after the drop (79 after the wake).
    const reRested = stepsUntil(world, () => isAtRest(world), 200);
    expect(reRested).toBeGreaterThan(0);
    for (const b of [...stack, dropped]) {
      expect(isSleeping(world, b)).toBe(true);
      expect(b.velocity.x).toBe(0);
      expect(b.velocity.y).toBe(0);
      expect(b.angularVelocity).toBe(0);
      expect(b.position.y).toBeLessThan(96);
    }
    // The stack is still a stack: bottom on the floor, the others above it.
    expect(bottom.position.y).toBeGreaterThan(middle.position.y);
    expect(middle.position.y).toBeGreaterThan(top.position.y);
  });

  it('holds a sleeper up on the floor in the step a landing box wakes it', () => {
    // How far the box's bottom face (y + 5) is below the floor's top face (y = 90).
    const sunk = (b: Body) => b.position.y + 5 - 90;

    const world = floorWorld(SLEEP);
    const sleeper = addBody(world, box(0, 85));
    settle(world, 300);
    expect(isSleeping(world, sleeper)).toBe(true);
    addBody(world, box(0, 0));

    const woke = stepsUntil(world, () => !isSleeping(world, sleeper), 120);
    expect(woke).toBeGreaterThan(0);
    // Measured 0.10 px in the wake step. Solved against the landing box alone,
    // with no contact on the floor, the sleeper is driven 3.1 px into it.
    expect(sunk(sleeper)).toBeLessThan(0.5);

    let deepest = sunk(sleeper);
    for (let i = 0; i < 200; i++) {
      step(world, DT);
      deepest = Math.max(deepest, sunk(sleeper));
    }
    // The same drop with sleeping off peaks at 0.11 px.
    expect(deepest).toBeLessThan(0.5);
  });

  it('holds a woken stack together while the wake walks down it', () => {
    const { world, stack } = stackWorld(SLEEP);
    const [bottom, middle, top] = stack as [Body, Body, Body];
    expect(stepsUntil(world, () => isAtRest(world), 60)).toBeGreaterThan(0);
    addDroppedBox(world);

    let floorOverlap = 0;
    let boxOverlap = 0;
    for (let i = 0; i < 300; i++) {
      step(world, DT);
      floorOverlap = Math.max(floorOverlap, bottom.position.y + 5 - 90);
      boxOverlap = Math.max(
        boxOverlap,
        10 - (bottom.position.y - middle.position.y),
        10 - (middle.position.y - top.position.y),
      );
    }
    // Measured 0.14 px and 0.43 px. Without the woken boxes' own contacts in
    // their wake steps: 2.5 px and 3.3 px.
    expect(floorOverlap).toBeLessThan(1);
    expect(boxOverlap).toBeLessThan(1);
  });

  describe('with one step to sleep', () => {
    const ONE_STEP: SleepOptions = { linearThreshold: 14, angularThreshold: 1.5, steps: 1 };

    // A woken box must not count as moving on the next step here: the box that
    // woke it is asleep again by then, and each would wake the other forever.
    it('lets two stacked boxes come to rest and stay there', () => {
      const world = floorWorld(ONE_STEP);
      const lower = addBody(world, box(0, 85));
      const upper = addBody(world, box(0, 74));

      // Measured 5.
      expect(stepsUntil(world, () => isAtRest(world), 60)).toBeGreaterThan(0);
      const lowerX = lower.position.x;
      const upperX = upper.position.x;
      for (let i = 0; i < 600; i++) {
        step(world, DT);
        expect(isAtRest(world)).toBe(true);
      }
      expect(lower.position.x).toBe(lowerX);
      expect(upper.position.x).toBe(upperX);
    });

    it('lets a box set down on a sleeper come to rest with it', () => {
      const world = floorWorld(ONE_STEP);
      const sleeper = addBody(world, box(0, 85));
      settle(world, 300);
      expect(isSleeping(world, sleeper)).toBe(true);
      const set = addBody(world, box(0, 74));

      // Measured 5.
      expect(stepsUntil(world, () => isAtRest(world), 60)).toBeGreaterThan(0);
      settle(world, 600);
      expect(isAtRest(world)).toBe(true);
      // Waking each other on every step, the two crept 3.6 px sideways in 3,600 steps.
      expect(Math.abs(sleeper.position.x)).toBeLessThan(0.1);
      expect(Math.abs(set.position.x)).toBeLessThan(0.1);
      expect(set.position.y).toBeLessThan(sleeper.position.y - 9);
    });
  });

  it('keeps a sleeper asleep when the body that reaches it is itself settling', () => {
    // A 240-step window keeps the slider awake (and counting) until it
    // arrives. The impact makes it rock at 1.502 rad/s (measured), so the
    // angular threshold is raised: at 1.5 the slider would count as moving
    // again and wake the sleeper on the next step, which is the other rule.
    const world = floorWorld({ linearThreshold: 14, angularThreshold: 10, steps: 240 });
    const sleeper = addBody(world, box(0, 85));
    settle(world, 400);
    expect(isSleeping(world, sleeper)).toBe(true);
    const restX = sleeper.position.x;
    const restY = sleeper.position.y;

    // Frictionless, 3 px left of the sleeper's face, drifting at 5 px/s:
    // under the 14 px/s threshold all the way, and in contact after ~72 steps.
    const slider = addBody(
      world,
      createBody({
        position: { x: -13, y: 85 },
        half: { x: 5, y: 5 },
        velocity: { x: 5, y: 0 },
        friction: 0,
      }),
    );

    let sleeperWoke = false;
    let sliderMaxX = slider.position.x;
    const rested = stepsUntil(
      world,
      () => {
        if (!isSleeping(world, sleeper)) sleeperWoke = true;
        sliderMaxX = Math.max(sliderMaxX, slider.position.x);
        return isAtRest(world);
      },
      600,
    );
    expect(rested).toBeGreaterThan(0);
    expect(sleeperWoke).toBe(false);
    expect(sleeper.position.x).toBe(restX);
    expect(sleeper.position.y).toBe(restY);

    // The slider did reach the sleeper and was stopped by it: it got face to
    // face (x = -10, within the solver's 0.5 px penetration slop) and no
    // further. Unobstructed, 5 px/s over its 2 s window would carry it to -3.
    expect(sliderMaxX).toBeGreaterThan(-10.5);
    expect(sliderMaxX).toBeLessThan(-9.4);
    expect(isSleeping(world, slider)).toBe(true);
  });

  it('keeps sleepers asleep when a body added later grows the per-body buffers', () => {
    // Floor + 7 boxes fill the initial 8 slots; the next body doubles them.
    const world = floorWorld(SLEEP);
    const boxes = [];
    for (let i = 0; i < 7; i++) boxes.push(addBody(world, box(i * 30 - 90, 85)));
    settle(world, 150);
    expect(world.bodies.length).toBe(8);
    for (const b of boxes) expect(isSleeping(world, b)).toBe(true);
    const restY = boxes.map((b) => b.position.y);

    const late = addBody(world, box(300, -1000));
    step(world, DT);

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]!;
      expect(isSleeping(world, b)).toBe(true);
      expect(b.velocity.y).toBe(0);
      expect(b.position.y).toBe(restY[i]!);
    }
    expect(isSleeping(world, late)).toBe(false);
    expect(late.velocity.y).toBeCloseTo(1800 * DT, 12);
  });

  it('is deterministic with sleeping on', () => {
    const run = () => {
      const { world, stack } = stackWorld(SLEEP);
      const dropped = addDroppedBox(world);
      const states = recordStates(world, 600);
      return { states, slept: isAtRest(world), tumbled: dropped.angle !== 0, top: stack[2]! };
    };
    const a = run();
    const b = run();
    expect(a.states).toEqual(b.states);
    // The run covered the sleep paths: the stack slept, woke on impact and slept again.
    expect(a.slept).toBe(true);
    expect(a.tumbled).toBe(true);
    expect(a.states.length).toBe(600 * 5 * 6);
  });

  describe('wake on writes', () => {
    function sleepingBox(): { world: World; b: Body } {
      const world = floorWorld(SLEEP);
      const b = addBody(world, box(0, 0));
      settle(world, 150);
      expect(isSleeping(world, b)).toBe(true);
      return { world, b };
    }

    it('wakes when velocity is written and moves accordingly', () => {
      const { world, b } = sleepingBox();
      const x0 = b.position.x;
      b.velocity.x = 50;
      step(world, DT);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.position.x).toBeGreaterThan(x0);
    });

    it('wakes when angular velocity is written', () => {
      const { world, b } = sleepingBox();
      b.angularVelocity = 2;
      step(world, DT);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.angle).not.toBe(0);
    });

    it('wakes when position is written and falls when unsupported', () => {
      const { world, b } = sleepingBox();
      b.position.y = 0;
      step(world, DT);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.velocity.y).toBeCloseTo(1800 * DT, 12);
      settle(world, 30);
      expect(b.position.y).toBeGreaterThan(10);
    });

    it('wakes when angle is written', () => {
      const { world, b } = sleepingBox();
      b.angle = 0.3;
      step(world, DT);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.velocity.y).not.toBe(0);
    });

    it('wakes via wakeBody and then re-sleeps', () => {
      const { world, b } = sleepingBox();
      wakeBody(world, b);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.velocity.y).toBe(0);
      step(world, DT);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.velocity.y).not.toBe(0);
      expect(stepsUntil(world, () => isSleeping(world, b), 120)).toBeGreaterThan(0);
    });
  });

  describe('removed support', () => {
    it('wakes the sleeper when the removal shifts it to another slot', () => {
      // Floor first, box second: removing the floor moves the box to slot 0,
      // whose owner was the floor, so the slot resets and the box is awake.
      const world = floorWorld(SLEEP);
      const b = addBody(world, box(0, 0));
      settle(world, 150);
      expect(isSleeping(world, b)).toBe(true);
      const y0 = b.position.y;

      world.bodies.splice(0, 1);
      step(world, DT);
      expect(isSleeping(world, b)).toBe(false);
      settle(world, 30);
      expect(b.position.y).toBeGreaterThan(y0 + 10);
    });

    it('leaves the sleeper floating when its slot is unchanged, until wakeBody', () => {
      // Box first, floor second: removing the floor leaves slot 0 bound to the
      // box, so nothing wakes it — it stays asleep in mid-air.
      const world = createWorld({ gravity: { x: 0, y: 1800 }, sleep: SLEEP });
      const b = addBody(world, box(0, 0));
      addFloor(world);
      settle(world, 150);
      expect(isSleeping(world, b)).toBe(true);
      const y0 = b.position.y;

      world.bodies.splice(1, 1);
      settle(world, 60);
      expect(isSleeping(world, b)).toBe(true);
      expect(isAtRest(world)).toBe(true);
      expect(b.position.y).toBe(y0);

      wakeBody(world, b);
      settle(world, 30);
      expect(isSleeping(world, b)).toBe(false);
      expect(b.position.y).toBeGreaterThan(y0 + 10);
    });
  });

  it('resets the slots shifted by a bodies insertion, which re-sleep', () => {
    const world = floorWorld(SLEEP);
    const b = addBody(world, box(0, 0));
    settle(world, 150);
    expect(isSleeping(world, b)).toBe(true);

    world.bodies.unshift(
      createBody({ position: { x: 0, y: -200 }, half: { x: 500, y: 10 }, static: true }),
    );
    expect(isSleeping(world, b)).toBe(false);
    step(world, DT);
    expect(isSleeping(world, b)).toBe(false);
    expect(b.velocity.y).not.toBe(0);
    expect(stepsUntil(world, () => isSleeping(world, b), 120)).toBeGreaterThan(0);
  });

  describe('sleep off', () => {
    it('never reports sleeping or rest with a dynamic body', () => {
      const world = floorWorld();
      const b = addBody(world, box(0, 0));
      settle(world, 1200);
      expect(isSleeping(world, b)).toBe(false);
      expect(isAtRest(world)).toBe(false);
      expect(b.velocity.x !== 0 || b.velocity.y !== 0 || b.angularVelocity !== 0).toBe(true);
    });

    it('reports rest for a world with only static bodies', () => {
      const world = floorWorld();
      settle(world, 10);
      expect(isAtRest(world)).toBe(true);
      expect(isAtRest(createWorld())).toBe(true);
    });

    it('makes wakeBody a no-op', () => {
      const world = floorWorld();
      const b = addBody(world, box(0, 0));
      settle(world, 600);
      const vy = b.velocity.y;
      wakeBody(world, b);
      wakeBody(world, box(0, 0));
      expect(b.velocity.y).toBe(vy);
      expect(isSleeping(world, b)).toBe(false);
    });
  });

  describe('validation', () => {
    const bad = [-1, Number.NaN, Number.POSITIVE_INFINITY];

    it('throws RangeError for a negative or non-finite linearThreshold', () => {
      for (const linearThreshold of bad) {
        const sleep = { ...SLEEP, linearThreshold };
        expect(() => createWorld({ sleep })).toThrow(RangeError);
        expect(() => createWorld({ sleep })).toThrow(/^createWorld: sleep\.linearThreshold /);
      }
    });

    it('throws RangeError for a negative or non-finite angularThreshold', () => {
      for (const angularThreshold of bad) {
        const sleep = { ...SLEEP, angularThreshold };
        expect(() => createWorld({ sleep })).toThrow(RangeError);
        expect(() => createWorld({ sleep })).toThrow(/^createWorld: sleep\.angularThreshold /);
      }
    });

    it('throws RangeError for a steps that is not an integer >= 1', () => {
      for (const steps of [0, 1.5, Number.NaN]) {
        const sleep = { ...SLEEP, steps };
        expect(() => createWorld({ sleep })).toThrow(RangeError);
        expect(() => createWorld({ sleep })).toThrow(/^createWorld: sleep\.steps /);
      }
    });

    it('accepts zero thresholds and steps 1', () => {
      const world = createWorld({ sleep: { linearThreshold: 0, angularThreshold: 0, steps: 1 } });
      const b = addBody(world, box(0, 0));
      settle(world, 10);
      expect(isSleeping(world, b)).toBe(false);
    });

    it('copies the options: mutating them after createWorld does not change the world', () => {
      const sleep = { ...SLEEP };
      const world = floorWorld(sleep);
      const b = addBody(world, box(0, 0));

      // Either change alone would keep the box awake forever if the world read this object.
      sleep.linearThreshold = 0;
      sleep.angularThreshold = 0;
      sleep.steps = 1e9;

      // Measured 91, as in the first sleeping test.
      const slept = stepsUntil(world, () => isSleeping(world, b), 120);
      expect(slept).toBeGreaterThan(30);
      expect(slept).toBeLessThanOrEqual(120);
    });
  });

  it('steps a lazily adopted copy of a sleeping world with sleep off', () => {
    const world = floorWorld(SLEEP);
    const b = addBody(world, box(0, 0));
    const copy = { ...world };
    settle(copy, 1200);
    expect(isSleeping(copy, b)).toBe(false);
    expect(isAtRest(copy)).toBe(false);
    expect(b.velocity.x !== 0 || b.velocity.y !== 0 || b.angularVelocity !== 0).toBe(true);
  });

  it('reports false for a body that is not in the world', () => {
    const world = floorWorld(SLEEP);
    const b = addBody(world, box(0, 0));
    settle(world, 150);
    expect(isSleeping(world, b)).toBe(true);
    expect(isSleeping(world, box(0, 0))).toBe(false);
    expect(isSleeping(floorWorld(SLEEP), b)).toBe(false);
  });
});
