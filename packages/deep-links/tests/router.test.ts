import { describe, expect, test } from 'bun:test';
import { DeepLinkRouter } from '../src/router.js';

describe('DeepLinkRouter', () => {
  test('exact literal match', () => {
    const r = new DeepLinkRouter().register('/menu', 'menu');
    expect(r.match('/menu')?.scene).toBe('menu');
    expect(r.match('/other')).toBeNull();
  });

  test('path params are captured', () => {
    const r = new DeepLinkRouter().register('/bench/:id', 'bench');
    const m = r.match('/bench/42');
    expect(m?.scene).toBe('bench');
    expect(m?.params.id).toBe('42');
  });

  test('a + in a path param stays a plus', () => {
    const r = new DeepLinkRouter().register('/lang/:name', 'lang');
    expect(r.match('myapp://lang/c++?q=a+b')?.params).toEqual({ name: 'c++', q: 'a b' });
  });

  test('query params merged; path params win on conflict', () => {
    const r = new DeepLinkRouter().register('/shop/:id', 'shop');
    const m = r.match('/shop/sword?id=other&sort=price');
    expect(m?.params.id).toBe('sword');
    expect(m?.params.sort).toBe('price');
  });

  test('wildcard captures the rest into `rest`', () => {
    const r = new DeepLinkRouter().register('/x/*', 'x');
    const m = r.match('/x/a/b/c');
    expect(m?.params.rest).toBe('a/b/c');
  });

  test('registration order is match order', () => {
    const r = new DeepLinkRouter().register('/a/:x', 'first').register('/a/fixed', 'second');
    expect(r.match('/a/fixed')?.scene).toBe('first');
  });

  test('registerAll adds every route', () => {
    const r = new DeepLinkRouter().registerAll([
      { pattern: '/a', scene: 'A' },
      { pattern: '/b', scene: 'B' },
    ]);
    expect(r.match('/a')?.scene).toBe('A');
    expect(r.match('/b')?.scene).toBe('B');
  });

  test('invalid URL returns null', () => {
    const r = new DeepLinkRouter().register('/x', 'x');
    expect(r.match('')).toBeNull();
  });

  test('length mismatch fails (no partial match)', () => {
    const r = new DeepLinkRouter().register('/a/:x', 'a');
    expect(r.match('/a/1/2')).toBeNull();
  });

  test('custom scheme URL routes via segments (host discarded)', () => {
    const r = new DeepLinkRouter().register('/zone/:id', 'play');
    const m = r.match('myapp://zone/4');
    expect(m?.scene).toBe('play');
    expect(m?.params.id).toBe('4');
  });

  test('http scheme URL routes via segments (host discarded)', () => {
    const r = new DeepLinkRouter().register('/zone/:id', 'play');
    const m = r.match('https://example.com/zone/4');
    expect(m?.scene).toBe('play');
    expect(m?.params.id).toBe('4');
  });
});

// ---------------------------------------------------------------------------
// OSS-B23b — the router builds two more URL-controlled Params objects: the
// path params from `:segment` matches, and the combined query+path object it
// hands back. Both were object literals.
// ---------------------------------------------------------------------------

describe('DeepLinkRouter — null-prototype params (B23b)', () => {
  test('matched params expose no inherited keys', () => {
    const router = new DeepLinkRouter().register('/user/:id', 'profile');
    const match = router.match('/user/42?ref=mail');
    expect(match).not.toBeNull();
    const p = match!.params as Record<string, unknown>;
    expect(p.id).toBe('42');
    expect(p.ref).toBe('mail');
    // Old: both returned Object.prototype members.
    expect(p.constructor).toBeUndefined();
    expect(p.toString).toBeUndefined();
    expect(Object.getPrototypeOf(match!.params)).toBeNull();
  });

  test('a route with no params still yields a null-prototype object', () => {
    const router = new DeepLinkRouter().register('/home', 'home');
    const match = router.match('/home');
    expect(match).not.toBeNull();
    expect(Object.getPrototypeOf(match!.params)).toBeNull();
    expect((match!.params as Record<string, unknown>).valueOf).toBeUndefined();
  });

  test('a :__proto__ path param is kept as plain own data', () => {
    const router = new DeepLinkRouter().register('/user/:__proto__', 'profile');
    const match = router.match('/user/42?ref=mail');
    expect(match).not.toBeNull();
    const params = match!.params;
    expect(Object.getOwnPropertyDescriptor(params, '__proto__')?.value).toBe('42');
    expect(Object.keys(params)).toEqual(['ref', '__proto__']);
    expect(Object.getPrototypeOf(params)).toBeNull();
  });

  test('a __proto__ query key survives the query + path merge as own data', () => {
    const router = new DeepLinkRouter().register('/user/:id', 'profile');
    const match = router.match('/user/42?__proto__=polluted');
    expect(match).not.toBeNull();
    const params = match!.params;
    expect(Object.getOwnPropertyDescriptor(params, '__proto__')?.value).toBe('polluted');
    expect(params.id).toBe('42');
    expect(Object.getPrototypeOf(params)).toBeNull();
  });
});
