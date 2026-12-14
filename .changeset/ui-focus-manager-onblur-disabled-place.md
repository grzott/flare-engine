---
'@flare-engine/ui': patch
---

**Fixed:** two `createFocusManager` behaviours.

- A focused node that unregisters now gets its `onBlur`. `unregister(id)` and the disposer
  `register` returns used to remove the node without calling it. `onBlur` runs once, before
  subscribers are notified; with `refocusOnUnregister: true` it runs before the newly focused node's
  `onFocus`. Unregistering a node that is not focused calls nothing, as before.
- `next()` and `prev()` keep their place when the focused node is disabled. A focused node
  re-registered with `disabled: true` stays focused but leaves the navigation order, and both calls
  used to move focus to the first enabled node. They now step from the node's place in tab order
  (`tabIndex`, then registration order): `next()` to the first enabled node after it, `prev()` to
  the last enabled node before it, wrapping as they do from an enabled node. With no enabled node
  they clear focus, as before.
