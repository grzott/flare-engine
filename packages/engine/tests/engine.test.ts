import { describe, expect, it } from 'bun:test';
import { AssetManager } from '@flare-engine/assets';
import { AudioManager } from '@flare-engine/audio';
import { GameLoop } from '@flare-engine/core';
import { World } from '@flare-engine/ecs';
import { InputManager } from '@flare-engine/input';
import { Camera2D, Renderer, SpriteBatch } from '@flare-engine/render';
import { SceneManager } from '@flare-engine/scene';
import { createGame, type GameInstance } from '../src/engine.js';

describe('createGame', () => {
  it('builds each subsystem from its own leaf-package class', () => {
    const game = createGame();
    expect(game.world).toBeInstanceOf(World);
    expect(game.camera).toBeInstanceOf(Camera2D);
    expect(game.renderer).toBeInstanceOf(Renderer);
    expect(game.batch).toBeInstanceOf(SpriteBatch);
    expect(game.input).toBeInstanceOf(InputManager);
    expect(game.audio).toBeInstanceOf(AudioManager);
    expect(game.assets).toBeInstanceOf(AssetManager);
    expect(game.scenes).toBeInstanceOf(SceneManager);
    expect(game.loop).toBeInstanceOf(GameLoop);
  });

  it('starts and stops the loop', () => {
    const game = createGame();
    // Provide a custom tick to prevent actual rAF
    game.loop.tick = (cb) => {
      void cb;
      return 0;
    };
    game.loop.cancelTick = () => {};

    game.start();
    expect(game.loop.isRunning).toBe(true);
    game.stop();
    expect(game.loop.isRunning).toBe(false);
  });

  it('passes fixedDt to the loop', () => {
    const game = createGame({ fixedDt: 1 / 30 });
    expect(game.loop.clock.fixedDt).toBeCloseTo(1 / 30);
  });

  it('passes maxDt to the loop', () => {
    const game = createGame({ maxDt: 0.5 });
    const dts: number[] = [];
    game.loop.onUpdate.add((dt) => {
      dts.push(dt);
    });
    game.loop.step(1);
    expect(dts).toEqual([0.5]);
  });

  it('creates independent instances', () => {
    const a = createGame();
    const b = createGame();
    const subsystems = [
      'world',
      'camera',
      'renderer',
      'batch',
      'input',
      'audio',
      'assets',
      'scenes',
      'loop',
    ] as const satisfies readonly (keyof GameInstance)[];
    for (const key of subsystems) {
      expect(a[key], key).not.toBe(b[key]);
    }
  });

  it('uses provided assetLoader', async () => {
    const sentinel = { loadedBy: 'test-loader' };
    const requested: string[] = [];
    const game = createGame({
      assetLoader: async (entry) => {
        requested.push(entry.path);
        return sentinel;
      },
    });

    await game.assets.load([{ key: 'test', type: 'json', path: 'test.json' }]);

    expect(requested).toEqual(['test.json']);
    expect(game.assets.get('test')).toBe(sentinel);
  });

  it('defaults to a loader that resolves every entry to null', async () => {
    const game = createGame();

    await game.assets.load([{ key: 'test', type: 'json', path: 'test.json' }]);

    expect(game.assets.has('test')).toBe(true);
    expect(game.assets.get('test')).toBeNull();
  });
});
