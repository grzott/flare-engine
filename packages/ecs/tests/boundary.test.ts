import { describe, expect, it } from 'bun:test';
import { World } from '../src/world.js';

// Boundary tests for the 32-component bitmask cap.
//
// The id counter is module-global and Bun runs every test file in one process,
// so these tests cannot spend the shared counter: the next file to define a
// component would throw. Each test instead loads its own instance of
// component.ts, whose counter starts at 0, which also lets it observe exact id
// and bit values. A distinct query string is what makes Bun evaluate the module
// again instead of returning the cached one.
type ComponentModule = typeof import('../src/component.js');

let instances = 0;

async function freshComponentModule(): Promise<ComponentModule> {
  const specifier = `../src/component.ts?boundary=${instances++}`;
  const mod: ComponentModule = await import(specifier);
  return mod;
}

describe('32-component boundary', () => {
  it('each loaded instance of the module counts from 0', async () => {
    const a = await freshComponentModule();
    const b = await freshComponentModule();
    expect(a.defineComponent).not.toBe(b.defineComponent);
    expect(a.defineComponent('BndFreshA').id).toBe(0);
    expect(b.defineComponent('BndFreshB').id).toBe(0);
  });

  it('32 defineComponent calls succeed with ids 0..31', async () => {
    const { defineComponent } = await freshComponentModule();
    const defs = Array.from({ length: 32 }, (_, i) => defineComponent(`Bnd${i}`));
    expect(defs[0]!.id).toBe(0);
    expect(defs[31]!.id).toBe(31);
    expect(defs).toHaveLength(32);
  });

  it('slot 31 bit is -2147483648 (1 << 31 in signed int32)', async () => {
    const { defineComponent } = await freshComponentModule();
    for (let i = 0; i < 31; i++) defineComponent(`Bnd31a${i}`);
    const comp31 = defineComponent('BndSlot31');
    expect(comp31.id).toBe(31);
    // 1 << 31 is a signed int32 operation in JS — the result is negative.
    // All bitwise ops (&, |, ~) are also int32, so query matching still works.
    expect(comp31.bit).toBe(-2147483648);
  });

  it('slot 31 round-trips through world.add / world.has / world.query / world.remove', async () => {
    const { defineComponent } = await freshComponentModule();
    for (let i = 0; i < 31; i++) defineComponent(`Bnd31b${i}`);
    const Comp31 = defineComponent('BndSlot31RT');
    expect(Comp31.id).toBe(31);
    expect(Comp31.bit).toBe(-2147483648);

    const world = new World();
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

  it('33rd defineComponent throws naming the component', async () => {
    const { defineComponent } = await freshComponentModule();
    for (let i = 0; i < 32; i++) defineComponent(`BndOvf${i}`);
    expect(() => defineComponent('Overflow')).toThrow(
      'Maximum 32 component types exceeded (defining "Overflow")',
    );
  });
});
