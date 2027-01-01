# @flare-engine/errors

React error boundary + structured crash payloads. `createCrashPayload(err, context?)` normalizes any thrown value into a stable `CrashPayload` shape. Pluggable `CrashTransport` sinks: `createNoopTransport`, `createConsoleTransport`, `createSentryTransport` (lazy-loaded `@sentry/react-native`, optional peer dep), and `composeTransports` for fan-out.

## Install

```sh
bun add @flare-engine/errors
```

Peer dep: `react`. Optional peer dep: `@sentry/react-native` (only if you wire the Sentry transport).

## Usage

```tsx
import { ErrorBoundary, createSentryTransport, createConsoleTransport,
         composeTransports, type CrashPayload } from '@flare-engine/errors';
import type { ReactNode } from 'react';

declare function CrashScreen(props: { err: CrashPayload; onRetry: () => void }): ReactNode;
declare function App(): ReactNode;

const transport = composeTransports(
  createConsoleTransport(),
  createSentryTransport({ dsn: 'https://xxx@o0.ingest.sentry.io/0', enabled: true }),
);

<ErrorBoundary
  fallback={(err, reset) => <CrashScreen err={err} onRetry={reset} />}
  transport={transport}
  context={{ scene: 'play', level: 4 }}
>
  <App />
</ErrorBoundary>
```

`createSentryTransport` starts Sentry with the SDK's own capture switched off — no global error or
rejection handlers, no automatic session tracking, no native crash handling, no console/network
instrumentation — so Sentry sends only what the transport is given, and a consent check placed in
front of the transport holds. Process-wide JS errors reach it through `installGlobalErrorCapture`
(next section). The one exception the transport cannot close: on Android 11+ the native SDK reports
past ANRs on its own; if consent must cover those, set the `io.sentry.anr.enable` meta-data to
`false` in your Android manifest ([Sentry Android docs](https://docs.sentry.io/platforms/android/responsiveness/fatal-anrs/)).

Opting a dropped integration back in is a deliberate act: the `integrations` hook receives the
allowlist (`kept`) and the SDK's own default list (`defaults`) and returns what `init` uses. Each
entry is a `SentryIntegrationLike` (`{ name }`), so no `@sentry/react-native` type is needed.

```ts
import { createSentryTransport } from '@flare-engine/errors';

const transport = createSentryTransport({
  dsn: 'https://xxx@o0.ingest.sentry.io/0',
  integrations: (kept, defaults) => [
    ...kept,
    ...defaults.filter((integration) => integration.name === 'Breadcrumbs'),
  ],
});
```

Returning `defaults`, or passing through any capture integration such as
`ReactNativeErrorHandlers`, re-enables Sentry's own global handlers, which report outside the
transport and so outside any consent check placed in front of it. A hook that throws is logged and
the allowlist is used.

On consent revocation, close the transport. The Sentry transport awaits the SDK's `close()` once
(only if it was ever loaded), and every later `report()` sends nothing; a second `close()` resolves
without closing again. `composeTransports` forwards `close()` to each child that has one, so the
chain from the first example shuts down in one call. From that call on the chain sends nothing, to
any child: a later `report()` also skips a child with no `close` of its own, such as
`createConsoleTransport` or `createClientTransport`, so the console line stops too. A second
`close()` on the chain returns the same promise.

```ts
import { composeTransports, createConsoleTransport, createSentryTransport } from '@flare-engine/errors';

const transport = composeTransports(
  createConsoleTransport(),
  createSentryTransport({ dsn: 'https://xxx@o0.ingest.sentry.io/0' }),
);

// later, when the user withdraws consent:
await transport.close?.();
```

`close` is optional on `CrashTransport`; `createNoopTransport`, `createConsoleTransport` and the
noop a DSN-less `createSentryTransport` returns leave it undefined.

## Catching what the boundary cannot

`ErrorBoundary` only sees errors thrown during React's render phase. Most of a game's crashes are
not there — they are in the update loop, in an asset load, in a promise nobody awaited.
`installGlobalErrorCapture` routes those into the same transport chain: uncaught errors on both
platforms, and unhandled promise rejections on web only (see the notes below).

```ts
import { installGlobalErrorCapture, createConsoleTransport } from '@flare-engine/errors';

// `globalThis` supplies `addEventListener` on web and `ErrorUtils` on React
// Native, so the same call installs on either.
const capture = installGlobalErrorCapture(globalThis, {
  transport: createConsoleTransport(),
  context: { build: '1.2.3' },
});

// Later, e.g. on scene teardown or hot reload:
capture.uninstall();
```

The transport can attach **after** installing. Errors raised in between are held in a small
buffer (the first 20 by default; later ones are dropped) and drained on attach, so the crashes that
happen during boot — usually the interesting ones — are not lost while your reporter is still
initialising:

```ts
import { installGlobalErrorCapture, createClientTransport } from '@flare-engine/errors';

declare const Sentry: { captureException(error: unknown, hint?: unknown): unknown };

const capture = installGlobalErrorCapture(globalThis);   // no transport yet
// ... boot, read config, initialise the reporter ...
capture.setTransport(createClientTransport(Sentry));     // buffered errors drain here
```

Three things worth knowing:

- On React Native the previous `ErrorUtils` handler is **chained, not replaced** — that handler is
  what shows the red box in development and ends the process on a fatal, so it still runs.
  `uninstall()` restores it. If another handler was set on `ErrorUtils` after this one,
  `uninstall()` leaves that handler in place and this capture only forwards from then on.
  A fatal error can make it wait (next section).
- On React Native an unhandled promise rejection is **not** captured. The capture hooks only
  `ErrorUtils` there, and React Native (checked against 0.83) does not send rejections through the
  `ErrorUtils` global handler: its own rejection tracker is enabled in development builds only and
  does not call that handler. Unhandled rejections are captured on web, through the
  `unhandledrejection` event. A rejection with no value (`reject()`) is reported as
  `Promise rejected with undefined`.
- `createSentryTransport` is native-only (it imports `@sentry/react-native`).
  `createClientTransport` is the web counterpart: you initialise a browser client and inject it, so
  this package depends on no reporter of its own.

### Fatal errors on React Native

The previous handler ends the process on a fatal error, so a report still on its way is lost. On a
fatal error the capture therefore waits, 2 seconds at most, for an async `report()` and then for the
transport's optional `flush(timeoutMs)`, and then calls the previous handler exactly once. Until
then the app keeps running, and in development the red box is late. Other errors, and a synchronous
transport with no `flush`, chain in the same tick.

`createSentryTransport` has `flush` and `preload()`, which starts the SDK ahead of the first report,
so a first error does not spend the 2 seconds on that. Call `await transport.preload?.()` only after
consent; on Android 11+ it is also when past ANRs are reported (see above). `composeTransports`
passes both on, but reports to one child after the other and flushes after the last: put the crash
reporter first and keep a slow transport out of that chain. The wait covers the handover to the SDK,
not delivery.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineerrors).

## License

Apache-2.0
