import { describe, expect, it } from 'bun:test';
import { createCollider } from '../src/collider.js';
import { type CollisionPair, CollisionWorld } from '../src/collision-world.js';
import { AABB, CircleShape } from '../src/shape.js';
import { pairLog } from './support.js';

describe('CollisionWorld', () => {
  it('starts empty', () => {
    const world = new CollisionWorld();
    expect(world.size).toBe(0);
  });

  it('adds and removes entities', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    expect(world.size).toBe(1);
    world.remove(1);
    expect(world.size).toBe(0);
  });

  it('detects collision start between two AABBs', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));

    world.step();
    expect(pairs.length).toBe(1);
    expect(pairs[0]!.entityA).toBe(1);
    expect(pairs[0]!.entityB).toBe(2);
  });

  it('does not re-emit collision start for ongoing collision', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);

    world.step();
    world.step(); // Second step — same overlap, no new event
    expect(log).toEqual(['collision:start 1-2']);
  });

  it('emits collision end when entities separate', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);

    world.step(); // Start collision
    log.length = 0;

    world.setPosition(2, 100, 0); // Move far away
    world.step();
    expect(log).toEqual(['collision:end 1-2']);
  });

  it('emits trigger enter/exit for trigger shapes', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true); // isTrigger
    world.add(2, AABB(20, 20), 15, 0);

    world.step();
    expect(log).toEqual(['trigger:start 1-2']);

    world.setPosition(2, 100, 0);
    world.step();
    expect(log).toEqual(['trigger:start 1-2', 'trigger:end 1-2']);
  });

  it('respects layer/mask filtering', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    // Layer 1 can only collide with mask 2, and vice versa
    world.add(1, AABB(20, 20), 0, 0, false, 1, 2);
    world.add(2, AABB(20, 20), 5, 0, false, 2, 1);

    world.step();
    expect(log).toEqual(['collision:start 1-2']); // They match each other's masks
  });

  it('filters out non-matching layers', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    // Layer 1 only collides with layer 1 mask, but entity 2 is layer 4
    world.add(1, AABB(20, 20), 0, 0, false, 1, 1);
    world.add(2, AABB(20, 20), 5, 0, false, 4, 4);

    world.step();
    expect(log).toEqual([]);
  });

  it('handles non-overlapping entities', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(10, 10), 0, 0);
    world.add(2, AABB(10, 10), 100, 100);

    world.step();
    expect(log).toEqual([]);
  });

  it('detects circle vs AABB collisions', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, CircleShape(10), 14, 0);

    world.step();
    expect(log).toEqual(['collision:start 1-2']);
  });

  it('setPosition updates broadphase', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(10, 10), 0, 0);
    world.add(2, AABB(10, 10), 100, 100);

    world.step();
    expect(log).toEqual([]);

    world.setPosition(2, 5, 0); // Overlap
    world.step();
    expect(log).toEqual(['collision:start 1-2']);
  });

  // Pair keys pack two entity ids into 26 bits each.
  it('reports pairs between the largest entity ids intact', () => {
    const MAX_ID = 2 ** 26 - 1;
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(MAX_ID - 1, AABB(20, 20), 5, 0);
    world.add(MAX_ID, AABB(20, 20), 10, 0);

    world.step();
    expect(log.splice(0).sort()).toEqual([
      'collision:start 1-67108862',
      'collision:start 1-67108863',
      'collision:start 67108862-67108863',
    ]);

    world.step();
    expect(log).toEqual([]);

    world.setPosition(MAX_ID, 500, 0);
    world.step();
    expect(log.splice(0).sort()).toEqual([
      'collision:end 1-67108863',
      'collision:end 67108862-67108863',
    ]);

    world.remove(MAX_ID - 1);
    expect(log).toEqual(['collision:end 1-67108862']);
  });

  // A larger or fractional id would share a pair key with other ids, and below
  // -2^27 a key passes 2^53 and loses the low bit of the other id.
  it('refuses an entity id that a pair key cannot hold', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(3, AABB(20, 20), 0, 0);
    world.add(4, AABB(20, 20), 1000, 0);
    world.add(5, AABB(20, 20), 1005, 0);

    for (const id of [
      2 ** 26,
      2 ** 26 + 5,
      1.5,
      -1.5,
      -(2 ** 27) - 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(() => world.add(id, AABB(20, 20), 5, 0)).toThrow(RangeError);
      expect(() => world.addCollider(id, createCollider(AABB(20, 20)), 5, 0)).toThrow(RangeError);
    }
    expect(world.size).toBe(3);
    expect(world.broadphaseSize).toBe(3);

    world.step();
    expect(log).toEqual(['collision:start 4-5']);
  });

  // Walls under negative ids, which no entity id can clash with, beside
  // entities under positive ones. No two walls overlap.
  it('reports pairs of a negative and a non-negative id under their own ids', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    for (let i = 1; i <= 5; i++) world.add(-i, AABB(32, 32), i * 32, 0);
    world.add(1, AABB(20, 20), 40, 20);
    world.add(2, AABB(20, 20), 100, 20);
    world.add(3, AABB(20, 20), 105, 25);

    world.step();
    expect(log.splice(0).sort()).toEqual([
      'collision:start -1-1',
      'collision:start -2-1',
      'collision:start -3-2',
      'collision:start -3-3',
      'collision:start -4-3',
      'collision:start 2-3',
    ]);

    world.setPosition(1, 500, 500);
    world.step();
    expect(log.splice(0).sort()).toEqual(['collision:end -1-1', 'collision:end -2-1']);

    world.remove(-3);
    expect(log.splice(0).sort()).toEqual(['collision:end -3-2', 'collision:end -3-3']);
    expect(world.raycast(92, 200, 0, -1, 500)?.entity).toBe(2);
    expect(world.raycast(128, 200, 0, -1, 500)?.entity).toBe(-4);

    world.step();
    expect(log).toEqual([]);
  });

  it('keys the lowest and the highest id it accepts as one pair', () => {
    const LOW = -(2 ** 27);
    const HIGH = 2 ** 26 - 1;
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(LOW, AABB(20, 20), 0, 0);
    world.add(HIGH, AABB(20, 20), 5, 0);
    world.add(HIGH - 1, AABB(20, 20), 500, 0);

    world.step();
    expect(log.splice(0)).toEqual([`collision:start ${LOW}-${HIGH}`]);
    world.setPosition(HIGH - 1, 0, 5);
    world.setPosition(HIGH, 900, 0);
    world.step();
    expect(log.splice(0).sort()).toEqual([
      `collision:end ${LOW}-${HIGH}`,
      `collision:start ${LOW}-${HIGH - 1}`,
    ]);
    world.remove(LOW);
    expect(log).toEqual([`collision:end ${LOW}-${HIGH - 1}`]);
  });

  it('accepts entity id 0', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(0, AABB(20, 20), 0, 0);
    world.add(1, AABB(20, 20), 5, 0);
    world.step();
    expect(log).toEqual(['collision:start 0-1']);
  });

  // After one step and after two: the pair is announced in the first and only
  // carried by the second.
  for (const steps of [1, 2]) {
    it(`clear removes everything: entities, broadphase records and active pairs (after ${steps} step(s))`, () => {
      const world = new CollisionWorld();
      const events: string[] = [];
      world.onCollisionStart.add((p) => events.push(`start ${p.entityA}-${p.entityB}`));
      world.add(1, AABB(20, 20), 0, 0);
      world.add(2, AABB(20, 20), 5, 0);
      for (let i = 0; i < steps; i++) world.step();
      expect(events).toEqual(['start 1-2']);
      expect(world.raycast(-50, 0, 1, 0, 100)).not.toBeNull();

      world.clear();
      expect(world.size).toBe(0);
      expect(world.broadphaseSize).toBe(0);
      // Through where both boxes were, along both axes.
      expect(world.raycast(-50, 0, 1, 0, 100)).toBeNull();
      expect(world.raycast(2, -50, 0, 1, 100)).toBeNull();

      // The same overlapping pair, added again, is a new collision.
      world.add(1, AABB(20, 20), 0, 0);
      world.add(2, AABB(20, 20), 5, 0);
      expect(world.size).toBe(2);
      expect(world.broadphaseSize).toBe(2);
      world.step();
      expect(events).toEqual(['start 1-2', 'start 1-2']);
    });
  }

  it('emits collision end when entity is removed during active collision', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.step(); // Start collision

    const ends: CollisionPair[] = [];
    world.onCollisionEnd.add((p) => ends.push(p));

    world.remove(2); // Should fire exit signal immediately
    expect(ends.length).toBe(1);
    expect(ends[0]!.entityA).toBe(1);
    expect(ends[0]!.entityB).toBe(2);
  });

  it('emits trigger exit when trigger entity is removed during active overlap', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true); // isTrigger
    world.add(2, AABB(20, 20), 5, 0);
    world.step(); // Trigger enter
    log.length = 0;

    world.remove(1); // Should fire trigger exit immediately
    expect(log).toEqual(['trigger:end 1-2']);
  });

  it('no duplicate exit signals after entity removal', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.step();

    world.remove(2);
    log.length = 0;

    world.step(); // Next step — pair already gone, no extra signals
    expect(log).toEqual([]);
  });

  it('re-add keeps exactly one broadphase record', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    world.add(1, AABB(20, 20), 50, 0); // Same entity id
    expect(world.size).toBe(1);
    expect(world.broadphaseSize).toBe(1);
  });

  it('collisions stay correct after a re-add that moves the entity away', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0); // Overlapping

    world.step();
    expect(log).toEqual(['collision:start 1-2']);

    // Re-add entity 1 at a non-overlapping position
    world.add(1, AABB(20, 20), 100, 0);

    world.step();
    // No new starts; the old pair ends
    expect(log).toEqual(['collision:start 1-2', 'collision:end 1-2']);

    // Confirm no stale phantom on the next step
    world.step();
    expect(log).toEqual(['collision:start 1-2', 'collision:end 1-2']);
  });

  describe('getColliderBoundsInto / getColliderBounds', () => {
    it('returns null for an absent entity (Into form)', () => {
      const world = new CollisionWorld();
      const out = { x: 0, y: 0, width: 0, height: 0 };
      expect(world.getColliderBoundsInto(99, out)).toBeNull();
    });

    it('returns null for an absent entity (allocating form)', () => {
      const world = new CollisionWorld();
      expect(world.getColliderBounds(99)).toBeNull();
    });

    it('returns correct AABB bounds for a registered AABB collider', () => {
      const world = new CollisionWorld();
      world.add(1, AABB(20, 10), 5, 8);
      const out = { x: 0, y: 0, width: 0, height: 0 };
      const result = world.getColliderBoundsInto(1, out);
      expect(result).toBe(out);
      expect(out.x).toBe(-5);
      expect(out.y).toBe(3);
      expect(out.width).toBe(20);
      expect(out.height).toBe(10);
    });

    it('returns correct bounds for a circle collider', () => {
      const world = new CollisionWorld();
      world.add(2, CircleShape(15), 10, 20);
      const result = world.getColliderBounds(2);
      expect(result).not.toBeNull();
      expect(result!.x).toBe(-5);
      expect(result!.y).toBe(5);
      expect(result!.width).toBe(30);
      expect(result!.height).toBe(30);
    });

    it('reflects position after setPosition', () => {
      const world = new CollisionWorld();
      world.add(4, AABB(10, 10), 0, 0);
      world.setPosition(4, 50, 30);
      const result = world.getColliderBounds(4);
      expect(result!.x).toBe(45);
      expect(result!.y).toBe(25);
    });
  });
});

describe('CollisionWorld.addCollider (F049)', () => {
  it('honours the Collider isTrigger flag — trigger enter, not collision start', () => {
    const world = new CollisionWorld();
    world.addCollider(1, createCollider(AABB(20, 20), { isTrigger: true }), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);

    const triggers: CollisionPair[] = [];
    const starts: CollisionPair[] = [];
    world.onTriggerEnter.add((p) => triggers.push(p));
    world.onCollisionStart.add((p) => starts.push(p));

    world.step();
    expect(triggers.length).toBe(1);
    expect(starts.length).toBe(0);
  });

  it('copies the Collider at add time — later edits to it do not reach the world', () => {
    const world = new CollisionWorld();
    const c = createCollider(AABB(20, 20), { layer: 1, mask: 1 });
    world.addCollider(1, c, 0, 0);
    world.add(2, AABB(20, 20), 15, 0, false, 1, 1);

    const starts: CollisionPair[] = [];
    const ends: CollisionPair[] = [];
    world.onCollisionStart.add((p) => starts.push(p));
    world.onCollisionEnd.add((p) => ends.push(p));

    world.step();
    expect(starts.length).toBe(1);

    c.layer = 2;
    c.mask = 2;
    c.shape = AABB(200, 200);
    world.step();
    expect(starts.length).toBe(1);
    expect(ends.length).toBe(0);
    expect(world.getColliderBounds(1)!.width).toBe(20);
  });

  it('re-adding an entity replaces its collider and updates the broadphase', () => {
    const world = new CollisionWorld();
    world.addCollider(1, createCollider(AABB(10, 10)), 0, 0);
    world.addCollider(1, createCollider(AABB(40, 40)), 100, 100);
    expect(world.size).toBe(1);
    expect(world.broadphaseSize).toBe(1);
    const b = world.getColliderBounds(1)!;
    expect(b.x).toBe(80);
    expect(b.y).toBe(80);
    expect(b.width).toBe(40);
    expect(b.height).toBe(40);
  });
});

describe('CollisionWorld trigger-vs-collision dispatch (#105)', () => {
  function recordingWorld(): { world: CollisionWorld; log: string[] } {
    const world = new CollisionWorld();
    const log = pairLog(world);
    // 1 (trigger) + 2: trigger on the low id. 3 + 4: both solid. 5 + 6 (trigger): trigger on the high id.
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), 1000, 0);
    world.add(4, AABB(20, 20), 1005, 0);
    world.add(5, AABB(20, 20), 2000, 0);
    world.add(6, AABB(20, 20), 2005, 0, true);
    return { world, log };
  }

  const ENTER = ['trigger:start 1-2', 'collision:start 3-4', 'trigger:start 5-6'];

  it('emits the exact enter and exit sequence across step, separation and re-entry', () => {
    const { world, log } = recordingWorld();

    world.step();
    expect(log.splice(0)).toEqual(ENTER);

    world.step();
    expect(log.splice(0)).toEqual([]);

    world.setPosition(2, 5, 500);
    world.setPosition(4, 1005, 500);
    world.setPosition(6, 2005, 500);
    world.step();
    expect(log.splice(0)).toEqual(['trigger:end 1-2', 'collision:end 3-4', 'trigger:end 5-6']);

    world.setPosition(2, 5, 0);
    world.setPosition(4, 1005, 0);
    world.setPosition(6, 2005, 0);
    world.step();
    expect(log.splice(0)).toEqual(ENTER);
  });

  it('classifies remove() exits by the removed entry, which is already gone from the world', () => {
    const { world, log } = recordingWorld();
    world.step();
    log.length = 0;

    // The removed entity is the trigger: only its own entry knows that.
    world.remove(1);
    expect(log.splice(0)).toEqual(['trigger:end 1-2']);
    world.remove(4);
    expect(log.splice(0)).toEqual(['collision:end 3-4']);
    // The removed entity is solid; the remaining one is the trigger.
    world.remove(5);
    expect(log.splice(0)).toEqual(['trigger:end 5-6']);

    world.step();
    expect(log).toEqual([]);
  });
});

describe('CollisionWorld re-add with a flipped isTrigger (#304)', () => {
  type Family = 'trigger' | 'collision';

  // Every end must close a pair that is open, in the family it opened in.
  function mismatches(log: readonly string[]): string[] {
    const open = new Map<string, Family>();
    const bad: string[] = [];
    for (const line of log) {
      const [tag, pair] = line.split(' ') as [string, string];
      const [family, phase] = tag.split(':') as [Family, 'start' | 'end'];
      if (phase === 'start') {
        open.set(pair, family);
      } else {
        if (open.get(pair) !== family) bad.push(line);
        open.delete(pair);
      }
    }
    return bad;
  }

  it('a trigger pair flipped to solid never ends in the other family when it separates', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 5, 0);
    world.step();
    world.add(1, AABB(20, 20), 0, 0, false);
    world.step();
    world.setPosition(2, 500, 0);
    world.step();
    expect(log.length).toBeGreaterThan(1);
    expect(mismatches(log)).toEqual([]);
  });

  it('a solid pair flipped to a trigger never ends in the other family when the other side is removed', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(3, AABB(20, 20), 0, 0);
    world.add(4, AABB(20, 20), 5, 0);
    world.step();
    world.add(3, AABB(20, 20), 0, 0, true);
    world.remove(4);
    expect(log.length).toBeGreaterThan(1);
    expect(mismatches(log)).toEqual([]);
  });

  it('ends the pair in its old family during add, then restarts it in the new family on the next step', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 5, 0);
    world.step();
    expect(log.splice(0)).toEqual(['trigger:start 1-2']);

    world.add(1, AABB(20, 20), 0, 0, false);
    expect(log.splice(0)).toEqual(['trigger:end 1-2']);
    world.step();
    expect(log.splice(0)).toEqual(['collision:start 1-2']);
    world.step();
    expect(log.splice(0)).toEqual([]);
    world.setPosition(2, 500, 0);
    world.step();
    expect(log.splice(0)).toEqual(['collision:end 1-2']);
  });

  it('a flip that also moves the entity away ends the pair once and does not restart it', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(3, AABB(20, 20), 0, 0);
    world.add(4, AABB(20, 20), 5, 0);
    world.step();
    log.length = 0;

    world.add(3, AABB(20, 20), 500, 0, true);
    expect(log.splice(0)).toEqual(['collision:end 3-4']);
    world.step();
    world.remove(4);
    expect(log).toEqual([]);
  });

  it('a flip leaves alone a pair whose other side is a trigger', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(5, AABB(20, 20), 0, 0, true);
    world.add(6, AABB(20, 20), 5, 0, true);
    world.step();
    log.length = 0;

    world.add(5, AABB(20, 20), 0, 0, false);
    world.step();
    expect(log).toEqual([]);

    world.remove(6);
    expect(log).toEqual(['trigger:end 5-6']);
  });

  it('a re-add that keeps isTrigger leaves its pair alone', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(7, AABB(20, 20), 1000, 0);
    world.add(8, AABB(20, 20), 1005, 0);
    world.step();
    log.length = 0;

    world.add(7, AABB(20, 20), 1000, 0, false);
    world.step();
    expect(log).toEqual([]);

    world.remove(8);
    expect(log).toEqual(['collision:end 7-8']);
  });
});

describe('CollisionWorld changed from inside a pair handler', () => {
  // Every start must open a pair that is closed, and every end must close a
  // pair that is open, in the family it opened in.
  function unpaired(log: readonly string[]): string[] {
    const open = new Map<string, string>();
    const bad: string[] = [];
    for (const line of log) {
      const [tag, pair] = line.split(' ') as [string, string];
      const [family, phase] = tag.split(':') as [string, string];
      if (phase === 'start') {
        if (open.has(pair)) bad.push(line);
        open.set(pair, family);
      } else {
        if (open.get(pair) !== family) bad.push(line);
        open.delete(pair);
      }
    }
    return bad;
  }

  it('a trigger removed in its own enter handler exits once, as a trigger', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 5, 0);
    world.onTriggerEnter.add((p) => world.remove(p.entityA));

    world.step();
    expect(log.splice(0)).toEqual(['trigger:start 1-2', 'trigger:end 1-2']);
    world.step();
    expect(log).toEqual([]);
  });

  it('announces nothing more for an entity removed in an enter handler', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), -5, 0);
    world.onTriggerEnter.add((p) => world.remove(p.entityA));

    world.step();
    expect(log.splice(0)).toEqual(['trigger:start 1-2', 'trigger:end 1-2', 'collision:start 2-3']);
    world.step();
    expect(log).toEqual([]);
  });

  it('an id removed in a handler and added back before the next step starts its pair again', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    const off = world.onCollisionStart.add((p) => world.remove(p.entityA));

    world.step();
    expect(log.splice(0)).toEqual(['collision:start 1-2', 'collision:end 1-2']);
    off();
    world.add(1, AABB(20, 20), 0, 0);
    world.step();
    expect(log.splice(0)).toEqual(['collision:start 1-2']);
  });

  it('an id removed and added back elsewhere in one handler gets no start for where it was', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), -5, 0);
    world.onCollisionStart.add((p) => {
      if (p.entityA !== 1) return;
      world.remove(1);
      world.add(1, AABB(20, 20), 900, 900);
    });

    world.step();
    expect(log.splice(0)).toEqual([
      'collision:start 1-2',
      'collision:end 1-2',
      'collision:start 2-3',
    ]);
    world.step();
    expect(log).toEqual([]);
  });

  it('an entity removed in an end handler ends each of its pairs once', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);
    world.add(3, AABB(20, 20), -15, 0);
    world.step();
    log.length = 0;
    world.onCollisionEnd.add(() => world.remove(1));

    world.setPosition(2, 500, 0);
    world.step();
    expect(log.splice(0)).toEqual(['collision:end 1-2', 'collision:end 1-3']);
    world.step();
    expect(log).toEqual([]);
  });

  it('a trigger removed in an exit handler ends its other pairs as trigger pairs', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 15, 0);
    world.add(3, AABB(20, 20), -15, 0);
    world.step();
    log.length = 0;
    world.onTriggerExit.add(() => world.remove(1));

    world.setPosition(2, 500, 0);
    world.step();
    expect(log.splice(0)).toEqual(['trigger:end 1-2', 'trigger:end 1-3']);
    world.step();
    expect(log).toEqual([]);
  });

  it('the other entity removed in a start handler ends the pair in the same step', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), 10, 0);
    world.onCollisionStart.add((p) => world.remove(p.entityB));

    world.step();
    expect(unpaired(log)).toEqual([]);
    expect(log.filter((line) => line.startsWith('collision:start')).length).toBe(
      log.filter((line) => line.startsWith('collision:end')).length,
    );
    expect(world.size).toBe(1);
    log.length = 0;
    world.step();
    expect(log).toEqual([]);
  });

  it('a re-add that flips isTrigger in a start handler ends and restarts each pair in the right family', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), -5, 0);
    world.add(4, AABB(20, 20), 0, 500);
    let flipped = false;
    world.onCollisionStart.add(() => {
      if (flipped) return;
      flipped = true;
      world.add(1, AABB(20, 20), 0, 0, true);
    });

    world.step();
    // 1-2 was announced as a collision before the flip, and ends as one in the
    // flipping call. 1-3 had not been announced yet, so it starts as a trigger.
    expect(log.splice(0)).toEqual([
      'collision:start 1-2',
      'collision:end 1-2',
      'trigger:start 1-3',
      'collision:start 2-3',
    ]);
    world.step();
    expect(log.splice(0)).toEqual(['trigger:start 1-2']);

    world.setPosition(1, 0, 500);
    world.step();
    expect(log.splice(0).sort()).toEqual([
      'trigger:end 1-2',
      'trigger:end 1-3',
      'trigger:start 1-4',
    ]);
  });

  it('a flip in a start handler restarts a pair that was already touching in the next step, not this one', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), -100, 0);
    world.add(2, AABB(20, 20), 0, 0);
    world.add(3, AABB(20, 20), 15, 0);
    world.step();
    expect(log.splice(0)).toEqual(['collision:start 2-3']);
    let flipped = false;
    world.onCollisionStart.add(() => {
      if (flipped) return;
      flipped = true;
      world.add(3, AABB(20, 20), 15, 0, true);
    });

    world.setPosition(1, -15, 0);
    world.step();
    expect(log.splice(0)).toEqual(['collision:start 1-2', 'collision:end 2-3']);
    world.step();
    expect(log.splice(0)).toEqual(['trigger:start 2-3']);
  });

  it('a re-add that flips isTrigger in an end handler leaves every pair closed in its own family', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 15, 0);
    world.add(3, AABB(20, 20), -15, 0);
    world.step();
    expect(log.splice(0).sort()).toEqual(['trigger:start 1-2', 'trigger:start 1-3']);
    let flipped = false;
    world.onTriggerExit.add(() => {
      if (flipped) return;
      flipped = true;
      world.add(1, AABB(20, 20), 0, 0, false);
    });

    world.setPosition(2, 500, 0);
    world.step();
    world.step();
    world.remove(1);
    expect(log).toEqual([
      'trigger:end 1-2',
      'trigger:end 1-3',
      'collision:start 1-3',
      'collision:end 1-3',
    ]);
  });

  // The zone is half removed when the handler runs: gone from the world, with
  // one of its pairs still to end. That pair must end as it started.
  it('a remove made in the exit handler of another remove ends its pair in the family it started in', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(2, AABB(20, 20), 0, 0, true);
    world.add(4, AABB(20, 20), 15, 0);
    world.add(5, AABB(20, 20), -15, 0);
    world.step();
    expect(log.splice(0).sort()).toEqual(['trigger:start 2-4', 'trigger:start 2-5']);
    world.onTriggerExit.add(() => world.remove(4));

    world.remove(2);
    expect(log.splice(0).sort()).toEqual(['trigger:end 2-4', 'trigger:end 2-5']);
    world.step();
    expect(log).toEqual([]);
  });

  it('the same two removes started from an enter handler leave every pair closed in its own family', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(2, AABB(20, 20), 0, 0, true);
    world.add(4, AABB(20, 20), 15, 0);
    world.add(5, AABB(20, 20), -15, 0);
    world.step();
    world.add(6, AABB(20, 20), 0, 15);
    world.onTriggerEnter.add((p) => {
      if (p.entityB === 6) world.remove(2);
    });
    world.onTriggerExit.add(() => world.remove(4));

    world.step();
    world.step();
    expect(unpaired(log)).toEqual([]);
    expect(log.slice().sort()).toEqual([
      'collision:start 5-6',
      'trigger:end 2-4',
      'trigger:end 2-5',
      'trigger:end 2-6',
      'trigger:start 2-4',
      'trigger:start 2-5',
      'trigger:start 2-6',
    ]);
  });

  it('a flip back made in the end handler of a flip ends no pair in the other family', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);
    world.add(3, AABB(20, 20), -15, 0);
    world.step();
    expect(log.slice().sort()).toEqual(['collision:start 1-2', 'collision:start 1-3']);
    let flippedBack = false;
    world.onCollisionEnd.add(() => {
      if (flippedBack) return;
      flippedBack = true;
      world.add(1, AABB(20, 20), 0, 0, false);
    });

    // Ends one pair as a collision; its handler makes 1 solid again, so the
    // other pair never changes kind and is left alone.
    world.add(1, AABB(20, 20), 0, 0, true);
    expect(log.length).toBe(3);
    expect(log[2]).toMatch(/^collision:end 1-[23]$/);
    world.step();
    world.remove(1);
    expect(unpaired(log)).toEqual([]);
    expect(log.filter((line) => line.startsWith('trigger'))).toEqual([]);
  });

  it('a start handler that throws does not make the next step announce the same pair again', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), 10, 0);
    let thrown = false;
    world.onCollisionStart.add(() => {
      if (thrown) return;
      thrown = true;
      throw new Error('handler failed');
    });

    expect(() => world.step()).toThrow('handler failed');
    expect(log.splice(0)).toEqual(['collision:start 1-2']);
    world.step();
    expect(log.splice(0)).toEqual(['collision:start 1-3', 'collision:start 2-3']);
    world.step();
    expect(log).toEqual([]);
  });

  it('an end handler that throws does not make the next step end the same pair again', () => {
    const world = new CollisionWorld();
    const log = pairLog(world);
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), 0, 5);
    world.step();
    log.length = 0;
    let thrown = false;
    world.onCollisionEnd.add(() => {
      if (thrown) return;
      thrown = true;
      throw new Error('handler failed');
    });

    world.setPosition(1, 500, 500);
    expect(() => world.step()).toThrow('handler failed');
    world.step();
    expect(log.splice(0).sort()).toEqual(['collision:end 1-2', 'collision:end 1-3']);
  });
});
