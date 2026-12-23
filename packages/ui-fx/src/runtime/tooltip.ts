import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
// From the `core` entry and not `core/presets`: the built declaration chunks follow this edge.
import type { FadePreset, PresetCommon } from '../core';
import {
  type Placement,
  type PlacementOptions,
  placeFloatingInto,
  type RectLike,
} from '../core/placement';
import { fade } from '../core/presets';
import type { PresetRef } from '../core/registry';

/** What opens a tooltip. `'auto'` is hover and focus on the web, and a long press on native. */
export type TooltipTrigger = 'auto' | 'press' | 'long-press' | 'hover' | 'focus';

export interface FlareTooltipProps {
  /** What the bubble shows. */
  content: ReactNode;
  /** What the tooltip is about: the bubble is placed against the box around it. */
  children?: ReactNode;
  /** The side of the anchor the bubble sits on, unless it fits better opposite. Defaults to `'top'`. */
  side?: PlacementOptions['side'];
  /** Where the bubble sits along that side. Defaults to `'center'`. */
  align?: PlacementOptions['align'];
  /** Pixels between the anchor and the bubble. Defaults to 8. */
  offset?: number;
  /** What opens the bubble. Defaults to `'auto'`. */
  trigger?: TooltipTrigger;
  /** Played by the bubble when it opens. Defaults to `fade()`. */
  enter?: PresetRef;
  /** Played by the bubble when it closes, before it is removed. Defaults to `fade()`. */
  exit?: PresetRef;
  /** Seconds a hover lasts, or a long press is held, before the bubble opens. Defaults to 0.4. */
  openDelay?: number;
  /** Seconds the bubble stays once the hover or the long press has ended. Defaults to 0.1. */
  closeDelay?: number;
}

export const TOOLTIP_DEFAULTS: {
  readonly side: 'top';
  readonly align: 'center';
  readonly offset: 8;
  readonly trigger: 'auto';
  readonly enter: FadePreset & PresetCommon;
  readonly exit: FadePreset & PresetCommon;
  readonly openDelay: 0.4;
  readonly closeDelay: 0.1;
} = {
  side: 'top',
  align: 'center',
  offset: 8,
  trigger: 'auto',
  enter: /* @__PURE__ */ fade(),
  exit: /* @__PURE__ */ fade(),
  openDelay: 0.4,
  closeDelay: 0.1,
} as const satisfies Omit<FlareTooltipProps, 'content'>;

/** What every tooltip asks of the solver, besides its own side, align and offset. */
export const TOOLTIP_PLACEMENT: {
  readonly padding: 8;
  readonly flip: true;
  readonly shift: true;
  readonly arrow: 0;
} = {
  padding: 8,
  flip: true,
  shift: true,
  arrow: 0,
} as const satisfies Omit<PlacementOptions, 'side' | 'align' | 'offset'>;

/** What happened on the anchor. Each one acts only under a trigger that listens for it. */
export interface TooltipIntents {
  pointerEnter(): void;
  pointerLeave(): void;
  focus(): void;
  blur(): void;
  /** A finger or a button went down on the anchor. */
  pressStart(): void;
  /** It came up, or the press was cancelled. */
  pressEnd(): void;
  /** A press was completed. */
  press(): void;
}

export interface TooltipHandle {
  /** Whether the bubble is asked for. It is `false` while the bubble exits. */
  open: boolean;
  /** Whether the bubble is rendered: while it is open, and until its exit has released it. */
  mounted: boolean;
  /** Removes a bubble that has exited. It does nothing for one that is open. */
  release(): void;
  on: TooltipIntents;
}

type Phase = 'closed' | 'open' | 'closing';

const close = (phase: Phase): Phase => (phase === 'open' ? 'closing' : phase);

/**
 * Whether a tooltip's bubble shows, from what happens on its anchor. A hover opens it after
 * `openDelay` seconds and its end closes it after `closeDelay`. A long press does the same, from
 * the press going down to its coming up. Focus opens it at once and blur closes it at once. A
 * press toggles it. `web` says which of them `'auto'` stands for.
 *
 * Where there is a `document`, Escape closes an open bubble.
 */
export function useTooltip(
  trigger: TooltipTrigger,
  web: boolean,
  openDelay: number,
  closeDelay: number,
): TooltipHandle {
  const [phase, setPhase] = useState<Phase>('closed');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  /** Opens or closes the bubble in `seconds`, in place of whatever was asked before. */
  const request = useCallback(
    (open: boolean, seconds: number) => {
      cancel();
      const apply = (): void => {
        timer.current = null;
        setPhase(open ? 'open' : close);
      };
      if (seconds > 0) timer.current = setTimeout(apply, seconds * 1000);
      else apply();
    },
    [cancel],
  );

  useEffect(() => cancel, [cancel]);

  const open = phase === 'open';
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') request(false, 0);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, request]);

  const release = useCallback(() => {
    setPhase((current) => (current === 'closing' ? 'closed' : current));
  }, []);

  const on = useMemo<TooltipIntents>(() => {
    const auto = trigger === 'auto';
    const hover = trigger === 'hover' || (auto && web);
    const focus = trigger === 'focus' || (auto && web);
    const longPress = trigger === 'long-press' || (auto && !web);
    return {
      pointerEnter() {
        if (hover) request(true, openDelay);
      },
      pointerLeave() {
        if (hover) request(false, closeDelay);
      },
      focus() {
        if (focus) request(true, 0);
      },
      blur() {
        if (focus) request(false, 0);
      },
      pressStart() {
        if (longPress) request(true, openDelay);
      },
      pressEnd() {
        if (longPress) request(false, closeDelay);
      },
      press() {
        if (trigger !== 'press') return;
        cancel();
        setPhase((current) => (current === 'open' ? 'closing' : 'open'));
      },
    };
  }, [trigger, web, openDelay, closeDelay, request, cancel]);

  return { open, mounted: phase !== 'closed', release, on };
}

interface Measurable {
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

const isMeasurable = (node: unknown): node is Measurable =>
  typeof node === 'object' &&
  node !== null &&
  'getBoundingClientRect' in node &&
  typeof node.getBoundingClientRect === 'function';

/** Writes the box of `node`, in window coordinates, into `out`. `false` when it has none to give. */
export function measureInto(node: unknown, out: RectLike): boolean {
  if (!isMeasurable(node)) return false;
  const rect = node.getBoundingClientRect();
  out.x = rect.left;
  out.y = rect.top;
  out.width = rect.width;
  out.height = rect.height;
  return true;
}

/** Where a bubble goes: its top left, counted from the top left of its viewport. */
export interface TooltipPlace {
  x: number;
  y: number;
  /** The side of the anchor it is on, which is not the one asked for after a flip. */
  side: PlacementOptions['side'];
}

// A measurement is synchronous, so every tooltip shares these.
const ANCHOR: RectLike = { x: 0, y: 0, width: 0, height: 0 };
const BUBBLE: RectLike = { x: 0, y: 0, width: 0, height: 0 };
const VIEWPORT: RectLike = { x: 0, y: 0, width: 0, height: 0 };
const OPTIONS: PlacementOptions = { ...TOOLTIP_PLACEMENT, side: 'top', align: 'center', offset: 0 };
const PLACED: Placement = { x: 0, y: 0, side: 'top', arrowOffset: 0 };

/** What a place was computed from. */
interface PlacedFrom {
  anchor: RectLike;
  viewport: RectLike;
  side: PlacementOptions['side'];
  align: PlacementOptions['align'];
  offset: number;
  width: number;
  height: number;
}

const sameRect = (a: RectLike, b: RectLike): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * The place of a mounted bubble against its anchor, or `null` before the first measurement. It
 * is kept while the anchor, the viewport, `side`, `align` and `offset` are what it was computed
 * from, and the bubble's width and height are each within one layout pixel of the size it was
 * computed from.
 *
 * It is measured in a layout effect after every render of the bubble, so the first place is in
 * the same paint as the bubble: `anchor` and `bubble` through `getBoundingClientRect()`, and the
 * viewport, in the same window coordinates, by `viewport`. The bubble must be measurable where
 * no preset moves it, so `bubble` is the element around the animated one.
 */
export function useTooltipPlace(
  anchor: { readonly current: unknown },
  bubble: { readonly current: unknown },
  viewport: (out: RectLike) => boolean,
  side: PlacementOptions['side'],
  align: PlacementOptions['align'],
  offset: number,
): TooltipPlace | null {
  const [place, setPlace] = useState<TooltipPlace | null>(null);
  const placedFrom = useRef<PlacedFrom | null>(null);

  useLayoutEffect(() => {
    if (!measureInto(anchor.current, ANCHOR) || !measureInto(bubble.current, BUBBLE)) return;
    if (!viewport(VIEWPORT)) return;
    // Storing a place renders the bubble, which measures it again. Android lays views out on
    // whole pixels, so a bubble can measure a pixel larger at one place than at the next, and
    // two places would then store each other for ever. The size compared with is the one the
    // place was computed from, not the last one measured, so a bubble that grows by less than
    // a pixel at a time is still placed again.
    const from = placedFrom.current;
    if (
      from !== null &&
      from.side === side &&
      from.align === align &&
      from.offset === offset &&
      sameRect(from.anchor, ANCHOR) &&
      sameRect(from.viewport, VIEWPORT) &&
      Math.abs(from.width - BUBBLE.width) <= 1 &&
      Math.abs(from.height - BUBBLE.height) <= 1
    ) {
      return;
    }
    placedFrom.current = {
      anchor: { ...ANCHOR },
      viewport: { ...VIEWPORT },
      side,
      align,
      offset,
      width: BUBBLE.width,
      height: BUBBLE.height,
    };
    OPTIONS.side = side;
    OPTIONS.align = align;
    OPTIONS.offset = offset;
    placeFloatingInto(ANCHOR, BUBBLE.width, BUBBLE.height, VIEWPORT, OPTIONS, PLACED);
    setPlace({ x: PLACED.x - VIEWPORT.x, y: PLACED.y - VIEWPORT.y, side: PLACED.side });
  });

  return place;
}
