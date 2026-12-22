---
'@flare-engine/ui-fx': patch
---

A `FlareModal` from `./dom` that is visible when a server renders it no longer covers the page before it hydrates. Its `<dialog>` was served closed but with its inline layout styles, whose `display: flex` overrode the browser's `display: none` for a closed dialog: a transparent box filled the viewport and took every click until hydration. The `<dialog>` now gets its `style` only once it has been shown with `showModal()`, so it is served with none (#1012).
