import { type ComponentRef, type ReactNode, type Ref, useMemo } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

/** How far a capture reaches beyond its element on every side, in layout pixels (C36). */
export const CAPTURE_PADDING = 24;

/**
 * The view a native capture is taken of: `ref` goes to `captureView`. It is larger than its child
 * by `padding` on every side, so a shadow the child draws outside its own bounds is in the image,
 * and it is `collapsable={false}`, which `makeImageFromView` needs.
 *
 * The negative margin takes back what the padding adds, so the child is laid out where it would
 * be without the root. Touches in the padding fall through.
 */
export function FxCaptureRoot({
  children,
  ref,
  padding = CAPTURE_PADDING,
}: {
  children?: ReactNode;
  ref: Ref<ComponentRef<typeof View>>;
  padding?: number;
}): ReactNode {
  const style = useMemo(() => ({ padding, margin: -padding }), [padding]);
  return (
    <View ref={ref} collapsable={false} pointerEvents="box-none" style={style}>
      {children}
    </View>
  );
}

// As `FxCaptureRoot` at the default padding, and filling the view around it along that view's
// main axis. A parent that lays its children out in a row stretches the view around the root to
// its height, as it would the root alone, and only a root that grows and shrinks takes that
// height on.
const FILLING_ROOT = {
  padding: CAPTURE_PADDING,
  margin: -CAPTURE_PADDING,
  flexGrow: 1,
  flexShrink: 1,
} as const;

/**
 * For the one child of a view that has no layout style: the child is then laid out as that view
 * is. It takes on the height the view is stretched to in a row, and in a column, where the view
 * is as high as the child, nothing changes.
 */
export const FILLS_PARENT = { flexGrow: 1, flexShrink: 1 } as const;

/**
 * `FxCaptureRoot` inside a view that is transparent while `hidden` is 1. The capture is of the
 * root, so an element hidden this way is captured as it looks when shown: Android multiplies the
 * opacity of the captured view, and of every view below it, into the image, and that of a view
 * above it not.
 *
 * The outer view has no layout style of its own and lets touches through. Its opacity is only
 * ever 0 or 1, so Android never draws it through a layer of its own size, which would clip the
 * root's padding.
 */
export function FxHiddenCaptureRoot({
  children,
  ref,
  hidden,
  fills = false,
}: {
  children?: ReactNode;
  ref: Ref<ComponentRef<typeof View>>;
  /** A shared value: 1 hides the element. */
  hidden: { value: number };
  /** The outer view gets `FILLS_PARENT`. Defaults to `false`. */
  fills?: boolean;
}): ReactNode {
  const style = useAnimatedStyle(() => {
    'worklet';
    return { opacity: hidden.value === 1 ? 0 : 1 };
  }, [hidden]);
  return (
    <Animated.View pointerEvents="box-none" style={fills ? [FILLS_PARENT, style] : style}>
      <View ref={ref} collapsable={false} pointerEvents="box-none" style={FILLING_ROOT}>
        {children}
      </View>
    </Animated.View>
  );
}
