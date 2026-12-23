---
'@flare-engine/pathfinding': patch
---

`createGrid` stores `defaultCost` the way `setCost` stores a cost: cut to an integer and held to 0..255. The value used to be written to the byte grid as it was, so it wrapped: `defaultCost: 256` made every cell 0, a fully blocked grid on which `findPath` returns `null`, and 300 became 44. Both are now 255. A cost below 1 still blocks, as `setCost` has it.

`createGrid` also throws its `RangeError` for a `width` or `height` that comes to no cells once cut to an integer: a fraction below 1, `NaN` or `Infinity`. Those passed the check, which read the value before it was cut, and returned a grid 0 wide or 0 high with no cells. 0 and negative sizes threw before and still do.

<!-- symbols-ok: RangeError, NaN, Infinity -->
