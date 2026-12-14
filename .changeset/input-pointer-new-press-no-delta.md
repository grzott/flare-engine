---
'@flare-engine/input': patch
---

**Fixed:** a new press no longer adds to `Pointer.delta`. `pointerDown` on a pointer that was not
down used to add the distance from the pointer's previous position (where the last gesture ended,
the last hover position, or the origin before any event) to the press point, so the frame of a
press reported that jump as movement. It now sets `position` and leaves `delta` as it was. A
`pointerDown` while the pointer is already down, `pointerMove` (hover included) and `pointerUp` add
their movement as before. `InputManager.pointer` goes through `pointerDown`, so it changes the same
way.
