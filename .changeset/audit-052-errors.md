---
'@flare-engine/errors': patch
---

Fixes in the crash transports and in `installGlobalErrorCapture`.

- `createSentryTransport` starts the SDK once. Every report that began before the first import of `@sentry/react-native` had resolved called `init` when it resumed, so five reports started together, which is what `setTransport` does when it drains five buffered boot errors, called `init` five times. They now wait on one import and one `init`, and are sent in the order they were reported. A failed import is logged once, however many reports were waiting on it.
- `composeTransports` sends nothing after its `close()`. The chain kept forwarding `report()` to every child, so a child with no `close` of its own, such as `createClientTransport`, still received reports after the chain was closed on consent revocation. From the call to `close()` on, `report()` reaches no child, a report already in flight stops before its next child, and a second `close()` returns the same promise without closing a child again. A `createConsoleTransport` child stops logging too.
- `createCrashPayload` no longer throws for a value that neither `JSON.stringify` nor `String()` can convert, such as a null-prototype object that refers to itself. Its message falls back to the value's `[object …]` tag, then to a fixed text. In `installGlobalErrorCapture` that throw left the handler before the chained React Native handler ran. A value no payload can be built from at all is now logged there instead of rethrown, and the chained handler still runs.
- `uninstall()` no longer removes a handler that was set on `ErrorUtils` after the capture's own. It restores the previous handler only while its own is still the current one, or when the target has no `getGlobalHandler`. Otherwise it leaves the chain as it is, and its own handler only forwards.
- An unhandled rejection with no value, as from `reject()`, is reported with the message `Promise rejected with undefined` (or `null`). Before, the message was the JSON of the event object. The payload's `name` for such a rejection is now `Error`, as for any thrown string; it was `NonError`.
- Docs: on React Native, `installGlobalErrorCapture` captures uncaught errors only. An unhandled promise rejection does not go through the `ErrorUtils` global handler there, so rejections are captured on web only. The README and the TSDoc read as if one call covered both. The README also listed `react` as an optional peer dependency; it is a required one.

<!-- symbols-ok: JSON.stringify, String, ErrorUtils, getGlobalHandler, setTransport, NonError -->
