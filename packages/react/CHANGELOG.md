# @flare-engine/react

## 0.5.4

### Patch Changes

- b5102f2: `VirtualButton` and `VirtualJoystick` follow the finger that took them when a second finger lands on the same control on iOS, on the web, or outside a `GameView`.

  Before, a second finger on a held `VirtualButton` reported a second press, and its lift reported the release while the first finger was still down, so a held fire button stopped firing. Now the button reports one press and one release, both for the finger that pressed it.

  A `VirtualJoystick` stayed at its last vector when its own finger lifted while a second finger rested on it, until that one lifted too. It is now released when its own finger lifts. The finger that stays does not take the control over: it has to land again.

  Under a `GameView` on Android both controls already worked this way.

- 706163d: `GameView` no longer presents each native frame twice. The captured scene image already redraws the canvas on the UI thread, and the loop's own redraw on top made that thread wait for a free buffer. On a Pixel 7 at 90 Hz the median frame interval of a nearly empty scene went from about 20 ms to about 11.5 ms. The web is unchanged.
- Updated dependencies [589be6b]
  - @flare-engine/scene@0.5.4
  - @flare-engine/assets@0.5.4
  - @flare-engine/audio@0.5.4
  - @flare-engine/core@0.5.4
  - @flare-engine/ecs@0.5.4
  - @flare-engine/events@0.5.4
  - @flare-engine/input@0.5.4
  - @flare-engine/math@0.5.4
  - @flare-engine/render@0.5.4

## 0.5.3

### Patch Changes

- d432509: On Android a `VirtualButton`, a `VirtualJoystick` and the canvas of one `GameView` now take touches at the same time, in any order. Before, React Native sent every finger to the view under the first one, so a button did nothing while the stick or the canvas was held. A finger that lands on the stick while the canvas is held now moves the stick and no longer reaches `ctx.input`.

  On Android and iOS `ctx.input` now reports positions on the canvas for a touch that lands on a child of `GameView`. Before, they counted from that child.

- 0e192e0: On the web, `GameView` now releases the WebGL context of its scene capture when the view changes size. Before, each new size left one context behind. A browser keeps a limited number for a page (16 in Chrome) and then takes the oldest away, so resizing a window could blank the game for a moment or break another canvas on the page.

  While the size is changing, as when a window edge is dragged, `GameView` keeps showing the last frame, scaled to the new size, and draws at the new size once it has stayed the same for two frames, or after 10 frames at the latest. Before, it built a new drawing surface on every change.

- Updated dependencies [2acdb11]
- Updated dependencies [376afbb]
- Updated dependencies [a78a756]
  - @flare-engine/events@0.5.3
  - @flare-engine/scene@0.5.3
  - @flare-engine/audio@0.5.3
  - @flare-engine/assets@0.5.3
  - @flare-engine/core@0.5.3
  - @flare-engine/ecs@0.5.3
  - @flare-engine/input@0.5.3
  - @flare-engine/math@0.5.3
  - @flare-engine/render@0.5.3

## 0.5.2

### Patch Changes

- 260daea: Fixes to how `GameView` feeds touches to `ctx.input`, to the two on-screen controls, and to what the web scene capture releases.

  **`GameView` no longer leaves a touch held after a two-finger touch.** It routed a pointer-down only from `onResponderGrant` and a pointer-up only from `onResponderRelease`. On react-native-web the responder system sends those for the first finger down and the last finger up, so a second finger was not reported until it moved, and a finger lifted while another stayed down was not reported at all. After a two-finger touch `input.touches` kept a touch nobody was holding. If the first finger lifted first, `input.pointer.isDown` stayed `true` with no finger on the screen. If the second lifted first, later single taps no longer set `input.pointer.justPressed`, because `InputManager` picks a new primary pointer only once it holds no touch. Downs are now routed from `onResponderStart` and ups from `onResponderEnd`, which every finger gets while the `GameView` holds the responder, and when the responder is released every touch still held is lifted. On react-native-web each finger is now reported going down and coming up, in whatever order they lift.

  **On React Native 0.83, a finger still down stops being reported when another finger lifts.** React Native 0.83.6's renderer code, run on touch events shaped as the native side sends them, releases the responder when any finger lifts, where react-native-web waits for the last. `GameView` then lifts every touch it holds, so no touch stays in `input.touches` and the pointer presses again on the next tap. But a finger that stays on the canvas is no longer in `input.touches`, and `input.pointer.isDown` is `false` while it drags, until another touch starts. A one-finger drag therefore ends when a second finger taps and lifts. Before this release the drag stopped being reported in the same way, and the same order also left a touch in `input.touches` with no finger down, and with it a pointer that stayed pressed or that later taps did not press. Taking the responder back for the finger that stays down is not part of this release. React Native 0.88.1 does not do this: on a Pixel 7, with either finger lifting first, the other stayed in `input.touches`, a drag went on after a second finger tapped, and the next tap pressed the pointer again. React Native 0.83 has not been run on a device.

  Three more cases where a touch stayed down are closed with it:

  - The responder taken away with several touches held, as when an ancestor view takes it. Only the touch named in the terminating event was lifted. Now every held touch is lifted, at its last position.
  - A finger that lands outside the `GameView` while another is held inside it. It is now reported from the moment it lands, like any second finger, where before it was reported once it moved. If it is still down when the last finger inside lifts, it is lifted too, since nothing more arrives for it.
  - On native, a touch on the canvas while a `VirtualJoystick` is held. React Native calls `onResponderGrant` on the view asking for the responder before the stick refuses to give it up, and nothing follows for that finger, so the pointer stayed pressed. Such a touch is now not reported at all.

  The first two cases were run on react-native-web's responder system. The third was seen by running React Native 0.83.6's renderer code, and on a Pixel 7 with React Native 0.88.1 such a touch is not reported.

  **`VirtualButton` and `VirtualJoystick` report a release when they are unmounted while held.** No touch end reaches a view that was removed mid-gesture, so a button removed while pressed left its last reported state at `isPressed: true`. Each control now releases its state and calls the latest `onStateChange` once at unmount, and only if it was held. For the stick this matters on native, where, from reading React Native's code, a responder removed mid-gesture gets no release. On a Pixel 7 a stick removed while held reported `active: false` as it was removed. react-native-web does terminate a removed responder, so there the stick already reported its release, and it still reports it once: a stick's release no longer calls `onStateChange` when the stick is not held.

  **One limit is now in the TSDoc of `VirtualJoystick`.** The stick and the canvas of a parent `GameView` share one responder. While the stick holds the responder, a touch that starts on the canvas is not delivered to `ctx.input`. While a finger is held on the canvas, a touch that starts on the stick does not move it and is delivered to `ctx.input` instead. Both were run on react-native-web. By the same run of React Native 0.83.6's renderer code, the stick also loses the responder when any other finger lifts: it reports `active: false` until its own finger next moves, when it takes the responder back. With React Native 0.88.1 on a Pixel 7 it stayed held. That behaviour is not new in this release.

  **The TSDoc of `VirtualButton` no longer says it works together with `VirtualJoystick` on Android.** React Native on Android sends every finger of a gesture to the view under the first one. On a Pixel 7, a button pressed while the stick or the canvas was held reported nothing, and while the button was held, a finger landing on the stick or the canvas pressed the button again and its lift released it. That behaviour is not new in this release, and this release does not change it.

  **On the web, the scene capture releases its Skia objects in a browser that has no `Symbol.dispose`.** The capture and the post-processing composite released the frame's snapshot, the frame images leaving the ring, the cached surface and the per-pass shaders only through the object's `Symbol.dispose` method, and did nothing when the runtime does not define that symbol. In a run of 600 captures against stand-ins shaped like react-native-skia's web wrappers, with the symbol taken away, none of the 1201 objects made was released. They are now released through the wrapper's plain `dispose()` there, and through `Symbol.dispose` where it exists, never both. No browser was run for this.

  <!-- symbols-ok: onResponderGrant, onResponderRelease, onResponderStart, onResponderEnd, onStateChange, isPressed, justPressed, Symbol.dispose -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- 6be82ea: `GameView` now calls `onReady` once per mounted instance under React StrictMode. In development StrictMode runs a component's mount effect, cleans it up and runs it again, and `GameView` called `onReady` on both runs with the same context, so the systems, entities and loop listeners an app added there were added twice. A `GameView` that is unmounted and mounted again is a new instance with a new context and still gets its own `onReady` call.

  `GameView` also removes its sprite query from the `World` when it unmounts, with `world.removeQuery`. Before, each run of the mount effect left one more query registered on the world, which the world kept updating on every spawn, destroy and component change. Production builds run the mount effect once, so there the only change is that the query is removed at unmount (#1027).

- 5b58d0d: The Skia factory calls now also work with the names and the failure mode of `@shopify/react-native-skia` 3, which renames some factories and throws where version 2 returns `null`. The peer range has not moved, and this is not yet support for version 3: the exported module types still declare the version 2 names, and the two places that call the synchronous `makeNonTextureImage` do not use its asynchronous replacement.

  - A module that has no `Surface.Make` is asked for `Surface.MakeRaster` by `createProceduralAtlas`, `bakeShapeAtlas`, `renderShapesToImage` and the downscale step of `captureView` in `@flare-engine/ui-fx/fx`. One that has no `Image.MakeImageFromEncoded` is asked for `Image.MakeFromEncoded` by `decodeImage`. A module that has the version 2 name is called through it, as before.
  - A factory that throws gets the outcome its `null` already had. `createProceduralAtlas` and `bakeShapeAtlas` throw the error they threw for `null`, with the same message. `renderShapesToImage` returns `null`. `captureView` resolves `null`. `createSceneSurfaceCache` and `createSceneCapture` return `null` for that frame and ask again on the next, and so does the native capture of `GameView`. `createPostFxRuntime` warns once for that effect and skips its pass. The frame renderer draws a water, fog or fire sprite without its shader and skips a zone background.

  Two things change on version 2, both on native, where `Path.MakeFromSVGString` and `RuntimeEffect.Make` throw already while the web returns `null`:

  - A `PathSpec` whose `d` is malformed is skipped, as it is on the web. Before, it threw out of `drawShape`, so one such path failed the whole `bakeShapeAtlas`. Its cell is still in the atlas, and stays transparent.
  - A built-in shader that does not compile is skipped by `createPostFxRuntime` and by the frame renderer, as it is on the web. Before, the error left `compile` or the draw call (#835).

  <!-- symbols-ok: Surface.Make, Surface.MakeRaster, Image.MakeImageFromEncoded, Image.MakeFromEncoded, Path.MakeFromSVGString, RuntimeEffect.Make -->

- Updated dependencies [11723ea]
- Updated dependencies [260daea]
- Updated dependencies [97f1384]
- Updated dependencies [7bcc3ba]
- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [260daea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [1bd9f3f]
- Updated dependencies [5b58d0d]
  - @flare-engine/audio@0.5.2
  - @flare-engine/assets@0.5.2
  - @flare-engine/core@0.5.2
  - @flare-engine/ecs@0.5.2
  - @flare-engine/input@0.5.2
  - @flare-engine/render@0.5.2
  - @flare-engine/scene@0.5.2
  - @flare-engine/math@0.5.2
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- 7f40518: `GameView` on the web draws again after the browser takes only its scene capture's WebGL context, as Chrome does on a page with more than 16 of them. The field used to stay blank while the game ran on (#605).
  - @flare-engine/assets@0.5.1
  - @flare-engine/audio@0.5.1
  - @flare-engine/core@0.5.1
  - @flare-engine/ecs@0.5.1
  - @flare-engine/events@0.5.1
  - @flare-engine/input@0.5.1
  - @flare-engine/math@0.5.1
  - @flare-engine/render@0.5.1
  - @flare-engine/scene@0.5.1

## 0.5.0

### Minor Changes

- c140b37: **Breaking:** the `react-native-reanimated` peer floor rises from `>=4.0.0` to `>=4.1.0` (#375,
  ADR-0012 row 11). Both packages also peer `react-native-worklets >=0.7.0`, and Reanimated's
  compatibility table pairs Reanimated 4.0.x with worklets 0.4.x only, so the old range admitted a
  pairing that upstream does not support. A project with Reanimated 4.0.x installed now gets a
  peer-range warning on install, or an install error under strict peer resolution. No source code
  changes.

  **Migration:** install `react-native-reanimated` 4.1 or newer. Expo SDK 58 pins 4.7.1.

### Patch Changes

- 346de30: **Fixed:** `useOverlayFade` and `useCountUp` with a `durationMs` that is not greater than 0 reach
  their target on the first animation frame and schedule no further frame. Before, a duration of `0`
  or `NaN` left the hook returning `NaN`, and a negative duration never ended: it requested a frame
  forever and the value moved away from the target. A positive duration behaves as before, and so
  does an environment without `requestAnimationFrame`, where both hooks already snapped to the target.

  **Docs:** the `api-specs.md` rows for `<LoadingScreen>` and `useCountUp` now match the source.
  `<LoadingScreen>` has no `message` or `textColor` prop and renders no text; it has a
  `backgroundColor` prop (default `'#000000'`). `useCountUp` animates from the value currently
  displayed, not from the previous `target`. No behaviour change.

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

- Updated dependencies [0f940e0]
- Updated dependencies [50e3e36]
- Updated dependencies [b1cde9a]
- Updated dependencies [529f0e1]
- Updated dependencies [c30751a]
- Updated dependencies [52cbaf5]
- Updated dependencies [35ef71d]
- Updated dependencies [119138a]
- Updated dependencies [03ea65d]
- Updated dependencies [333fdb0]
- Updated dependencies [a676668]
- Updated dependencies [6dd0c9d]
- Updated dependencies [8c4ae4f]
- Updated dependencies [43f951f]
- Updated dependencies [737bb89]
- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
- Updated dependencies [4bc54a5]
- Updated dependencies [e4c2c22]
- Updated dependencies [92789c3]
- Updated dependencies [bb37cad]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [1d64629]
- Updated dependencies [cd21f4b]
- Updated dependencies [bc4e664]
  - @flare-engine/assets@0.5.0
  - @flare-engine/audio@0.5.0
  - @flare-engine/core@0.5.0
  - @flare-engine/ecs@0.5.0
  - @flare-engine/events@0.5.0
  - @flare-engine/input@0.5.0
  - @flare-engine/math@0.5.0
  - @flare-engine/render@0.5.0
  - @flare-engine/scene@0.5.0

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

- 834b4d2: On the web, `<GameView>` now draws again after the on-screen canvas loses its WebGL context (#583).
  Nothing listened for the loss before, so the field stayed black while the loop and the overlay
  children kept running.

  `GameView` finds the on-screen `<canvas>` under its container view and listens for
  `webglcontextlost` (calling `preventDefault()`) and `webglcontextrestored` on it. At the restore, or
  on the first frame after a loss when no restore has arrived by then, it disposes the scene capture,
  so the next frame builds a new offscreen surface, and remounts `<Canvas>` under a new `key`, which
  gives it a new `<canvas>` element and context. The listeners come off the old canvas before that
  remount.

  Only a loss of the on-screen canvas's context is detected. The capture surface's canvas is internal
  to RN-Skia's `MakeOffscreen`, so a loss of that context alone is still not seen. The recovery is
  covered by tests that fire mocked events on a fake canvas; it has not been run against a real
  context loss in a browser.

  Native is unchanged. No exported symbol or signature changes.

- Updated dependencies [7662231]
- Updated dependencies [ab40c8f]
- Updated dependencies [193822a]
- Updated dependencies [f7b0b67]
- Updated dependencies [8e3dd85]
  - @flare-engine/math@0.4.19
  - @flare-engine/audio@0.4.19
  - @flare-engine/render@0.4.19
  - @flare-engine/ecs@0.4.19
  - @flare-engine/scene@0.4.19
  - @flare-engine/assets@0.4.19
  - @flare-engine/core@0.4.19
  - @flare-engine/events@0.4.19
  - @flare-engine/input@0.4.19

## 0.4.18

### Patch Changes

- 1f14230: `GameConfig.opaque` no longer recommends `true` on Android. Docs only: there is no behaviour change, and the default stays `false`.

  **What `opaque: true` costs.** On a 90 Hz Pixel 7 it put the game loop on a SurfaceView whose buffer queue stays full.

  - `requestAnimationFrame` arrived every other vsync: 45 Hz at 90 Hz, and 30 Hz at 60 Hz.
  - Frames reached the screen about 40 ms after they were queued.
  - With the default TextureView, an empty GameView loops at the display rate.

  **What the default costs.** RN-Skia logs a harmless pair on every render, which the JSDoc tells you how to filter out of logcat.

  **What to do.** Keep `opaque: true` only for overlays that a TextureView clips.

  - @flare-engine/assets@0.4.18
  - @flare-engine/audio@0.4.18
  - @flare-engine/core@0.4.18
  - @flare-engine/ecs@0.4.18
  - @flare-engine/events@0.4.18
  - @flare-engine/input@0.4.18
  - @flare-engine/math@0.4.18
  - @flare-engine/render@0.4.18
  - @flare-engine/scene@0.4.18

## 0.4.17

### Patch Changes

- 2c309af: `GameView` now picks up a pixel-ratio change after it mounts.

  The frame loop used the `PixelRatio.get()` value read at mount for the whole life of the view, so a scale change that arrived later left the scene rendered at the old ratio. `GameView` now re-reads `PixelRatio.get()` on every render and whenever React Native's `Dimensions` emits `change`, and the frame loop uses the current value from the next frame on.

  With the new ratio, the frame is recorded at the new physical size, the scene capture is taken at that size (the offscreen surface is reallocated once, when the size changes), and on web the postfx passes are compiled for that size.

  A scale change is only seen when it causes a `GameView` render or a `Dimensions` `change` event.

  <!-- Third-party names: React Native's PixelRatio.get and Dimensions. -->
  <!-- symbols-ok: PixelRatio.get, Dimensions -->

- Updated dependencies [4ccd239]
- Updated dependencies [a78517b]
  - @flare-engine/assets@0.4.17
  - @flare-engine/render@0.4.17
  - @flare-engine/audio@0.4.17
  - @flare-engine/core@0.4.17
  - @flare-engine/ecs@0.4.17
  - @flare-engine/events@0.4.17
  - @flare-engine/input@0.4.17
  - @flare-engine/math@0.4.17
  - @flare-engine/scene@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/assets@0.4.16
- @flare-engine/audio@0.4.16
- @flare-engine/core@0.4.16
- @flare-engine/ecs@0.4.16
- @flare-engine/events@0.4.16
- @flare-engine/input@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/render@0.4.16
- @flare-engine/scene@0.4.16

## 0.4.15

### Patch Changes

- Updated dependencies [12d1b36]
  - @flare-engine/render@0.4.15
  - @flare-engine/assets@0.4.15
  - @flare-engine/audio@0.4.15
  - @flare-engine/core@0.4.15
  - @flare-engine/ecs@0.4.15
  - @flare-engine/events@0.4.15
  - @flare-engine/input@0.4.15
  - @flare-engine/math@0.4.15
  - @flare-engine/scene@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [ea64817]
- Updated dependencies [dc99446]
  - @flare-engine/ecs@0.4.14
  - @flare-engine/assets@0.4.14
  - @flare-engine/audio@0.4.14
  - @flare-engine/core@0.4.14
  - @flare-engine/events@0.4.14
  - @flare-engine/input@0.4.14
  - @flare-engine/math@0.4.14
  - @flare-engine/render@0.4.14
  - @flare-engine/scene@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
- Updated dependencies [28b1b40]
- Updated dependencies [b12959f]
  - @flare-engine/assets@0.4.13
  - @flare-engine/render@0.4.13
  - @flare-engine/audio@0.4.13
  - @flare-engine/core@0.4.13
  - @flare-engine/ecs@0.4.13
  - @flare-engine/events@0.4.13
  - @flare-engine/input@0.4.13
  - @flare-engine/math@0.4.13
  - @flare-engine/scene@0.4.13

## 0.4.12

### Patch Changes

- c0c5f1a: `@flare-engine/math` now exports `argbToFloat4Into(out, argb)`, which unpacks a packed `0xAARRGGBB` colour int into a `Float32Array` as `[r, g, b, a]`, each 0-1, without allocating. Five packages each carried their own copy of the same four lines. They now call this one instead: shapes' `argbTo`, which stays exported and delegates, the frame renderer's `clear`, the web surface's `clear`, `renderShapesToImage`, and `createProceduralAtlas`. Colours come out the same as before. `@flare-engine/shapes`, `@flare-engine/assets` and `@flare-engine/render-web` now depend on `@flare-engine/math`.
- 2a3fe72: `GameView` on native no longer calls `buildPostFxPasses` each frame while no postfx chain is bound;
  it checks `hasPostFxBinding` first, as the web path already did. With a chain bound, the per-frame
  uniform comparison no longer builds a key array for each pass. The pass descriptor list itself is
  still built once per frame while a chain is bound. One visible difference: a runtime bound on native
  with `supported` set but no `buildPass` no longer logs the one-time "buildPass absent" warning,
  matching web.
- 18a00d3: Internal refactor: `useOverlayFade` and `useCountUp` now run through one shared private `requestAnimationFrame` tween instead of two copies of the same code. No behaviour or API change: the fade still eases linearly over 300 ms by default, the count-up still eases out cubically over 600 ms, both still snap to the target when `requestAnimationFrame` is absent, and an interrupted tween still continues from the value on screen.
- 8f3b7c0: `createRenderSystem` keeps its draw order from one frame to the next. It used to rebuild the list
  from `query.entities` and insertion-sort it from that order every frame, so entities whose spawn
  order disagreed with their `z` were re-sorted on every frame. It now follows the query through
  `onEntityAdded` / `onEntityRemoved`, refreshes each `z` in place and sorts the order it already
  holds: a frame in which no `z` changed and nothing joined costs `n - 1` comparisons for `n` sprites.

  The returned function now also has a `dispose()` method that drops those two subscriptions (new
  exported type `RenderSystem`); without it the system stays subscribed for as long as the query
  lives. Its storage stays bounded whether or not the system runs: removed entries are reclaimed on
  add as well as on each frame. The type is still assignable to `() => void`. A disposed system queues
  nothing. `GameView` calls `dispose()` when it unmounts.

  One visible difference: sprites with equal `z` now draw in the order they joined the query, and an
  entity that leaves and rejoins moves behind the others at its `z`. Before, equal `z` followed
  `query.entities` order as read each frame, which changes when another entity is removed. That order
  was never a documented guarantee.

- Updated dependencies [750248a]
- Updated dependencies [7ae22a5]
- Updated dependencies [e30c4fa]
- Updated dependencies [78d7f8e]
- Updated dependencies [d61c2a8]
- Updated dependencies [c4fdd87]
- Updated dependencies [9a25896]
- Updated dependencies [ad28054]
- Updated dependencies [612f23c]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
- Updated dependencies [14ea816]
- Updated dependencies [240fa90]
- Updated dependencies [e49f0fc]
- Updated dependencies [115ad3a]
- Updated dependencies [47dd32f]
- Updated dependencies [8f3b7c0]
- Updated dependencies [43f814f]
- Updated dependencies [2e9cc63]
- Updated dependencies [8cd3c55]
  - @flare-engine/assets@0.4.12
  - @flare-engine/audio@0.4.12
  - @flare-engine/core@0.4.12
  - @flare-engine/ecs@0.4.12
  - @flare-engine/events@0.4.12
  - @flare-engine/input@0.4.12
  - @flare-engine/math@0.4.12
  - @flare-engine/render@0.4.12
  - @flare-engine/scene@0.4.12

## 0.4.11

### Patch Changes

- Updated dependencies [90e0e7c]
- Updated dependencies [5d358de]
- Updated dependencies [4328873]
  - @flare-engine/audio@0.4.11
  - @flare-engine/scene@0.4.11
  - @flare-engine/assets@0.4.11
  - @flare-engine/core@0.4.11
  - @flare-engine/ecs@0.4.11
  - @flare-engine/events@0.4.11
  - @flare-engine/input@0.4.11
  - @flare-engine/math@0.4.11
  - @flare-engine/render@0.4.11

## 0.4.10

### Patch Changes

- 0b7ea24: Exports `SkOffscreenSurfaceLike`, the surface `SkiaModuleLike.Surface.Make` and `MakeOffscreen`
  return, from `@flare-engine/react` and the `@flare-engine/engine` umbrella, so a host typing a fake
  Skia module can name it. It was declared as `SkSurfaceLike` but never exported; the new name avoids
  clashing with `@flare-engine/assets`' different `SkSurfaceLike`. Nothing else changes.
- 30fba17: `GameView` runs a bound postfx chain on web. The chain is compiled at physical pixels (w*pd × h*pd,
  the offscreen surface's size, so every SkSL resolution uniform matches the space the pass is drawn
  in) and composited imperatively inside the scene capture: each pass snapshots the one cached
  offscreen surface, binds that snapshot as its first child (extra sampler children such as the
  color-grading LUT follow positionally), and draws itself back over the same surface as one
  full-surface BlendMode.Src rect; the pass shader, every child shader and the snapshot are released
  the same frame. The filtered result reaches the plain Image node through the existing
  makeNonTextureImage() + retention ring, so no RN-Skia shader node is mounted on web, no second
  surface or WebGL context is created, and RuntimeShaderBuilder / MakeRuntimeShaderWithChildren are
  never called. The one-time "postfx chain skipped" warning is gone. Native is unchanged.
  `FrameRenderer.compilePostFxPasses(runtime, chain, width, height)` returns the runtime's compiled
  passes as built (packed Float32Array uniforms) with the same `runtime ?? bound`, `chain ?? bound`
  resolution and empty-array rules as `buildPostFxPasses`, which now derives its descriptors from it.
- Updated dependencies [756f4c1]
- Updated dependencies [dec518b]
- Updated dependencies [27952f7]
- Updated dependencies [89cc4cc]
- Updated dependencies [be02a9c]
- Updated dependencies [dffe095]
- Updated dependencies [30fba17]
- Updated dependencies [1d79926]
- Updated dependencies [d2339b2]
  - @flare-engine/audio@0.4.10
  - @flare-engine/ecs@0.4.10
  - @flare-engine/input@0.4.10
  - @flare-engine/render@0.4.10
  - @flare-engine/assets@0.4.10
  - @flare-engine/core@0.4.10
  - @flare-engine/events@0.4.10
  - @flare-engine/math@0.4.10
  - @flare-engine/scene@0.4.10

## 0.4.9

### Patch Changes

- Updated dependencies [ccf09e0]
- Updated dependencies [7622c15]
  - @flare-engine/scene@0.4.9
  - @flare-engine/assets@0.4.9
  - @flare-engine/audio@0.4.9
  - @flare-engine/core@0.4.9
  - @flare-engine/ecs@0.4.9
  - @flare-engine/events@0.4.9
  - @flare-engine/input@0.4.9
  - @flare-engine/math@0.4.9
  - @flare-engine/render@0.4.9

## 0.4.8

### Patch Changes

- 971029b: Native `GameView` now binds a postfx pass's image children: a pass whose `children` is non-empty
  (`createColorGradingLut`), and every pass before it, renders as a nested `<Shader>` chain on a
  `<Rect>` with the scene texture and each child bound positionally as `<ImageShader>`s, while later
  child-free passes stay `<RuntimeShader>` image filters — so the color-grading LUT pass grades on
  device instead of being dropped by RN-Skia's single-child `<RuntimeShader>` filter. A chain with no
  children renders the same `<Image>` tree as before.
  - @flare-engine/assets@0.4.8
  - @flare-engine/audio@0.4.8
  - @flare-engine/core@0.4.8
  - @flare-engine/ecs@0.4.8
  - @flare-engine/events@0.4.8
  - @flare-engine/input@0.4.8
  - @flare-engine/math@0.4.8
  - @flare-engine/render@0.4.8
  - @flare-engine/scene@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/assets@0.4.7
- @flare-engine/audio@0.4.7
- @flare-engine/core@0.4.7
- @flare-engine/ecs@0.4.7
- @flare-engine/events@0.4.7
- @flare-engine/input@0.4.7
- @flare-engine/math@0.4.7
- @flare-engine/render@0.4.7
- @flare-engine/scene@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/assets@0.4.6
- @flare-engine/audio@0.4.6
- @flare-engine/core@0.4.6
- @flare-engine/ecs@0.4.6
- @flare-engine/events@0.4.6
- @flare-engine/input@0.4.6
- @flare-engine/math@0.4.6
- @flare-engine/render@0.4.6
- @flare-engine/scene@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/assets@0.4.5
  - @flare-engine/audio@0.4.5
  - @flare-engine/core@0.4.5
  - @flare-engine/ecs@0.4.5
  - @flare-engine/events@0.4.5
  - @flare-engine/input@0.4.5
  - @flare-engine/math@0.4.5
  - @flare-engine/render@0.4.5
  - @flare-engine/scene@0.4.5

## 0.4.4

### Patch Changes

- FREEZE-FIX-4: `<VirtualJoystick>` follows its own finger on device, so the knob no longer jumps on
  Android or leaves its ring when you drag past the edge. Per ADR-0011.

  The component read each touch's `locationX`/`locationY` as if they were measured against the stick.
  Android measures them against whichever view is under the finger at that moment: the default knob
  while the finger is over it, or the game view once the finger passes the ring. It also reports
  another finger's touch on the event when that finger moves. The stick now takes its page origin at
  grant, follows the granting finger by `identifier` in page coordinates, and ignores other fingers.
  The default knob is no longer a touch target, matching the `base` and `thumb` slots. Web behaviour is
  unchanged. No exported name, signature or type changes.

  <!-- symbols-ok: locationX, locationY, identifier -->
  <!-- reason: React Native touch-event fields, named because the fix is which of them the component
       reads; none is a Flare export. -->

  - @flare-engine/assets@0.4.4
  - @flare-engine/audio@0.4.4
  - @flare-engine/core@0.4.4
  - @flare-engine/ecs@0.4.4
  - @flare-engine/events@0.4.4
  - @flare-engine/input@0.4.4
  - @flare-engine/math@0.4.4
  - @flare-engine/render@0.4.4
  - @flare-engine/scene@0.4.4

## 0.4.3

### Patch Changes

- Updated dependencies [aa21b75]
  - @flare-engine/audio@0.4.3
  - @flare-engine/assets@0.4.3
  - @flare-engine/core@0.4.3
  - @flare-engine/ecs@0.4.3
  - @flare-engine/events@0.4.3
  - @flare-engine/input@0.4.3
  - @flare-engine/math@0.4.3
  - @flare-engine/render@0.4.3
  - @flare-engine/scene@0.4.3

## 0.4.2

### Patch Changes

- Updated dependencies [785a3b2]
  - @flare-engine/render@0.4.2
  - @flare-engine/assets@0.4.2
  - @flare-engine/audio@0.4.2
  - @flare-engine/core@0.4.2
  - @flare-engine/ecs@0.4.2
  - @flare-engine/events@0.4.2
  - @flare-engine/input@0.4.2
  - @flare-engine/math@0.4.2
  - @flare-engine/scene@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/assets@0.4.1
- @flare-engine/audio@0.4.1
- @flare-engine/core@0.4.1
- @flare-engine/ecs@0.4.1
- @flare-engine/events@0.4.1
- @flare-engine/input@0.4.1
- @flare-engine/math@0.4.1
- @flare-engine/render@0.4.1
- @flare-engine/scene@0.4.1

## 0.4.0

### Minor Changes

- 7b4f56f: Dispatch the native scene capture through `scheduleOnUI` from `react-native-worklets` instead of
  Reanimated's deprecated, curried `runOnUI`. Per ADR-0002.

  Two things this fixes. `runOnUI` is deprecated in Reanimated 4 and the peer range was open-ended
  (`>=3.19.1`), so a consumer on a future Reanimated 5 would have satisfied the declared range and
  got a silent runtime break on the native render path. And `runOnUI(fn)` is curried, so it allocated
  a wrapper closure on every frame inside `onPreRender` — the one place `AGENTS.md` forbids
  allocation.

  **Breaking:** `@flare-engine/react` now peers `react-native-reanimated >=4.0.0` and
  `react-native-worklets >=0.7.0`, and Reanimated 4 is New-Architecture-only, so old-architecture
  apps are no longer supported. Every `@flare-engine/create` template already ships both packages at
  these versions, so scaffolded apps need no change.

  Dropping old-architecture support costs nothing testable: no `@flare-engine/create` template could ever
  produce such an app, because all three pin Expo 57 / RN 0.86 and `expo prebuild` silently overrides
  an `app.json` opt-out. The earlier `>=3.19.1` floor was chosen to keep those apps viable, but Flare
  was never run on one — so the engine was shipping a promise it could not verify. Both shipped
  READMEs now state the New-Architecture requirement outright.

### Patch Changes

- 6d6668c: PF-7: settle the published surface of `react`, `scene` and `storage` before the 0.4.0 freeze. Per ADR-0004.

  - `GameView`'s `safeArea` prop: the shipped JSDoc and API spec already promised a zero-insets
    fallback when no `<SafeAreaProvider>` ancestor is mounted, but the code called
    `useSafeAreaInsets()` unconditionally, which throws in that exact situation — so the fallback
    never existed and an app trusting the docs got a blank screen and a stack trace. `GameView` now
    reads `useContext(SafeAreaInsetsContext)` directly (still called unconditionally, per the hook
    rules) and falls back to `{ top: 0, right: 0, bottom: 0, left: 0 }` when it is `null` or when
    `safeArea` is supplied explicitly. `useSafeAreaInsets` is no longer called.
  - `SceneFactory` is now `(world: World, camera: Camera2D) => Scene` instead of `() => Scene`.
    `SceneManager` always overwrote `scene.world`/`scene.camera` after calling the factory, so a
    factory that returned a real, pre-populated `World` — the only shape the published `Scene`
    interface's required `world`/`camera` fields allow without a forbidden `null!` — silently lost
    it. The manager now passes the `World`/`Camera2D` it created into the factory instead. A
    zero-argument `() => Scene` factory remains assignable to `SceneFactory`, so existing factories
    that build their own world/camera are unaffected.
  - `DocumentStore.load()` never persists over a document it could not read. Previously, a stored
    version newer than the app's (store rollback, side-loaded APK, staged-rollout revert) or a
    throwing consumer migration fell into the same silent-fallback path as corrupt JSON — returning
    `parse(undefined)` **and writing it back to the adapter**, destroying a well-formed document that
    a newer build could otherwise have read. `load()` now persists the fallback only when the stored
    data was never a valid envelope to begin with (bad JSON, wrong shape); on a migration failure it
    returns the fallback for that call only and leaves the stored bytes untouched, so reinstalling a
    build that can read the document recovers it. `load()` still never throws. Two things this does
    NOT change, on purpose: the caller has no signal that its data survived versus was truly absent
    (a reason channel was considered and deferred — more design than this row holds), and
    `createStorage.loadSlot` still throws in the equivalent case, so the two stores now deliberately
    diverge; see `api-specs.md` for the documented split.

- 9ed4ac6: Two docstring corrections in the published type declarations: `SceneCaptureOptions` now says the
  native UI-thread capture runs through `scheduleOnUI` (it named `runOnUI`, which `GameView` stopped
  using when the worklets floor rose), and the shader-effect `children` field no longer refers to a
  private game's effect set. No behaviour change.
- c5b8c01: XR-1: declare react-native-reanimated peer, own shared-value scene capture
- a630580: XR-1c: build the native scene-capture surface on the UI thread. A surface created on the JS thread belongs to a different GL context than the on-screen canvas, so `<GameView>` rendered a black frame on device while the game loop ran normally. Web keeps its single-threaded capture path.
- 96f6893: Document `GameConfig.opaque` as recommended on Android, with the device measurement behind it: the
  default TextureView path logs RN-Skia's `LegacySurfaceTexture` / `updateAndRelease` pair 22,028
  times per 60s — 90% of all logcat output — where `opaque: true` logs it zero times. Rendering is
  correct either way and native memory is flat across a 6-minute soak on both paths, so this is log
  noise and TextureView overhead rather than a correctness fix.

  <!-- symbols-ok: LegacySurfaceTexture, updateAndRelease -->
  <!-- reason: both are @shopify/react-native-skia internals, not Flare exports. Named because the
       Android guidance is about behaviour originating in that dependency. -->

- Updated dependencies [3573ff6]
- Updated dependencies [4ac7c58]
- Updated dependencies [599cd30]
- Updated dependencies [da81c97]
- Updated dependencies [9868562]
- Updated dependencies [fb5a0c5]
- Updated dependencies [c50c515]
- Updated dependencies [2afc6d9]
- Updated dependencies [6d6668c]
- Updated dependencies [0ef1aec]
  - @flare-engine/input@0.4.0
  - @flare-engine/render@0.4.0
  - @flare-engine/math@0.4.0
  - @flare-engine/ecs@0.4.0
  - @flare-engine/core@0.4.0
  - @flare-engine/scene@0.4.0
  - @flare-engine/assets@0.4.0
  - @flare-engine/audio@0.4.0
  - @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- 9a58db7: Fix simultaneous VirtualJoystick + VirtualButton use (PT-9.1 blocker). GameView routes all concurrent touches to InputManager using real pointer identifiers from `nativeEvent.changedTouches` instead of hardcoded id 0. VirtualJoystick adds `onResponderTerminationRequest={false}` so it retains its vector when a second finger touches the screen. VirtualButton switches from the single-owner responder system to raw `onTouchStart`/`onTouchEnd`/`onTouchCancel` events, which fire regardless of who holds the responder — enabling both controls to operate simultaneously without interference.
- Updated dependencies [1645606]
- Updated dependencies [1645606]
- Updated dependencies [1645606]
  - @flare-engine/ecs@0.3.1
  - @flare-engine/render@0.3.1
  - @flare-engine/scene@0.3.1
  - @flare-engine/assets@0.3.1
  - @flare-engine/audio@0.3.1
  - @flare-engine/core@0.3.1
  - @flare-engine/events@0.3.1
  - @flare-engine/input@0.3.1
  - @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- c2b1429: add `skiaAtlasModule` — a typed adapter exposing the RN-Skia module as the engine's structural `SkiaAtlasModuleLike`, so `createProceduralAtlas` callers no longer need an `as unknown as` cast at the boundary (the single boundary assertion now lives in one tested engine file). Consumed by the shmup + topdown starter templates.
- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- abdb991: README truth pass (ui / integration / tooling tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme` — all 41 packages green) and api-specs links are absolute.

  - Snippets corrected to the real API: `ui` `Button` takes `label` (not children); `react` `<VirtualJoystick onStateChange={…}>` inside a component (the empty-arrow parse error is gone); `devtools` `DevtoolsProvider` requires `snapshot`/`world`/`loop` and `useEntityInspector` exposes `entities` (not `components`); `testing` demonstrates the utility without the unavailable `expect` global; `ui-shop`/`iap`/`achievements` declare their context/store/gate placeholders with the real exported types (`NoopIAPProvider`, `AchievementsStore`, `canAccessContent`).
  - `create-flare-app` (private) had its showcase link pointed at flareengine.dev.

  (Root `README.md`/`CONTRIBUTING.md` also updated — status block to the 0.3.0 lockstep/October public flip, restricted-npm section removed, lockstep versioning story, flarerpg.org disambiguation, stub→shipping honesty for the tier-2 + haptics rows — but those are repo-root docs, not shipped in any tarball.)

- 938ef11: Fix unconditional web postfx warn and stale version literal (WEB-7).

  **Defect 1 — unconditional warn.** `GameView` emitted `"postfx chain skipped"` on every web load
  regardless of whether a postfx binding actually existed. The blank scaffolder template configures no
  chain and still logged the warning on every load.

  **Defect 2 — stale version literal.** The warning hardcoded `"RN-Skia 2.4.18"` while the
  templates ship RN-Skia 2.6.0, so it named a version the consumer does not have.

  **Fix — `hasPostFxBinding()` predicate (`@flare-engine/render`).** `FrameRenderer` gains a new
  method `hasPostFxBinding(): boolean`. It returns `true` only when a runtime is bound, its
  `supported` flag is truthy, its `buildPass` method is present, and a chain is also bound. Crucially,
  it never calls `runtime.buildPass` — `buildPass` is the call that throws `"Not implemented on React
Native Web"` in RN-Skia's `Skia.RuntimeShaderBuilder` and
  `ImageFilter.MakeRuntimeShaderWithChildren`. The predicate is therefore safe to call on web.

  **Fix — gated warn (`@flare-engine/react`).** `GameView`'s web branch now fires the
  `console.warn` only when `bridge.hasPostFxBinding()` is true. A template with no chain loads
  silently.

  **Fix — no version literal.** The warning message no longer contains a version number. It names
  both throwing call sites — `Skia.RuntimeShaderBuilder` and
  `ImageFilter.MakeRuntimeShaderWithChildren` — and the thrown message `"Not implemented on React
Native Web"`. Those are facts the code can stand behind; the version is not.

  **Behaviour change — per-instance warn-once.** The warn-once flag moved from a module-level
  variable to a `useRef` inside `<GameView>`. The observable difference: a page that mounts two
  `<GameView>` instances each with a postfx chain will now see two warnings (one per instance) rather
  than one. This is the intended behaviour: each instance is independently informative.

- a24ea87: Fix web scene capture blank-canvas regression and gate postfx on web.

  **Scene capture (WEB-3 F1).** The single-slot frame-image release introduced at WEB-2 was too
  aggressive: RN-Skia's web `<Canvas>` paints on its own rAF, which fires _after_ the capture, so
  releasing the image on the next capture frees an object the canvas is still painting. Measured at
  2560×1215: hold=1 and hold=2 both produce a blank canvas with a per-frame
  `BindingError: Cannot pass deleted object as a pointer of type Image const*`; hold=3 renders 1378
  frames with zero errors. `createSceneCapture` now uses a FIFO retention ring of depth 3 — the
  measured minimum.

  **PostFx gate (WEB-3 F2).** `Skia.RuntimeShaderBuilder` and
  `ImageFilter.MakeRuntimeShaderWithChildren` both throw `Not implemented on React Native Web` in
  RN-Skia 2.4.18, so any `<GameView>` with a non-empty postfx chain would throw on every frame on
  web. `GameView` now skips `buildPostFxPasses` and `setPasses` entirely when
  `Platform.OS === 'web'`, and emits a one-time `console.warn` naming the reason. Native behaviour is
  byte-for-byte unchanged.

- 8b05108: Move web scene capture from a passive effect into the frame callback.

  **The bug.** `onPreRender` called `setPicture(pic)` → React re-rendered →
  `useEffect` keyed on `[picture]` fired → `capture()` ran → `setImage` →
  React re-rendered again. That setState-in-a-passive-effect cascade trips
  React's `NESTED_PASSIVE_UPDATE_LIMIT` (50) and logs
  `Maximum update depth exceeded` in the browser console on every web page
  load containing a `<GameView>`. It also cost two React renders per frame
  and delayed the captured scene image by one extra hop before it was painted.

  **The fix.** `useWebSceneTexture` is now imperative: it returns a
  `capture(picture, width, height)` callback instead of subscribing to a
  picture prop through a reactive effect. `GameView`'s `onPreRender` handler
  calls `captureWebScene(pic, w * pd, h * pd)` directly — `GameLoop` schedules
  via `requestAnimationFrame`, so this is an ordinary root update that never
  touches the passive-update counter. This halves the React renders per web
  frame and removes one hop of latency between capture and paint.

  Native is unchanged: the `else` branch of the new platform split still calls
  `setPicture(pic)`, and the `usePictureAsTexture` + `useWebSceneTexture` hook
  pair continues to run unconditionally on both platforms so hook order never
  varies.

- 9d4bf5e: Fix `<GameView>` painting nothing on web. RN-Skia's web `MakeOffscreen` builds a fresh
  `OffscreenCanvas` and WebGL context per call and releases neither, and `GameView` pushes a new
  picture every frame — so the per-frame `usePictureAsTexture` allocation crossed Chrome's
  16-live-WebGL-context cap within ~16 frames, the on-screen `<Canvas>` was evicted as the oldest
  context, and the game loop kept running while nothing rendered.

  Scene capture is now platform-branched inside the package. Web captures into a single offscreen
  surface reused across frames — reallocated only when the viewport size changes — and detaches each
  snapshot with `makeNonTextureImage()`. Native keeps RN-Skia's `usePictureAsTexture` unchanged. Both
  hooks run on both platforms, each made inert by a null picture, so hook order never varies. Postfx
  composition is untouched and identical on both platforms.

  `react-native-web` and `canvaskit-wasm` are declared as optional peer dependencies. No new exported
  API.

### Patch Changes

- 3f1986c: GameView no longer churns postfx state every frame. `setPasses` is now gated on a shallow pass signature (length + per-pass `id` + shader ref + child-image refs + uniform values), an empty chain collapses to a shared `EMPTY_PASSES` constant, and the `RuntimeShader` element array, the four responder handlers, and the container style are memoized. Animated effects (hit-flash decay, timed triggers) still propagate because uniform values are part of the signature; a postfx-free or steady chain now triggers zero re-renders from passes after the first frame. No API change.
- e271eb2: render: shader-effect + z-order correctness. water/fog/fire SkSL are now source-free procedural overlays fed real sprite resolution (previously declared an unbound `uniform shader src` child and hardcoded resolution 0 → could not render on a real backend); `SpriteBatch.flush` groups maximal consecutive runs keyed on `(image, effect, alpha, stretch)`, preserving global z-order across interleaved textures; the stretch draw path now applies sprite effects (was alpha-only) with an outline fall-back; `Camera2D` dead-zone follow no longer double-counts the target offset. `GameView` (react) now forwards the real `GameLoop.clock.elapsed` to `beginFrame` so time-driven shaders animate (was hardcoded 0).
- Updated dependencies [6a10aa9]
- Updated dependencies [6d439f7]
- Updated dependencies [d032b4b]
- Updated dependencies [b3f4f08]
- Updated dependencies [47ad74f]
- Updated dependencies [b113ca3]
- Updated dependencies [076651e]
- Updated dependencies [e271eb2]
- Updated dependencies [3ab5f93]
- Updated dependencies [c9325ac]
- Updated dependencies [65358b8]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [68d22b2]
- Updated dependencies [84fd0a3]
- Updated dependencies [2736317]
- Updated dependencies [a920170]
- Updated dependencies [268f246]
- Updated dependencies [a3c2376]
- Updated dependencies [938ef11]
  - @flare-engine/math@0.3.0
  - @flare-engine/events@0.3.0
  - @flare-engine/input@0.3.0
  - @flare-engine/audio@0.3.0
  - @flare-engine/ecs@0.3.0
  - @flare-engine/assets@0.3.0
  - @flare-engine/core@0.3.0
  - @flare-engine/render@0.3.0
  - @flare-engine/scene@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/assets@0.2.1
  - @flare-engine/audio@0.2.1
  - @flare-engine/input@0.2.1
  - @flare-engine/render@0.2.1
  - @flare-engine/scene@0.2.1
  - @flare-engine/core@0.2.1
  - @flare-engine/ecs@0.2.1
  - @flare-engine/events@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Add `useOverlayFade`, `useCountUp`, and `useSignalState` hooks.

- Apply `DropShadowEffect` via a reused `MakeDropShadow` paint.

## 0.1.0

### Minor Changes

- Initial release.
