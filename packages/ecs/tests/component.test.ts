import { describe, expect, it } from 'bun:test';
import { defineComponent } from '../src/component.js';
import { World } from '../src/world.js';

const CompA = defineComponent('CompA');
const CompB = defineComponent('CompB');
const CompWithDefaults = defineComponent('CompWithDefaults', () => ({ x: 0, y: 0 }));
const TagComp = defineComponent('TagComp');

describe('defineComponent', () => {
  it('returns a definition of a name and a factory, nothing else', () => {
    expect(Object.keys(CompA).sort()).toEqual(['create', 'name']);
  });

  it('two definitions with one name are two component types', () => {
    const first = defineComponent('SameName', () => ({ v: 1 }));
    const second = defineComponent('SameName', () => ({ v: 2 }));
    const world = new World();
    const e = world.spawn();

    world.add(e, first);

    expect(first).not.toBe(second);
    expect(world.has(e, first)).toBe(true);
    expect(world.has(e, second)).toBe(false);
  });

  it('has no limit on how many definitions a process makes', () => {
    const many = Array.from({ length: 200 }, (_, i) => defineComponent(`Many${i}`));
    expect(new Set(many).size).toBe(200);
  });

  it('stores name', () => {
    expect(CompA.name).toBe('CompA');
    expect(CompB.name).toBe('CompB');
  });

  it('creates default values from factory', () => {
    const data = CompWithDefaults.create();
    expect(data).toEqual({ x: 0, y: 0 });
  });

  it('creates independent instances', () => {
    const a = CompWithDefaults.create();
    const b = CompWithDefaults.create();
    a.x = 42;
    expect(b.x).toBe(0);
  });

  it('tag components (no defaults) create undefined', () => {
    expect(TagComp.create()).toBeUndefined();
  });
});
