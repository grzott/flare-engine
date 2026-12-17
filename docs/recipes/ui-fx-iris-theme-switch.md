# An iris theme switch with `swap()`

How to switch a screen between two themes behind a circle that opens from the point the user tapped, with `iris` and `useFlareFx().swap()`.

`iris` is a snapshot preset: the screen has to be under a `FlareFxHost`, and on the web a rasterizer has to be set. Both are in the [ui-fx quickstarts](https://github.com/grzott/flare-engine/blob/main/packages/ui-fx/README.md#quickstarts).

---

## How a snapshot swap works

With a snapshot preset, `swap(update, preset)` does not hide anything:

1. The element is captured as it looks now, and the capture is drawn over it on the FX overlay.
2. After the overlay's first frame, `update` is called. The new theme renders underneath, unseen.
3. Once React has committed, the effect plays as an exit over the new content. For an `iris` that is a hole that opens in the old picture from `origin`.

The element itself stays mounted and visible throughout, so there is no frame without content.

---

## The screen

```tsx
import { FlareView, useFlareFx } from '@flare-engine/ui-fx';
import { iris } from '@flare-engine/ui-fx/core';
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';

// `origin: 'press'` is the default: the last press point on the element that is swapped.
const reveal = iris({ duration: 0.6, feather: 8 });

const styles = StyleSheet.create({
  screen: { alignItems: 'center', justifyContent: 'center' },
  light: { backgroundColor: '#f5f6fa' },
  dark: { backgroundColor: '#12141c' },
  onLight: { color: '#12141c' },
  onDark: { color: '#f5f6fa' },
});

export function ThemedScreen(): ReactNode {
  const fx = useFlareFx();
  const [dark, setDark] = useState(false);
  // An explicit size: see "Layout under a host" below.
  const { width, height } = useWindowDimensions();

  return (
    <FlareView
      ref={fx.ref}
      style={[styles.screen, { width, height }, dark ? styles.dark : styles.light]}
    >
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: dark }}
        onPress={() => {
          fx.swap(() => setDark((now) => !now), reveal);
        }}
      >
        <Text style={dark ? styles.onDark : styles.onLight}>Switch theme</Text>
      </Pressable>
    </FlareView>
  );
}
```

The pieces that make it work:

- **The swapped element is the whole themed area.** The capture is of the `FlareView`, so everything that changes with the theme has to be inside it. A real app would flip a theme context in `update`; the state here stands in for it.
- **The press point comes from the `FlareView`.** It records every touch that starts inside it, the switch included, in its own coordinates. `iris` opens from `'press'` by default, so the circle grows from the switch. Before any press it opens from the centre.
- **`update` must change what the element renders.** It is called once; the overlay keeps showing the old picture until React has committed the change.

---

## Layout under a host

Under a `FlareFxHost` on native a Flare component is rendered inside two more views. The inner one is the one that is captured: larger than the component by 24 px on every side, with a negative margin of the same size. The outer one hides the component while an effect draws in its place. When the parent sizes or places the `FlareView`, through `flex: 1`, `position: 'absolute'` or a percent `width` or `height`, the outer view takes the styles that do it and the other two fill it, so the `FlareView` stands where a plain `View` with that style would.

The screen above takes its size from `useWindowDimensions()`, which needs none of that. `flex: 1` in its place was measured on Android only as three plain views laid out this way, not with the swap playing.

---

## When there is no capture

What happens depends on why:

- **No `FlareFxHost` above the element, or reduced motion.** The swap plays the preset's live fallback as a live swap: by default a 0.15 s fade out, `update`, and a 0.15 s fade in.
- **A host, but no capture.** On the web no rasterizer is set, or it failed, as on a cross-origin image without CORS; or the element has no size. `update` is called at once and the swap resolves `false`.
- **The element is unmounted or already exiting.** `update` is called at once and the swap resolves `false`.

So the theme always changes; only the transition differs. Branch on the promise only if you need to know.

A capture is at most 2,048 image pixels on its longer side. A larger element is captured at a lower pixel ratio than the screen's to fit.

---

## Shape and ring

`iris` also takes `shape` (`'circle'`, `'rounded-rect'`, `'diamond'`), `origin` (`'press'`, `'center'` or `{ x, y }` in 0..1 of the element), `feather` (the soft edge, in pixels) and `ring` (`{ width, color }`, a band drawn either side of the edge, or `null`).

```ts
import { iris } from '@flare-engine/ui-fx/core';

export const diamondReveal = iris({
  shape: 'diamond',
  origin: { x: 1, y: 0 },
  ring: { width: 3, color: '#ffffff' },
  easing: 'easeInOutCubic',
});
```

On React DOM use `FlareDiv` and `useFlareFx<HTMLDivElement>()` from `@flare-engine/ui-fx/dom`; the press point is where `onPointerDown` landed.
