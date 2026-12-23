import type { AudioContextLike } from './audio-manager.js';

/**
 * The part of an event target that `resumeOnFirstGesture` uses. A browser's
 * `document`, `window` and elements fit.
 */
export interface GestureTargetLike {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

// A browser starts a context only for some of these, depending on the pointer: a touch
// counts when it lifts, a mouse button when it goes down.
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'] as const;

function noop(): void {}

/**
 * Resumes a suspended context on the visitor's first click, tap or key press. A
 * browser keeps an `AudioContext` suspended until then.
 *
 * - `target` is where the gestures are listened for, usually `document`. It is an
 *   argument because this package refers to no DOM global.
 * - On a context that is not suspended it adds no listener and returns a function
 *   that does nothing.
 * - The listeners are removed once the context is running. A gesture after which
 *   the context is still suspended, or whose `resume()` rejects, leaves them in
 *   place for the next one.
 * - Returns the teardown, which removes the listeners. Calling it again does nothing.
 */
export function resumeOnFirstGesture(ctx: AudioContextLike, target: GestureTargetLike): () => void {
  if (ctx.state !== 'suspended') return noop;

  let listening = true;
  const teardown = (): void => {
    if (!listening) return;
    listening = false;
    for (const type of GESTURES) target.removeEventListener(type, onGesture);
  };
  const settle = (): void => {
    if (ctx.state !== 'suspended') teardown();
  };
  const onGesture = (): void => {
    if (!listening) return;
    if (ctx.state !== 'suspended') {
      teardown();
      return;
    }
    ctx.resume().then(settle, noop);
  };

  for (const type of GESTURES) target.addEventListener(type, onGesture);
  return teardown;
}
