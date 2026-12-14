import {
  type ComponentRef,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactNode,
  type RefObject,
  useRef,
} from 'react';
import { Platform, type PointerEvent, Text, View } from 'react-native';
import type { PresetRef } from '../core/registry';
import { ListRow } from '../runtime/list-rows';
import { useFlareContext } from '../runtime/provider-context';
import {
  type FlareTooltipProps,
  measureInto,
  TOOLTIP_DEFAULTS,
  useTooltip,
  useTooltipPlace,
} from '../runtime/tooltip';
import { FlareView } from './wrappers';

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

// A view stretches across its parent by default. The bubble is placed against what is shown.
const ANCHOR_STYLE = { alignSelf: 'flex-start' } as const;

/**
 * `children` with `hint` as their accessibility hint, or `null` when they are not one element
 * that can take it, or have a hint already.
 */
function hinted(children: ReactNode, hint: string): ReactNode | null {
  if (!isValidElement<{ accessibilityHint?: string }>(children)) return null;
  if (children.type === Fragment || children.props.accessibilityHint !== undefined) return null;
  return cloneElement(children, { accessibilityHint: hint });
}

interface BubbleProps {
  anchor: RefObject<ComponentRef<typeof View> | null>;
  content: ReactNode;
  side: NonNullable<FlareTooltipProps['side']>;
  align: NonNullable<FlareTooltipProps['align']>;
  offset: number;
  enter: PresetRef;
  exit: PresetRef;
  open: boolean;
  release(): void;
}

function Bubble(props: BubbleProps): ReactNode {
  const { anchor, content, side, align, offset, enter, exit, open, release } = props;
  const layer = useRef<ComponentRef<typeof View>>(null);
  const slot = useRef<ComponentRef<typeof View>>(null);
  // The layer is both the space the slot is laid out in and the room the bubble has.
  const place = useTooltipPlace(
    anchor,
    slot,
    (out) => measureInto(layer.current, out),
    side,
    align,
    offset,
  );
  return (
    <View ref={layer} style={FILL} pointerEvents="none">
      {/* The slot holds the place, so the presets move the bubble inside it, from where it rests. */}
      <View
        ref={slot}
        style={{
          position: 'absolute',
          left: place?.x ?? 0,
          top: place?.y ?? 0,
          opacity: place === null ? 0 : 1,
        }}
      >
        <ListRow isPresent={open} release={release}>
          <FlareView enter={enter} exit={exit}>
            {typeof content === 'string' || typeof content === 'number' ? (
              <Text>{content}</Text>
            ) : (
              content
            )}
          </FlareView>
        </ListRow>
      </View>
    </View>
  );
}

/**
 * Shows `content` in a bubble beside `children`, with no styling of its own. Content that is a
 * string or a number is put in a `Text`.
 *
 * `children` are rendered in a `View`, the anchor, which is `collapsable={false}`, hugs them
 * (`alignSelf: 'flex-start'`), and takes the events of `trigger` without becoming the responder,
 * so a pressable inside it still gets its press. By default the bubble opens once a touch has
 * been held for `openDelay` seconds, and closes `closeDelay` seconds after it ends. On
 * react-native-web the default is a hover of `openDelay`, not by a touch, or focus, which opens
 * it at once, and Escape closes it.
 *
 * The bubble is drawn in the overlay layer of the nearest `FlareProvider`, and in place, as an
 * absolute fill of the anchor's parent, without one. A modal covers the layer of a provider
 * outside it, so a modal takes a provider of its own. The bubble sits `offset` pixels from the
 * `side` of the anchor, or from the opposite side when it overflows the layer less there, and
 * slides along that side to stay in the layer. Both are measured with `getBoundingClientRect()`
 * when the bubble opens and whenever the tooltip renders, not when the anchor scrolls. The bubble
 * takes no touches.
 *
 * Content that is a string is also the `accessibilityHint`: of `children` when they are one
 * element without a hint, which must pass the prop on, and of the anchor otherwise. The bubble
 * plays `enter` when it opens and `exit` before it is removed.
 */
export function FlareTooltip({
  content,
  children,
  side = TOOLTIP_DEFAULTS.side,
  align = TOOLTIP_DEFAULTS.align,
  offset = TOOLTIP_DEFAULTS.offset,
  trigger = TOOLTIP_DEFAULTS.trigger,
  enter = TOOLTIP_DEFAULTS.enter,
  exit = TOOLTIP_DEFAULTS.exit,
  openDelay = TOOLTIP_DEFAULTS.openDelay,
  closeDelay = TOOLTIP_DEFAULTS.closeDelay,
}: FlareTooltipProps): ReactNode {
  const { overlay: Overlay } = useFlareContext();
  const web = Platform.OS === 'web';
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const { open, mounted, release, on } = useTooltip(trigger, web, openDelay, closeDelay);
  const hint = typeof content === 'string' ? content : undefined;
  const withHint = hint === undefined ? null : hinted(children, hint);

  const pressUp = (): void => {
    on.pressEnd();
    on.press();
  };
  // A mouse sends no touches, so react-native-web reads the press from the pointer instead.
  const pressHandlers = web
    ? { onPointerDown: on.pressStart, onPointerUp: pressUp, onPointerCancel: on.pressEnd }
    : { onTouchStart: on.pressStart, onTouchEnd: pressUp, onTouchCancel: on.pressEnd };

  const bubble = mounted ? (
    <Bubble
      anchor={anchor}
      content={content}
      side={side}
      align={align}
      offset={offset}
      enter={enter}
      exit={exit}
      open={open}
      release={release}
    />
  ) : null;

  return (
    <>
      <View
        ref={anchor}
        collapsable={false}
        style={ANCHOR_STYLE}
        accessibilityHint={withHint === null ? hint : undefined}
        onPointerEnter={(event: PointerEvent) => {
          if (event.nativeEvent.pointerType !== 'touch') on.pointerEnter();
        }}
        onPointerLeave={on.pointerLeave}
        onFocus={on.focus}
        onBlur={on.blur}
        {...pressHandlers}
      >
        {withHint ?? children}
      </View>
      {Overlay === null || bubble === null ? bubble : <Overlay>{bubble}</Overlay>}
    </>
  );
}
