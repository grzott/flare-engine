# ADR-0013: Flare moves to react-native-skia 3 in one minor, with no release that supports both names

- **Status**: Proposed <!-- Proposed | Accepted | Superseded by ADR-NNNN -->
- **Date**: 2026-12-17
- **Consumer impact**: breaking
- **Release level**: minor

> Drafted for #833 from the owner's decisions of 2026-12-10 (decision 8), which are recorded on #349.
> No v3 work starts until the owner accepts this ADR, and the move itself waits for the trigger
> under Decision. The points still open are listed under
> [Open before acceptance](#open-before-acceptance).

## Context

Two kinds of claim follow, and they were checked differently.

- **Flare's side** was checked at HEAD `b1cde9a0` on 2026-12-17. Line numbers are from that commit.
- **Upstream's side** (what react-native-skia 3 renames, removes or requires) was read on
  2026-12-17 in the library's repository, `wcandillon/react-native-skia`: its
  [migration guide](https://github.com/wcandillon/react-native-skia/blob/v3.14.0/apps/docs/content/docs/getting-started/migration.mdx)
  and source at the `v3.14.0` tag, which was the latest release that day, and the release notes of
  the 3.x tags for the version each change arrived in. Upstream issue numbers below are in that
  repository. One claim was not re-read and is marked *(#349, not re-read)*. The 3.x line still
  releases often, so the minor is written against the release that is current when the trigger
  fires.

### What upstream changed

- **The name.** Version 3 is published as the unscoped `react-native-skia`.
  `@shopify/react-native-skia` stops at 2.14.
- **The two packages cannot be installed side by side.** Both ship the same native module. The
  guide says that a library which imports `@shopify/react-native-skia` needs a release that
  targets `react-native-skia` before an app can use it with v3.
- **The renderer.** Graphite has been the default backend since 3.0.2. It runs on Dawn, which uses
  Vulkan on Android and Metal on Apple platforms. There is no OpenGL ES path in v3.
- **Platform floors.** Android API 26 with Vulkan 1.1, and iOS 15.1. Android TV is not available
  with Graphite.
- **A device without Vulkan 1.1.** The app runs, `Skia.gpu.isAvailable` is `false` and canvases
  stay blank. The library's Android manifest also declares Vulkan 1.1 as a required feature. That
  declaration merges into the app's manifest, so the Play Store stops offering the app to devices
  without it. An app can remove the declaration from its own manifest.
- **v2 is still maintained**, under the new name: `react-native-skia@2`, the 2.15.x line. Its
  latest release was 2.15.7, on 2026-11-26. It renders with OpenGL ES on Android, runs below
  API 26 and without Vulkan, and supports Android TV and Expo Go.
- **Release rate.** 41 releases from 3.0.0 (2026-10-05) to 3.14.0 (2026-12-03).
- **Failures on budget devices.** #4488 (no Vulkan adapter on two Motorola phones, every canvas
  blank) was closed on 2026-12-01, and the notes of 3.14.0 list the commit that closes it. #4495
  (a crash on first draw on a PowerVR GPU, reported against 3.9.2) was open on 2026-12-17.
- Expo SDK 58 and the SDK 59 canary pin `@shopify/react-native-skia` 2.14.0 *(#349, not re-read)*.

### Where Flare names the package

**Peer declarations: five manifests.** #833 lists seven. Two of them, particles and render, declare
no Skia peer: `react-native-skia` appears there only in `keywords`
(`packages/particles/package.json:13`, `packages/render/package.json:13`), already in its unscoped
form, so the rename changes nothing in them.

| Package | Declaration | Optional |
|---|---|---|
| engine | `@shopify/react-native-skia >=2.0.0` (`packages/engine/package.json:81`) | no |
| react | `>=2.0.0` (`packages/react/package.json:68`) | no |
| postfx | `>=2.0.0` (`packages/postfx/package.json:53`) | yes |
| shapes | `>=2.0.0` (`packages/shapes/package.json:57`) | yes |
| ui-fx | `>=2.14.0` (`packages/ui-fx/package.json:147`) | yes |

The root manifest also names it in `trustedDependencies` (`package.json:91`).

**Source: 15 files, of which 10 import it.**

- Imports:
  - react, 3 files: `packages/react/src/skia-atlas.ts:2`, `skia-bridge.ts:13` and
    `game-view.tsx:16`, `:28`.
  - ui-fx, 7 files under `packages/ui-fx/src/fx/native/`: `capture.ts`, `host.tsx`, and the
    `layers` files `iris.tsx`, `shatter.tsx`, `dust.tsx`, `emerge.tsx` and `custom-shader.tsx`.
- Comments only, 5 files: `packages/assets/src/procedural-atlas.ts:67`,
  `packages/math/src/color.ts:96`, `packages/render/src/frame-renderer.ts:67`,
  `packages/shapes/src/atlas.ts:57`, `:88` and `packages/share/src/capture.ts:62`. These packages
  take Skia through structural interfaces and import nothing from it.

**Tests: 4 `mock.module` sites**: `packages/react/tests/skia-atlas.test.ts:6`,
`packages/react/tests/support/game-view-mocks.ts:557`, `packages/engine/tests/index.test.ts:33` and
`packages/ui-fx/tests/support/mock-skia.ts:304`.

**The three `create` templates** (blank, topdown, shmup). Each has:

- a dependency pinned to `2.14.0` and a `trustedDependencies` entry in its `package.json`;
- a deep import in `index.web.ts:1`, `@shopify/react-native-skia/lib/module/web`;
- a README paragraph that names the package.

3.x keeps that web entry under the new name: `react-native-skia/lib/module/web`.

### API that changes under Flare

The third column is the 3.x release whose notes carry the change.

| v2 | v3 | Since | Flare sites at HEAD | Prep |
|---|---|---|---|---|
| `Skia.Surface.Make` | `MakeRaster` | 3.4.2 | `packages/assets/src/procedural-atlas.ts:108`, `packages/shapes/src/atlas.ts:236`, `packages/react/src/skia-bridge.ts:177`, `packages/ui-fx/src/fx/native/capture.ts:15` | #835, open |
| `makeNonTextureImage` | the async `makeRasterImage` | by 3.4.4 | `packages/react/src/skia-bridge.ts:74-75`, `packages/react/src/scene-texture.ts:214-215` | #835, open |
| `makeImageFromView` | Removed. Its replacement is `queue.drawElementImageToTexture()` from `react-native-webgpu`, wrapped by `Skia.Image.MakeFromGPUTexture()`. | 3.6.0 | `packages/ui-fx/src/fx/native/capture.ts:4`, `:52` | none |
| The Canvas `opaque` prop | `android.opaque`. A `SurfaceView` is asked for with `android.backingView`. | 3.7.0 | `packages/react/src/game-view.tsx:519` | none |
| `Image.MakeImageFromEncoded` | `MakeFromEncoded` | 3.8.0 | `packages/assets/src/decode-image.ts:33` | #835, open |
| `encodeToBytes`, `encodeToBase64` and `readPixels` return a value | They return a promise | 3.9.0 | `captureScreenshot` (`packages/share/src/capture.ts:74`) | #834, merged |
| A factory returns `null` on failure | It throws a named error | 3.14.0 | the renamed factories above, and the three below that keep their name | #835, open |

The factories that keep their name and throw from 3.14.0, where Flare checks the result for `null`:

| Factory | Flare sites at HEAD |
|---|---|
| `Surface.MakeOffscreen` | `packages/react/src/game-view.tsx:81` (a worklet), `packages/react/src/scene-texture.ts:88` |
| `RuntimeEffect.Make` | `packages/postfx/src/runtime.ts:134`, `packages/render/src/frame-renderer.ts:851`, `:874`, `:895`, `:939` |
| `Path.MakeFromSVGString` | `packages/shapes/src/draw.ts:482` |

The guide records that the last two already throw on native in v2 and return `null` only on the
web. #835 lists these sites and covers them.

Notes on the rows:

- **`share`.** `captureScreenshotAsync` exists (`capture.ts:94`) and takes an encoder that returns a
  value or a promise. `captureScreenshot` is marked `@deprecated` (`capture.ts:68-73`). Both sit in
  a pending changeset (`.changeset/share-capture-screenshot-async.md`), so no published release
  carries the deprecation yet. In this repo only `share`'s own source, tests and README use the
  sync form.
- **`makeRasterImage` is async, and `scene-texture.ts:214-215` calls its v2 counterpart per frame.**
  The guide states that 3.14.0 has no synchronous readback, in a worklet either. #835 has to
  settle how an awaited readback fits a frame; this ADR does not.
- **ui-fx's capture.** `captureView` already returns a promise and resolves `null` when no capture
  can be taken (`capture.ts:43-56`), so its own signature can stay. Nothing in this repo depends on
  `react-native-webgpu` today.
- **`opaque`.** `GameViewConfig.opaque` (`game-view.tsx:147`) is Flare's own option, and it
  promises a `SurfaceView`. On 3.x that is `android={{ backingView: 'SurfaceView' }}`, which is
  opaque by default; the default backing view is a `TextureView`. Only what `GameView` passes to
  the Canvas changes.
- **`react-native-webgpu`.** 0.28.0 (2026-12-12) asks for `react-native >=0.81.0`, which is below
  the `>=0.86.0` that ui-fx asks for. It links the same copy of Dawn as Skia, and the native build
  fails when the two were built against different Dawn releases, so an app upgrades both together.

### Platform floors Flare states today

None of its own. No manifest, README or design doc sets an Android API level or an iOS version;
consumers inherit them from `react-native` (`>=0.79.0` for react and engine, `>=0.86.0` for ui-fx)
and from Skia. The templates already cannot run in Expo Go
(`packages/create/templates/blank/README.md:12-14`).

## Decision

When the trigger fires, one minor replaces the `@shopify/react-native-skia` peer with
`react-native-skia` 3.x in engine, react, postfx, shapes and ui-fx, and moves the source, the tests
and the three templates with it. No release supports both names, and Flare does not stop at an
intermediate version. The same minor removes `captureScreenshot`, and gives ui-fx's native capture
the replacement for `makeImageFromView` together with `react-native-webgpu` as a new optional peer
of ui-fx.

- **Trigger.** An Expo SDK bundles `react-native-skia` 3.x, or #831 shows a gain on a Flare
  workload. The trigger is reviewed at 0.6.0 planning. On 2026-12-10 it had not fired.
- **Shape.** This ADR and one minor. The minor's number is fixed when the trigger fires.
- **Prep lands first, on v2, as patches.** #834 (merged) and #835 (open) make each site accept both
  API shapes, so that the minor itself is the peer change, the import rename, the removal of
  `captureScreenshot` and the ui-fx capture change.
- **Announcement.** A patch published before the minor announces the rename, the new peer floor,
  the platform floors and the new ui-fx peer, as the deprecation policy requires for a peer-floor
  raise (`docs/plans/versioning-and-announcements.md`). `captureScreenshot`'s deprecation has to be
  in a published release before the minor that removes it.
- **Peer floor.** `react-native-skia >=3.14.0`. The contracts Flare depends on arrived one release
  at a time, from 3.4.2 to 3.14.0 (the table under Context), so a lower floor spans several of
  them. 3.14.0 is the first release where every one holds, the throwing factories last. If the
  minor is written against a later release that changes one of them again, the floor moves to that
  release.
- **Android floor.** API 26 with Vulkan 1.1 is not accepted as Flare's floor until the floor devices
  are checked (the Owned devices milestone). Until that check is recorded here, this ADR does not
  authorise the minor, even if the trigger has fired.
- **iOS floor.** 15.1, as upstream requires.
- **Web.** render-web stays on `canvaskit-wasm` (owner decision 9, #349). The templates' web entry
  becomes `react-native-skia/lib/module/web`.

## Consumer impact

- **Who breaks.**
  - Every native app that uses `@flare-engine/react` or `@flare-engine/engine`, where the Skia peer
    is required.
  - An app that uses `@flare-engine/ui-fx`'s `./fx` entry on native.
  - An app that installed `@shopify/react-native-skia` for postfx or shapes. Those two import
    nothing from Skia, so only the declared peer changes for them.
  - Any caller of `captureScreenshot`.
  - An app that uses any other library which still imports `@shopify/react-native-skia`. The two
    packages cannot be installed side by side, so that app cannot move until the other library
    does.
  - A device below the new platform floors, and Android TV.
  - Apps that render only through render-web or React DOM are not affected.
  - The known consumers (Pan Tvardowski, flare-engine-page, Berek) were not searched for this
    draft.
- **What they see.**
  - **On install:** a missing-peer warning for `react-native-skia`.
  - **At bundle time:** an app that still has only `@shopify/react-native-skia` installed fails to
    resolve `react-native-skia` from `@flare-engine/react` or from ui-fx's `./fx`.
  - **Compile errors:** an import of `captureScreenshot`; and the app's own code wherever it uses an
    API from the table above.
  - **In the native build:** the Android and iOS minimums that 3.x requires.
  - **Silently different behaviour, which needs the most care:**
    - Flare's own API does not report that the renderer under it changed from Ganesh to Graphite.
      The library does report one case: on a device without Vulkan 1.1, `Skia.gpu.isAvailable` is
      `false` and canvases stay blank. Flare could warn on that flag; whether it does is for the
      minor's implementation.
    - A device that has Vulkan 1.1 may still fail. Upstream #4495, a crash on a PowerVR GPU, was
      open on 2026-12-17; #4488, a blank canvas on two Motorola phones, was closed on 2026-12-01.
      This is the reason the Android floor waits for the device check.
    - Raising an app's minimum Android version removes it from older devices in the store, without
      any error for the developer. The Vulkan 1.1 declaration in the library's manifest does the
      same for devices without Vulkan 1.1, unless the app removes it.
    - ui-fx's capture resolves `null` when it cannot capture, and the effect falls back. An app
      that moves to 3.x without `react-native-webgpu` would see its snapshot effects stop, with no
      error, unless the implementation warns. It has to warn.
- **Migration.**
  1. Remove `@shopify/react-native-skia`, install `react-native-skia` at the announced floor, and
     rebuild the native app. A development build is needed, as it is today. Both packages must not
     stay installed together.
  2. Rename the package in the app's own imports, mocks and `trustedDependencies`.
  3. Replace `captureScreenshot(source, options)` with
     `await captureScreenshotAsync(source, options)`. It takes the same arguments and resolves the
     same `Screenshot | null`.
  4. For ui-fx's `./fx` on native, install `react-native-webgpu`, and from then on upgrade it
     together with `react-native-skia`.
  5. Raise the app's Android and iOS minimums to the announced floors.
  6. Apply upstream's own v3 migration to code that calls Skia directly.

  A consumer who cannot take step 5 stays on v2. Upstream's maintained v2 line is the unscoped
  `react-native-skia@2` (2.15.x), which has the new name and no new platform floor. Flare's
  releases before the minor import `@shopify/react-native-skia`, which stops at 2.14, so with
  Flare that consumer stays on the last release before the minor and on 2.14. No Flare release
  imports the unscoped 2.15.x (see Alternatives).
- **Why now.** The ADR is drafted before the trigger so that the prep (#834, #835) has a fixed
  target, and so that the announcement patch can be written as soon as the trigger fires. Nothing
  ships from it yet.
- **Posting obligation.** This ADR is `breaking`. When it is accepted, the obligation is recorded on
  #349: flare-engine-page (every page that states the Skia peer, a platform floor or the install
  steps) and the owner's grzott-portfolio announcement. The minor's root `CHANGELOG.md` entry
  carries the migration steps above.

## Alternatives considered

- **Accept both names for a deprecation window**, with both as optional peers. The two packages
  cannot be installed side by side, because both ship the same native module, so no app could ever
  have both: this is the strongest reason against it. Also, react and ui-fx import the package by
  name in ten files, so one build can resolve only one of them; supporting both needs a second set
  of entry points or an indirection that every consumer's bundler has to be configured for. The
  API prep (#834, #835) gets the useful part of a window without that. Rejected by the owner's
  decision of 2026-12-10: one minor, straight to v3.
- **Stop at the unscoped 2.15.x first.** `react-native-skia@2` has the new name and the v2
  renderer, with no new platform floor, and upstream still maintains it. #349 raised it on
  2026-11-16. A Flare release on it would take the rename alone and leave the floors for later, at
  the price of two breaking peer changes instead of one. Rejected by the owner's decision of
  2026-12-10: Flare does not stop at an intermediate version. It remains upstream's way out for an
  app that cannot take the new floors.
- **Move now.** No Expo SDK bundles 3.x, the 3.x line was releasing about every 36 hours on
  2026-12-10, and a crash on a budget device (#4495) was open upstream. Rejected on 2026-11-12 and again on
  2026-12-10.
- **Stay on 2.x with no plan.** The `@shopify` name gets no 3.x, so once an Expo SDK bundles 3.x,
  Flare's templates could not follow that SDK. Rejected.
- **Accept API 26 with Vulkan 1.1 on upstream's word.** Rejected by the owner: the floor devices
  are checked first.
- **Drop ui-fx's native capture instead of adding `react-native-webgpu`.** The effects that draw a
  snapshot of the view would be lost on native. Not chosen; the cost of the new peer is an open
  point below.

## Open before acceptance

- **The Android floor check.** Which devices, and where the result is recorded. Open in the Owned
  devices milestone: #454 (device tiers beyond the Pixel 7) and #544 (a low-end Android phone).
- **The cost of `react-native-webgpu` for ui-fx.** Whether a second native module, upgraded in step
  with Skia because the two share one copy of Dawn, is acceptable for the snapshot effects, and
  which floor ui-fx declares for it.
- **The known consumers.** Search Pan Tvardowski, flare-engine-page and Berek for
  `captureScreenshot`, for direct Skia imports, for other libraries that import
  `@shopify/react-native-skia`, and for their Android minimums.

## What would reverse this

- **The floor devices fail the check**: a device Flare intends to support draws blank or crashes on
  3.x. The move waits, or the floor is restated, by amending this ADR.
- **Upstream restores a Ganesh fallback, or publishes 3.x under the `@shopify` name.** The Android
  floor question, or the rename, is reopened.
- **#831 shows no gain on a Flare workload and no Expo SDK bundles 3.x by 0.6.0 planning.** The
  trigger has not fired; the review there decides whether to keep waiting.
- **Upstream gives `makeImageFromView` a replacement that does not need `react-native-webgpu`.**
  The new ui-fx peer is dropped from the minor.
- **#835 finds a site that cannot accept both API shapes on v2**, for example the per-frame
  readback. That site's change moves into the minor and is added to this ADR's impact.

<!-- symbols-ok: b1cde9a0, trustedDependencies, MakeRaster, Image.MakeImageFromEncoded, MakeFromEncoded, makeRasterImage, makeImageFromView, captureView, Surface.MakeOffscreen, RuntimeEffect.Make, Path.MakeFromSVGString, SurfaceView, TextureView -->
<!-- reason: none is a Flare export. b1cde9a0 is the commit the context was checked at;
     trustedDependencies is a package.json field; MakeRaster, Image.MakeImageFromEncoded,
     MakeFromEncoded, makeRasterImage, makeImageFromView, Surface.MakeOffscreen, RuntimeEffect.Make
     and Path.MakeFromSVGString are react-native-skia's; SurfaceView and TextureView are Android
     view classes; captureView is internal to ui-fx. -->
