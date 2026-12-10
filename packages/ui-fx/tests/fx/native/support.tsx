import { act, type ReactNode, useLayoutEffect } from 'react';
import type { EffectLayerProps, NativeEffects } from '../../../src/fx/native/host';
import type { FxRun } from '../../../src/runtime/contracts';
import { type FlareContextValue, useFlareContext } from '../../../src/runtime/provider-context';
import { forgetSource } from '../../support/fresh';

// Both platforms use these, so they live in `tests/support/run`. They stay exported from here
// for the files that still import them from this module.
export { type Started, settle, start } from '../../support/run';

/**
 * The native host, loaded anew together with the modules of `src` named in `also`, as
 * `'fx/native/layers/dust'`. The host and those modules keep a compiled shader, or what they have
 * warned of, for the life of the process and have no reset for it. A test file calls this before
 * each test, so that no test depends on what an earlier one compiled or warned of.
 *
 * Import a module named in `also` again after this, to reach the instance the new host uses.
 */
export async function freshHost(
  ...also: string[]
): Promise<typeof import('../../../src/fx/native/host')> {
  forgetSource('fx/native/host', ...also);
  return await import('../../../src/fx/native/host');
}

/** The layers mounted now, oldest first. Shared by every `layerEffects` of a test file. */
export const layers: EffectLayerProps[] = [];

function TestLayer(props: EffectLayerProps): ReactNode {
  useLayoutEffect(() => {
    layers.push(props);
    return () => {
      layers.splice(layers.indexOf(props), 1);
    };
  }, [props]);
  return null;
}

/** Every preset draws with a layer that records itself, and claims `sprites` pool sprites. */
export const layerEffects =
  (sprites = 0): NativeEffects =>
  () => ({ sprites: () => sprites, Layer: TestLayer });

/** What a layer's first-frame worklet does on the UI thread, without the hop back to JS. */
export const drawFirstFrame = (layer: EffectLayerProps): void => {
  layer.run.hidden.value = 1;
};

/** The whole first frame: the UI thread hides the target, then JS hears of it. */
export const firstFrame = (layer: EffectLayerProps): void => {
  act(() => {
    drawFirstFrame(layer);
    layer.onFirstFrame();
  });
};

export const done = (layer: EffectLayerProps, finished: boolean): void => {
  act(() => {
    layer.onDone(finished);
  });
};

/** `run.cancel()`, with the unmount it may cause flushed. */
export const cancel = (run: FxRun): boolean => {
  let result = false;
  act(() => {
    result = run.cancel();
  });
  return result;
};

/** Renders nothing and hands the context it sees to `onContext`. */
export function ContextProbe({
  onContext,
}: {
  onContext(ctx: FlareContextValue): void;
}): ReactNode {
  onContext(useFlareContext());
  return null;
}
