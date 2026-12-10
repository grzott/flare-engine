import { createMmkvAdapter, type MMKVLike } from '../src/mmkv-adapter.js';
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
