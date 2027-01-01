# @flare-engine/ui-shop

## 0.5.4

### Patch Changes

- @flare-engine/iap@0.5.4
- @flare-engine/ui@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [e620cf7]
- Updated dependencies [a51addc]
- Updated dependencies [ae98432]
- Updated dependencies [a78a756]
  - @flare-engine/iap@0.5.3
  - @flare-engine/ui@0.5.3

## 0.5.2

### Patch Changes

- 260daea: Four fixes: two to `ShopScreen`, two to `PaywallModal`.

  - **`ShopScreen` listed a product as owned when the player held any one of its entitlements.** With a catalog where a base product grants `full_game` and a bundle grants `full_game` and `bonus_pass`, a player who owned the base product saw the bundle in the owned section with a disabled button, and could not buy it from the screen. A product is now owned when the player holds every entitlement it grants, so a partly owned product stays in the available section. A product that grants nothing is never owned, as before. Catalogs whose products share no entitlement are not affected.
  - **Starting a second purchase in `ShopScreen` re-enabled the first product's button.** The screen remembered one product with a purchase pending. Pressing a second product's button while the first purchase was pending put the first button back to its label, enabled, so it could be pressed again before its purchase had settled. Each button now stays disabled, with the loading label, until its own purchase settles.
  - **`PaywallModal` kept a purchase error after it was closed.** The error label of a failed purchase was still there when the parent set `visible` back to `true`, and when it changed `productId`. The error is now cleared when the modal is hidden and when its `productId` changes. A purchase that fails after the modal was hidden or given another `productId` is still reported through `onError`, but its error is not shown.
  - **`PaywallModal` called `onDismiss` for a modal the parent had already closed.** When a purchase succeeded after the parent had set `visible` to `false` or unmounted the modal, `onDismiss` was called anyway, which matters for an `onDismiss` that is not safe to call for a closed modal, such as one that navigates back. `onDismiss` is now called after a purchase only if the modal is still showing the same product and was not hidden since the purchase started. The product is granted and `onPurchased` is called either way. This also holds for a modal that comes back before the purchase settles: one that is hidden and shown again, or unmounted and mounted again (a parent that changes its `key`, or swaps the tree it is in), is not closed by that purchase and stays open after it succeeds, where it was closed by `onDismiss` before. Close it from `onPurchased`, or when `entitlementStore.onChange` fires.

  <!-- symbols-ok: full_game, bonus_pass -->

- Updated dependencies [72b7b63]
- Updated dependencies [260daea]
- Updated dependencies [1bd9f3f]
  - @flare-engine/iap@0.5.2
  - @flare-engine/ui@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/iap@0.5.1
- @flare-engine/ui@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [1879b05]
- Updated dependencies [2610a31]
- Updated dependencies [3ecc6b8]
- Updated dependencies [7dcc51b]
- Updated dependencies [de48b09]
  - @flare-engine/iap@0.5.0
  - @flare-engine/ui@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
- Updated dependencies [dde3cbc]
  - @flare-engine/ui@0.4.19
  - @flare-engine/iap@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/iap@0.4.18
- @flare-engine/ui@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [01e4564]
  - @flare-engine/ui@0.4.17
  - @flare-engine/iap@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/iap@0.4.16
- @flare-engine/ui@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/iap@0.4.15
- @flare-engine/ui@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/iap@0.4.14
- @flare-engine/ui@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/iap@0.4.13
- @flare-engine/ui@0.4.13

## 0.4.12

### Patch Changes

- @flare-engine/iap@0.4.12
- @flare-engine/ui@0.4.12

## 0.4.11

### Patch Changes

- Updated dependencies [607392b]
- Updated dependencies [72c6e7e]
  - @flare-engine/iap@0.4.11
  - @flare-engine/ui@0.4.11

## 0.4.10

### Patch Changes

- Updated dependencies [f799f69]
- Updated dependencies [0025135]
  - @flare-engine/ui@0.4.10
  - @flare-engine/iap@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/iap@0.4.9
- @flare-engine/ui@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/iap@0.4.8
- @flare-engine/ui@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/iap@0.4.7
- @flare-engine/ui@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/iap@0.4.6
- @flare-engine/ui@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/iap@0.4.5
  - @flare-engine/ui@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/iap@0.4.4
- @flare-engine/ui@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/iap@0.4.3
- @flare-engine/ui@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/iap@0.4.2
- @flare-engine/ui@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/iap@0.4.1
- @flare-engine/ui@0.4.1

## 0.4.0

### Patch Changes

- 98bf004: PF-8: settle the published surface of `iap-revenuecat`, `ui-shop`, `ui`, `leaderboards` and
  `devtools` before the 0.4.0 freeze. Per ADR-0004.

  - `iap-revenuecat`'s structural `RevenueCatEntitlement` type declared a `purchaseDateMillis` field
    the real SDK never sends on an entitlement (verified against `react-native-purchases`' own
    `.d.ts` — it only has `latestPurchaseDateMillis`), so `purchasedAt` on a restored or
    transaction-streamed entitlement was always `Date.now()`, never the real purchase date. The
    adapter now reads `latestPurchaseDateMillis`. Store-transaction `purchasedAt` was already correct
    at runtime (hybrid-common's mappers do emit `purchaseDateMillis` there); the local type now also
    declares the SDK's ISO `purchaseDate` string and falls back to `Date.parse(purchaseDate)` when
    the millis field is absent, folding a malformed date to `undefined` first so it can't leak `NaN`
    past the final `Date.now()` fallback.
  - `ui-shop`'s `PaywallModal` called `entitlementStore.grant(entitlementKey)` instead of
    `grantProduct(productId)`, so a multi-entitlement product (e.g. a season pass) bought through the
    paywall granted only one key — the rest appeared only after the next restore, so the same
    purchase yielded a different entitlement set depending on which `ui-shop` component performed it.
    `PaywallModal` now calls `grantProduct(productId)`, matching `ShopScreen` and
    `RestorePurchasesButton`; the now-redundant `entitlementKey` prop is removed from
    `PaywallModalProps`.
  - `ui`'s `List` treated a `{items.map(...)}` child sitting alongside JSX siblings as a single item
    (a manual `Array.isArray` split only unwraps one level), so mapped children shared one visual
    slot with no gap between them. `List` now flattens `children` with `Children.toArray`, which also
    drops `null`/`undefined`/boolean the same way the old manual filter did.
  - `ui`'s `ShopPanel`/`ShopItem` — a second, unrelated shop-list component with zero consumers
    anywhere in the repo (`ui-shop`'s `ShopScreen` is the catalog/entitlement-aware one actually used)
    — is removed. This was flagged and deliberately left undecided once before
    (`package-findings-2026-07.md`); this row is the decision: keep the IAP-wired `ui-shop` surface,
    drop the lower-tier duplicate.
  - `leaderboards`' `MemoryLeaderboards` was a type alias adding nothing over `LeaderboardsProvider`.
    `createMemoryLeaderboards` now returns `LeaderboardsProvider` directly; the alias and its
    `index.ts` export are gone.
  - `devtools`' `DevtoolsContextValue` exposed `pause()` / `step()` / `resume()` directly, alongside
    the `scrubber` it was built from and the `useTimeScrub()` hook wrapping that same `scrubber` —
    three routes to one set of controls, and the direct context methods had no consumer (`<DevtoolsHUD>`
    and `<DevtoolsPanel>` both already use `useTimeScrub()`). `pause`/`step`/`resume` are removed from
    `DevtoolsContextValue`; `scrubber` and `useTimeScrub()` are unchanged.

- Updated dependencies [98bf004]
  - @flare-engine/ui@0.4.0
  - @flare-engine/iap@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [e7947fe]
- Updated dependencies [e7947fe]
  - @flare-engine/ui@0.3.1
  - @flare-engine/iap@0.3.1

## 0.3.0

### Minor Changes

- 539cd1d: ui-shop: rename `ShopPanel`/`ShopPanelProps` → `ShopScreen`/`ShopScreenProps` to eliminate the name collision with `@flare-engine/ui`'s own `ShopPanel`. No deprecated alias — an alias would re-introduce the collision. Also fixes `PaywallModal` so backdrop tap is a no-op while a purchase is in flight (`onBackdropPress` is set to `undefined` when `purchasing` is true).
- 7b43158: ui + ui-shop: remove the focus auto-select side-effect and refetch the shop on provider change.

  **ui — `FocusManager.register()` no longer focuses.** Registering a node used to auto-focus
  the first enabled registrant, so on a touch-first tree the first `Button` painted a permanent
  focus ring with no input, and it picked mount order over the documented tab order. `register()`
  is now side-effect-free; `focusedId` stays `null` until a driver acts. Initial focus is opt-in:
  a new `FocusManager.focusFirst()` selects the tab-order first node, and `FocusProvider` gains an
  `autoFocus?: boolean` prop that calls it once children register. Both additions are additive.

  **ui-shop — `ShopScreen` refetches when the catalog or IAP provider identity changes.** A
  once-for-life `fetched` ref meant a Noop→concrete provider swap never refetched products. The
  fetch effect is now keyed to `[catalog, provider]` (resetting to the loading state and dropping
  a stale in-flight response via a cancelled flag); `onError` is read through a latest-ref so a
  fresh inline callback identity cannot trigger a refetch.

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- abdb991: README truth pass (ui / integration / tooling tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme` — all 41 packages green) and api-specs links are absolute.

  - Snippets corrected to the real API: `ui` `Button` takes `label` (not children); `react` `<VirtualJoystick onStateChange={…}>` inside a component (the empty-arrow parse error is gone); `devtools` `DevtoolsProvider` requires `snapshot`/`world`/`loop` and `useEntityInspector` exposes `entities` (not `components`); `testing` demonstrates the utility without the unavailable `expect` global; `ui-shop`/`iap`/`achievements` declare their context/store/gate placeholders with the real exported types (`NoopIAPProvider`, `AchievementsStore`, `canAccessContent`).
  - `create-flare-app` (private) had its showcase link pointed at flareengine.dev.

  (Root `README.md`/`CONTRIBUTING.md` also updated — status block to the 0.3.0 lockstep/October public flip, restricted-npm section removed, lockstep versioning story, flarerpg.org disambiguation, stub→shipping honesty for the tier-2 + haptics rows — but those are repo-root docs, not shipped in any tarball.)

### Patch Changes

- Updated dependencies [b8bf766]
- Updated dependencies [b113ca3]
- Updated dependencies [7b43158]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [abdb991]
- Updated dependencies [2736317]
- Updated dependencies [8128b8b]
  - @flare-engine/ui@0.3.0
  - @flare-engine/iap@0.3.0

## 0.2.1

### Patch Changes

- Remove phantom `@flare-engine/*` dependencies that were declared in `package.json` but never imported from source (packaging hygiene; no runtime or API change). A new `check:deps` CI guardrail enforces that declared dependencies match actual imports and that the graph stays strictly downward-only.

- Updated dependencies []:
  - @flare-engine/iap@0.2.1
  - @flare-engine/ui@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
