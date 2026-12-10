import { describe, expect, test } from 'bun:test';
import type { StorageAdapter } from '../../src/adapter.js';

/**
 * The `StorageAdapter` contract every adapter must meet. Each `makeAdapter()`
 * call must return an adapter over its own empty backing store.
 */
export function describeAdapterContract(name: string, makeAdapter: () => StorageAdapter): void {
  describe(`${name} — StorageAdapter contract`, () => {
    test('get on missing key returns null', async () => {
      const a = makeAdapter();
      expect(await a.get('missing')).toBeNull();
    });

    test('set then get roundtrips', async () => {
      const a = makeAdapter();
      await a.set('k', 'v');
      expect(await a.get('k')).toBe('v');
    });

    test('overwrite replaces previous value', async () => {
      const a = makeAdapter();
      await a.set('k', '1');
      await a.set('k', '2');
      expect(await a.get('k')).toBe('2');
      expect(await a.keys()).toEqual(['k']);
    });

    test('delete removes the key and only that key', async () => {
      const a = makeAdapter();
      await a.set('a', '1');
      await a.set('b', '2');
      await a.delete('a');
      expect(await a.get('a')).toBeNull();
      expect(await a.get('b')).toBe('2');
      expect(await a.keys()).toEqual(['b']);
    });

    test('delete missing key is a no-op', async () => {
      const a = makeAdapter();
      await a.set('k', 'v');
      await a.delete('missing');
      expect(await a.get('missing')).toBeNull();
      expect(await a.get('k')).toBe('v');
    });

    test('keys lists all present keys', async () => {
      const a = makeAdapter();
      expect(await a.keys()).toEqual([]);
      await a.set('a', '1');
      await a.set('b', '2');
      const ks = await a.keys();
      expect(ks.sort()).toEqual(['a', 'b']);
    });

    test('clear removes everything', async () => {
      const a = makeAdapter();
      await a.set('a', '1');
      await a.set('b', '2');
      await a.clear();
      expect(await a.keys()).toEqual([]);
      expect(await a.get('a')).toBeNull();
    });

    test('stores empty string (distinct from missing)', async () => {
      const a = makeAdapter();
      await a.set('k', '');
      expect(await a.get('k')).toBe('');
      expect(await a.keys()).toEqual(['k']);
    });

    test('adapters are independent', async () => {
      const a = makeAdapter();
      const b = makeAdapter();
      await a.set('k', 'v');
      expect(await b.get('k')).toBeNull();
    });
  });
}
