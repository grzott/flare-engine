---
'@flare-engine/render-web': patch
---

webpack can bundle `render-web` for a browser. `loadCanvasKit` held a `node:fs/promises` import for a runtime without `fetch`, and webpack stops a browser build on any `node:` import. Without `fetch`, CanvasKit's own loader now reads the file (#992).
