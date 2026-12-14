---
'@flare-engine/iap': patch
---

**Fixed:** `canAccessContent` treats only an `undefined` `requiresEntitlement` as not gated. An
empty string was read as "no entitlement required" and returned `true` without asking the store; it
is now checked like any other key, so `canAccessContent({ requiresEntitlement: '' }, store)` returns
`store.isEntitled('')`, which is `false` unless `''` itself was granted. A spec with no
`requiresEntitlement`, or with it set to `undefined`, still returns `true`.
