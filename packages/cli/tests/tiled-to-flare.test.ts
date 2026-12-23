import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

  /** Convert `doc` and return the written JSON, as a consumer would read it back. */
  async function convertDoc(doc: unknown): Promise<unknown> {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    await writeFile(inPath, JSON.stringify(doc));
    const r = await convertTiled({ input: inPath, out: join(dir, 'out.json') });
    return JSON.parse(await readFile(r.outPath, 'utf8'));
  }

  test('an infinite map is still rejected by parseTiled after conversion', async () => {
    const doc = {
      ...BASE_TMJ,
      infinite: true,
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 16,
          height: 16,
          startx: 0,
          starty: 0,
          chunks: [{ x: 0, y: 0, width: 16, height: 16, data: new Array(256).fill(1) }],
          visible: true,
          opacity: 1,
        },
      ],
    };
    expect(() => parseTiled(doc)).toThrow(/infinite maps are not supported/);

    const written = await convertDoc(doc);

    expect(() => parseTiled(written)).toThrow(/infinite maps are not supported/);
  });

  test('a non-orthogonal map is still rejected by parseTiled after conversion', async () => {
    const doc = { ...BASE_TMJ, orientation: 'isometric' };
    expect(() => parseTiled(doc)).toThrow(/orientation "isometric" is not supported/);

    const written = await convertDoc(doc);

    expect(() => parseTiled(written)).toThrow(/orientation "isometric" is not supported/);
  });

  test('map-level properties survive conversion', async () => {
    const doc = {
      ...BASE_TMJ,
      orientation: 'orthogonal',
      infinite: false,
      properties: [{ name: 'music', type: 'string', value: 'cave' }],
    };

    const written = await convertDoc(doc);

    expect(parseTiled(written).properties).toEqual({ music: 'cave' });
    expect(written).toMatchObject({ orientation: 'orthogonal', infinite: false });
  });

  test('a map without orientation, infinite or properties gains none of them', async () => {
    const written = await convertDoc(BASE_TMJ);
    expect(Object.keys(written as object).sort()).toEqual([
      'height',
      'layers',
      'tileheight',
      'tilesets',
      'tilewidth',
      'width',
    ]);
  });

  test('a tileset keeps its margin and spacing, inlined or embedded from a file', async () => {
    const dir = await tmp();
    const padded = {
      name: 'padded',
      tilewidth: 16,
      tileheight: 16,
      columns: 4,
      tilecount: 16,
      image: 'padded.png',
      imagewidth: 72,
      imageheight: 72,
      margin: 1,
      spacing: 2,
    };
    await writeFile(join(dir, 'padded.tsj'), JSON.stringify(padded));
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      JSON.stringify({
        ...BASE_TMJ,
        tilesets: [
          { firstgid: 1, source: 'padded.tsj' },
          { ...padded, name: 'inlined', firstgid: 17, margin: 3, spacing: 4 },
          { ...BASE_TMJ.tilesets[0], firstgid: 33 },
        ],
      }),
    );

    const r = await convertTiled({ input: inPath, out: join(dir, 'out.json') });
    const written = JSON.parse(await readFile(r.outPath, 'utf8')) as {
      tilesets: Record<string, unknown>[];
    };

    expect(written.tilesets.map((t) => [t.name, t.margin, t.spacing])).toEqual([
      ['padded', 1, 2],
      ['inlined', 3, 4],
      ['tiles', undefined, undefined],
    ]);
    expect(Object.keys(written.tilesets[2] ?? {})).not.toContain('margin');
    expect(Object.keys(written.tilesets[2] ?? {})).not.toContain('spacing');
    expect(parseTiled(written).tilesets.map((t) => [t.name, t.margin, t.spacing])).toEqual([
      ['padded', 1, 2],
      ['inlined', 3, 4],
      ['tiles', undefined, undefined],
    ]);
  });

  test('a group passes its visibility, opacity and offset on to the layers inside it', async () => {
    const tile = (name: string, extra: Record<string, unknown> = {}) => ({
      type: 'tilelayer',
      name,
      width: 4,
      height: 2,
      data: [1, 1, 1, 1, 1, 1, 1, 1],
      visible: true,
      opacity: 1,
      ...extra,
    });
    const doc = {
      ...BASE_TMJ,
      layers: [
        tile('top'),
        {
          type: 'group',
          name: 'hidden',
          visible: false,
          opacity: 0.5,
          offsetx: 32,
          offsety: 8,
          layers: [
            tile('shifted', { offsetx: 1, opacity: 0.5 }),
            { type: 'objectgroup', name: 'spawns', objects: BASE_TMJ.layers[1]?.objects },
            {
              type: 'group',
              name: 'inner',
              offsetx: -2,
              offsety: 4,
              layers: [tile('deep', { offsety: 1 })],
            },
          ],
        },
        { type: 'group', name: 'plain', layers: [tile('untouched', { offsetx: 5 })] },
      ],
    };

    const map = parseTiled(await convertDoc(doc));

    const summary = map.layers.map((l) =>
      l.type === 'tile'
        ? [l.name, l.visible, l.opacity, l.offsetX, l.offsetY]
        : [l.name, l.visible, l.opacity],
    );
    expect(summary).toEqual([
      ['top', true, 1, 0, 0],
      ['shifted', false, 0.25, 33, 8],
      ['spawns', false, 0.5],
      ['deep', false, 0.5, 30, 13],
      ['untouched', true, 1, 5, 0],
    ]);
    // An object layer has no offset in the output, so its objects stay where Tiled stored them.
    const spawns = map.layers[2];
    if (spawns?.type !== 'object') throw new Error('expected an object layer');
    expect([spawns.objects[0]?.x, spawns.objects[0]?.y]).toEqual([32, 16]);
  });

  test('a layer outside any group, or in a group that sets nothing, is written as before', async () => {
    const written = (await convertDoc({
      ...BASE_TMJ,
      layers: [
        BASE_TMJ.layers[0],
        { type: 'group', name: 'g', layers: [{ ...BASE_TMJ.layers[0], name: 'nested' }] },
      ],
    })) as { layers: Record<string, unknown>[] };

    expect(Object.keys(written.layers[0] ?? {})).not.toContain('offsetx');
    expect(Object.keys(written.layers[1] ?? {})).not.toContain('offsetx');
    expect(Object.keys(written.layers[1] ?? {})).not.toContain('offsety');
  });

  const EXTERNAL_TILESET = {
    name: 'terrain',
    tilewidth: 16,
    tileheight: 16,
    columns: 4,
    tilecount: 16,
    image: 'terrain.png',
    imagewidth: 64,
    imageheight: 64,
  };

  test('an embedded tileset in another folder keeps an image path that works from the map', async () => {
    const dir = await tmp();
    await mkdir(join(dir, 'maps'));
    await mkdir(join(dir, 'tilesets', 'img'), { recursive: true });
    await writeFile(join(dir, 'tilesets', 'terrain.tsj'), JSON.stringify(EXTERNAL_TILESET));
    await writeFile(
      join(dir, 'tilesets', 'nested.tsj'),
      JSON.stringify({ ...EXTERNAL_TILESET, name: 'nested', image: 'img/nested.png' }),
    );
    await writeFile(
      join(dir, 'tilesets', 'remote.tsj'),
      JSON.stringify({ ...EXTERNAL_TILESET, name: 'remote', image: 'https://example.com/t.png' }),
    );
    await writeFile(
      join(dir, 'tilesets', 'rooted.tsj'),
      JSON.stringify({ ...EXTERNAL_TILESET, name: 'rooted', image: '/art/t.png' }),
    );
    const inPath = join(dir, 'maps', 'zone.tmj');
    await writeFile(
      inPath,
      JSON.stringify({
        ...BASE_TMJ,
        tilesets: [
          { firstgid: 1, source: '../tilesets/terrain.tsj' },
          { firstgid: 17, source: '../tilesets/nested.tsj' },
          { firstgid: 33, source: '../tilesets/remote.tsj' },
          { firstgid: 49, source: '../tilesets/rooted.tsj' },
          { ...BASE_TMJ.tilesets[0], firstgid: 65, image: '../shared/tiles.png' },
        ],
      }),
    );

    const r = await convertTiled({ input: inPath });

    expect(r.tilesets.map((t) => t.image)).toEqual([
      '../tilesets/terrain.png',
      '../tilesets/img/nested.png',
      'https://example.com/t.png',
      '/art/t.png',
      '../shared/tiles.png',
    ]);
  });

  test('an embedded tileset beside the map keeps its image path as written', async () => {
    const dir = await tmp();
    await writeFile(
      join(dir, 'terrain.tsj'),
      JSON.stringify({ ...EXTERNAL_TILESET, image: './art/../terrain.png' }),
    );
    const inPath = join(dir, 'zone.tmj');
    await writeFile(
      inPath,
      JSON.stringify({ ...BASE_TMJ, tilesets: [{ firstgid: 1, source: 'terrain.tsj' }] }),
    );

    const r = await convertTiled({ input: inPath });

    expect(r.tilesets[0]?.image).toBe('./art/../terrain.png');
  });

  test('names an external TSX (XML) tileset instead of failing in JSON.parse', async () => {
    const dir = await tmp();
    const tsxPath = join(dir, 'terrain.tsx');
    await writeFile(
      tsxPath,
      '<?xml version="1.0" encoding="UTF-8"?>\n<tileset version="1.10" name="terrain" tilewidth="16" tileheight="16" tilecount="16" columns="4">\n <image source="terrain.png" width="64" height="64"/>\n</tileset>\n',
    );
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      JSON.stringify({ ...BASE_TMJ, tilesets: [{ firstgid: 1, source: 'terrain.tsx' }] }),
    );

    const err = await convertTiled({ input: inPath, out: join(dir, 'out.json') }).catch(
      (e: unknown) => e,
    );

    if (!(err instanceof Error)) throw new Error('expected convertTiled to reject');
    expect(err.message).toContain(tsxPath);
    expect(err.message).toContain('TSX (XML)');
    expect(err.message).toContain('.tsj');
    expect(err.message).toContain('embed');
    expect(err).not.toBeInstanceOf(SyntaxError);
  });

  test('reads a map and an external tileset saved with a UTF-8 byte order mark', async () => {
    const dir = await tmp();
    await writeFile(join(dir, 'terrain.tsj'), `\uFEFF${JSON.stringify(EXTERNAL_TILESET)}`);
    const inPath = join(dir, 'map.tmj');
    await writeFile(
      inPath,
      `\uFEFF${JSON.stringify({ ...BASE_TMJ, tilesets: [{ firstgid: 1, source: 'terrain.tsj' }] })}`,
    );

    const r = await convertTiled({ input: inPath, out: join(dir, 'out.json') });

    expect(r.map.width).toBe(4);
    expect(r.tilesets[0]?.name).toBe('terrain');
    expect((await readFile(r.outPath, 'utf8')).charCodeAt(0)).toBe('{'.charCodeAt(0));
  });

  test('creates the folder of the out path when it does not exist', async () => {
    const dir = await tmp();
    const inPath = join(dir, 'map.tmj');
    await writeFile(inPath, JSON.stringify(BASE_TMJ));
    const outPath = join(dir, 'assets', 'maps', 'zone1.json');

    const r = await convertTiled({ input: inPath, out: outPath });

    expect(r.outPath).toBe(outPath);
    expect(JSON.parse(await readFile(outPath, 'utf8')).width).toBe(4);
  });
});
