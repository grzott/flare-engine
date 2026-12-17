# Disintegrate a toast

How to make a `@flare-engine/ui-fx` toast crumble into grains when it is dismissed.

`disintegrate` is a snapshot preset: the toaster has to be mounted under a `FlareFxHost` (see the [ui-fx quickstarts](https://github.com/grzott/flare-engine/blob/main/packages/ui-fx/README.md#quickstarts)). Without one a toast plays the preset's live fallback, a 0.15 s fade.

---

## Mount one toaster

`FlareToaster` renders the toasts of the store behind `toast()`. It draws no chrome: each toast is a `FlareView` around the message you give it, so style the message. A string or a number is put in a bare `Text`.

```tsx
import { FlareToaster } from '@flare-engine/ui-fx';
import { disintegrate, slide } from '@flare-engine/ui-fx/core';
import type { ReactNode } from 'react';

const toastEnter = slide({ from: 'top', distance: 24 });
// The grains are released by a front that crosses the toast downwards in 0.4 s. Angles are
// degrees of travel, 0 up and clockwise, so 180 is down; the default, 90, sweeps towards +x.
const toastExit = disintegrate({ release: { angle: 180, duration: 0.4 } });

/** Render this below the app's FlareProvider and FlareFxHost. */
export function Toasts(): ReactNode {
  return <FlareToaster position="top" enter={toastEnter} exit={toastExit} />;
}
```

`enter` and `exit` here are the defaults for every toast that names none of its own. The toaster's other props (`visibleToasts`, `gap`, `offset`, `duration`, `store`) and their defaults are in the [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineui-fx-private-unpublished).

Where it is mounted matters twice:

- The stack is drawn in the overlay layer of the nearest `FlareProvider`, so it sits above the app whatever its place in the tree.
- The toasts play their snapshot presets on the `FlareFxHost` above the **toaster**. A toaster mounted outside the host has none, and falls back.

The grains are drawn on the host's canvas, not in the overlay layer. On React Native the overlay layer is above the provider's children, and the host is one of them, so the grains of a toast that leaves fly behind the toasts and tooltips still showing, and above the rest of the screen. That was seen on Android; iOS has not been run. On the web the order is read from the source, not checked in a browser: on React DOM the toasts and tooltips take the largest `z-index`, so the grains should fly behind them, and on react-native-web the canvas is appended to `document.body` after the app's root, so they should fly above them.

A native modal covers that overlay layer. `FlareModal` therefore carries a provider and a host of its own: a toaster that should show over a modal is mounted inside it.

---

## Show and dismiss

`toast(message, options?)` works from anywhere, a component or not, and returns the toast's id. A toast can carry its own `exit`, which wins over the toaster's.

```tsx
import { toast } from '@flare-engine/ui-fx';
import { disintegrate } from '@flare-engine/ui-fx/core';
import { StyleSheet, Text, View } from 'react-native';

const styles = StyleSheet.create({
  toast: { padding: 12, borderRadius: 8, backgroundColor: '#1f2430' },
  text: { color: '#ffffff' },
});

// Finer grains for this one toast. A smaller `cell` alone changes nothing on a toast that
// already reaches `maxFragments`, so the limit is raised with it.
const fineGrains = disintegrate({ fragment: { cell: 2 }, maxFragments: 3000 });

export function notifySaved(): string {
  return toast(
    <View style={styles.toast}>
      <Text style={styles.text}>Saved</Text>
    </View>,
    { duration: 3, exit: fineGrains },
  );
}

export function dismissAll(): void {
  toast.dismiss();
}
```

- `duration` is in seconds. The countdown does not run while a finger is down on the toast (on React DOM, while the pointer is over it).
- `toast.dismiss(id)` removes one toast and `toast.dismiss()` all of them; either way the removed toasts play their exit.
- `queue` places a new toast among the waiting ones: `'standby'` (the default, at the end), `'next'`, `'immediate'` or `'reset'`.
- `disintegrate` and `shatter` take no `duration`, `easing` or `spring`: each throws a `RangeError`. Their run length is `release.duration + life.lifetime × (1 + life.lifetimeVariance)`, which `presetDuration(preset)` returns.
- The piece count is capped. A `cell` that would give more than `maxFragments` pieces (1,000 by default, 3,000 at most) grows a pixel at a time until the grid fits, so a large toast gets coarser grains rather than more of them. A 360×64 toast at pixel ratio 2.625 gets 949 grains of 13 px by default, however small a `cell` it asks for; with `maxFragments: 3000` it gets 2,499 of 8 px.
- More grains cost frame rate on a phone. On a Pixel 7 at 90 Hz, 2,646 grains averaged 15.3 ms a frame (about 65 fps) and 672 grains averaged 12.6 ms. Counts between those have not been measured on a phone.

On React DOM import `FlareToaster` and `toast` from `@flare-engine/ui-fx/dom`; the props and options are the same, and each toast is a `FlareDiv`.
