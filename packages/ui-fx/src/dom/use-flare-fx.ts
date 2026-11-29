import { type RefObject, useRef } from 'react';
import type { PresetRef } from '../core/registry';
import type { FlareElementHandle } from '../runtime/element';

type FxControls = Pick<FlareElementHandle, 'play' | 'prepare' | 'swap'>;

export interface FlareFx<E extends Element = HTMLElement> {
  /** Put this on the Flare component to control. */
  ref: RefObject<E | null>;
  /**
   * Play a preset on the element in the exit direction. Resolves with whether it ran to its end;
   * `false` at once when the ref is on no mounted Flare component, or the element is exiting.
   */
  play(p: PresetRef): Promise<boolean>;
  /** Measure and capture now, for the next snapshot effect. Resolves with whether a capture is held. */
  prepare(): Promise<boolean>;
  /**
   * Animate a change of the element's content. `update` makes the change, by setting state for
   * one, and is called exactly once. Resolves with whether the animation ran to its end.
   *
   * A live preset plays as an exit, then `update` is called, then it plays as an enter; a `flip`
   * enters from the opposite angle, so the turn goes on one way. A snapshot preset such as `iris`
   * draws a capture of the old content over the element, calls `update` after that first frame,
   * and plays as an exit over the new content. The element itself is never hidden.
   *
   * A swap asked for while another runs waits for it. `update` is called at once, and the swap
   * resolves `false`, when the element cannot be captured, the ref is on no mounted Flare
   * component, or the element is exiting.
   */
  swap(update: () => void, preset: PresetRef): Promise<boolean>;
}

// Host element → the controls of the Flare component that renders it.
const controls = /* @__PURE__ */ new WeakMap<object, FxControls>();

/** Make `host` controllable through `useFlareFx`. Returns the function that undoes it. */
export function bindFlareFx(host: object, handle: FxControls): () => void {
  controls.set(host, handle);
  return () => {
    if (controls.get(host) === handle) controls.delete(host);
  };
}

/**
 * Imperative effects on one Flare component: `<FlareDiv ref={fx.ref} />`, then `fx.play(preset)`.
 * `E` is the element the component renders, as with `useRef`: `useFlareFx<HTMLDivElement>()`.
 */
export function useFlareFx<E extends Element = HTMLElement>(): FlareFx<E> {
  const ref = useRef<E>(null);
  const fx = useRef<FlareFx<E> | null>(null);
  fx.current ??= {
    ref,
    play(p) {
      const bound = ref.current === null ? undefined : controls.get(ref.current);
      return bound === undefined ? Promise.resolve(false) : bound.play(p);
    },
    prepare() {
      const bound = ref.current === null ? undefined : controls.get(ref.current);
      return bound === undefined ? Promise.resolve(false) : bound.prepare();
    },
    swap(update, preset) {
      const bound = ref.current === null ? undefined : controls.get(ref.current);
      if (bound !== undefined) return bound.swap(update, preset);
      update();
      return Promise.resolve(false);
    },
  };
  return fx.current;
}
