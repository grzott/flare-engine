import { describe, expect, it } from 'bun:test';
import type { AudioParamLike } from '../src/audio-manager.js';
import {
  createTimelineContext,
  RENDER_QUANTUM,
  type TimelineContext,
} from './support/timeline-mocks.js';

const NOW = 10;

/** A param at 1 with a ramp to 0 scheduled from `NOW` to `NOW + 4`. */
function rampingParam(rig: TimelineContext): AudioParamLike {
  const param = rig.createParam();
  param.setValueAtTime(1, NOW);
  param.linearRampToValueAtTime(0, NOW + 4);
  return param;
}

describe('timeline fake, Web Audio mode', () => {
  function createRig(): TimelineContext {
    return createTimelineContext({ mode: 'web', currentTime: NOW });
  }

  it('computes a ramp from the event before it and moves the context clock', () => {
    const rig = createRig();
    const param = rampingParam(rig);

    expect(rig.ctx.currentTime).toBe(NOW);
    expect(param.value).toBe(1);
    rig.advance(1);
    expect(rig.now).toBe(NOW + 1);
    expect(rig.ctx.currentTime).toBe(NOW + 1);
    expect(param.value).toBe(0.75);
    rig.advance(3);
    expect(param.value).toBe(0);
    rig.advance(5);
    expect(param.value).toBe(0);
  });

  it('inserts a value scheduled before the end of a running ramp in time order; the ramp still ends at its own target', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    rig.advance(1);
    param.setValueAtTime(0.6, NOW + 2);

    // Up to the new event the value holds at 1: the ramp now starts from that event.
    expect(param.value).toBe(1);
    rig.advance(1);
    expect(param.value).toBe(0.6);
    rig.advance(1);
    expect(param.value).toBeCloseTo(0.3, 12);
    rig.advance(1);
    expect(param.value).toBe(0);
  });

  it('treats param.value = x as setValueAtTime(x, currentTime)', () => {
    const rig = createRig();
    const assigned = rampingParam(rig);
    const scheduled = rampingParam(rig);
    rig.advance(1);
    assigned.value = 0.3;
    scheduled.setValueAtTime(0.3, rig.now);

    expect(assigned.value).toBe(0.3);
    rig.advance(1.5);
    expect(assigned.value).toBeCloseTo(0.15, 12);
    expect(assigned.value).toBe(scheduled.value);
    rig.advance(1.5);
    // The ramp that was running wins: the assignment did not end it.
    expect(assigned.value).toBe(0);
    expect(scheduled.value).toBe(0);
  });

  it('cancelScheduledValues(t) removes every event at or after t, a ramp that ends after t included', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    param.setValueAtTime(0.7, NOW + 6);
    param.setValueAtTime(0.9, NOW + 1);
    rig.advance(2);
    expect(param.value).toBeCloseTo(0.6, 12);

    param.cancelScheduledValues?.(rig.now);

    // The event before t stays, and with the ramp gone the value goes back to it.
    expect(param.value).toBe(0.9);
    rig.advance(2);
    expect(param.value).toBe(0.9);
    rig.advance(3);
    expect(param.value).toBe(0.9);
  });

  it('cancelScheduledValues(t) removes an event at t itself', () => {
    const rig = createRig();
    const param = rig.createParam();
    param.setValueAtTime(0.5, NOW + 1);
    param.setValueAtTime(0.2, NOW + 2);
    param.cancelScheduledValues?.(NOW + 2);
    rig.advance(3);

    expect(param.value).toBe(0.5);
  });

  it('cancelAndHoldAtTime(t) ends the ramp at t with the value it has then', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    param.setValueAtTime(0.7, NOW + 6);
    rig.advance(1);

    param.cancelAndHoldAtTime?.(rig.now);

    expect(param.value).toBe(0.75);
    rig.advance(3);
    expect(param.value).toBe(0.75);
    rig.advance(3);
    expect(param.value).toBe(0.75);
  });

  it('cancelAndHoldAtTime(t) at a later t lets the ramp run until then', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    param.cancelAndHoldAtTime?.(NOW + 2);
    rig.advance(1);
    expect(param.value).toBe(0.75);
    rig.advance(3);

    expect(param.value).toBe(0.5);
  });

  it('cancelAndHoldAtTime(t) with t in the past holds the value the ramp has at the clock', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    rig.advance(1);

    param.cancelAndHoldAtTime?.(rig.now - 0.5);

    expect(param.value).toBe(0.75);
    rig.advance(5);
    expect(param.value).toBe(0.75);
  });

  it('without cancelAndHoldAtTime, as in Firefox, a param has only cancelScheduledValues', () => {
    const rig = createTimelineContext({
      mode: 'web',
      currentTime: NOW,
      cancelAndHoldAtTime: false,
    });
    const param = rampingParam(rig);
    rig.advance(1);

    expect('cancelAndHoldAtTime' in param).toBe(false);
    expect(rig.ctx.createGain().gain.cancelAndHoldAtTime).toBeUndefined();
    param.cancelScheduledValues?.(rig.now);
    rig.advance(3);
    expect(param.value).toBe(1);
  });
});

describe('timeline fake, native react-native-audio-api mode', () => {
  function createRig(): TimelineContext {
    return createTimelineContext({ mode: 'native', currentTime: NOW });
  }

  it('computes a ramp at each render and moves the context clock', () => {
    const rig = createRig();
    const param = rampingParam(rig);

    expect(param.value).toBe(1);
    rig.advance(1);
    expect(rig.ctx.currentTime).toBe(NOW + 1);
    expect(param.value).toBe(0.75);
    rig.advance(3);
    expect(param.value).toBe(0);
    rig.advance(5);
    expect(param.value).toBe(0);
  });

  it('ignores a value scheduled before the end of a running ramp', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    rig.advance(1);
    param.setValueAtTime(0.6, NOW + 2);
    param.linearRampToValueAtTime(0.2, NOW + 3);

    rig.advance(1);
    expect(param.value).toBe(0.5);
    rig.advance(1);
    expect(param.value).toBe(0.25);
    rig.advance(1);
    expect(param.value).toBe(0);
    rig.advance(5);
    expect(param.value).toBe(0);
  });

  it.each([
    ['a setValueAtTime', false],
    ['a ramp', true],
  ])(
    'keeps param.value = x until %s has been taken up, then overwrites it at the next render',
    (_label, ramp) => {
      const rig = createRig();
      const param = rig.createParam();
      param.value = 0.4;
      rig.advance(1);
      expect(param.value).toBe(0.4);

      param.setValueAtTime(ramp ? 0.4 : 0.8, rig.now);
      if (ramp) param.linearRampToValueAtTime(0.8, rig.now + 1);
      rig.advance(2);
      expect(param.value).toBe(0.8);

      param.value = 0.3;
      expect(param.value).toBe(0.3);
      rig.advance(0);
      expect(param.value).toBe(0.8);
    },
  );

  it('takes up one queued event per sample on a gain and one per render on a playbackRate', () => {
    const rig = createRig();
    const gain = rig.ctx.createGain().gain;
    rig.ctx.createBufferSource();
    const playbackRate = rig.sources[0]?.playbackRate;
    if (!playbackRate) throw new Error('the source has no playbackRate');
    for (const param of [gain, playbackRate]) {
      param.setValueAtTime?.(0.2, NOW);
      param.setValueAtTime?.(0.4, NOW + 0.00001);
      param.setValueAtTime?.(0.6, NOW + 0.00002);
    }

    // Two renders: 128 frames from the clock, then one frame at the new clock.
    rig.advance(RENDER_QUANTUM);
    expect(gain.value).toBe(0.6);
    expect(playbackRate.value).toBe(0.4);
    rig.advance(0);
    expect(playbackRate.value).toBe(0.6);
  });

  it('a param created with the rate "sample" takes up one queued event per sample', () => {
    const rig = createRig();
    const perSample = rig.createParam(1, 'sample');
    const perRender = rig.createParam(1);
    for (const param of [perSample, perRender]) {
      param.setValueAtTime(0.2, NOW);
      param.setValueAtTime(0.4, NOW + 0.00001);
      param.setValueAtTime(0.6, NOW + 0.00002);
    }
    rig.advance(RENDER_QUANTUM);

    expect(perSample.value).toBe(0.6);
    expect(perRender.value).toBe(0.4);
  });

  it('computes the first frame of a render at the clock, so an event that ends there is not yet over', () => {
    const rig = createRig();
    const param = rig.createParam();
    param.setValueAtTime(0.2, NOW);
    rig.advance(0);
    expect(param.value).toBe(0.2);

    param.setValueAtTime(0.4, NOW);
    rig.advance(0);
    expect(param.value).toBe(0.2);
    rig.advance(RENDER_QUANTUM);
    expect(param.value).toBe(0.4);
  });

  it('cancelScheduledValues(t) leaves a ramp that already runs alone', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    rig.advance(1);

    param.cancelScheduledValues?.(rig.now);

    rig.advance(1);
    expect(param.value).toBe(0.5);
    rig.advance(2);
    expect(param.value).toBe(0);
  });

  it('makes a call at the start of the next render: cancelScheduledValues(t) throws there, where the library loops forever on a queued ramp that starts before t and ends after it', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    // The frame at the clock takes up the anchor only; the ramp is still queued.
    rig.advance(0);

    expect(() => param.cancelScheduledValues?.(NOW + 1)).not.toThrow();
    expect(() => rig.advance(0)).toThrow(/loop forever/);
  });

  it('cancelScheduledValues(t) removes queued events that start at or after t', () => {
    const rig = createRig();
    const param = rampingParam(rig);

    param.cancelScheduledValues?.(NOW);

    rig.advance(5);
    expect(param.value).toBe(1);
  });

  it('cancelAndHoldAtTime(t) ends the running ramp at t', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    rig.advance(1);

    param.cancelAndHoldAtTime?.(rig.now);
    // The ramp ends here now, so a value scheduled at this time is taken.
    param.setValueAtTime(0.6, rig.now);

    rig.advance(1);
    expect(param.value).toBe(0.6);
    rig.advance(5);
    expect(param.value).toBe(0.6);
  });

  it.each([
    ['a gain', 'sample'],
    ['a playbackRate', 'render'],
  ] as const)(
    'cancelAndHoldAtTime(t) on a running ramp of %s keeps the end value of the ramp, not the value at t',
    (_label, rate) => {
      const rig = createRig();
      const param = rig.createParam(1, rate);
      param.setValueAtTime(1, NOW);
      param.linearRampToValueAtTime(0, NOW + 4);
      rig.advance(1);
      expect(param.value).toBe(0.75);

      param.cancelAndHoldAtTime?.(rig.now);

      rig.advance(0);
      expect(param.value).toBe(0);
      rig.advance(5);
      expect(param.value).toBe(0);
    },
  );

  it('after cancelAndHoldAtTime(t), the frame at t still computes the ramp; a value scheduled at t is taken one frame later', () => {
    const rig = createRig();
    const gain = rig.createParam(1, 'sample');
    const playbackRate = rig.createParam(1, 'render');
    for (const param of [gain, playbackRate]) {
      param.setValueAtTime(1, NOW);
      param.linearRampToValueAtTime(0, NOW + 4);
    }
    rig.advance(1);

    for (const param of [gain, playbackRate]) {
      param.cancelAndHoldAtTime?.(rig.now);
      param.setValueAtTime(0.6, rig.now);
    }

    rig.advance(0);
    expect(gain.value).toBe(0);
    expect(playbackRate.value).toBe(0);
    // The next frame of a gain is in the same render, that of a playbackRate in the next one.
    rig.advance(RENDER_QUANTUM / 2);
    expect(gain.value).toBe(0.6);
    expect(playbackRate.value).toBe(0.6);
  });

  it('after cancelAndHoldAtTime at a time before t, a value scheduled at t is taken by the frame at t', () => {
    const rig = createRig();
    const gain = rig.createParam(1, 'sample');
    const playbackRate = rig.createParam(1, 'render');
    for (const param of [gain, playbackRate]) {
      param.setValueAtTime(1, NOW);
      param.linearRampToValueAtTime(0, NOW + 4);
    }
    rig.advance(1);

    for (const param of [gain, playbackRate]) {
      param.cancelAndHoldAtTime?.(rig.now - 0.0001);
      param.setValueAtTime(0.6, rig.now);
    }

    rig.advance(0);
    expect(gain.value).toBe(0.6);
    expect(playbackRate.value).toBe(0.6);
  });

  it('cancelAndHoldAtTime(t) ends a ramp that is still queued', () => {
    const rig = createRig();
    const param = rampingParam(rig);
    // The frame at the clock takes up the anchor only.
    rig.advance(0);

    param.cancelAndHoldAtTime?.(rig.now);
    param.setValueAtTime(0.6, rig.now);

    rig.advance(5);
    expect(param.value).toBe(0.6);
  });
});

describe('timeline fake, nodes', () => {
  it.each(['web', 'native'] as const)('%s: lists gains and sources in creation order', (mode) => {
    const rig = createTimelineContext({ mode, rate: 1.5 });
    const gain = rig.ctx.createGain();
    rig.ctx.createBufferSource();

    expect(rig.gains[0]).toBe(gain);
    expect(rig.sources).toHaveLength(1);
    expect(gain.gain.value).toBe(1);
    expect(rig.sources[0]?.playbackRate?.value).toBe(1.5);
  });

  it('gives a source a playbackRate with only a value, or none', () => {
    const bare = createTimelineContext({ mode: 'web', playbackRate: 'value', rate: 1.5 });
    bare.ctx.createBufferSource();
    expect(bare.sources[0]?.playbackRate).toEqual({ value: 1.5 });

    const none = createTimelineContext({ mode: 'web', playbackRate: 'none' });
    none.ctx.createBufferSource();
    expect(none.sources[0] && 'playbackRate' in none.sources[0]).toBe(false);
  });
});
