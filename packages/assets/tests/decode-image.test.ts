import { describe, expect, it } from 'bun:test';
import {
  decodeImage,
  type SkDataLike,
  type SkiaImageDecodeModuleLike,
} from '../src/decode-image.js';
import type { SkImageLike } from '../src/texture.js';

function makeImage(w: number, h: number): SkImageLike {
  return {
    width: () => w,
    height: () => h,
    readPixels: () => null,
  };
}

function makeSentinel(): SkDataLike {
  return {} as unknown as SkDataLike;
}

describe('decodeImage', () => {
  it('success path returns the SkImageLike with readable width/height', () => {
    const image = makeImage(64, 32);
    const skia: SkiaImageDecodeModuleLike = {
      Data: { fromBytes: () => makeSentinel() },
      Image: { MakeImageFromEncoded: () => image },
    };

    const result = decodeImage(skia, new Uint8Array([1, 2, 3]));

    expect(result).not.toBeNull();
    expect(result?.width()).toBe(64);
    expect(result?.height()).toBe(32);
  });

  it('returns null when MakeImageFromEncoded returns null', () => {
    const skia: SkiaImageDecodeModuleLike = {
      Data: { fromBytes: () => makeSentinel() },
      Image: { MakeImageFromEncoded: () => null },
    };

    const result = decodeImage(skia, new Uint8Array([0xff]));

    expect(result).toBeNull();
  });

  it('returns null when Data.fromBytes throws', () => {
    let decodeCalls = 0;
    const skia: SkiaImageDecodeModuleLike = {
      Data: {
        fromBytes() {
          throw new Error('bad bytes');
        },
      },
      Image: {
        MakeImageFromEncoded() {
          decodeCalls++;
          return makeImage(1, 1);
        },
      },
    };

    expect(decodeImage(skia, new Uint8Array([0xff]))).toBeNull();
    expect(decodeCalls).toBe(0);
  });

  it('returns null when MakeImageFromEncoded throws', () => {
    const skia: SkiaImageDecodeModuleLike = {
      Data: { fromBytes: () => makeSentinel() },
      Image: {
        MakeImageFromEncoded() {
          throw new Error('bad encoding');
        },
      },
    };

    expect(decodeImage(skia, new Uint8Array([0xff]))).toBeNull();
  });

  it('passes the exact input bytes to Data.fromBytes', () => {
    const bytes = new Uint8Array([10, 20, 30, 40]);
    const received: Uint8Array[] = [];

    const skia: SkiaImageDecodeModuleLike = {
      Data: {
        fromBytes(b) {
          received.push(b);
          return makeSentinel();
        },
      },
      Image: { MakeImageFromEncoded: () => makeImage(1, 1) },
    };

    decodeImage(skia, bytes);

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(bytes);
  });

  it('passes the SkData sentinel from fromBytes to MakeImageFromEncoded', () => {
    const sentinel = makeSentinel();
    const receivedData: SkDataLike[] = [];

    const skia: SkiaImageDecodeModuleLike = {
      Data: { fromBytes: () => sentinel },
      Image: {
        MakeImageFromEncoded(data) {
          receivedData.push(data);
          return makeImage(1, 1);
        },
      },
    };

    decodeImage(skia, new Uint8Array([0]));

    expect(receivedData).toHaveLength(1);
    expect(receivedData[0]).toBe(sentinel);
  });

  describe('a react-native-skia 3 module: Image.MakeFromEncoded, which throws where v2 returns null', () => {
    // The exported module type declares the v2 name, so a v3-shaped module is cast to it.
    function v3Skia(decode: (data: SkDataLike) => SkImageLike): SkiaImageDecodeModuleLike {
      return {
        Data: { fromBytes: () => makeSentinel() },
        Image: { MakeFromEncoded: decode },
      } as unknown as SkiaImageDecodeModuleLike;
    }

    it('decodes through MakeFromEncoded when MakeImageFromEncoded is absent', () => {
      const image = makeImage(8, 4);
      const received: SkDataLike[] = [];
      const skia = v3Skia((data) => {
        received.push(data);
        return image;
      });

      expect(decodeImage(skia, new Uint8Array([1]))).toBe(image);
      expect(received).toHaveLength(1);
    });

    it('returns null when MakeFromEncoded throws', () => {
      const skia = v3Skia(() => {
        throw new Error('bad encoding');
      });

      expect(decodeImage(skia, new Uint8Array([0xff]))).toBeNull();
    });
  });

  it('calls MakeImageFromEncoded, not MakeFromEncoded, on a module that has both', () => {
    const v2Image = makeImage(1, 1);
    const skia = {
      Data: { fromBytes: () => makeSentinel() },
      Image: { MakeImageFromEncoded: () => v2Image, MakeFromEncoded: () => makeImage(2, 2) },
    };

    expect(decodeImage(skia, new Uint8Array([0]))).toBe(v2Image);
  });

  it('returns null when the module has neither decoder', () => {
    const skia = {
      Data: { fromBytes: () => makeSentinel() },
      Image: {},
    } as unknown as SkiaImageDecodeModuleLike;

    expect(decodeImage(skia, new Uint8Array([0]))).toBeNull();
  });
});
