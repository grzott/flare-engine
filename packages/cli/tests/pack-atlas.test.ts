import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { packAtlas } from '../src/pack-atlas.js';

// libvips' cache keeps the files it wrote open, and on Windows that makes the afterEach rm EBUSY.
sharp.cache(false);

async function makeSprite(path: string, w: number, h: number, r: number, g: number, b: number) {
  await sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: { r, g, b, alpha: 255 },
    },
  })
    .png()
    .toFile(path);
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function setup(): Promise<{ inDir: string; outDir: string }> {
  const base = await mkdtemp(join(tmpdir(), 'flare-cli-pack-'));
  tempDirs.push(base);
  const inDir = join(base, 'in');
  const outDir = join(base, 'out');
  await mkdir(inDir, { recursive: true });
  await mkdir(outDir, { recursive: true });
  return { inDir, outDir };
}

describe('packAtlas', () => {
  test('packs sprites into a single atlas JSON + PNG', async () => {
    const { inDir, outDir } = await setup();
    await makeSprite(join(inDir, 'a.png'), 16, 16, 255, 0, 0);
    await makeSprite(join(inDir, 'b.png'), 8, 32, 0, 255, 0);
    await makeSprite(join(inDir, 'c.png'), 24, 8, 0, 0, 255);

    const r = await packAtlas({
      input: inDir,
      out: outDir,
      name: 'atlas',
      padding: 2,
    });

    expect(r.frames.length).toBe(3);
    expect(r.jsonPath).toBe(join(outDir, 'atlas.json'));
    expect(r.imagePath).toBe(join(outDir, 'atlas.png'));
    expect(r.width).toBeGreaterThan(0);
    expect(r.height).toBeGreaterThan(0);

    const frameNames = r.frames.map((f) => f.name).sort();
    expect(frameNames).toEqual(['a', 'b', 'c']);

    const json = JSON.parse(await readFile(r.jsonPath, 'utf8'));
    expect(json.frames.a.frame.w).toBe(16);
    expect(json.frames.b.frame.h).toBe(32);
    expect(json.meta.image).toBe('atlas.png');
    expect(json.meta.size.w).toBe(r.width);

    const outMeta = await sharp(r.imagePath).metadata();
    expect(outMeta.width).toBe(r.width);
    expect(outMeta.height).toBe(r.height);
  });

  test('writes webp output when format=webp', async () => {
    const { inDir, outDir } = await setup();
    await makeSprite(join(inDir, 'x.png'), 8, 8, 128, 128, 128);
    const r = await packAtlas({ input: inDir, out: outDir, format: 'webp' });
    expect(r.imagePath.endsWith('.webp')).toBe(true);
    const meta = await sharp(r.imagePath).metadata();
    expect(meta.format).toBe('webp');
  });

  test('throws when no PNGs in input directory', async () => {
    const { inDir, outDir } = await setup();
    await expect(packAtlas({ input: inDir, out: outDir })).rejects.toThrow(/no \.png files/);
  });

  test('every atlas pixel is its sprite colour inside a frame and transparent outside', async () => {
    const { inDir, outDir } = await setup();
    const colours: Record<'a' | 'b' | 'c' | 'd', [number, number, number]> = {
      a: [255, 0, 0],
      b: [0, 255, 0],
      c: [0, 0, 255],
      d: [255, 255, 0],
    };
    await makeSprite(join(inDir, 'a.png'), 16, 16, ...colours.a);
    await makeSprite(join(inDir, 'b.png'), 8, 32, ...colours.b);
    await makeSprite(join(inDir, 'c.png'), 24, 8, ...colours.c);
    await makeSprite(join(inDir, 'd.png'), 5, 7, ...colours.d);
    const byName = new Map(Object.entries(colours));

    const r = await packAtlas({ input: inDir, out: outDir, padding: 3 });

    const { data, info } = await sharp(r.imagePath).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect(info.width).toBe(r.width);
    expect(info.height).toBe(r.height);

    let mismatches = 0;
    let opaque = 0;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const f = r.frames.find(
          (fr) => x >= fr.x && x < fr.x + fr.w && y >= fr.y && y < fr.y + fr.h,
        );
        const [er, eg, eb] = (f && byName.get(f.name)) ?? [0, 0, 0];
        const ea = f ? 255 : 0;
        const i = (y * info.width + x) * 4;
        if (data[i + 3] === 255) opaque++;
        if (data[i] !== er || data[i + 1] !== eg || data[i + 2] !== eb || data[i + 3] !== ea) {
          mismatches++;
        }
      }
    }
    expect(mismatches).toBe(0);
    // Sprite areas: 16*16 + 8*32 + 24*8 + 5*7 — nothing dropped, nothing drawn twice.
    expect(opaque).toBe(739);
  });

  test('JSON frames match the returned frames and keep each source size', async () => {
    const { inDir, outDir } = await setup();
    await makeSprite(join(inDir, 'a.png'), 16, 16, 255, 0, 0);
    await makeSprite(join(inDir, 'b.png'), 8, 32, 0, 255, 0);
    await makeSprite(join(inDir, 'c.png'), 24, 8, 0, 0, 255);

    const r = await packAtlas({ input: inDir, out: outDir });

    expect(r.frames.map((f) => [f.name, f.w, f.h])).toEqual([
      ['a', 16, 16],
      ['b', 8, 32],
      ['c', 24, 8],
    ]);
    const json = JSON.parse(await readFile(r.jsonPath, 'utf8'));
    expect(Object.keys(json.frames)).toEqual(['a', 'b', 'c']);
    for (const f of r.frames) {
      expect(json.frames[f.name].frame).toEqual({ x: f.x, y: f.y, w: f.w, h: f.h });
    }
    expect(json.meta.size).toEqual({ w: r.width, h: r.height });
  });

  test('keeps at least `padding` px between every pair of frames', async () => {
    const { inDir, outDir } = await setup();
    for (let i = 0; i < 8; i++) {
      await makeSprite(join(inDir, `s${i}.png`), 10 + i, 10 + i, i * 30, 0, 0);
    }
    const padding = 6;
    const r = await packAtlas({ input: inDir, out: outDir, padding });
    expect(r.frames.length).toBe(8);
    for (let i = 0; i < r.frames.length; i++) {
      for (let j = i + 1; j < r.frames.length; j++) {
        const a = r.frames[i];
        const b = r.frames[j];
        if (!a || !b) throw new Error('missing frame');
        const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(padding);
      }
    }
  });

  test('throws when the sprites do not fit in one maxSize atlas', async () => {
    const { inDir, outDir } = await setup();
    await makeSprite(join(inDir, 'a.png'), 16, 16, 255, 0, 0);
    await makeSprite(join(inDir, 'b.png'), 16, 16, 0, 255, 0);
    await expect(packAtlas({ input: inDir, out: outDir, maxSize: 16 })).rejects.toThrow(
      /do not fit in a single 16x16 atlas/,
    );
  });

  test('throws when a single sprite is larger than maxSize', async () => {
    const { inDir, outDir } = await setup();
    await makeSprite(join(inDir, 'wide.png'), 300, 40, 255, 0, 0);
    await expect(packAtlas({ input: inDir, out: outDir, maxSize: 64 })).rejects.toThrow(
      /do not fit in a single 64x64 atlas/,
    );
    expect(await readdir(outDir)).toEqual([]);
  });

  test('a sprite exactly maxSize on both sides still packs', async () => {
    const { inDir, outDir } = await setup();
    await makeSprite(join(inDir, 'full.png'), 64, 64, 255, 0, 0);
    const r = await packAtlas({ input: inDir, out: outDir, maxSize: 64, padding: 2 });
    expect([r.width, r.height]).toEqual([64, 64]);
  });

  test('writes next to the sprites, named atlas, when out and name are omitted', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'x.png'), 8, 8, 128, 128, 128);
    const r = await packAtlas({ input: inDir });
    expect(r.imagePath).toBe(join(inDir, 'atlas.png'));
    expect(r.jsonPath).toBe(join(inDir, 'atlas.json'));
    expect((await readdir(inDir)).sort()).toEqual(['atlas.json', 'atlas.png', 'x.png']);
  });

  test('running again without out does not pack the atlas the last run wrote', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'coin.png'), 8, 8, 255, 255, 0);
    await makeSprite(join(inDir, 'hero.png'), 16, 16, 255, 0, 0);

    const first = await packAtlas({ input: inDir });
    const second = await packAtlas({ input: inDir });
    const third = await packAtlas({ input: inDir });

    expect(first.frames.map((f) => f.name)).toEqual(['coin', 'hero']);
    expect(second.frames).toEqual(first.frames);
    expect(third.frames).toEqual(first.frames);
    expect([third.width, third.height]).toEqual([first.width, first.height]);
    const json = JSON.parse(await readFile(third.jsonPath, 'utf8'));
    expect(Object.keys(json.frames)).toEqual(['coin', 'hero']);
    expect((await sharp(third.imagePath).metadata()).width).toBe(first.width);
  });

  test('refuses to overwrite a source sprite that has the atlas file name', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'atlas.png'), 16, 16, 0, 0, 255);
    await makeSprite(join(inDir, 'hero.png'), 16, 16, 255, 0, 0);

    const err = await packAtlas({ input: inDir }).catch((e: unknown) => e);

    if (!(err instanceof Error)) throw new Error('expected packAtlas to reject');
    expect(err.message).toContain(join(inDir, 'atlas.png'));
    expect(err.message).toContain('--out');
    expect(err.message).toContain('--name');
    const untouched = await sharp(join(inDir, 'atlas.png')).metadata();
    expect([untouched.width, untouched.height]).toEqual([16, 16]);
    expect((await readdir(inDir)).sort()).toEqual(['atlas.png', 'hero.png']);
  });

  test.each([
    ['another tool', { app: 'https://www.codeandweb.com/texturepacker', image: 'atlas.png' }],
    ['this tool for a webp atlas', { app: '@flare-engine/cli', image: 'atlas.webp' }],
  ])('refuses a sprite with the atlas file name beside a JSON written by %s', async (_, meta) => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'atlas.png'), 16, 16, 0, 0, 255);
    await writeFile(join(inDir, 'atlas.json'), JSON.stringify({ frames: {}, meta }));

    await expect(packAtlas({ input: inDir })).rejects.toThrow(/--out.*--name/);
    const untouched = await sharp(join(inDir, 'atlas.png')).metadata();
    expect([untouched.width, untouched.height]).toEqual([16, 16]);
  });

  test('a sprite with the atlas file name packs once name points elsewhere', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'atlas.png'), 16, 16, 0, 0, 255);
    await makeSprite(join(inDir, 'hero.png'), 16, 16, 255, 0, 0);

    const r = await packAtlas({ input: inDir, name: 'sheet' });

    expect(r.frames.map((f) => f.name)).toEqual(['atlas', 'hero']);
    const untouched = await sharp(join(inDir, 'atlas.png')).metadata();
    expect([untouched.width, untouched.height]).toEqual([16, 16]);
  });

  test('a sprite whose name differs from the atlas file only by case is protected where the file system folds case', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'ATLAS.png'), 16, 16, 0, 0, 255);
    await makeSprite(join(inDir, 'hero.png'), 16, 16, 255, 0, 0);
    const foldsCase = existsSync(join(inDir, 'atlas.png'));

    const outcome = await packAtlas({ input: inDir }).then(
      (r) => r.frames.map((f) => f.name),
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );

    if (foldsCase) {
      expect(outcome).toContain('--out');
      const untouched = await sharp(join(inDir, 'ATLAS.png')).metadata();
      expect([untouched.width, untouched.height]).toEqual([16, 16]);
    } else {
      expect(outcome).toEqual(['ATLAS', 'hero']);
    }
  });

  test('an atlas left by a run with another format is packed as a sprite, then refused with a way out', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'hero.png'), 16, 16, 255, 0, 0);

    const png = await packAtlas({ input: inDir });
    const webp = await packAtlas({ input: inDir, format: 'webp' });
    const err = await packAtlas({ input: inDir }).catch((e: unknown) => e);

    expect(png.frames.map((f) => f.name)).toEqual(['hero']);
    // Only the image at this run's output path is left out, and that is now atlas.webp.
    expect(webp.frames.map((f) => f.name)).toEqual(['atlas', 'hero']);
    if (!(err instanceof Error)) throw new Error('expected packAtlas to reject');
    expect(err.message).toContain(join(inDir, 'atlas.png'));
    expect(err.message).toContain('atlas.json');
    expect(err.message).toContain('--format');
    expect(err.message).toContain('delete it');
    const untouched = await sharp(join(inDir, 'atlas.png')).metadata();
    expect([untouched.width, untouched.height]).toEqual([png.width, png.height]);

    await rm(join(inDir, 'atlas.png'));
    const again = await packAtlas({ input: inDir });
    expect(again.frames).toEqual(png.frames);
  });

  test('a folder holding only the last atlas has no sprites to pack', async () => {
    const { inDir } = await setup();
    await makeSprite(join(inDir, 'hero.png'), 16, 16, 255, 0, 0);
    await packAtlas({ input: inDir });
    await rm(join(inDir, 'hero.png'));

    await expect(packAtlas({ input: inDir })).rejects.toThrow(/no \.png files/);
  });

  test('frames are non-overlapping and within atlas bounds', async () => {
    const { inDir, outDir } = await setup();
    for (let i = 0; i < 8; i++) {
      await makeSprite(join(inDir, `s${i}.png`), 10 + i, 10 + i, i * 30, 0, 0);
    }
    const r = await packAtlas({ input: inDir, out: outDir, padding: 2 });
    for (const f of r.frames) {
      expect(f.x + f.w).toBeLessThanOrEqual(r.width);
      expect(f.y + f.h).toBeLessThanOrEqual(r.height);
    }
    for (let i = 0; i < r.frames.length; i++) {
      for (let j = i + 1; j < r.frames.length; j++) {
        const a = r.frames[i];
        const b = r.frames[j];
        if (!a || !b) continue;
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlap).toBe(false);
      }
    }
  });
});
