import {
  createButtonState,
  pressButton,
  releaseButton,
  resetButtonFrame,
  type VirtualButtonState,
} from '@flare-engine/input';
import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import type { ViewStyle } from 'react-native';
import { StyleSheet, View } from 'react-native';

/** Props for the `<VirtualButton>` component. */
export interface VirtualButtonProps {
  /** Called on each state change. */
  onStateChange?: (state: VirtualButtonState) => void;
  /** Style applied to the button. */
  style?: ViewStyle;
  /** Button label / overlay content. */
  children?: React.ReactNode;
}

/**
 * VirtualButton — an on-screen button overlay component.
 *
 * Uses raw `onTouchStart`/`onTouchEnd`, so press and release fire regardless
 * of which ancestor holds the RN responder. In a browser, where each touch goes
 * to the element under it, that lets it be pressed while a `<VirtualJoystick>`
 * is held.
 *
 * On Android it cannot be: React Native sends every finger of a gesture to the
 * view under the first one. While another finger holds the stick or the
 * canvas, a press on the button is not reported. While the button is held, a
 * finger that lands on the stick or the canvas presses it again, and lifting
 * either finger releases it.
 */
export function VirtualButton({
  onStateChange,
  style,
  children,
}: VirtualButtonProps): React.ReactElement {
  const stateRef = useRef<VirtualButtonState>(createButtonState());

  const handlePress = useCallback(() => {
    resetButtonFrame(stateRef.current);
    pressButton(stateRef.current);
    onStateChange?.(stateRef.current);
  }, [onStateChange]);

  const handleRelease = useCallback(() => {
    resetButtonFrame(stateRef.current);
    releaseButton(stateRef.current);
    onStateChange?.(stateRef.current);
  }, [onStateChange]);

  const onStateChangeRef = useRef(onStateChange);
  useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);

  // No touch end reaches a view removed while it is pressed.
  useEffect(
    () => () => {
      const state = stateRef.current;
      if (!state.isPressed) return;
      resetButtonFrame(state);
      releaseButton(state);
      onStateChangeRef.current?.(state);
    },
    [],
  );

  return (
    <View
      style={[styles.button, style]}
      onTouchStart={handlePress}
      onTouchEnd={handleRelease}
      onTouchCancel={handleRelease}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
