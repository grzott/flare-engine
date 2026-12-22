import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resultsDir, stringifyJson } from '../src/results.js';

describe('stringifyJson', () => {
  it('writes a short array of scalars on one line, as Biome does', () => {
    const row = { name: 'render.sort', cores: { allowed: ['0-7'], keptFastest: true } };
    expect(stringifyJson(row)).toBe(
      '{\n  "name": "render.sort",\n  "cores": {\n    "allowed": ["0-7"],\n    "keptFastest": true\n  }\n}\n',
    );
    expect(`${JSON.stringify(row, null, 2)}\n`).not.toBe(stringifyJson(row));
  });

  it('breaks an array of scalars that would run past 100 columns', () => {
    const list = Array.from({ length: 12 }, (_, i) => `core-${i}`);
    const text = stringifyJson({ list });
    expect(text).toContain('"list": [\n    "core-0",\n');
    expect(text.split('\n').every((line) => line.length <= 100)).toBe(true);
  });

  it('keeps an array of objects one element per line', () => {
    expect(stringifyJson([{ a: 1 }])).toBe('[\n  {\n    "a": 1\n  }\n]\n');
  });

  it('drops undefined members and writes undefined array items as null, like JSON.stringify', () => {
    const value = { kept: 1, dropped: undefined, list: [1, undefined] };
    expect(JSON.parse(stringifyJson(value))).toEqual(JSON.parse(JSON.stringify(value)));
    expect(stringifyJson(value)).not.toContain('undefined');
  });
});

describe('committed web lane files', () => {
  for (const file of ['web.json', 'web-gpu.json', 'web-android.json']) {
    it(`${file} is in the layout bench:web:promote writes`, () => {
      const text = readFileSync(resolve(resultsDir(), file), 'utf8');
      expect(text).toBe(stringifyJson(JSON.parse(text)));
    });
  }
});
