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
 * `scrollbar-gutter: stable`, so the width stays the scrollbar's and the page does not get wider; a
 * browser that does not keep the gutter then gets the width as padding. In Chromium the gutter makes
 * `vw` units smaller, which the README names. All of it is set from script, on the element's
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
  const viewport = root.clientWidth;
  const before = root.getBoundingClientRect();
  const left = before.left + window.scrollX;
  style.setProperty('overflow-x', 'hidden');
  style.setProperty('overflow-y', 'hidden');
  if (root.clientWidth <= viewport) return;
  // A page that keeps a gutter already, perhaps on both edges, has its own.
  if (!getComputedStyle(root).getPropertyValue('scrollbar-gutter').startsWith('stable')) {
    style.setProperty('scrollbar-gutter', 'stable');
  }
  // The box says whether the gutter is kept, not `clientWidth`, which grows in Chromium either way.
  // The box of a page that has a set width and is centred moves instead of growing.
  const after = root.getBoundingClientRect();
  if (after.width === before.width && after.left + window.scrollX === left) return;
  const freed = root.clientWidth - viewport;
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
  if (hadAttribute || root.style.length > 0) return;
  // Read before it is removed: Chromium and WebKit write an attribute that only script has set
  // when it is first read, and removing it before that leaves `style=""` behind.
  if (root.getAttribute('style') !== null) root.removeAttribute('style');
}
