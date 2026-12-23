import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, resolve } from 'node:path';
import { MaxRectsPacker } from 'maxrects-packer';
import sharp from 'sharp';
import type { AtlasFrame, AtlasPackerOptions, AtlasResult } from './types.js';

interface SpriteInput {
  name: string;
  path: string;
  width: number;
  height: number;
}

function absPath(p: string): string {
  return isAbsolute(p) ? p : resolve(process.cwd(), p);
}

async function listPngs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const result: string[] = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    if (extname(e.name).toLowerCase() === '.png') result.push(join(dir, e.name));
  }
  result.sort();
  return result;
}

async function readSprite(path: string): Promise<SpriteInput> {
  const meta = await sharp(path).metadata();
  if (!meta.width || !meta.height) {
    throw new Error(`[pack-atlas] unable to read dimensions for ${path}`);
  }
  return {
    name: basename(path, extname(path)),
    path,
    width: meta.width,
    height: meta.height,
  };
}

const ATLAS_APP = '@flare-engine/cli';

/**
 * True when writing `target` would replace `candidate`: the same path, or a
 * path differing only in case that a case-folding file system resolves to the
 * same file.
 */
async function isSameFile(candidate: string, target: string): Promise<boolean> {
  if (candidate === target) return true;
  if (candidate.toLowerCase() !== target.toLowerCase()) return false;
  try {
    const [a, b] = await Promise.all([
      stat(candidate, { bigint: true }),
      stat(target, { bigint: true }),
    ]);
    return a.dev === b.dev && a.ino === b.ino;
  } catch {
    return false;
  }
}

/** True when `jsonPath` is a descriptor this tool wrote for the image named `imageName`. */
async function describesOwnAtlas(jsonPath: string, imageName: string): Promise<boolean> {
  try {
    const doc: unknown = JSON.parse(await readFile(jsonPath, 'utf8'));
    if (doc === null || typeof doc !== 'object' || !('meta' in doc)) return false;
    const meta = doc.meta;
    if (meta === null || typeof meta !== 'object') return false;
    return 'app' in meta && meta.app === ATLAS_APP && 'image' in meta && meta.image === imageName;
  } catch {
    return false;
  }
}

/**
 * Pack a directory of PNG sprites into a single TexturePacker-compatible
 * atlas (JSON + image) consumable by `@flare-engine/assets`.
 *
 * When the atlas image is written into the input directory (the default), the
 * image a previous run wrote there is left out of the sprites. It is recognised
 * by the JSON beside it, which names this tool and that image. A PNG at the
 * output path without such a JSON may be a source sprite, and the call rejects
 * instead of overwriting it. Only the image at this run's output path is
 * recognised: a PNG atlas that an earlier run wrote under another `name`, or
 * before `format` changed to webp, is packed as a sprite like any other PNG.
 */
export async function packAtlas(opts: AtlasPackerOptions): Promise<AtlasResult> {
  const inputDir = absPath(opts.input);
  const outDir = absPath(opts.out ?? opts.input);
  const name = opts.name ?? 'atlas';
  const padding = opts.padding ?? 2;
  const maxSize = opts.maxSize ?? 2048;
  const format = opts.format ?? 'png';

  const imageName = `${name}.${format}`;
  const jsonName = `${name}.json`;
  const imagePath = join(outDir, imageName);
  const jsonPath = join(outDir, jsonName);

  await mkdir(outDir, { recursive: true });

  const files: string[] = [];
  for (const f of await listPngs(inputDir)) {
    if (!(await isSameFile(f, imagePath))) {
      files.push(f);
    } else if (!(await describesOwnAtlas(jsonPath, imageName))) {
      throw new Error(
        `[pack-atlas] ${f} is the file the atlas image would be written to, and ${jsonName} beside it does not say that this tool wrote it. ` +
          'If it is a source sprite, pass --out to write the atlas to another directory, or --name to give it another file name. ' +
          `If it is an atlas from an earlier run whose ${jsonName} was since removed or rewritten, as a run with another --format does, delete it and run again.`,
      );
    }
  }
  if (files.length === 0) {
    throw new Error(`[pack-atlas] no .png files found in ${inputDir}`);
  }

  const sprites: SpriteInput[] = [];
  for (const f of files) sprites.push(await readSprite(f));

  const packer = new MaxRectsPacker(maxSize, maxSize, padding, {
    smart: true,
    pot: false,
    square: false,
    allowRotation: false,
    tag: false,
    border: 0,
  });
  for (const s of sprites) packer.add(s.width, s.height, s);

  if (packer.bins.length !== 1) {
    throw new Error(
      `[pack-atlas] sprites do not fit in a single ${maxSize}x${maxSize} atlas (got ${packer.bins.length} bins)`,
    );
  }
  const bin = packer.bins[0];
  if (!bin) throw new Error('[pack-atlas] packing produced no bin');
  // The packer gives a sprite larger than the limit a bin of its own size, which is still one bin.
  if (bin.width > maxSize || bin.height > maxSize) {
    throw new Error(
      `[pack-atlas] sprites do not fit in a single ${maxSize}x${maxSize} atlas (got a ${bin.width}x${bin.height} atlas)`,
    );
  }

  const atlasWidth = bin.width;
  const atlasHeight = bin.height;

  const frames: AtlasFrame[] = [];
  const composites: { input: Buffer; left: number; top: number }[] = [];

  for (const rect of bin.rects) {
    const sprite = rect.data as SpriteInput;
    const buf = await readFile(sprite.path);
    composites.push({ input: buf, left: rect.x, top: rect.y });
    frames.push({
      name: sprite.name,
      x: rect.x,
      y: rect.y,
      w: sprite.width,
      h: sprite.height,
    });
  }
  frames.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  let pipeline = sharp({
    create: {
      width: atlasWidth,
      height: atlasHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).composite(composites);
  pipeline = format === 'webp' ? pipeline.webp() : pipeline.png();
  await pipeline.toFile(imagePath);

  // TexturePacker-compatible JSON (hash format).
  const jsonFrames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};
  for (const f of frames) {
    jsonFrames[f.name] = { frame: { x: f.x, y: f.y, w: f.w, h: f.h } };
  }
  const jsonDoc = {
    frames: jsonFrames,
    meta: {
      app: ATLAS_APP,
      version: '1.0',
      image: imageName,
      format: 'RGBA8888',
      size: { w: atlasWidth, h: atlasHeight },
      scale: '1',
    },
  };
  await writeFile(jsonPath, `${JSON.stringify(jsonDoc, null, 2)}\n`, 'utf8');

  return {
    jsonPath,
    imagePath,
    frames,
    width: atlasWidth,
    height: atlasHeight,
  };
}
