import type { StorageAdapter } from '../../src/adapter.js';
import { createMemoryAdapter } from '../../src/memory-adapter.js';

/** A memory adapter that records the key of every `set`, in call order. */
export function recordingAdapter(): { adapter: StorageAdapter; setKeys: string[] } {
  const inner = createMemoryAdapter();
  const setKeys: string[] = [];
  const adapter: StorageAdapter = {
    ...inner,
    set(key, value) {
      setKeys.push(key);
      return inner.set(key, value);
    },
  };
  return { adapter, setKeys };
}
