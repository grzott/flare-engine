---
'@flare-engine/math': minor
---

**Breaking:** `springIn`, `springOut` and `springInOut` are removed (#176, ADR-0012 row 5). They
were `@deprecated` since 0.4.19. `@flare-engine/math` no longer exports them, so importing one fails
to compile, and untyped code reads `undefined`. They were Back curves under a second name, not
damped springs.

**Migration:** replace `springIn` with `easeInBack`, `springOut` with `easeOutBack` and
`springInOut` with `easeInOutBack`. The first two return the same values, because the removed
functions called them. `easeInOutBack` is the same curve as `springInOut` and returns the same
values across `[0, 1]`, except that the two round differently where the result is subnormal (`t`
below about `6e-155`). Far outside that range, around `t = -2e102`, `easeInOutBack` overflows to
`-Infinity` a little sooner than `springInOut` did.
