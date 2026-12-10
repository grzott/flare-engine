import { describe, expect, test } from 'bun:test';
import { formatTimestamp } from '../src/format-timestamp.js';

const FIXED_TS = new Date('2024-01-15T14:30:00.000Z').getTime();

// Intl formats in the host's time zone and none is fixed here. 14:30 UTC on the
// 15th is the 15th or 16th of January 2024 in every zone, so the literal
// expectations below take only the day of the month from the host.
const LOCAL_DAY = new Date(FIXED_TS).getDate();

describe('formatTimestamp — zero / negative timestamps', () => {
  test('ts = 0 returns empty string by default', () => {
    expect(formatTimestamp(0, 'en')).toBe('');
  });

  test('ts < 0 returns empty string', () => {
    expect(formatTimestamp(-1, 'en')).toBe('');
    expect(formatTimestamp(-1000, 'en')).toBe('');
  });

  test('custom fallback is returned for ts <= 0', () => {
    expect(formatTimestamp(0, 'en', { fallback: 'N/A' })).toBe('N/A');
    expect(formatTimestamp(-1, 'en', { fallback: '—' })).toBe('—');
  });
});

describe('formatTimestamp — positive timestamps', () => {
  test('default en output is the short date followed by a 12-hour clock time', () => {
    const out = formatTimestamp(FIXED_TS, 'en');
    expect(out.startsWith(`1/${LOCAL_DAY}/24, `)).toBe(true);
    expect(out).toMatch(/, \d{1,2}:\d{2}\s[AP]M$/);
  });

  test('default pl output is the Polish short date followed by a 24-hour clock time', () => {
    const out = formatTimestamp(FIXED_TS, 'pl');
    expect(out.startsWith(`${LOCAL_DAY}.01.2024, `)).toBe(true);
    expect(out).toMatch(/, \d{2}:\d{2}$/);
  });

  test('output matches inline Intl.DateTimeFormat for en locale', () => {
    const expected = new Intl.DateTimeFormat('en', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(FIXED_TS));
    expect(formatTimestamp(FIXED_TS, 'en')).toBe(expected);
  });

  test('output matches inline Intl.DateTimeFormat for pl locale', () => {
    const expected = new Intl.DateTimeFormat('pl', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(FIXED_TS));
    expect(formatTimestamp(FIXED_TS, 'pl')).toBe(expected);
  });

  test('en and pl outputs differ (locale is applied)', () => {
    const en = formatTimestamp(FIXED_TS, 'en');
    const pl = formatTimestamp(FIXED_TS, 'pl');
    expect(en).not.toBe(pl);
  });
});

describe('formatTimestamp — dateStyle option', () => {
  test('dateStyle: long produces a longer result than short', () => {
    const short = formatTimestamp(FIXED_TS, 'en', { dateStyle: 'short' });
    const long = formatTimestamp(FIXED_TS, 'en', { dateStyle: 'long' });
    expect(long.length).toBeGreaterThan(short.length);
  });

  test('dateStyle: long spells out the month and the four-digit year', () => {
    expect(formatTimestamp(FIXED_TS, 'en', { dateStyle: 'long' })).toBe(
      `January ${LOCAL_DAY}, 2024`,
    );
    expect(formatTimestamp(FIXED_TS, 'pl', { dateStyle: 'long' })).toBe(
      `${LOCAL_DAY} stycznia 2024`,
    );
  });

  test('dateStyle: medium abbreviates the month', () => {
    expect(formatTimestamp(FIXED_TS, 'en', { dateStyle: 'medium' })).toBe(`Jan ${LOCAL_DAY}, 2024`);
  });

  test('dateStyle medium with timeStyle short matches inline Intl', () => {
    const expected = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(FIXED_TS));
    expect(formatTimestamp(FIXED_TS, 'en', { dateStyle: 'medium', timeStyle: 'short' })).toBe(
      expected,
    );
  });
});

describe('formatTimestamp — date-only (omit timeStyle)', () => {
  test('passing options without timeStyle gives date-only result', () => {
    const dateOnly = formatTimestamp(FIXED_TS, 'en', { dateStyle: 'short' });
    const withTime = formatTimestamp(FIXED_TS, 'en');
    const expected = new Intl.DateTimeFormat('en', { dateStyle: 'short' }).format(
      new Date(FIXED_TS),
    );
    expect(dateOnly).toBe(expected);
    expect(withTime).not.toBe(dateOnly);
  });

  test('date-only result does not contain a colon (no time component)', () => {
    const result = formatTimestamp(FIXED_TS, 'en', { dateStyle: 'short' });
    expect(result).not.toContain(':');
  });

  test('date-only short en output is month/day/two-digit year', () => {
    expect(formatTimestamp(FIXED_TS, 'en', { dateStyle: 'short' })).toBe(`1/${LOCAL_DAY}/24`);
  });
});

describe('formatTimestamp — timeStyle option', () => {
  test('timeStyle: long matches inline Intl', () => {
    const expected = new Intl.DateTimeFormat('en', {
      dateStyle: 'short',
      timeStyle: 'long',
    }).format(new Date(FIXED_TS));
    expect(formatTimestamp(FIXED_TS, 'en', { timeStyle: 'long' })).toBe(expected);
  });

  test('timeStyle: long adds seconds and a zone name to the short date', () => {
    const out = formatTimestamp(FIXED_TS, 'en', { timeStyle: 'long' });
    expect(out.startsWith(`1/${LOCAL_DAY}/24, `)).toBe(true);
    expect(out).toMatch(/, \d{1,2}:\d{2}:00\s[AP]M\s\S+$/);
  });
});

describe('formatTimestamp — graceful failure', () => {
  test('invalid locale does not throw — returns fallback', () => {
    let result: string;
    expect(() => {
      result = formatTimestamp(FIXED_TS, 'xx-INVALID-999');
    }).not.toThrow();
    expect(result!).toBe('');
  });

  test('invalid locale with custom fallback returns that fallback', () => {
    const result = formatTimestamp(FIXED_TS, 'xx-INVALID-999', { fallback: 'error' });
    expect(result).toBe('error');
  });
});
