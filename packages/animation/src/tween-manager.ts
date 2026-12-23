import type { Tween } from './tween.js';
import { updateTween } from './tween.js';

/**
 * Manages a collection of active tweens.
 * Automatically removes completed tweens (or advances to chained tweens).
 */
export interface TweenManager {
  /** Active tweens. */
  readonly tweens: Tween[];
}

/** Create a new TweenManager. */
export function createTweenManager(): TweenManager {
  return { tweens: [] };
}

/** Add a tween to the manager. */
export function addTween(mgr: TweenManager, tw: Tween): void {
  (mgr.tweens as Tween[]).push(tw);
}

/**
 * Update all managed tweens by dt seconds.
 * Completed tweens are removed; chained tweens replace completed ones.
 * An `onComplete` callback may call `clearTweens` and `addTween` on this manager. A tween it adds
 * is updated in the same call, unless it cleared the manager first: the update ends there, and
 * what it added after the clear is first updated by the next call.
 */
export function updateTweens(mgr: TweenManager, dt: number): void {
  const tweens = mgr.tweens as Tween[];
  let i = 0;
  while (i < tweens.length) {
    const tw: Tween = tweens[i]!;
    updateTween(tw, dt);
    if (tw.done) {
      // onComplete cleared the manager: the slot holds a tween added since, or nothing. Stopping
      // here starts every tween added after the clear on the next call, whatever slot it landed in.
      if (tweens[i] !== tw) return;
      if (tw.next) {
        // Replace with chained tween
        tweens[i] = tw.next;
        i++;
      } else {
        // Swap-remove
        tweens[i] = tweens[tweens.length - 1]!;
        tweens.pop();
      }
    } else {
      i++;
    }
  }
}

/** Remove all tweens. */
export function clearTweens(mgr: TweenManager): void {
  (mgr.tweens as Tween[]).length = 0;
}
