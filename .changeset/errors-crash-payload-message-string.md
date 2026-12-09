---
'@flare-engine/errors': patch
---

**Fixed:** `createCrashPayload` gives a string `message` for `undefined`, a function or a symbol.
`JSON.stringify` returns `undefined` for those three, so `message` was `undefined` despite its
`string` type; it is now `String(error)`, for example `'undefined'` or `'Symbol(boom)'`.
