---
'@flare-engine/ui-fx': patch
---

`toast()` takes an `assertive` option, and the `FlareToaster` of `./dom` announces its toasts from live regions that are in the document before any toast is.

`toast(message, { assertive: true })` is for an error, or anything else that should interrupt what a screen reader is reading. `ToastRecord` carries it as an optional `assertive` member. On native the toast's view gets `accessibilityLiveRegion="assertive"` in place of `"polite"`.

On `./dom`, `FlareToaster` now renders two elements beside its stack from its first render in the browser, whether or not it has a toast: `[data-flare-toast-region="polite"]` with `role="status"` and `[data-flare-toast-region="assertive"]` with `role="alert"`. They are in `document.body`, or in the modal's dialog for a toaster inside a `FlareModal`, fixed, one pixel in size and clipped, and they take no pointer events. The text of a toast's message is written into the assertive one when the toast is `assertive` and into the polite one otherwise, when the toast shows and each time it is updated, and is removed when the toast is dismissed. Before, each toast was its own `role="status"` element and entered the document together with its text.

What this changes for a page that already has a `FlareToaster` from `./dom`:

- A toast element no longer has `role="status"`. A selector or a test that finds a toast by that role now finds the polite region, which holds the same text but not the toast's markup.
- The two region elements are in the document for as long as the toaster is mounted. The stack, `[data-flare-toaster]`, is still there only while a toast is.
- The region holds the message's text only: the pieces of text in it, joined by spaces. A message with no text, such as an image alone, is not announced.

The countdown of a toast on `./dom` now also pauses while keyboard focus is inside the toast, as it does while the pointer is over it. It runs on only when neither holds: the pointer leaving does not restart it while focus is still inside, nor does focus leaving while the pointer is still over the toast.
