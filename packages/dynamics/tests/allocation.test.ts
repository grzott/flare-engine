import { heapStats } from 'bun:jsc';
import { describe, expect, it } from 'bun:test';
import { countAllocations } from '@flare-engine/testing/alloc';
import { addBody, createTimeline, isAtRest, step } from '../src/index.js';
import { addDroppedBox, box, floorWorld, stackWorld } from './support.js';

const LOOPS = 20_000;

// These bound what a loop RETAINS: a leak, or a pool that keeps growing. The
// forced GC on both sides collects per-iteration garbage, so they do not
// measure whether an iteration allocates. JSC's live object count after a full
// GC is exact, where `process.memoryUsage().heapUsed` did not move for 20 000
// leaked objects.
function retainedBy(run: () => void): { objects: number; bytes: number } {
  Bun.gc(true);
  const objects = heapStats().objectCount;
  const bytes = heapStats().heapSize;
  run();
  Bun.gc(true);
  return {
    objects: heapStats().objectCount - objects,
    bytes: heapStats().heapSize - bytes,
  };
}

// One object kept per iteration would retain LOOPS objects; a clean loop
// measures under 20.
const MAX_RETAINED_OBJECTS = LOOPS / 10;
const MAX_RETAINED_BYTES = 256 * 1024;

// Unlike the retained-heap tests below, these count the objects a call creates,
// collected or not, over a window too short for a collection to run.
describe('step allocation', () => {
  it('allocates nothing in steady state', () => {
    const world = floorWorld();
    for (let i = 0; i < 12; i++) addBody(world, box(i * 9 - 40, -i * 13));
    for (let i = 0; i < 600; i++) step(world, 1 / 120);

    expect(countAllocations(() => step(world, 1 / 120))).toBe(0);
  });

  it('allocates nothing with sleeping on, at rest and while a drop wakes the stack', () => {
    const { world } = stackWorld({ linearThreshold: 14, angularThreshold: 1.5, steps: 30 });
    const dropped = addDroppedBox(world);
    for (let i = 0; i < 600; i++) step(world, 1 / 120);
    expect(isAtRest(world)).toBe(true);

    expect(countAllocations(() => step(world, 1 / 120))).toBe(0);

    // Put the landed box back above the stack by writing its state, so the
    // measured steps cover its fall, the contact wake and the stack settling.
    let steps = 0;
    const dropAndStep = (): void => {
      if (steps++ % 400 === 0) {
        dropped.position.x = 3;
        dropped.position.y = -40;
        dropped.angle = 0;
        dropped.velocity.x = 0;
        dropped.velocity.y = 0;
        dropped.angularVelocity = 0;
      }
      step(world, 1 / 120);
    };
    for (let i = 0; i < 400; i++) dropAndStep();

    expect(countAllocations(dropAndStep, 400)).toBe(0);
  });
});

describe('sampleInto allocation', () => {
  it('allocates nothing', () => {
    const t = createTimeline(16, 1 / 60, { maxFrames: 120 });
    t.record(
      (buf, base) => {
        for (let o = 0; o < 48; o++) buf[base + o] = base + o;
      },
      () => false,
    );
    const out = new Float32Array(48);
    let i = 0;
    const sample = (): void => t.sampleInto((i++ % 101) / 100, out);
    for (let n = 0; n < 1_000; n++) sample();

    expect(countAllocations(sample)).toBe(0);
    // The samples were real ones: the last frame is not all zeros.
    t.sampleInto(1, out);
    expect(out[47]).toBeGreaterThan(0);
  });
});

describe('step retained heap', () => {
  it('retains nothing across steps in steady state', () => {
    const world = floorWorld();
    for (let i = 0; i < 12; i++) addBody(world, box(i * 9 - 40, -i * 13));

    // Warm up: let the pools reach steady-state capacity and the pile settle.
    for (let i = 0; i < 600; i++) step(world, 1 / 120);

    const retained = retainedBy(() => {
      for (let i = 0; i < LOOPS; i++) step(world, 1 / 120);
    });

    expect(retained.objects).toBeLessThan(MAX_RETAINED_OBJECTS);
    expect(retained.bytes).toBeLessThan(MAX_RETAINED_BYTES);
  });

  it('retains nothing with sleeping on while bodies sleep and wake', () => {
    const { world } = stackWorld({ linearThreshold: 14, angularThreshold: 1.5, steps: 30 });
    const dropped = addDroppedBox(world);
    // Every 400 steps the landed box is put back above the stack by writing
    // its state (a write wake), so each cycle lands on the sleeping stack
    // (contact wake, one level per step) and everything sleeps again.
    const redrop = (): void => {
      dropped.position.x = 3;
      dropped.position.y = -40;
      dropped.angle = 0;
      dropped.velocity.x = 0;
      dropped.velocity.y = 0;
      dropped.angularVelocity = 0;
    };

    // Warm up: pools reach capacity, the stack sleeps, one full drop cycle runs.
    for (let i = 0; i < 600; i++) step(world, 1 / 120);
    expect(isAtRest(world)).toBe(true);

    let sleptCycles = 0;
    const retained = retainedBy(() => {
      for (let i = 0; i < LOOPS; i++) {
        if (i % 400 === 0) {
          if (isAtRest(world)) sleptCycles++;
          redrop();
        }
        step(world, 1 / 120);
      }
    });

    expect(retained.objects).toBeLessThan(MAX_RETAINED_OBJECTS);
    expect(retained.bytes).toBeLessThan(MAX_RETAINED_BYTES);
    // The measured loop really did sleep and wake: every cycle ended at rest.
    expect(sleptCycles).toBe(50);
  });
});

describe('sampleInto retained heap', () => {
  it('retains nothing across repeated samples', () => {
    const t = createTimeline(16, 1 / 60, { maxFrames: 120 });
    t.record(
      (buf, base) => {
        for (let o = 0; o < 48; o++) buf[base + o] = base + o;
      },
      () => false,
    );
    const out = new Float32Array(48);

    for (let i = 0; i < 1_000; i++) t.sampleInto((i % 101) / 100, out);

    const retained = retainedBy(() => {
      for (let i = 0; i < LOOPS; i++) t.sampleInto((i % 101) / 100, out);
    });

    expect(retained.objects).toBeLessThan(MAX_RETAINED_OBJECTS);
    expect(retained.bytes).toBeLessThan(MAX_RETAINED_BYTES);
  });
});
