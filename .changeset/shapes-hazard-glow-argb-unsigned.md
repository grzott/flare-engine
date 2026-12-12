---
'@flare-engine/shapes': patch
---

**Fixed:** `hazardGlowArgb()` now returns `0x99e84b2a` (`2582137642`). It used to return the same 32
bits as a signed integer, `-1712829654`, because its alpha byte `0x99` sets the top bit of the
bitwise OR that builds the value. Code that compares the result with `0x99e84b2a`, uses it as a map
key or prints it as hex now gets the unsigned value. The painted colour is unchanged: the colour
conversion reads both forms as the same four channels. `friendlyGlowArgb()` gets the same unsigned
conversion and still returns `0x406fa66b`.
