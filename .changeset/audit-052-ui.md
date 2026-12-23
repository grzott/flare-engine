---
'@flare-engine/ui': patch
---

Two fixes: one to `List`, one to the keyboard focus driver.

- **`List` remounted the children after one that was removed or moved.** It wraps each child in a keyed fragment, and the key was the child's position, so the `key` you gave a child no longer identified it. Removing the first of three keyed children unmounted all three and mounted the last two again: they lost their state, ran their effects again, and a focused `Button` among them lost focus, because it left the focus manager and registered again. Swapping two keyed children remounted both. The wrapper now carries the child's own key, so removing a child unmounts that child only and a reorder moves the others without remounting them. Children without a `key` are still identified by position, as in any React list. So is a child that repeats the `key` of an earlier sibling, such as a separator reused between items: only the first child with a key is identified by it, so a list with repeated keys renders every child once and without a React key warning, as it did before.
- **Shift+Tab moved focus forward.** `createFocusKeyboardDriver` treats `Tab` as a next key and could not see a held key, so Shift+Tab did what `Tab` does. `FocusKeySource` has a new optional `isDown(code)`. When the source has it and `ShiftLeft` or `ShiftRight` is held as `Tab` is pressed, the driver moves to the previous node. `createKeyboard()` from `@flare-engine/input` has `isDown`, so a driver given one gets this with no change. A source with `wasPressed` only behaves as before. Shift changes `Tab` only, not the arrow keys or any other code in `next`.

<!-- symbols-ok: ShiftLeft, ShiftRight, Tab -->
