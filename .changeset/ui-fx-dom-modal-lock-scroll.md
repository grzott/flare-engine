---
'@flare-engine/ui-fx': patch
---

`FlareModal` of `./dom` takes `lockScroll`, which keeps the page behind the modal from scrolling. A modal `<dialog>` makes the page behind it inert, but the page still scrolls by wheel and keyboard. With `lockScroll` it does not, from when the modal shows until its exit has ended, whether the exit was asked for, the browser closed the dialog itself, or the modal unmounted first.

The lock is on the root element, `<html>`, and is set from script on `element.style`, which a strict Content-Security-Policy does not block. It sets `overflow-x: hidden` and `overflow-y: hidden`, which keeps the scroll position. Where that takes away a scrollbar that took up space, it also sets `scrollbar-gutter: stable`, so the space stays; in a browser that does not keep that space it sets the width as `padding-right` instead. In Chromium the kept space makes `vw` units smaller while the page is held, so what is sized in `vw` lays out again when the modal opens and when it has closed; the README says how to avoid that. Of several modals with `lockScroll`, the last to go releases the page, and the inline styles the root element had before the first are then put back.

`lockScroll` defaults to `false`, and without it the modal sets no style on the page, as before. The `FlareModal` of the `.` entry does not take it. Touch scrolling on a phone was not tested.
