import { type ComponentRef, type RefObject, useRef } from 'react';
import type { View } from 'react-native';
import type { PresetRef } from '../core/registry';
import type { FlareElementHandle } from '../runtime/element';

type FxControls = Pick<FlareElementHandle, 'play' | 'prepare' | 'swap'>;

export interface FlareFx {
  /** Put this on the Flare component to control. */
  ref: RefObject<ComponentRef<typeof View> | null>;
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

// Host view → the controls of the Flare component that renders it.
const controls = /* @__PURE__ */ new WeakMap<object, FxControls>();

/** Make `host` controllable through `useFlareFx`. Returns the function that undoes it. */
export function bindFlareFx(host: object, handle: FxControls): () => void {
  controls.set(host, handle);
  return () => {
    if (controls.get(host) === handle) controls.delete(host);
  };
}

/** Imperative effects on one Flare component: `<FlareView ref={fx.ref} />`, then `fx.play(preset)`. */
export function useFlareFx(): FlareFx {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const fx = useRef<FlareFx | null>(null);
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
