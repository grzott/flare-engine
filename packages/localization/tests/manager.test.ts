import { describe, expect, test } from 'bun:test';
import { LocalizationManager } from '../src/manager.js';

const tables = {
  en: { greet: 'Hi, {name}!', items: '{count, plural, one {# item} other {# items}}' },
  pl: {
    greet: 'Cześć, {name}!',
    items: '{count, plural, one {# przedmiot} few {# przedmioty} many {# przedmiotów}}',
  },
};

describe('LocalizationManager', () => {
  test('t() uses active locale template', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    expect(m.t('greet', { name: 'Ada' })).toBe('Hi, Ada!');
    m.setLocale('pl');
    expect(m.t('greet', { name: 'Ada' })).toBe('Cześć, Ada!');
  });

  test('missing key falls back to the fallback locale, then the key itself', () => {
    const m = new LocalizationManager({
      tables: { en: { only: 'fallback' }, pl: {} },
      initialLocale: 'pl',
      fallbackLocale: 'en',
    });
    expect(m.t('only')).toBe('fallback');
    expect(m.t('nope')).toBe('nope');
  });

  test('plural uses the active locale rules', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'pl', fallbackLocale: 'en' });
    expect(m.t('items', { count: 1 })).toBe('1 przedmiot');
    expect(m.t('items', { count: 3 })).toBe('3 przedmioty');
    expect(m.t('items', { count: 10 })).toBe('10 przedmiotów');
  });

  test('onChange fires when locale is swapped (but not if unchanged)', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    const log: string[] = [];
    m.onChange.add((l) => log.push(l));
    m.setLocale('en');
    m.setLocale('pl');
    m.setLocale('pl');
    expect(log).toEqual(['pl']);
  });

  test('setTable replaces an existing table and emits when targeting the active locale', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    let count = 0;
    m.onChange.add(() => count++);
    m.setTable('en', { greet: 'Yo, {name}.' });
    expect(m.t('greet', { name: 'Ada' })).toBe('Yo, Ada.');
    expect(count).toBe(1);
    m.setTable('pl', { greet: 'x' });
    expect(count).toBe(1); // not active locale
  });

  test('setTable installs a table for a locale that had none', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    const log: string[] = [];
    m.onChange.add((l) => log.push(l));

    m.setTable('de', { greet: 'Hallo, {name}!' });

    expect(m.availableLocales().sort()).toEqual(['de', 'en', 'pl']);
    expect(log).toEqual([]);
    m.setLocale('de');
    expect(m.t('greet', { name: 'Ada' })).toBe('Hallo, Ada!');
  });

  test('an active locale with no table renders from the fallback table', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'de', fallbackLocale: 'en' });
    expect(m.locale).toBe('de');
    expect(m.availableLocales().sort()).toEqual(['en', 'pl']);
    expect(m.has('greet')).toBe(true);
    expect(m.has('nope')).toBe(false);
    expect(m.t('greet', { name: 'Ada' })).toBe('Hi, Ada!');
    expect(m.t('nope')).toBe('nope');
  });

  test('negotiateLocale picks the best match and activates it', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    expect(m.negotiateLocale(['pl-PL'])).toBe('pl');
    expect(m.locale).toBe('pl');
  });

  test('negotiateLocale with no match returns the fallback and activates it', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'pl', fallbackLocale: 'en' });
    const log: string[] = [];
    m.onChange.add((l) => log.push(l));

    expect(m.negotiateLocale(['ja'])).toBe('en');

    expect(m.locale).toBe('en');
    expect(log).toEqual(['en']);
  });

  test('availableLocales lists every installed table', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    expect(m.availableLocales().sort()).toEqual(['en', 'pl']);
  });

  test('has() reports coverage across active + fallback', () => {
    const m = new LocalizationManager({
      tables: { en: { a: 'A' }, pl: { b: 'B' } },
      initialLocale: 'pl',
      fallbackLocale: 'en',
    });
    expect(m.has('a')).toBe(true);
    expect(m.has('b')).toBe(true);
    expect(m.has('c')).toBe(false);
  });

  test('has() returns false for prototype-inherited keys', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    expect(m.has('constructor')).toBe(false);
    expect(m.has('__proto__')).toBe(false);
    expect(m.has('toString')).toBe(false);
  });

  test('t() returns key fallback for prototype-inherited keys, not native code', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    expect(m.t('constructor')).toBe('constructor');
    expect(m.t('__proto__')).toBe('__proto__');
    expect(m.t('toString')).toBe('toString');
  });
});

describe('LocalizationManager — plural of a message taken from the fallback table', () => {
  const english = { items: '{count, plural, one {# item} other {# items}}' };

  test('an English fallback message keeps English plural rules under a Russian active locale', () => {
    const m = new LocalizationManager({
      tables: { en: english, ru: {} },
      initialLocale: 'ru',
      fallbackLocale: 'en',
    });
    expect(m.t('items', { count: 1 })).toBe('1 item');
    expect(m.t('items', { count: 21 })).toBe('21 items');
    expect(m.t('items', { count: 31 })).toBe('31 items');
    expect(m.t('items', { count: 101 })).toBe('101 items');
  });

  test('an English fallback message keeps English plural rules under a French active locale', () => {
    const m = new LocalizationManager({
      tables: { en: english, fr: {} },
      initialLocale: 'fr',
      fallbackLocale: 'en',
    });
    expect(m.t('items', { count: 0 })).toBe('0 items');
    expect(m.t('items', { count: 1.5 })).toBe('1.5 items');
    expect(m.t('items', { count: 1 })).toBe('1 item');
  });

  test('a Polish fallback message keeps Polish plural rules under an English active locale', () => {
    const m = new LocalizationManager({
      tables: {
        en: {},
        pl: { apples: '{count, plural, one {# jabłko} few {# jabłka} many {# jabłek}}' },
      },
      initialLocale: 'en',
      fallbackLocale: 'pl',
    });
    expect(m.t('apples', { count: 5 })).toBe('5 jabłek');
    expect(m.t('apples', { count: 3 })).toBe('3 jabłka');
  });

  test('a message the active table has still uses the active locale rules', () => {
    const m = new LocalizationManager({
      tables: {
        en: english,
        ru: { items: '{count, plural, one {# предмет} few {# предмета} many {# предметов}}' },
      },
      initialLocale: 'ru',
      fallbackLocale: 'en',
    });
    expect(m.t('items', { count: 21 })).toBe('21 предмет');
    expect(m.t('items', { count: 22 })).toBe('22 предмета');
  });

  test('a key in neither table is still formatted as a message, with the active locale rules', () => {
    const m = new LocalizationManager({
      tables: { en: {}, pl: {} },
      initialLocale: 'pl',
      fallbackLocale: 'en',
    });
    expect(m.t('Hello {name}', { name: 'X' })).toBe('Hello X');
    expect(m.t('{n, plural, one {# a} few {# b} other {# c}}', { n: 3 })).toBe('3 b');
  });
});

describe('LocalizationManager — a locale code that is an Object.prototype key', () => {
  test('setLocale("constructor") finds no table: has() is false and t() falls through', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    m.setLocale('constructor');
    expect(m.has('name')).toBe(false);
    expect(m.has('length')).toBe(false);
    expect(m.t('name')).toBe('name');
    expect(m.t('greet', { name: 'Ada' })).toBe('Hi, Ada!');
  });

  test('setLocale("__proto__") finds no table: has() is false and t() falls through', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    m.setLocale('__proto__');
    expect(m.has('toString')).toBe(false);
    expect(m.t('toString')).toBe('toString');
    expect(m.t('greet', { name: 'Ada' })).toBe('Hi, Ada!');
  });

  test('a fallback locale that is a prototype key finds no table either', () => {
    const m = new LocalizationManager({
      tables,
      initialLocale: 'en',
      fallbackLocale: 'constructor',
    });
    expect(m.has('name')).toBe(false);
    expect(m.t('name')).toBe('name');
  });

  test('setTable("__proto__", table) installs an ordinary table', () => {
    const m = new LocalizationManager({ tables, initialLocale: 'en', fallbackLocale: 'en' });
    m.setTable('__proto__', { greet: 'Proto, {name}' });
    expect(m.availableLocales()).toEqual(['en', 'pl', '__proto__']);
    // Nothing is inherited from it: a locale named like one of its keys has no table.
    m.setLocale('greet');
    expect(m.has('length')).toBe(false);
    m.setLocale('__proto__');
    expect(m.t('greet', { name: 'Ada' })).toBe('Proto, Ada');
  });
});
