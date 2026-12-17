import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  base64ToBytes,
  bytesToBase64,
  type CaptureOptions,
  captureScreenshot,
} from '../src/capture.js';

describe('base64 roundtrip', () => {
  test('empty buffer', () => {
    expect(bytesToBase64(new Uint8Array([]))).toBe('');
    expect(base64ToBytes('')).toEqual(new Uint8Array([]));
  });

  test('known values', () => {
    expect(bytesToBase64(new Uint8Array([102, 111, 111]))).toBe('Zm9v');
    expect(bytesToBase64(new Uint8Array([102, 111, 111, 98]))).toBe('Zm9vYg==');
    expect(bytesToBase64(new Uint8Array([102, 111, 111, 98, 97]))).toBe('Zm9vYmE=');
  });

  // Sextets 62 and 63 ('+' and '/') appear in none of the vectors above.
  // 0xfb 0xff 0xfe = 111110 111111 111111 111110 = 62 63 63 62.
  test('encodes sextets 62 and 63 as + and /', () => {
    expect(bytesToBase64(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe('+//+');
    // 0xff = 111111 11(0000) = 63 48; 0xff 0xff = 111111 111111 1111(00) = 63 63 60.
    expect(bytesToBase64(new Uint8Array([0xff]))).toBe('/w==');
    expect(bytesToBase64(new Uint8Array([0xff, 0xff]))).toBe('//8=');
  });

  test('decodes known values, with and without padding', () => {
    expect(base64ToBytes('Zm9v')).toEqual(new Uint8Array([102, 111, 111]));
    expect(base64ToBytes('Zm9vYg==')).toEqual(new Uint8Array([102, 111, 111, 98]));
    expect(base64ToBytes('Zm9vYmE=')).toEqual(new Uint8Array([102, 111, 111, 98, 97]));
    expect(base64ToBytes('+//+')).toEqual(new Uint8Array([0xfb, 0xff, 0xfe]));
    expect(base64ToBytes('/w==')).toEqual(new Uint8Array([0xff]));
    expect(base64ToBytes('//8=')).toEqual(new Uint8Array([0xff, 0xff]));
  });

  // The RFC 4648 alphabet in index order is the sextets 0..63, so it must map
  // to exactly these 48 bytes. Group k packs sextets 4k..4k+3 into
  // (16k | k>>2), ((4(k%4)+1)<<4 | k), (0x80 | 4k+3). Any permutation of the
  // alphabet changes at least one byte in one direction.
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  // biome-ignore format: one sextet group per row
  const ALPHABET_BYTES = new Uint8Array([
    0x00, 0x10, 0x83,
    0x10, 0x51, 0x87,
    0x20, 0x92, 0x8b,
    0x30, 0xd3, 0x8f,
    0x41, 0x14, 0x93,
    0x51, 0x55, 0x97,
    0x61, 0x96, 0x9b,
    0x71, 0xd7, 0x9f,
    0x82, 0x18, 0xa3,
    0x92, 0x59, 0xa7,
    0xa2, 0x9a, 0xab,
    0xb2, 0xdb, 0xaf,
    0xc3, 0x1c, 0xb3,
    0xd3, 0x5d, 0xb7,
    0xe3, 0x9e, 0xbb,
    0xf3, 0xdf, 0xbf,
  ]);

  test('every alphabet character is pinned in both directions', () => {
    expect(bytesToBase64(ALPHABET_BYTES)).toBe(ALPHABET);
    expect(base64ToBytes(ALPHABET)).toEqual(ALPHABET_BYTES);
  });

  test('roundtrip preserves binary', () => {
    const src = new Uint8Array(256);
    for (let i = 0; i < 256; i++) src[i] = i;
    const encoded = bytesToBase64(src);
    const decoded = base64ToBytes(encoded);
    expect(decoded).toEqual(src);
  });

  // Only the '=' at the end is padding. One anywhere else is not in the
  // alphabet, so it decodes as sextet -1 and sets every bit above its place.
  // These bytes are what the decoder returned before the padding was found
  // with a loop instead of /=+$/; they are pinned, not specified.
  test('padding is removed at the end only', () => {
    expect(base64ToBytes('=')).toEqual(new Uint8Array([]));
    expect(base64ToBytes('====')).toEqual(new Uint8Array([]));
    expect(base64ToBytes('Zm9v====')).toEqual(new Uint8Array([102, 111, 111]));
    expect(base64ToBytes('Zm9vYg=\n=\n')).toEqual(new Uint8Array([102, 111, 111, 98]));
    expect(base64ToBytes('Zm=9v')).toEqual(new Uint8Array([0xff, 0xff, 0xfd]));
    expect(base64ToBytes('Zm=9vYg==')).toEqual(new Uint8Array([0xff, 0xff, 0xfd, 0xbd, 0x88]));
    expect(base64ToBytes('Zm=9vYmE=')).toEqual(
      new Uint8Array([0xff, 0xff, 0xfd, 0xbd, 0x89, 0x84]),
    );
    expect(base64ToBytes('=Zm9v==')).toEqual(new Uint8Array([0xfd, 0x99, 0xbd]));
  });

  test('a long row of = that is not at the end decodes to the same bytes', () => {
    // 80,002 characters make 60,001 bytes: 20,000 groups that hold a '=' give
    // 0xff each, and the last group '=A' gives 0xfc.
    const expected = new Uint8Array(60001).fill(0xff);
    expected[60000] = 0xfc;
    expect(base64ToBytes(`A${'='.repeat(80000)}A`)).toEqual(expected);
  });
});

describe('captureScreenshot', () => {
  test('returns null when source yields no image', () => {
    const result = captureScreenshot({ makeImageSnapshot: () => null });
    expect(result).toBeNull();
  });

  test('uses encodeToBytes and computes base64', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const source = {
      makeImageSnapshot: () => ({
        width: () => 64,
        height: () => 32,
        encodeToBytes: () => bytes,
      }),
    };
    const shot = captureScreenshot(source, { format: 'png' });
    expect(shot).not.toBeNull();
    expect(shot?.bytes).toBe(bytes);
    expect(shot?.width).toBe(64);
    expect(shot?.height).toBe(32);
    expect(shot?.format).toBe('png');
    expect(shot?.base64).toBe('AQID');
  });

  test('falls back to encodeToBase64 when bytes are unavailable', () => {
    const base64 = 'Zm9v';
    const shot = captureScreenshot({
      makeImageSnapshot: () => ({
        width: () => 1,
        height: () => 1,
        encodeToBase64: () => base64,
      }),
    });
    expect(shot?.base64).toBe(base64);
    expect(shot?.bytes).toEqual(new Uint8Array([102, 111, 111]));
  });

  test('returns null when neither encoder works', () => {
    const shot = captureScreenshot({
      makeImageSnapshot: () => ({
        width: () => 1,
        height: () => 1,
        encodeToBytes: () => null,
        encodeToBase64: () => null,
      }),
    });
    expect(shot).toBeNull();
  });

  test('jpeg format propagates', () => {
    const shot = captureScreenshot(
      {
        makeImageSnapshot: () => ({
          width: () => 4,
          height: () => 4,
          encodeToBytes: () => new Uint8Array([9, 9]),
        }),
      },
      { format: 'jpeg', quality: 60 },
    );
    expect(shot?.format).toBe('jpeg');
  });
});

describe('captureScreenshot — format and quality reach the encoder', () => {
  // Records the (format code, quality) pair each encoder was called with.
  function encoderArgs(options?: CaptureOptions) {
    const bytesArgs: (number | undefined)[][] = [];
    const base64Args: (number | undefined)[][] = [];
    const shot = captureScreenshot(
      {
        makeImageSnapshot: () => ({
          width: () => 1,
          height: () => 1,
          encodeToBytes: (fmt?: number, quality?: number) => {
            bytesArgs.push([fmt, quality]);
            return new Uint8Array([1, 2, 3]);
          },
          encodeToBase64: (fmt?: number, quality?: number) => {
            base64Args.push([fmt, quality]);
            return 'AQID';
          },
        }),
      },
      options,
    );
    return { shot, bytesArgs, base64Args };
  }

  test('explicit jpeg + quality 60 is passed to both encoders', () => {
    const { shot, bytesArgs, base64Args } = encoderArgs({ format: 'jpeg', quality: 60 });
    expect(bytesArgs).toEqual([[3, 60]]);
    expect(base64Args).toEqual([[3, 60]]);
    expect(shot?.format).toBe('jpeg');
  });

  test('omitted options default to png at quality 90', () => {
    const { shot, bytesArgs, base64Args } = encoderArgs();
    expect(bytesArgs).toEqual([[4, 90]]);
    expect(base64Args).toEqual([[4, 90]]);
    expect(shot?.format).toBe('png');
  });

  test('an empty options object takes the same defaults', () => {
    const { shot, bytesArgs } = encoderArgs({});
    expect(bytesArgs).toEqual([[4, 90]]);
    expect(shot?.format).toBe('png');
  });

  test('quality 0 is a value, not a request for the default', () => {
    const { bytesArgs } = encoderArgs({ format: 'jpeg', quality: 0 });
    expect(bytesArgs).toEqual([[3, 0]]);
  });
});

describe('RN-Skia ImageFormat contract', () => {
  // The numeric code captureScreenshot hands to encodeToBytes for a given format.
  function codeFor(format: 'png' | 'jpeg'): number {
    let captured = -1;
    captureScreenshot(
      {
        makeImageSnapshot: () => ({
          width: () => 1,
          height: () => 1,
          encodeToBytes: (fmt?: number) => {
            captured = fmt ?? -1;
            return new Uint8Array([0]);
          },
        }),
      },
      { format },
    );
    return captured;
  }

  test('passes RN-Skia PNG/JPEG codes to encodeToBytes', () => {
    // RN-Skia ImageFormat: JPEG=3, PNG=4, WEBP=6 (@shopify/react-native-skia 2.4.18).
    // The old { png: 3, jpeg: 2 } made png emit JPEG bytes and jpeg emit nothing.
    expect(codeFor('png')).toBe(4);
    expect(codeFor('jpeg')).toBe(3);
  });

  test('codes match the installed @shopify/react-native-skia ImageFormat enum', () => {
    // Read the real dependency's type declaration — a fake encoder can't catch a
    // wrong mapping. Breaks loudly if the enum or this path changes on a bump.
    const dts = readFileSync(
      join(
        import.meta.dir,
        '../../../node_modules/@shopify/react-native-skia/lib/typescript/src/skia/types/Image/Image.d.ts',
      ),
      'utf8',
    );
    const enumVal = (name: string): number => {
      const m = dts.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`));
      if (!m) throw new Error(`ImageFormat.${name} not found in the installed RN-Skia d.ts`);
      return Number(m[1]);
    };
    expect(codeFor('png')).toBe(enumVal('PNG'));
    expect(codeFor('jpeg')).toBe(enumVal('JPEG'));
  });
});
