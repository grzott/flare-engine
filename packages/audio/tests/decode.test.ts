import { describe, expect, it } from 'bun:test';
import type { AudioBufferLike, AudioContextLike } from '../src/audio-manager.js';
import { canDecode, type DecodingContext, decodeSounds } from '../src/decode.js';
import { SFXPool } from '../src/sfx-pool.js';
import { createRecordingContext, mockBuffer } from './support/audio-mocks.js';

/** A context whose decoder returns `mockBuffer(byteLength)`, and rejects an empty input. */
function decodingContext(): { ctx: DecodingContext; decoded: ArrayBuffer[] } {
  const decoded: ArrayBuffer[] = [];
  const ctx: DecodingContext = {
    ...createRecordingContext().ctx,
    async decodeAudioData(data) {
      decoded.push(data);
      if (data.byteLength === 0) throw new Error('EncodingError');
      return mockBuffer(data.byteLength);
    },
  };
  return { ctx, decoded };
}

describe('canDecode', () => {
  it('is false for a context without decodeAudioData', () => {
    expect(canDecode(createRecordingContext().ctx)).toBe(false);
  });

  it('is true for a context with decodeAudioData, and narrows it', () => {
    const ctx: AudioContextLike = decodingContext().ctx;
    expect(canDecode(ctx)).toBe(true);
    if (canDecode(ctx)) {
      const decoding: DecodingContext = ctx;
      expect(typeof decoding.decodeAudioData).toBe('function');
    }
  });

  it('is false when the member is not a function', () => {
    const ctx: AudioContextLike = { ...createRecordingContext().ctx, decodeAudioData: undefined };
    expect(canDecode(ctx)).toBe(false);
  });
});

describe('decodeSounds', () => {
  it('decodes every named source into a buffer of the same name', async () => {
    const { ctx, decoded } = decodingContext();
    const jump = new ArrayBuffer(2);
    const land = new ArrayBuffer(3);

    const result = await decodeSounds(ctx, { jump, land });

    expect(decoded).toEqual([jump, land]);
    expect([...result.buffers.keys()]).toEqual(['jump', 'land']);
    expect(result.buffers.get('jump')?.duration).toBe(2);
    expect(result.buffers.get('land')?.duration).toBe(3);
    expect(result.failures.size).toBe(0);
  });

  it('awaits a source given as a promise', async () => {
    const { ctx } = decodingContext();
    const result = await decodeSounds(ctx, { jump: Promise.resolve(new ArrayBuffer(4)) });
    expect(result.buffers.get('jump')?.duration).toBe(4);
  });

  it('reports a source that fails to decode and still decodes the others', async () => {
    const { ctx } = decodingContext();

    const result = await decodeSounds(ctx, {
      first: new ArrayBuffer(1),
      broken: new ArrayBuffer(0),
      last: new ArrayBuffer(5),
    });

    expect([...result.buffers.keys()]).toEqual(['first', 'last']);
    expect([...result.failures.keys()]).toEqual(['broken']);
    expect(result.failures.get('broken')).toEqual(new Error('EncodingError'));
  });

  it('reports a source whose promise rejects, without calling the decoder for it', async () => {
    const { ctx, decoded } = decodingContext();
    const reason = new Error('404');

    const result = await decodeSounds(ctx, {
      missing: Promise.reject(reason),
      ok: new ArrayBuffer(1),
    });

    expect(result.failures.get('missing')).toBe(reason);
    expect([...result.buffers.keys()]).toEqual(['ok']);
    expect(decoded.length).toBe(1);
  });

  it('reports a decoder that throws instead of returning a promise', async () => {
    const reason = new TypeError('detached');
    const ctx: DecodingContext = {
      ...createRecordingContext().ctx,
      decodeAudioData(): PromiseLike<AudioBufferLike> {
        throw reason;
      },
    };

    const result = await decodeSounds(ctx, { jump: new ArrayBuffer(1) });

    expect(result.buffers.size).toBe(0);
    expect(result.failures.get('jump')).toBe(reason);
  });

  it('starts every decode before any has finished', async () => {
    let started = 0;
    let startedAtFirstFinish = -1;
    const ctx: DecodingContext = {
      ...createRecordingContext().ctx,
      async decodeAudioData() {
        started++;
        await Promise.resolve();
        if (startedAtFirstFinish === -1) startedAtFirstFinish = started;
        return mockBuffer();
      },
    };

    await decodeSounds(ctx, { a: new ArrayBuffer(1), b: new ArrayBuffer(1) });

    expect(startedAtFirstFinish).toBe(2);
  });

  it('gives an empty result for no sources', async () => {
    const result = await decodeSounds(decodingContext().ctx, {});
    expect(result.buffers.size).toBe(0);
    expect(result.failures.size).toBe(0);
  });

  it('gives buffers an SFXPool can register and play', async () => {
    const rig = createRecordingContext();
    const ctx: DecodingContext = {
      ...rig.ctx,
      async decodeAudioData(data) {
        return mockBuffer(data.byteLength);
      },
    };
    const pool = new SFXPool();
    pool.connect(ctx, rig.output);

    const { buffers } = await decodeSounds(ctx, { jump: new ArrayBuffer(1) });
    for (const [name, buffer] of buffers) pool.register(name, buffer);

    expect(pool.play('jump')).not.toBeNull();
    expect(rig.sources[0]?.buffer).toBe(buffers.get('jump') ?? null);
  });
});

describe('decodeSounds with a decoder that takes more than bytes', () => {
  it('hands module ids, paths and bytes to the decoder as they are', async () => {
    const decoded: unknown[] = [];
    const ctx: AudioContextLike = {
      ...createRecordingContext().ctx,
      async decodeAudioData(data: number | string | ArrayBuffer) {
        decoded.push(data);
        return mockBuffer(1);
      },
    };
    const bytes = new ArrayBuffer(2);

    if (!canDecode<number | string>(ctx)) throw new Error('the context has a decoder');
    const { buffers, failures } = await decodeSounds(ctx, {
      asset: 17,
      file: 'file:///jump.opus',
      later: Promise.resolve(18),
      bytes,
    });

    expect(new Set(decoded)).toEqual(new Set([17, 'file:///jump.opus', 18, bytes]));
    expect([...buffers.keys()]).toEqual(['asset', 'file', 'later', 'bytes']);
    expect(failures.size).toBe(0);
  });
});

// Compile-checked: a decoder of bytes refuses a module id, and a wide decoder infers its inputs.
export function sourceTypes(
  bytesOnly: DecodingContext,
  wide: AudioContextLike & WideInputDecoder,
): Promise<unknown>[] {
  return [
    // @ts-expect-error a module id is not an ArrayBuffer
    decodeSounds(bytesOnly, { jump: 17 }),
    decodeSounds(wide, { jump: 17, land: '/land.opus' }),
  ];
}

// Compile-checked by `bun run typecheck:tests`: each of these contexts' decoders fits the
// optional member without a cast.
type DecodeMember = Pick<AudioContextLike, 'decodeAudioData'>;

/**
 * The signature of react-native-audio-api's native contexts and web `AudioContext`,
 * copied from its source at tag 0.11.7 (`src/core/BaseAudioContext.ts`,
 * `src/web-core/AudioContext.tsx`; `DecodeDataInput` is `number | string | ArrayBuffer`).
 * The package is not installed in this repo, so the copy stands in for its types.
 */
interface WideInputDecoder {
  decodeAudioData(
    input: number | string | ArrayBuffer,
    fetchOptions?: RequestInit,
  ): Promise<AudioBufferLike>;
}

/** Its web base context, at the same tag (`src/web-core/BaseAudioContext.tsx`). */
interface WebBaseDecoder {
  decodeAudioData(arrayBuffer: ArrayBuffer, fetchOptions?: RequestInit): Promise<AudioBufferLike>;
}

export function decoderAssignability(
  dom: BaseAudioContext,
  domOnline: AudioContext,
  domOffline: OfflineAudioContext,
  wide: WideInputDecoder,
  webBase: WebBaseDecoder,
): DecodeMember[] {
  return [dom, domOnline, domOffline, wide, webBase];
}
