---
'@flare-engine/ui-fx': patch
---

`./dom` no longer puts a `style` attribute of its own in the markup a server sends, where a Content-Security-Policy without `'unsafe-inline'` blocks it and hydration does not set it again. The anchor of a `FlareTooltip`, and the `<dialog>` of a `FlareModal` that is visible from the first render, now get their style from script in the render after the page has hydrated. One thing looks different: the anchor of a server-rendered tooltip is `inline` until the page has hydrated, where before it was `inline-block` from the first byte. The new export `@flare-engine/ui-fx/dom.css` holds that rule, under the new `data-flare-tooltip-anchor` attribute of the anchor, for a page that wants it from the first paint; it is optional. A component that mounts in the browser is styled from its first render, as before.

On the web, `captureView` from `./fx` now resolves `null` for a capture with no visible pixel, so the snapshot preset plays its live fallback. Before, the overlay took the element over with the blank capture and the element vanished with neither its effect nor its fallback, as it did under a policy whose `img-src` has no `data:`. A capture is read once to tell, and a development warning names the cause.

The README has a new section with the policy each web entry runs under, and the end-to-end run serves its React DOM pages under those two policies (#1014).
