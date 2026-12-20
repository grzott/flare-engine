---
'@flare-engine/react': patch
---

`GameView` on the web draws again after the browser takes only its scene capture's WebGL context, as Chrome does on a page with more than 16 of them. The field used to stay blank while the game ran on (#605).
