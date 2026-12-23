import { describe, expect, test } from 'bun:test';
import { pluralCategory } from '../src/plurals.js';

describe('pluralCategory', () => {
  test('English: 1 → one, rest → other', () => {
    expect(pluralCategory('en', 0)).toBe('other');
    expect(pluralCategory('en', 1)).toBe('one');
    expect(pluralCategory('en', 2)).toBe('other');
  });

  test('Polish: 1 → one, 2–4 → few, rest → many', () => {
    expect(pluralCategory('pl', 1)).toBe('one');
    expect(pluralCategory('pl', 2)).toBe('few');
    expect(pluralCategory('pl', 4)).toBe('few');
    expect(pluralCategory('pl', 5)).toBe('many');
    expect(pluralCategory('pl', 12)).toBe('many');
    expect(pluralCategory('pl', 22)).toBe('few');
  });

  test('Russian: 21 → one, 22 → few, 25 → many, 11 → many', () => {
    expect(pluralCategory('ru', 21)).toBe('one');
    expect(pluralCategory('ru', 22)).toBe('few');
    expect(pluralCategory('ru', 25)).toBe('many');
    expect(pluralCategory('ru', 11)).toBe('many');
  });

  test('Arabic: 0 → zero, 1 → one, 2 → two, 3 → few, 11 → many', () => {
    expect(pluralCategory('ar', 0)).toBe('zero');
    expect(pluralCategory('ar', 1)).toBe('one');
    expect(pluralCategory('ar', 2)).toBe('two');
    expect(pluralCategory('ar', 3)).toBe('few');
    expect(pluralCategory('ar', 11)).toBe('many');
    expect(pluralCategory('ar', 100)).toBe('other');
  });

  test('Japanese / Korean / Chinese always → other', () => {
    expect(pluralCategory('ja', 0)).toBe('other');
    expect(pluralCategory('zh-CN', 1)).toBe('other');
    expect(pluralCategory('ko', 5)).toBe('other');
  });

  test('Unknown locale falls back to English rules', () => {
    expect(pluralCategory('xx', 1)).toBe('one');
    expect(pluralCategory('xx', 5)).toBe('other');
  });
});

describe('pluralCategory: whole millions', () => {
  // [locale, category of 0]: CLDR's `one` covers 0 in fr and pt only.
  const MILLIONS_LOCALES = [
    ['fr', 'one'],
    ['es', 'other'],
    ['it', 'other'],
    ['pt', 'one'],
    ['pt-PT', 'other'],
  ] as const;

  for (const [locale, zero] of MILLIONS_LOCALES) {
    test(`${locale}: a non-zero whole multiple of 1,000,000 → many`, () => {
      expect(pluralCategory(locale, 1_000_000)).toBe('many');
      expect(pluralCategory(locale, 2_000_000)).toBe('many');
      expect(pluralCategory(locale, -1_000_000)).toBe('many');
    });

    test(`${locale}: 0, 999,999 and 1,000,000.5 keep their category`, () => {
      expect(pluralCategory(locale, 0)).toBe(zero);
      expect(pluralCategory(locale, 999_999)).toBe('other');
      expect(pluralCategory(locale, 1_000_000.5)).toBe('other');
    });

    test(`${locale}: 1,000, 500,000, 1,500,000 and 1,000,001 keep their category`, () => {
      expect(pluralCategory(locale, 1_000)).toBe('other');
      expect(pluralCategory(locale, 500_000)).toBe('other');
      expect(pluralCategory(locale, 1_500_000)).toBe('other');
      expect(pluralCategory(locale, 1_000_001)).toBe('other');
    });
  }

  test('en and de have no many: 1,000,000 → other', () => {
    expect(pluralCategory('en', 1_000_000)).toBe('other');
    expect(pluralCategory('de', 1_000_000)).toBe('other');
  });

  test('nl and an unknown locale keep the English rule at 1,000,000', () => {
    expect(pluralCategory('nl', 1_000_000)).toBe('other');
    expect(pluralCategory('xx', 1_000_000)).toBe('other');
  });

  test('a region without its own entry inherits the rule', () => {
    expect(pluralCategory('fr_CA', 1_000_000)).toBe('many');
    expect(pluralCategory('pt-BR', 1_000_000)).toBe('many');
  });
});

// Every key of the RULES table in src/plurals.ts.
const SUPPORTED = [
  'en',
  'de',
  'es',
  'fr',
  'it',
  'pt',
  'nl',
  'pl',
  'ru',
  'uk',
  'ar',
  'ja',
  'ko',
  'zh',
] as const;

const DOMAIN: number[] = [0.5, 1.5, 2.5, -0.5, -1.5, -2.5];
for (let n = -100; n <= 100; n++) DOMAIN.push(n);

function mismatches(locale: string): string[] {
  const intl = new Intl.PluralRules(locale);
  const out: string[] = [];
  for (const n of DOMAIN) {
    const expected = intl.select(n);
    const actual = pluralCategory(locale, n);
    if (actual !== expected) out.push(`${locale} ${n}: got ${actual}, Intl says ${expected}`);
  }
  return out;
}

describe('pluralCategory agrees with Intl.PluralRules', () => {
  for (const locale of SUPPORTED) {
    test(`${locale}: integers -100..100 and ±0.5, ±1.5, ±2.5`, () => {
      expect(mismatches(locale)).toEqual([]);
    });
  }

  test('pt-PT keeps its own rule instead of the pt one', () => {
    expect(mismatches('pt-PT')).toEqual([]);
    expect(pluralCategory('pt-PT', 0)).toBe('other');
    expect(pluralCategory('pt_PT', 0)).toBe('other');
    expect(pluralCategory('pt', 0)).toBe('one');
  });

  test('a region without its own entry uses the language rule', () => {
    expect(pluralCategory('pl-PL', -2)).toBe('few');
    expect(pluralCategory('fr_CA', 1.5)).toBe('one');
    expect(pluralCategory('pt-BR', 0)).toBe('one');
  });

  test('non-finite counts match Intl', () => {
    for (const locale of SUPPORTED) {
      const intl = new Intl.PluralRules(locale);
      for (const n of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        expect(pluralCategory(locale, n)).toBe(intl.select(n));
      }
    }
  });
});

describe('pluralCategory: a locale that is an Object.prototype key', () => {
  test('"constructor" and its regions use the English rule', () => {
    for (const locale of ['constructor', 'Constructor', 'constructor_PL', 'constructor-x']) {
      expect(pluralCategory(locale, 1)).toBe('one');
      expect(pluralCategory(locale, 2)).toBe('other');
    }
  });

  test('other prototype keys use the English rule too', () => {
    for (const locale of ['__proto__', 'toString', 'valueOf', 'hasOwnProperty']) {
      expect(pluralCategory(locale, 1)).toBe('one');
      expect(pluralCategory(locale, 5)).toBe('other');
    }
  });
});
