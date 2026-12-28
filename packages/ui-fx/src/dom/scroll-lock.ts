// The longhands, not `overflow`: a page that set one of the two inline gets that one back.
const PROPERTIES = ['overflow-x', 'overflow-y', 'scrollbar-gutter', 'padding-right'] as const;

type Property = (typeof PROPERTIES)[number];

/** How many modals hold the lock. The page's styles are kept by the first and put back by the last. */
let locks = 0;
let hadAttribute = false;
const values = new Map<Property, string>();
const priorities = new Map<Property, string>();

function putBack(style: CSSStyleDeclaration, property: Property): void {
  const value = values.get(property);
  if (value === undefined || value === '') style.removeProperty(property);
  else style.setProperty(property, value, priorities.get(property));
}

/**
 * Stops the page from scrolling, until `unlockPageScroll()` has been called as many times as this.
 *
 * The root element gets `overflow-x: hidden` and `overflow-y: hidden`, which keeps the scroll
 * position. Where that takes away a scrollbar that had a width, it also gets
 * `scrollbar-gutter: stable`, so the width stays the scrollbar's and nothing moves; a browser
 * without that property gets the width as padding. All of it is set from script, on the element's
 * `style`, which no Content-Security-Policy blocks.
 */
export function lockPageScroll(): void {
  if (locks++ > 0) return;
  const root = document.documentElement;
  const style = root.style;
  hadAttribute = root.hasAttribute('style');
  for (const property of PROPERTIES) {
    values.set(property, style.getPropertyValue(property));
    priorities.set(property, style.getPropertyPriority(property));
  }
  const width = root.clientWidth;
  style.setProperty('overflow-x', 'hidden');
  style.setProperty('overflow-y', 'hidden');
  if (root.clientWidth <= width) return;
  style.setProperty('scrollbar-gutter', 'stable');
  const freed = root.clientWidth - width;
  if (freed <= 0) return;
  putBack(style, 'scrollbar-gutter');
  const padding = Number.parseFloat(getComputedStyle(root).paddingRight) || 0;
  style.setProperty('padding-right', `${padding + freed}px`);
}

/**
 * Gives up one hold on the page's scroll. The last one puts back the inline styles the root
 * element had before the first, and leaves it without a `style` attribute if it had none.
 */
export function unlockPageScroll(): void {
  if (locks === 0 || --locks > 0) return;
  const root = document.documentElement;
  for (const property of PROPERTIES) putBack(root.style, property);
  if (!hadAttribute && root.style.length === 0) root.removeAttribute('style');
}
