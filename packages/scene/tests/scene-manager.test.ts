import { afterEach, beforeEach, describe, expect, it, type Mock, spyOn } from 'bun:test';
import { World } from '@flare-engine/ecs';
import { Camera2D } from '@flare-engine/render';
import type { Scene, SceneFactory } from '../src/scene.js';
import { SceneManager, type ScenePopOptions, type ScenePushOptions } from '../src/scene-manager.js';
import { fadeTransition, noneTransition, type Transition } from '../src/transition.js';

const globals = globalThis as unknown as Record<string, unknown>;

function createTestScene(name: string, log: string[]): SceneFactory {
  return (world, camera) => ({
    name,
    world,
    camera,
    onPreload() {
      log.push(`${name}:preload`);
    },
    onInit() {
      log.push(`${name}:init`);
    },
    onEnter(data?: unknown) {
      log.push(`${name}:enter${data ? `:${data}` : ''}`);
    },
    onUpdate(dt: number) {
      log.push(`${name}:update:${dt}`);
    },
    onDraw() {
      log.push(`${name}:draw`);
    },
    onExit() {
      log.push(`${name}:exit`);
    },
    onDestroy() {
      log.push(`${name}:destroy`);
    },
  });
}

/**
 * A manager with a `createTestScene` registered under each name, all logging to `log`.
 * `instances[name]` lists the scenes that name's factory built, in order.
 */
function setup<N extends string>(
  names: readonly N[],
  options?: { transition?: Transition },
): { mgr: SceneManager; log: string[]; instances: Record<N, Scene[]> } {
  const mgr = new SceneManager();
  if (options?.transition) mgr.setTransition(options.transition);
  const log: string[] = [];
  const instances = {} as Record<N, Scene[]>;
  for (const name of names) {
    const built: Scene[] = [];
    const factory = createTestScene(name, log);
    instances[name] = built;
    mgr.register(name, (world, camera) => {
      const scene = factory(world, camera);
      built.push(scene);
      return scene;
    });
  }
  return { mgr, log, instances };
}

/** Registers `name` so each instance logs as `<name><n>:<hook>`, n counting instances from 0. */
function registerCounted(mgr: SceneManager, name: string, log: string[]): Scene[] {
  const instances: Scene[] = [];
  mgr.register(name, (world, camera) => {
    const id = `${name}${instances.length}`;
    const s: Scene = {
      name,
      world,
      camera,
      onPreload() {
        log.push(`${id}:preload`);
      },
      onInit() {
        log.push(`${id}:init`);
      },
      onEnter() {
        log.push(`${id}:enter`);
      },
      onExit() {
        log.push(`${id}:exit`);
      },
      onDestroy() {
        log.push(`${id}:destroy`);
      },
    };
    instances.push(s);
    return s;
  });
  return instances;
}

function count(log: string[], entry: string): number {
  return log.filter((e) => e === entry).length;
}

/** Sets `globalThis.__DEV__` to `value` before each test of the enclosing describe and restores it after. */
function withDev(value: boolean): void {
  let original: unknown;

  beforeEach(() => {
    original = globals.__DEV__;
    globals.__DEV__ = value;
  });

  afterEach(() => {
    globals.__DEV__ = original;
  });
}

describe('SceneManager', () => {
  it('starts with no current scene', () => {
    const mgr = new SceneManager();
    expect(mgr.current).toBeUndefined();
    expect(mgr.stackSize).toBe(0);
  });

  it('registers and navigates to a scene', async () => {
    const { mgr, log } = setup(['menu']);
    await mgr.go('menu');
    expect(mgr.current?.name).toBe('menu');
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual(['menu:preload', 'menu:init', 'menu:enter']);
  });

  it('passes data to onEnter via go', async () => {
    const { mgr, log } = setup(['play']);
    await mgr.go('play', 'level1');
    expect(log).toContain('play:enter:level1');
  });

  it('passes a World and a Camera2D of its own to each scene factory', async () => {
    const mgr = new SceneManager();
    const worlds: unknown[] = [];
    const cameras: unknown[] = [];
    for (const name of ['one', 'two']) {
      mgr.register(name, (world, camera) => {
        worlds.push(world);
        cameras.push(camera);
        return { name, world, camera };
      });
    }
    await mgr.go('one');
    await mgr.push('two');

    expect(worlds).toHaveLength(2);
    expect(worlds[0]).toBeInstanceOf(World);
    expect(worlds[1]).toBeInstanceOf(World);
    expect(worlds[1]).not.toBe(worlds[0]);
    expect(cameras).toHaveLength(2);
    expect(cameras[0]).toBeInstanceOf(Camera2D);
    expect(cameras[1]).toBeInstanceOf(Camera2D);
    expect(cameras[1]).not.toBe(cameras[0]);
  });

  it('a factory that pre-populates its own World keeps it — not overwritten by the manager (F069)', async () => {
    const mgr = new SceneManager();
    const ownWorld = new World();
    const preSpawned = ownWorld.spawn(); // entity added before the scene is returned
    mgr.register('populated', () => ({
      name: 'populated',
      world: ownWorld,
      camera: new Camera2D(),
    }));

    await mgr.go('populated');

    // The exact World instance the factory built and populated must survive —
    // not be silently replaced by a fresh manager-created one.
    expect(mgr.current?.world).toBe(ownWorld);
    // A fresh replacement World would restart its id counter; continuity here
    // (rather than a repeat of preSpawned's id) proves it's the same live world.
    const next = mgr.current?.world.spawn();
    expect(next).not.toBe(preSpawned);
  });

  it('calls onExit and onDestroy when switching scenes', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    log.length = 0;
    await mgr.go('b');
    expect(log).toEqual(['a:exit', 'a:destroy', 'b:preload', 'b:init', 'b:enter']);
  });

  it('update calls onUpdate and onDraw on current scene', async () => {
    const { mgr, log } = setup(['game']);
    await mgr.go('game');
    log.length = 0;
    mgr.update(0.016);
    expect(log).toEqual(['game:update:0.016', 'game:draw']);
  });

  it('update does nothing with no scene', () => {
    const mgr = new SceneManager();
    expect(() => mgr.update(0.016)).not.toThrow();
    expect(mgr.current).toBeUndefined();
    expect(mgr.stackSize).toBe(0);
    expect(mgr.isTransitioning).toBe(false);
  });

  it('ignores go to unregistered scene', async () => {
    const mgr = new SceneManager();
    await mgr.go('nonexistent');
    expect(mgr.current).toBeUndefined();
  });
});

describe('SceneManager — stack', () => {
  it('pushes a scene onto the stack', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    log.length = 0;
    await mgr.push('b');
    expect(mgr.current?.name).toBe('b');
    expect(mgr.stackSize).toBe(2);
    expect(log).toEqual(['a:exit', 'b:preload', 'b:init', 'b:enter']);
  });

  it('passes data when pushing', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    log.length = 0;
    await mgr.push('b', 'hello');
    expect(log).toContain('b:enter:hello');
  });

  it('pops a scene and resumes the one below', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    mgr.pop();
    expect(mgr.current?.name).toBe('a');
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:enter']);
  });

  it('does not pop the last scene', async () => {
    const { mgr, log } = setup(['a']);
    await mgr.go('a');
    log.length = 0;
    mgr.pop();
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual([]);
  });

  it('ignores push of an unregistered scene: no lifecycle call, stack unchanged', async () => {
    const { mgr, log } = setup(['a']);
    await mgr.go('a');
    log.length = 0;
    await mgr.push('ghost');
    expect(log).toEqual([]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('a');
  });

  it.each<[string, ScenePopOptions]>([
    ['{}', {}],
    ['{ keep: false }', { keep: false }],
  ])('pop(%s) behaves like a plain pop', async (_label, options) => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    mgr.pop(options);
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:enter']);
    log.length = 0;
    await mgr.push('b');
    expect(log).toEqual(['a:exit', 'b:preload', 'b:init', 'b:enter']);
  });

  it('pop({ data }) delivers data to the revealed scene', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    mgr.pop({ data: 'resumed' });
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:enter:resumed']);
  });

  it.each<[string, ScenePushOptions]>([
    ['{}', {}],
    ['{ overlay: false }', { overlay: false }],
  ])('push with %s behaves like a plain push', async (_label, options) => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    log.length = 0;
    await mgr.push('b', undefined, options);
    expect(log).toEqual(['a:exit', 'b:preload', 'b:init', 'b:enter']);
    log.length = 0;
    mgr.update(0.016);
    expect(log).toEqual(['b:update:0.016', 'b:draw']);
    log.length = 0;
    mgr.pop();
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:enter']);
  });
});

describe('SceneManager — push of a scene that is already on the stack', () => {
  it('a second push of the top scene on a later frame adds nothing', async () => {
    const { mgr, log, instances } = setup(['game', 'pause']);
    await mgr.go('game');
    await mgr.push('pause');
    mgr.update(1 / 60);
    log.length = 0;

    await mgr.push('pause', 'again', { overlay: true });
    expect(mgr.stackSize).toBe(2);
    expect(log).toEqual([]);
    expect(mgr.current).toBe(instances.pause[0]);
    expect(instances.pause.length).toBe(1);

    mgr.pop();
    expect(log).toEqual(['pause:exit', 'pause:destroy', 'game:enter']);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current).toBe(instances.game[0]);

    log.length = 0;
    mgr.update(1 / 60);
    expect(log).toEqual([`game:update:${1 / 60}`, 'game:draw']);
  });

  it('a push of a scene lower on the stack adds nothing', async () => {
    const { mgr, log, instances } = setup(['game', 'pause', 'settings']);
    await mgr.go('game');
    await mgr.push('pause');
    await mgr.push('settings');
    log.length = 0;

    await mgr.push('pause', 'again');
    expect(mgr.stackSize).toBe(3);
    expect(log).toEqual([]);
    expect(mgr.current).toBe(instances.settings[0]);

    mgr.pop();
    expect(log).toEqual(['settings:exit', 'settings:destroy', 'pause:enter']);
    expect(mgr.stackSize).toBe(2);
    expect(mgr.current).toBe(instances.pause[0]);

    log.length = 0;
    mgr.pop();
    expect(log).toEqual(['pause:exit', 'pause:destroy', 'game:enter']);
    expect(mgr.current).toBe(instances.game[0]);
  });

  it('a push of the only scene on the stack adds nothing', async () => {
    const { mgr, log } = setup(['game']);
    await mgr.go('game');
    log.length = 0;

    await mgr.push('game');
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual([]);
  });

  describe('dev warning', () => {
    let warnSpy: Mock<typeof console.warn>;
    let original: unknown;

    beforeEach(() => {
      original = globals.__DEV__;
      warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      globals.__DEV__ = original;
    });

    it('warns with the scene name when __DEV__ is true', async () => {
      globals.__DEV__ = true;
      const { mgr } = setup(['game', 'pause']);
      await mgr.go('game');
      await mgr.push('pause');
      expect(warnSpy).not.toHaveBeenCalled();

      await mgr.push('pause');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const msg = warnSpy.mock.calls[0]![0] as string;
      expect(msg).toContain('[SceneManager]');
      expect(msg).toContain("push('pause')");
    });

    it('does not warn when __DEV__ is false', async () => {
      globals.__DEV__ = false;
      const { mgr } = setup(['game', 'pause']);
      await mgr.go('game');
      await mgr.push('pause');

      await mgr.push('pause');
      expect(mgr.stackSize).toBe(2);
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });
});

describe('SceneManager — kept pop', () => {
  it('pop({ keep: true }) logs exit without destroy and the next push enters only', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    mgr.pop({ keep: true });
    expect(mgr.current?.name).toBe('a');
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual(['b:exit', 'a:enter']);
    log.length = 0;
    await mgr.push('b');
    expect(mgr.current?.name).toBe('b');
    expect(mgr.stackSize).toBe(2);
    expect(log).toEqual(['a:exit', 'b:enter']);
  });

  it('a kept scene is the same instance on the next push', async () => {
    const {
      mgr,
      instances: { b: instances },
    } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    await mgr.push('b');
    expect(instances.length).toBe(1);
    expect(mgr.current).toBe(instances[0]);
  });

  it('pop({ keep: true, data }) delivers data to the revealed scene', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    mgr.pop({ keep: true, data: 'closed' });
    expect(log).toEqual(['b:exit', 'a:enter:closed']);
  });

  it('keeping a popped overlay logs exit only and no re-enter below', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    log.length = 0;
    mgr.pop({ keep: true, data: 'dropped' });
    expect(log).toEqual(['b:exit']);
    log.length = 0;
    await mgr.push('b', undefined, { overlay: true });
    expect(log).toEqual(['b:enter']);
  });

  it('a kept scene is neither updated nor drawn while off the stack', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['a:update:1', 'a:draw']);
  });

  it('go() after a kept pop destroys the kept instance', async () => {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    log.length = 0;
    await mgr.go('c');
    expect(log).toEqual(['a:exit', 'a:destroy', 'b:destroy', 'c:preload', 'c:init', 'c:enter']);
    log.length = 0;
    await mgr.push('b');
    expect(log).toEqual(['c:exit', 'b:preload', 'b:init', 'b:enter']);
  });

  it('go() to the kept scene itself restarts it from a fresh instance', async () => {
    const {
      mgr,
      log,
      instances: { b: instances },
    } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    log.length = 0;
    await mgr.go('b');
    expect(log).toEqual(['a:exit', 'a:destroy', 'b:destroy', 'b:preload', 'b:init', 'b:enter']);
    expect(instances.length).toBe(2);
    expect(mgr.current).toBe(instances[1]);
  });

  it('an animated go() after a kept pop destroys the kept instance when the out phase ends', async () => {
    const { mgr, log } = setup(['a', 'b', 'c'], { transition: fadeTransition(1) });
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    log.length = 0;
    void mgr.go('c');
    expect(log).toEqual(['c:preload']);
    mgr.update(1.0); // 'out' done → switch to c, then the tick drives c
    expect(log).toEqual([
      'c:preload',
      'a:exit',
      'a:destroy',
      'b:destroy',
      'c:init',
      'c:enter',
      'c:update:1',
      'c:draw',
    ]);
    mgr.update(1.0); // 'in' done
    log.length = 0;
    await mgr.push('b');
    expect(log).toEqual(['c:exit', 'b:preload', 'b:init', 'b:enter']);
  });

  it('an animated go() to the kept scene itself restarts it from a fresh instance', async () => {
    const {
      mgr,
      log,
      instances: { b: instances },
    } = setup(['a', 'b'], { transition: fadeTransition(1) });
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    log.length = 0;
    void mgr.go('b');
    mgr.update(1.0); // 'out' done → switch, then the tick drives the new b
    expect(log).toEqual([
      'b:preload',
      'a:exit',
      'a:destroy',
      'b:destroy',
      'b:init',
      'b:enter',
      'b:update:1',
      'b:draw',
    ]);
    mgr.update(1.0); // 'in' done
    expect(instances.length).toBe(2);
    expect(mgr.current).toBe(instances[1]);
    log.length = 0;
    // The fresh instance is on the stack, so a push of it adds nothing and does not preload or init it again
    await mgr.push('b');
    expect(log).toEqual([]);
    expect(mgr.stackSize).toBe(1);
    expect(instances.length).toBe(2);
  });

  it('destroy() destroys a kept instance and the next go re-inits it', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b');
    mgr.pop({ keep: true });
    log.length = 0;
    mgr.destroy();
    expect(log).toEqual(['a:exit', 'a:destroy', 'b:destroy']);
    log.length = 0;
    await mgr.go('b');
    expect(log).toEqual(['b:preload', 'b:init', 'b:enter']);
  });
});

describe('SceneManager — overlay push', () => {
  it('overlay push logs no exit on the scene below', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    log.length = 0;
    await mgr.push('b', undefined, { overlay: true });
    expect(mgr.current?.name).toBe('b');
    expect(mgr.stackSize).toBe(2);
    expect(log).toEqual(['b:preload', 'b:init', 'b:enter']);
  });

  it('passes data when pushing an overlay', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b', 'hello', { overlay: true });
    expect(log).toContain('b:enter:hello');
  });

  it('update drives the scene below then the overlay, update-then-draw each', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    log.length = 0;
    mgr.update(0.016);
    expect(log).toEqual(['a:update:0.016', 'a:draw', 'b:update:0.016', 'b:draw']);
  });

  it('nested overlays update and draw bottom-up', async () => {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    await mgr.push('c', undefined, { overlay: true });
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['a:update:1', 'a:draw', 'b:update:1', 'b:draw', 'c:update:1', 'c:draw']);
  });

  it('a plain push on top of an overlay exits the overlay only and hides the stack', async () => {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    log.length = 0;
    await mgr.push('c');
    expect(log).toEqual(['b:exit', 'c:preload', 'c:init', 'c:enter']);
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['c:update:1', 'c:draw']);
  });

  it('pop of an overlay logs no re-enter on the scene below', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    log.length = 0;
    mgr.pop();
    expect(mgr.current?.name).toBe('a');
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual(['b:exit', 'b:destroy']);
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['a:update:1', 'a:draw']);
  });

  it('after popping an overlay above a plain push, only the plain scene is driven', async () => {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    await mgr.push('b');
    await mgr.push('c', undefined, { overlay: true });
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['b:update:1', 'b:draw', 'c:update:1', 'c:draw']);
    log.length = 0;
    mgr.pop();
    expect(log).toEqual(['c:exit', 'c:destroy']);
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['b:update:1', 'b:draw']);
    log.length = 0;
    mgr.pop();
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:enter']);
  });

  it('go from an overlay stack destroys both scenes and clears the overlay flags', async () => {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    log.length = 0;
    await mgr.go('c');
    expect(mgr.stackSize).toBe(1);
    expect(log).toEqual([
      'b:exit',
      'b:destroy',
      'a:exit',
      'a:destroy',
      'c:preload',
      'c:init',
      'c:enter',
    ]);
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['c:update:1', 'c:draw']);
  });

  it('destroy then re-go does not leak overlay flags', async () => {
    const { mgr, log } = setup(['a', 'b']);
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    mgr.destroy();
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['b:update:1', 'b:draw']);
  });

  it('a fade transition started while an overlay is up still drives the scene below', async () => {
    const { mgr, log } = setup(['a', 'b', 'c'], { transition: fadeTransition(1) });
    await mgr.go('a');
    await mgr.push('b', undefined, { overlay: true });
    log.length = 0;
    void mgr.go('c');
    expect(mgr.transitionPhase).toBe('out');
    log.length = 0;
    mgr.update(0.5);
    expect(log).toEqual(['a:update:0.5', 'a:draw', 'b:update:0.5', 'b:draw']);

    mgr.update(0.5); // 'out' done → switch to c
    mgr.update(1.0); // 'in' done
    log.length = 0;
    mgr.update(1);
    expect(log).toEqual(['c:update:1', 'c:draw']);
  });
});

describe('SceneManager — transitions', () => {
  it('runs a fade transition between scenes', async () => {
    const { mgr, log } = setup(['a', 'b'], { transition: fadeTransition(1) });
    await mgr.go('a');
    log.length = 0;

    // Start transition to b
    void mgr.go('b');
    expect(mgr.isTransitioning).toBe(true);
    expect(mgr.transitionPhase).toBe('out');

    // Update through 'out' phase
    mgr.update(1.0); // Completes 'out', switches scene, starts 'in'
    expect(log).toContain('a:exit');
    expect(log).toContain('a:destroy');
    expect(log).toContain('b:enter');
    expect(mgr.transitionPhase).toBe('in');

    // Update through 'in' phase
    log.length = 0;
    mgr.update(1.0); // Completes 'in'
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current?.name).toBe('b');
  });

  it('reports correct transition progress', async () => {
    const { mgr } = setup(['a', 'b'], { transition: fadeTransition(1) });
    await mgr.go('a');
    void mgr.go('b');

    expect(mgr.transitionProgress).toBe(0);
    mgr.update(0.5);
    expect(mgr.transitionProgress).toBeCloseTo(0.5, 5);
  });

  it('the fade-in restarts from 0 and takes the full duration', async () => {
    const { mgr } = setup(['a', 'b'], { transition: fadeTransition(1) });
    await mgr.go('a');
    void mgr.go('b');

    mgr.update(1.0); // 'out' done → 'in' starts
    expect(mgr.transitionPhase).toBe('in');
    expect(mgr.transitionProgress).toBe(0);

    mgr.update(0.5);
    expect(mgr.isTransitioning).toBe(true);
    expect(mgr.transitionPhase).toBe('in');
    expect(mgr.transitionProgress).toBeCloseTo(0.5, 5);

    mgr.update(0.5);
    expect(mgr.isTransitioning).toBe(false);
  });

  it('no transition when first scene is loaded', async () => {
    const { mgr } = setup(['a'], { transition: fadeTransition(1) });
    await mgr.go('a');
    expect(mgr.isTransitioning).toBe(false);
  });
});

describe('SceneManager — destroy', () => {
  it('allows re-use after destroy', async () => {
    const { mgr, log } = setup(['a']);
    await mgr.go('a');
    mgr.destroy();
    log.length = 0;
    await mgr.go('a');
    expect(mgr.current?.name).toBe('a');
    // Should re-init since it was destroyed
    expect(log).toContain('a:preload');
    expect(log).toContain('a:init');
  });
});

describe('SceneManager — restart', () => {
  it('instant path: go(sameScene) builds fresh World and instance', async () => {
    const {
      mgr,
      instances: { game: instances },
    } = setup(['game']);

    await mgr.go('game');
    const firstWorld = instances[0]!.world;
    const e1 = firstWorld.spawn();
    expect(instances.length).toBe(1);

    await mgr.go('game');
    expect(instances.length).toBe(2);
    expect(instances[1]).not.toBe(instances[0]);

    // Fresh World: distinct object, entity counter restarted
    const secondWorld = instances[1]!.world;
    expect(secondWorld).not.toBe(firstWorld);
    const e2 = secondWorld.spawn();
    // Both worlds start from the same initial ID — proves second world is fresh
    expect(e2).toBe(e1);
  });

  it('instant path: restart calls full lifecycle on new instance', async () => {
    const { mgr, log } = setup(['game']);

    await mgr.go('game');
    log.length = 0;
    await mgr.go('game');

    expect(log).toEqual(['game:exit', 'game:destroy', 'game:preload', 'game:init', 'game:enter']);
  });

  it('transition path: go(sameScene) builds fresh instance', async () => {
    const {
      mgr,
      instances: { game: instances },
    } = setup(['game'], { transition: fadeTransition(1) });

    await mgr.go('game');
    expect(instances.length).toBe(1);

    // Restart via transition
    void mgr.go('game');
    expect(instances.length).toBe(2);
    expect(instances[1]).not.toBe(instances[0]);

    // Complete the transition
    mgr.update(1.0); // 'out' done → switch
    mgr.update(1.0); // 'in' done
    expect(mgr.current?.name).toBe('game');
    expect(mgr.current).toBe(instances[1]);
  });

  it('transition restart: push after restart does not re-init the live instance', async () => {
    const mgr = new SceneManager();
    mgr.setTransition(fadeTransition(1));
    const instances: Scene[] = [];
    const initCounts: number[] = [];

    mgr.register('game', (world, camera) => {
      const idx = instances.length;
      initCounts.push(0);
      const s: Scene = {
        name: 'game',
        world,
        camera,
        onInit() {
          initCounts[idx] = (initCounts[idx] ?? 0) + 1;
        },
      };
      instances.push(s);
      return s;
    });

    // First entry via instant path (no current scene → no transition)
    await mgr.go('game');
    expect(initCounts[0]).toBe(1);

    // Restart via transition
    void mgr.go('game');
    mgr.update(1.0); // 'out' done → switch; instances[1].onInit fires
    mgr.update(1.0); // 'in' done
    expect(initCounts[1]).toBe(1);

    // push(sameScene) adds nothing: the restarted instance is already on the stack
    await mgr.push('game');
    expect(initCounts[1]).toBe(1);
    expect(instances.length).toBe(2);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current).toBe(instances[1]);
  });
});

describe('SceneManager — async preload', () => {
  it('instant path: awaits onPreload before onInit and onEnter', async () => {
    const log: string[] = [];
    let resolvePreload!: () => void;
    const preloadPromise = new Promise<void>((r) => {
      resolvePreload = r;
    });

    const mgr = new SceneManager();
    mgr.register('slow', (world, camera) => ({
      name: 'slow',
      world,
      camera,
      onPreload() {
        log.push('slow:preload');
        return preloadPromise;
      },
      onInit() {
        log.push('slow:init');
      },
      onEnter() {
        log.push('slow:enter');
      },
    }));

    const goPromise = mgr.go('slow');
    // Preload started but not resolved — init/enter must not have fired
    expect(log).toEqual(['slow:preload']);

    resolvePreload();
    await goPromise;
    expect(log).toEqual(['slow:preload', 'slow:init', 'slow:enter']);
  });

  it('push: exits the current scene, then awaits onPreload before onInit and onEnter', async () => {
    let resolvePreload!: () => void;
    const preloadPromise = new Promise<void>((r) => {
      resolvePreload = r;
    });

    const { mgr, log } = setup(['a']);
    mgr.register('slow', (world, camera) => ({
      name: 'slow',
      world,
      camera,
      onPreload() {
        log.push('slow:preload');
        return preloadPromise;
      },
      onInit() {
        log.push('slow:init');
      },
      onEnter(data?: unknown) {
        log.push(`slow:enter:${data}`);
      },
    }));
    await mgr.go('a');
    log.length = 0;

    const pushPromise = mgr.push('slow', 'payload');
    expect(log).toEqual(['a:exit', 'slow:preload']);
    // A macrotask later every queued microtask has run: with the preload still
    // unresolved, init/enter must not have fired.
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(log).toEqual(['a:exit', 'slow:preload']);

    resolvePreload();
    await pushPromise;
    expect(log).toEqual(['a:exit', 'slow:preload', 'slow:init', 'slow:enter:payload']);
    expect(mgr.current?.name).toBe('slow');
    expect(mgr.stackSize).toBe(2);
  });

  it('transition path: awaits onPreload before onInit and onEnter', async () => {
    let resolvePreload!: () => void;
    const preloadPromise = new Promise<void>((r) => {
      resolvePreload = r;
    });

    const { mgr, log } = setup(['a'], { transition: fadeTransition(1) });
    mgr.register('b', (world, camera) => ({
      name: 'b',
      world,
      camera,
      onPreload() {
        log.push('b:preload');
        return preloadPromise;
      },
      onInit() {
        log.push('b:init');
      },
      onEnter() {
        log.push('b:enter');
      },
    }));

    await mgr.go('a');
    log.length = 0;

    // Start transition — preload begins concurrently with fade-out
    void mgr.go('b');
    expect(log).toContain('b:preload');

    // Complete 'out' phase — preload not done, should hold
    mgr.update(1.0);
    expect(log).not.toContain('b:init');
    expect(log).not.toContain('b:enter');

    // Resolve preload and let the microtask run: the settle handler completes the
    // switch itself, with no further update().
    resolvePreload();
    await Promise.resolve();

    expect(log).toContain('b:init');
    expect(log).toContain('b:enter');
    // init must precede enter
    expect(log.indexOf('b:init')).toBeLessThan(log.indexOf('b:enter'));
  });

  it('transition path: rejecting onPreload unblocks the transition (no hang)', async () => {
    const { mgr, log } = setup(['a'], { transition: fadeTransition(1) });
    mgr.register('b', (world, camera) => ({
      name: 'b',
      world,
      camera,
      onPreload(): Promise<void> {
        return Promise.reject(new Error('asset fail'));
      },
      onInit() {
        log.push('b:init');
      },
      onEnter() {
        log.push('b:enter');
      },
    }));

    await mgr.go('a');
    log.length = 0;

    void mgr.go('b');

    // 'out' done — rejection handler hasn't run yet (microtask queue)
    mgr.update(1.0);
    expect(log).not.toContain('b:enter');

    // Let the rejection handler settle
    await Promise.resolve();
    await Promise.resolve();

    // The rejection handler completes the switch itself, with no further update().
    expect(log).toContain('b:enter');
    mgr.update(1.0); // 'in' done
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current?.name).toBe('b');
  });
});

describe('SceneManager — rejected onPreload (instant go / push)', () => {
  /**
   * Registers `level`, whose `onPreload` rejects on the first attempt only.
   * Every instance logs all hooks; the built instances are returned in order.
   */
  function registerFailingOnce(mgr: SceneManager, log: string[], error: Error): Scene[] {
    const logging = createTestScene('level', log);
    const instances: Scene[] = [];
    let failed = false;
    mgr.register('level', (world, camera) => {
      const scene: Scene = {
        ...logging(world, camera),
        onPreload(): Promise<void> {
          log.push('level:preload');
          if (failed) return Promise.resolve();
          failed = true;
          return Promise.reject(error);
        },
      };
      instances.push(scene);
      return scene;
    });
    return instances;
  }

  it('instant go(): rejects with the onPreload error and leaves no current scene', async () => {
    const error = new Error('asset fail');
    const { mgr, log } = setup(['first']);
    registerFailingOnce(mgr, log, error);
    await mgr.go('first');
    log.length = 0;

    await expect(mgr.go('level')).rejects.toBe(error);

    expect(log).toEqual(['first:exit', 'first:destroy', 'level:preload', 'level:destroy']);
    expect(mgr.current).toBeUndefined();
    expect(mgr.stackSize).toBe(0);
  });

  it('instant go(): a retry preloads, inits and enters a fresh instance', async () => {
    const { mgr, log } = setup(['first']);
    const instances = registerFailingOnce(mgr, log, new Error('asset fail'));
    await mgr.go('first');
    await mgr.go('level').catch(() => {});
    log.length = 0;

    await mgr.go('level');

    expect(log).toEqual(['level:preload', 'level:init', 'level:enter']);
    expect(instances).toHaveLength(2);
    expect(instances[1]).not.toBe(instances[0]);
    expect(mgr.current).toBe(instances[1]);
    expect(mgr.stackSize).toBe(1);
  });

  it('push(): rejects with the onPreload error and re-enters the scene below with no data', async () => {
    const error = new Error('asset fail');
    const { mgr, log } = setup(['first']);
    registerFailingOnce(mgr, log, error);
    await mgr.go('first');
    log.length = 0;

    await expect(mgr.push('level', 'payload')).rejects.toBe(error);

    expect(log).toEqual(['first:exit', 'level:preload', 'level:destroy', 'first:enter']);
    expect(mgr.current?.name).toBe('first');
    expect(mgr.stackSize).toBe(1);
  });

  it('push(): a retry exits the scene below once, then preloads, inits and enters', async () => {
    const { mgr, log } = setup(['first']);
    const instances = registerFailingOnce(mgr, log, new Error('asset fail'));
    await mgr.go('first');
    await mgr.push('level').catch(() => {});
    log.length = 0;

    await mgr.push('level', 'payload');

    expect(log).toEqual(['first:exit', 'level:preload', 'level:init', 'level:enter:payload']);
    expect(instances).toHaveLength(2);
    expect(mgr.current).toBe(instances[1]);
    expect(mgr.stackSize).toBe(2);
  });

  it('overlay push(): rejects and gives the scene below no lifecycle call', async () => {
    const error = new Error('asset fail');
    const { mgr, log } = setup(['first']);
    registerFailingOnce(mgr, log, error);
    await mgr.go('first');
    log.length = 0;

    await expect(mgr.push('level', undefined, { overlay: true })).rejects.toBe(error);

    expect(log).toEqual(['level:preload', 'level:destroy']);
    expect(mgr.current?.name).toBe('first');
    expect(mgr.stackSize).toBe(1);

    log.length = 0;
    await mgr.push('level', undefined, { overlay: true });
    expect(log).toEqual(['level:preload', 'level:init', 'level:enter']);
    expect(mgr.stackSize).toBe(2);
  });

  it('no hook runs twice and none is skipped across the failure and the retry', async () => {
    const { mgr, log } = setup(['first']);
    registerFailingOnce(mgr, log, new Error('asset fail'));
    await mgr.go('first');

    await mgr.push('level').catch(() => {});
    await mgr.push('level');
    mgr.pop();
    mgr.destroy();

    // `level` is built twice: the failed instance gets preload + destroy only,
    // the retried one the full cycle. `first` exits once per push and is
    // re-entered once after the failure and once by the pop.
    expect(log).toEqual([
      'first:preload',
      'first:init',
      'first:enter',
      'first:exit',
      'level:preload',
      'level:destroy',
      'first:enter',
      'first:exit',
      'level:preload',
      'level:init',
      'level:enter',
      'level:exit',
      'level:destroy',
      'first:enter',
      'first:exit',
      'first:destroy',
    ]);
  });
});

describe('SceneManager — dev warning', () => {
  withDev(true);

  let warnSpy: Mock<typeof console.warn>;

  beforeEach(() => {
    warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('warns with unknown scene name and registered names', async () => {
    const { mgr } = setup(['menu', 'play']);

    await mgr.go('ghost');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const msg = warnSpy.mock.calls[0]![0] as string;
    expect(msg).toContain('ghost');
    expect(msg).toContain('menu');
    expect(msg).toContain('play');
  });

  it('does not warn when __DEV__ is false', async () => {
    globals.__DEV__ = false;
    const mgr = new SceneManager();

    await mgr.go('ghost');

    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('SceneManager — overlapping transitions / stall fix', () => {
  it('activates superseding scene when its preload settles even if update() stops', async () => {
    let resolveCPreload!: () => void;
    const cPreload = new Promise<void>((r) => {
      resolveCPreload = r;
    });

    const mgr = new SceneManager();
    mgr.setTransition(fadeTransition(1));
    mgr.register('a', (world, camera) => ({ name: 'a', world, camera }));
    // b has a never-resolving preload, simulating a long concurrent load
    mgr.register('b', (world, camera) => ({
      name: 'b',
      world,
      camera,
      onPreload: () => new Promise<void>(() => {}),
    }));
    mgr.register('c', (world, camera) => ({
      name: 'c',
      world,
      camera,
      onPreload: () => cPreload,
    }));

    await mgr.go('a');
    void mgr.go('b'); // first animated go (gen 1)
    void mgr.go('c'); // supersedes b (gen 2, pendingScene = c)

    // Drive out-phase to completion with a large dt
    mgr.update(2.0);

    // Out-phase done but c's preload not resolved — held at the guard
    expect(mgr.current?.name).toBe('a');

    // update() stops (simulating backgrounding). Resolve c's preload.
    resolveCPreload();
    await Promise.resolve();

    // Settle handler must re-drive activation without a further update() call.
    expect(mgr.current?.name).toBe('c');
  });

  it('stale handler from superseded go() does not resolve the guard for the live transition', async () => {
    let resolveBPreload!: () => void;
    let resolveCPreload!: () => void;
    const bPreload = new Promise<void>((r) => {
      resolveBPreload = r;
    });
    const cPreload = new Promise<void>((r) => {
      resolveCPreload = r;
    });
    const log: string[] = [];

    const mgr = new SceneManager();
    mgr.setTransition(fadeTransition(1));
    mgr.register('a', (world, camera) => ({ name: 'a', world, camera }));
    mgr.register('b', (world, camera) => ({
      name: 'b',
      world,
      camera,
      onPreload: () => bPreload,
    }));
    mgr.register('c', (world, camera) => ({
      name: 'c',
      world,
      camera,
      onPreload: () => cPreload,
      onEnter: () => log.push('c:enter'),
    }));

    await mgr.go('a');
    void mgr.go('b'); // gen 1
    void mgr.go('c'); // gen 2 — supersedes b

    // Resolve b's stale preload first
    resolveBPreload();
    await Promise.resolve();

    // Drive out-phase to completion
    mgr.update(2.0);

    // c must NOT have entered — its own preload is still pending
    expect(log).not.toContain('c:enter');
    expect(mgr.current?.name).not.toBe('c');

    // Resolve c's preload — activation should complete via settle handler
    resolveCPreload();
    await Promise.resolve();

    expect(mgr.current?.name).toBe('c');
    expect(log).toContain('c:enter');
  });
});

describe('SceneManager — superseded go()', () => {
  it('go() during the out-phase destroys the pending target and a later push builds a new instance', async () => {
    const {
      mgr,
      log,
      instances: { a: aInstances },
    } = setup(['first', 'a', 'b'], { transition: fadeTransition(1) });
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    expect(aInstances.length).toBe(1);
    void mgr.go('b');
    expect(log).toEqual(['a:preload', 'a:destroy', 'b:preload']);

    mgr.update(1.0); // 'out' done → switch to b
    mgr.update(1.0); // 'in' done
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current?.name).toBe('b');
    expect(log.filter((e) => e === 'b:init')).toHaveLength(1);
    expect(log.filter((e) => e === 'b:enter')).toHaveLength(1);
    expect(log).not.toContain('a:init');
    expect(log).not.toContain('a:enter');

    log.length = 0;
    await mgr.push('a');
    expect(aInstances.length).toBe(2);
    expect(mgr.current).toBe(aInstances[1]);
    expect(mgr.current).not.toBe(aInstances[0]);
    expect(log).toEqual(['b:exit', 'a:preload', 'a:init', 'a:enter']);
  });

  it('go(name) twice during one out-phase destroys the first instance and enters the second', async () => {
    const { mgr, log } = setup(['first'], { transition: fadeTransition(1) });
    const instances: Scene[] = [];
    mgr.register('a', (world, camera) => {
      const idx = instances.length;
      const s: Scene = {
        name: 'a',
        world,
        camera,
        onInit() {
          log.push(`a${idx}:init`);
        },
        onEnter() {
          log.push(`a${idx}:enter`);
        },
        onDestroy() {
          log.push(`a${idx}:destroy`);
        },
      };
      instances.push(s);
      return s;
    });
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    void mgr.go('a');
    expect(instances.length).toBe(2);
    expect(log).toEqual(['a0:destroy']);

    mgr.update(1.0); // 'out' done → switch
    mgr.update(1.0); // 'in' done
    expect(mgr.current).toBe(instances[1]);
    expect(log).toEqual(['a0:destroy', 'first:exit', 'first:destroy', 'a1:init', 'a1:enter']);
  });

  it('destroy() with a pending target destroys it once with no onInit/onEnter; a later go() works', async () => {
    const { mgr, log } = setup(['first', 'a'], { transition: fadeTransition(1) });
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    mgr.destroy();
    expect(log).toEqual(['a:preload', 'a:destroy', 'first:exit', 'first:destroy']);
    expect(mgr.current).toBeUndefined();
    expect(mgr.isTransitioning).toBe(false);

    log.length = 0;
    mgr.update(1.0);
    mgr.update(1.0);
    expect(log).toEqual([]);

    await mgr.go('a');
    expect(mgr.current?.name).toBe('a');
    expect(log).toEqual(['a:preload', 'a:init', 'a:enter']);
  });

  it('a superseded target whose onPreload resolves late is never inited or entered', async () => {
    let resolveA!: () => void;
    const aPreload = new Promise<void>((r) => {
      resolveA = r;
    });
    const { mgr, log } = setup(['first', 'b'], { transition: fadeTransition(1) });
    mgr.register('a', (world, camera) => ({
      name: 'a',
      world,
      camera,
      onPreload() {
        log.push('a:preload');
        return aPreload;
      },
      onInit() {
        log.push('a:init');
      },
      onEnter() {
        log.push('a:enter');
      },
      onDestroy() {
        log.push('a:destroy');
      },
    }));
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    void mgr.go('b');
    mgr.update(1.0); // 'out' done → switch to b
    mgr.update(1.0); // 'in' done
    expect(mgr.current?.name).toBe('b');

    resolveA();
    await Promise.resolve();
    await Promise.resolve();
    mgr.update(1.0);

    expect(mgr.current?.name).toBe('b');
    expect(mgr.isTransitioning).toBe(false);
    expect(log).not.toContain('a:init');
    expect(log).not.toContain('a:enter');
    expect(log.filter((e) => e === 'a:destroy')).toHaveLength(1);
  });

  it('an instant go() during a fade-out cancels the fade and destroys the pending target', async () => {
    const { mgr, log } = setup(['first', 'a', 'c'], { transition: fadeTransition(1) });
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    expect(mgr.transitionPhase).toBe('out');
    mgr.setTransition(noneTransition());
    await mgr.go('c');
    expect(log).toEqual([
      'a:preload',
      'a:destroy',
      'first:exit',
      'first:destroy',
      'c:preload',
      'c:init',
      'c:enter',
    ]);
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current?.name).toBe('c');

    log.length = 0;
    mgr.update(1.0);
    mgr.update(1.0);
    expect(mgr.current?.name).toBe('c');
    expect(log).toEqual(['c:update:1', 'c:draw', 'c:update:1', 'c:draw']);
  });

  it('an instant go() during a fade-in ends the fade-in too', async () => {
    const { mgr, log } = setup(['first', 'a', 'c'], { transition: fadeTransition(1) });
    await mgr.go('first');

    void mgr.go('a');
    mgr.update(1.0);
    expect(mgr.transitionPhase).toBe('in');
    mgr.setTransition(noneTransition());
    log.length = 0;
    await mgr.go('c');

    expect(log).toEqual(['a:exit', 'a:destroy', 'c:preload', 'c:init', 'c:enter']);
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.transitionPhase).toBe(null);
    expect(mgr.current?.name).toBe('c');
  });

  it('a superseded go() leaves a pending target that is still on the stack to the stack teardown', async () => {
    const { mgr, log } = setup(['first', 'b']);
    // One Scene object handed back on every factory call, so the animated go()
    // target below is the very instance that is already on the stack.
    const shared = createTestScene('shared', log)(new World(), new Camera2D());
    mgr.register('shared', () => shared);
    await mgr.go('first');
    await mgr.push('shared');
    mgr.setTransition(fadeTransition(1));
    log.length = 0;

    void mgr.go('shared');
    void mgr.go('b');
    expect(log).toEqual(['shared:preload', 'b:preload']);
    expect(mgr.current).toBe(shared);

    mgr.update(1.0); // 'out' done → switch to b
    expect(log).toEqual([
      'shared:preload',
      'b:preload',
      'shared:exit',
      'shared:destroy',
      'first:exit',
      'first:destroy',
      'b:init',
      'b:enter',
      'b:update:1',
      'b:draw',
    ]);
    expect(mgr.current?.name).toBe('b');
  });

  it('a superseded go() leaves a pending target that is also a kept scene to the kept teardown', async () => {
    const { mgr, log } = setup(['first', 'b']);
    const shared = createTestScene('shared', log)(new World(), new Camera2D());
    mgr.register('shared', () => shared);
    await mgr.go('first');
    await mgr.push('shared');
    mgr.pop({ keep: true });
    mgr.setTransition(fadeTransition(1));
    log.length = 0;

    void mgr.go('shared');
    void mgr.go('b');
    expect(log).toEqual(['shared:preload', 'b:preload']);

    mgr.update(1.0); // 'out' done → switch to b
    expect(log).toEqual([
      'shared:preload',
      'b:preload',
      'first:exit',
      'first:destroy',
      'shared:destroy',
      'b:init',
      'b:enter',
      'b:update:1',
      'b:draw',
    ]);
    expect(mgr.current?.name).toBe('b');
  });
});

describe('SceneManager — stack teardown sequence', () => {
  /** `a` with `b` pushed on top, `c` registered, and the log cleared. */
  async function stackAThenB(): Promise<{ mgr: SceneManager; log: string[] }> {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;
    return { mgr, log };
  }

  it('instant go() exits and destroys each stacked scene once, top first', async () => {
    const { mgr, log } = await stackAThenB();
    await mgr.go('c');
    expect(log).toEqual([
      'b:exit',
      'b:destroy',
      'a:exit',
      'a:destroy',
      'c:preload',
      'c:init',
      'c:enter',
    ]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('c');
  });

  it('pop() exits and destroys only the top scene, once', async () => {
    const { mgr, log } = await stackAThenB();
    mgr.pop();
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:enter']);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('a');
  });

  it('destroy() exits and destroys each stacked scene once, top first', async () => {
    const { mgr, log } = await stackAThenB();
    mgr.destroy();
    expect(log).toEqual(['b:exit', 'b:destroy', 'a:exit', 'a:destroy']);
    expect(mgr.stackSize).toBe(0);
    expect(mgr.current).toBeUndefined();

    // Nothing is left to tear down a second time.
    log.length = 0;
    mgr.destroy();
    expect(log).toEqual([]);
  });

  it('faded go() exits and destroys each stacked scene once, top first, when the out phase ends', async () => {
    const { mgr, log } = await stackAThenB();
    mgr.setTransition(fadeTransition(1));
    void mgr.go('c');
    expect(log).toEqual(['c:preload']);

    mgr.update(0.5); // mid 'out' — the old stack is still live
    expect(log).toEqual(['c:preload', 'b:update:0.5', 'b:draw']);

    log.length = 0;
    mgr.update(0.5); // 'out' done → switch to c, then the tick drives c
    expect(log).toEqual([
      'b:exit',
      'b:destroy',
      'a:exit',
      'a:destroy',
      'c:init',
      'c:enter',
      'c:update:0.5',
      'c:draw',
    ]);

    log.length = 0;
    mgr.update(1.0); // 'in' done
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('c');
    expect(log).toEqual(['c:update:1', 'c:draw']);
  });
});

describe('SceneManager — push/pop during a pending go()', () => {
  withDev(false);

  it('push of the pending name during the fade-out is refused; the target inits then enters once', async () => {
    const { mgr, log } = setup([], { transition: fadeTransition(1) });
    registerCounted(mgr, 'first', log);
    const aInstances = registerCounted(mgr, 'a', log);
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    await mgr.push('a');
    mgr.update(1.0); // 'out' done → switch to a

    expect(count(log, 'first0:exit')).toBe(1);
    expect(log).toEqual(['a0:preload', 'first0:exit', 'first0:destroy', 'a0:init', 'a0:enter']);
    expect(aInstances.length).toBe(1);
    expect(mgr.current).toBe(aInstances[0]);
    expect(mgr.stackSize).toBe(1);
  });

  it('pop during the fade-out is refused: no lifecycle calls, stack unchanged', async () => {
    const { mgr, log } = setup([], { transition: fadeTransition(1) });
    registerCounted(mgr, 'first', log);
    registerCounted(mgr, 'second', log);
    const aInstances = registerCounted(mgr, 'a', log);
    await mgr.go('first');
    await mgr.push('second');
    log.length = 0;

    void mgr.go('a');
    mgr.pop();
    expect(log).toEqual(['a0:preload']);
    expect(mgr.stackSize).toBe(2);
    expect(mgr.current?.name).toBe('second');

    mgr.update(1.0); // 'out' done → switch to a
    expect(log).toEqual([
      'a0:preload',
      'second0:exit',
      'second0:destroy',
      'first0:exit',
      'first0:destroy',
      'a0:init',
      'a0:enter',
    ]);
    expect(mgr.current).toBe(aInstances[0]);
    expect(mgr.stackSize).toBe(1);
  });

  it('a pop after a refused push of the pending name leaves the pending instance untouched', async () => {
    const { mgr, log } = setup([], { transition: fadeTransition(1) });
    registerCounted(mgr, 'first', log);
    const aInstances = registerCounted(mgr, 'a', log);
    await mgr.go('first');
    log.length = 0;

    void mgr.go('a');
    await mgr.push('a');
    mgr.pop();
    expect(log).toEqual(['a0:preload']);
    expect(mgr.stackSize).toBe(1);

    mgr.update(1.0); // 'out' done → switch to a
    expect(log).toEqual(['a0:preload', 'first0:exit', 'first0:destroy', 'a0:init', 'a0:enter']);
    expect(mgr.current).toBe(aInstances[0]);
  });

  it('a refused pop of an older same-name scene leaves the pending instance destroyable by a superseding go()', async () => {
    const { mgr, log } = setup([], { transition: fadeTransition(1) });
    registerCounted(mgr, 'first', log);
    const aInstances = registerCounted(mgr, 'a', log);
    const bInstances = registerCounted(mgr, 'b', log);
    await mgr.go('first');
    await mgr.push('a');

    void mgr.go('a'); // pending a1; a0 is on the stack
    mgr.pop();
    void mgr.go('b'); // supersedes a1
    mgr.update(1.0); // 'out' done → switch to b
    mgr.update(1.0); // 'in' done

    expect(aInstances.length).toBe(2);
    expect(mgr.current).toBe(bInstances[0]);
    expect(mgr.stackSize).toBe(1);
    for (const id of ['first0', 'a0', 'a1']) expect(count(log, `${id}:destroy`)).toBe(1);
    expect(count(log, 'b0:destroy')).toBe(0);
    expect(log).toEqual([
      'first0:preload',
      'first0:init',
      'first0:enter',
      'first0:exit',
      'a0:preload',
      'a0:init',
      'a0:enter',
      'a1:preload',
      'a1:destroy',
      'b0:preload',
      'a0:exit',
      'a0:destroy',
      'first0:exit',
      'first0:destroy',
      'b0:init',
      'b0:enter',
    ]);
  });

  it('warns once per manager for repeated refused push/pop calls', async () => {
    globals.__DEV__ = true;
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { mgr } = setup(['first', 'second', 'a'], { transition: fadeTransition(1) });
      await mgr.go('first');
      await mgr.push('second');

      void mgr.go('a');
      await mgr.push('a');
      mgr.pop();
      await mgr.push('second');
      mgr.pop();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const msg = warnSpy.mock.calls[0]![0] as string;
      expect(msg).toContain('[SceneManager]');
      expect(msg).toContain('push');
      expect(msg).toContain('pop');
      expect(mgr.stackSize).toBe(2);

      const { mgr: other } = setup(['first', 'a'], { transition: fadeTransition(1) });
      await other.go('first');
      void other.go('a');
      other.pop();
      expect(warnSpy).toHaveBeenCalledTimes(2);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('refuses silently when __DEV__ is false', async () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { mgr } = setup(['first', 'a'], { transition: fadeTransition(1) });
      await mgr.go('first');
      void mgr.go('a');
      await mgr.push('a');
      expect(mgr.stackSize).toBe(1);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('push and pop work again once the fade-out has finished, during the fade-in and after', async () => {
    const { mgr, log } = setup([], { transition: fadeTransition(1) });
    registerCounted(mgr, 'first', log);
    registerCounted(mgr, 'a', log);
    registerCounted(mgr, 'b', log);
    await mgr.go('first');
    void mgr.go('a');
    mgr.update(1.0); // 'out' done → a is current, 'in' running
    expect(mgr.transitionPhase).toBe('in');
    log.length = 0;

    await mgr.push('b');
    expect(log).toEqual(['a0:exit', 'b0:preload', 'b0:init', 'b0:enter']);
    expect(mgr.stackSize).toBe(2);
    log.length = 0;
    mgr.pop();
    expect(log).toEqual(['b0:exit', 'b0:destroy', 'a0:enter']);
    expect(mgr.stackSize).toBe(1);

    mgr.update(1.0); // 'in' done
    expect(mgr.isTransitioning).toBe(false);
    log.length = 0;
    await mgr.push('b');
    mgr.pop();
    expect(log).toEqual([
      'a0:exit',
      'b1:preload',
      'b1:init',
      'b1:enter',
      'b1:exit',
      'b1:destroy',
      'a0:enter',
    ]);
    expect(mgr.current?.name).toBe('a');
  });
});

describe('SceneManager — go() from inside onEnter', () => {
  /** Like `createTestScene`, but `onEnter` logs and then runs `enter`. */
  function registerRedirecting(
    mgr: SceneManager,
    name: string,
    log: string[],
    enter: () => void,
  ): void {
    const base = createTestScene(name, log);
    mgr.register(name, (world, camera) => {
      const scene = base(world, camera);
      return {
        ...scene,
        onEnter(data?: unknown) {
          scene.onEnter?.(data);
          enter();
        },
      };
    });
  }

  it('an animated go() whose target calls go() from onEnter ends on the redirect target', async () => {
    const { mgr, log } = setup(['a', 'next'], { transition: fadeTransition(1) });
    registerRedirecting(mgr, 'b', log, () => void mgr.go('next'));
    await mgr.go('a');
    log.length = 0;

    void mgr.go('b');
    mgr.update(1.0); // 'out' done → b enters and redirects: a new 'out' is running
    expect(mgr.current?.name).toBe('b');
    expect(mgr.transitionPhase).toBe('out');
    expect(mgr.transitionProgress).toBe(0);

    mgr.update(1.0); // second 'out' done → next is current, 'in' running
    expect(mgr.current?.name).toBe('next');
    expect(mgr.transitionPhase).toBe('in');
    mgr.update(1.0); // 'in' done
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current?.name).toBe('next');
    expect(mgr.stackSize).toBe(1);

    expect(count(log, 'b:exit')).toBe(1);
    expect(count(log, 'b:destroy')).toBe(1);
    expect(count(log, 'next:init')).toBe(1);
    expect(count(log, 'next:enter')).toBe(1);
    expect(log.indexOf('b:destroy')).toBeLessThan(log.indexOf('next:init'));
  });

  it('later go() and push() calls work after a go() from onEnter', async () => {
    const { mgr, log } = setup(['a', 'next', 'hub', 'pause'], { transition: fadeTransition(1) });
    registerRedirecting(mgr, 'b', log, () => void mgr.go('next'));
    await mgr.go('a');
    void mgr.go('b');
    for (let i = 0; i < 3; i++) mgr.update(1.0);
    expect(mgr.current?.name).toBe('next');
    expect(mgr.isTransitioning).toBe(false);

    log.length = 0;
    await mgr.push('pause');
    expect(log).toEqual(['next:exit', 'pause:preload', 'pause:init', 'pause:enter']);
    expect(mgr.stackSize).toBe(2);
    mgr.pop();
    expect(mgr.current?.name).toBe('next');

    log.length = 0;
    void mgr.go('hub');
    expect(mgr.transitionPhase).toBe('out');
    mgr.update(1.0);
    mgr.update(1.0);
    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current?.name).toBe('hub');
    expect(mgr.stackSize).toBe(1);
    expect(count(log, 'next:destroy')).toBe(1);
    expect(count(log, 'hub:enter')).toBe(1);
  });

  it('go(name, data) from onEnter delivers the data to the redirect target', async () => {
    const { mgr, log } = setup(['a', 'next'], { transition: fadeTransition(1) });
    registerRedirecting(mgr, 'b', log, () => void mgr.go('next', 'payload'));
    await mgr.go('a');

    void mgr.go('b', 'first');
    for (let i = 0; i < 3; i++) mgr.update(1.0);

    expect(mgr.current?.name).toBe('next');
    expect(log).toContain('b:enter:first');
    expect(log).toContain('next:enter:payload');
  });

  it('an instant go() from onEnter leaves no transition running', async () => {
    const { mgr, log } = setup(['a', 'next'], { transition: fadeTransition(1) });
    let redirect: Promise<void> | undefined;
    registerRedirecting(mgr, 'b', log, () => {
      mgr.setTransition(noneTransition());
      redirect = mgr.go('next');
    });
    await mgr.go('a');

    void mgr.go('b');
    mgr.update(1.0);
    await redirect;

    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.transitionPhase).toBe(null);
    expect(mgr.current?.name).toBe('next');
    expect(mgr.stackSize).toBe(1);
    expect(count(log, 'b:destroy')).toBe(1);
    expect(count(log, 'next:enter')).toBe(1);
  });

  it('destroy() from onEnter leaves no transition running', async () => {
    const { mgr, log } = setup(['a'], { transition: fadeTransition(1) });
    registerRedirecting(mgr, 'b', log, () => mgr.destroy());
    await mgr.go('a');

    void mgr.go('b');
    mgr.update(1.0);

    expect(mgr.isTransitioning).toBe(false);
    expect(mgr.current).toBeUndefined();
    expect(count(log, 'b:destroy')).toBe(1);
  });
});

describe('SceneManager — overlapping instant go() / push()', () => {
  function deferred(): { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void } {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const macrotask = (): Promise<void> => new Promise<void>((r) => setTimeout(r, 0));

  /** Like `registerCounted`, with `onPreload` returning what `preload()` gives. */
  function registerLoading(
    mgr: SceneManager,
    name: string,
    log: string[],
    preload: () => void | Promise<void> = () => {},
  ): Scene[] {
    const instances: Scene[] = [];
    mgr.register(name, (world, camera) => {
      const id = `${name}${instances.length}`;
      const s: Scene = {
        name,
        world,
        camera,
        onPreload() {
          log.push(`${id}:preload`);
          return preload();
        },
        onInit() {
          log.push(`${id}:init`);
        },
        onEnter(data?: unknown) {
          log.push(`${id}:enter${data ? `:${data}` : ''}`);
        },
        onExit() {
          log.push(`${id}:exit`);
        },
        onDestroy() {
          log.push(`${id}:destroy`);
        },
      };
      instances.push(s);
      return s;
    });
    return instances;
  }

  it('a go() during the preload of another go() supersedes it', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const levelLoad = deferred();
    registerLoading(mgr, 'level', log, () => levelLoad.promise);
    const menus = registerLoading(mgr, 'menu', log);

    const first = mgr.go('level');
    await macrotask();
    await mgr.go('menu');
    levelLoad.resolve();
    await first;

    expect(log).toEqual([
      'level0:preload',
      'level0:destroy',
      'menu0:preload',
      'menu0:init',
      'menu0:enter',
    ]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current).toBe(menus[0]);
  });

  it.each([
    ['a preload that returns nothing', false],
    ['a pending preload', true],
  ])('go() of one name twice in a row enters one fresh instance once: %s', async (_label, slow) => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    const menus = registerLoading(mgr, 'menu', log, () => (slow ? load.promise : undefined));

    const first = mgr.go('menu');
    const second = mgr.go('menu', 'data');
    await macrotask();
    load.resolve();
    await Promise.all([first, second]);

    expect(log).toEqual([
      'menu0:preload',
      'menu0:destroy',
      'menu1:preload',
      'menu1:init',
      'menu1:enter:data',
    ]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current).toBe(menus[1]);

    log.length = 0;
    mgr.pop();
    expect(log).toEqual([]);
  });

  it('two go() calls to different names in one tick enter only the second', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    registerLoading(mgr, 'a', log);
    registerLoading(mgr, 'b', log);

    void mgr.go('a');
    void mgr.go('b');
    await macrotask();

    expect(log).toEqual(['a0:preload', 'a0:destroy', 'b0:preload', 'b0:init', 'b0:enter']);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('b');
  });

  it('a second push() of a scene that is still preloading adds nothing', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log, () => load.promise);
    await mgr.go('game');
    log.length = 0;

    const first = mgr.push('pause', 'one');
    await macrotask();
    const second = mgr.push('pause', 'two');
    await macrotask();
    expect(log).toEqual(['game0:exit', 'pause0:preload']);
    expect(mgr.stackSize).toBe(1);

    load.resolve();
    await Promise.all([first, second]);
    expect(log).toEqual(['game0:exit', 'pause0:preload', 'pause0:init', 'pause0:enter:one']);
    expect(mgr.stackSize).toBe(2);
  });

  it('a second push() of a scene whose preload then rejects rejects with the same error', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    const error = new Error('asset fail');
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log, () => load.promise);
    await mgr.go('game');
    log.length = 0;

    const first = mgr.push('pause');
    const second = mgr.push('pause');
    load.reject(error);
    const [firstResult, secondResult] = await Promise.allSettled([first, second]);
    expect(firstResult).toEqual({ status: 'rejected', reason: error });
    expect(secondResult).toEqual({ status: 'rejected', reason: error });

    expect(log).toEqual(['game0:exit', 'pause0:preload', 'pause0:destroy', 'game0:enter']);
    expect(mgr.stackSize).toBe(1);
  });

  it('destroy() during the preload of an instant go() destroys the target unentered', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    registerLoading(mgr, 'level', log, () => load.promise);

    const going = mgr.go('level');
    await macrotask();
    mgr.destroy();
    load.resolve();
    await going;

    expect(log).toEqual(['level0:preload', 'level0:destroy']);
    expect(mgr.stackSize).toBe(0);
    expect(mgr.current).toBeUndefined();

    log.length = 0;
    await mgr.go('level');
    expect(log).toEqual(['level1:preload', 'level1:init', 'level1:enter']);
  });

  it('an instant go() during the preload of a push() destroys the pushed scene unentered', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log, () => load.promise);
    registerLoading(mgr, 'menu', log);
    await mgr.go('game');
    log.length = 0;

    const pushing = mgr.push('pause');
    await macrotask();
    await mgr.go('menu');
    load.resolve();
    await pushing;

    expect(log).toEqual([
      'game0:exit',
      'pause0:preload',
      'pause0:destroy',
      'game0:exit',
      'game0:destroy',
      'menu0:preload',
      'menu0:init',
      'menu0:enter',
    ]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('menu');
  });

  it('destroy() during the preload of a push() destroys the pushed scene unentered', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log, () => load.promise);
    await mgr.go('game');
    log.length = 0;

    const pushing = mgr.push('pause');
    await macrotask();
    mgr.destroy();
    load.resolve();
    await pushing;

    expect(log).toEqual([
      'game0:exit',
      'pause0:preload',
      'pause0:destroy',
      'game0:exit',
      'game0:destroy',
    ]);
    expect(mgr.stackSize).toBe(0);
  });

  it('an animated go() during the preload of a push() supersedes the push', async () => {
    const mgr = new SceneManager();
    mgr.setTransition(fadeTransition(1));
    const log: string[] = [];
    const load = deferred();
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log, () => load.promise);
    registerLoading(mgr, 'menu', log);
    await mgr.go('game');
    log.length = 0;

    const pushing = mgr.push('pause');
    await macrotask();
    void mgr.go('menu');
    expect(log).toEqual(['game0:exit', 'pause0:preload', 'pause0:destroy', 'menu0:preload']);

    // The push gave the scene below an onExit; it is current again for the fade-out.
    load.resolve();
    await pushing;
    expect(log.slice(4)).toEqual(['game0:enter']);
    expect(mgr.stackSize).toBe(1);

    mgr.update(1.0);
    expect(log.slice(5)).toEqual(['game0:exit', 'game0:destroy', 'menu0:init', 'menu0:enter']);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('menu');
  });

  it('a superseded go() whose preload then rejects still rejects, and changes nothing', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const load = deferred();
    const error = new Error('asset fail');
    registerLoading(mgr, 'level', log, () => load.promise);
    registerLoading(mgr, 'menu', log);

    const first = mgr.go('level');
    await mgr.go('menu');
    log.length = 0;
    load.reject(error);

    await expect(first).rejects.toBe(error);
    expect(log).toEqual([]);
    expect(mgr.current?.name).toBe('menu');
    expect(mgr.stackSize).toBe(1);
  });

  it('a push() of a kept scene superseded by go() in the same tick does not land', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log);
    registerLoading(mgr, 'menu', log);
    await mgr.go('game');
    await mgr.push('pause');
    mgr.pop({ keep: true });
    log.length = 0;

    const pushing = mgr.push('pause');
    const going = mgr.go('menu');
    await Promise.all([pushing, going]);

    expect(log).toEqual([
      'game0:exit',
      'game0:exit',
      'game0:destroy',
      'pause0:destroy',
      'menu0:preload',
      'menu0:init',
      'menu0:enter',
    ]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current?.name).toBe('menu');
  });

  it('two push() calls of a kept scene in one tick enter it once', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    registerLoading(mgr, 'game', log);
    const pauses = registerLoading(mgr, 'pause', log);
    await mgr.go('game');
    await mgr.push('pause');
    mgr.pop({ keep: true });
    log.length = 0;

    const first = mgr.push('pause', 'one');
    const second = mgr.push('pause', 'two');
    // The second call settles after the first has put the scene on the stack
    await second;
    expect(mgr.stackSize).toBe(2);
    expect(mgr.current).toBe(pauses[0]);
    await first;

    expect(log).toEqual(['game0:exit', 'pause0:enter:one']);
    expect(mgr.stackSize).toBe(2);
    expect(pauses.length).toBe(1);
  });

  it('a kept scene pushed twice in one tick can be popped and pushed again', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'pause', log);
    await mgr.go('game');
    await mgr.push('pause');
    mgr.pop({ keep: true });
    await Promise.all([mgr.push('pause'), mgr.push('pause')]);
    mgr.pop({ keep: true });
    log.length = 0;

    await mgr.push('pause');
    expect(log).toEqual(['game0:exit', 'pause0:enter']);
    expect(mgr.stackSize).toBe(2);
    expect(mgr.current?.name).toBe('pause');
  });

  it('two push() calls in one tick of a scene that is already stacked add nothing', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    const games = registerLoading(mgr, 'game', log);
    await mgr.go('game');
    log.length = 0;

    await Promise.all([mgr.push('game'), mgr.push('game')]);
    expect(log).toEqual([]);
    expect(mgr.stackSize).toBe(1);
    expect(mgr.current).toBe(games[0]);
  });

  it('a go() and an overlay push() in one tick run each onInit right before its own onEnter', async () => {
    const mgr = new SceneManager();
    const log: string[] = [];
    registerLoading(mgr, 'game', log);
    registerLoading(mgr, 'hud', log);

    const going = mgr.go('game');
    const pushing = mgr.push('hud', undefined, { overlay: true });
    await Promise.all([going, pushing]);

    expect(log).toEqual([
      'game0:preload',
      'hud0:preload',
      'game0:init',
      'game0:enter',
      'hud0:init',
      'hud0:enter',
    ]);
    expect(mgr.stackSize).toBe(2);
    expect(mgr.current?.name).toBe('hud');
  });
});

describe('SceneManager — a scene that leaves the stack in its own onUpdate', () => {
  function registerLeaving(mgr: SceneManager, log: string[], leave: () => void): void {
    let left = false;
    mgr.register('game', (world, camera) => ({
      name: 'game',
      world,
      camera,
      onUpdate() {
        log.push('game:update');
        if (left) return;
        left = true;
        leave();
      },
      onDraw() {
        log.push('game:draw');
      },
      onDestroy() {
        log.push('game:destroy');
      },
    }));
  }

  it('is not drawn after an instant go() destroyed it', async () => {
    const { mgr, log } = setup(['gameover']);
    registerLeaving(mgr, log, () => void mgr.go('gameover'));
    await mgr.go('game');
    log.length = 0;

    mgr.update(0.016);

    expect(log).toEqual(['game:update', 'game:destroy', 'gameover:preload']);
  });

  it('is not drawn after it popped itself', async () => {
    const { mgr, log } = setup(['menu']);
    registerLeaving(mgr, log, () => mgr.pop());
    await mgr.go('menu');
    await mgr.push('game');
    log.length = 0;

    mgr.update(0.016);

    expect(log).toEqual(['game:update', 'game:destroy', 'menu:enter']);
  });

  it('is still drawn when it only started a push() or an animated go()', async () => {
    const { mgr, log } = setup(['pause']);
    registerLeaving(mgr, log, () => void mgr.push('pause', undefined, { overlay: true }));
    await mgr.go('game');
    log.length = 0;

    mgr.update(0.016);

    expect(log).toEqual(['game:update', 'pause:preload', 'game:draw']);
  });
});

describe('SceneManager — overlapping push() calls', () => {
  type Gate = { resolve: () => void; reject: (err: Error) => void };

  /** Registers `name` with an `onPreload` that settles only through the returned gate. */
  function registerGated(mgr: SceneManager, log: string[], name: string): Gate {
    const gate: Gate = { resolve: () => {}, reject: () => {} };
    const logging = createTestScene(name, log);
    mgr.register(name, (world, camera) => ({
      ...logging(world, camera),
      onPreload(): Promise<void> {
        log.push(`${name}:preload`);
        return new Promise((resolve, reject) => {
          gate.resolve = resolve;
          gate.reject = reject;
        });
      },
    }));
    return gate;
  }

  it('two pushes in one tick: each covered scene exits once and re-enters once', async () => {
    const { mgr, log } = setup(['a', 'b', 'c']);
    await mgr.go('a');
    log.length = 0;

    await Promise.all([mgr.push('b'), mgr.push('c')]);

    expect(log).toEqual([
      'a:exit',
      'b:preload',
      'c:preload',
      'b:init',
      'b:enter',
      'b:exit',
      'c:init',
      'c:enter',
    ]);
    expect(mgr.stackSize).toBe(3);

    log.length = 0;
    mgr.pop();
    mgr.pop();
    expect(log).toEqual(['c:exit', 'c:destroy', 'b:enter', 'b:exit', 'b:destroy', 'a:enter']);
  });

  it('two pushes onto an empty stack: the first to land exits before the second enters', async () => {
    const { mgr, log } = setup(['b', 'c']);

    await Promise.all([mgr.push('b'), mgr.push('c')]);

    expect(log.slice(2)).toEqual(['b:init', 'b:enter', 'b:exit', 'c:init', 'c:enter']);
  });

  it('a slow push lands on top of a later, faster one and exits it', async () => {
    const { mgr, log } = setup(['a', 'fast']);
    const slow = registerGated(mgr, log, 'slow');
    await mgr.go('a');
    log.length = 0;

    const first = mgr.push('slow');
    await mgr.push('fast');
    expect(log).toEqual(['a:exit', 'slow:preload', 'fast:preload', 'fast:init', 'fast:enter']);

    log.length = 0;
    slow.resolve();
    await first;
    expect(log).toEqual(['fast:exit', 'slow:init', 'slow:enter']);
    expect(mgr.current?.name).toBe('slow');
  });

  it('a pop() during a preload: the revealed scene exits when the push lands', async () => {
    const { mgr, log } = setup(['a', 'b']);
    const gate = registerGated(mgr, log, 'c');
    await mgr.go('a');
    await mgr.push('b');
    log.length = 0;

    const pushed = mgr.push('c');
    mgr.pop();
    expect(log).toEqual(['b:exit', 'c:preload', 'b:destroy', 'a:enter']);

    log.length = 0;
    gate.resolve();
    await pushed;
    expect(log).toEqual(['a:exit', 'c:init', 'c:enter']);
    expect(mgr.stackSize).toBe(2);
  });

  it('a rejected preload while a second push is pending: the scene below exits again', async () => {
    const error = new Error('asset fail');
    const { mgr, log } = setup(['a']);
    const b = registerGated(mgr, log, 'b');
    const c = registerGated(mgr, log, 'c');
    await mgr.go('a');
    log.length = 0;

    const first = mgr.push('b');
    const second = mgr.push('c');
    b.reject(error);
    await expect(first).rejects.toBe(error);
    expect(log).toEqual(['a:exit', 'b:preload', 'c:preload', 'b:destroy', 'a:enter']);

    log.length = 0;
    c.resolve();
    await second;
    expect(log).toEqual(['a:exit', 'c:init', 'c:enter']);

    log.length = 0;
    mgr.pop();
    expect(log).toEqual(['c:exit', 'c:destroy', 'a:enter']);
  });

  it('two rejected preloads re-enter the scene below once', async () => {
    const { mgr, log } = setup(['a']);
    const b = registerGated(mgr, log, 'b');
    const c = registerGated(mgr, log, 'c');
    await mgr.go('a');
    log.length = 0;

    const pushes = Promise.allSettled([mgr.push('b'), mgr.push('c')]);
    b.reject(new Error('b fail'));
    c.reject(new Error('c fail'));
    expect((await pushes).map((result) => result.status)).toEqual(['rejected', 'rejected']);

    expect(log.filter((entry) => entry.startsWith('a:'))).toEqual(['a:exit', 'a:enter']);
    expect(mgr.stackSize).toBe(1);
  });

  it('an overlay that landed during a rejected push: its pop() re-enters the scene below', async () => {
    const { mgr, log } = setup(['a', 'spinner']);
    const gate = registerGated(mgr, log, 'level');
    await mgr.go('a');
    log.length = 0;

    const pushed = mgr.push('level');
    await mgr.push('spinner', undefined, { overlay: true });
    gate.reject(new Error('asset fail'));
    await expect(pushed).rejects.toThrow('asset fail');
    mgr.pop({ data: 'dropped' });

    expect(log.filter((entry) => entry.startsWith('a:'))).toEqual(['a:exit', 'a:enter']);
    expect(mgr.current?.name).toBe('a');
  });

  it('go() from the onExit a landing push causes: the pushed scene is destroyed, never entered', async () => {
    const { mgr, log } = setup(['a', 'end']);
    const gate = registerGated(mgr, log, 'slow');
    const logging = createTestScene('fast', log);
    let left = false;
    mgr.register('fast', (world, camera) => ({
      ...logging(world, camera),
      onExit() {
        log.push('fast:exit');
        if (left) return;
        left = true;
        void mgr.go('end');
      },
    }));
    await mgr.go('a');
    const pushed = mgr.push('slow');
    await mgr.push('fast', undefined, { overlay: true });

    gate.resolve();
    await pushed;
    await Promise.resolve();

    expect(log.filter((entry) => entry.startsWith('slow:'))).toEqual([
      'slow:preload',
      'slow:destroy',
    ]);
    expect(mgr.current?.name).toBe('end');
    expect(mgr.stackSize).toBe(1);
  });
});

describe('SceneManager — onPreload that throws under an animated go()', () => {
  it('enters the target anyway, and push() and pop() work afterwards', async () => {
    const { mgr, log } = setup(['a', 'menu'], { transition: fadeTransition(1) });
    const logging = createTestScene('level', log);
    mgr.register('level', (world, camera) => ({
      ...logging(world, camera),
      onPreload(): void {
        throw new Error('bad asset table');
      },
    }));
    await mgr.go('a');
    log.length = 0;

    await mgr.go('level');
    expect(mgr.isTransitioning).toBe(true);
    await Promise.resolve();
    mgr.update(1);
    mgr.update(1);

    expect(log.filter((entry) => !entry.includes('update') && !entry.includes('draw'))).toEqual([
      'a:exit',
      'a:destroy',
      'level:init',
      'level:enter',
    ]);
    expect(mgr.isTransitioning).toBe(false);

    await mgr.push('menu');
    expect(mgr.stackSize).toBe(2);
    mgr.pop();
    expect(mgr.current?.name).toBe('level');
  });
});
