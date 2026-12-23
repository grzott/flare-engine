import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import type { FlareElementOptions } from '../runtime/element';
import {
  createFlareComponent,
  createFlarePressable,
  type FlareComponent,
} from './create-flare-component';

/**
 * A `View` with the Flare element options. It reads the press point from `onTouchStart`, and on
 * react-native-web from `onPointerDown`.
 */
export const FlareView: FlareComponent<typeof View> = /* @__PURE__ */ createFlareComponent(View);

/** A `Text` with the Flare element options. */
export const FlareText: FlareComponent<typeof Text> = /* @__PURE__ */ createFlareComponent(Text);

/** An `Image` with the Flare element options. */
export const FlareImage: FlareComponent<typeof Image> = /* @__PURE__ */ createFlareComponent(Image);

/** A `Pressable` with the Flare element options. It reads the press point from `onPressIn`. */
// Annotated because `Pressable` is a value of an anonymous type: left inferred, the declaration
// build spells that type out with the installed React Native's `RefAttributes<View>`, which under
// the generated types names the component and not the mounted view (#939).
export const FlarePressable: FlareComponent<typeof Pressable> =
  /* @__PURE__ */ createFlarePressable(Pressable);

export type FlareButtonProps = ComponentPropsWithRef<typeof Pressable> &
  FlareElementOptions & {
    /** Rendered as an unstyled `Text`, in place of `children`. */
    label?: string;
  };

/** A `FlarePressable` that can take its content as a `label`. With `exitOn="press"` a press plays `exit`. */
export function FlareButton({ label, children, ...rest }: FlareButtonProps): ReactNode {
  return (
    <FlarePressable {...rest}>
      {label === undefined ? children : <Text>{label}</Text>}
    </FlarePressable>
  );
}
