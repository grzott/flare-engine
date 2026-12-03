import { describe, expect, it } from 'bun:test';
import type { ComponentDef } from '../src/component.js';
import { defineComponent } from '../src/component.js';
import { World } from '../src/world.js';

// Boundary tests for the 32nd and 33rd component type of one World: the last
// bit of an archetype's first word (the sign bit of an int32) and the first bit
// of its second word.

function register(world: World, count: number, prefix: string): ComponentDef<undefined>[] {
  const defs = Array.from({ length: count }, (_, i) => defineComponent(`${prefix}${i}`));
  const e = world.spawn();
  for (const def of defs) world.add(e, def);
  world.destroy(e);
  return defs;
}

describe('32-component boundary', () => {
  it('the 32nd type round-trips through world.add / world.has / world.query / world.remove', () => {
    const world = new World();
    register(world, 31, 'Bnd31a');
    const Comp31 = defineComponent('BndSlot31RT');
    const e = world.spawn();

    world.add(e, Comp31);
    expect(world.has(e, Comp31)).toBe(true);

    const q = world.query(Comp31);
    expect(q.count).toBe(1);
    expect([...q]).toContain(e);

    world.remove(e, Comp31);
    expect(world.has(e, Comp31)).toBe(false);
    expect(q.count).toBe(0);
  });

  it('the 32nd type is told apart from each of the 31 before it', () => {
    const world = new World();
    const lower = register(world, 31, 'Bnd31b');
    const Comp31 = defineComponent('BndSlot31');
    const e = world.spawn();
    world.add(e, Comp31);

    for (const def of lower) expect(world.has(e, def)).toBe(false);
    expect(world.query(...lower).has(e)).toBe(false);
  });

  it('the 33rd type registers and round-trips like any other', () => {
    const world = new World();
    const lower = register(world, 32, 'BndOvf');
    const Comp32 = defineComponent('BndSlot32');
    const e = world.spawn();

    world.add(e, Comp32);
    expect(world.has(e, Comp32)).toBe(true);
    for (const def of lower) expect(world.has(e, def)).toBe(false);

    const q = world.query(Comp32);
    expect([...q]).toEqual([e]);

    world.remove(e, Comp32);
    expect(world.has(e, Comp32)).toBe(false);
    expect(q.count).toBe(0);
  });

  it('the 32nd and 33rd types do not alias', () => {
    const world = new World();
    register(world, 31, 'BndAlias');
    const Comp31 = defineComponent('BndAlias31');
    const Comp32 = defineComponent('BndAlias32');
    const a = world.spawn();
    const b = world.spawn();
    world.add(a, Comp31);
    world.add(b, Comp32);

    expect(world.has(a, Comp32)).toBe(false);
    expect(world.has(b, Comp31)).toBe(false);
    expect([...world.query(Comp31)]).toEqual([a]);
    expect([...world.query(Comp32)]).toEqual([b]);
    expect(world.queryBuilder().with(Comp31).without(Comp32).build().has(a)).toBe(true);
    expect(world.queryBuilder().with(Comp32).without(Comp31).build().has(b)).toBe(true);
  });
});
