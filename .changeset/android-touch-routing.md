---
'@flare-engine/react': patch
---

On Android a `VirtualButton`, a `VirtualJoystick` and the canvas of one `GameView` now take touches at the same time, in any order. Before, React Native sent every finger to the view under the first one, so a button did nothing while the stick or the canvas was held. A finger that lands on the stick while the canvas is held now moves the stick and no longer reaches `ctx.input`.

On Android and iOS `ctx.input` now reports positions on the canvas for a touch that lands on a child of `GameView`. Before, they counted from that child.
