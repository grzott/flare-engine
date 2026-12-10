import { afterEach, expect, test } from 'bun:test';

// Nothing in this file registers a DOM, and the module under test is only ever imported inside a
// test: each test file runs in a process of its own, so the first import below is the one that
// evaluates the module, with no window (C19).
const load = (): Promise<typeof import('../../src/web/reduced-motion')> =>
  import('../../src/web/reduced-motion');

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'matchMedia');
});

test('the module loads with no window and no matchMedia', async () => {
  expect(typeof Reflect.get(globalThis, 'window')).toBe('undefined');
  expect(Reflect.get(globalThis, 'matchMedia')).toBeUndefined();

  const loaded = await load().then(
    () => 'loaded',
    (error: unknown) => String(error),
  );
  expect(loaded).toBe('loaded');
});

test('a source made with no window reports unreduced motion and takes subscribers', async () => {
  const { webReducedMotionSource } = await load();
  expect(typeof Reflect.get(globalThis, 'window')).toBe('undefined');

  const source = webReducedMotionSource();
  expect(source.get()).toBe(false);
  const unsubscribe = source.subscribe(() => {});
  expect(() => unsubscribe()).not.toThrow();
});

test('a source made on the server starts listening once matchMedia exists', async () => {
  const { webReducedMotionSource } = await load();
  const source = webReducedMotionSource();
  expect(source.get()).toBe(false);

  const queries: string[] = [];
  Reflect.set(globalThis, 'matchMedia', (query: string) => {
    queries.push(query);
    return { matches: true, addEventListener() {} };
  });
  expect(source.get()).toBe(true);
  expect(queries).toEqual(['(prefers-reduced-motion: reduce)']);
});
