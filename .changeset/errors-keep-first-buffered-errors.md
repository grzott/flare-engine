---
'@flare-engine/errors': patch
---

**Fixed:** `installGlobalErrorCapture` keeps the first `bufferSize` errors raised before a transport
is attached. Once the buffer was full it dropped the oldest error to make room, so a boot loop pushed
out the error that started it; it now keeps what it holds and drops each new error instead.
`setTransport` still drains the buffer in arrival order. A `NaN` `bufferSize` now disables buffering,
as `0` and a negative value do; it used to buffer every error without limit.
