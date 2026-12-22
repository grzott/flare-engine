---
'@flare-engine/ui-fx': patch
---

On the web, the canvas of `FlareFxHost` now has a `z-index`, 2147483646, so a snapshot effect draws above page content that has a `z-index` of its own. Before, the canvas had none, and an element such as a header with `position: relative; z-index: 5` and a background covered the effect of anything inside it. The value is one below the toaster's stack and the tooltip's bubble of `./dom`, which keep 2147483647.

`FlareFxHost` on the web takes a new optional `zIndex` prop that replaces the default, at mount and when it changes, and the host a `FlareModal` mounts under it gets the same value. The canvas also carries the attribute `data-flare-fx`, to select it by. The React Native host is unchanged and takes no `zIndex`.

A page that relied on its own positive `z-index` drawing over the effects now has to give the host a lower `zIndex` (#1016).
