---
'@flare-engine/storage': patch
---

**Fixed:** `DocumentStore.load()` no longer rejects when the adapter's write fails. If `adapter.set`
fails on first run or over a malformed document, `load()` returns the `parse(undefined)` then
`onFirstRun` document unpersisted, and the write error is not reported. A failed read is unchanged:
if `adapter.get` rejects or throws, `load()` rejects with that error, writes nothing and caches
nothing, so `get()` still throws and `load()` can be called again. The documentation used to say
`load()` never throws; it now names the failed read as the one adapter failure that rejects.
`save()` and `importJSON()` still reject on a failed write, and a `parse` or `onFirstRun` that
throws still rejects `load()`.

**Fixed:** `s.number()` rejects `Infinity` and `-Infinity`. JSON writes both as `null`, so a value
the schema accepted was saved as one it then refused to load. `createStorage().saveSlot` therefore
rejects on such a value instead of writing it. The error for a non-finite number, `NaN` included,
now reads `expected finite number, got Infinity` (or `-Infinity`, `NaN`); for `NaN` it used to read
`expected number, got number`.
