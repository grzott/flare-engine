import { describe, expect, test } from 'bun:test';
import { createMmkvAdapter, type MMKVLike, type MMKVLikeV4 } from '../src/mmkv-adapter.js';
import { describeAdapterContract } from './support/adapter-contract.js';

function fakeMmkv(): MMKVLike {
  const store = new Map<string, string>();
  return {
    getString: (k) => store.get(k),
    set: (k, v) => {
      store.set(k, v);
    },
    delete: (k) => {
      store.delete(k);
    },
    getAllKeys: () => [...store.keys()],
    clearAll: () => {
      store.clear();
    },
  };
}

describeAdapterContract('mmkv-adapter', () => createMmkvAdapter(fakeMmkv()));

/** The instance shape of react-native-mmkv 4: `remove` returns a boolean and there is no `delete`. */
function fakeMmkvV4(): MMKVLikeV4 {
  const store = new Map<string, string>();
  return {
    getString: (k) => store.get(k),
    set: (k, v) => {
      store.set(k, v);
    },
    remove: (k) => store.delete(k),
    getAllKeys: () => [...store.keys()],
    clearAll: () => {
      store.clear();
    },
  };
}

describeAdapterContract('mmkv-adapter on a react-native-mmkv 4 instance', () =>
  createMmkvAdapter(fakeMmkvV4()),
);

describe('mmkv-adapter — which removal method it calls', () => {
  test('an instance with both methods is removed through `remove`', async () => {
    const calls: string[] = [];
    const both = {
      ...fakeMmkvV4(),
      remove: (k: string) => {
        calls.push(`remove ${k}`);
        return true;
      },
      delete: (k: string) => {
        calls.push(`delete ${k}`);
      },
    };
    await createMmkvAdapter(both).delete('k');
    expect(calls).toEqual(['remove k']);
  });

  test('the removal method keeps its instance as `this`', async () => {
    const legacy = {
      store: new Map<string, string>([['k', 'v']]),
      getString(k: string) {
        return this.store.get(k);
      },
      set(k: string, v: string) {
        this.store.set(k, v);
      },
      delete(k: string) {
        this.store.delete(k);
      },
      getAllKeys() {
        return [...this.store.keys()];
      },
      clearAll() {
        this.store.clear();
      },
    };
    await createMmkvAdapter(legacy).delete('k');
    expect(legacy.getAllKeys()).toEqual([]);
  });
});
