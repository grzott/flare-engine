# @flare-engine/ui

## 0.5.4

## 0.5.3

### Patch Changes

- a78a756: Source layout only: nothing a consumer sees changes.

  The union types `SoundSource`, `EmitterShape`, `JustifyContent` and `SpringSpec` are written so that two versions of the code formatter print them the same way. Three of them carry a new line comment, and `SpringSpec` has its two object shapes on separate lines. The types themselves, the built declaration files and the runtime code are the same as before; only the source maps carry the new source text.

## 0.5.2

### Patch Changes

- 260daea: Two fixes: one to `List`, one to the keyboard focus driver.

  - **`List` remounted the children after one that was removed or moved.** It wraps each child in a keyed fragment, and the key was the child's position, so the `key` you gave a child no longer identified it. Removing the first of three keyed children unmounted all three and mounted the last two again: they lost their state, ran their effects again, and a focused `Button` among them lost focus, because it left the focus manager and registered again. Swapping two keyed children remounted both. The wrapper now carries the child's own key, so removing a child unmounts that child only and a reorder moves the others without remounting them. Children without a `key` are still identified by position, as in any React list. So is a child that repeats the `key` of an earlier sibling, such as a separator reused between items: only the first child with a key is identified by it, so a list with repeated keys renders every child once and without a React key warning, as it did before.
  - **Shift+Tab moved focus forward.** `createFocusKeyboardDriver` treats `Tab` as a next key and could not see a held key, so Shift+Tab did what `Tab` does. `FocusKeySource` has a new optional `isDown(code)`. When the source has it and `ShiftLeft` or `ShiftRight` is held as `Tab` is pressed, the driver moves to the previous node. `createKeyboard()` from `@flare-engine/input` has `isDown`, so a driver given one gets this with no change. A source with `wasPressed` only behaves as before. Shift changes `Tab` only, not the arrow keys or any other code in `next`.

  <!-- symbols-ok: ShiftLeft, ShiftRight, Tab -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).

## 0.5.1

## 0.5.0

### Minor Changes

- de48b09: **Breaking:** `createFocusManager`'s `refocusOnUnregister` option now defaults to `false`, and
  `ShapeSpec`'s `glow` no longer takes the `'friendly'` and `'hazard'` strings (#236, ADR-0012 rows
  7-8). Both were announced in 0.4.19.

  - **ui.** When the focused node unregisters, a manager created without the option clears focus to
    `null` and notifies subscribers once. Before, it moved focus to the first node in tab order. The
    next `next()` or `prev()` starts from the first or last node. Nothing fails to compile. A
    `FocusProvider` given no `manager` creates one with the default, so a focused `Button` that
    unmounts under it now leaves no control focused.
  - **shapes.** `glow` is a `GlowSpec` (`{ color, width }`) only, so a spec that passes either string
    fails to compile. Untyped code that still passes one gets no glow ring from `drawShape` and no glow
    reach from `shapeBoundsRadius`, `shapeBoundsBox` or `bakeShapeAtlas`; nothing throws.
    `friendlyGlowArgb`, `hazardGlowArgb`, `applyFriendlyGlow` and `applyHazardGlow` are still
    exported and draw what they drew.

  **Migration:** pass `createFocusManager({ refocusOnUnregister: true })`, and hand that manager to
  `FocusProvider`'s `manager` prop, to keep the old focus behaviour. Replace `glow: 'friendly'` with
  `glow: { color: friendlyGlowArgb(), width: 3 }`: it issues the same draw call with the same paint,
  and the bounds are the same. Replace `glow: 'hazard'` with
  `glow: { color: hazardGlowArgb(), width: 1 }`. That one is not identical: it keeps the colour and
  the 1 px of stroke, but paints one 1 px ring centred 3 px outside the shape's radius where the
  string painted two 0.5 px rings at 1 px and 2 px. The inner edge moves from 0.75 px to 2.5 px
  outside the radius, and the bounds helpers widen by 3.5 instead of 2.25, so a baked atlas cell
  grows. To keep the two rings, call `applyHazardGlow` yourself before drawing the body.

### Patch Changes

- 2610a31: **Fixed:** two `createFocusManager` behaviours.

  - A focused node that unregisters now gets its `onBlur`. `unregister(id)` and the disposer
    `register` returns used to remove the node without calling it. `onBlur` runs once, before
    subscribers are notified; with `refocusOnUnregister: true` it runs before the newly focused node's
    `onFocus`. Unregistering a node that is not focused calls nothing, as before.
  - `next()` and `prev()` keep their place when the focused node is disabled. A focused node
    re-registered with `disabled: true` stays focused but leaves the navigation order, and both calls
    used to move focus to the first enabled node. They now step from the node's place in tab order
    (`tabIndex`, then registration order): `next()` to the first enabled node after it, `prev()` to
    the last enabled node before it, wrapping as they do from an enabled node. With no enabled node
    they clear focus, as before.

- 3ecc6b8: **Docs:** the `LayoutChild.basis` JSDoc said `basis` is ignored when `grow > 0`. It is not:
  `resolveLayout` sizes a child at `basis` plus its `grow` share of the leftover main-axis space, as
  CSS flex-grow does. The JSDoc now says so. `resolveLayout` itself is unchanged.
- 7dcc51b: **Fixed:** the `ref` props of `Button`, `Panel` and `Label` typecheck under React Native's
  generated types, which React Native 0.88 exports by default and earlier versions ship under the
  `react-native-strict-api` condition (#880). There `View` and `Text` are function components, so
  `Ref<View>` and `Ref<Text>` described the component and not the mounted view, and a
  `useRef<ComponentRef<typeof View>>(null)` given to `Button` or `Panel` failed with TS2322.

  - **ui.** `ButtonProps['ref']` and `PanelProps['ref']` are now `Ref<ComponentRef<typeof View>>`,
    and `LabelProps['ref']` is `Ref<ComponentRef<typeof Text>>`. Under the default types, where
    `View` and `Text` are classes, these are the same types as before, so a `RefObject<View | null>`
    or a `(view: View | null) => void` still passes. Only the types changed; the same ref reaches the
    same root element.
  - **react.** No published type changed. `GameView`'s internal container ref is typed the same way,
    so the package's own source typechecks under the generated types.

  Checked against the generated types of React Native 0.83.6, the version the repo installs, where
  both packages' `typecheck` now also runs under that condition. React Native 0.88 itself was not
  installed for this change.

## 0.4.19

### Patch Changes

- 7662231: Announces the 0.5.0 changes that had not been announced yet ([ADR-0012](https://github.com/grzott/flare-engine/blob/main/docs/design/adr-0012-0-5-0-breaking-set.md), rows 5-11). Nothing changes behaviour in this release. The one addition is `createStatsTracker()`.

  - **math:** `springIn`, `springOut` and `springInOut` are `@deprecated` and are removed in 0.5.0. Use `easeInBack`, `easeOutBack` and `easeInOutBack`, which return the same values. (`springInOut` and `easeInOutBack` round differently only where the result is subnormal.)
  - **debug:** new `createStatsTracker()`, which returns a `StatsTrackerHandle`. It has the same members as the `StatsTracker` class (`stats`, `updateFromClock`, `setEntityCount`, `setDrawCalls`, `reset`) and allocates nothing after creation. The `StatsTracker` class is `@deprecated` and is removed in 0.5.0. To migrate, replace `new StatsTracker()` with `createStatsTracker()`, and change any `StatsTracker` type annotation to `StatsTrackerHandle`.
  - **ui:** in 0.5.0, `FocusManagerOptions.refocusOnUnregister` defaults to `false`: when the focused node unregisters, focus clears to `null`. Pass `refocusOnUnregister: true` to keep re-homing to the first node in tab order.
  - **shapes:** the `glow: 'friendly'` and `glow: 'hazard'` strings are deprecated and are removed in 0.5.0. Pass a `GlowSpec` instead.
    - `'friendly'` becomes `{ color: friendlyGlowArgb(), width: 3 }`, which paints the same pixels.
    - `'hazard'` becomes `{ color: hazardGlowArgb(), width: 1 }`. It keeps the colour and the 1 px of stroke, but it is one ring instead of two, and its inner edge sits 2.5 px outside the shape's radius instead of 0.75 px.
    - `applyHazardGlow` stays exported, for drawing the two-ring look yourself.
    - The strings are deprecated in the `glow` JSDoc and the README, not with a `@deprecated` tag: TypeScript cannot attach one to a single member of a string union.
  - **particles:** in 0.5.0, the `color` option of `drawParticles` defaults to `true`. Pass `color: false` to keep drawing without colour.
  - **audio:** in 0.5.0, `AudioContextLike.createBufferSource` returns `AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>`, so the asynchronous `react-native-audio-api` web context type-checks. A context that returns a node at once still satisfies the new type. Code that calls `createBufferSource()` itself has to await the result, or narrow it.
  - **react, engine:** in 0.5.0, the `react-native-reanimated` peer floor rises from `>=4.0.0` to `>=4.1.0`. Reanimated 4.0.x supports only worklets 0.4.x, but both packages already require worklets `>=0.7.0`, and 4.1.x is the first Reanimated line that supports it. Expo SDK 58 pins Reanimated 4.7.1.

  `SceneManager.pop()` keeps destroying the popped scene by default; ADR-0012 declines that flip (#179).

## 0.4.18

## 0.4.17

### Patch Changes

- 01e4564: `Button`, `Panel` and `Label` accept an optional `ref` prop and pass it to their root element.

  `ButtonProps` and `PanelProps` gain `ref?: Ref<View>`; `LabelProps` gains `ref?: Ref<Text>`. `Panel` passes the ref to its root `View`, `Button` to its root `Pressable` (whose instance is a `View`), and `Label` to its root `Text`.

  This is React 19's ref-as-a-prop, which the package's `react` peer range (`>=19.0.0`) already requires; there is no `forwardRef` wrapper. Omitting `ref` renders exactly as before.

  <!-- Third-party names: React's Ref and forwardRef; React Native's View, Text and Pressable. -->
  <!-- symbols-ok: Ref, forwardRef, View, Text, Pressable -->

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

## 0.4.12

## 0.4.11

### Patch Changes

- 72c6e7e: `Button` no longer unregisters and re-registers its focus node when a parent re-render passes a new
  `onPress` identity or changes `disabled` / `tabIndex`, so keyboard focus and tab order survive
  re-renders. `FocusManager.register` of an already-registered id now updates that node in place
  (same tab-order position, focus unchanged), `activate()` skips a disabled focused node, and the
  disposer returned by `register` no longer depends on `this`, so it works destructured.

## 0.4.10

### Patch Changes

- f799f69: Two focus side effects can now be turned off; both defaults are unchanged.

  - `Button` gains `focusOnPress?: boolean` (default `true`). With `false`, a press no longer moves
    focus to the button, so a tap on a touch-first screen leaves no focus ring; `onPress` still fires.
  - `createFocusManager(opts?)` takes `FocusManagerOptions` with `refocusOnUnregister?: boolean`
    (default `true`). With `false`, unregistering the focused node clears focus to `null` instead of
    moving it to the first node in tab order. Subscribers are notified exactly as before, and a later
    `next()` / `prev()` starts from the first / last node. `FocusManagerOptions` is exported from `.`
    and `./focus`.

- 0025135: `@flare-engine/ui/focus` is a new entry point that exports only the focus core —
  `createFocusManager`, `createFocusKeyboardDriver` and their types (`FocusManager`, `FocusNode`,
  `FocusKeyboardDriver`, `FocusKeyboardDriverOptions`, `FocusKeySource`). Its built output imports
  neither `react` nor `react-native`, so a `bun test` or Node harness can drive focus without React
  Native installed. The `.` entry still exports the same names and is unchanged.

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

## 0.3.1

### Patch Changes

- e7947fe: Add `numberOfLines`, `ellipsizeMode`, `adjustsFontSizeToFit`, `minimumFontScale` to `LabelProps` and forward them to the underlying RN `Text`. `ellipsizeMode` is typed via `TextProps['ellipsizeMode']` so it tracks the `react-native >=0.79.0` peer floor automatically. Omitting any prop preserves existing rendered output.
- e7947fe: Widen `style` from `ViewStyle` to `StyleProp<ViewStyle>` (and `TextStyle` to `StyleProp<TextStyle>` on `Label`) across all eight component prop interfaces in `@flare-engine/ui`. Source-compatible for every caller passing a plain object; only code that reads the prop type observes this change (e.g. wrapper components that forward a style array).

## 0.3.0

### Minor Changes

- b8bf766: Reactive focus: `FocusProvider` now publishes `{ manager, focusedId }` as context state so `Button` and other consumers re-render on focus moves (the old provider-only force-render never repainted focus rings). Adds the `useFocusedId` hook and `FocusContextValue` type; `useFocusManager()` is unchanged. `FocusContext`'s value generic widens from `FocusManager | null` to `FocusContextValue | null` (only affects code reading the context directly rather than via `FocusProvider`).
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

- 2736317: Keyboard input + UI focus driver. `@flare-engine/input` adds `createKeyboard` / `attachKeyboardListeners` (buffered `isDown`/`wasPressed`/`wasReleased` edges, blur clears held keys) + a `KeyBindings` action resolver; keyboard state + binding are platform-neutral (mobile + web) with `keyDown`/`keyUp` injection. `@flare-engine/ui` adds `createFocusKeyboardDriver` — arrows/Tab move focus, Enter/Space activate, via the reactive FocusManager.

### Patch Changes

- b113ca3: engine-wide: scrub private-game vocabulary from shipping JSDoc. Doc comments in a11y (`bridge.ts`), assets (`procedural-atlas.ts`), engine (`tier2-wiring.ts`), iap (`catalog.ts`/`entitlements.ts`), shapes (`types.ts`), share (`screenshot-scene.ts`), and ui (`dialogue-panel.tsx`/`main-menu-kit.tsx`/`shop-panel.tsx`) are rewritten project-neutral, so no game name, private repo URL, or internal phase/session numbers reach the published `.d.ts`. Comment-only — no API or behavior change.

## 0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
