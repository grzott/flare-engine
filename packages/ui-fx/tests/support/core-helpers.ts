import { expect } from 'bun:test';

/** The message of the `RangeError` that `run` throws. Fails when it throws anything else, or nothing. */
export function rangeErrorMessageOf(run: () => unknown): string {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(RangeError);
  return thrown instanceof Error ? thrown.message : '';
}

/** The floats of the uniform `name` in a block packed in the order of `names`, `sizes` floats each. */
export function uniformSlice<Name extends string>(
  packed: Float32Array,
  names: readonly Name[],
  sizes: readonly number[],
  name: Name,
): number[] {
  let offset = 0;
  for (let i = 0; i < names.length; i++) {
    const size = sizes[i]!;
    if (names[i] === name) return [...packed.subarray(offset, offset + size)];
    offset += size;
  }
  throw new Error(`there is no uniform ${name}`);
}
