import type { ComponentDef } from '../../src/component.js';
import { defineComponent } from '../../src/component.js';
import type { Query } from '../../src/query.js';
import type { World } from '../../src/world.js';

export function defs(count: number, prefix: string): ComponentDef<{ i: number }>[] {
  return Array.from({ length: count }, (_, i) => defineComponent(`${prefix}${i}`, () => ({ i })));
}

export function at<T>(list: readonly T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`no element ${i}`);
  return item;
}

/** A query's ids in id order: membership is the contract, array order is not. */
export function sorted(q: Query): number[] {
  return [...q.entities].sort((a, b) => a - b);
}

/** Register every definition in order, so `types[i]` is the World's i-th type. */
export function registerAll(world: World, types: readonly ComponentDef<unknown>[]): void {
  const e = world.spawn();
  for (const def of types) world.add(e, def);
  world.destroy(e);
}

/**
 * How many `Map.prototype.delete(key)` calls `fn` makes. It patches a global
 * builtin, so keep `fn` to the one call being measured and assert on the
 * returned count afterwards, never inside `fn`.
 */
export function countDeletesOf(key: unknown, fn: () => void): number {
  const original = Map.prototype.delete;
  let deletes = 0;
  try {
    Map.prototype.delete = function (this: Map<unknown, unknown>, k: unknown): boolean {
      if (k === key) deletes++;
      return original.call(this, k);
    };
    fn();
  } finally {
    Map.prototype.delete = original;
  }
  return deletes;
}
