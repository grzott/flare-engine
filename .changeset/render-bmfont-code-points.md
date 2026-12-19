---
'@flare-engine/render': minor
---

**Breaking:** `BitmapFont.kernings` is now keyed `first * 0x200000 + second` instead of
`first << 16 | second` (#100, ADR-0012 row 12). The old key aliased glyph ids above 0xFFFF:
`getKerning(font, 0x1F600, 65)` returned the amount of the pair `(0xF600, 65)`, and
`parseBMFontJSON` stored both pairs in one entry.

**Migration:** build and read `kernings` through `parseBMFontJSON` and `getKerning`; a map used only
through them needs no edit, and every pair of glyphs at or below 0xFFFF kerns as before. A map you
fill or read by hand has to use `first * 0x200000 + second`. With the old formula it finds no pairs:
text still draws, without kerning, and `Map<number, number>` gives no compile error.

**Fixed:** `measureText` and `drawText` read the string by code point instead of by UTF-16 unit. A
glyph whose id is above 0xFFFF (an emoji, supplementary-plane CJK) was never matched before. It now
counts its advance, draws once, and kerns against its neighbours. An unpaired surrogate is a missing
glyph, and is skipped like any other. A string whose glyphs are all at or below 0xFFFF measures and
draws as before.
