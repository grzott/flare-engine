import { heapStats } from 'bun:jsc';
import { describe, expect, it } from 'bun:test';
import { addBody, createBody, createTimeline, createWorld, isAtRest, step } from '../src/index.js';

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

describe('step retained heap', () => {
  it('retains nothing across steps in steady state', () => {
    const world = createWorld({ gravity: { x: 0, y: 1800 } });
    addBody(
      world,
      createBody({ position: { x: 0, y: 100 }, half: { x: 500, y: 10 }, static: true }),
    );
    for (let i = 0; i < 12; i++) {
      addBody(world, createBody({ position: { x: i * 9 - 40, y: -i * 13 }, half: { x: 5, y: 5 } }));
    }

    // Warm up: let the pools reach steady-state capacity and the pile settle.
    for (let i = 0; i < 600; i++) step(world, 1 / 120);

    const retained = retainedBy(() => {
      for (let i = 0; i < LOOPS; i++) step(world, 1 / 120);
    });

    expect(retained.objects).toBeLessThan(MAX_RETAINED_OBJECTS);
    expect(retained.bytes).toBeLessThan(MAX_RETAINED_BYTES);
  });

  it('retains nothing with sleeping on while bodies sleep and wake', () => {
    const world = createWorld({
      gravity: { x: 0, y: 1800 },
      sleep: { linearThreshold: 14, angularThreshold: 1.5, steps: 30 },
    });
    addBody(
      world,
      createBody({ position: { x: 0, y: 100 }, half: { x: 500, y: 10 }, static: true }),
    );
    for (let i = 0; i < 3; i++) {
      addBody(world, createBody({ position: { x: 0, y: 85 - i * 11 }, half: { x: 5, y: 5 } }));
    }
    const dropped = addBody(
      world,
      createBody({ position: { x: 3, y: -40 }, half: { x: 5, y: 5 } }),
    );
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
