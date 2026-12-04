---
'@flare-engine/ui': patch
---

**Docs:** the `LayoutChild.basis` JSDoc said `basis` is ignored when `grow > 0`. It is not:
`resolveLayout` sizes a child at `basis` plus its `grow` share of the leftover main-axis space, as
CSS flex-grow does. The JSDoc now says so. `resolveLayout` itself is unchanged.
