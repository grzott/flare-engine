---
'@flare-engine/math': patch
---

**Docs:** the `hashU32` JSDoc and the `api-specs.md` Random row named the wrong algorithm and cited
a source for constants the function does not use. Both now describe what it does: two rounds of
xor-shift right by 16 and multiply by `0x45d9f3b`, then a final xor-shift right by 16, returning an
unsigned 32-bit integer. No origin is named. `hashU32` and `seededIndex` are unchanged and return
the same values.
