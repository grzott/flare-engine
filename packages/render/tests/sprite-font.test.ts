import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { SpriteBatch } from '../src/sprite-batch.js';
import { drawText, getKerning, measureText, parseBMFontJSON } from '../src/sprite-font.js';

function mockImage(): SkImageLike {
  return { width: () => 256, height: () => 256, readPixels: () => null };
}

function makeFontJSON() {
  return {
    common: { lineHeight: 20, base: 16 },
    chars: [
      {
        id: 65, // 'A'
        x: 0,
        y: 0,
        width: 10,
        height: 16,
        xoffset: 0,
        yoffset: 0,
        xadvance: 12,
      },
      {
        id: 66, // 'B'
        x: 10,
        y: 0,
        width: 10,
        height: 16,
        xoffset: 1,
        yoffset: 0,
        xadvance: 11,
      },
      {
        id: 67, // 'C'
        x: 20,
        y: 0,
        width: 9,
        height: 16,
        xoffset: 0,
        yoffset: 0,
        xadvance: 10,
      },
    ],
    kernings: [{ first: 65, second: 66, amount: -1 }],
  };
}

describe('SpriteFont', () => {
  describe('parseBMFontJSON', () => {
    it('parses font metadata', () => {
      const font = parseBMFontJSON(makeFontJSON());
      expect(font.lineHeight).toBe(20);
      expect(font.base).toBe(16);
    });

    it('parses glyphs', () => {
      const font = parseBMFontJSON(makeFontJSON());
      expect(font.glyphs.size).toBe(3);
      const glyphA = font.glyphs.get(65)!;
      expect(glyphA.width).toBe(10);
      expect(glyphA.xAdvance).toBe(12);
    });

    it('parses kernings', () => {
      const font = parseBMFontJSON(makeFontJSON());
      expect(font.kernings.size).toBe(1);
    });

    it('handles missing kernings', () => {
      const json = {
        common: { lineHeight: 16, base: 12 },
        chars: [],
      };
      const font = parseBMFontJSON(json);
      expect(font.kernings.size).toBe(0);
    });
  });

  describe('getKerning', () => {
    it('returns kerning for known pair', () => {
      const font = parseBMFontJSON(makeFontJSON());
      expect(getKerning(font, 65, 66)).toBe(-1);
    });

    it('returns 0 for unknown pair', () => {
      const font = parseBMFontJSON(makeFontJSON());
      expect(getKerning(font, 66, 67)).toBe(0);
    });
  });

  describe('measureText', () => {
    it('measures text width', () => {
      const font = parseBMFontJSON(makeFontJSON());
      // "A" = 12, "B" = 11, kerning(A,B) = -1 → 12 + (-1) + 11 = 22
      expect(measureText(font, 'AB')).toBe(22);
    });

    it('returns 0 for empty string', () => {
      const font = parseBMFontJSON(makeFontJSON());
      expect(measureText(font, '')).toBe(0);
    });

    it('a missing glyph is skipped and kerning applies across it', () => {
      const font = parseBMFontJSON(makeFontJSON());
      // 'A' = 12, '!' has no glyph, kerning(A,B) = -1, 'B' = 11 → 12 + (-1) + 11 = 22
      expect(measureText(font, 'A!B')).toBe(22);
    });
  });

  describe('glyph ids above 0xFFFF', () => {
    const EMOJI = 0x1f600;
    const EMOJI_TEXT = String.fromCodePoint(EMOJI);

    // Adds an astral glyph, and the BMP glyph whose id is its low 16 bits.
    function makeAstralFontJSON() {
      const json = makeFontJSON();
      json.chars.push(
        { id: EMOJI, x: 30, y: 0, width: 16, height: 16, xoffset: 0, yoffset: 0, xadvance: 18 },
        { id: 0xf600, x: 46, y: 0, width: 8, height: 16, xoffset: 0, yoffset: 0, xadvance: 9 },
      );
      json.kernings.push(
        { first: EMOJI, second: 65, amount: -3 },
        { first: 0xf600, second: 65, amount: -7 },
        { first: 66, second: EMOJI, amount: -2 },
      );
      return json;
    }

    it('measures an astral glyph by its own advance', () => {
      const json = makeAstralFontJSON();
      json.kernings = [];
      const font = parseBMFontJSON(json);
      expect(measureText(font, EMOJI_TEXT)).toBe(18);
      // emoji = 18, "C" = 10
      expect(measureText(font, `${EMOJI_TEXT}C`)).toBe(28);
    });

    it('draws an astral glyph exactly once', () => {
      const font = parseBMFontJSON(makeAstralFontJSON());
      const batch = new SpriteBatch();

      drawText(batch, font, mockImage(), EMOJI_TEXT, 0, 0);
      expect(batch.count).toBe(1);

      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      expect(commands[0]?.srcX).toBe(30);
      expect(commands[0]?.srcW).toBe(16);
    });

    it('keeps the kerning of an astral pair apart from the pair of its low 16 bits', () => {
      const font = parseBMFontJSON(makeAstralFontJSON());
      expect(font.kernings.size).toBe(4);
      expect(getKerning(font, EMOJI, 65)).toBe(-3);
      expect(getKerning(font, 0xf600, 65)).toBe(-7);
      expect(getKerning(font, 66, EMOJI)).toBe(-2);
      expect(getKerning(font, 65, EMOJI)).toBe(0);
    });

    it('applies kerning between an astral and a BMP glyph when measuring', () => {
      const font = parseBMFontJSON(makeAstralFontJSON());
      // emoji = 18, kerning(emoji,A) = -3, "A" = 12
      expect(measureText(font, `${EMOJI_TEXT}A`)).toBe(27);
      // "B" = 11, kerning(B,emoji) = -2, emoji = 18
      expect(measureText(font, `B${EMOJI_TEXT}`)).toBe(27);
    });

    it('applies kerning between an astral and a BMP glyph when drawing', () => {
      const font = parseBMFontJSON(makeAstralFontJSON());
      const batch = new SpriteBatch();

      drawText(batch, font, mockImage(), `${EMOJI_TEXT}A`, 0, 0, 2);
      expect(batch.count).toBe(2);

      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      // (emoji advance 18 + kern -3) * 2 = 30
      expect(commands[1]?.dstX).toBeCloseTo(30);
    });

    it('treats an unpaired surrogate as a missing glyph', () => {
      const font = parseBMFontJSON(makeAstralFontJSON());
      // high surrogate alone, low surrogate alone, and a high surrogate at the end
      const text = 'A\ud83dB\ude00C\ud83d';
      // "A" = 12, kerning(A,B) = -1, "B" = 11, "C" = 10
      expect(measureText(font, text)).toBe(32);

      const batch = new SpriteBatch();
      drawText(batch, font, mockImage(), text, 0, 0);
      expect(batch.count).toBe(3);
    });

    it('measures and draws a BMP string as before', () => {
      const font = parseBMFontJSON(makeAstralFontJSON());
      // 12 + (-1) + 11 + 10 = 32
      expect(measureText(font, 'ABC')).toBe(32);

      const batch = new SpriteBatch();
      drawText(batch, font, mockImage(), 'ABC', 0, 0);
      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      expect(commands.map((c) => c.dstX)).toEqual([0, 12, 22]);
    });
  });

  describe('glyph offsets', () => {
    // 'D' sits 2px right of and 3px below the cursor.
    function makeOffsetFontJSON() {
      const json = makeFontJSON();
      json.chars.push({
        id: 68,
        x: 29,
        y: 5,
        width: 8,
        height: 12,
        xoffset: 2,
        yoffset: 3,
        xadvance: 9,
      });
      return json;
    }

    it('parses xoffset and yoffset into xOffset and yOffset', () => {
      const font = parseBMFontJSON(makeOffsetFontJSON());
      expect(font.glyphs.get(68)).toEqual({
        id: 68,
        x: 29,
        y: 5,
        width: 8,
        height: 12,
        xOffset: 2,
        yOffset: 3,
        xAdvance: 9,
      });
    });

    it('draws a glyph at the cursor plus its offsets', () => {
      const font = parseBMFontJSON(makeOffsetFontJSON());
      const batch = new SpriteBatch();
      drawText(batch, font, mockImage(), 'D', 10, 20);
      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      expect(commands).toHaveLength(1);
      expect(commands[0]?.dstX).toBe(12);
      expect(commands[0]?.dstY).toBe(23);
    });

    it('scales the offsets with the text', () => {
      const font = parseBMFontJSON(makeOffsetFontJSON());
      const batch = new SpriteBatch();
      drawText(batch, font, mockImage(), 'AD', 10, 20, 2);
      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      expect(commands).toHaveLength(2);
      // 'A' has no offset and advances 12 * 2; 'D' adds 2 * 2 and 3 * 2.
      expect(commands[0]?.dstX).toBe(10);
      expect(commands[0]?.dstY).toBe(20);
      expect(commands[1]?.dstX).toBe(38);
      expect(commands[1]?.dstY).toBe(26);
      expect(commands[1]?.dstW).toBe(16);
      expect(commands[1]?.dstH).toBe(24);
    });
  });

  describe('drawText', () => {
    it('draws characters via SpriteBatch', () => {
      const font = parseBMFontJSON(makeFontJSON());
      const batch = new SpriteBatch();
      const img = mockImage();

      drawText(batch, font, img, 'ABC', 10, 20);
      expect(batch.count).toBe(3);

      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      // First glyph at x=10
      expect(commands[0]?.dstX).toBeCloseTo(10);
      expect(commands[0]?.dstY).toBeCloseTo(20);
    });

    it('applies scale', () => {
      const font = parseBMFontJSON(makeFontJSON());
      const batch = new SpriteBatch();
      const img = mockImage();

      drawText(batch, font, img, 'A', 0, 0, 2);
      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      expect(commands[0]?.dstW).toBe(20); // 10 * 2
      expect(commands[0]?.dstH).toBe(32); // 16 * 2
    });

    it('applies kerning during draw', () => {
      const font = parseBMFontJSON(makeFontJSON());
      const batch = new SpriteBatch();
      const img = mockImage();

      drawText(batch, font, img, 'AB', 0, 0);
      const commands: SpriteDrawCommand[] = [];
      batch.flush((_, cmds) => commands.push(...cmds));
      // A at x=0, advance=12, kern=-1, B offset=1 → B at 12-1+1=12
      expect(commands[1]?.dstX).toBeCloseTo(12);
    });
  });
});
