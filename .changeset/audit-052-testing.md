---
'@flare-engine/testing': patch
---

`serializeScene` now copies component data. A snapshot held the world's own component objects, so when a system changed a component in place, every earlier snapshot of that world changed with it, and `snapshotsEqual` on a before and an after snapshot of the same world returned `true`. A snapshot now keeps the values it was taken with.

The copy covers plain objects, arrays and typed arrays (a `Buffer` included), at any depth. A function, a class instance, a `Date`, a `Map` or a `Set` is still kept by reference. A value that refers to itself is copied with that shape.

`snapshotsEqual` now compares values that refer to themselves. It walks each pair of objects once. Before, comparing two such values overflowed the stack unless both snapshots held the very same object, as two snapshots of one world did. Comparing data without such references is unchanged.

<!-- symbols-ok: Date, Map, Set, Buffer -->
