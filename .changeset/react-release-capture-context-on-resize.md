---
'@flare-engine/react': patch
---

On the web, `GameView` now releases the WebGL context of its scene capture when the view changes size. Before, each new size left one context behind. A browser keeps a limited number for a page (16 in Chrome) and then takes the oldest away, so resizing a window could blank the game for a moment or break another canvas on the page.

While the size is changing, as when a window edge is dragged, `GameView` keeps showing the last frame, scaled to the new size, and draws at the new size once it has stayed the same for two frames, or after 10 frames at the latest. Before, it built a new drawing surface on every change.
