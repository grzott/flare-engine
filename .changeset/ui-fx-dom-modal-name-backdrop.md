---
'@flare-engine/ui-fx': patch
---

`FlareModal` from `./dom` takes `aria-label`, `aria-labelledby` and `aria-describedby`, which it sets on its `<dialog>`, and `className`, which it sets on the element around its children. With the new `dismissOnBackdrop` a click on the backdrop closes the modal as Escape does: the exit plays, then `onClose` is called. `./dom` now exports a `FlareModalProps` of its own with these five optional props; the `FlareModalProps` and the `FlareModal` of `.` are unchanged (#1007).
