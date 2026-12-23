import { describe, expect, it } from 'bun:test';
import { Music } from '../src/music.js';
import { SFXPool } from '../src/sfx-pool.js';
import { mockBuffer } from './support/audio-mocks.js';
import {
  createTimelineContext,
  RENDER_QUANTUM,
  type TimelineContext,
  type TimelineContextOptions,
} from './support/timeline-mocks.js';

const NOW = 10;
const FRAME = 1 / 60;

const MODES: [label: string, options: TimelineContextOptions][] = [
  ['Web Audio', { mode: 'web' }],
  ['Web Audio without cancelAndHoldAtTime', { mode: 'web', cancelAndHoldAtTime: false }],
  ['native react-native-audio-api', { mode: 'native' }],
];

/** One param of a playing sound: `set` is the call under test, `read` the value the param has now. */
interface Subject {
  set(value: number, rampSeconds?: number): void;
  read(): number | undefined;
}

function sfxHandle(rig: TimelineContext): {
  volume: Subject;
  rate: Subject;
} {
  const pool = new SFXPool();
  pool.connect(rig.ctx, rig.output);
  pool.register('a', mockBuffer());
  const handle = pool.play('a', { loop: true });
  if (!handle) throw new Error('the pool did not play');
  return {
    volume: { set: handle.setVolume, read: () => rig.gains[0]?.gain.value },
    rate: { set: handle.setRate, read: () => rig.sources[0]?.playbackRate?.value },
  };
}

function connectedMusic(rig: TimelineContext): Music {
  const music = new Music();
  music.connect(rig.ctx, rig.output);
  music.register('a', mockBuffer());
  music.register('b', mockBuffer());
  return music;
}

function musicTrack(rig: TimelineContext): { volume: Subject; rate: Subject } {
  const music = connectedMusic(rig);
  music.play('a');
  return {
    volume: {
      set: (value, rampSeconds) => music.setVolume(value, rampSeconds),
      read: () => rig.gains[0]?.gain.value,
    },
    rate: {
      set: (value, rampSeconds) => music.setRate(value, rampSeconds),
      read: () => rig.sources[0]?.playbackRate?.value,
    },
  };
}

const SUBJECTS: [label: string, create: (rig: TimelineContext) => Subject][] = [
  ['SFXHandle.setVolume', (rig) => sfxHandle(rig).volume],
  ['SFXHandle.setRate', (rig) => sfxHandle(rig).rate],
  ['Music.setVolume', (rig) => musicTrack(rig).volume],
  ['Music.setRate', (rig) => musicTrack(rig).rate],
];

describe.each(MODES)('final value of a param, %s', (_mode, options) => {
  function createRig(): TimelineContext {
    return createTimelineContext({ ...options, currentTime: NOW });
  }

  describe.each(SUBJECTS)('%s', (_subject, createSubject) => {
    it('a new ramp on every frame ends at the last target', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      for (let frame = 0; frame < 30; frame++) {
        subject.set(frame === 29 ? 0.8 : 0.3 + (frame % 5) * 0.1, 0.5);
        rig.advance(FRAME);
      }
      rig.advance(1);

      expect(subject.read()).toBeCloseTo(0.8, 9);
    });

    it('an assignment after a finished ramp stays', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.8, 0.5);
      rig.advance(1);
      expect(subject.read()).toBeCloseTo(0.8, 9);

      subject.set(0.3);
      rig.advance(RENDER_QUANTUM);
      expect(subject.read()).toBeCloseTo(0.3, 9);
      rig.advance(1);
      expect(subject.read()).toBeCloseTo(0.3, 9);
    });

    it('a shorter ramp during a longer one ends at its own target and stays there', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.8, 2);
      rig.advance(0.5);
      expect(subject.read()).toBeCloseTo(0.95, 9);

      subject.set(0.2, 0.25);
      rig.advance(0.5);
      expect(subject.read()).toBeCloseTo(0.2, 9);
      // Past the end the longer ramp had.
      rig.advance(2);
      expect(subject.read()).toBeCloseTo(0.2, 9);
    });

    it('a shorter ramp during a longer one starts from the value the longer one had reached', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.8, 2);
      rig.advance(0.5);
      subject.set(0.2, 0.5);
      rig.advance(0.25);

      expect(subject.read()).toBeCloseTo((0.95 + 0.2) / 2, 9);
    });

    it('an assignment during a ramp stays', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.8, 2);
      rig.advance(0.5);

      subject.set(0.3);
      rig.advance(RENDER_QUANTUM);
      expect(subject.read()).toBeCloseTo(0.3, 9);
      rig.advance(3);
      expect(subject.read()).toBeCloseTo(0.3, 9);
    });

    it('a ramp and an assignment at the same time end at the assignment', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.8, 2);
      subject.set(0.3);
      rig.advance(3);

      expect(subject.read()).toBeCloseTo(0.3, 9);
    });

    it('a ramp and an assignment one render apart end at the assignment', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.8, 2);
      rig.advance(RENDER_QUANTUM);
      subject.set(0.3);
      rig.advance(3);

      expect(subject.read()).toBeCloseTo(0.3, 9);
    });

    it('a new ramp during a running one starts at the value reached, from the first render after the call', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0, 4);
      rig.advance(1);
      expect(subject.read()).toBeCloseTo(0.75, 9);

      subject.set(0.5, 0.25);
      // No time passes: this is the render that starts at the clock the call read.
      rig.advance(0);
      expect(subject.read()).toBeCloseTo(0.75, 9);
      rig.advance(0.125);
      expect(subject.read()).toBeCloseTo(0.625, 9);
    });

    it('an assignment during a running ramp is the value from the first render after the call', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0, 4);
      rig.advance(1);

      subject.set(0.3);
      rig.advance(0);
      expect(subject.read()).toBeCloseTo(0.3, 9);
      rig.advance(RENDER_QUANTUM);
      expect(subject.read()).toBeCloseTo(0.3, 9);
    });

    it('an assignment and a ramp at the same time end at the ramp target', () => {
      const rig = createRig();
      const subject = createSubject(rig);
      subject.set(0.3);
      subject.set(0.8, 2);
      rig.advance(1);
      expect(subject.read()).toBeCloseTo(0.55, 9);
      rig.advance(2);

      expect(subject.read()).toBeCloseTo(0.8, 9);
    });
  });

  describe('Music.crossfadeTo', () => {
    it.each([
      ['an assignment', undefined],
      ['a ramp', 0.25],
    ])('%s by setVolume during the fade-in ends at its value', (_label, rampSeconds) => {
      const rig = createRig();
      const music = connectedMusic(rig);
      music.play('a');
      rig.advance(1);
      music.crossfadeTo('b', 2);
      rig.advance(0.5);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(0.25, 9);

      music.setVolume(0.4, rampSeconds);
      rig.advance(0.5);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(0.4, 9);
      // Past the end the fade-in had.
      rig.advance(3);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(0.4, 9);
      // The outgoing track is not touched.
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0, 9);
    });

    it('a crossfadeTo during a setVolume ramp fades the outgoing track to 0', () => {
      const rig = createRig();
      const music = connectedMusic(rig);
      music.play('a');
      music.setVolume(0.5, 4);
      rig.advance(1);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0.875, 9);

      music.crossfadeTo('b', 1);
      rig.advance(0.5);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0.4375, 9);
      rig.advance(0.5);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0, 9);
      // Past the end the setVolume ramp had.
      rig.advance(4);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0, 9);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(1, 9);
    });

    it('a crossfadeTo during a setVolume ramp starts the fade-out at the volume reached, from the first render after the call', () => {
      const rig = createRig();
      const music = connectedMusic(rig);
      music.play('a');
      music.setVolume(0, 4);
      rig.advance(1);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0.75, 9);

      music.crossfadeTo('b', 1);
      rig.advance(0);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0.75, 9);
    });

    it('a second crossfadeTo during the fade-in fades that track out from the value it had reached', () => {
      const rig = createRig();
      const music = connectedMusic(rig);
      music.play('a');
      music.crossfadeTo('b', 2);
      rig.advance(1);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(0.5, 9);

      music.crossfadeTo('a', 1);
      rig.advance(0.5);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(0.25, 9);
      rig.advance(3);
      expect(rig.gains[1]?.gain.value).toBeCloseTo(0, 9);
      expect(rig.gains[2]?.gain.value).toBeCloseTo(1, 9);
    });
  });
});

describe.each(MODES)(
  'a call right after crossfadeTo, before anything rendered, %s',
  (_mode, options) => {
    it('setVolume ramps the incoming track up from silence', () => {
      const rig = createTimelineContext({ ...options, currentTime: NOW });
      const music = connectedMusic(rig);
      music.crossfadeTo('b', 2);
      music.setVolume(0.5, 2);
      rig.advance(FRAME);
      expect(rig.gains[0]?.gain.value).toBeLessThan(0.02);
      rig.advance(3);
      expect(rig.gains[0]?.gain.value).toBeCloseTo(0.5, 5);
    });

    it('a second crossfadeTo fades out from silence the track that was fading in', () => {
      const rig = createTimelineContext({ ...options, currentTime: NOW });
      const music = connectedMusic(rig);
      music.crossfadeTo('a', 2);
      music.crossfadeTo('b', 2);
      rig.advance(FRAME);
      expect(rig.gains[0]?.gain.value).toBeLessThan(0.02);
    });
  },
);
