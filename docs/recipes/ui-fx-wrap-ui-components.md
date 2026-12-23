# Animate `@flare-engine/ui` components with `FlareView`

How to give a `@flare-engine/ui` `Button` or `Panel` an enter, a press pose and a snapshot effect, by wrapping it in a `FlareView` rather than passing it to `createFlareComponent`.

---

## Why a wrapper and not `createFlareComponent`

`createFlareComponent(C)` needs `C` to pass its `ref` **and** the host props it is given on to one host view: `style`, `pointerEvents`, `onLayout`, the touch handlers and the accessibility props. The `@flare-engine/ui` components take a `ref`, but they pass on only the props they declare, so the factory's `onTouchStart`, `onLayout` and exit props would be dropped.

A `FlareView` around the component has none of those limits. It is the host view: it reads the press point from its own `onTouchStart` (on react-native-web from `onPointerDown`), which fires for touches on its children too, and it is what a snapshot effect captures.

---

## Enter, press pose and a burst

```tsx
import { Button, Panel } from '@flare-engine/ui';
import { FlareView, useFlareFx } from '@flare-engine/ui-fx';
import { press, shatter, slide } from '@flare-engine/ui-fx/core';
import { type ReactNode, useState } from 'react';

const rewardEnter = slide({ from: 'bottom', distance: 32 });
const pressed = press({ scale: 0.97 });
const burst = shatter({ fragment: { count: 32 } });

export function RewardCard({ onClaimed }: { onClaimed(): void }): ReactNode {
  const fx = useFlareFx();
  const [claimed, setClaimed] = useState(false);
  if (claimed) return null;

  const claim = (): void => {
    onClaimed();
    // Resolves once the effect has ended, whether it ran to its end or not.
    fx.play(burst).then(() => setClaimed(true));
  };

  return (
    <FlareView ref={fx.ref} enter={rewardEnter} press={pressed}>
      <Panel variant="elevated">
        <Button label="Claim reward" onPress={claim} />
      </Panel>
    </FlareView>
  );
}
```

What each part does:

- **`enter`** plays when the `FlareView` mounts.
- **`press`** is blended in while a finger is down anywhere inside the `FlareView`, the `Button` included, and out when it lifts. It does not consume the touch: `Button` still gets its `onPress`.
- **`fx.play(burst)`** plays the preset in the exit direction. `shatter` breaks around `'press'` by default, and a `play()` uses the last press point on the `FlareView`, so the card breaks from where the button was tapped.
- **Unmount it yourself.** `play()` is not an exit: it does not remove the element, and a snapshot preset leaves it hidden once the overlay has taken over. The `claimed` state above is what takes the card out of the tree.

`shatter` is a snapshot preset. Under a `FlareFxHost` (see the [ui-fx quickstarts](https://github.com/grzott/flare-engine/blob/main/packages/ui-fx/README.md#quickstarts)) the card is captured and the shards are drawn on the overlay; without one `play()` runs the preset's live fallback, a 0.15 s fade, and still resolves.

---

## Layout under a host

Under a `FlareFxHost` on native, every Flare component is rendered inside two more views. The inner one is the one that is captured: it is `collapsable={false}`, lets touches through, and is larger than the component by 24 px on every side with a negative margin of the same size. The outer one lets touches through too, and hides the component until its enter plays and while an effect draws in its place.

When the parent sizes or places the `FlareView`, the outer view takes the styles that do it and the other two fill it. That is when its style has a `flex` or `flexGrow` above 0, `position: 'absolute'`, or a percent `width` or `height`. With a percent `width` and no `height`, the outer and the inner view are also rows, so the outer view is as high as its content.

A `FlareView` that is not sized or placed that way, but whose style sets its width or where it stands, gives the outer view the keys that do. Those keys are `alignSelf`, `flexShrink`, `flexBasis`, the margins, `width`, `minWidth`, `maxWidth`, `position`, the insets (`top`, `right`, `bottom`, `left`, `start`, `end` and the `inset*` keys), `zIndex` and `display`, and one of them is enough. The component keeps its height and the rest of its style, and the inner view and the component shrink with the outer one without growing. A `FlareView` with none of those keys keeps its whole style, and the outer view is as large as the component.

The component so has no margin and no inset of its own inside the captured view. A snapshot effect is drawn as if the component stood 24 px from the left and the top of that view, so a margin the component kept would shift the effect by the margin. A `zIndex` is on the outer view for the same reason a margin is: there it orders the component among its siblings.

Two cases in a row are not laid out as on a plain `View`:

- A `FlareView` with no height of its own that its parent does not size or place is as high as its content, where a `View` is stretched to the height of the row. `alignSelf: 'stretch'` does not stretch it either. Give it a `height`.
- A `FlareView` with a `flex` or `flexGrow` above 0 and no height of its own is stretched to the height of the row, also when the row centres its children and has a set height, where a `View` is as high as its content and centred.

Without a host, and on react-native-web, nothing is rendered around the component.

---

## An exit on press

`exitOn="press"` needs a host component that calls `onPress`. A `View` never does, so on a `FlareView` it has no effect. Use `FlarePressable` or `FlareButton` for a press-to-dismiss control, or drive the wrapper with `play()` as above.
