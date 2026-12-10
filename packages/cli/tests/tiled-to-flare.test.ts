import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTiled } from '@flare-engine/tilemap';
import { convertTiled } from '../src/tiled-to-flare.js';

const tempDirs: string[] = [];

async function tmp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'flare-cli-tiled-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const BASE_TMJ = {
  width: 4,
  height: 2,
  tilewidth: 16,
  tileheight: 16,
  tilesets: [
    {
      firstgid: 1,
      name: 'tiles',
      tilewidth: 16,
      tileheight: 16,
      columns: 4,
      tilecount: 16,
      image: 'tiles.png',
      imagewidth: 64,
      imageheight: 64,
    },
  ],
  layers: [
    {
      type: 'tilelayer',
      name: 'ground',
      width: 4,
      height: 2,
      data: [1, 2, 3, 4, 5, 6, 7, 8],
      visible: true,
      opacity: 1,
    },
    {
      type: 'objectgroup',
      name: 'spawns',
      objects: [
        {
          id: 1,
          name: 'player',
          type: 'spawn',
          x: 32,
          y: 16,
          width: 16,
          height: 16,
          rotation: 90,
          properties: [{ name: 'hp', type: 'int', value: 10 }],
        },
      ],
    },
  ],
};

describe('convertTiled', () => {
  test('converts tile + object layers to Tiled-shaped JSON', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    await writeFile(inPath, JSON.stringify(BASE_TMJ));

    const r = await convertTiled({
      input: inPath,
      out: join(dir, 'map.flare.json'),
    });
    expect(r.outPath).toBe(join(dir, 'map.flare.json'));
    expect(r.layers.length).toBe(2);

    const tile = r.layers[0];
    const obj = r.layers[1];
    expect(tile?.type).toBe('tilelayer');
    expect(obj?.type).toBe('objectgroup');
    if (tile?.type !== 'tilelayer' || obj?.type !== 'objectgroup') throw new Error('unexpected');

    expect(tile.data).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(obj.objects[0]?.rotation).toBe(90);
    expect(obj.objects[0]?.properties).toEqual([{ name: 'hp', type: 'int', value: 10 }]);

    expect(r.tilesets[0]?.image).toBe('tiles.png');

    const written = JSON.parse(await readFile(r.outPath, 'utf8'));
    expect(written.width).toBe(4);
    expect(written.layers.length).toBe(2);
  });

  test('default out path is <dir>/<basename>.flare.json', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    await writeFile(inPath, JSON.stringify(BASE_TMJ));

    const r = await convertTiled({ input: inPath });
    expect(r.outPath).toBe(join(dir, 'map.flare.json'));
    await readFile(r.outPath, 'utf8');
  });

  test('default out path strips a .json extension too', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.json');
    await writeFile(inPath, JSON.stringify(BASE_TMJ));

    const r = await convertTiled({ input: inPath });
    expect(r.outPath).toBe(join(dir, 'map.flare.json'));
    await readFile(r.outPath, 'utf8');
  });

  test('default out path keeps an extension that is neither .tmj nor .json', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tiled');
    await writeFile(inPath, JSON.stringify(BASE_TMJ));

    const r = await convertTiled({ input: inPath });
    expect(r.outPath).toBe(join(dir, 'map.tiled.flare.json'));
    await readFile(r.outPath, 'utf8');
  });

  test('flattens group layers', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'grouped.tmj');
    const doc = {
      ...BASE_TMJ,
      layers: [
        {
          type: 'group',
          name: 'root',
          layers: [
            {
              type: 'tilelayer',
              name: 'nested',
              width: 4,
              height: 2,
              data: [1, 1, 1, 1, 1, 1, 1, 1],
            },
          ],
        },
      ],
    };
    await writeFile(inPath, JSON.stringify(doc));
    const r = await convertTiled({ input: inPath, out: join(dir, 'out.json') });
    expect(r.layers.length).toBe(1);
    expect(r.layers[0]?.name).toBe('nested');
    // The nested layer omits both fields, so these are the converter's defaults.
    expect(r.layers[0]?.visible).toBe(true);
    expect(r.layers[0]?.opacity).toBe(1);
  });

  test('resolves external tilesets when embedTilesets=true', async () => {
    const dir = await tmp();
    const tsPath = join(dir, 'external.json');
    await writeFile(
      tsPath,
      JSON.stringify({
        name: 'external',
        tilewidth: 32,
        tileheight: 32,
        columns: 2,
        tilecount: 4,
        image: 'ext.png',
        imagewidth: 64,
        imageheight: 64,
      }),
    );
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      JSON.stringify({
        ...BASE_TMJ,
        tilesets: [{ firstgid: 1, source: 'external.json' }],
      }),
    );
    const r = await convertTiled({ input: inPath, out: join(dir, 'out.json') });
    expect(r.tilesets[0]?.name).toBe('external');
    expect(r.tilesets[0]?.tilewidth).toBe(32);
    expect(r.tilesets[0]?.firstgid).toBe(1);
  });

  test('--no-embed-tilesets preserves source reference', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      JSON.stringify({
        ...BASE_TMJ,
        tilesets: [{ firstgid: 1, source: 'external.json' }],
      }),
    );
    const r = await convertTiled({
      input: inPath,
      out: join(dir, 'out.json'),
      embedTilesets: false,
    });
    expect(r.tilesets[0]?.source).toBe('external.json');
  });

  test('drops image/editor-only layers', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    const doc = {
      ...BASE_TMJ,
      layers: [
        {
          type: 'tilelayer',
          name: 'a',
          width: 4,
          height: 2,
          data: [0, 0, 0, 0, 0, 0, 0, 0],
        },
        { type: 'imagelayer', name: 'bg' },
      ],
    };
    await writeFile(inPath, JSON.stringify(doc));
    const r = await convertTiled({ input: inPath, out: join(dir, 'o.json') });
    expect(r.layers.length).toBe(1);
    expect(r.layers[0]?.name).toBe('a');
  });

  test('names a TMX (XML) map saved under a .tmj name instead of failing in JSON.parse', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      '﻿\n<?xml version="1.0" encoding="UTF-8"?>\n<map version="1.10" orientation="orthogonal" width="4" height="2" tilewidth="16" tileheight="16"></map>\n',
    );

    const err = await convertTiled({ input: inPath, out: join(dir, 'out.json') }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(Error);
    if (!(err instanceof Error)) throw new Error('unexpected');
    expect(err.message).toContain(inPath);
    expect(err.message).toContain('TMX (XML)');
    expect(err.message).toContain('JSON map files (*.tmj *.json)');
    expect(err.message).not.toContain('Unexpected token');
  });

  test('round-trips through parseTiled, surviving solidTiles for an external tileset', async () => {
    const dir = await tmp();
    const tsPath = join(dir, 'external.json');
    await writeFile(
      tsPath,
      JSON.stringify({
        name: 'external',
        tilewidth: 16,
        tileheight: 16,
        columns: 4,
        tilecount: 16,
        image: 'ext.png',
        imagewidth: 64,
        imageheight: 64,
        tiles: [{ id: 2, properties: [{ name: 'solid', type: 'bool', value: true }] }],
      }),
    );
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      JSON.stringify({
        ...BASE_TMJ,
        tilesets: [{ firstgid: 1, source: 'external.json' }],
        layers: [
          {
            type: 'tilelayer',
            name: 'ground',
            width: 4,
            height: 2,
            data: [1, 2, 3, 4, 5, 6, 7, 8],
            visible: true,
            opacity: 1,
            offsetx: 8,
            offsety: -4,
          },
          BASE_TMJ.layers[1],
        ],
      }),
    );

    const r = await convertTiled({ input: inPath, out: join(dir, 'out.json') });
    const written = JSON.parse(await readFile(r.outPath, 'utf8'));

    // This is the exact case parseTiled's own error message sends a consumer
    // with an external tileset to the CLI for — it must parse without throwing.
    const map = parseTiled(written);

    const tileLayer = map.layers[0];
    if (tileLayer?.type !== 'tile') throw new Error('expected a tile layer');
    expect(Array.from(tileLayer.tiles)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(tileLayer.offsetX).toBe(8);
    expect(tileLayer.offsetY).toBe(-4);

    const objLayer = map.layers[1];
    if (objLayer?.type !== 'object') throw new Error('expected an object layer');
    expect(objLayer.objects[0]?.rotation).toBe(90);

    // solidTiles is keyed by local tile id (2), not the global GID.
    expect(map.tilesets[0]?.solidTiles.has(2)).toBe(true);
  });
});
