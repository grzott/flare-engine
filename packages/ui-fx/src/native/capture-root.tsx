import { type ReactNode, type Ref, useMemo } from 'react';
import { View } from 'react-native';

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
  ref: Ref<View>;
  padding?: number;
}): ReactNode {
  const style = useMemo(() => ({ padding, margin: -padding }), [padding]);
  return (
    <View ref={ref} collapsable={false} pointerEvents="box-none" style={style}>
      {children}
    </View>
  );
}
