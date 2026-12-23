---
'@flare-engine/assets': patch
---

`parseAseprite` now reads a frame tag whose direction is `pingpong_reverse`, the fourth direction Aseprite exports. Such a tag was played forward, like any direction the parser did not know: a tag over frames 0 to 2 gave `[0, 1, 2]`. It now gives `[2, 1, 0, 1]`, which is `pingpong` started from the last frame. `forward`, `reverse` and `pingpong` tags are read as before, and any other value still plays forward.

<!-- symbols-ok: pingpong_reverse -->
