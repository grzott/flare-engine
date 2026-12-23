import { describe, expect, test } from 'bun:test';
import { formatMessage } from '../src/format.js';
import type { MessageValues } from '../src/types.js';

describe('formatMessage', () => {
  test('literal text passes through unchanged', () => {
    expect(formatMessage('hello world', {}, 'en')).toBe('hello world');
  });

  test('simple interpolation', () => {
    expect(formatMessage('Hi, {name}!', { name: 'Ada' }, 'en')).toBe('Hi, Ada!');
  });

  test('missing variables render empty', () => {
    expect(formatMessage('A{x}B', {}, 'en')).toBe('AB');
  });

  test('numbers render via String()', () => {
    expect(formatMessage('{n} points', { n: 42 }, 'en')).toBe('42 points');
  });

  test('plural: English one vs other', () => {
    const tpl = 'You have {count, plural, =0 {no items} one {# item} other {# items}}.';
    expect(formatMessage(tpl, { count: 0 }, 'en')).toBe('You have no items.');
    expect(formatMessage(tpl, { count: 1 }, 'en')).toBe('You have 1 item.');
    expect(formatMessage(tpl, { count: 5 }, 'en')).toBe('You have 5 items.');
  });

  test('plural: Polish few vs many', () => {
    const tpl = '{count, plural, one {# jabłko} few {# jabłka} many {# jabłek}}';
    expect(formatMessage(tpl, { count: 1 }, 'pl')).toBe('1 jabłko');
    expect(formatMessage(tpl, { count: 3 }, 'pl')).toBe('3 jabłka');
    expect(formatMessage(tpl, { count: 5 }, 'pl')).toBe('5 jabłek');
  });

  test('plural falls back to `other` when category is missing', () => {
    const tpl = '{n, plural, other {#}}';
    expect(formatMessage(tpl, { n: 7 }, 'en')).toBe('7');
  });

  test('plural: French whole million takes the `many` branch', () => {
    const tpl = '{n, plural, one {# joueur} many {# de joueurs} other {# joueurs}}';
    expect(formatMessage(tpl, { n: 1_000_000 }, 'fr')).toBe('1000000 de joueurs');
    expect(formatMessage(tpl, { n: 999_999 }, 'fr')).toBe('999999 joueurs');
  });

  test('plural: an exact branch wins over `many`', () => {
    const tpl = '{n, plural, =1000000 {un million} many {# de joueurs} other {# joueurs}}';
    expect(formatMessage(tpl, { n: 1_000_000 }, 'fr')).toBe('un million');
  });

  test('plural: French whole million takes `other` when the message has no `many`', () => {
    const tpl = '{n, plural, one {# joueur} other {# joueurs}}';
    expect(formatMessage(tpl, { n: 1_000_000 }, 'fr')).toBe('1000000 joueurs');
  });

  test('plural with a missing or non-numeric count takes `other` and renders # empty', () => {
    const tpl = '{n, plural, one {# item} other {# items}}';
    expect(formatMessage(tpl, {}, 'en')).toBe(' items');
    expect(formatMessage(tpl, { n: 'abc' }, 'en')).toBe(' items');
    expect(formatMessage('{n, plural, other {# x}}', {}, 'en')).toBe(' x');
  });

  test('plural reads a numeric string as its number', () => {
    const tpl = '{n, plural, one {# item} other {# items}}';
    expect(formatMessage(tpl, { n: '1' }, 'en')).toBe('1 item');
    expect(formatMessage(tpl, { n: '5' }, 'en')).toBe('5 items');
  });

  test('nested interpolation inside a plural branch', () => {
    const tpl = '{count, plural, one {one {name}} other {many {name}s}}';
    expect(formatMessage(tpl, { count: 1, name: 'apple' }, 'en')).toBe('one apple');
    expect(formatMessage(tpl, { count: 5, name: 'apple' }, 'en')).toBe('many apples');
  });

  test('malformed placeholder emits remainder literally', () => {
    expect(formatMessage('hi {name', { name: 'x' }, 'en')).toBe('hi {name');
  });

  test('unknown formatter falls back to raw var substitution', () => {
    expect(formatMessage('{n, number, usd}', { n: 5 }, 'en')).toBe('5');
  });

  test('constructor interpolation does not leak native function', () => {
    expect(formatMessage('{constructor}', {}, 'en')).toBe('');
  });

  test('toString interpolation does not leak native function', () => {
    expect(formatMessage('{toString}', {}, 'en')).toBe('');
  });

  test('explicit own property named constructor interpolates correctly', () => {
    expect(formatMessage('{constructor}', { constructor: 'hello' }, 'en')).toBe('hello');
  });
});

describe('formatMessage — a plural count that is not a number', () => {
  const withZero = '{n, plural, =0 {none} one {# item} other {# items}}';
  const plain = '{n, plural, one {# item} other {# items}}';

  test('an empty or blank string takes `other` and renders # empty, like any non-numeric string', () => {
    for (const n of ['', ' ', '\t\n']) {
      expect(formatMessage(withZero, { n }, 'en')).toBe(' items');
      expect(formatMessage(plain, { n }, 'en')).toBe(' items');
    }
  });

  test('a numeric string with spaces around it still reads as its number', () => {
    expect(formatMessage(withZero, { n: ' 0 ' }, 'en')).toBe('none');
    expect(formatMessage(plain, { n: ' 1 ' }, 'en')).toBe('1 item');
  });

  test('a value outside string | number from untyped code takes `other`, not 0 or 1', () => {
    for (const value of [null, false, true, [], [1], {}, { valueOf: () => 5 }]) {
      const values = { n: value } as unknown as MessageValues;
      expect(formatMessage(withZero, values, 'en')).toBe(' items');
    }
  });

  test('a bigint and a boxed number or string from untyped code still count', () => {
    const cases: [unknown, string][] = [
      [5n, '5 items'],
      [1n, '1 item'],
      [0n, 'none'],
      [new Number(5), '5 items'],
      [new String('1'), '1 item'],
      [new String(' '), ' items'],
    ];
    for (const [value, expected] of cases) {
      const values = { n: value } as unknown as MessageValues;
      expect(formatMessage(withZero, values, 'en')).toBe(expected);
    }
  });
});
