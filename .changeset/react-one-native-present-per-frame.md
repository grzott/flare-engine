---
'@flare-engine/react': patch
---

`GameView` no longer presents each native frame twice. The captured scene image already redraws the canvas on the UI thread, and the loop's own redraw on top made that thread wait for a free buffer. On a Pixel 7 at 90 Hz the median frame interval of a nearly empty scene went from about 20 ms to about 11.5 ms. The web is unchanged.
