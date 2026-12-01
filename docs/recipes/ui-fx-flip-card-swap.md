# A 3D flip card swap

How to turn a card over and change what is on it at the moment it is edge-on, with `flip` and `useFlareFx().swap()`.

`flip` is a live preset: it needs a `FlareProvider`, and no `FlareFxHost`.

---

## The swap

`swap(update, preset)` animates a change of an element's content. With a live preset it plays the preset as an exit, calls `update`, waits for React to commit, and plays the preset as an enter. For a `flip` the enter half comes in from the opposite angle, so the card keeps turning the same way instead of swinging back.

```tsx
import { FlarePressable, useFlareFx } from '@flare-engine/ui-fx';
import { flip } from '@flare-engine/ui-fx/core';
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

// Each half of the swap lasts `duration`: 0.25 s to edge-on, 0.25 s back to flat.
const turnOver = flip({ axis: 'y', duration: 0.25 });

const styles = StyleSheet.create({
  card: { width: 220, height: 140, borderRadius: 12, padding: 16, backgroundColor: '#1f2430' },
  text: { color: '#ffffff' },
});

export function FlashCard({ question, answer }: { question: string; answer: string }): ReactNode {
  const fx = useFlareFx();
  const [showAnswer, setShowAnswer] = useState(false);

  return (
    <FlarePressable
      ref={fx.ref}
      style={styles.card}
      accessibilityRole="button"
      onPress={() => {
        fx.swap(() => setShowAnswer((shown) => !shown), turnOver);
      }}
    >
      <Text style={styles.text}>{showAnswer ? answer : question}</Text>
    </FlarePressable>
  );
}
```

`fx.ref` goes on the Flare component, and `swap` is called on the same `fx`. With the ref on nothing mounted, `update` is still called, at once, and the promise resolves `false`.

---

## What `swap` guarantees

- **`update` is called exactly once**, whatever happens to the animation: when the exit half ends, or at once when the element is unmounted or exiting.
- **Swaps queue.** One asked for while another runs waits for it, so a double tap flips twice rather than cutting the first turn short.
- **The promise resolves with whether the animation ran to its end.** It rejects, without calling `update`, only when the preset is a name that is not registered.

---

## Tuning the turn

`flip` defaults: `axis 'y'`, `angle 90`, `perspective 800`, `origin 'center'`, `fadeAtEdge true`, `duration 0.45`, `easing 'easeOutCubic'`.

- **`angle`** is the away rotation in degrees, in −180..180. 90 is edge-on, which is where a swap should change the content. A negative angle turns the other way.
- **`perspective`** is the viewing distance in pixels, at least 100. Smaller is more dramatic.
- **`fadeAtEdge`** fades the element out as it nears edge-on and keeps it hidden while its back faces the viewer, so mirrored content never shows. Leave it on for a swap.
- **`origin`** is `'center'`, `'press'` (the last press point on the element) or `{ x, y }` in 0..1 of its box. While a preset with an origin is the last one played, the wrapper sets `transformOrigin` on the element, over your own.

A swap is not scrubbed: it runs on its own clock even when the element has a `progress`.

On React DOM the same code works with `FlareDiv` or `FlareButton` from `@flare-engine/ui-fx/dom`, `useFlareFx<HTMLDivElement>()` for the ref type, and `onClick` in place of `onPress`.
