import type { StorageAdapter } from './adapter.js';

/**
 * Minimal subset of an MMKV instance of `react-native-mmkv` up to version 3
 * (`new MMKV()`) consumed by the adapter. Declared locally so this package does
 * not take a peer dep on `react-native-mmkv` at type-check time — callers
 * instantiate MMKV themselves and pass it in. Version 4 instances are
 * `MMKVLikeV4`.
 */
export interface MMKVLike {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
  getAllKeys(): string[];
  clearAll(): void;
}

/**
 * The same subset of an MMKV instance of `react-native-mmkv` 4
 * (`createMMKV()`), which removes a key with `remove` and has no `delete`.
 */
export interface MMKVLikeV4 {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
  getAllKeys(): string[];
  clearAll(): void;
}

function hasRemove(mmkv: MMKVLike | MMKVLikeV4): mmkv is MMKVLikeV4 {
  return typeof (mmkv as Partial<MMKVLikeV4>).remove === 'function';
}

/**
 * Wrap a `react-native-mmkv` instance as a `StorageAdapter`. All operations are
 * synchronous under the hood; promises resolve immediately. A key is deleted
 * through the instance's `remove` when it has one (version 4), otherwise
 * through its `delete`.
 */
export function createMmkvAdapter(mmkv: MMKVLike | MMKVLikeV4): StorageAdapter {
  const remove: (key: string) => void = hasRemove(mmkv)
    ? (key) => mmkv.remove(key)
    : (key) => mmkv.delete(key);
  return {
    get(key) {
      const v = mmkv.getString(key);
      return Promise.resolve(v === undefined ? null : v);
    },
    set(key, value) {
      mmkv.set(key, value);
      return Promise.resolve();
    },
    delete(key) {
      remove(key);
      return Promise.resolve();
    },
    keys() {
      return Promise.resolve(mmkv.getAllKeys());
    },
    clear() {
      mmkv.clearAll();
      return Promise.resolve();
    },
  };
}
