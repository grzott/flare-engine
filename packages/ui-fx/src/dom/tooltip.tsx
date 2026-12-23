import {
  type CSSProperties,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactNode,
  type RefObject,
  useId,
  useRef,
} from 'react';
import type { RectLike } from '../core/placement';
import type { PresetRef } from '../core/registry';
import { useHydrating } from '../runtime/hydrating';
import { ListRow } from '../runtime/list-rows';
import { useFlareContext } from '../runtime/provider-context';
import {
  type FlareTooltipProps,
  TOOLTIP_DEFAULTS,
  useTooltip,
  useTooltipPlace,
} from '../runtime/tooltip';
import { BodyPortal } from './body-portal';
import { FlareDiv } from './wrappers';

// Above whatever the page stacks: the largest z-index a browser takes.
const Z_INDEX = 2147483647;

// `dom.css` holds the same rule, under `[data-flare-tooltip-anchor]`.
const ANCHOR_STYLE: CSSProperties = { display: 'inline-block' };

// Where a fixed element shows. The width is the window's less a vertical scrollbar that takes
// room in it, which `innerWidth` counts: the client width of the scrolling element, which is the
// root, or the body of a page in quirks mode. A page without one is taken at the window's width.
//
// The height stays the window's. The root's client height does not follow the address bar of a
// phone's browser as it hides, which a fixed element and `innerHeight` do, so it would be short
// by the height of the bar. A horizontal scrollbar is therefore still counted as window.
function windowInto(out: RectLike): boolean {
  out.x = 0;
  out.y = 0;
  out.width = document.scrollingElement?.clientWidth || window.innerWidth;
  out.height = window.innerHeight;
  return true;
}

/**
 * `children` described by the element under `id`, or `null` when they are not one element that
 * can say so itself.
 */
function describedBy(children: ReactNode, id: string): ReactNode | null {
  if (!isValidElement<{ 'aria-describedby'?: string }>(children)) return null;
  if (children.type === Fragment) return null;
  const own = children.props['aria-describedby'];
  return cloneElement(children, { 'aria-describedby': own === undefined ? id : `${own} ${id}` });
}

interface BubbleProps {
  anchor: RefObject<HTMLElement | null>;
  id: string;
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
  const { anchor, id, content, side, align, offset, enter, exit, open, release } = props;
  const slot = useRef<HTMLDivElement>(null);
  const place = useTooltipPlace(anchor, slot, windowInto, side, align, offset);
  const style: CSSProperties = {
    position: 'fixed',
    zIndex: Z_INDEX,
    left: place?.x ?? 0,
    top: place?.y ?? 0,
    pointerEvents: 'none',
    visibility: place === null ? 'hidden' : undefined,
  };
  return (
    // The slot holds the place, so the presets move the bubble inside it, from where it rests.
    <div ref={slot} data-flare-tooltip={place?.side ?? side} style={style}>
      <ListRow isPresent={open} release={release}>
        <FlareDiv id={id} role="tooltip" enter={enter} exit={exit}>
          {content}
        </FlareDiv>
      </ListRow>
    </div>
  );
}

/**
 * Shows `content` in a bubble beside `children`, with no styling of its own.
 *
 * `children` are rendered in an inline-block `span`, the anchor, which takes the events of
 * `trigger`: by default a hover of `openDelay` seconds, not by a touch, or focus, which opens the
 * bubble at once. The bubble closes `closeDelay` seconds after the pointer leaves, when focus
 * leaves, and on Escape. A `'long-press'` opens it once a pointer has been down for `openDelay`.
 *
 * The bubble is a fixed element portalled into `document.body`, or into the overlay of the
 * nearest provider when that one has its own, as inside a modal. It sits `offset` pixels from the
 * `side` of the anchor, or from the opposite side when it overflows the window less there, and
 * slides along that side to stay in the window. It is placed when it opens and whenever the
 * tooltip renders, not when the page scrolls. It takes no pointer events.
 *
 * On a page a server rendered, the anchor is sent without a `style` attribute, which a strict
 * Content-Security-Policy would block, and is `inline-block` only once it has hydrated. The style
 * sheet `@flare-engine/ui-fx/dom.css` makes it so from the first paint, under
 * `[data-flare-tooltip-anchor]`.
 *
 * It has `role="tooltip"`, and while it is rendered `aria-describedby` names it: on `children`
 * when they are one element, which must pass the attribute on, and on the anchor otherwise. It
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
  const { overlay } = useFlareContext();
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  // A policy without `'unsafe-inline'` blocks a `style` attribute in served markup, and hydration
  // does not set it again. So the server sends none, and the render after hydration sets it.
  const hydrating = useHydrating();
  const { open, mounted, release, on } = useTooltip(trigger, true, openDelay, closeDelay);
  const described = mounted ? describedBy(children, id) : null;
  const Portal = overlay ?? BodyPortal;

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only listens to what reaches it from children, and Escape closes the bubble */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the click it hears is the one a key press on children makes */}
      <span
        ref={anchor}
        data-flare-tooltip-anchor=""
        style={hydrating ? undefined : ANCHOR_STYLE}
        aria-describedby={mounted && described === null ? id : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') on.pointerEnter();
        }}
        onPointerLeave={() => {
          on.pointerLeave();
          // A pointer that leaves while it is down comes up somewhere else.
          on.pressEnd();
        }}
        onFocus={on.focus}
        onBlur={on.blur}
        onPointerDown={on.pressStart}
        onPointerUp={on.pressEnd}
        onPointerCancel={on.pressEnd}
        onClick={on.press}
      >
        {described ?? children}
      </span>
      {mounted && (
        <Portal>
          <Bubble
            anchor={anchor}
            id={id}
            content={content}
            side={side}
            align={align}
            offset={offset}
            enter={enter}
            exit={exit}
            open={open}
            release={release}
          />
        </Portal>
      )}
    </>
  );
}
