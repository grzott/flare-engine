---
'@flare-engine/assets': patch
---

**Fixed:** `decodeImage` returns `null` when `Skia.Data.fromBytes` or
`Skia.Image.MakeImageFromEncoded` throws, as its documentation already said. Previously the throw
escaped to the caller. A caller that caught it must check for `null` instead; the thrown value is
not reported.
