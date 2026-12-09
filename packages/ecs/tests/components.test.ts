import { describe, expect, it } from 'bun:test';
import type { ComponentDef } from '../src/component.js';
import {
  Follower,
  Lifetime,
  Parent,
  Position,
  Rotation,
  Scale,
  Velocity,
} from '../src/components.js';
import { World } from '../src/world.js';

const builtIns: readonly [def: ComponentDef<unknown>, name: string, defaults: unknown][] = [
  [Position, 'Position', { x: 0, y: 0 }],
  [Velocity, 'Velocity', { x: 0, y: 0 }],
  [Rotation, 'Rotation', { angle: 0 }],
  [Scale, 'Scale', { x: 1, y: 1 }],
  [Parent, 'Parent', { entity: 0 }],
  [Lifetime, 'Lifetime', { remaining: 0 }],
  [Follower, 'Follower', { target: 0, offsetX: 0, offsetY: 0 }],
];

describe('built-in components', () => {
  for (const [def, name, defaults] of builtIns) {
    it(`${name} is named '${name}'`, () => {
      expect(def.name).toBe(name);
    });

    it(`${name} defaults to ${JSON.stringify(defaults)}`, () => {
      const world = new World();
      const e = world.spawn();
      world.add(e, def);
      expect(world.get(e, def)).toEqual(defaults);
    });
  }

  it('are seven distinct component types', () => {
    const all = [Position, Velocity, Rotation, Scale, Parent, Lifetime, Follower];
    const world = new World();
    const e = world.spawn();
    world.add(e, Position);

    expect(new Set(all).size).toBe(7);
    expect(all.filter((def) => world.has(e, def))).toEqual([Position]);
  });

  it('works together with queries', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 10, y: 20 });
    world.add(e, Velocity, { x: 1, y: 2 });
    const q = world.query(Position, Velocity);
    expect(q.count).toBe(1);
    expect([...q]).toEqual([e]);
  });
});
