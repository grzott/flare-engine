---
'@flare-engine/storage': patch
---

**Fixed:** `DocumentStore.load()` no longer rejects when the adapter fails, as its documentation
already said. If `adapter.get` fails, it returns `parse(undefined)` then `onFirstRun` for that call
and writes nothing. If `adapter.set` fails on first run or over a malformed document, it returns
that same document unpersisted. The adapter's error is not reported. `save()` and `importJSON()`
still reject on a failed write, and a `parse` or `onFirstRun` that throws still rejects `load()`.

**Fixed:** `s.number()` rejects `Infinity` and `-Infinity`. JSON writes both as `null`, so a value
the schema accepted was saved as one it then refused to load. `createStorage().saveSlot` therefore
rejects on such a value instead of writing it. The error for a non-finite number, `NaN` included,
now reads `expected finite number, got Infinity` (or `-Infinity`, `NaN`); for `NaN` it used to read
`expected number, got number`.
