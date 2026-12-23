import { describe, expect, test } from 'bun:test';
import { createMemoryAdapter } from '../src/memory-adapter.js';
import type { Migration } from '../src/migrations.js';
import type { Infer } from '../src/schema.js';
import { s } from '../src/schema.js';
import type { StorageOptions } from '../src/storage.js';
import { createStorage } from '../src/storage.js';
import { recordingAdapter } from './support/recording-adapter.js';

const playerSchema = s.object({
  name: s.string(),
  hp: s.number(),
});

type Player = Infer<typeof playerSchema>;

function makeStorage(overrides: Partial<StorageOptions<Player>> = {}) {
  return createStorage({
    adapter: createMemoryAdapter(),
    schema: playerSchema,
    version: 1,
    ...overrides,
  });
}

describe('createStorage — options validation', () => {
  test('rejects non-integer / non-positive version', () => {
    expect(() => makeStorage({ version: 0 })).toThrow('version must be a positive integer');
    expect(() => makeStorage({ version: 1.5 })).toThrow('version must be a positive integer');
  });
});

describe('createStorage — slots', () => {
  test('saveSlot + loadSlot roundtrip', async () => {
    const storage = makeStorage();
    await storage.saveSlot('auto', { name: 'hero', hp: 10 });
    expect(await storage.loadSlot('auto')).toEqual({ name: 'hero', hp: 10 });
  });

  test('saveSlot rejects invalid data via schema', async () => {
    const storage = makeStorage();
    await expect(
      storage.saveSlot('bad', { name: 'hero', hp: 'ten' } as unknown as Player),
    ).rejects.toThrow('hp: expected number, got string');
  });

  test('saveSlot refuses an undefined array element, which JSON would store as null', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const storage = createStorage({
      adapter,
      schema: s.object({ equipped: s.array(s.optional(s.string())) }),
      version: 1,
    });
    await expect(
      storage.saveSlot('auto', { equipped: ['sword', undefined, 'shield'] }),
    ).rejects.toThrow(
      'slot "auto" would not load back once written as JSON: equipped[1]: expected string, got object',
    );
    expect(setKeys).toEqual([]);

    await storage.saveSlot('auto', { equipped: ['sword', 'shield'] });
    expect(await storage.loadSlot('auto')).toEqual({ equipped: ['sword', 'shield'] });
  });

  test('saveSlot refuses a top-level undefined, which JSON would drop from the envelope', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const storage = createStorage({ adapter, schema: s.optional(s.string()), version: 1 });
    await expect(storage.saveSlot('auto', undefined)).rejects.toThrow(
      'slot "auto" would not load back once written as JSON: the data is dropped',
    );
    expect(setKeys).toEqual([]);

    await storage.saveSlot('auto', 'kept');
    expect(await storage.loadSlot('auto')).toBe('kept');
  });

  test('saveSlot keeps accepting an undefined object field, which loads back as absent', async () => {
    const storage = createStorage({
      adapter: createMemoryAdapter(),
      schema: s.object({ name: s.string(), nickname: s.optional(s.string()) }),
      version: 1,
    });
    await storage.saveSlot('auto', { name: 'hero', nickname: undefined });
    expect(await storage.loadSlot('auto')).toEqual({ name: 'hero', nickname: undefined });
  });

  test('loadSlot returns null for missing slot', async () => {
    const storage = makeStorage();
    expect(await storage.loadSlot('none')).toBeNull();
  });

  test('loadSlot rejects corrupted envelope', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('slot:bad', JSON.stringify({ not: 'an envelope' }));
    const storage = makeStorage({ adapter });
    await expect(storage.loadSlot('bad')).rejects.toThrow('slot "bad" is not a valid envelope');
  });

  test('loadSlot rejects a stored version newer than the store and leaves the bytes untouched', async () => {
    const adapter = createMemoryAdapter();
    const raw = JSON.stringify({ version: 99, data: { name: 'hero', hp: 10 } });
    await adapter.set('slot:save', raw);
    const storage = makeStorage({ adapter });

    await expect(storage.loadSlot('save')).rejects.toThrow('cannot migrate backwards (99 → 1)');
    expect(await adapter.get('slot:save')).toBe(raw);
  });

  test('loadSlot rejects with the error a migration throws and leaves the bytes untouched', async () => {
    const adapter = createMemoryAdapter();
    const raw = JSON.stringify({ version: 1, data: { name: 'hero', hp: 10 } });
    await adapter.set('slot:save', raw);
    const storage = makeStorage({
      adapter,
      version: 2,
      migrations: [
        {
          version: 2,
          migrate: () => {
            throw new Error('migration bug');
          },
        },
      ],
    });

    await expect(storage.loadSlot('save')).rejects.toThrow('migration bug');
    expect(await adapter.get('slot:save')).toBe(raw);
  });

  test('loadSlot rejects a slot that is not JSON and leaves the bytes untouched', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('slot:save', '{nope');
    const storage = makeStorage({ adapter });

    await expect(storage.loadSlot('save')).rejects.toThrow(SyntaxError);
    expect(await adapter.get('slot:save')).toBe('{nope');
  });

  test('loadSlot rejects migrated data that fails the schema', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('slot:save', JSON.stringify({ version: 1, data: { name: 'hero' } }));
    const storage = makeStorage({
      adapter,
      version: 2,
      migrations: [{ version: 2, migrate: (d) => ({ ...(d as object), hp: 'full' }) }],
    });

    await expect(storage.loadSlot('save')).rejects.toThrow('hp: expected number, got string');
  });

  test('loadSlot rejects stored data that fails the schema with no migration to run', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('slot:save', JSON.stringify({ version: 1, data: { name: 'hero' } }));
    const storage = makeStorage({ adapter });

    await expect(storage.loadSlot('save')).rejects.toThrow('hp: expected number, got undefined');
  });

  test('deleteSlot removes only that slot', async () => {
    const storage = makeStorage();
    await storage.saveSlot('a', { name: 'A', hp: 1 });
    await storage.saveSlot('b', { name: 'B', hp: 2 });
    await storage.deleteSlot('a');
    expect(await storage.loadSlot('a')).toBeNull();
    expect(await storage.loadSlot('b')).toEqual({ name: 'B', hp: 2 });
  });

  test('listSlots returns slot names without prefix', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('unrelated', 'ignore-me');
    const storage = makeStorage({ adapter });
    await storage.saveSlot('one', { name: '1', hp: 1 });
    await storage.saveSlot('two', { name: '2', hp: 2 });
    const slots = await storage.listSlots();
    expect(slots.sort()).toEqual(['one', 'two']);
  });

  test('saveSlot sets only the slot key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const storage = makeStorage({ adapter });
    await storage.saveSlot('auto', { name: 'hero', hp: 10 });
    await storage.saveSlot('auto', { name: 'hero', hp: 9 }, { day: 2 });
    expect(setKeys).toEqual(['slot:auto', 'slot:auto']);
    expect(await adapter.keys()).toEqual(['slot:auto']);
  });
});

describe('createStorage — migrations', () => {
  test('lifts stored data forward and validates after', async () => {
    const adapter = createMemoryAdapter();
    // Pretend we saved legacy v1 data without `hp`
    await adapter.set('slot:save', JSON.stringify({ version: 1, data: { name: 'hero' } }));
    const migrations: Migration[] = [
      { version: 2, migrate: (d) => ({ ...(d as object), hp: 100 }) },
    ];
    const storage = makeStorage({ adapter, version: 2, migrations });
    expect(await storage.loadSlot('save')).toEqual({ name: 'hero', hp: 100 });
  });

  test('no migrations applied when stored version matches current', async () => {
    const storage = makeStorage({
      migrations: [{ version: 1, migrate: () => ({ name: 'BUG', hp: -1 }) }],
    });
    await storage.saveSlot('auto', { name: 'hero', hp: 10 });
    expect(await storage.loadSlot('auto')).toEqual({ name: 'hero', hp: 10 });
  });
});

describe('createStorage — JSON import/export', () => {
  test('export then import restores every key', async () => {
    const storage = makeStorage();
    await storage.saveSlot('one', { name: 'A', hp: 1 });
    await storage.saveSlot('two', { name: 'B', hp: 2 });
    await storage.set('meta', 'some-metadata');

    const json = await storage.exportJSON();

    const restored = makeStorage();
    await restored.importJSON(json);

    expect(await restored.loadSlot('one')).toEqual({ name: 'A', hp: 1 });
    expect(await restored.loadSlot('two')).toEqual({ name: 'B', hp: 2 });
    expect(await restored.get('meta')).toBe('some-metadata');
  });

  test('importJSON with invalid entry leaves prior data untouched', async () => {
    const storage = makeStorage();
    await storage.saveSlot('keep', { name: 'survivor', hp: 42 });

    const corrupt = JSON.stringify({ version: 1, entries: { good: '"val"', bad: 99 } });
    await expect(storage.importJSON(corrupt)).rejects.toThrow('import entry "bad" is not a string');
    expect(await storage.loadSlot('keep')).toEqual({ name: 'survivor', hp: 42 });
  });

  test('importJSON with no entries leaves the storage empty', async () => {
    const storage = makeStorage();
    await storage.saveSlot('old', { name: 'old', hp: 1 });

    const fresh = JSON.stringify({ version: 1, entries: {} });
    await storage.importJSON(fresh);
    expect(await storage.listSlots()).toEqual([]);
  });

  test('importJSON removes a stored key the payload does not have and keeps one it has', async () => {
    const storage = makeStorage();
    await storage.saveSlot('old', { name: 'old', hp: 1 });
    await storage.saveSlot('both', { name: 'before', hp: 1 });
    await storage.set('meta', 'stale');

    const backup = makeStorage();
    await backup.saveSlot('both', { name: 'after', hp: 2 });
    await backup.saveSlot('new', { name: 'new', hp: 3 });
    await storage.importJSON(await backup.exportJSON());

    expect((await storage.listSlots()).sort()).toEqual(['both', 'new']);
    expect(await storage.loadSlot('both')).toEqual({ name: 'after', hp: 2 });
    expect(await storage.loadSlot('new')).toEqual({ name: 'new', hp: 3 });
    expect(await storage.get('meta')).toBeNull();
  });

  test('importJSON deletes nothing when a write fails part-way', async () => {
    const inner = createMemoryAdapter();
    let failOn: string | null = null;
    const adapter = {
      ...inner,
      set(key: string, value: string) {
        if (key === failOn) return Promise.reject(new Error('disk full'));
        return inner.set(key, value);
      },
    };
    const storage = makeStorage({ adapter });
    await storage.saveSlot('one', { name: 'A', hp: 1 });
    await storage.saveSlot('two', { name: 'B', hp: 2 });

    const backup = makeStorage();
    await backup.saveSlot('a', { name: 'X', hp: 8 });
    await backup.saveSlot('b', { name: 'Y', hp: 9 });
    const json = await backup.exportJSON();

    failOn = 'slot:b';
    await expect(storage.importJSON(json)).rejects.toThrow('disk full');
    expect(await storage.loadSlot('one')).toEqual({ name: 'A', hp: 1 });
    expect(await storage.loadSlot('two')).toEqual({ name: 'B', hp: 2 });
    expect((await storage.listSlots()).sort()).toEqual(['a', 'one', 'two']);

    failOn = null;
    await storage.importJSON(json);
    expect((await storage.listSlots()).sort()).toEqual(['a', 'b']);
  });

  test('importJSON rejects malformed payload', async () => {
    const storage = makeStorage();
    await expect(storage.importJSON('not json')).rejects.toThrow(SyntaxError);
    await expect(storage.importJSON(JSON.stringify({ no: 'schema' }))).rejects.toThrow(
      'invalid import payload',
    );
    await expect(
      storage.importJSON(JSON.stringify({ version: 1, entries: { k: 42 } })),
    ).rejects.toThrow('import entry "k" is not a string');
  });
});

describe('createStorage — low-level get/set/delete', () => {
  test('bypasses schema and migrations', async () => {
    const storage = makeStorage();
    await storage.set('raw', 'anything');
    expect(await storage.get('raw')).toBe('anything');
    await storage.delete('raw');
    expect(await storage.get('raw')).toBeNull();
  });
});
