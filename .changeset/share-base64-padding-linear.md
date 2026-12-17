---
'@flare-engine/share': patch
---

**Fixed:** `base64ToBytes` no longer takes quadratic time on a long row of `=` that is not at the
end of the input. It found the trailing padding with the regex `/=+$/`, which retries from every
`=` in such a row; it now steps back over the trailing `=` in a loop. Only malformed input was slow:
base64 from an image encoder has at most two `=`, at the end. The bytes returned are the same as
before for every input.
