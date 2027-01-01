# @flare-engine/input

## 0.5.4

### Patch Changes

- @flare-engine/events@0.5.4
- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [2acdb11]
  - @flare-engine/events@0.5.3
  - @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 260daea: `InputManager.pollGamepads` now disconnects a pad whose slot is missing from the polled array. It updated only the slots the array had, so when a source returned a shorter array than on the poll before, the pads past its end kept their last state: still `connected`, buttons still pressed, axes at their last values, and no `justReleased`. `createWebGamepadSource` passes on the length `navigator.getGamepads()` returns and returns an empty array when that function is missing, so it can shrink. A pad past the end of the array now reads the same as one reported as `null`: `connected` is `false`, the axes are 0, and a button that was held gets `justReleased` for that poll.

  Each call to `InputManager.pollGamepads` therefore describes every slot, and its TSDoc now says to poll one source per `InputManager` per frame. A loop that polls two sources into one `InputManager` changes behaviour where the first returns a shorter array than the second: the first poll now disconnects the pads past its end and the second reconnects them, so a held button reads `justPressed` on every frame, where before it read it once. That already happened when the first source reported those slots as `null`.

  The TSDoc of `InputManager`, `resetPointerFrame` and `resetButtonFrame` said to reset the per-frame flags before game logic or at the start of the frame. Events arrive between frames, so a reset there clears `justPressed`, `justReleased`, the pointer `delta` and the keyboard and gamepad edges before the logic reads them. They now say to call `update()` once per frame after game logic has read the input, which is where `GameView` and `createHeadlessContext` call it, and the README example shows that order. No behaviour changed.

  <!-- symbols-ok: justReleased, justPressed, navigator.getGamepads -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- 4bc54a5: **Docs:** the JSDoc now states four existing behaviours that the tests already pin. No runtime code
  changes.

  - `SynthSound.seed` (`@flare-engine/audio`): a seed that coerces to int32 `0` (`0` itself, `NaN`,
    `0.5`) renders as seed 1.
  - `SwipeEvent.direction` (`@flare-engine/input`): a swipe with equal horizontal and vertical travel
    (`|dx| === |dy|`) resolves to `up` or `down`.
  - `VirtualJoystickState.direction`: `{0, 0}` inside the dead-zone radius; a touch exactly on a
    non-zero dead-zone radius reads `magnitude` 0 but a unit direction toward the touch.
  - `pointerUp`: sets `justReleased` even when no `pointerDown` preceded it.

- e4c2c22: **Fixed:** `updateGamepadFromSnapshot` clamps each axis to `[-1, 1]` before the dead-zone rescale.
  An axis beyond that range, which a custom `GamepadSource` can report, used to pass through and be
  amplified by the rescale: an axis of 1.5 read 1.5 at `deadZone` 0, about 1.56 at `deadZone` 0.1 and
  about 51 at `deadZone` 1 (which is clamped to 0.99). It now reads 1, and -1.5 reads -1. An infinite
  axis used to read `Infinity` or `-Infinity` and now reads 1 or -1. A `NaN` axis still reads 0, and
  axes already within `[-1, 1]` read as before.

  The clamp also limits a remap `scale` above 1. `InputManager.pollGamepads` applies the `RemapTable`
  first and `updateGamepadFromSnapshot` after it, so a remapped axis is clamped after its `scale` is
  applied: a `scale` above 1 makes the axis reach 1 or -1 sooner and never go past it. With
  `scale: 2` at `deadZone` 0, a raw axis of 0.75 used to read 1.5 and a raw 1 used to read 2; both
  now read 1, and a raw 0.25 still reads 0.5. `applyRemap` and `applyRemapInto` themselves are
  unchanged and do not clamp. To make movement faster, multiply the value that is read instead of
  raising `scale`.

- 92789c3: **Fixed:** a new press no longer adds to `Pointer.delta`. `pointerDown` on a pointer that was not
  down used to add the distance from the pointer's previous position (where the last gesture ended,
  the last hover position, or the origin before any event) to the press point, so the frame of a
  press reported that jump as movement. It now sets `position` and leaves `delta` as it was. A
  `pointerDown` while the pointer is already down, `pointerMove` (hover included) and `pointerUp` add
  their movement as before. `InputManager.pointer` goes through `pointerDown`, so it changes the same
  way.
- bb37cad: **Docs:** the `saveRemap` JSDoc no longer says it throws on an invalid table shape. It never
  validated the table and still does not; no behaviour changes.
- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/events@0.5.0
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/events@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/events@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/events@0.4.17
- @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/events@0.4.16
- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/events@0.4.15
- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/events@0.4.14
- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/events@0.4.13
- @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- 612f23c: New `applyRemapInto(snapshot, table, out)`: the zero-alloc form of `applyRemap`. It writes the remapped snapshot into a caller-owned `out` (resizing its `buttons` / `axes` to the table and reusing their records) and returns it. `applyRemap` is unchanged and still returns a new snapshot each call.

  `InputManager.pollGamepads` now remaps into one snapshot it keeps per remapped pad, sized when `setGamepadRemap` installs or replaces the table, instead of building a new snapshot, `buttons` array, button records and `axes` array for that pad on every poll. For a remapped pad it also looks the remap up once instead of twice. Pads without a remap are unaffected, and snapshots returned by a `GamepadSource` are still never mutated.

  `GestureDetector` no longer copies the two touch points at the start of a pinch (the copies were never read), and `pointerDown` writes the press position into one vector it owns instead of allocating one per press. Emitted gesture events are unchanged.

- Updated dependencies [ad28054]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/events@0.4.12
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/events@0.4.11
- @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- be02a9c: Exports `NavigatorLike`, the navigator shape `createWebGamepadSource` takes, and `WebGamepad`, the
  pad entry its `getGamepads` returns, so a consumer can name them. Nothing else changes.
- dffe095: `InputManager.onPointerMove` now treats a move for an id that was never pressed, while no primary
  touch is active, as a hover: `pointer.position` and `pointer.delta` follow it, `isDown` and
  `justPressed` are left alone, and no pressed `TouchPoint` is recorded. Before, a host feeding mouse
  moves with no button held (a desktop shell, a browser) never moved `pointer`, and each such move
  inserted a phantom touch with `isDown: true`. A move for a tracked, pressed id behaves as before.
  - @flare-engine/events@0.4.10
  - @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/events@0.4.9
- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/events@0.4.8
- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/events@0.4.7
- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/events@0.4.6
- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/events@0.4.5
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/events@0.4.4
- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/events@0.4.3
- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/events@0.4.2
- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/events@0.4.1
- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- 3573ff6: HYG5-PRE: document `GamepadSource.poll()`'s freshness contract.

  `poll()` now documents that it returns fresh objects on every call: an implementation must not
  reuse or mutate a snapshot (or its `buttons`/`axes` arrays) it previously returned, and a caller
  may retain a returned snapshot across frames. This was previously unstated. `createWebGamepadSource`
  already behaved this way — every call allocates a new snapshot, a new buttons array and a new axes
  array per connected pad — so this documents existing behaviour rather than changing it. It matters
  now because `GamepadSource` is a public interface the docstring explicitly invites native adapter
  authors to implement, and the contract binds every adapter written after the October 20 flip.

- 4ac7c58: OSS-B23b: harden URL and input parsing against inherited keys and non-finite values.

  `deep-links` builds its three URL-derived `Params` objects with `Object.create(null)`, so a link that never carried a `constructor` / `toString` key no longer answers those reads with an inherited value.

  `input` corrects out-of-contract configuration instead of propagating it: `updateJoystick` guards a zero distance and a `maxRadius` equal to `deadZone` (both divided by zero and wrote NaN into the reused state, which never recovered), and `applyDeadZone` clamps a dead zone outside `[0, 1)`. Invalid values are clamped and reported once via a `__DEV__`-only warning rather than throwing, since both run in the per-frame input path.

- c50c515: PF-3: settle the published surface of `input` before the 0.4.0 freeze. Per ADR-0004.

  `InputManager.pointer` now tracks only the primary touch — the finger whose `onPointerDown`
  started the current gesture. Previously every touch id was forwarded into `pointer`, so a second
  finger's `down`/`move` teleported `pointer.position` and its `up` set `justReleased` while the
  first finger was still down. A primary's role does not transfer to a remaining finger when it
  lifts: `pointer.isDown` goes false and stays unset until every touch is up and a fresh
  `onPointerDown` arrives. Other touches were, and remain, visible only through `touches`.

  `GestureDetector.pointerUp`'s `elapsedSinceDown` is now optional and, when passed, re-syncs the
  same clock `update(dt, ...)` accumulates rather than racing it; `pointerUp` also now checks
  whether a long press already fired for the in-progress press and skips tap/swipe if so, so one
  press yields exactly one gesture (previously a config with `tapMaxDuration >=
longPressMinDuration` — the package's own custom-config test — emitted `onLongPress` then `onTap`
  for one hold).

  Per-frame edge flags keep two deliberate shapes rather than one. The boolean-field shape now
  converges on `justPressed`/`justReleased` everywhere: `GamepadButtonState.pressedThisFrame`/
  `releasedThisFrame` are renamed to match the names `Pointer` and `VirtualButtonState` already used.
  The keyed-accessor shape is untouched by design — `KeyboardState.wasPressed`/`wasReleased(code)` and
  `wasButtonPressed`/`wasButtonReleased(state, button)` keep their names, since collapsing either onto
  a bare `justPressed`/`justReleased` would drop the argument that makes them keyed. `resetKeyboardFrame`
  is dropped — `InputManager.update()` now calls `keyboard.reset()` directly, matching `KeyboardState`'s
  existing method-based shape.

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0
  - @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/events@0.3.1
- @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

- 2736317: Keyboard input + UI focus driver. `@flare-engine/input` adds `createKeyboard` / `attachKeyboardListeners` (buffered `isDown`/`wasPressed`/`wasReleased` edges, blur clears held keys) + a `KeyBindings` action resolver; keyboard state + binding are platform-neutral (mobile + web) with `keyDown`/`keyUp` injection. `@flare-engine/ui` adds `createFocusKeyboardDriver` — arrows/Tab move focus, Enter/Space activate, via the reactive FocusManager.

### Patch Changes

- d032b4b: physics adds broadphaseSize accessor + fixes the duplicate-broadphase-record leak on re-add (add() now routes to spatial.update when the entity already exists); input accumulates pointer delta across a frame instead of overwriting, matching the per-frame-delta contract.
- Updated dependencies [6a10aa9]
- Updated dependencies [6d439f7]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
  - @flare-engine/math@0.3.0
  - @flare-engine/events@0.3.0

## 0.2.1

### Patch Changes

- Remove phantom `@flare-engine/*` dependencies that were declared in `package.json` but never imported from source (packaging hygiene; no runtime or API change). A new `check:deps` CI guardrail enforces that declared dependencies match actual imports and that the graph stays strictly downward-only.

- Updated dependencies []:
  - @flare-engine/events@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
