import { describe, expect, it } from 'bun:test';
import { chainTween, tween } from '../src/tween.js';
import { addTween, clearTweens, createTweenManager, updateTweens } from '../src/tween-manager.js';

describe('TweenManager', () => {
  it('starts empty', () => {
    const mgr = createTweenManager();
    expect(mgr.tweens.length).toBe(0);
  });

  it('adds tweens', () => {
    const mgr = createTweenManager();
    addTween(mgr, tween(0, 100, 1));
    addTween(mgr, tween(0, 50, 2));
    expect(mgr.tweens.length).toBe(2);
  });

  it('updates all tweens', () => {
    const mgr = createTweenManager();
    const t1 = tween(0, 100, 1);
    const t2 = tween(0, 200, 2);
    addTween(mgr, t1);
    addTween(mgr, t2);
    updateTweens(mgr, 0.5);
    expect(t1.value).toBeCloseTo(50);
    expect(t2.value).toBeCloseTo(50);
  });

  it('removes completed tweens', () => {
    const mgr = createTweenManager();
    addTween(mgr, tween(0, 100, 1));
    addTween(mgr, tween(0, 200, 2));
    updateTweens(mgr, 1.5);
    // First tween should be done and removed
    expect(mgr.tweens.length).toBe(1);
    expect(mgr.tweens[0]!.value).toBeCloseTo(150);
  });

  it('replaces completed tween with chained tween', () => {
    const mgr = createTweenManager();
    const t1 = tween(0, 100, 1);
    const t2 = tween(100, 200, 1);
    chainTween(t1, t2);
    addTween(mgr, t1);
    // Complete the first tween
    updateTweens(mgr, 1.0);
    // t1 should be replaced by t2
    expect(mgr.tweens.length).toBe(1);
    expect(mgr.tweens[0]).toBe(t2);
  });

  it('updateTweens follows a chained tween on later updates', () => {
    const mgr = createTweenManager();
    const t1 = tween(0, 100, 1);
    const t2 = tween(100, 200, 1);
    chainTween(t1, t2);
    addTween(mgr, t1);
    updateTweens(mgr, 1.0);
    expect(t2.elapsed).toBe(0);
    updateTweens(mgr, 0.5);
    expect(t2.value).toBeCloseTo(150);
    updateTweens(mgr, 0.5);
    expect(t2.done).toBe(true);
    expect(mgr.tweens.length).toBe(0);
  });

  it('clears all tweens', () => {
    const mgr = createTweenManager();
    addTween(mgr, tween(0, 100, 1));
    addTween(mgr, tween(0, 200, 2));
    clearTweens(mgr);
    expect(mgr.tweens.length).toBe(0);
  });

  it('handles all tweens completing at once', () => {
    const mgr = createTweenManager();
    addTween(mgr, tween(0, 100, 1));
    addTween(mgr, tween(0, 200, 1));
    updateTweens(mgr, 1.0);
    expect(mgr.tweens.length).toBe(0);
  });

  it('handles empty update gracefully', () => {
    const mgr = createTweenManager();
    updateTweens(mgr, 1.0);
    expect(mgr.tweens.length).toBe(0);
  });

  it('survives a completion callback that clears the manager', () => {
    const mgr = createTweenManager();
    const fade = tween(0, 1, 0.5);
    fade.onComplete = () => clearTweens(mgr);
    addTween(mgr, tween(0, 1, 10));
    addTween(mgr, tween(0, 1, 10));
    addTween(mgr, fade);
    updateTweens(mgr, 1);
    expect(mgr.tweens).toEqual([]);
    expect(() => updateTweens(mgr, 1)).not.toThrow();
  });

  it('does not put a chained tween back after its callback cleared the manager', () => {
    const mgr = createTweenManager();
    const first = tween(0, 1, 0.5);
    const second = tween(1, 2, 1);
    chainTween(first, second);
    first.onComplete = () => clearTweens(mgr);
    addTween(mgr, tween(0, 1, 10));
    addTween(mgr, first);
    updateTweens(mgr, 1);
    expect(mgr.tweens).toEqual([]);
    expect(() => updateTweens(mgr, 1)).not.toThrow();
    expect(second.elapsed).toBe(0);
  });

  it.each([
    ['first', 0],
    ['last', 1],
  ])('keeps a tween added after a clear in the callback of the %s tween', (_label, index) => {
    const mgr = createTweenManager();
    const fade = tween(0, 1, 0.5);
    const other = tween(0, 1, 10);
    const intro = tween(0, 100, 10);
    fade.onComplete = () => {
      clearTweens(mgr);
      addTween(mgr, intro);
    };
    addTween(mgr, index === 0 ? fade : other);
    addTween(mgr, index === 0 ? other : fade);
    updateTweens(mgr, 1);
    expect(mgr.tweens).toEqual([intro]);
    expect(intro.elapsed).toBe(0);
    expect(other.elapsed).toBe(index === 0 ? 0 : 1);
    updateTweens(mgr, 1);
    expect(mgr.tweens).toEqual([intro]);
    expect(intro.elapsed).toBe(1);
  });

  it.each([0, 1, 2])(
    'starts every tween added after a clear on the next call (completing tween at index %i)',
    (index) => {
      const mgr = createTweenManager();
      const added = [tween(0, 100, 10), tween(0, 100, 10), tween(0, 100, 10)];
      for (let i = 0; i < 3; i++) {
        const tw = tween(0, 1, i === index ? 0.5 : 10);
        if (i === index) {
          tw.onComplete = () => {
            clearTweens(mgr);
            for (const a of added) addTween(mgr, a);
          };
        }
        addTween(mgr, tw);
      }
      updateTweens(mgr, 1);
      expect(mgr.tweens).toEqual(added);
      expect(added.map((a) => a.elapsed)).toEqual([0, 0, 0]);
      updateTweens(mgr, 1);
      expect(added.map((a) => a.elapsed)).toEqual([1, 1, 1]);
    },
  );

  it.each([0, 1, 2])(
    'updates a tween added by a callback that did not clear in the same call (completing tween at index %i)',
    (index) => {
      const mgr = createTweenManager();
      const added = tween(0, 100, 10);
      for (let i = 0; i < 3; i++) {
        const tw = tween(0, 1, i === index ? 0.5 : 10);
        if (i === index) tw.onComplete = () => addTween(mgr, added);
        addTween(mgr, tw);
      }
      updateTweens(mgr, 1);
      expect(mgr.tweens.length).toBe(3);
      expect(added.elapsed).toBe(1);
    },
  );
});
