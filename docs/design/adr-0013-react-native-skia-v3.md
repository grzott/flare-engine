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
- **Upstream's side** (what react-native-skia 3 renames, removes or requires) comes from #349. That
  issue read the published tarballs on 2026-11-12 and again on 2026-12-10. This draft could not
  reach the registry, so none of it was re-read here. Each such claim is marked *(upstream, #349)*
  and has to be read again against the 3.x release that is current when the trigger fires.

### What upstream changed *(upstream, #349)*

- Version 3 is published as the unscoped `react-native-skia`. No `@shopify/react-native-skia` 3.x
  exists, and the repository moved.
- Graphite has been the default backend since 3.0.2, with no Ganesh fallback.
- It requires Android API 26 with Vulkan 1.1, and iOS 15.1.
- On 2026-12-10 the latest release was 3.14.0, after 41 releases in 62 days. Blank screens and
  crashes on budget devices were open upstream as #4488 and #4495.
- Expo SDK 58 and the SDK 59 canary pin `@shopify/react-native-skia` 2.14.0.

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

Whether 3.x keeps that web entry path was not checked.

### API that changes under Flare

| v2 | v3 *(upstream, #349)* | Flare sites at HEAD | Prep |
|---|---|---|---|
| `encodeToBytes` and `encodeToBase64` return a value | They return a promise. `packages/share/src/capture.ts:43` dates this from 3.9.0. | `captureScreenshot` (`packages/share/src/capture.ts:74`) | #834, merged |
| `Skia.Surface.Make` | `MakeRaster` | `packages/assets/src/procedural-atlas.ts:108`, `packages/shapes/src/atlas.ts:236`, `packages/react/src/skia-bridge.ts:177`, `packages/ui-fx/src/fx/native/capture.ts:15` | #835, open |
| `Image.MakeImageFromEncoded` | `MakeFromEncoded` | `packages/assets/src/decode-image.ts:33` | #835, open |
| `makeNonTextureImage` | the async `makeRasterImage` | `packages/react/src/skia-bridge.ts:74-75`, `packages/react/src/scene-texture.ts:214-215` | #835, open |
| A factory returns `null` on failure | It throws | the same sites | #835, open |
| `makeImageFromView` | Removed. Its replacement needs `react-native-webgpu`. | `packages/ui-fx/src/fx/native/capture.ts:4`, `:52` | none |
| The Canvas `opaque` prop | `android.backingView` | `packages/react/src/game-view.tsx:519` | none |

Notes on the rows:

- **`share`.** `captureScreenshotAsync` exists (`capture.ts:94`) and takes an encoder that returns a
  value or a promise. `captureScreenshot` is marked `@deprecated` (`capture.ts:68-73`). Both sit in
  a pending changeset (`.changeset/share-capture-screenshot-async.md`), so no published release
  carries the deprecation yet. In this repo only `share`'s own source, tests and README use the
  sync form.
- **`makeRasterImage` is async, and `scene-texture.ts:214-215` calls its v2 counterpart per frame.**
  #835 has to settle how an awaited readback fits a frame; this ADR does not.
- **ui-fx's capture.** `captureView` already returns a promise and resolves `null` when no capture
  can be taken (`capture.ts:43-56`), so its own signature can stay. Nothing in this repo depends on
  `react-native-webgpu` today.
- **`opaque`.** `GameViewConfig.opaque` (`game-view.tsx:147`) is Flare's own option. Only what
  `GameView` passes to the Canvas changes.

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
- **Android floor.** API 26 with Vulkan 1.1 is not accepted as Flare's floor until the floor devices
  are checked (the Owned devices milestone). Until that check is recorded here, this ADR does not
  authorise the minor, even if the trigger has fired.
- **iOS floor.** 15.1, as upstream requires.
- **Web.** render-web stays on `canvaskit-wasm` (owner decision 9, #349). The templates' web entry
  moves to whatever 3.x ships for the web.

## Consumer impact

- **Who breaks.**
  - Every native app that uses `@flare-engine/react` or `@flare-engine/engine`, where the Skia peer
    is required.
  - An app that uses `@flare-engine/ui-fx`'s `./fx` entry on native.
  - An app that installed `@shopify/react-native-skia` for postfx or shapes. Those two import
    nothing from Skia, so only the declared peer changes for them.
  - Any caller of `captureScreenshot`.
  - A device below the new platform floors.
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
    - Nothing in Flare's API tells a consumer that the renderer under it changed from Ganesh to
      Graphite. A device that meets API 26 but handles Vulkan badly may draw a blank screen or
      crash: upstream #4488 and #4495 reported that *(upstream, #349)*. This is the reason the
      Android floor waits for the device check.
    - Raising an app's minimum Android version removes it from older devices in the store, without
      any error for the developer.
    - ui-fx's capture resolves `null` when it cannot capture, and the effect falls back. An app
      that moves to 3.x without `react-native-webgpu` would see its snapshot effects stop, with no
      error, unless the implementation warns. It has to warn.
- **Migration.**
  1. Remove `@shopify/react-native-skia`, install `react-native-skia` at the announced floor, and
     rebuild the native app. A development build is needed, as it is today.
  2. Rename the package in the app's own imports, mocks and `trustedDependencies`.
  3. Replace `captureScreenshot(source, options)` with
     `await captureScreenshotAsync(source, options)`. It takes the same arguments and resolves the
     same `Screenshot | null`.
  4. For ui-fx's `./fx` on native, install `react-native-webgpu`.
  5. Raise the app's Android and iOS minimums to the announced floors.
  6. Apply upstream's own v3 migration to code that calls Skia directly.

  A consumer who cannot take step 5 stays on the last Flare release before the minor, with 2.x.
- **Why now.** The ADR is drafted before the trigger so that the prep (#834, #835) has a fixed
  target, and so that the announcement patch can be written as soon as the trigger fires. Nothing
  ships from it yet.
- **Posting obligation.** This ADR is `breaking`. When it is accepted, the obligation is recorded on
  #349: flare-engine-page (every page that states the Skia peer, a platform floor or the install
  steps) and the owner's grzott-portfolio announcement. The minor's root `CHANGELOG.md` entry
  carries the migration steps above.

## Alternatives considered

- **Accept both names for a deprecation window**, with both as optional peers. react and ui-fx
  import the package by name in ten files, so one build can resolve only one of them; supporting
  both needs a second set of entry points or an indirection that every consumer's bundler has to be
  configured for. The API prep (#834, #835) gets the useful part of a window without that. Rejected
  by the owner's decision of 2026-12-10: one minor, straight to v3.
- **Move now.** No Expo SDK bundles 3.x, the 3.x line was releasing about every 36 hours on
  2026-12-10, and budget-device failures were open upstream. Rejected on 2026-11-12 and again on
  2026-12-10.
- **Stay on 2.x with no plan.** The `@shopify` name gets no 3.x, so once an Expo SDK bundles 3.x,
  Flare's templates could not follow that SDK. Rejected.
- **Accept API 26 with Vulkan 1.1 on upstream's word.** Rejected by the owner: the floor devices
  are checked first.
- **Drop ui-fx's native capture instead of adding `react-native-webgpu`.** The effects that draw a
  snapshot of the view would be lost on native. Not chosen; the cost of the new peer is an open
  point below.

## Open before acceptance

- **The v3 peer floor.** Which 3.x is the lowest that Flare declares. `share`'s source dates the
  async encoders from 3.9.0, so `>=3.0.0` would span two encoder contracts.
- **The Android floor check.** Which devices, and where the result is recorded. Open in the Owned
  devices milestone: #454 (device tiers beyond the Pixel 7) and #544 (a low-end Android phone).
- **`react-native-webgpu`.** Its floor, its own platform requirements, and whether its cost is
  acceptable for ui-fx. The claim that the replacement needs it comes from the 2026-12-10 audit and
  was not re-read for this draft.
- **The known consumers.** Search Pan Tvardowski, flare-engine-page and Berek for
  `captureScreenshot`, for direct Skia imports and for their Android minimums.
- **The templates' web entry on 3.x**, and whether #836 (the skia-wasm spike, blocked) changes it.
- **Every *(upstream, #349)* claim**, re-read against the 3.x release current at acceptance.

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

<!-- symbols-ok: b1cde9a0, trustedDependencies, MakeRaster, Image.MakeImageFromEncoded, MakeFromEncoded, makeRasterImage, makeImageFromView, captureView -->
<!-- reason: none is a Flare export. b1cde9a0 is the commit the context was checked at;
     trustedDependencies is a package.json field; MakeRaster, Image.MakeImageFromEncoded,
     MakeFromEncoded, makeRasterImage and makeImageFromView are react-native-skia's; captureView is
     internal to ui-fx. -->
