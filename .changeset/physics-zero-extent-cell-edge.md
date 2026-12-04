---
'@flare-engine/physics': patch
---

**Fixed:** a collider or rect with no extent on an axis — `AABB(0, 0)`, `AABB(0, h)`,
`CircleShape(0)`, a zero-width or zero-height `Rect` — whose coordinate on that axis is a multiple
of the 64-unit broadphase cell (0 included) is now placed in a cell. Previously it was placed in
none, so `CollisionWorld.step()` never paired it with a shape strictly around it, although
`shapeOverlap` reports that overlap, and `SpatialIndex.query` never returned it. A
`SpatialIndex.query` with such a rect likewise walked no cell and returned nothing; it now returns
the rects strictly around it. Bounds with extent on both axes occupy the same cells as before, and
exactly-touching shapes still do not collide.
