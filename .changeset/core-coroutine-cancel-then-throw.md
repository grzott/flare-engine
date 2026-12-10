---
'@flare-engine/core': patch
---

**Fixed:** a coroutine that catches a rejected `yield Promise`, calls its own `handle.cancel()`
inside that `catch`, and then throws ends `cancelled` only: `failed` stays `false` and `error` stays
`undefined`; the thrown value is dropped. Previously its handle reported `cancelled` and `failed`
both `true`, with `error` set to the thrown value. A body that cancels itself and then throws
without a rejected Promise involved already ended `cancelled` only.

**Docs:** the README's Coroutines section now says that a throw in the body ends the coroutine
`failed` and does not escape `update()` or `start()`.
