import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import {
  addAnimation,
  getFrame,
  parseAseprite,
  parseTexturePackerArray,
  parseTexturePackerHash,
} from '../src/sprite-sheet.js';

const g = globalThis as Record<string, unknown>;

afterEach(() => {
  g.__DEV__ = undefined;
  mock.restore();
});

describe('SpriteSheet', () => {
  describe('parseTexturePackerHash', () => {
    it('parses hash format frames', () => {
      const json = {
        frames: {
          'player_0.png': { frame: { x: 0, y: 0, w: 32, h: 32 } },
          'player_1.png': { frame: { x: 32, y: 0, w: 32, h: 32 } },
        },
      };
      const sheet = parseTexturePackerHash(json);
      expect(sheet.frames).toHaveLength(2);
      expect(sheet.frames[0]?.name).toBe('player_0.png');
      expect(sheet.frames[0]?.x).toBe(0);
      expect(sheet.frames[1]?.name).toBe('player_1.png');
      expect(sheet.frames[1]?.x).toBe(32);
      expect(sheet.frameMap.get('player_0.png')).toBe(0);
      expect(sheet.frameMap.get('player_1.png')).toBe(1);
    });

    it('handles empty frames', () => {
      const sheet = parseTexturePackerHash({ frames: {} });
      expect(sheet.frames).toHaveLength(0);
    });
  });

  describe('parseTexturePackerArray', () => {
    it('parses array format frames', () => {
      const json = {
        frames: [
          {
            filename: 'enemy_0.png',
            frame: { x: 0, y: 0, w: 64, h: 64 },
          },
          {
            filename: 'enemy_1.png',
            frame: { x: 64, y: 0, w: 64, h: 64 },
          },
        ],
      };
      const sheet = parseTexturePackerArray(json);
      expect(sheet.frames).toHaveLength(2);
      expect(sheet.frames[0]?.name).toBe('enemy_0.png');
      expect(sheet.frames[0]?.w).toBe(64);
      expect(sheet.frameMap.get('enemy_1.png')).toBe(1);
    });

    it('handles empty array', () => {
      const sheet = parseTexturePackerArray({ frames: [] });
      expect(sheet.frames).toHaveLength(0);
    });
  });

  describe('parseAseprite', () => {
    it('parses Aseprite array format', () => {
      const json = {
        frames: [
          {
            filename: 'walk_0',
            frame: { x: 0, y: 0, w: 16, h: 16 },
            duration: 100,
          },
          {
            filename: 'walk_1',
            frame: { x: 16, y: 0, w: 16, h: 16 },
            duration: 100,
          },
          {
            filename: 'walk_2',
            frame: { x: 32, y: 0, w: 16, h: 16 },
            duration: 100,
          },
        ],
        meta: {
          frameTags: [{ name: 'walk', from: 0, to: 2, direction: 'forward' }],
        },
      };
      const sheet = parseAseprite(json);
      expect(sheet.frames).toHaveLength(3);
      expect(sheet.animations.has('walk')).toBe(true);
      const walk = sheet.animations.get('walk')!;
      expect(walk.frameIndices).toEqual([0, 1, 2]);
      expect(walk.frameDuration).toBeCloseTo(0.1);
      expect(walk.loop).toBe(true);
    });

    it('names Aseprite hash-format frames by their key', () => {
      // `--format json-hash` (Aseprite's default): the values carry no `filename`.
      const json = {
        frames: {
          'idle 0.aseprite': { frame: { x: 0, y: 0, w: 16, h: 16 }, duration: 200 },
          'idle 1.aseprite': { frame: { x: 16, y: 0, w: 16, h: 16 }, duration: 200 },
        },
        meta: {
          frameTags: [{ name: 'idle', from: 0, to: 1, direction: 'forward' }],
        },
      };
      const sheet = parseAseprite(json);
      expect(sheet.frames).toHaveLength(2);
      expect(sheet.frames[0]?.name).toBe('idle 0.aseprite');
      expect(sheet.frames[1]?.name).toBe('idle 1.aseprite');
      expect(sheet.frameMap.size).toBe(2);
      expect(getFrame(sheet, 'idle 0.aseprite')).toEqual({
        name: 'idle 0.aseprite',
        x: 0,
        y: 0,
        w: 16,
        h: 16,
      });
      expect(getFrame(sheet, 'idle 1.aseprite')).toEqual({
        name: 'idle 1.aseprite',
        x: 16,
        y: 0,
        w: 16,
        h: 16,
      });
      const idle = sheet.animations.get('idle')!;
      expect(idle.frameIndices).toEqual([0, 1]);
      expect(idle.frameDuration).toBeCloseTo(0.2);
    });

    it('prefers a hash value filename over its key', () => {
      const json = {
        frames: {
          a: { filename: 'idle_0', frame: { x: 0, y: 0, w: 16, h: 16 }, duration: 200 },
          b: { frame: { x: 16, y: 0, w: 16, h: 16 }, duration: 200 },
        },
      };
      const sheet = parseAseprite(json);
      expect(sheet.frames[0]?.name).toBe('idle_0');
      expect(sheet.frames[1]?.name).toBe('b');
      expect(sheet.frameMap.get('idle_0')).toBe(0);
      expect(sheet.frameMap.has('a')).toBe(false);
      expect(sheet.frameMap.get('b')).toBe(1);
    });

    it('handles reverse direction tag', () => {
      const json = {
        frames: [
          {
            filename: 'f0',
            frame: { x: 0, y: 0, w: 8, h: 8 },
            duration: 50,
          },
          {
            filename: 'f1',
            frame: { x: 8, y: 0, w: 8, h: 8 },
            duration: 50,
          },
          {
            filename: 'f2',
            frame: { x: 16, y: 0, w: 8, h: 8 },
            duration: 50,
          },
        ],
        meta: {
          frameTags: [{ name: 'rev', from: 0, to: 2, direction: 'reverse' }],
        },
      };
      const sheet = parseAseprite(json);
      const rev = sheet.animations.get('rev')!;
      expect(rev.frameIndices).toEqual([2, 1, 0]);
    });

    it('handles pingpong direction tag', () => {
      const json = {
        frames: [
          {
            filename: 'f0',
            frame: { x: 0, y: 0, w: 8, h: 8 },
            duration: 50,
          },
          {
            filename: 'f1',
            frame: { x: 8, y: 0, w: 8, h: 8 },
            duration: 50,
          },
          {
            filename: 'f2',
            frame: { x: 16, y: 0, w: 8, h: 8 },
            duration: 50,
          },
        ],
        meta: {
          frameTags: [
            {
              name: 'bounce',
              from: 0,
              to: 2,
              direction: 'pingpong',
            },
          ],
        },
      };
      const sheet = parseAseprite(json);
      const bounce = sheet.animations.get('bounce')!;
      // 0,1,2,1 (forward then reverse, excluding endpoints)
      expect(bounce.frameIndices).toEqual([0, 1, 2, 1]);
    });

    it('handles pingpong_reverse direction tag: pingpong started from the last frame', () => {
      const frame = (i: number) => ({
        filename: `f${i}`,
        frame: { x: i * 8, y: 0, w: 8, h: 8 },
        duration: 50,
      });
      const sheet = parseAseprite({
        frames: [0, 1, 2, 3, 4].map(frame),
        meta: {
          frameTags: [
            { name: 'three', from: 0, to: 2, direction: 'pingpong_reverse' },
            { name: 'offset', from: 1, to: 4, direction: 'pingpong_reverse' },
            { name: 'two', from: 3, to: 4, direction: 'pingpong_reverse' },
            { name: 'one', from: 2, to: 2, direction: 'pingpong_reverse' },
          ],
        },
      });
      // Down to the first frame, then back up, excluding both endpoints of the return.
      expect(sheet.animations.get('three')!.frameIndices).toEqual([2, 1, 0, 1]);
      expect(sheet.animations.get('offset')!.frameIndices).toEqual([4, 3, 2, 1, 2, 3]);
      expect(sheet.animations.get('two')!.frameIndices).toEqual([4, 3]);
      expect(sheet.animations.get('one')!.frameIndices).toEqual([2]);
    });

    it('anchors each tag at its own from index and reads its own duration', () => {
      const json = {
        frames: [
          { filename: 'f0', frame: { x: 0, y: 0, w: 8, h: 8 }, duration: 100 },
          { filename: 'f1', frame: { x: 8, y: 0, w: 8, h: 8 }, duration: 100 },
          { filename: 'f2', frame: { x: 16, y: 0, w: 8, h: 8 }, duration: 50 },
          { filename: 'f3', frame: { x: 24, y: 0, w: 8, h: 8 }, duration: 50 },
          { filename: 'f4', frame: { x: 32, y: 0, w: 8, h: 8 }, duration: 50 },
        ],
        meta: {
          frameTags: [
            { name: 'idle', from: 0, to: 1, direction: 'forward' },
            { name: 'run', from: 2, to: 4, direction: 'pingpong' },
            { name: 'back', from: 2, to: 4, direction: 'reverse' },
            { name: 'tail', from: 3, to: 4, direction: 'forward' },
          ],
        },
      };
      const sheet = parseAseprite(json);
      expect(sheet.animations.size).toBe(4);
      expect(sheet.animations.get('idle')).toEqual({
        name: 'idle',
        frameIndices: [0, 1],
        frameDuration: 0.1,
        loop: true,
      });
      expect(sheet.animations.get('run')).toEqual({
        name: 'run',
        frameIndices: [2, 3, 4, 3],
        frameDuration: 0.05,
        loop: true,
      });
      expect(sheet.animations.get('back')?.frameIndices).toEqual([4, 3, 2]);
      expect(sheet.animations.get('back')?.frameDuration).toBe(0.05);
      expect(sheet.animations.get('tail')?.frameIndices).toEqual([3, 4]);
    });

    it('works without frameTags', () => {
      const json = {
        frames: [
          {
            filename: 'f0',
            frame: { x: 0, y: 0, w: 8, h: 8 },
            duration: 100,
          },
        ],
      };
      const sheet = parseAseprite(json);
      expect(sheet.frames).toHaveLength(1);
      expect(sheet.animations.size).toBe(0);
    });
  });

  describe('addAnimation', () => {
    it('adds a custom animation', () => {
      const json = {
        frames: {
          'a.png': { frame: { x: 0, y: 0, w: 16, h: 16 } },
          'b.png': { frame: { x: 16, y: 0, w: 16, h: 16 } },
        },
      };
      const sheet = parseTexturePackerHash(json);
      addAnimation(sheet, 'custom', [1, 0, 1], 0.2, false);
      const anim = sheet.animations.get('custom')!;
      expect(anim.frameIndices).toEqual([1, 0, 1]);
      expect(anim.frameDuration).toBe(0.2);
      expect(anim.loop).toBe(false);
    });
  });

  describe('getFrame', () => {
    it('returns frame by name', () => {
      const json = {
        frames: {
          'hero.png': { frame: { x: 10, y: 20, w: 30, h: 40 } },
        },
      };
      const sheet = parseTexturePackerHash(json);
      const frame = getFrame(sheet, 'hero.png');
      expect(frame).toEqual({
        name: 'hero.png',
        x: 10,
        y: 20,
        w: 30,
        h: 40,
      });
    });

    it('returns undefined for missing frame', () => {
      const json = { frames: {} };
      const sheet = parseTexturePackerHash(json);
      expect(getFrame(sheet, 'missing')).toBeUndefined();
    });
  });

  describe('rotated-frame dev warning', () => {
    it('warns naming a rotated hash frame when __DEV__ is on', () => {
      g.__DEV__ = true;
      const warn = spyOn(console, 'warn').mockImplementation(() => {});

      const sheet = parseTexturePackerHash({
        frames: { 'r.png': { frame: { x: 0, y: 0, w: 8, h: 8 }, rotated: true } },
      });

      expect(warn).toHaveBeenCalledTimes(1);
      const msg = String(warn.mock.calls[0]?.[0]);
      expect(msg).toContain('r.png');
      expect(msg).toContain('rotation');
      // Frame still parses (renders sideways, but is not dropped).
      expect(sheet.frames).toHaveLength(1);
    });

    it('warns naming a rotated array frame when __DEV__ is on', () => {
      g.__DEV__ = true;
      const warn = spyOn(console, 'warn').mockImplementation(() => {});

      parseTexturePackerArray({
        frames: [{ filename: 'a.png', frame: { x: 0, y: 0, w: 8, h: 8 }, rotated: true }],
      });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('a.png');
    });

    it('is silent when __DEV__ is unset', () => {
      g.__DEV__ = undefined;
      const warn = spyOn(console, 'warn').mockImplementation(() => {});

      parseTexturePackerHash({
        frames: { 'r.png': { frame: { x: 0, y: 0, w: 8, h: 8 }, rotated: true } },
      });

      expect(warn).not.toHaveBeenCalled();
    });

    it('does not warn for non-rotated frames even when __DEV__ is on', () => {
      g.__DEV__ = true;
      const warn = spyOn(console, 'warn').mockImplementation(() => {});

      parseTexturePackerHash({
        frames: { 'ok.png': { frame: { x: 0, y: 0, w: 8, h: 8 } } },
      });

      expect(warn).not.toHaveBeenCalled();
    });
  });
});
