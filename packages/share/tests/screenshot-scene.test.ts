import { describe, expect, test } from 'bun:test';
import {
  type AsyncCaptureSource,
  type CaptureSource,
  createScreenshotScene,
} from '../src/index.js';

function makeSource(): CaptureSource & { calls: number } {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    makeImageSnapshot() {
      calls++;
      return {
        width: () => 100,
        height: () => 200,
        encodeToBytes: () => new Uint8Array([1, 2, 3]),
      };
    },
  };
}

describe('createScreenshotScene', () => {
  test('capture(id) returns the matching result', async () => {
    const source = makeSource();
    const scene = createScreenshotScene({
      source,
      targets: [
        { id: 'play', width: 1080, height: 1920 },
        { id: 'ios', width: 1284, height: 2778 },
      ],
    });
    const r = await scene.capture('play');
    expect(r?.target.id).toBe('play');
    expect(r?.screenshot.width).toBe(100);
  });

  test('capture returns null for unknown id', async () => {
    const source = makeSource();
    const scene = createScreenshotScene({
      source,
      targets: [{ id: 'play', width: 1, height: 1 }],
    });
    expect(await scene.capture('missing')).toBeNull();
  });

  test('captureAll yields one result per target in order', async () => {
    const source = makeSource();
    const scene = createScreenshotScene({
      source,
      targets: [
        { id: 'a', width: 1, height: 1 },
        { id: 'b', width: 2, height: 2 },
        { id: 'c', width: 3, height: 3 },
      ],
    });
    const results = await scene.captureAll();
    expect(results.map((r) => r.target.id)).toEqual(['a', 'b', 'c']);
    expect(source.calls).toBe(3);
  });

  test('an async setup hook settles before each capture', async () => {
    const order: string[] = [];
    const inner = makeSource();
    const source: CaptureSource = {
      makeImageSnapshot() {
        order.push('snap');
        return inner.makeImageSnapshot();
      },
    };
    const scene = createScreenshotScene({
      source,
      targets: [
        { id: 'a', width: 1, height: 1 },
        { id: 'b', width: 2, height: 2 },
      ],
      async setup(t) {
        await Promise.resolve();
        order.push(`setup:${t.id}`);
      },
    });
    await scene.captureAll();
    expect(order).toEqual(['setup:a', 'snap', 'setup:b', 'snap']);
  });

  // Records the (RN-Skia format code, quality) pair of every encode: JPEG=3, PNG=4.
  function makeRecordingSource(): CaptureSource & { encodes: (number | undefined)[][] } {
    const encodes: (number | undefined)[][] = [];
    return {
      encodes,
      makeImageSnapshot: () => ({
        width: () => 1,
        height: () => 1,
        encodeToBytes: (fmt?: number, quality?: number) => {
          encodes.push([fmt, quality]);
          return new Uint8Array([1]);
        },
      }),
    };
  }

  test('scene defaults apply to a target with no overrides; per-target values override', async () => {
    const source = makeRecordingSource();
    const scene = createScreenshotScene({
      source,
      defaults: { format: 'jpeg', quality: 70 },
      targets: [
        { id: 'plain', width: 1, height: 1 },
        { id: 'both', width: 1, height: 1, format: 'png', quality: 50 },
        { id: 'quality-only', width: 1, height: 1, quality: 40 },
        { id: 'format-only', width: 1, height: 1, format: 'png' },
        { id: 'zero', width: 1, height: 1, quality: 0 },
      ],
    });
    const results = await scene.captureAll();
    expect(source.encodes).toEqual([
      [3, 70],
      [4, 50],
      [3, 40],
      [4, 70],
      [3, 0],
    ]);
    expect(results.map((r) => r.screenshot.format)).toEqual(['jpeg', 'png', 'jpeg', 'png', 'jpeg']);
  });

  test('capture(id) applies the same override rule as captureAll', async () => {
    const source = makeRecordingSource();
    const scene = createScreenshotScene({
      source,
      defaults: { format: 'jpeg', quality: 70 },
      targets: [
        { id: 'plain', width: 1, height: 1 },
        { id: 'both', width: 1, height: 1, format: 'png', quality: 50 },
      ],
    });
    const r = await scene.capture('both');
    expect(source.encodes).toEqual([[4, 50]]);
    expect(r?.screenshot.format).toBe('png');
  });

  test('without scene defaults a target falls back to png at quality 90', async () => {
    const source = makeRecordingSource();
    const scene = createScreenshotScene({
      source,
      targets: [
        { id: 'plain', width: 1, height: 1 },
        { id: 'jpeg', width: 1, height: 1, format: 'jpeg', quality: 55 },
      ],
    });
    const results = await scene.captureAll();
    expect(source.encodes).toEqual([
      [4, 90],
      [3, 55],
    ]);
    expect(results.map((r) => r.screenshot.format)).toEqual(['png', 'jpeg']);
  });

  test('failed captures are skipped by captureAll', async () => {
    const source: CaptureSource = {
      makeImageSnapshot: () => null,
    };
    const scene = createScreenshotScene({
      source,
      targets: [{ id: 'a', width: 1, height: 1 }],
    });
    expect(await scene.captureAll()).toEqual([]);
  });
});

describe('createScreenshotScene — sync and promise-returning encoders', () => {
  const targets = [{ id: 'play', width: 1080, height: 1920 }];
  const expected = {
    bytes: new Uint8Array([1, 2, 3]),
    base64: 'AQID',
    format: 'png',
    width: 100,
    height: 200,
  } as const;

  test('captures an image whose encoders return their value', async () => {
    const source: CaptureSource = {
      makeImageSnapshot: () => ({
        width: () => 100,
        height: () => 200,
        encodeToBytes: () => new Uint8Array([1, 2, 3]),
        encodeToBase64: () => 'AQID',
      }),
    };
    const scene = createScreenshotScene({ source, targets });
    expect((await scene.capture('play'))?.screenshot).toEqual(expected);
    expect((await scene.captureAll()).map((r) => r.screenshot)).toEqual([expected]);
  });

  test('captures an image whose encoders return promises', async () => {
    const source: AsyncCaptureSource = {
      makeImageSnapshot: () => ({
        width: () => 100,
        height: () => 200,
        encodeToBytes: () => Promise.resolve(new Uint8Array([1, 2, 3])),
        encodeToBase64: () => Promise.resolve('AQID'),
      }),
    };
    const scene = createScreenshotScene({ source, targets });
    expect((await scene.capture('play'))?.screenshot).toEqual(expected);
    expect((await scene.captureAll()).map((r) => r.screenshot)).toEqual([expected]);
  });

  test('derives base64 from a promise of bytes', async () => {
    const scene = createScreenshotScene({
      source: {
        makeImageSnapshot: () => ({
          width: () => 100,
          height: () => 200,
          encodeToBytes: () => Promise.resolve(new Uint8Array([1, 2, 3])),
        }),
      },
      targets,
    });
    expect((await scene.capture('play'))?.screenshot).toEqual(expected);
  });

  test('captureAll skips a target whose promise-returning encoder gives null', async () => {
    let snapshots = 0;
    const scene = createScreenshotScene({
      source: {
        makeImageSnapshot: () => {
          const first = snapshots++ === 0;
          return {
            width: () => 1,
            height: () => 1,
            encodeToBytes: () => Promise.resolve(first ? null : new Uint8Array([1])),
          };
        },
      },
      targets: [
        { id: 'a', width: 1, height: 1 },
        { id: 'b', width: 1, height: 1 },
      ],
    });
    const results = await scene.captureAll();
    expect(results.map((r) => r.target.id)).toEqual(['b']);
  });

  test('capture rejects when an encoder rejects', async () => {
    const reason = new Error('encode failed');
    const scene = createScreenshotScene({
      source: {
        makeImageSnapshot: () => ({
          width: () => 1,
          height: () => 1,
          encodeToBytes: () => Promise.reject(reason),
        }),
      },
      targets,
    });
    await expect(scene.capture('play')).rejects.toBe(reason);
  });
});

describe('createScreenshotScene — order of setup, snapshot and encoding', () => {
  // A macrotask, so anything the scene starts too early has time to run first.
  const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  test('captureAll finishes one target before the next setup runs', async () => {
    const order: string[] = [];
    let current = '';
    const source: AsyncCaptureSource = {
      makeImageSnapshot() {
        const id = current;
        order.push(`snap:${id}`);
        return {
          width: () => 1,
          height: () => 1,
          async encodeToBytes() {
            order.push(`bytes:${id}`);
            await nextTask();
            order.push(`bytes-done:${id}`);
            return new Uint8Array([1]);
          },
          async encodeToBase64() {
            order.push(`base64:${id}`);
            await nextTask();
            order.push(`base64-done:${id}`);
            return 'AQ==';
          },
        };
      },
    };
    const scene = createScreenshotScene({
      source,
      targets: [
        { id: 'a', width: 1, height: 1 },
        { id: 'b', width: 2, height: 2 },
      ],
      async setup(t) {
        order.push(`setup:${t.id}`);
        await nextTask();
        current = t.id;
        order.push(`setup-done:${t.id}`);
      },
    });
    const results = await scene.captureAll();
    const one = (id: string) => [
      `setup:${id}`,
      `setup-done:${id}`,
      `snap:${id}`,
      `bytes:${id}`,
      `bytes-done:${id}`,
      `base64:${id}`,
      `base64-done:${id}`,
    ];
    expect(order).toEqual([...one('a'), ...one('b')]);
    expect(results.map((r) => r.target.id)).toEqual(['a', 'b']);
  });

  test('the snapshot is taken before the next task once setup settles', async () => {
    const order: string[] = [];
    let settle: () => void = () => {};
    const scene = createScreenshotScene({
      source: {
        makeImageSnapshot() {
          order.push('snap');
          return { width: () => 1, height: () => 1, encodeToBytes: () => new Uint8Array([1]) };
        },
      },
      targets: [{ id: 'a', width: 1, height: 1 }],
      setup: () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    });
    const pending = scene.capture('a');
    await nextTask();
    expect(order).toEqual([]);
    settle();
    setTimeout(() => order.push('next-task'), 0);
    await pending;
    await nextTask();
    expect(order).toEqual(['snap', 'next-task']);
  });
});
