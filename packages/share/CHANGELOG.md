# @flare-engine/share

## 0.5.4

## 0.5.3

## 0.5.2

### Patch Changes

- 72b7b63: `createNativeShareTransport` now works with the `Share` of react-native-web. That module resolves with nothing once the content is shared, where React Native resolves with an action, and the transport read the action off the missing result: `share()` rejected with a `TypeError` after the share sheet had done its work. A missing result is now reported as `{ dispatched: true, via: 'native' }`.

  Its `canShare` now declines a payload that has no `message`, no `url` and no `screenshot`. It accepted every payload, and the `Share` of React Native and of react-native-web throws when it gets neither a message nor a URL, so a payload with only a `title` rejected out of `ShareManager.share()`. Such a payload now goes to the next registered transport, or ends as `{ dispatched: false, via: 'noop' }`. One thing to know if you pass a `Share`-shaped module of your own that accepted a title alone: the manager no longer hands it one.

  `createWebClipboardTransport` no longer declines a payload whose `url` is an empty string and whose `message` has text. Its `canShare` was false for `{ url: '', message: 'hi' }`, although its `share()` copies the message.

  The README registered the React Native transport before the two web transports, which left them unreachable. It now registers the web transports first: off the web both decline, and the payload reaches the React Native one.

  <!-- symbols-ok: Share -->

## 0.5.1

## 0.5.0

### Patch Changes

- 4e98da0: **Fixed:** `base64ToBytes` no longer takes quadratic time on a long row of `=` that is not at the
  end of the input. It found the trailing padding with the regex `/=+$/`, which retries from every
  `=` in such a row; it now steps back over the trailing `=` in a loop. Only malformed input was slow:
  base64 from an image encoder has at most two `=`, at the end. The bytes returned are the same as
  before for every input.
- a232f1a: **Added:** `captureScreenshotAsync(source, options?)`, which returns
  `Promise<Screenshot | null>` (#834). It does what `captureScreenshot` does, but awaits each
  encoder's result, so an image whose `encodeToBytes` or `encodeToBase64` returns a promise can be
  captured.

  - **Encoders.** Each may return its value at once or a promise of it. The new types
    `AsyncSkiaImageLike` and `AsyncCaptureSource` describe that image and its source. Every
    `SkiaImageLike` is an `AsyncSkiaImageLike` and every `CaptureSource` is an `AsyncCaptureSource`,
    so a source that works with `captureScreenshot` can be passed unchanged.
  - **Order.** `encodeToBytes` is called first and settles before `encodeToBase64` is called.
  - **Result.** As in `captureScreenshot`: both encodings are filled in, one derived from the other
    when the image gives only one, and the result is `null` when the source gives no image or no
    encoder gives a result.
  - **Failure.** The promise rejects when an encoder throws or rejects. A throw from
    `makeImageSnapshot`, `width` or `height` also arrives as a rejection.

  **Deprecated:** `captureScreenshot`. It reads each encoder's result at once, so it cannot use an
  encoder that returns a promise. Its behaviour is unchanged. Removal is planned for the minor that
  moves Flare to react-native-skia 3.

  <!-- symbols-ok: encodeToBytes, encodeToBase64, makeImageSnapshot, width, height -->
  <!-- `encodeToBytes`, `encodeToBase64`, `width` and `height` are members of `SkiaImageLike` and
  `AsyncSkiaImageLike`, and `makeImageSnapshot` is a member of `CaptureSource` and
  `AsyncCaptureSource`. -->

- 3b08983: **Changed:** `createScreenshotScene` captures through `captureScreenshotAsync` instead of the
  deprecated `captureScreenshot` (#973), and `ScreenshotSceneOptions.source` is an
  `AsyncCaptureSource` instead of a `CaptureSource`. The scene can now capture an image whose
  `encodeToBytes` or `encodeToBase64` returns a promise. Every `CaptureSource` is an
  `AsyncCaptureSource`, so a source passed today still type-checks.

  - **Order.** Unchanged for `setup` and the snapshot: `makeImageSnapshot` is called once `setup`
    settles, with nothing awaited in between. `captureAll` waits for one target's encoders before it
    runs the next target's `setup`.
  - **Failure.** `capture` and `captureAll` reject when an encoder returns a promise that rejects. An
    encoder that throws rejects them as before.
  - Nothing in the package calls `captureScreenshot` now. It is still exported, deprecated and
    unchanged.

  **Docs:** the JSDoc of `AsyncSkiaImageLike`, `captureScreenshot` and `captureScreenshotAsync` and
  the package README said that the encoders of react-native-skia 3.x return a promise. They now say
  that the encoders return their value up to 3.8.1 and a promise from 3.9.0.
  `captureScreenshotAsync` takes both.

  Widens: share: ScreenshotSceneOptions.source

  <!-- symbols-ok: encodeToBytes, encodeToBase64, makeImageSnapshot, setup, capture, captureAll -->
  <!-- `encodeToBytes` and `encodeToBase64` are members of `AsyncSkiaImageLike`, `makeImageSnapshot`
  is a member of `AsyncCaptureSource`, `setup` is a member of `ScreenshotSceneOptions`, and `capture`
  and `captureAll` are members of `ScreenshotScene`. -->

## 0.4.19

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

## 0.4.12

### Patch Changes

- e041663: New transport `createExpoShareTransport(sharing, files)` and new exported interface `ShareFileWriterLike` (`{ writeBase64File(name, base64): Promise<string> }`): Android screenshot shares now work through `expo-sharing`. The transport takes an `ExpoSharingLike` module and an app-supplied writer, writes the screenshot as `screenshot.<format>`, and passes the returned file URI to `shareAsync` with `mimeType: 'image/<format>'`. Its `canShare` is true only when the payload has a `screenshot`, so register it before `createNativeShareTransport` and text-only payloads fall through. `expo-sharing` shares one file and no text, so `message` and `url` are dropped and `title` becomes the `dialogTitle`. It reports `via: 'native'`; `dispatched` is true once the sheet has opened and false when `isAvailableAsync()` resolves false. Existing transports are unchanged.

## 0.4.11

### Patch Changes

- 3fee1a6: `createNativeShareTransport` now passes a `screenshot` to RN `Share` as a
  `data:image/<format>;base64,…` `url` when the payload sets no `url`, so iOS attaches it as the
  image; an explicit `url` still wins. A screenshot-only payload no longer trips RN's "URL or
  message" check, so it shares the image on iOS, but on Android, where RN's `Share` forwards only
  `title` and `message`, it now opens an empty sheet that reports `dispatched: true` instead of
  rejecting. The docs say so, and the README example puts the link in `message`.

  <!-- symbols-ok: Share -->

## 0.4.10

### Patch Changes

- be02a9c: Exports `WebNavigatorLike`, the navigator shape `createWebShareTransport` and
  `createWebClipboardTransport` take, and `FileCtorLike`, the optional File-constructor shape
  `createWebShareTransport` attaches screenshots with, so a consumer can name them. Nothing else
  changes.

## 0.4.9

## 0.4.8

## 0.4.7

## 0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.

## 0.4.4

## 0.4.3

## 0.4.2

## 0.4.1

## 0.4.0

## 0.3.1

## 0.3.0

### Minor Changes

- e590c89: share + deep-links: platform-adapter correctness.

  share: the native transport reported `dispatched` via `res.action !== 'dismissed'`, but React Native's `Share.share` resolves to `Share.sharedAction` (`'sharedAction'`) or `Share.dismissedAction` (`'dismissedAction'`) — never a bare `'dismissed'` — so an iOS Cancel was misreported as `dispatched: true`. Now checks `res.action === 'sharedAction'`.

  deep-links: `createWebSource` added one shared `onPop` closure per subscriber, but the DOM dedupes identical `(type, listener, capture)` registrations, so the first `removeEventListener` killed `popstate` navigation for every remaining subscriber. The DOM listener is now ref-counted (added on the first subscriber, removed on the last). Both `onPop` and `notify` now snapshot the listener set (`[...listeners]`) before dispatching, so a handler that subscribes or unsubscribes mid-dispatch no longer changes who receives that dispatch.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

### Patch Changes

- b113ca3: engine-wide: scrub private-game vocabulary from shipping JSDoc. Doc comments in a11y (`bridge.ts`), assets (`procedural-atlas.ts`), engine (`tier2-wiring.ts`), iap (`catalog.ts`/`entitlements.ts`), shapes (`types.ts`), share (`screenshot-scene.ts`), and ui (`dialogue-panel.tsx`/`main-menu-kit.tsx`/`shop-panel.tsx`) are rewritten project-neutral, so no game name, private repo URL, or internal phase/session numbers reach the published `.d.ts`. Comment-only — no API or behavior change.
- 6078b5a: share: fix screenshot format codes. `FORMAT_CODES` now matches RN-Skia's `ImageFormat` enum (`{ png: 4, jpeg: 3 }`) — the old `{ png: 3, jpeg: 2 }` made `png` silently emit JPEG bytes and `jpeg` emit nothing (an invalid code). Locked by a contract test that reads the installed `@shopify/react-native-skia` type declaration. `canShare` now derives the shared filename's extension from the screenshot format instead of always using `.png`, matching `share()`.

## 0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
