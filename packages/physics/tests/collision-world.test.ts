import { describe, expect, it } from 'bun:test';
import { createCollider } from '../src/collider.js';
import { type CollisionPair, CollisionWorld } from '../src/collision-world.js';
import { AABB, CircleShape } from '../src/shape.js';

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
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));

    world.step();
    world.step(); // Second step — same overlap, no new event
    expect(pairs.length).toBe(1);
  });

  it('emits collision end when entities separate', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 15, 0);

    world.step(); // Start collision

    const ends: CollisionPair[] = [];
    world.onCollisionEnd.add((p) => ends.push(p));

    world.setPosition(2, 100, 0); // Move far away
    world.step();
    expect(ends.length).toBe(1);
  });

  it('emits trigger enter/exit for trigger shapes', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0, true); // isTrigger
    world.add(2, AABB(20, 20), 15, 0);

    const enters: CollisionPair[] = [];
    const exits: CollisionPair[] = [];
    world.onTriggerEnter.add((p) => enters.push(p));
    world.onTriggerExit.add((p) => exits.push(p));

    world.step();
    expect(enters.length).toBe(1);

    world.setPosition(2, 100, 0);
    world.step();
    expect(exits.length).toBe(1);
  });

  it('respects layer/mask filtering', () => {
    const world = new CollisionWorld();
    // Layer 1 can only collide with mask 2, and vice versa
    world.add(1, AABB(20, 20), 0, 0, false, 1, 2);
    world.add(2, AABB(20, 20), 5, 0, false, 2, 1);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));
    world.step();
    expect(pairs.length).toBe(1); // They match each other's masks
  });

  it('filters out non-matching layers', () => {
    const world = new CollisionWorld();
    // Layer 1 only collides with layer 1 mask, but entity 2 is layer 4
    world.add(1, AABB(20, 20), 0, 0, false, 1, 1);
    world.add(2, AABB(20, 20), 5, 0, false, 4, 4);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));
    world.step();
    expect(pairs.length).toBe(0);
  });

  it('handles non-overlapping entities', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 0, 0);
    world.add(2, AABB(10, 10), 100, 100);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));
    world.step();
    expect(pairs.length).toBe(0);
  });

  it('detects circle vs AABB collisions', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, CircleShape(10), 14, 0);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));
    world.step();
    expect(pairs.length).toBe(1);
  });

  it('setPosition updates broadphase', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 0, 0);
    world.add(2, AABB(10, 10), 100, 100);

    const pairs: CollisionPair[] = [];
    world.onCollisionStart.add((p) => pairs.push(p));
    world.step();
    expect(pairs.length).toBe(0);

    world.setPosition(2, 5, 0); // Overlap
    world.step();
    expect(pairs.length).toBe(1);
  });

  // The active pairs live in one of two buffers that swap each step, so the
  // pair sits in a different buffer after one step than after two.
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
    world.add(1, AABB(20, 20), 0, 0, true); // isTrigger
    world.add(2, AABB(20, 20), 5, 0);
    world.step(); // Trigger enter

    const exits: CollisionPair[] = [];
    world.onTriggerExit.add((p) => exits.push(p));

    world.remove(1); // Should fire trigger exit immediately
    expect(exits.length).toBe(1);
  });

  it('no duplicate exit signals after entity removal', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0);
    world.step();

    world.remove(2);

    const ends: CollisionPair[] = [];
    world.onCollisionEnd.add((p) => ends.push(p));
    world.step(); // Next step — pair already gone, no extra signals
    expect(ends.length).toBe(0);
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
    world.add(1, AABB(20, 20), 0, 0);
    world.add(2, AABB(20, 20), 5, 0); // Overlapping

    const starts: CollisionPair[] = [];
    const ends: CollisionPair[] = [];
    world.onCollisionStart.add((p) => starts.push(p));
    world.onCollisionEnd.add((p) => ends.push(p));

    world.step();
    expect(starts.length).toBe(1);
    expect(ends.length).toBe(0);

    // Re-add entity 1 at a non-overlapping position
    world.add(1, AABB(20, 20), 100, 0);

    world.step();
    expect(starts.length).toBe(1); // No new starts
    expect(ends.length).toBe(1); // Old pair ends

    // Confirm no stale phantom on the next step
    world.step();
    expect(starts.length).toBe(1);
    expect(ends.length).toBe(1);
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

    it('Into form returns the same out object (not a new allocation)', () => {
      const world = new CollisionWorld();
      world.add(3, AABB(4, 4), 0, 0);
      const out = { x: 0, y: 0, width: 0, height: 0 };
      const result = world.getColliderBoundsInto(3, out);
      expect(result).toBe(out);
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
    const log: string[] = [];
    const rec = (name: string) => (p: CollisionPair) =>
      log.push(`${name} ${p.entityA}-${p.entityB}`);
    world.onTriggerEnter.add(rec('triggerEnter'));
    world.onTriggerExit.add(rec('triggerExit'));
    world.onCollisionStart.add(rec('collisionStart'));
    world.onCollisionEnd.add(rec('collisionEnd'));
    // 1 (trigger) + 2: trigger on the low id. 3 + 4: both solid. 5 + 6 (trigger): trigger on the high id.
    world.add(1, AABB(20, 20), 0, 0, true);
    world.add(2, AABB(20, 20), 5, 0);
    world.add(3, AABB(20, 20), 1000, 0);
    world.add(4, AABB(20, 20), 1005, 0);
    world.add(5, AABB(20, 20), 2000, 0);
    world.add(6, AABB(20, 20), 2005, 0, true);
    return { world, log };
  }

  const ENTER = ['triggerEnter 1-2', 'collisionStart 3-4', 'triggerEnter 5-6'];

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
    expect(log.splice(0)).toEqual(['triggerExit 1-2', 'collisionEnd 3-4', 'triggerExit 5-6']);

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
    expect(log.splice(0)).toEqual(['triggerExit 1-2']);
    world.remove(4);
    expect(log.splice(0)).toEqual(['collisionEnd 3-4']);
    // The removed entity is solid; the remaining one is the trigger.
    world.remove(5);
    expect(log.splice(0)).toEqual(['triggerExit 5-6']);

    world.step();
    expect(log).toEqual([]);
  });
});

describe('CollisionWorld re-add with a flipped isTrigger (#304)', () => {
  type Family = 'trigger' | 'collision';

  function familyLog(world: CollisionWorld): string[] {
    const log: string[] = [];
    const rec = (event: string) => (p: CollisionPair) =>
      log.push(`${event} ${p.entityA}-${p.entityB}`);
    world.onTriggerEnter.add(rec('trigger:start'));
    world.onTriggerExit.add(rec('trigger:end'));
    world.onCollisionStart.add(rec('collision:start'));
    world.onCollisionEnd.add(rec('collision:end'));
    return log;
  }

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
    const log = familyLog(world);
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
    const log = familyLog(world);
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
    const log = familyLog(world);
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
    const log = familyLog(world);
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

  it('leaves alone a pair whose other side is a trigger, and a re-add that keeps isTrigger', () => {
    const world = new CollisionWorld();
    const log = familyLog(world);
    world.add(5, AABB(20, 20), 0, 0, true);
    world.add(6, AABB(20, 20), 5, 0, true);
    world.add(7, AABB(20, 20), 1000, 0);
    world.add(8, AABB(20, 20), 1005, 0);
    world.step();
    log.length = 0;

    world.add(5, AABB(20, 20), 0, 0, false);
    world.add(7, AABB(20, 20), 1000, 0, false);
    world.step();
    expect(log).toEqual([]);

    world.remove(6);
    world.remove(8);
    expect(log).toEqual(['trigger:end 5-6', 'collision:end 7-8']);
  });
});
