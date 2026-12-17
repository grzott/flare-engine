import { type ComponentRef, type ReactNode, type Ref, useMemo } from 'react';
import { View, type ViewStyle } from 'react-native';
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

// As `FxCaptureRoot` at the default padding.
const PLAIN_ROOT = { padding: CAPTURE_PADDING, margin: -CAPTURE_PADDING } as const;

// `PLAIN_ROOT`, filling the view around it along that view's main axis. A parent that lays its
// children out in a row stretches the view around the root to its height, as it would the root
// alone, and only a root that grows and shrinks takes that height on.
//
// A growing root is not free in a column. React Native keeps Yoga's legacy `StretchFlexBasis`
// behaviour: a view of no set height, asked how high it wants to be up to the space there is,
// becomes as high as that space when a child of it grows, where in CSS it would stay as high as
// its content. The view around a growing root is therefore as high as its parent allows, and a
// parent that centres it along a column has nothing left to centre.
const FILLING_ROOT = { ...PLAIN_ROOT, flexGrow: 1, flexShrink: 1 } as const;

// `PLAIN_ROOT` that gets no larger than the view around it, for a view that has the width of the
// element but not its height. It does not grow, so that view stays as high as the element.
const SHRINKING_ROOT = { ...PLAIN_ROOT, flexShrink: 1 } as const;

// `FILLING_ROOT` for a view that is a row with a set width and no set height. The root then grows
// along the width, and `StretchFlexBasis`, which acts along the main axis, leaves the height of
// the view around it to its content. The element grows along the root's width in the same way.
const ROW_ROOT = { ...FILLING_ROOT, flexDirection: 'row' } as const;

/**
 * How the root lies in an outer view that has a layout style: it grows and shrinks to fill it, it
 * only shrinks, or it fills it as a row.
 */
export type RootFlow = 'fills' | 'shrinks' | 'row';

const ROOT_OF = { fills: FILLING_ROOT, shrinks: SHRINKING_ROOT, row: ROW_ROOT } as const;

/**
 * For the one child of a view that has no layout style: the child is then laid out as that view
 * is, and takes on the height the view is stretched to in a row.
 *
 * Only for a view whose own height is set from outside, as a list's cell sets it. React Native
 * keeps Yoga's legacy `StretchFlexBasis` behaviour, under which a view of no set height that is
 * asked how high it wants to be becomes as high as the space there is when a child of it grows.
 */
export const FILLS_PARENT = { flexGrow: 1, flexShrink: 1 } as const;

/**
 * For the one child of a root that only shrinks: it gets no larger than the root, and keeps the
 * height it sets itself.
 */
export const SHRINKS_IN_PARENT = { flexShrink: 1 } as const;

/**
 * `FxCaptureRoot` inside a view that is transparent while `hidden` is 1. The capture is of the
 * root, so an element hidden this way is captured as it looks when shown: Android multiplies the
 * opacity of the captured view, and of every view below it, into the image, and that of a view
 * above it not.
 *
 * The outer view lets touches through. Its opacity is only ever 0 or 1, so Android never draws it
 * through a layer of its own size, which would clip the root's padding.
 *
 * With neither `placement` nor `fills` the outer view has no layout style and the root its padding
 * and margin alone, so the outer view is as large as the element. A root that grows makes an
 * outer view of no set height as high as its parent allows, through the legacy `StretchFlexBasis`
 * behaviour of Yoga that React Native keeps, so an element its parent centres along a column
 * would stand at the start. It grows only where the outer view is sized or placed from outside,
 * and `flow` says how it lies in such a view.
 *
 * The layers draw a capture as if the element stood at the padding from the left and the top of
 * the root. A margin or an inset the element had inside the root would put it farther in, and the
 * effect would be drawn shifted by it. So an element whose style has a margin, an inset or
 * another key that sets its width or where it stands gives those keys to the outer view through
 * `placement`, with a `flow` of `'shrinks'` where the parent does not size or place it.
 */
export function FxHiddenCaptureRoot({
  children,
  ref,
  hidden,
  placement = null,
  fills = false,
  flow = 'fills',
}: {
  children?: ReactNode;
  ref: Ref<ComponentRef<typeof View>>;
  /** A shared value: 1 hides the element. */
  hidden: { value: number };
  /**
   * The styles through which the parent sizes or places the element, or those that set its width
   * and where it stands. The outer view takes them, and the root lies in it as `flow` says.
   * Defaults to `null`.
   */
  placement?: ViewStyle | null;
  /** The outer view gets `FILLS_PARENT`, and the root fills it. Defaults to `false`. */
  fills?: boolean;
  /** Read only with a `placement` or `fills`. Defaults to `'fills'`. */
  flow?: RootFlow;
}): ReactNode {
  const style = useAnimatedStyle(() => {
    'worklet';
    return { opacity: hidden.value === 1 ? 0 : 1 };
  }, [hidden]);
  const laidOut = placement ?? (fills ? FILLS_PARENT : null);
  return (
    <Animated.View pointerEvents="box-none" style={laidOut === null ? style : [laidOut, style]}>
      <View
        ref={ref}
        collapsable={false}
        pointerEvents="box-none"
        style={laidOut === null ? PLAIN_ROOT : ROOT_OF[flow]}
      >
        {children}
      </View>
    </Animated.View>
  );
}
