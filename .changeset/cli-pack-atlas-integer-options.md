---
'@flare-engine/cli': patch
---

**Fixed:** `flare pack-atlas` rejects a `--padding` or `--max-size` that is not a whole number
written in digits. `--padding 4px` used to pack with padding 4, `--max-size 2048.5` with a limit of
2048, and a negative such as `--padding -3` was accepted; each now fails with
`invalid integer: <value>` before the input directory is read, as a non-numeric value already did.
Digits too large to be an exact integer, such as `9007199254740993`, fail the same way.

**Fixed:** `flare pack-atlas --max-size 0` fails with
`invalid --max-size: 0 (expected an integer of at least 1)`. `--padding 0` is still accepted.
