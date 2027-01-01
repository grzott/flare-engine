---
'@flare-engine/errors': patch
---

On React Native, `installGlobalErrorCapture` now gives the transport time to hand over a fatal error before the process ends.

Before, the capture called the previous `ErrorUtils` handler in the same tick as `report()`. On a fatal error that handler ends the process. `createSentryTransport` loads and starts the SDK on its first report, so a fatal error that was the first error of a session could end the process before the event reached the SDK.

Now, for a fatal error whose transport returned a promise from `report()` or has a `flush()`, the capture waits for the report and then for `flush(2000)`, 2 seconds at most, and then calls the previous handler exactly once. A non-fatal error, and a fatal error through a synchronous transport with no `flush`, keep the same-tick order.

`CrashTransport` gains two optional members, so existing transports need no change:

- `flush(timeoutMs)` resolves once every reported payload has been handed on, or after `timeoutMs`.
- `preload()` does the slow part of the first `report()` ahead of time.

`createSentryTransport` implements both, and `composeTransports` passes both to its children. Call `preload()` only after consent: it starts the SDK.

What this changes for existing code: with the Sentry transport, or any transport whose `report()` is async, the app keeps running for up to 2 seconds after a fatal error, and in development the red box is late by the same time.
