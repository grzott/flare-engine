---
'@flare-engine/render-web': patch
---

**Fixed:** `loadCanvasKit` rejects when the server answers the wasm request with a status that is
not 2xx. The rejection is an `Error` naming the URL and the status, for example
`loadCanvasKit: GET /canvaskit.wasm returned 404`. Before, the response body (an error page, say)
was handed to CanvasKit as the wasm binary and `onProgress(1)` was reported; if CanvasKit refused
those bytes, the loader requested the same URL a second time through CanvasKit's own loader and the
caller got that attempt's outcome. Now the URL is requested once, `onProgress` is not called, and
CanvasKit is not initialised. As with every failed load, the rejection is not cached, so a later
call retries. A 2xx response loads as before.
