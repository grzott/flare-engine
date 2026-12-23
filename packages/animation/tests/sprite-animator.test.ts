import { describe, expect, it } from 'bun:test';
import type { SpriteSheet } from '@flare-engine/assets';
import { addAnimation } from '@flare-engine/assets';
import {
  createSpriteAnimator,
  getCurrentFrame,
  pauseAnimation,
  playAnimation,
  resumeAnimation,
  stopAnimation,
  updateAnimator,
} from '../src/sprite-animator.js';

function makeSheet(): SpriteSheet {
  const frames = [
    { name: 'walk_0', x: 0, y: 0, w: 32, h: 32 },
    { name: 'walk_1', x: 32, y: 0, w: 32, h: 32 },
    { name: 'walk_2', x: 64, y: 0, w: 32, h: 32 },
    { name: 'idle_0', x: 0, y: 32, w: 32, h: 32 },
  ];
  const animations = new Map([
    ['walk', { name: 'walk', frameIndices: [0, 1, 2], frameDuration: 0.1, loop: true }],
    ['die', { name: 'die', frameIndices: [0, 1, 2], frameDuration: 0.1, loop: false }],
  ]);
  return {
    frames,
    frameMap: new Map(frames.map((f, i) => [f.name, i])),
    animations,
  };
}

describe('SpriteAnimator', () => {
  it('starts with no animation', () => {
    const state = createSpriteAnimator(makeSheet());
    expect(state.currentAnimation).toBeNull();
    expect(getCurrentFrame(state)).toBeNull();
  });

  it('plays an animation', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');
    expect(state.currentAnimation).toBe('walk');
    expect(state.frameIndex).toBe(0);
    expect(getCurrentFrame(state)!.name).toBe('walk_0');
  });

  it('advances frames over time', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');

    updateAnimator(state, 0.05); // Halfway through frame 0
    expect(state.frameIndex).toBe(0);

    updateAnimator(state, 0.06); // Past frame 0 duration (0.11 total)
    expect(state.frameIndex).toBe(1);
    expect(getCurrentFrame(state)!.name).toBe('walk_1');
  });

  it('loops back to frame 0', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');

    updateAnimator(state, 0.35); // 3.5 frames of a 3-frame loop
    expect(state.frameIndex).toBe(0);
    expect(getCurrentFrame(state)!.name).toBe('walk_0');
    expect(state.finished).toBe(false);
  });

  it('keeps advancing past frame 0 after the loop wraps', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');

    updateAnimator(state, 0.45); // 4.5 frames of a 3-frame loop
    expect(state.frameIndex).toBe(1);
    expect(getCurrentFrame(state)!.name).toBe('walk_1');
    expect(state.finished).toBe(false);
  });

  it('non-looping animation finishes on last frame', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'die');

    updateAnimator(state, 0.35); // Past all 3 frames
    expect(state.finished).toBe(true);
    expect(state.frameIndex).toBe(2);
    expect(getCurrentFrame(state)!.name).toBe('walk_2');
  });

  it('does not advance when paused', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');
    pauseAnimation(state);

    updateAnimator(state, 1.0);
    expect(state.frameIndex).toBe(0);
  });

  it('resumes after pause', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');
    pauseAnimation(state);
    resumeAnimation(state);

    updateAnimator(state, 0.15);
    expect(state.frameIndex).toBe(1);
  });

  it('stop clears the animation', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');
    updateAnimator(state, 0.15);
    stopAnimation(state);

    expect(state.currentAnimation).toBeNull();
    expect(state.frameIndex).toBe(0);
    expect(getCurrentFrame(state)).toBeNull();
  });

  it('play resets if called on already playing animation', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');
    updateAnimator(state, 0.15);
    expect(state.frameIndex).toBe(1);

    playAnimation(state, 'walk');
    expect(state.frameIndex).toBe(0);
    expect(state.elapsed).toBe(0);
  });

  it('ignores play of non-existent animation', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'nonexistent');
    expect(state.currentAnimation).toBeNull();
  });

  it('updateAnimator returns current frame', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'walk');
    const frame = updateAnimator(state, 0.05);
    expect(frame).not.toBeNull();
    expect(frame!.name).toBe('walk_0');
  });

  it('updateAnimator returns null with no animation', () => {
    const state = createSpriteAnimator(makeSheet());
    expect(updateAnimator(state, 0.1)).toBeNull();
  });

  it.each([0, -1])('throws when frameDuration is %d', (frameDuration) => {
    const sheet = makeSheet();
    addAnimation(sheet, 'bad', [0], frameDuration);
    const state = createSpriteAnimator(sheet);
    playAnimation(state, 'bad');
    expect(() => updateAnimator(state, 0.016)).toThrow('updateAnimator: frameDuration must be > 0');
  });

  it('throws when frameDuration is NaN', () => {
    const sheet = makeSheet();
    sheet.animations.set('bad', {
      name: 'bad',
      frameIndices: [0],
      frameDuration: Number.NaN,
      loop: true,
    });
    const state = createSpriteAnimator(sheet);
    playAnimation(state, 'bad');
    expect(() => updateAnimator(state, 0.016)).toThrow('updateAnimator: frameDuration must be > 0');
  });

  it.each([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN])(
    'ignores a dt of %d on a looping animation',
    (dt) => {
      const state = createSpriteAnimator(makeSheet());
      playAnimation(state, 'walk');
      updateAnimator(state, 0.15);
      expect(updateAnimator(state, dt)!.name).toBe('walk_1');
      expect(state.elapsed).toBeCloseTo(0.05, 10);
      expect(updateAnimator(state, 0.1)!.name).toBe('walk_2');
    },
  );

  it.each([Number.NEGATIVE_INFINITY, Number.NaN])(
    'ignores a dt of %d on a non-looping animation',
    (dt) => {
      const state = createSpriteAnimator(makeSheet());
      playAnimation(state, 'die');
      expect(updateAnimator(state, dt)!.name).toBe('walk_0');
      expect(updateAnimator(state, 0.1)!.name).toBe('walk_1');
      expect(state.finished).toBe(false);
    },
  );

  it('ends a non-looping animation on its last frame for an infinite dt', () => {
    const state = createSpriteAnimator(makeSheet());
    playAnimation(state, 'die');
    expect(updateAnimator(state, Number.POSITIVE_INFINITY)!.name).toBe('walk_2');
    expect(state.finished).toBe(true);
  });
});
