import { expect } from 'bun:test';
import { TilemapParseError } from '../../src/parse-error.js';

/**
 * Runs `parse` once and asserts it throws a TilemapParseError whose message contains every
 * string fragment and matches every pattern. Fails if `parse` returns.
 */
export function expectParseError(parse: () => unknown, ...fragments: (string | RegExp)[]): void {
  let thrown: unknown;
  let threw = false;
  try {
    parse();
  } catch (e) {
    thrown = e;
    threw = true;
  }
  if (!threw) throw new Error('expected the parser to throw');
  expect(thrown).toBeInstanceOf(TilemapParseError);
  if (!(thrown instanceof TilemapParseError)) return;
  for (const fragment of fragments) {
    if (typeof fragment === 'string') expect(thrown.message).toContain(fragment);
    else expect(thrown.message).toMatch(fragment);
  }
}
