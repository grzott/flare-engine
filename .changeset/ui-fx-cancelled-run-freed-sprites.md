---
'@flare-engine/ui-fx': patch
---

On React Native, a grain run (`disintegrate`, or `shatter` with a rectangular mesh) or a `dust` run
with `grainsAtFront` above 0 that was cancelled, or ended by its host unmounting, could have its
frame callback write the pool sprites it had claimed after the host freed them (#628). The frame
callback stopped itself only when the effect ran out, so a frame between the free and the layer's
unmount still wrote the range.

Each run now carries an ended flag that the host sets before it frees the sprites, and both frame
callbacks return on it. A `dust` run returns on it with or without grains. Found by reading the
code and reproduced in the unit tests; it has not been observed on a device.

`NativeRunState`, the type of a native layer's `run` prop, gains the field `ended`. No other
exported symbol or signature changes.

<!-- symbols-ok: NativeRunState, grainsAtFront -->
<!-- `NativeRunState` is exported by the `./fx` entry under the `react-native` condition, and
`grainsAtFront` is an option of `dust`; the symbol check resolves neither. -->
