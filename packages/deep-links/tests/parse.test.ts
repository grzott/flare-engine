import { describe, expect, test } from 'bun:test';
import { parseUrl } from '../src/parse.js';

describe('parseUrl', () => {
  test('returns null for empty', () => {
    expect(parseUrl('')).toBeNull();
  });

  test('custom scheme: entire post-:// remainder is path', () => {
    const p = parseUrl('flare://open/bench/42?mode=free&debug=1');
    expect(p?.scheme).toBe('flare');
    expect(p?.host).toBe('');
    expect(p?.segments).toEqual(['open', 'bench', '42']);
    expect(p?.query).toEqual({ mode: 'free', debug: '1' });
  });

  test('relative /path?q=1', () => {
    const p = parseUrl('/shop/swords?sort=price');
    expect(p?.scheme).toBeNull();
    expect(p?.host).toBeNull();
    expect(p?.segments).toEqual(['shop', 'swords']);
    expect(p?.query).toEqual({ sort: 'price' });
  });

  test('percent-decodes and handles + as space', () => {
    const p = parseUrl('/q?name=Ada+Lovelace&emoji=%F0%9F%9A%80');
    expect(p?.query.name).toBe('Ada Lovelace');
    expect(p?.query.emoji).toBe('🚀');
  });

  test('keeps a literal + in a path segment and decodes %2B', () => {
    const p = parseUrl('myapp://lang/c++/a%2Bb/c%20d?q=a+b');
    expect(p?.segments).toEqual(['lang', 'c++', 'a+b', 'c d']);
    expect(p?.query).toEqual({ q: 'a b' });
  });

  test('a path segment or query value with a malformed escape is kept as written', () => {
    const p = parseUrl('/a/%E0%A4%A/b+c?x=a+%E0%A4%A');
    expect(p?.segments).toEqual(['a', '%E0%A4%A', 'b+c']);
    expect(p?.query).toEqual({ x: 'a+%E0%A4%A' });
  });

  test('strips fragment', () => {
    const p = parseUrl('/path?x=1#section');
    expect(p?.query).toEqual({ x: '1' });
  });

  test('value-less query param becomes empty string', () => {
    const p = parseUrl('/p?flag');
    expect(p?.query).toEqual({ flag: '' });
  });

  test('custom scheme with single segment: host is empty, segment is captured', () => {
    const p = parseUrl('flare://home');
    expect(p?.host).toBe('');
    expect(p?.segments).toEqual(['home']);
  });

  test('custom scheme: myapp://zone/4', () => {
    const p = parseUrl('myapp://zone/4');
    expect(p?.scheme).toBe('myapp');
    expect(p?.host).toBe('');
    expect(p?.segments).toEqual(['zone', '4']);
  });

  test('http scheme: extracts authority into host', () => {
    const p = parseUrl('https://example.com/zone/4');
    expect(p?.scheme).toBe('https');
    expect(p?.host).toBe('example.com');
    expect(p?.segments).toEqual(['zone', '4']);
  });

  test('http scheme: no path yields empty segments', () => {
    const p = parseUrl('https://example.com');
    expect(p?.host).toBe('example.com');
    expect(p?.segments).toEqual([]);
  });

  test('http scheme: query-only URL does not fold query into host', () => {
    const p = parseUrl('https://example.com?x=1');
    expect(p?.host).toBe('example.com');
    expect(p?.segments).toEqual([]);
    expect(p?.query).toEqual({ x: '1' });
  });

  test('scheme guard: :// inside query string is not treated as scheme', () => {
    const p = parseUrl('/redirect?to=http://x.com');
    expect(p?.scheme).toBeNull();
    expect(p?.host).toBeNull();
    expect(p?.segments).toEqual(['redirect']);
    expect(p?.query).toEqual({ to: 'http://x.com' });
  });

  test('tri-state: custom scheme yields host=="" and relative yields host===null', () => {
    const custom = parseUrl('myapp://home');
    const relative = parseUrl('/shop/x');
    expect(custom?.host).toBe('');
    expect(relative?.host).toBeNull();
    expect(custom?.host).not.toBeNull();
    expect(relative?.host).not.toBe('');
  });

  test('returns null for a non-string input', () => {
    expect(parseUrl(42 as unknown as string)).toBeNull();
    expect(parseUrl(null as unknown as string)).toBeNull();
    expect(parseUrl(undefined as unknown as string)).toBeNull();
  });

  test('percent-decodes path segments; an encoded slash does not split the segment', () => {
    const p = parseUrl('/a%2Fb/caf%C3%A9');
    expect(p?.segments).toEqual(['a/b', 'café']);
  });

  test('malformed percent-escapes are kept raw instead of throwing', () => {
    // %E0%A4%A is a truncated UTF-8 sequence and %ZZ is not hex: both make
    // decodeURIComponent throw.
    const p = parseUrl('/a%2Fb/%E0%A4%A?x=%ZZ&%ZZ=y&ok=%41');
    expect(p?.segments).toEqual(['a/b', '%E0%A4%A']);
    expect(p?.query).toEqual({ x: '%ZZ', '%ZZ': 'y', ok: 'A' });
  });

  test('malformed escape in a custom-scheme link still yields segments', () => {
    const p = parseUrl('myapp://item/%E0%A4%A');
    expect(p?.scheme).toBe('myapp');
    expect(p?.segments).toEqual(['item', '%E0%A4%A']);
  });

  test('http scheme: userinfo and port stay in host verbatim', () => {
    const p = parseUrl('https://user:pass@h:8080/p');
    expect(p?.scheme).toBe('https');
    expect(p?.host).toBe('user:pass@h:8080');
    expect(p?.segments).toEqual(['p']);
  });

  test('http scheme is matched case-insensitively', () => {
    const upper = parseUrl('HTTPS://Example.com/p');
    expect(upper?.host).toBe('Example.com');
    expect(upper?.segments).toEqual(['p']);
    const mixed = parseUrl('Http://example.com/zone/4');
    expect(mixed?.host).toBe('example.com');
    expect(mixed?.segments).toEqual(['zone', '4']);
  });

  test('opaque scheme without // is treated as a relative path', () => {
    const p = parseUrl('mailto:x@y');
    expect(p?.scheme).toBeNull();
    expect(p?.host).toBeNull();
    expect(p?.segments).toEqual(['mailto:x@y']);
    expect(p?.query).toEqual({});
  });

  test('empty-key and empty pairs are skipped', () => {
    const p = parseUrl('/p?=v&&a=1&');
    expect(p?.segments).toEqual(['p']);
    expect(p?.query).toEqual({ a: '1' });
    expect(Object.keys(p?.query ?? {})).toEqual(['a']);
  });
});

// ---------------------------------------------------------------------------
// OSS-B23b — query keys come from the URL, so a plain object literal answers
// `params.constructor` / `params.toString` with an inherited value for a link
// that never carried that key. A consumer doing `if (params.constructor)` on a
// route with no such param got a truthy function.
// ---------------------------------------------------------------------------

describe('parseUrl — null-prototype query (B23b)', () => {
  test('does not expose inherited Object.prototype keys', () => {
    const parsed = parseUrl('app://open?id=7');
    expect(parsed).not.toBeNull();
    const q = parsed!.query as Record<string, unknown>;
    expect(q.id).toBe('7');
    // Old: these returned Object's constructor / toString.
    expect(q.constructor).toBeUndefined();
    expect(q.toString).toBeUndefined();
    expect(q.hasOwnProperty).toBeUndefined();
    expect(Object.getPrototypeOf(parsed!.query)).toBeNull();
  });

  test('a __proto__ query key is kept as plain own data', () => {
    const parsed = parseUrl('app://open?__proto__=polluted&ok=1');
    expect(parsed).not.toBeNull();
    const query = parsed!.query;
    // On an object literal the inherited __proto__ setter would swallow the
    // string and the pair would vanish.
    expect(Object.getOwnPropertyDescriptor(query, '__proto__')).toEqual({
      value: 'polluted',
      writable: true,
      enumerable: true,
      configurable: true,
    });
    expect(Object.keys(query)).toEqual(['__proto__', 'ok']);
    expect(Object.getPrototypeOf(query)).toBeNull();
    expect(query.ok).toBe('1');
  });
});
