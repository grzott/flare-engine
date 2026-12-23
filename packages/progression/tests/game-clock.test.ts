import { heapStats } from 'bun:jsc';
import { describe, expect, it } from 'bun:test';
import { countAllocations } from '@flare-engine/testing/alloc';
import {
  createGameClock,
  type GameClockConfig,
  type GameClockSegment,
  type GameClockState,
} from '../src/index.js';

const segments: readonly GameClockSegment[] = [
  { name: 'night', phase: 'night', startMinute: 0, secondsPerGameHour: 120 },
  { name: 'dawn', phase: 'night', startMinute: 300, secondsPerGameHour: 120 },
  { name: 'day', phase: 'day', startMinute: 360, secondsPerGameHour: 86 },
  { name: 'dusk', phase: 'night', startMinute: 1200, secondsPerGameHour: 120 },
  { name: 'night', phase: 'night', startMinute: 1260, secondsPerGameHour: 120 },
];

const config: GameClockConfig = { segments };

function at(absoluteMinutes: number, extra?: Partial<GameClockConfig>) {
  return createGameClock({ ...config, ...extra }, { absoluteMinutes, paused: false });
}

/** Largest double strictly below a positive finite `x`. */
function nextDown(x: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  view.setBigUint64(0, view.getBigUint64(0) - 1n);
  return view.getFloat64(0);
}

describe('createGameClock — update', () => {
  it('runs the day segment at its own rate and lands exactly on 20:00', () => {
    const clock = at(360);
    expect(clock.segment).toBe('day');
    clock.update(1204);
    expect(clock.absoluteMinutes).toBe(1200);
    expect(clock.hour).toBe(20);
    expect(clock.minute).toBe(0);
    expect(clock.segment).toBe('dusk');
    expect(clock.phase).toBe('night');
  });

  it('runs the night at 120 s/h across midnight and lands at 06:00 next day', () => {
    const clock = at(1200);
    clock.update(1200);
    expect(clock.absoluteMinutes).toBe(1800);
    expect(clock.day).toBe(1);
    expect(clock.hour).toBe(6);
    expect(clock.minute).toBe(0);
    expect(clock.segment).toBe('day');
  });

  it('splits one step across a rate boundary', () => {
    const clock = at(1199);
    clock.update(86 / 60 + 2);
    expect(clock.absoluteMinutes).toBeCloseTo(1201, 9);
    expect(clock.segment).toBe('dusk');
  });

  it('ignores NaN, negative and zero dt', () => {
    const clock = at(100);
    clock.update(Number.NaN);
    clock.update(-1);
    clock.update(0);
    clock.update(Number.POSITIVE_INFINITY);
    expect(clock.absoluteMinutes).toBe(100);
  });
});

describe('createGameClock — pause', () => {
  it('pause is idempotent and blocks update', () => {
    const clock = at(100);
    clock.pause();
    clock.pause();
    expect(clock.paused).toBe(true);
    clock.update(100);
    expect(clock.absoluteMinutes).toBe(100);
  });

  it('advanceMinutes still moves a paused clock', () => {
    const clock = at(100);
    clock.pause();
    clock.advanceMinutes(5);
    expect(clock.absoluteMinutes).toBe(105);
    expect(clock.paused).toBe(true);
  });

  it('resume is idempotent and lets update run again', () => {
    const clock = at(105);
    clock.pause();
    clock.resume();
    clock.resume();
    expect(clock.paused).toBe(false);
    clock.update(120);
    expect(clock.absoluteMinutes).toBe(165);
  });

  it('a callback that pauses stops the update in progress at the boundary it crossed', () => {
    let clock: ReturnType<typeof createGameClock> | undefined;
    clock = at(1199, { onPhaseChange: () => clock?.pause() });
    clock.update(1000);
    expect([clock.absoluteMinutes, clock.segment, clock.paused]).toEqual([1200, 'dusk', true]);
  });
});

describe('createGameClock — skipTo', () => {
  it('jumps to the next start of the named segment', () => {
    const clock = at(600);
    clock.skipTo('dawn');
    expect(clock.absoluteMinutes).toBe(1740);
    expect(clock.day).toBe(1);
    expect(clock.hour).toBe(5);
    expect(clock.segment).toBe('dawn');
  });

  it('from exactly the segment start it lands a full day later', () => {
    const clock = at(300);
    clock.skipTo('dawn');
    expect(clock.absoluteMinutes).toBe(1740);
  });

  it('picks the nearest of a repeated name and never decreases', () => {
    const clock = at(1250);
    clock.skipTo('night');
    expect(clock.absoluteMinutes).toBe(1260);
    clock.skipTo('night');
    expect(clock.absoluteMinutes).toBe(1440);
    clock.skipTo('night');
    expect(clock.absoluteMinutes).toBe(2700);
  });

  it('throws on an unknown name', () => {
    const clock = at(0);
    expect(() => clock.skipTo('noon')).toThrow('GameClock.skipTo: unknown segment "noon"');
    expect(clock.absoluteMinutes).toBe(0);
  });

  it('a start the clock was held on is still ahead after release', () => {
    const changes: string[] = [];
    const clock = at(1199, { onSegmentChange: (s) => changes.push(s) });
    clock.hold();
    clock.advanceMinutes(5);
    expect([clock.absoluteMinutes, clock.segment]).toEqual([1200, 'day']);
    clock.release();
    clock.skipTo('dusk');
    expect([clock.absoluteMinutes, clock.segment, changes.join()]).toEqual([1200, 'dusk', 'dusk']);
  });

  it('from a fractional time across several boundaries it lands on the start and crosses into it', () => {
    const table: readonly GameClockSegment[] = [
      { name: 'a', phase: 'day', startMinute: 0, secondsPerGameHour: 60 },
      { name: 'b', phase: 'day', startMinute: 300, secondsPerGameHour: 60 },
      { name: 'c', phase: 'night', startMinute: 720, secondsPerGameHour: 60 },
    ];
    for (let k = 1; k < 1000; k++) {
      const start = (k / 1000) * 299;
      const changes: string[] = [];
      const clock = createGameClock(
        { segments: table, onSegmentChange: (s) => changes.push(s) },
        { absoluteMinutes: start, paused: false },
      );
      clock.skipTo('c');
      expect([start, clock.absoluteMinutes, clock.segment, clock.phase, changes.join()]).toEqual([
        start,
        720,
        'c',
        'night',
        'b,c',
      ]);
    }
  });
});

describe('createGameClock — advanceMinutes', () => {
  it('a callback that advances the clock never makes the outer call move it backwards', () => {
    let clock: ReturnType<typeof createGameClock> | undefined;
    let nested = false;
    clock = at(0, {
      onSegmentChange: () => {
        if (nested) return;
        nested = true;
        clock?.advanceMinutes(1000);
      },
    });
    clock.advanceMinutes(400);
    expect([clock.absoluteMinutes, clock.segment]).toEqual([1300, 'night']);
  });

  it('an advance across several boundaries that ends on one crosses it, from any fractional start', () => {
    for (let k = 1; k < 1000; k++) {
      const start = (k / 1000) * 299;
      const clock = at(start);
      clock.advanceMinutes(1200 - start);
      expect([start, clock.absoluteMinutes, clock.segment]).toEqual([start, 1200, 'dusk']);
    }
  });

  it('an update that rounds onto a boundary crosses it', () => {
    let rounded = 0;
    for (let k = 1; k < 1000; k++) {
      const start = 360 + (k / 1000) * 839;
      const changes: string[] = [];
      const clock = at(start, { onSegmentChange: (s) => changes.push(s) });
      // One ulp short of the seconds the clock computes for the stretch to 20:00, so the
      // step is not an exact one; only the minute conversion rounding can reach 1200.
      const cost = ((1200 - start) * 86) / 60;
      const dt = nextDown(cost);
      expect(dt).toBeLessThan(cost);
      clock.update(dt);
      if (clock.absoluteMinutes < 1200) {
        expect([start, clock.segment, changes.join()]).toEqual([start, 'day', '']);
        continue;
      }
      rounded++;
      expect([start, clock.absoluteMinutes, clock.segment, changes.join()]).toEqual([
        start,
        1200,
        'dusk',
        'dusk',
      ]);
    }
    expect(rounded).toBeGreaterThan(0);
  });
});

describe('createGameClock — hold', () => {
  it('stops at the next phase boundary and stays there', () => {
    const clock = at(1140);
    clock.hold();
    clock.hold();
    expect(clock.held).toBe(true);
    clock.update(10_000);
    expect(clock.absoluteMinutes).toBe(1200);
    expect(clock.phase).toBe('day');
    expect(clock.segment).toBe('day');
    clock.update(100);
    expect(clock.absoluteMinutes).toBe(1200);
    expect(clock.segment).toBe('day');
    clock.release();
    clock.release();
    expect(clock.held).toBe(false);
    clock.advanceMinutes(5);
    expect(clock.absoluteMinutes).toBe(1205);
    expect(clock.segment).toBe('dusk');
    expect(clock.phase).toBe('night');
  });

  it('still crosses segment boundaries inside the same phase', () => {
    const clock = at(240);
    clock.hold();
    clock.advanceMinutes(100);
    expect(clock.absoluteMinutes).toBe(340);
    expect(clock.segment).toBe('dawn');
    clock.advanceMinutes(100);
    expect(clock.absoluteMinutes).toBe(360);
    expect(clock.segment).toBe('dawn');
    expect(clock.phase).toBe('night');
  });

  it('a held clock stopped at midnight resumes from the last segment', () => {
    const table: readonly GameClockSegment[] = [
      { name: 'day', phase: 'day', startMinute: 0, secondsPerGameHour: 60 },
      { name: 'night', phase: 'night', startMinute: 720, secondsPerGameHour: 60 },
    ];
    const clock = createGameClock({ segments: table }, { absoluteMinutes: 1400, paused: false });
    clock.hold();
    clock.advanceMinutes(500);
    expect(clock.absoluteMinutes).toBe(1440);
    expect(clock.segment).toBe('night');
    clock.advanceMinutes(10);
    expect(clock.absoluteMinutes).toBe(1440);
    clock.release();
    clock.advanceMinutes(10);
    expect(clock.absoluteMinutes).toBe(1450);
    expect(clock.segment).toBe('day');
  });
});

describe('createGameClock — callbacks', () => {
  it('fires segment then phase changes in order, after the state moved', () => {
    const log: string[] = [];
    const clock = at(240, {
      onSegmentChange: (segment, previous) => {
        log.push(`segment ${previous}→${segment}`);
        expect(clock.segment).toBe(segment);
      },
      onPhaseChange: (phase, previous) => {
        log.push(`phase ${previous}→${phase}`);
        expect(clock.phase).toBe(phase);
        expect(clock.absoluteMinutes).toBe(360);
      },
    });
    clock.advanceMinutes(180);
    expect(clock.absoluteMinutes).toBe(420);
    expect(log).toEqual(['segment night→dawn', 'segment dawn→day', 'phase night→day']);
  });

  it('crossing midnight night→night fires no callback', () => {
    const log: string[] = [];
    const clock = at(1400, {
      onSegmentChange: (segment, previous) => {
        log.push(`segment ${previous}→${segment}`);
      },
      onPhaseChange: (phase, previous) => {
        log.push(`phase ${previous}→${phase}`);
      },
    });
    clock.advanceMinutes(60);
    expect(clock.absoluteMinutes).toBe(1460);
    expect(clock.day).toBe(1);
    expect(clock.segment).toBe('night');
    expect(log).toEqual([]);
  });

  it('does not fire while held at a phase boundary, and fires once released', () => {
    const log: string[] = [];
    const clock = at(1190, {
      onPhaseChange: (phase, previous) => {
        log.push(`${previous}→${phase}`);
      },
    });
    clock.hold();
    clock.advanceMinutes(100);
    expect(log).toEqual([]);
    clock.release();
    clock.advanceMinutes(0);
    expect(log).toEqual(['day→night']);
    expect(clock.absoluteMinutes).toBe(1200);
  });
});

describe('createGameClock — serialize / restore', () => {
  it('round-trips absoluteMinutes and paused and re-derives the segment', () => {
    const clock = at(1234.5);
    clock.pause();
    clock.hold();
    const state = clock.serialize();
    expect(state).toEqual({ absoluteMinutes: 1234.5, paused: true });
    const restored = createGameClock(config, state);
    expect(restored.absoluteMinutes).toBe(1234.5);
    expect(restored.paused).toBe(true);
    expect(restored.held).toBe(false);
    expect(restored.segment).toBe('dusk');
    expect(restored.phase).toBe('night');
  });

  it('starts at day 0 00:00 unpaused without a state', () => {
    const clock = createGameClock(config);
    expect(clock.absoluteMinutes).toBe(0);
    expect(clock.paused).toBe(false);
    expect(clock.segment).toBe('night');
  });
});

describe('createGameClock — validation', () => {
  const seg = (startMinute: number, secondsPerGameHour = 60): GameClockSegment => ({
    name: `s${startMinute}`,
    phase: 'p',
    startMinute,
    secondsPerGameHour,
  });

  it('rejects an empty table', () => {
    expect(() => createGameClock({ segments: [] })).toThrow(/segments must not be empty/);
  });

  it('rejects a first start other than 0', () => {
    expect(() => createGameClock({ segments: [seg(10)] })).toThrow(
      /first segment must start at minute 0, got 10$/,
    );
  });

  it('rejects out-of-order and duplicate starts', () => {
    expect(() => createGameClock({ segments: [seg(0), seg(600), seg(300)] })).toThrow(
      /segment 2 \("s300"\) startMinute 300 must be greater than the previous start 600$/,
    );
    expect(() => createGameClock({ segments: [seg(0), seg(300), seg(300)] })).toThrow(
      /segment 2 \("s300"\) startMinute 300 must be greater than the previous start 300$/,
    );
  });

  it('rejects starts >= 1440 and non-integer starts', () => {
    const outOfRange = (got: string): RegExp =>
      new RegExp(`segment 1 .* startMinute must be an integer in 0\\.\\.1439, got ${got}$`);
    expect(() => createGameClock({ segments: [seg(0), seg(1440)] })).toThrow(outOfRange('1440'));
    expect(() => createGameClock({ segments: [seg(0), seg(300.5)] })).toThrow(
      outOfRange('300\\.5'),
    );
    expect(() => createGameClock({ segments: [seg(0), seg(Number.NaN)] })).toThrow(
      outOfRange('NaN'),
    );
  });

  it('rejects rates that are 0, negative, NaN or Infinity', () => {
    const badRate = (got: string): RegExp =>
      new RegExp(`segment 0 \\("s0"\\) secondsPerGameHour must be finite and > 0, got ${got}$`);
    expect(() => createGameClock({ segments: [seg(0, 0)] })).toThrow(badRate('0'));
    expect(() => createGameClock({ segments: [seg(0, -1)] })).toThrow(badRate('-1'));
    expect(() => createGameClock({ segments: [seg(0, Number.NaN)] })).toThrow(badRate('NaN'));
    expect(() => createGameClock({ segments: [seg(0, Number.POSITIVE_INFINITY)] })).toThrow(
      badRate('Infinity'),
    );
  });

  it('rejects a negative, NaN or beyond-safe-integer restored absoluteMinutes', () => {
    const badMinutes =
      /state\.absoluteMinutes must be finite, >= 0 and <= Number\.MAX_SAFE_INTEGER/;
    expect(() => createGameClock(config, { absoluteMinutes: -1, paused: false })).toThrow(
      badMinutes,
    );
    expect(() => createGameClock(config, { absoluteMinutes: Number.NaN, paused: false })).toThrow(
      badMinutes,
    );
    expect(() =>
      createGameClock(config, { absoluteMinutes: Number.MAX_SAFE_INTEGER + 2, paused: false }),
    ).toThrow(badMinutes);
  });

  it('advanceMinutes throws RangeError on negative or NaN', () => {
    const clock = at(0);
    expect(() => clock.advanceMinutes(-1)).toThrow(RangeError);
    expect(() => clock.advanceMinutes(Number.NaN)).toThrow(RangeError);
    expect(clock.absoluteMinutes).toBe(0);
  });

  it('advanceMinutes throws RangeError past Number.MAX_SAFE_INTEGER instead of looping', () => {
    const clock = at(0);
    expect(() => clock.advanceMinutes(1e300)).toThrow(RangeError);
    expect(() => clock.advanceMinutes(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
    expect(clock.absoluteMinutes).toBe(0);
  });

  it('update throws RangeError for a dt that could pass Number.MAX_SAFE_INTEGER instead of looping', () => {
    const clock = at(0);
    expect(() => clock.update(1e300)).toThrow(RangeError);
    expect(clock.absoluteMinutes).toBe(0);
    clock.update(1e9);
    expect(clock.absoluteMinutes).toBeGreaterThan(0);
  });

  it('rejects a restored paused that is not a boolean', () => {
    const malformed = { absoluteMinutes: 0, paused: 'false' } as unknown as GameClockState;
    expect(() => createGameClock(config, malformed)).toThrow(
      /state\.paused must be a boolean, got false$/,
    );
  });
});

describe('createGameClock — readouts', () => {
  it('derives day / hour / minute from a fractional absolute time', () => {
    const clock = at(1500.7);
    expect(clock.day).toBe(1);
    expect(clock.hour).toBe(1);
    expect(clock.minute).toBe(0);
    clock.advanceMinutes(59);
    expect(clock.hour).toBe(1);
    expect(clock.minute).toBe(59);
  });
});

// Bounds retained heap only: the forced GC on both sides of the loop collects
// per-update garbage, so this does not measure whether update allocates.
describe('createGameClock — retained heap', () => {
  it('update retains nothing in steady state', () => {
    const clock = at(0, {
      onSegmentChange: () => {},
      onPhaseChange: () => {},
    });
    for (let i = 0; i < 2_000; i++) clock.update(0.5);

    // JSC's live object count after a full GC is exact, where
    // `process.memoryUsage().heapUsed` did not move for 20 000 leaked objects.
    Bun.gc(true);
    const objectsBefore = heapStats().objectCount;
    const bytesBefore = heapStats().heapSize;
    for (let i = 0; i < 20_000; i++) clock.update(0.5);
    Bun.gc(true);
    const objects = heapStats().objectCount - objectsBefore;
    const bytes = heapStats().heapSize - bytesBefore;

    // One object kept per update would retain 20 000.
    expect(objects).toBeLessThan(2_000);
    expect(bytes).toBeLessThan(256 * 1024);
    expect(clock.day).toBeGreaterThan(2);
  });
});

// Counts the objects an update creates, collected or not.
describe('createGameClock — allocation', () => {
  it('update allocates nothing, across segment and phase changes', () => {
    let segmentChanges = 0;
    let phaseChanges = 0;
    const clock = at(0, {
      onSegmentChange: () => {
        segmentChanges++;
      },
      onPhaseChange: () => {
        phaseChanges++;
      },
    });
    const update = (): void => clock.update(0.5);
    for (let i = 0; i < 2_000; i++) update();
    segmentChanges = 0;
    phaseChanges = 0;

    expect(countAllocations(update, 2_000)).toBe(0);
    // The measured updates crossed both kinds of boundary, so the callbacks' paths were measured.
    expect(segmentChanges).toBeGreaterThan(0);
    expect(phaseChanges).toBeGreaterThan(0);
  });
});
