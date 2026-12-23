import { describe, expect, test } from 'bun:test';
import { GameLoop } from '@flare-engine/core';
import { createSnapshotRingBuffer } from '../src/ring-buffer.js';
import {
  dropEndedPause,
  handOverOwnedPause,
  releaseOwnedPause,
  TimeScrubber,
} from '../src/time-scrubber.js';

describe('TimeScrubber', () => {
  test('pause / resume toggle clock timescale', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    expect(scrub.paused).toBe(false);
    scrub.pause();
    expect(scrub.paused).toBe(true);
    expect(loop.clock.timescale).toBe(0);
    scrub.resume();
    expect(scrub.paused).toBe(false);
    expect(loop.clock.timescale).toBe(1);
  });

  test('step is consumed once', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    expect(scrub.consumeStep()).toBe(false);
    scrub.step();
    expect(scrub.consumeStep()).toBe(true);
    expect(scrub.consumeStep()).toBe(false);
  });

  test('resume discards a pending step', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    scrub.pause();
    scrub.step();
    scrub.resume();
    expect(scrub.consumeStep()).toBe(false);
  });

  test('available tracks the buffer length, up to its capacity', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(2, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    expect(scrub.available).toBe(0);
    buffer.capture();
    expect(scrub.available).toBe(1);
    buffer.capture();
    buffer.capture();
    expect(scrub.available).toBe(2);
    buffer.reset();
    expect(scrub.available).toBe(0);
  });

  test('rewind(0) pauses on the latest snapshot without entering scrub state', () => {
    const loop = new GameLoop();
    let n = 0;
    const buffer = createSnapshotRingBuffer<number>(4, () => ++n);
    buffer.capture();
    buffer.capture();
    const restored: number[] = [];
    const scrub = new TimeScrubber<number>({
      loop,
      buffer,
      restore: (s) => {
        restored.push(s);
      },
    });

    expect(scrub.rewind(0)).toBe(2);
    expect(restored).toEqual([2]);
    expect(scrub.paused).toBe(true);
    expect(loop.clock.timescale).toBe(0);
    expect(scrub.scrubbing).toBe(false);
    expect(scrub.scrubOffset).toBe(0);
  });

  test('rewind pauses and restores snapshot via callback', () => {
    const loop = new GameLoop();
    let n = 0;
    const buffer = createSnapshotRingBuffer<number>(4, () => ++n);
    buffer.capture(); // 1
    buffer.capture(); // 2
    buffer.capture(); // 3

    const holder: { value: number | null } = { value: null };
    const scrub = new TimeScrubber<number>({
      loop,
      buffer,
      restore: (s) => {
        holder.value = s;
      },
    });

    expect(scrub.rewind(2)).toBe(1);
    expect(holder.value).toBe(1);
    expect(scrub.paused).toBe(true);
    expect(scrub.scrubbing).toBe(true);
    expect(scrub.scrubOffset).toBe(2);
  });

  test('rewind on empty buffer returns null', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer<number>(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    expect(scrub.rewind(0)).toBeNull();
    expect(scrub.paused).toBe(false);
  });

  test('rewind clamps to available history', () => {
    const loop = new GameLoop();
    let n = 0;
    const buffer = createSnapshotRingBuffer<number>(4, () => ++n);
    buffer.capture();
    buffer.capture();
    const holder: { value: number | null } = { value: null };
    const scrub = new TimeScrubber<number>({
      loop,
      buffer,
      restore: (s) => {
        holder.value = s;
      },
    });
    // Only 2 snapshots available; asking for 999 clamps to oldest (1).
    expect(scrub.rewind(999)).toBe(1);
    expect(holder.value).toBe(1);
  });

  test('resume clears scrub state', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer<number>(4, () => 1);
    buffer.capture();
    buffer.capture();
    const scrub = new TimeScrubber<number>({ loop, buffer });
    scrub.rewind(1);
    expect(scrub.scrubbing).toBe(true);
    scrub.resume();
    expect(scrub.scrubbing).toBe(false);
    expect(scrub.paused).toBe(false);
  });

  test('rejects invalid framesAgo', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer<number>(4, () => 1);
    buffer.capture();
    const scrub = new TimeScrubber<number>({ loop, buffer });
    expect(scrub.rewind(-1)).toBeNull();
    expect(scrub.rewind(Number.NaN)).toBeNull();
    expect(scrub.rewind(Number.POSITIVE_INFINITY)).toBeNull();
  });

  test('resume restores an active slow-motion timescale (not 1)', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    loop.clock.timescale = 0.5; // slow-mo active before pausing
    scrub.pause();
    expect(loop.clock.timescale).toBe(0);
    scrub.resume();
    // Pre-fix resume() hardcoded 1 → this would be 1, clobbering the slow-mo.
    expect(loop.clock.timescale).toBe(0.5);
  });

  test('double pause keeps the saved speed (does not freeze on resume)', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    loop.clock.timescale = 0.5;
    scrub.pause(); // saves 0.5, timescale → 0
    scrub.pause(); // already 0 → guard skips saving 0
    scrub.resume();
    // Without the `!== 0` guard the second pause would save 0 and freeze here.
    expect(loop.clock.timescale).toBe(0.5);
  });

  test('rewind then resume returns to the pre-rewind slow-motion speed', () => {
    const loop = new GameLoop();
    let n = 0;
    const buffer = createSnapshotRingBuffer<number>(4, () => ++n);
    buffer.capture();
    buffer.capture();
    const scrub = new TimeScrubber<number>({ loop, buffer });
    loop.clock.timescale = 0.5;
    scrub.rewind(1); // calls pause() internally → saves 0.5
    expect(loop.clock.timescale).toBe(0);
    scrub.resume();
    expect(loop.clock.timescale).toBe(0.5);
  });

  test('resume while the loop is running leaves the live timescale alone', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    scrub.pause();
    scrub.resume(); // saved speed is now 1

    loop.clock.timescale = 0.3; // the game enters slow motion on its own
    scrub.step();
    scrub.resume();

    expect(loop.clock.timescale).toBe(0.3);
    // The rest of resume() still applies.
    expect(scrub.consumeStep()).toBe(false);
  });

  test('resume on a never-paused scrubber does not force a running loop to 1', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    loop.clock.timescale = 2;

    scrub.resume();

    expect(loop.clock.timescale).toBe(2);
  });

  test('resume still unpauses a loop the scrubber did not pause, at the saved speed', () => {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer(4, () => 1);
    const scrub = new TimeScrubber({ loop, buffer });
    loop.clock.timescale = 0;

    scrub.resume();

    expect(loop.clock.timescale).toBe(1);
  });
});

describe('releaseOwnedPause', () => {
  function mount() {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer<number>(4, () => 1);
    buffer.capture();
    buffer.capture();
    return { loop, scrub: new TimeScrubber<number>({ loop, buffer }) };
  }

  test("resumes a pause the scrubber's pause() made, at the pre-pause speed", () => {
    const { loop, scrub } = mount();
    loop.clock.timescale = 0.5;
    scrub.pause();

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0.5);
  });

  test('resumes a pause made by rewind() and clears the scrub state', () => {
    const { loop, scrub } = mount();
    scrub.rewind(1);
    expect(scrub.scrubbing).toBe(true);

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(1);
    expect(scrub.scrubbing).toBe(false);
  });

  test('leaves a pause the game made itself', () => {
    const { loop, scrub } = mount();
    loop.clock.timescale = 0;

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0);
  });

  test('leaves a game pause that pause() was called on top of', () => {
    const { loop, scrub } = mount();
    loop.clock.timescale = 0;
    scrub.pause();

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0);
  });

  test('does nothing once resume() has ended the pause', () => {
    const { loop, scrub } = mount();
    scrub.pause();
    scrub.resume();
    loop.clock.timescale = 0; // the game pauses later, on its own

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0);
  });

  test('leaves the loop alone when the game already restarted it', () => {
    const { loop, scrub } = mount();
    scrub.pause();
    loop.clock.timescale = 0.25;

    releaseOwnedPause(scrub);
    expect(loop.clock.timescale).toBe(0.25);

    // The ownership is spent: a later game pause is not undone either.
    loop.clock.timescale = 0;
    releaseOwnedPause(scrub);
    expect(loop.clock.timescale).toBe(0);
  });

  test('is safe to call twice', () => {
    const { loop, scrub } = mount();
    scrub.pause();

    releaseOwnedPause(scrub);
    loop.clock.timescale = 0;
    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0);
  });
});

describe('dropEndedPause', () => {
  function mount() {
    const loop = new GameLoop();
    const buffer = createSnapshotRingBuffer<number>(4, () => 1);
    return { loop, scrub: new TimeScrubber<number>({ loop, buffer }) };
  }

  test('while the loop is still paused the scrubber keeps its pause', () => {
    const { loop, scrub } = mount();
    loop.clock.timescale = 0.5;
    scrub.pause();

    dropEndedPause(scrub);
    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0.5);
  });

  test('once the game has restarted the loop, a later game pause is not released', () => {
    const { loop, scrub } = mount();
    scrub.pause();
    loop.clock.timescale = 1;
    dropEndedPause(scrub);
    loop.clock.timescale = 0;

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0);
  });

  test("a new pause() after that is the scrubber's own again", () => {
    const { loop, scrub } = mount();
    scrub.pause();
    loop.clock.timescale = 0.25;
    dropEndedPause(scrub);
    scrub.pause();

    releaseOwnedPause(scrub);

    expect(loop.clock.timescale).toBe(0.25);
  });
});

describe('handOverOwnedPause', () => {
  function mount() {
    const loop = new GameLoop();
    const make = () =>
      new TimeScrubber<number>({ loop, buffer: createSnapshotRingBuffer<number>(4, () => 1) });
    return { loop, from: make(), to: make() };
  }

  test('the loop stays paused and the new scrubber resumes at the saved speed', () => {
    const { loop, from, to } = mount();
    loop.clock.timescale = 0.5;
    from.pause();

    handOverOwnedPause(from, to);

    expect(loop.clock.timescale).toBe(0);
    to.resume();
    expect(loop.clock.timescale).toBe(0.5);
  });

  test('the pause now belongs to the new scrubber, not to the old one', () => {
    const { loop, from, to } = mount();
    loop.clock.timescale = 0.5;
    from.pause();
    handOverOwnedPause(from, to);

    releaseOwnedPause(from);
    expect(loop.clock.timescale).toBe(0);

    releaseOwnedPause(to);
    expect(loop.clock.timescale).toBe(0.5);
  });

  test('a pause the game made is not handed over', () => {
    const { loop, from, to } = mount();
    loop.clock.timescale = 0;
    from.pause();

    handOverOwnedPause(from, to);
    releaseOwnedPause(to);

    expect(loop.clock.timescale).toBe(0);
  });

  test('a running loop is left running', () => {
    const { loop, from, to } = mount();
    from.pause();
    loop.clock.timescale = 0.25;

    handOverOwnedPause(from, to);

    expect(loop.clock.timescale).toBe(0.25);
  });
});
