# @flare-engine/ui-fx

## 0.5.4

### Patch Changes

- 70d1833: A toast of `./dom` is dismissed on time after an update that removes its focused control.

  The countdown of a toast is paused while focus is inside it. When an update replaced the control that had focus, as an Undo button that shows "Restored" under the same id does, the toast never heard the focus leave. It stayed paused, and on the page, until something dismissed it. The countdown now runs after such an update, unless the pointer is over the toast.

  - @flare-engine/a11y@0.5.4
  - @flare-engine/math@0.5.4
  - @flare-engine/render-web@0.5.4

## 0.5.3

### Patch Changes

- c63898b: `FlareList` of `./dom` takes props for its container and for its rows. `className`, `style` and every `aria-*` and `data-*` prop now go to the container element, so a class alone can lay the rows out, as a CSS grid for one, and the list can carry an `aria-label`. The new `rowProps` goes to the element of each row, the `<li>` or `<div>` around what `render` returns: either one object for every row, or a function of the row's item and key. Its type is the new `FlareListRowProps`, the attributes and handlers of an HTML element and `data-*`. `rowProps` cannot set a row's `enter`, `exit`, `ref` or `key`: the type refuses them and the list drops them. An exiting row is still `aria-hidden`, whatever `rowProps` says.

  In development, `FlareList` now warns in the console when two items have the same key, once per key for each list. Only the first of them gets a row, as before; that is unchanged, and so is production, where nothing is logged.

  `FlareListProps` now extends React's `AriaAttributes`, and every member it gained is optional, so code that compiled against it still does.

  <!-- React's type, named for context; not a Flare export. -->
  <!-- symbols-ok: AriaAttributes -->

  Widens: ui-fx.dom: interface FlareListProps

- a67479d: `FlareModal` of `./dom` takes `lockScroll`, which keeps the page behind the modal from scrolling. A modal `<dialog>` makes the page behind it inert, but the page still scrolls by wheel and keyboard. With `lockScroll` it does not, from when the modal shows until its exit has ended, whether the exit was asked for, the browser closed the dialog itself, or the modal unmounted first.

  The lock is on the root element, `<html>`, and is set from script on `element.style`, which a strict Content-Security-Policy does not block. It sets `overflow-x: hidden` and `overflow-y: hidden`, which keeps the scroll position. Where that takes away a scrollbar that took up space, it also sets `scrollbar-gutter: stable`, so the space stays; in a browser that does not keep that space it sets the width as `padding-right` instead. In Chromium the kept space makes `vw` units smaller while the page is held, so what is sized in `vw` lays out again when the modal opens and when it has closed; the README says how to avoid that. Of several modals with `lockScroll`, the last to go releases the page, and the inline styles the root element had before the first are then put back.

  `lockScroll` defaults to `false`, and without it the modal sets no style on the page, as before. The `FlareModal` of the `.` entry does not take it. Touch scrolling on a phone was not tested.

- 872af1e: `toast()` takes an `assertive` option, and the `FlareToaster` of `./dom` announces its toasts from live regions that are in the document before any toast is.

  `toast(message, { assertive: true })` is for an error, or anything else that should interrupt what a screen reader is reading. `ToastRecord` carries it as an optional `assertive` member. On native the toast's view gets `accessibilityLiveRegion="assertive"` in place of `"polite"`.

  On `./dom`, `FlareToaster` now renders two elements beside its stack from its first render in the browser, whether or not it has a toast: `[data-flare-toast-region="polite"]` with `role="status"` and `[data-flare-toast-region="assertive"]` with `role="alert"`. They are in `document.body`, or in the modal's dialog for a toaster inside a `FlareModal`, fixed, one pixel in size and clipped, and they take no pointer events. The text of a toast's message is written into the assertive one when the toast is `assertive` and into the polite one otherwise, when the toast shows and each time it is updated, and is removed when the toast is dismissed. Before, each toast was its own `role="status"` element and entered the document together with its text.

  What this changes for a page that already has a `FlareToaster` from `./dom`:

  - A toast element no longer has `role="status"`. A selector or a test that finds a toast by that role now finds the polite region, which holds the same text but not the toast's markup.
  - The two region elements are in the document for as long as the toaster is mounted. The stack, `[data-flare-toaster]`, is still there only while a toast is.
  - The region holds the message's text only: the pieces of text in it, joined by spaces. A message with no text, such as an image alone, is not announced.

  The countdown of a toast on `./dom` now also pauses while keyboard focus is inside the toast, as it does while the pointer is over it. It runs on only when neither holds: the pointer leaving does not restart it while focus is still inside, nor does focus leaving while the pointer is still over the toast.

- a78a756: Source layout only: nothing a consumer sees changes.

  The union types `SoundSource`, `EmitterShape`, `JustifyContent` and `SpringSpec` are written so that two versions of the code formatter print them the same way. Three of them carry a new line comment, and `SpringSpec` has its two object shapes on separate lines. The types themselves, the built declaration files and the runtime code are the same as before; only the source maps carry the new source text.

  - @flare-engine/a11y@0.5.3
  - @flare-engine/math@0.5.3
  - @flare-engine/render-web@0.5.3

## 0.5.2

### Patch Changes

- 3b2caa1: Fixes in the preset factories, the timing and fragment maths, and the list and element runtime of `@flare-engine/ui-fx`.

  **Fragment enters**

  - `shatter` and `disintegrate` with `reverse: 'spring-home'` now end with every piece at home. The spring has a period of the run's length, so its step response is at 0.9864 when the run ends, and each piece jumped the last 1.4% of its way on the frame the element took over: 17 px for the farthest piece of the default `shatter` on a 320×200 element. `fragmentPoseInto` now divides the response by its value at `TOTAL`, so the pose is exactly home from `TOTAL` on. The packed `OMEGA0` and `ZETA` are unchanged.

  **Springs**

  - `springSettleTime` was too short for an underdamped spring: it used −ln(ε)/(ζω0), but the envelope of the response is e^(−ζω0·t)/√(1−ζ²). At the returned time a `{ duration: 0.4, bounce: 0.001 }` spring was 7.8e-3 from 1 with the default ε of 1e-3, and `compileTiming` made the difference up in its last sample. It now returns −ln(ε·√(1−ζ²))/(ζω0), and the response stays within ε from then on. Every spring with a `bounce` above 0 therefore lasts a little longer, in `compileTiming`, `presetDuration` and a `sequence` that follows one: 0.628 s becomes 0.659 s for `{ duration: 0.4, bounce: 0.3 }`, and 0.489 s becomes 0.547 s for `bounce: 0.1`. A ζ within 1e-6 of 1, which `springStepAt` solves as critically damped, now settles as a critical spring does.

  **Factories reject more of what the types rule out**

  These reach only untyped JavaScript and presets loaded from JSON. Each used to be accepted by the factory and to fail, or draw wrongly, later.

  - An origin word other than `'center'` and `'press'` is a `RangeError` that names the field, in `iris`, `flip`, `fragment.focus` and `forces[i].origin`. Before, `iris({ origin: 'top-left' })` packed `NaN` uniforms, and a force with such an origin launched no piece, or gave every piece a `NaN` velocity with `falloff: 'inverse-square'`. `flip` and `fragment.focus` read such a word as the centre, and now throw as well.
  - A colour that is not a string is a `RangeError`: `ring.color` of `iris`, `edgeColor` of `dust`, `shadow.color` and `sheen.color` of `emerge`. Before, packing the uniforms threw a `TypeError`, for `emerge` with `variant: 'shader'`. An `emerge` with `variant: 'live'` and a sheen without a colour was accepted, and now throws too.
  - An `easing` that is not an easing name, or not a `{ cubicBezier }` with x1 and x2 in 0..1 and finite y1 and y2, is a `RangeError` from the factory, as an invalid `spring` already was. Before, it was thrown by `compileTiming` when the effect started. A `null` easing is still read as none given.
  - `compileTiming` throws a `RangeError` for an easing that is neither a string nor an object with a `cubicBezier` array, where it threw a `TypeError`.

  A preset written by hand does not pass a factory, so the readers are more forgiving too: `resolveOriginInto` resolves any other word to the centre, and `packDustUniformsInto`, `packIrisUniformsInto` and `packEmergeUniformsInto` pack a colour that is not a string as white, as they do a string that is not hex.

  **Lists**

  - A row whose key leaves the data while the list does not have it mounted is released in that commit. Its exit could only start once its row was mounted, so a row deleted outside the render window of a `FlareFlatList`, a `FlareFlashList` or a `FlareLegendList` stayed in the data given to the list. That holds for a row the list never mounted, one it unmounted before the key left, and one whose FlashList cell went to another row. A row that is mounted when its key leaves plays its exit and is released as before.
  - `stagger` no longer counts the rows of a render that React discarded. A transition that suspended left its rows in the count, once for every time React tried it again, and the rows of the next commit entered late by one `stagger` for each.

  **Elements**

  - An element with `holdSpace` whose key comes back after the handoff of a timeline exit, such as `sequence(fade({ opacity: 0.3 }), disintegrate())`, is run back to rest when the overlay ends. It was shown again on the last pose of the timeline's live part, and stayed there.

  The TSDoc of `maxFragments` and `fragment.count` now states two floors that were always there: `'radial-glass'` can give 8 pieces for any budget or count below 8, and `'triangles'` gives 2 for a budget of 1.

  <!-- symbols-ok: cubicBezier -->

- 3b2caa1: Four fixes to the React Native entry of `@flare-engine/ui-fx` and to the native `FlareFxHost`, and one limit now written down.

  **On native, the press point is in the element's own pixels when the touch lands on a child.** The wrappers (`FlareView`, `FlareText`, `FlareImage`, `FlarePressable`, `FlareButton`, and a host made with `createFlareComponent`) took the press point from the touch's `locationX` and `locationY`. React Native measures those from the view the touch landed on, so a touch on a child gave a point counted from that child's corner. With a `FlareView` around other components, an `iris`, a `shatter` or a `flip` with an origin of `'press'` then started from the wrong place. For a touch on a child, the point is now moved by where `getBoundingClientRect()` puts that child, the event's `target`, inside the element. A touch on the element's own view is read as before, from `locationX` and `locationY` alone. The two boxes are the views as they are drawn, so for a touch on a child the point is off by as much as a preset has scaled the element at the moment it is touched. When either box cannot be read (a `ref` or a `target` that has no `getBoundingClientRect()`, or a box of no size), the point is `locationX` and `locationY`, as before. This comes from reading React Native's source (0.83.6: `TouchesHelper.kt`, `TouchTargetHelper.kt` and `DOM.cpp`) and is covered by unit tests against a mocked React Native. On a Pixel 7 with React Native 0.88.1, a `flip` about `'press'` turned about the touched point for a touch on the element's own view and on a child, on a `Switch`, inside a scrolled `ScrollView` and inside a `Modal`, and a `shatter` of a `FlareButton` broke around the touched point on its child.

  **On react-native-web, a host that is not a pressable reads its press from the pointer.** `FlareView`, `FlareText`, `FlareImage` and a `createFlareComponent` host bound the press to `onTouchStart`, `onTouchEnd` and `onTouchCancel`. A mouse sends no touch events, so with a mouse the `press` pose never played and an origin of `'press'` was always the centre. A finger sent them, but react-native-web passes a touch on as the DOM event, which has no `locationX` or `locationY`: the press point was `{ x: undefined, y: undefined }`, which a `flip` about `'press'` turned into a `transformOrigin` of `undefinedpx undefinedpx` and which a snapshot effect was given as its origin. These hosts now read the press from `onPointerDown`, `onPointerUp`, `onPointerCancel` and `onPointerLeave`, and the point is the pointer's `clientX` and `clientY`, less where `getBoundingClientRect()` puts the node. The caller's own handlers for those four events are still called. A touch that no pointer event came before is still read from `onTouchStart`, `onTouchEnd` and `onTouchCancel`, and its point is now the touch's `clientX` and `clientY`, less where `getBoundingClientRect()` puts the node. So a custom component given to `createFlareComponent` that passes on the touch handlers and not the pointer handlers keeps its press from a finger, with a press point it did not have before; to be pressed by a mouse it has to pass the pointer handlers on to its host view too. `FlarePressable` and `FlareButton` are unchanged: they read the press from `onPressIn`.

  On both platforms a press whose coordinates are not finite numbers now has no press point, and an origin of `'press'` is then the centre.

  **A snapshot run that the native `FlareFxHost` has ended no longer starts when its capture arrives.** When the host's layout effects were cleaned up and run again while a run was still capturing, as when an `<Activity>` around the host is hidden and shown, the run was ended with `onEnd(false)`. Its capture, arriving once the host was alive again, still mounted the effect's layer for that run, or called `onFallback` after the end. Such a capture is now dropped, and a run that was waiting a frame to ask again for a capture that failed stops asking.

  **On native, an element whose key comes back while its `holdSpace` exit still plays takes no touches until it is shown.** It was invisible under the overlay, but `pointerEvents` and the accessibility props were already back to normal, so a tap on the empty space could reach its `onPress`. It now stays inert until the overlay ends.

  **On native, `brightness` darkens only in a play that has a live `emerge` in it.** The `brightness` of `press()`, and of the pose of a `defineLivePreset` preset played without a live `emerge`, is not drawn there, while the web driver, which react-native-web and React DOM play through, applies both. No behaviour changed: the TSDoc of `createFlareComponent` now says so.

  <!-- symbols-ok: onPress, pointerEvents, locationX, locationY, target, clientX, clientY, getBoundingClientRect, onTouchStart, onTouchEnd, onTouchCancel, onPointerDown, onPointerUp, onPointerCancel, onPointerLeave, onPressIn, onEnd, onFallback, transformOrigin, Activity, TouchesHelper.kt, TouchTargetHelper.kt, DOM.cpp -->

- 3b2caa1: Five fixes on the web: four to snapshot effects, one to the tooltip.

  - **A capture by `modernScreenshotRasterizer()` drew the element larger than it is.** The rasterizer asks `modern-screenshot` for an image of the element's size plus `CAPTURE_PADDING` on every side, and the library gives that size to its copy of the element too, not only to the image. The copy was laid out 48 px wider and taller and cut off by the edge of the image: the background ran 24 px past the element's right and bottom edges, and the right and bottom border, rounded corners and shadow were missing. A snapshot effect began from that image, so the element seemed to grow as the effect started: in Chromium a 200 by 80 button with a `dust` exit was drawn 224 by 104 at handoff. The rasterizer now gives the copy the element's own measured width and height, fractions kept, so the image shows the element at its size with the padding, and a `box-shadow`, around it. The same button is drawn 200 by 80. A rasterizer of your own was not affected.
  - **A capture by `modernScreenshotRasterizer()` of an inline element had no padding above it.** An element whose `display` is `inline`, as a `FlareSpan` is unless it is styled, takes no top margin, which is what makes the padding. Its copy stood at the top of the image, so a snapshot effect began above the element: in Chromium, Firefox and WebKit a `span` with a 4 px border was drawn 28 px too high, with its top border cut off. Such an element is now drawn as an `inline-block` of its measured size, with a line as tall as its text, which on one line is how it shows. An inline element that wraps over lines is drawn as a single box with its text wrapped anew, and one that holds something taller than its text is drawn with its content lower in the box than it shows. Neither was drawn as it shows before.
  - **Snapshot effects were drawn shifted on a page with a scrollbar that takes room.** The canvas of `FlareFxHost` kept its backing store at the window's `innerWidth` by `innerHeight`, which count a scrollbar, while the canvas itself is laid out beside it. The browser squeezed the wider image into the narrower box, so an effect was drawn left of its element, by more the further right the element is: in Chromium, at 1280 px wide with a 15 px scrollbar, an element at x 900 was drawn from x 890. The backing store now follows the canvas's own box, and falls back to the window's size while the canvas is not laid out. Pages without such a scrollbar, as on phones and with overlay scrollbars, were not affected.
  - **A `shatter` or `disintegrate` whose pattern is not `'grid'` or `'cells'` leaked the pixels of the surface its pieces are cut on, on every play on the web.** That is `shatter()` with its default pattern, and not `disintegrate()` with its own, `'cells'`: the pieces of the two rectangular patterns are cut from the capture itself. For the other patterns an atlas is drawn on a CanvasKit `MakeSurface` surface, which was freed with `delete()`. That does not free the pixel buffer `MakeSurface` allocates, 4 bytes per pixel of the atlas, so each play of the effect left one behind on the WASM heap for the life of the page. The surface is now freed with its `dispose()`, which frees the buffer too, or with `delete()` on a CanvasKit that has no `dispose()`.
  - **The bubble of `FlareTooltip` in `./dom` could end under a vertical scrollbar.** It was kept inside `innerWidth`, so a bubble that had to slide away from the right edge of a page with a vertical scrollbar that takes room stopped 8 px from the edge of the window and not of what shows: at 1280 px wide with a 15 px scrollbar, 7 px of it lay under the scrollbar. It is now kept inside the width that is left beside that scrollbar. The height is still `innerHeight`, so a bubble that slides away from the bottom edge can still end under a horizontal scrollbar.

  <!-- symbols-ok: MakeSurface, innerWidth, innerHeight -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- 5b58d0d: The Skia factory calls now also work with the names and the failure mode of `@shopify/react-native-skia` 3, which renames some factories and throws where version 2 returns `null`. The peer range has not moved, and this is not yet support for version 3: the exported module types still declare the version 2 names, and the two places that call the synchronous `makeNonTextureImage` do not use its asynchronous replacement.

  - A module that has no `Surface.Make` is asked for `Surface.MakeRaster` by `createProceduralAtlas`, `bakeShapeAtlas`, `renderShapesToImage` and the downscale step of `captureView` in `@flare-engine/ui-fx/fx`. One that has no `Image.MakeImageFromEncoded` is asked for `Image.MakeFromEncoded` by `decodeImage`. A module that has the version 2 name is called through it, as before.
  - A factory that throws gets the outcome its `null` already had. `createProceduralAtlas` and `bakeShapeAtlas` throw the error they threw for `null`, with the same message. `renderShapesToImage` returns `null`. `captureView` resolves `null`. `createSceneSurfaceCache` and `createSceneCapture` return `null` for that frame and ask again on the next, and so does the native capture of `GameView`. `createPostFxRuntime` warns once for that effect and skips its pass. The frame renderer draws a water, fog or fire sprite without its shader and skips a zone background.

  Two things change on version 2, both on native, where `Path.MakeFromSVGString` and `RuntimeEffect.Make` throw already while the web returns `null`:

  - A `PathSpec` whose `d` is malformed is skipped, as it is on the web. Before, it threw out of `drawShape`, so one such path failed the whole `bakeShapeAtlas`. Its cell is still in the atlas, and stays transparent.
  - A built-in shader that does not compile is skipped by `createPostFxRuntime` and by the frame renderer, as it is on the web. Before, the error left `compile` or the draw call (#835).

  <!-- symbols-ok: Surface.Make, Surface.MakeRaster, Image.MakeImageFromEncoded, Image.MakeFromEncoded, Path.MakeFromSVGString, RuntimeEffect.Make -->

- 7e77720: `./dom` no longer puts a `style` attribute of its own in the markup a server sends, where a Content-Security-Policy without `'unsafe-inline'` blocks it and hydration does not set it again. The anchor of a `FlareTooltip` now gets its style from script in the render after the page has hydrated. One thing looks different: the anchor of a server-rendered tooltip is `inline` until the page has hydrated, where before it was `inline-block` from the first byte. The new export `@flare-engine/ui-fx/dom.css` holds that rule, under the new `data-flare-tooltip-anchor` attribute of the anchor, for a page that wants it from the first paint; it is optional. A component that mounts in the browser is styled from its first render, as before.

  On the web, `captureView` from `./fx` now resolves `null` for a capture with no visible pixel, so the snapshot preset plays its live fallback. Before, the overlay took the element over with the blank capture and the element vanished with neither its effect nor its fallback, as it did under a policy whose `img-src` has no `data:`. A capture is read once to tell, and a development warning names the cause.

  The README has a new section with the policy each web entry runs under, and the end-to-end run serves its React DOM pages under those two policies (#1014).

- 89e5c78: `FlareModal` from `./dom` takes `aria-label`, `aria-labelledby` and `aria-describedby`, which it sets on its `<dialog>`, and `className`, which it sets on the element around its children. With the new `dismissOnBackdrop` a click on the backdrop closes the modal as Escape does: the exit plays, then `onClose` is called. `./dom` now exports a `FlareModalProps` of its own with these five optional props; the `FlareModalProps` and the `FlareModal` of `.` are unchanged (#1007).
- b7ee461: A `FlareModal` from `./dom` that is visible when a server renders it no longer covers the page before it hydrates. Its `<dialog>` was served closed but with its inline layout styles, whose `display: flex` overrode the browser's `display: none` for a closed dialog: a transparent box filled the viewport and took every click until hydration. The `<dialog>` now gets its `style` only once it has been shown with `showModal()`, so it is served with none (#1012).
- d545a07: On native, the live driver now passes `reduceMotion: ReduceMotion.Never` to each of its three `withTiming` calls: the one that plays a live preset, the one that runs it back on `reverse`, and the one that moves the `press` pose. Before, the calls gave no `reduceMotion`, and Reanimated's default follows the system setting: with reduce motion on, it ends a timing at once instead of running it.

  `ui-fx` decides itself what plays under reduced motion, before the driver is called: the live fallback in place of a snapshot effect, or the full effect for an element with `reduceMotion: 'never'`. With this change Reanimated no longer makes a second decision on top of that one, so what `ui-fx` chose is what the timing runs.

  This comes from reading Reanimated's source (4.2.1, `src/animation/util.ts`), and unit tests check the option on all three calls. It was checked on a Pixel 7 with animations removed: the fallback plays, and `reduceMotion: 'never'` plays the full effect. The web driver did not have the problem and is unchanged (#1026).

- 3c38468: On native, an `enter` on the first screen now respects reduce motion. The OS answers whether it is on only after that screen has mounted, and until then `FlareProvider` took it as off. It now starts from the setting that Reanimated reads when the app starts, and follows the OS from its first answer on, as before.

  A native element without a `FlareProvider` now respects the setting too, as it was when the app started. Before, it never reduced motion by itself.

  In both cases Reanimated used to jump the animation to its end. That stopped with #1026, which leaves the choice to `ui-fx`. Checked on a Pixel 7 with animations removed. The `./dom` entry is unchanged (#1057).

- d0e3868: On the web, the FX canvas is now cleared when the last snapshot run of a host ends with a frame of its own still drawn. Before, cancelling a snapshot `enter` after its handoff, as an element does when it unmounts part-way through its enter, stopped the frame loop and left the last frame of the effect on the overlay until another snapshot effect ran on that host. The same held for a run that failed while drawing its last frame, and for an enter cancelled from the `onEnd` of a run that ended in the same frame.

  The canvas is cleared and flushed once, when the run ends. Nothing is cleared while another run still draws, since its next frame clears the canvas anyway, nor when the canvas holds nothing a run drew. A lost WebGL context is cleared when it comes back, as before, and a disposed host is not drawn to (#1024).

- 4a31dc8: On the web, the canvas of `FlareFxHost` now has a `z-index`, 2147483646, so a snapshot effect draws above page content that has a `z-index` of its own. Before, the canvas had none, and an element such as a header with `position: relative; z-index: 5` and a background covered the effect of anything inside it. The value is one below the toaster's stack and the tooltip's bubble of `./dom`, which keep 2147483647.

  `FlareFxHost` on the web takes a new optional `zIndex` prop that replaces the default, at mount and when it changes, and the host a `FlareModal` mounts under it gets the same value. The canvas also carries the attribute `data-flare-fx`, to select it by. The React Native host is unchanged and takes no `zIndex`.

  A page that relied on its own positive `z-index` drawing over the effects now has to give the host a lower `zIndex` (#1016).

- 46ac545: On the web, an element that has come to rest no longer keeps the animations that brought it there. A live preset and the `press` pose are Web Animations on the element, and each used to stay on it, held at its end, after an enter or a press that was let go. Such an element kept a `transform` that moved nothing and an `opacity` of 1 over its own, so it stayed the containing block of its `position: fixed` descendants and a stacking context for as long as it was mounted.

  Now the animations are cancelled when they run out with the element at rest: after an enter, after an exit that ran back to its start because the element came back, and after a press that was let go. The shadow of a live `emerge` goes with them. This holds for `./dom` and for the `.` entry on react-native-web. An exit, a `play()` that ends away from rest, an effect that follows `progress`, an interrupted effect and a held press keep their last pose, as before.

  One thing looks different: an element with an `opacity` of its own below 1 shows it again once its enter has ended, where before the enter left it at 1.

  The README says what an element is while it animates on the web, under "What an element is while it animates on the web". The end-to-end run has a new React DOM page, `?case=rest`, for an entered and a pressed `FlareDiv` around a fixed child (#1015).

- Updated dependencies [260daea]
- Updated dependencies [1bd9f3f]
- Updated dependencies [648e3be]
  - @flare-engine/render-web@0.5.2
  - @flare-engine/a11y@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies [ef37876]
  - @flare-engine/render-web@0.5.1
  - @flare-engine/a11y@0.5.1
  - @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- 106cf1e: **Added:** `@flare-engine/ui-fx` is now published, as a **Beta** package (#417). It animates an app's
  own React Native, react-native-web and React DOM components.

  - **Live presets.** `fade`, `slide`, `press`, `flip` and `emerge` animate an element's own style on
    enter, exit and press. They also drive keyed lists, a modal, a toaster and a tooltip.
  - **Snapshot effects.** `shatter`, `disintegrate`, `dust`, `iris`, shader `emerge` and a custom
    `shaderEffect` play on an overlay, drawn with React Native Skia or CanvasKit. Where one cannot
    play, the element plays a live fallback.
  - **Entries.** `.` for React Native and react-native-web, `./dom` for React DOM, `./core` for the
    presets, `./fx` for the snapshot-effect host, and `./flash-list` and `./legend-list` for those lists.
  - **Server rendering.** `./dom` renders on a server and hydrates, in the Next.js app router and in
    Astro islands. Content the server rendered plays no `enter` when it hydrates.
  - **Peers.** Only `react` is required. The native floors are higher than in the rest of the engine:
    `react-native` 0.86, `react-native-reanimated` 4.7, `react-native-worklets` 0.13 and
    `@shopify/react-native-skia` 2.14.
  - **Not verified yet.** iOS and Safari. What was run, and where, is in the package README.

- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [60516c6]
  - @flare-engine/math@0.5.0
  - @flare-engine/render-web@0.5.0
  - @flare-engine/a11y@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/a11y@0.4.19
  - @flare-engine/render-web@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/a11y@0.4.18
- @flare-engine/math@0.4.18
- @flare-engine/render-web@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [a9564a9]
- Updated dependencies [95e5338]
  - @flare-engine/render-web@0.4.17
  - @flare-engine/a11y@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/a11y@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/render-web@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/a11y@0.4.15
- @flare-engine/math@0.4.15
- @flare-engine/render-web@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [2becbe8]
  - @flare-engine/render-web@0.4.14
  - @flare-engine/a11y@0.4.14
  - @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
- Updated dependencies [b12959f]
  - @flare-engine/render-web@0.4.13
  - @flare-engine/a11y@0.4.13
  - @flare-engine/math@0.4.13
