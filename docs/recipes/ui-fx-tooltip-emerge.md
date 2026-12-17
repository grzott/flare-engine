# A tooltip that emerges from shadow

How to make a `@flare-engine/ui-fx` tooltip open with the `emerge` preset in place of its default fade, and which of the preset's two variants suits the bubble.

---

## The default is a fade

`FlareTooltip` shows `content` in a bubble beside its `children`. Out of the box the bubble enters and exits with `fade()`. It has no styling of its own, so the bubble is whatever you pass as `content`. To make it emerge from shadow, pass an `emerge` preset as `enter`.

```tsx
import { FlareTooltip } from '@flare-engine/ui-fx';
import { emerge } from '@flare-engine/ui-fx/core';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

const styles = StyleSheet.create({
  // Square corners: the live variant's shadow is a rectangle the size of the bubble.
  bubble: { padding: 8, backgroundColor: '#1f2430' },
  bubbleText: { color: '#ffffff' },
});

// `angle` is a direction of travel in degrees, 0 up and clockwise: 135, the default, is down and
// to the right. The bubble starts `distance` px back along it and travels that way into place.
const fromShadow = emerge({
  angle: 135,
  distance: 10,
  softness: 0.5,
  shadow: { opacity: 0.8, lag: 0.4 },
  duration: 0.5,
});

export function HelpHint({ children }: { children: ReactNode }): ReactNode {
  return (
    <FlareTooltip
      side="top"
      enter={fromShadow}
      content={
        <View style={styles.bubble}>
          <Text style={styles.bubbleText}>Archives the thread for everyone</Text>
        </View>
      }
    >
      {children}
    </FlareTooltip>
  );
}
```

`shadow` is merged key by key over the default (`color '#000'`, `opacity 0.6`, `lag 0.3`, `blur 8`, `length 0`), so name only what you change. `sheen` is given whole or not at all: `{ width, intensity, color, delay }`, or `null`, the default.

What opens the bubble is `trigger`. The default, `'auto'`, is a long press of `openDelay` seconds (0.4) on native, and hover or focus on the web, where Escape also closes it. `'press'` toggles it.

---

## Live or shader

`emerge` has two variants, and the default is `'live'`:

| | `variant: 'live'` (default) | `variant: 'shader'` |
|---|---|---|
| What moves | The bubble's own style, a translation, plus an overlay child. On native the overlay both darkens the bubble and draws the shadow. On the web the style also moves a brightness, and the overlay draws the shadow alone | A capture of the bubble, drawn by the emerge shader on the FX overlay |
| Needs | Nothing beyond `FlareProvider` | A `FlareFxHost` above the tooltip, and on the web a rasterizer |
| Shadow on native | A view in the shadow colour over the bubble, whose opacity animates: a rectangle the size of the bubble. No angled edge | An edge that crosses the bubble along `angle` |
| Shadow on the web | A gradient at the preset's `angle` | The same shader as native |
| `shadow.length`, `sheen` | Not read | The long shadow and the sheen band |

So the live variant needs no host, and the shader variant is for when the moving edge has to read on native, or for the long shadow and the sheen.

The shape of the bubble decides too. The live variant's shadow is a rectangle the size of the bubble: the overlay fills the element the tooltip animates, which is the wrapper around `content` and has no corner radius. It suits a square bubble, as above. Over a bubble with a `borderRadius` it shows dark square corners while the shadow is visible. The shader variant darkens the capture by its own alpha, so its shadow follows the bubble's own pixels, rounded corners included.

```tsx
import { emerge } from '@flare-engine/ui-fx/core';

export const fromShadowShader = emerge({
  variant: 'shader',
  distance: 10,
  shadow: { length: 24, blur: 6 },
  sheen: { width: 0.2, intensity: 0.5, color: '#ffffff', delay: 0.1 },
});
```

Pass it as `enter` exactly as above. Without a host, or when the bubble cannot be captured, it plays its live fallback instead, a 0.15 s fade; give the preset a `fallback: emerge()` to fall back to the live variant.

On React DOM import `FlareTooltip` from `@flare-engine/ui-fx/dom`. It takes the same props; the bubble gets `role="tooltip"` and is tied to its anchor with `aria-describedby`.
