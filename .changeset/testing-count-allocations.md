---
'@flare-engine/testing': patch
---

New `@flare-engine/testing/alloc` entry with `countAllocations`, a helper that returns how many heap objects a number of consecutive calls of a function create, for testing a hot path that is documented as zero-alloc. It runs under Bun only, because it reads JavaScriptCore's per-type object counts through `bun:jsc` (tested on Bun 1.3.11 and 1.4.5); the package root does not import it, so the other helpers are unaffected in other runners. Warm the path up first, then assert on a short window (200 calls by default). A long window can under-report, and an object the JIT removes because it never leaves its function is not counted (#750).
