---
'@flare-engine/ui-fx': patch
---

A toast of `./dom` is dismissed on time after an update that removes its focused control.

The countdown of a toast is paused while focus is inside it. When an update replaced the control that had focus, as an Undo button that shows "Restored" under the same id does, the toast never heard the focus leave. It stayed paused, and on the page, until something dismissed it. The countdown now runs after such an update, unless the pointer is over the toast.
