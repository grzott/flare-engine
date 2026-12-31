# @flare-engine/ui-fx

Animated wrappers for React Native, react-native-web and React DOM components: enter, exit and press
presets on your own components, lists, modals, toasts and tooltips, plus snapshot effects (shatter,
disintegrate, dust, iris, shader emerge, your own SkSL) drawn on a Skia or CanvasKit overlay.

**Status: Beta.** The first published version is 0.5.0. The package is tested, has no production
consumer yet, and may change in any minor release
([stability tiers](https://github.com/grzott/flare-engine/blob/main/docs/plans/versioning-and-announcements.md#stability-tiers)).
Design: [docs/plans/ui-fx-2026-11.md](https://github.com/grzott/flare-engine/blob/main/docs/plans/ui-fx-2026-11.md).

The full API, with every export of every entry, is the
[`@flare-engine/ui-fx` section of the API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineui-fx).
This README is the way in: entry points, three quickstarts, and what was observed where.

## Entry points

- **`.`** — React Native and react-native-web. `FlareProvider`, the wrappers (`FlareView`,
  `FlareText`, `FlareImage`, `FlarePressable`, `FlareButton`), `createFlareComponent`, `useFlareFx`,
  `FlareFlatList`, `FlareItem`, `FlarePresence` and `usePresence`, `FlareModal`, `FlareToaster` and
  `toast`, `FlareTooltip`. Never imports Skia.
- **`./dom`** — plain React DOM. `FlareProvider`, the wrappers (`FlareDiv`, `FlareSpan`,
  `FlareButton`, `FlareImg`, `FlareLi`), `createFlareComponent`, `useFlareFx`, `FlareList`,
  `FlarePresence` and `usePresence`, `FlareModal`, `FlareToaster` and `toast`, `FlareTooltip`.
  Never imports `react-native`, Reanimated, Skia or CanvasKit.
- **`./dom.css`** — an optional style sheet for `./dom` on a server-rendered page. See
  [Content-Security-Policy](#content-security-policy).
- **`./core`** — the headless part: the preset factories (`fade`, `slide`, `press`, `emerge`,
  `flip`, `shatter`, `disintegrate`, `dust`, `iris`), `defineLivePreset`, `shaderEffect`, the
  timeline combinators (`sequence`, `parallel`, `stagger`, `delay`), `createPresetRegistry`, and
  the maths under them. Imports `@flare-engine/math` only, and no React.
- **`./fx`** — the snapshot-effect host, `FlareFxHost`. Conditional exports pick the file:
  `react-native` resolves the RN-Skia host, `browser` and `default` resolve the CanvasKit host,
  which also exports `setWebRasterizer` and `modernScreenshotRasterizer`.
- **`./flash-list`** — `FlareFlashList`, for FlashList v2. The only entry that imports
  `@shopify/flash-list`, an optional peer.
- **`./legend-list`** — `FlareLegendList`, for Legend List v3. The only entry that imports
  `@legendapp/list`, an optional peer.

Every entry but `./core` is a client module (`'use client'`): a Server Component can render its
components, and can call the preset factories of `./core`.

Every entry also exports `UI_FX_ENTRY`, a string naming the entry that was resolved (`'rn'`,
`'dom'`, `'core'`, `'fx-native'` or `'fx-web'`, `'flash-list'`, `'legend-list'`).

There are two kinds of preset, and the split decides what you have to mount:

- **Live presets** (`fade`, `slide`, `press`, `flip`, live `emerge`, a `defineLivePreset` preset)
  animate the element's own style. They need a `FlareProvider` and nothing else.
- **Snapshot presets** (`shatter`, `disintegrate`, `dust`, `iris`, shader `emerge`, a
  `shaderEffect`) capture the element and animate the capture on an overlay. They need a
  `FlareFxHost` above the element, and on the web a rasterizer. Where one cannot play, because
  there is no host, no capture, or reduced motion is on, the element plays the preset's live
  fallback instead: its own `fallback`, or a 0.15 s fade.

## Quickstarts

### React Native

A screen uses the wrappers from `.` and the presets from `./core`:

```tsx
import { FlareButton, FlareView } from '@flare-engine/ui-fx';
import { press, shatter, slide } from '@flare-engine/ui-fx/core';
import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';

const cardEnter = slide({ from: 'bottom' });
const pressed = press();
const burst = shatter();

const styles = StyleSheet.create({
  card: { margin: 16, padding: 16, borderRadius: 12, backgroundColor: '#1f2430' },
  text: { color: '#ffffff' },
});

export function Screen(): ReactNode {
  return (
    <>
      <FlareView enter={cardEnter} style={styles.card}>
        <Text style={styles.text}>Slides in on mount</Text>
      </FlareView>
      <FlareButton label="Tap to shatter" press={pressed} exit={burst} exitOn="press" />
    </>
  );
}
```

The root mounts `FlareProvider`, and `FlareFxHost` inside it. Both draw an absolute fill above
their children, so mount them where they fill the screen.

```tsx no-check
import { FlareProvider } from '@flare-engine/ui-fx';
import { FlareFxHost } from '@flare-engine/ui-fx/fx';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Screen } from './Screen';

export function App(): ReactNode {
  return (
    <View style={{ flex: 1 }}>
      <FlareProvider>
        <FlareFxHost>
          <Screen />
        </FlareFxHost>
      </FlareProvider>
    </View>
  );
}
```

`FlareFxHost` comes from `./fx`, the only entry that imports `@shopify/react-native-skia`. An app
that plays live presets only can leave the host out, and Skia with it: `shatter` above then plays
its live fallback.

Peers for this setup: `react-native`, `react-native-reanimated`, `react-native-worklets`, and for
the host `@shopify/react-native-skia`. The floors are under [Peer dependencies](#peer-dependencies).

#### Native setup notes

- **Worklets Bundle Mode is recommended.** `react-native-worklets` has two modes, Legacy Eval (the
  default) and [Bundle Mode](https://docs.swmansion.com/react-native-worklets/docs/bundleMode/),
  which the app opts into. ui-fx is written to run in both. The recommendation rests on the design
  spike (Pixel 7, Android 17, release build): its worklets ran 1.3–1.8× faster in Bundle Mode, and
  handing per-effect data to the UI runtime, and calling a worklet imported from another module
  without `importForwarding`, passed in both modes.
- **The first release build can fail once.** With Bundle Mode, a release build made after worklet
  code changed can stop with `Failed to get the SHA-1 for …/.worklets/<id>.js`. Run the build
  again: the second one passes.
- **The display-mode module (Android).** On Android 15 and later the OS picks the render rate, and
  an overlay that moves only Skia content can be given 30–60 Hz on a faster panel. While a snapshot
  effect plays, the host asks for the panel's fastest display mode at the current resolution, and
  clears the request when the last effect ends. The native half is a small Expo module shipped in
  this package (`expo-module.config.json`, `android/`; the JS half is
  `src/fx/native/display-mode.ts`):
  - **What it needs:** an app built with Expo modules, where `expo-modules-core` (an optional peer)
    autolinks the module into a development build or a release build. It is not in Expo Go, and
    an app without Expo modules does not link it.
  - **How to tell whether it is linked:** in a development build on Android, the first snapshot
    effect logs this once when the module is missing:

    ```text
    ui-fx: the display-mode module is not in this build (no Expo modules, or Expo Go), so snapshot effects may run at 30–60 Hz on Android 15 and later.
    ```

    If a snapshot effect has played there and the warning is absent, the module was found.
    Production builds never log it.
  - Without the module everything still plays, at the rate the OS picks. iOS and the web need
    nothing here.

### react-native-web

The same screen and the same tree, plus two things the browser needs: a rasterizer, which captures
an element for a snapshot effect, and the CanvasKit binary the host draws with.

```tsx no-check
import { FlareProvider } from '@flare-engine/ui-fx';
import { FlareFxHost, modernScreenshotRasterizer, setWebRasterizer } from '@flare-engine/ui-fx/fx';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Screen } from './Screen';

// Once, before the first snapshot effect. It loads `modern-screenshot` on this call.
setWebRasterizer(await modernScreenshotRasterizer());

// Where your bundler serves `canvaskit-wasm/bin/full/canvaskit.wasm`.
const CANVASKIT_WASM = '/assets/canvaskit.wasm';

export function App(): ReactNode {
  return (
    <View style={{ flex: 1 }}>
      <FlareProvider>
        <FlareFxHost wasmUrl={CANVASKIT_WASM}>
          <Screen />
        </FlareFxHost>
      </FlareProvider>
    </View>
  );
}
```

- With `react-native` aliased to `react-native-web`, the `.` entry animates through the Web
  Animations API, and `./fx` resolves to the CanvasKit host through the `browser` condition.
- **No rasterizer, no snapshot effects.** Until `setWebRasterizer` is given one, every snapshot
  preset plays its live fallback. `modernScreenshotRasterizer()` needs the optional peer
  `modern-screenshot` and rejects when it is not installed. Any function of the `WebRasterizer`
  shape can take its place.
- **CanvasKit has to be the full build.** The host draws with its `canvasKit` prop when given one,
  else with a loaded `globalThis.CanvasKit`, as RN-Skia's web setup leaves one, else with what it
  loads from `wasmUrl`: the URL of `canvaskit-wasm/bin/full/canvaskit.wasm`. The smaller
  `bin/canvaskit.wasm` does not load. Nothing is loaded, and no WebGL context made, before the
  first snapshot effect.
- **The effects draw above the page.** The host's canvas has a `z-index` one below the toasts and
  tooltips. The `zIndex` prop changes it: see
  [Where a snapshot effect draws](#where-a-snapshot-effect-draws).

### React DOM

The components and the provider come from `./dom`, which imports neither `react-native` nor
Reanimated. The host comes from `./fx`, the only entry that needs `canvaskit-wasm`: an app that plays
only live presets leaves both out.

```tsx
import { dust, press, slide } from '@flare-engine/ui-fx/core';
import { FlareButton, FlareDiv, FlareProvider } from '@flare-engine/ui-fx/dom';
import { FlareFxHost } from '@flare-engine/ui-fx/fx';
import type { ReactNode } from 'react';

const cardEnter = slide({ from: 'bottom' });
const pressed = press();
const cardExit = dust();

const CANVASKIT_WASM = '/assets/canvaskit.wasm';

export function App(): ReactNode {
  return (
    <FlareProvider>
      <FlareFxHost wasmUrl={CANVASKIT_WASM}>
        <FlareDiv enter={cardEnter}>Slides in on mount</FlareDiv>
        <FlareButton type="button" press={pressed} exit={cardExit} exitOn="press">
          Click to turn to dust
        </FlareButton>
      </FlareFxHost>
    </FlareProvider>
  );
}
```

The rasterizer is set through `./fx`, once, before the first snapshot effect:

```ts no-check
import { modernScreenshotRasterizer, setWebRasterizer } from '@flare-engine/ui-fx/fx';

setWebRasterizer(await modernScreenshotRasterizer());
```

The DOM `FlareProvider` renders no element of its own, and the host's canvas is appended to
`document.body`, fixed over the viewport, taking no pointer events. On a server the provider's
overlay renders nothing and the host makes no canvas.

#### A modal with a name

`FlareModal` from `./dom` shows its children in a native `<dialog>`, which has no name of its own.
Give it one with `aria-label`, or with `aria-labelledby` and the `id` of the title inside it. To let
a click on the backdrop close the modal, set `dismissOnBackdrop`:

```tsx
import { FlareModal } from '@flare-engine/ui-fx/dom';
import { type ReactNode, useState } from 'react';

export function DeleteFile(): ReactNode {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setVisible(true)}>
        Delete
      </button>
      <FlareModal
        visible={visible}
        onClose={() => setVisible(false)}
        aria-labelledby="delete-title"
        aria-describedby="delete-body"
        className="card"
        dismissOnBackdrop
      >
        <h2 id="delete-title">Delete the file?</h2>
        <p id="delete-body">You cannot undo this.</p>
        <button type="button" onClick={() => setVisible(false)}>
          Cancel
        </button>
      </FlareModal>
    </>
  );
}
```

- `aria-label`, `aria-labelledby` and `aria-describedby` go to the `<dialog>`. `className` goes to
  the element around the children, the one that plays `enter` and `exit`.
- A click on the backdrop closes the modal the way Escape does: the exit plays, then `onClose` is
  called. A click inside the content does not close it, and neither does a drag that starts in the
  content and ends over the backdrop.
- Escape closes the modal with or without `dismissOnBackdrop`, which adds nothing for a keyboard.

These five props and `lockScroll` below are on `./dom` only. The `FlareModal` of the `.` entry does
not take them.

#### A modal that stops the page from scrolling

The page behind an open `<dialog>` is inert, but it still scrolls. To stop it, set `lockScroll`:

```tsx
import { FlareModal } from '@flare-engine/ui-fx/dom';
import type { ReactNode } from 'react';

export function Terms(props: { visible: boolean; onClose(): void }): ReactNode {
  return (
    <FlareModal visible={props.visible} onClose={props.onClose} aria-label="Terms" lockScroll>
      <p>The terms.</p>
    </FlareModal>
  );
}
```

- The page is held from when the modal shows until its exit has ended, also when the browser closes
  the dialog itself or the modal unmounts first. Without `lockScroll` the modal sets no style on the
  page.
- The scroll position is kept. The root element, `<html>`, gets `overflow-x: hidden` and
  `overflow-y: hidden`.
- Where that takes away a scrollbar that took up space, the root element also gets
  `scrollbar-gutter: stable`, so the space stays, and the page's content and its fixed elements stay
  where they are. What is sized in `vw` can still change in Chromium, see below. The backdrop does
  not cover that strip. A browser that does not keep the gutter gets the width as `padding-right`
  instead: the page's content stays, and an element that is `position: fixed` to the right edge
  moves by that width. That is Safari before 18.2, which has no `scrollbar-gutter`, and WebKit 27.2
  as tested, which has it but drops it with `overflow: hidden`.
- Of several modals with `lockScroll`, the last to go releases the page. The inline styles the root
  element had before the first are then put back.
- The styles are set from script, on `element.style`, so a
  [Content-Security-Policy](#content-security-policy) does not block them.

What it does not do:

- **A page whose `<html>` is itself sized in `vw` is padded in Chromium.** With a width or a margin
  such as `max-width: 80vw`, an element fixed to the right edge moves by the width of the scrollbar
  while the page is held. The page's content stays, and all is put back afterwards.
- **It does not keep `vw` units the same in Chromium.** There the kept gutter makes them smaller: with
  the 15 px scrollbar of Chromium on Windows and a viewport 1000 px wide, `50vw` is 500 px before the
  modal opens, 492.5 px while the page is held, and 500 px afterwards. What is sized in `vw` lays out
  again both times. It does not change if your own style sheet gives `<html>`
  `scrollbar-gutter: stable` or `overflow-y: scroll`, nor where a `::-webkit-scrollbar` rule sets the
  width of the scrollbar.
- A page that also scrolls sideways, and is scrolled to its right end, moves by up to the width of the
  scrollbar and stays there.
- **Touch scrolling on a phone was not tested.** The end-to-end check of `e2e/run.mjs` for it,
  `?case=lock`, drives desktop Chromium, Firefox and WebKit with a wheel and the keyboard.
- A page that scrolls in an element of its own, and not in the viewport, is not held.
- A rule of your own with `!important` on the root element's `overflow` wins over the lock.

### Server rendering

`./dom` renders on a server and hydrates: in the Next.js app router, in Astro islands, or with
React's own `renderToString` and `hydrateRoot`.

- **Content the server rendered plays no `enter`.** It is on screen before React starts, so playing
  one would move it away and bring it back. The element starts out entered: `onEntered` and `onFx` are
  not called for that enter, and the rows of a `FlareList` with `animateInitial` stay put too. `exit`,
  `press` and everything else work from the first render.
- **Content that mounts in the browser plays its `enter`:** what appears after hydration, a page
  reached by a client-side navigation, and an Astro island with `client:only`.
- **An `enter` with a `progress` is applied.** It is the pose for that progress, such as a scroll
  position, and not an entrance.
- **Toasts, tooltips and the content of a modal are not in the server's HTML.** They mount once the
  page has hydrated, and enter then. A toast sent before the toaster hydrates is kept and shown. A
  modal that is visible on the server is served as a closed, empty `<dialog>` that does not cover the
  page, and it opens on hydration.

**`./fx` in a Next.js app** needs a few lines of configuration. CanvasKit's loader holds a
`require('fs')` and a `require('path')` for Node, which neither Turbopack nor webpack bundles for a
browser. For Turbopack, the default, point both at an empty module, `empty.mjs`, that holds
`export {};`:

```ts no-check
import type { NextConfig } from 'next';

const config: NextConfig = {
  turbopack: {
    resolveAlias: { fs: { browser: './empty.mjs' }, path: { browser: './empty.mjs' } },
  },
};

export default config;
```

For `next build --webpack`, leave both out of the browser's bundle:

```ts no-check
import type { NextConfig } from 'next';

const config: NextConfig = {
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false };
    }
    return config;
  },
};

export default config;
```

Tried on 2026-12-20 with Next.js 16.5.3 and React 19.3.1 in Chromium 159, built with each bundler: a
`dust` exit drew on the overlay and ran to its end, with `canvaskit.wasm` served from `public/`. An
app that uses `./dom` alone needs no configuration with either.

## Content-Security-Policy

Both web entries run under a strict policy: no `'unsafe-inline'`, no `'unsafe-eval'` and no nonce.
The end-to-end run serves its React DOM pages under exactly the two policies below, and fails a page
on any violation the browser reports.

**`./dom` needs nothing beyond your page's own origin.** It animates through the Web Animations API
and sets styles through `element.style`, which a policy does not block:

```http
Content-Security-Policy: default-src 'self'
```

**`./fx` with `modernScreenshotRasterizer()` needs four more sources:**

```http
Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; img-src 'self' data:; connect-src 'self' blob:
```

| Directive | Source | Why | Without it |
|---|---|---|---|
| `script-src` | `'wasm-unsafe-eval'` | The browser compiles CanvasKit's WebAssembly. | CanvasKit does not start, and every snapshot preset plays its live fallback. |
| `style-src` | `'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='` | The hash of an empty `style` element. `modern-screenshot` makes one while it looks for web fonts. The hash allows no style that has content. | `modern-screenshot` throws on every element that holds text, and the preset plays its live fallback. |
| `img-src` | `data:` | `modern-screenshot` draws the element from an SVG in a `data:` URL. | The capture is blank, and the preset plays its live fallback. |
| `connect-src` | `blob:` | The host downloads `canvaskit.wasm` once and hands it to CanvasKit's loader as a `blob:` URL, the only form the loader of `canvaskit-wasm` 0.41 and later takes. | CanvasKit starts all the same, from a second request for `wasmUrl`, and the browser reports one violation. |

Each of the four directives is your own origin and that one source.

What the policy does not cover:

- **A `style` prop you write yourself.** On a component a server renders, it becomes a `style`
  attribute in the markup, which a strict policy blocks, and hydration does not set it again. Use a
  class there. On a component that mounts in the browser, React sets it through `element.style`, and
  it works.
- **A rasterizer of your own.** The `style-src` and `img-src` rows are what `modern-screenshot`
  needs. One you pass to `setWebRasterizer` needs what it needs.
- **react-native-web.** The `.` entry was not run under a policy.

### Styles in served markup

No `./dom` component puts a `style` attribute of its own in the markup a server sends. Two would
need one: the anchor of a `FlareTooltip`, a `<span>` that is `inline-block`, and the `<dialog>` of a
`FlareModal` that is visible from the first render, which is sent empty and closed. Both get their
style from script in the render after the page has hydrated.

So without a style sheet, the anchor of a server-rendered tooltip is `inline` until the page has
hydrated. Around a single button that rarely shows. To have it `inline-block` from the first paint,
import the style sheet once, anywhere your bundler takes CSS:

```ts no-check
import '@flare-engine/ui-fx/dom.css';
```

The sheet holds one rule, `[data-flare-tooltip-anchor] { display: inline-block }`. Your bundler
serves it from your own origin, so `default-src 'self'` allows it.

### What was run

`node e2e/run.mjs dom` on 2026-12-22, on Windows 11, headless, with Playwright 1.65.2's own builds:
Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2, with `modern-screenshot` 4.7.0 and
`canvaskit-wasm` 0.42.0. The results are the same in all three. Each page's response carried its
policy, and no page reported a violation or logged a console error.

| Page | Policy | Result |
|---|---|---|
| Every preset on every component, no rasterizer | `./dom` | 260 of 260 runs ended |
| A modal driven with a mouse | `./dom` | 8 of 8 checks |
| A closed tooltip and an open modal, parsed from server markup and hydrated | `./dom` | 5 of 5 checks: no `style` attribute served, nothing for hydration to repair, both styled afterwards |
| Every preset on every component, `modernScreenshotRasterizer()` set | `./fx` | 260 of 260 runs ended, 120 of 120 snapshot runs drawn on the overlay |

Each "without it" cell of the table above was seen in headless Google Chrome 159.0.8154.58 on Linux,
by serving the last page with that one source left out.

Not covered: the Next.js and Astro fixtures, which are served without a policy.

## Exit on a conditional render

An element you render conditionally unmounts at once, so its `exit` never plays. Put the condition
directly inside a `FlarePresence` and give the element a `key`: the element then stays mounted
after the condition turns false, plays its `exit`, and unmounts once that is over.

```tsx
import { FlarePresence, FlareView } from '@flare-engine/ui-fx';
import { fade } from '@flare-engine/ui-fx/core';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

const panelExit = fade();

export function Panel({ open }: { open: boolean }): ReactNode {
  return (
    <FlarePresence>
      {open ? (
        <FlareView key="panel" exit={panelExit}>
          <Text>Fades out before it unmounts</Text>
        </FlareView>
      ) : null}
    </FlarePresence>
  );
}
```

On React DOM, `FlarePresence` comes from `./dom` and wraps a `FlareDiv` in the same way. A
component that is not a Flare component can do the same through `usePresence()`, which returns
`[isPresent, release]`: once `isPresent` is false, the component stays mounted until it calls
`release()`. List rows, `FlareModal`, toasts and tooltips keep their own content mounted through
its exit and need no `FlarePresence`.

Only the element directly inside the `FlarePresence` exits. Flare components inside it, such as a
`FlareText` or a `FlarePressable` in the panel above, play no `exit` of their own and unmount
with it once its exit is over. The same holds for the content of a list row, a modal, a toast and
a tooltip. The details are under "Presence" in the API spec.

## Virtualised lists

`FlareFlatList` is in the `.` entry. The other two adapters each have an entry of their own, so
that importing ui-fx never pulls in a list library you do not use:

```tsx
import { fade, slide } from '@flare-engine/ui-fx/core';
import { FlareFlashList } from '@flare-engine/ui-fx/flash-list';
import { FlareLegendList } from '@flare-engine/ui-fx/legend-list';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

interface Row {
  id: string;
  title: string;
}

const keyOfRow = (row: Row): string => row.id;
const rowEnter = slide({ from: 'end', distance: 24 });
const rowExit = fade();

export function FlashRows({ rows }: { rows: readonly Row[] }): ReactNode {
  return (
    <FlareFlashList
      data={rows}
      keyExtractor={keyOfRow}
      enter={rowEnter}
      exit={rowExit}
      renderItem={({ item }) => <Text>{item.title}</Text>}
    />
  );
}

export function LegendRows({ rows }: { rows: readonly Row[] }): ReactNode {
  return (
    <FlareLegendList
      data={rows}
      keyExtractor={keyOfRow}
      recycleItems
      enter={rowEnter}
      exit={rowExit}
      renderItem={({ item }) => <Text>{item.title}</Text>}
    />
  );
}
```

All three take the list's own props plus `enter`, `exit`, `stagger` and `animateInitial`, and a
`keyExtractor` that is required and returns a string. A row whose key left `data` stays in the list
while it plays `exit`. A row the list does not have mounted when its key leaves, as one outside the
render window, plays no exit and leaves in that commit. They differ in how the other rows close the
gap:

| | Peer | How the gap closes |
|---|---|---|
| `FlareFlatList` (`.`) | `react-native-reanimated` | Reanimated's `Animated.FlatList` with `LinearTransition`, single column only. On react-native-web a plain `FlatList`: the gap closes at once |
| `FlareFlashList` (`./flash-list`) | `@shopify/flash-list` >= 2.0.1 | At once, when the removed row is released: the row plays its exit first. The release is an update of the list's own, and the adapter has no callback for it. For rows that slide into the gap use `FlareLegendList` or, on native, a single-column `FlareFlatList`. The adapter calls `prepareForLayoutAnimationRender()` itself before a render that adds or drops a row |
| `FlareLegendList` (`./legend-list`) | `@legendapp/list` >= 3.7.2, `react-native-reanimated` | `itemLayoutAnimation`, which defaults to Reanimated's `LinearTransition` |

`FlareLegendList` renders the `AnimatedLegendList` of `@legendapp/list/reanimated` and takes `data`
and `renderItem`, not `children`. On React DOM the keyed list is `FlareList` from `./dom`.

Legend List renders a row again only when its item, its key or `extraData` changes, so
`FlareLegendList` gives the list an `extraData` of its own. It changes when a row starts to exit,
when an exiting row is released or comes back, and when your `extraData` changes, and Legend List
then calls `renderItem` for every row on screen. A new `data` array alone does not change it, nor
does a row that arrives: only the rows whose item or key is new are rendered. Your `renderItem` and
`overrideItemLayout` are still given your `extraData`.

With `recycleItems` and an `itemLayoutAnimation`, the container of a removed row can be reused at
once for a row further down, and the layout animation then moves it across the list from the
removed row's place. This was seen on a Pixel 7 with Legend List 3.8.0
([#876](https://github.com/grzott/flare-engine/issues/876)). The adapter cannot prevent it: Legend
List picks the container for a row and applies `itemLayoutAnimation` to it, and the adapter sets
only the list's props. Legend List 3.9.2 leaves the layout animation off a container in the render
where its row changes; `FlareLegendList` has not been run on a device with that version. Leaving
`recycleItems` off avoids it, since a container is then never given another row.

## Recipes

Task-sized guides, each with code that is typechecked against this package's source by
`bun run check:readme`:

- [Shatter a deleted list row](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-shatter-delete-row.md)
- [Disintegrate a toast](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-disintegrate-toast.md)
- [A tooltip that emerges from shadow](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-tooltip-emerge.md)
- [A custom `sequence`](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-custom-sequence.md)
- [Animate `@flare-engine/ui` components with `FlareView`](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-wrap-ui-components.md)
- [Scrub an effect with an external `progress`](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-scrub-progress.md)
- [A 3D flip card swap](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-flip-card-swap.md)
- [An iris theme switch with `swap()`](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-iris-theme-switch.md)
- [Write a custom preset](https://github.com/grzott/flare-engine/blob/main/docs/recipes/ui-fx-custom-preset.md)

## Support matrix

### Which components can be animated

| What | Live presets (slide, path, fade, flip, live emerge, press) | Snapshot presets (shatter, disintegrate, dust, iris, shader emerge, `shaderEffect`) |
|---|---|---|
| A component whose ref reaches a host view (RN) or DOM element, and which passes the host props on | Yes, through `createFlareComponent` | Yes, where capture works |
| A component that takes no ref, drops host props it does not declare, or has several roots (e.g. `@flare-engine/ui`) | Yes, inside `FlareView` / `FlareDiv` | Yes, captured through the wrapper |
| Virtualised list rows (FlatList, FlashList, Legend List, any keyed DOM list) | Yes, through `FlareFlatList` / `FlareFlashList` / `FlareLegendList` / `FlareList`, keyed on identity | Yes, while the row is rendered |
| Native surfaces: video, maps, camera, WebView, SurfaceView-backed canvases, DRM content | Yes (transform and opacity apply to the view) | **Often blank.** The Android capture special-cases TextureView and SurfaceView; falls back to live |
| Web: cross-origin images without CORS, `<iframe>`, `<video>` frames, WebGL canvases without `preserveDrawingBuffer`, `backdrop-filter` backgrounds | Yes | **Partial or blank**; falls back to live |

So every RN and React component can take every live preset. Snapshot presets work on everything
the platform can rasterise, and fall back to a live preset where it cannot. This table is the
design; the next one is what was observed.

### What a live `emerge` darkens with on React Native

A live `emerge` darkens the element and draws a shadow over it. On native, which host it plays on
decides how:

| Host | Darkens through | `filter` on the host |
|---|---|---|
| `FlareView`, `FlarePressable` and `FlareButton` with children that are not a function, and any `createFlareComponent` host other than `Text` and `Image` | An overlay child: one view over the host, border included, that is both the darkening and the shadow | Never set. The app's own `filter` stays |
| One of the hosts above whose style has an `overflow` other than `'visible'` and a border wider than 0 on any side | `filter: [{ brightness }]` in the animated style. The overlay child draws the shadow alone: a view in the shadow colour whose opacity is the shadow's | Set from the first live `emerge` on, for as long as the element is mounted, at `brightness: 1` when nothing darkens it. It overrides the app's own `filter` |
| `FlareText`, `FlareImage`, and a pressable whose `children` are a function | `filter: [{ brightness }]` in the animated style. No shadow is drawn | As in the row above |

- **A filtered host clips.** React Native treats a view whose style has a `filter` as filtered,
  whatever the value. On React Native 0.88.1 a badge that overhangs a card's corner was cut off
  when the `emerge` started and stayed cut off after it ended; `filter: []` did not bring it back.
  Of the filtered hosts only a pressable with function children can have an overhanging child.
  Give it children that are not a function, or put it in a `FlareView` that plays the `emerge`.
- **An overlaid host does not darken what overhangs it.** During the `emerge` the part of a badge
  inside the card is dark and the part outside is not.
- **The overlay is a child of the host.** A component that does not render its `children` neither
  darkens nor shows a shadow.
- **A host that clips inside a border is filtered.** A host with `overflow: 'hidden'` clips the
  overlay to the inside of its border: on a Pixel 7 with React Native 0.88.1 the border stayed at
  full brightness for the whole `emerge`. So a host whose flattened style has an `overflow` other
  than `'visible'` and a border wider than 0 on any side (`borderWidth`, a `border…Width` of one
  side over it, `borderStartWidth` or `borderEndWidth`) darkens through `filter`, and its overlay
  draws only the shadow. A pressable's `style` function is read as it is when not pressed. The
  host's children are clipped by its own `overflow` already. A style that starts or stops
  clipping so while the element is mounted may leave the `filter` or the overlay colour it had.
- **A coloured shadow starts black on a host that clips inside a border.** A `filter` darkens a
  view with its children, and the shadow overlay is a child, so the `filter` darkens the shadow
  too. On an overlaid host the shadow is over the darkened colour. With the default black shadow
  the two look the same; with another colour they do not, until the `emerge` ends.

Tried on a Pixel 7 with React Native 0.88.1, on 2026-12-17. On a host that clips inside a border
the border went from black to its colour with the rest of the box, and with the default black
shadow the inside had the colour of an overlaid host to within 2 of 255. A shadow colour other than
black, a blue one, blended as it should on an overlaid host. The colour of the inside during
`emerge({ duration: 3, shadow: { opacity: 1, color: '#1565ff' } })`:

| Time after the start | Overlaid host | Host that clips inside a border |
|---|---|---|
| Start | (18, 85, 218) | (0, 0, 0) |
| 1 s | (40, 78, 140) | (32, 38, 42) |
| 2 s | (155, 144, 90) | (153, 137, 77) |
| End | the same | the same |

React DOM and react-native-web do not clip: there the element darkens through a CSS `filter`, which
leaves what overhangs it. The shadow overlay is a child of the element there too, and a CSS
`filter` darkens an element with its children. So on the web a coloured shadow starts black on
every host, with or without a border and `overflow: 'hidden'`. The shadow colour does show, but
only as the box brightens.

Tried on 2026-12-17 on `main` at `4e98da01`, with Playwright 1.65.2 on Windows: Chromium
159.0.8154.6, Firefox 159.0 and WebKit 27.2, each with `FlareDiv` on React DOM and `FlareView` on
react-native-web. The preset was the same `emerge`, on a box of `#f4a52a`, with the animations
paused and set to each time. The two fixtures gave the same colours, and the three engines agree to
within 1 of 255. The shadow on the web is a gradient that crosses the box, so the table has two
points. A box without a border, in Chromium, with the blue shadow and with a black one:

| Time after the start | Middle, blue shadow | Middle, black shadow | Far corner, blue shadow | Far corner, black shadow |
|---|---|---|---|---|
| Start | (0, 0, 0) | (0, 0, 0) | (0, 0, 0) | (0, 0, 0) |
| 1 s | (1, 5, 12) | (0, 0, 0) | (1, 5, 12) | (0, 0, 0) |
| 1.5 s | (33, 37, 47) | (30, 20, 5) | (6, 29, 73) | (0, 0, 0) |
| 2 s | (128, 86, 22) | (128, 86, 22) | (22, 56, 123) | (12, 8, 2) |
| End | (244, 165, 42) | (244, 165, 42) | (244, 165, 42) | (244, 165, 42) |

A box with a border and `overflow: 'hidden'` starts black the same way.

### Observed on the web

`e2e/run.mjs` (`bun --cwd packages/ui-fx e2e`; the script runs under Node) serves four fixtures. Two
are rendered on a server, and are under "Server-rendered pages" below. The other two are Vite pages, React DOM on the `./dom` entry and react-native-web on the `.` entry with `react-native`
aliased to `react-native-web`, and plays 13 presets on every component: `fade`, `slide`, `slide`
along a path, `press`, live `emerge`, `flip`, a `defineLivePreset` preset, `shatter`,
`disintegrate`, `dust`, `iris`, shader `emerge` and a `shaderEffect`. Each page is loaded twice:
with `modernScreenshotRasterizer()` set, and with no rasterizer, where every snapshot preset has to
play its live fallback.

A run passes when it ends:

- **`onFx` components** (`FlareDiv`, `FlareSpan`, `FlareImg`, `FlareLi`, `FlareButton` and a
  `createFlareComponent` component on DOM; `FlareView`, `FlareText`, `FlareImage`,
  `FlarePressable`, `FlareButton` and a `createFlareComponent` component on react-native-web):
  the enter on mount and a `useFlareFx().play()` each report
  `onFx({ phase: 'end', finished: true })`.
- **Components without `onFx`** (`FlareList`, `FlareFlatList`, `FlareModal`, `FlareToaster`,
  `FlareTooltip`): the content is shown once the enter is over, and removed once the exit is. The
  fixture's `FlareItem` is outside a list and outside a `FlarePresence`, where nothing makes it
  exit, so only its enter is checked. Neither the React DOM nor the react-native-web page of the
  presets renders a `FlarePresence`.

A page also fails on any console error, and unless its WebGL contexts are exactly one per FX host
that drew. A host holds no context before its first snapshot effect. Since 2026-12-22 the React DOM
pages are served under the policies of [Content-Security-Policy](#content-security-policy), whose
own run is recorded there.

Last run: 2026-12-19, `node e2e/run.mjs dom rnw`, on the source as #686 left it, on Windows 11, headless, with Playwright 1.65.2's own builds: Chromium
159.0.8154.6, Firefox 159.0 and WebKit 27.2. All 12 pages passed in 487 s, exit 0.

| Fixture | Rasterizer | Runs that ended | Console errors | WebGL contexts | Snapshot runs drawn on the overlay |
|---|---|---|---|---|---|
| React DOM | modern-screenshot | 260 of 260 | 0 | 7 for 7 hosts that drew | 120 of 120 |
| React DOM | none | 260 of 260 | 0 | 0 | 0 of 120 |
| react-native-web | modern-screenshot | 273 of 273 | 0 | 7 for 7 hosts that drew | 126 of 126 |
| react-native-web | none | 273 of 273 | 0 | 0 | 0 of 126 |

Every row is the same in all three engines.

The run also logged console warnings, which do not fail a page:

- **This package's own, in all three engines:** `ui-fx: no web rasterizer is set, so snapshot effects
  play their live fallback.` It is expected on the pages loaded without a rasterizer.
- **The browsers':** in Chromium, `GPU stall due to ReadPixels`; in Firefox, that
  `WEBGL_debug_renderer_info` is deprecated; in WebKit, that the non-portable extension
  `WEBGL_polygon_mode` is enabled.

Not covered by that run:

| Platform | Status |
|---|---|
| iOS Safari | **unverified (Apple deferred)** |
| iOS, React Native | **unverified (Apple deferred)** |
| Android, React Native | not covered: this script drives browsers only |

What the rows do and do not show:

- **WebKit here is Playwright's Windows build, not Safari on macOS or iOS.** Nothing ran on Linux
  or on a device.
- The 7 hosts are the page's own `FlareFxHost` and the one each `FlareModal` mounts, once per
  snapshot preset.
- Whether a snapshot run drew on the overlay or fell back is observed (the host hides the element
  at handoff), not asserted: a capture the browser cannot take falls back by design. With no
  rasterizer, 0 drawn is the expected result: all of them played the live fallback.
- The run says nothing about Reanimated. The react-native-web fixture imports
  `react-native-reanimated`, but on the web the `.` entry animates through the Web Animations API.
  This repository's workspace also resolves `react-native-reanimated` 4.2.1 and
  `react-native-worklets` 0.7.4, below this package's peer floors.
- `press` was played as an enter and through `play()`. The `press` prop, driven by a pointer, is
  not part of the run.
- `FlareFlashList` and `FlareLegendList` are not in the fixtures.

### Server-rendered pages

`node e2e/run.mjs next astro` builds and packs this package, installs it with the frameworks in a
temporary directory, and serves each app twice: as a production build and in development. The
install holds none of the optional peers but `react-dom`. Last run: 2026-12-19, with Next.js 16.5.3,
Astro 7.5.2 and React 19.3.1, on the machine and browser builds above. All 12 pages passed, each with
12 checks of 12.

| Checked on the page | Next.js app router | Astro islands |
|---|---|---|
| No console error and no hydration warning | yes | yes |
| Served content plays no `enter`, and is never hidden or moved | yes, streamed content too | yes, with `client:load`, `client:idle` and `client:visible` |
| Content mounted in the browser plays its `enter` | after hydration and after a navigation | after hydration and with `client:only` |
| Served content plays its `exit` on a press | yes | yes |
| A toast sent before hydration, and a modal open from the first render, show | yes | yes |

Not covered: snapshot effects, the tooltip, the `.` entry on a server, and any other framework.

### What an element is while it animates on the web

This concerns React DOM and react-native-web, where a live preset and the `press` pose are Web
Animations on the element itself. Every one of them animates `transform`, a `fade` included.

While such an animation is on an element, the element has a transform. In CSS that makes it two
things it may not be by its own styles:

- **The containing block of its `position: fixed` descendants.** A fixed child is placed in the
  element's box and scrolls with it, not in the viewport.
- **A stacking context.** A `z-index` inside the element orders its descendants among themselves
  only, not against the rest of the page.

A play also replaces the element's own `opacity` for as long.

When that ends depends on where the animation stops:

| What played | Afterwards |
|---|---|
| An `enter` that ran to its end, with the element at rest | Released: none of its animations is left on the element |
| An `exit` that ran back to its start because the element came back | Released |
| A `press` that was let go, once it has run back | Released |
| A `press` that is held down | Held for as long as it is down |
| An `exit` or a `play()` that ran to its end, away from rest | Held on its last pose |
| An effect that follows `progress` | Held for as long as it follows it, at rest too |
| An effect that was interrupted part way | Held where it stopped, until the next one plays |
| A custom live preset whose `enter` ends away from rest | Held on its last pose |

A released element is back on its own styles: its own `transform` and `opacity`, and a containing
block or a stacking context only where those styles make it one. So a fixed header inside a page
wrapper with `enter={fade()}` is placed in the wrapper while the fade runs, and in the viewport
after it. To keep it in the viewport throughout, render it outside the element that animates.

A `flip` also sets the element's `transform-origin`, and a live `emerge` adds a shadow child and may
set `position: relative`. Those stay after the release; the
[`@flare-engine/ui-fx` section of the API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineui-fx)
says for how long.

`e2e/run.mjs` has a page for the first and third rows, `?case=rest`: a `FlareDiv` with an `enter`
and a `press` around a fixed child. It passed on 2026-12-22 in Playwright's Chromium 159, Firefox
159 and WebKit 27.2 on Windows, and in Chrome 159 on Linux. The other rows are read from the source and checked against a stand-in for
the Web Animations API, not in a browser.

### Where a snapshot effect draws

A snapshot effect draws on the canvas of its `FlareFxHost`, and the toasts and tooltips are drawn
elsewhere. So the order the two stack in depends on the platform:

- **React Native.** `FlareProvider` renders its overlay layer, with the toasts and tooltips in it,
  above its children, and `FlareFxHost` is one of those children. So the shards of a toast that
  leaves fly behind the toasts and tooltips still showing, and above the rest of the screen. Seen
  on Android ([#679](https://github.com/grzott/flare-engine/issues/679)). iOS renders the same
  tree and has not been run.
- **React DOM.** The host's canvas is a fixed element appended to `document.body` with a `z-index`
  of 2147483646. The toaster's stack and the tooltip's bubble take 2147483647, the largest there
  is. So the shards draw above page content that has a `z-index` of its own, a header for one, and
  should draw behind the toasts and tooltips here too. The first was checked in a browser, as
  below. The second is read from the source.
- **react-native-web.** Read from the source, not checked in a browser. The overlay layer is a
  view inside the app's root with a `z-index` of 0, and the canvas is the same one as on React
  DOM. So the shards should draw above the toasts and tooltips, unlike on native.

On the web, `FlareFxHost` takes a `zIndex` that replaces the 2147483646, for a page that has to
draw something of its own above the effects. The host of a `FlareModal` inside it gets the same
value. The canvas also carries the attribute `data-flare-fx`, so a style sheet can select it as
`canvas[data-flare-fx]`. The React Native host takes no `zIndex`.

A `z-index` orders the canvas among the other children of its stacking context only. The canvas is
a child of `document.body`, which puts it in the root stacking context unless the page's styles
make `body` one. The canvas of a `FlareModal` is inside the modal's `<dialog>` instead.

`e2e/run.mjs` has a page for this, `?case=stack`: a `FlareButton` with a `dust` exit inside a
header that is `position: relative; z-index: 5` and has a background. The page is loaded twice,
and a screenshot is taken of where the button stood while its exit is drawn. With the host's own
`z-index` the button's colour has to be in it, and with `zIndex={1}` it must not be, since the
header then covers the canvas. Both passed on 2026-12-22 in Playwright's Chromium 159, Firefox
159 and WebKit 27.2 on Windows, and in Chrome 159 on Linux. The page bypasses the
Content-Security-Policy, which a WebKit screenshot by Playwright breaks.

### A rewound enter with `collide` starts with one long frame

This concerns `shatter` and `disintegrate` as an `enter`, with both `reverse: 'rewind'` and a
`physics.collide` other than `'none'`. Neither is the default. Such an enter steps its whole run once
before it can play it backwards, so it has one long frame, and the frame grows with `life.lifetime`.

Measured on 2026-12-17 on a Pixel 7, in a release build with React Native 0.88.1 and this package from
`main` at `f33d415f`, with `disintegrate()` at 1,000 grains:

| `physics.collide` | `life.lifetime` | Long frame |
|---|---|---|
| `'floor'` | 1.8 s | about 0.1 s |
| `'floor'` | 12 s | about 0.5 s |
| `'none'` | 12 s | none |

Keep the `life.lifetime` of such an enter short, or leave `collide` out.

## Peer dependencies

`react >=19.0.0` is required. Every other peer is optional, and you install the ones your platform
and entries use. `package.json` is the source of truth for the ranges:

| Peer | Range | Needed for |
|---|---|---|
| `react-native` | `>=0.86.0` | the `.` entry |
| `react-native-reanimated` | `>=4.7.0` | the `.` entry and both list entries, `./fx` on native. The `.` entry imports it on react-native-web too, where it animates without it |
| `react-native-worklets` | `>=0.13.0` | the same entries as Reanimated |
| `@shopify/react-native-skia` | `>=2.14.0` | `./fx` on native |
| `expo-modules-core` | `>=58.0.0` | the Android display-mode module |
| `react-native-safe-area-context` | `>=4.0.0` | `FlareToaster` keeping to the safe area on native |
| `react-dom` | `>=19.0.0` | `./dom`, react-native-web |
| `canvaskit-wasm` | `>=0.40.0` | `./fx` on the web |
| `modern-screenshot` | `*` | `modernScreenshotRasterizer()` |
| `@shopify/flash-list` | `>=2.0.1` | `./flash-list` |
| `@legendapp/list` | `>=3.7.2` | `./legend-list` |
