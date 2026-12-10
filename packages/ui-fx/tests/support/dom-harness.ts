import { mock } from 'bun:test';
import { act } from 'react';
import type { Rendered } from './dom';
import type { FakeAnimation } from './fake-animate';

/** The packages `./dom` must never load: a plain web bundle has none of them. */
export const NATIVE_ONLY_MODULES: readonly string[] = [
  'react-native',
  'react-native-reanimated',
  '@shopify/react-native-skia',
];

/**
 * Makes every load of a native-only package throw, and returns the list of those asked for
 * anyway, in order. Call it before importing `./dom`, and expect the list to be empty.
 */
export const forbidNativeModules = (): string[] => {
  const loads: string[] = [];
  for (const name of NATIVE_ONLY_MODULES) {
    mock.module(name, () => {
      loads.push(name);
      throw new Error(`./dom loaded ${name}`);
    });
  }
  return loads;
};

/** The element under `data-testid={id}` in `r`, or `null`. */
export const find = (r: Rendered, id: string): HTMLElement | null =>
  r.container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Runs the animations to their end and lets the driver hear of it. */
export const finishAnimations = async (animations: readonly FakeAnimation[]): Promise<void> => {
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
};
