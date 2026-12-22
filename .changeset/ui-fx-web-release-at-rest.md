---
'@flare-engine/ui-fx': patch
---

On the web, an element that has come to rest no longer keeps the animations that brought it there. A live preset and the `press` pose are Web Animations on the element, and each used to stay on it, held at its end, after an enter or a press that was let go. Such an element kept a `transform` that moved nothing and an `opacity` of 1 over its own, so it stayed the containing block of its `position: fixed` descendants and a stacking context for as long as it was mounted.

Now the animations are cancelled when they run out with the element at rest: after an enter, after an exit that ran back to its start because the element came back, and after a press that was let go. The shadow of a live `emerge` goes with them. This holds for `./dom` and for the `.` entry on react-native-web. An exit, a `play()` that ends away from rest, an effect that follows `progress`, an interrupted effect and a held press keep their last pose, as before.

One thing looks different: an element with an `opacity` of its own below 1 shows it again once its enter has ended, where before the enter left it at 1.

The README says what an element is while it animates on the web, under "What an element is while it animates on the web". The end-to-end run has a new React DOM page, `?case=rest`, for an entered and a pressed `FlareDiv` around a fixed child (#1015).
