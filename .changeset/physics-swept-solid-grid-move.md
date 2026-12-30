---
'@flare-engine/physics': patch
'@flare-engine/create': patch
---

`moveAndSlideSweptInto` is a swept version of `moveAndSlideInto` for a `SolidGrid`, and the `topdown` template now moves its player with it.

`moveAndSlideInto` tests each axis once, at its destination. A step longer than the grid's `tileSize` can therefore end on the far side of a wall, and a blocked axis keeps its old value, so a body can rest up to one step short of the wall. Its results are unchanged; its TSDoc, the package README, the API spec and the tilemap collision recipe now state this limit.

`moveAndSlideSweptInto` takes the same arguments and writes into the same `out` object. Each axis advances one tile at a time, by tile index, stops at the first blocked tile and ends touching that tile's edge, or the map edge on an `outside: 'solid'` grid. A move that meets nothing returns exactly `x + dx` and `y + dy`. The cost of a call grows with the tiles crossed, up to the grid's width or height, so a very large delta on an `outside: 'open'` grid returns at once. An axis whose delta is not finite is left unchanged. A body that starts inside a solid tile gets the single destination test of `moveAndSlideInto`, so it can still leave.

In an app made from the `topdown` template the player now stops touching a wall where it used to stop up to one frame's movement short of it. Its `tests/tilemap.test.ts` expects the contact position.
