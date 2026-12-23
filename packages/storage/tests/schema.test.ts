import { describe, expect, test } from 'bun:test';
import type { ParseResult, Schema } from '../src/schema.js';
import { s } from '../src/schema.js';

describe('schema primitives', () => {
  test('string accepts strings, rejects others', () => {
    expect(s.string().parse('hi')).toBe('hi');
    expect(s.string().safeParse(1).ok).toBe(false);
    expect(() => s.string().parse(1)).toThrow('schema: expected string, got number');
  });

  test('number accepts numbers, rejects NaN and non-numbers', () => {
    expect(s.number().parse(42)).toBe(42);
    expect(s.number().parse(-0)).toBe(-0);
    expect(s.number().safeParse(Number.NaN).ok).toBe(false);
    expect(s.number().safeParse('1').ok).toBe(false);
  });

  test('number rejects a non-finite value and names it', () => {
    expect(s.number().safeParse(Number.POSITIVE_INFINITY)).toEqual({
      ok: false,
      error: 'expected finite number, got Infinity',
    });
    expect(s.number().safeParse(Number.NEGATIVE_INFINITY)).toEqual({
      ok: false,
      error: 'expected finite number, got -Infinity',
    });
    expect(s.number().safeParse(Number.NaN)).toEqual({
      ok: false,
      error: 'expected finite number, got NaN',
    });
    expect(s.number().safeParse('1')).toEqual({ ok: false, error: 'expected number, got string' });
  });

  test('a number the schema accepts is read back after a JSON round-trip', () => {
    const schema = s.object({ hp: s.number() });
    expect(schema.safeParse({ hp: Number.POSITIVE_INFINITY })).toEqual({
      ok: false,
      error: 'hp: expected finite number, got Infinity',
    });
    const saved = schema.parse({ hp: Number.MAX_VALUE });
    expect(schema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  test('boolean accepts true/false only', () => {
    expect(s.boolean().parse(true)).toBe(true);
    expect(s.boolean().parse(false)).toBe(false);
    expect(s.boolean().safeParse(0).ok).toBe(false);
  });

  test('literal matches exact value', () => {
    const lit = s.literal('x' as const);
    expect(lit.parse('x')).toBe('x');
    expect(lit.safeParse('y').ok).toBe(false);
  });
});

describe('schema optional/array/object/union', () => {
  test('optional accepts undefined or inner type', () => {
    const opt = s.optional(s.number());
    expect(opt.parse(undefined)).toBeUndefined();
    expect(opt.parse(7)).toBe(7);
    expect(opt.safeParse('x').ok).toBe(false);
  });

  test('array validates every element, rejects non-arrays', () => {
    const arr = s.array(s.number());
    expect(arr.parse([1, 2, 3])).toEqual([1, 2, 3]);
    expect(arr.parse([])).toEqual([]);
    expect(arr.safeParse('nope').ok).toBe(false);
    const r = arr.safeParse([1, 'bad', 3]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('[1]');
  });

  test('object validates each field and reports path', () => {
    const player = s.object({
      name: s.string(),
      hp: s.number(),
      items: s.array(s.string()),
    });
    const v = player.parse({ name: 'hero', hp: 10, items: ['sword'] });
    expect(v).toEqual({ name: 'hero', hp: 10, items: ['sword'] });

    const bad = player.safeParse({ name: 'hero', hp: 'ten', items: [] });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('hp');
  });

  test('object rejects arrays and null', () => {
    const obj = s.object({ x: s.number() });
    expect(obj.safeParse([]).ok).toBe(false);
    expect(obj.safeParse(null).ok).toBe(false);
  });

  test('union matches any variant', () => {
    const u = s.union(s.string(), s.number());
    expect(u.parse('hi')).toBe('hi');
    expect(u.parse(1)).toBe(1);
    expect(u.safeParse(true).ok).toBe(false);
  });

  test('nested objects produce dotted error paths', () => {
    const nested = s.object({ inner: s.object({ count: s.number() }) });
    const r = nested.safeParse({ inner: { count: 'x' } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('inner.count');
  });
});

describe('a hand-written Schema inside the combinators', () => {
  const check = (input: unknown): ParseResult<number> =>
    typeof input === 'number' && Number.isInteger(input) && input > 0
      ? { ok: true, value: input }
      : { ok: false, error: 'expected a positive integer' };
  const positiveInt: Schema<number> = {
    parse(input) {
      const r = check(input);
      if (!r.ok) throw new Error(r.error);
      return r.value;
    },
    safeParse: check,
  };

  test('object uses it and reports its error under the field path', () => {
    const schema = s.object({ level: positiveInt });
    expect(schema.parse({ level: 3 })).toEqual({ level: 3 });
    expect(schema.safeParse({ level: -1 })).toEqual({
      ok: false,
      error: 'level: expected a positive integer',
    });
    expect(() => schema.parse({ level: 0.5 })).toThrow(
      'schema: level: expected a positive integer',
    );
  });

  test('array uses it and reports the failing index', () => {
    const schema = s.array(positiveInt);
    expect(schema.parse([1, 2])).toEqual([1, 2]);
    expect(schema.safeParse([1, 0])).toEqual({
      ok: false,
      error: '[1]: expected a positive integer',
    });
  });

  test('optional uses it for a present value', () => {
    const schema = s.optional(positiveInt);
    expect(schema.parse(undefined)).toBeUndefined();
    expect(schema.parse(7)).toBe(7);
    expect(schema.safeParse(-7)).toEqual({ ok: false, error: 'expected a positive integer' });
  });

  test('union tries it as a variant', () => {
    const schema = s.union(s.string(), positiveInt);
    expect(schema.parse('x')).toBe('x');
    expect(schema.parse(2)).toBe(2);
    expect(schema.safeParse(-2)).toEqual({ ok: false, error: 'no union variant matched' });
  });

  test('a nested hand-written schema keeps the outer path', () => {
    const schema = s.object({ party: s.array(s.object({ level: positiveInt })) });
    expect(schema.safeParse({ party: [{ level: 1 }, { level: 0 }] })).toEqual({
      ok: false,
      error: 'party[1].level: expected a positive integer',
    });
  });

  describe('made by spreading a schema of s and replacing safeParse', () => {
    const base = s.number();
    const positive: Schema<number> = {
      ...base,
      safeParse(input) {
        const r = base.safeParse(input);
        if (!r.ok) return r;
        return r.value > 0 ? r : { ok: false, error: 'expected a positive number' };
      },
    };

    test('the copy carries nothing but parse and safeParse', () => {
      expect(Object.keys(base).sort()).toEqual(['parse', 'safeParse']);
      expect(positive.safeParse(-1)).toEqual({ ok: false, error: 'expected a positive number' });
    });

    test('object runs the replaced safeParse, not the check of the schema it was spread from', () => {
      const schema = s.object({ level: positive });
      expect(schema.parse({ level: 2 })).toEqual({ level: 2 });
      expect(schema.safeParse({ level: -1 })).toEqual({
        ok: false,
        error: 'level: expected a positive number',
      });
      expect(schema.safeParse({ level: 'x' })).toEqual({
        ok: false,
        error: 'level: expected number, got string',
      });
    });

    test('array, optional and union run it too', () => {
      expect(s.array(positive).safeParse([1, -1])).toEqual({
        ok: false,
        error: '[1]: expected a positive number',
      });
      expect(s.optional(positive).safeParse(-1)).toEqual({
        ok: false,
        error: 'expected a positive number',
      });
      expect(s.optional(positive).parse(undefined)).toBeUndefined();
      expect(s.union(s.string(), positive).safeParse(-1)).toEqual({
        ok: false,
        error: 'no union variant matched',
      });
      expect(s.union(s.string(), positive).parse(3)).toBe(3);
    });
  });
});
