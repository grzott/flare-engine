---
'@flare-engine/dynamics': patch
---

With sleeping on, a body woken by contact is held up by what it rests on in the step that wakes it. A sleeper's contacts with static and sleeping bodies are skipped while it sleeps, and the step that woke it went on without them: the woken body was solved against the body that hit it alone, so the impact drove it into its support. A half-5 box asleep on a floor, hit by an equal box that fell 75 px, ended that step 3.1 px inside the floor; with sleeping off the same drop peaks at 0.1 px.

`step` now collects the contacts again when a contact wakes a body, so the woken body meets the floor, or the sleeper under it, in that same step: the drop above peaks at 0.1 px. A woken stack still wakes one level per step, and a body woken this way wakes the sleepers it touches on the next step whatever its own speed.

Not with `sleep.steps: 1`. One quiet step puts a body to sleep there, so a woken body that its support holds under the thresholds sleeps again in the step that woke it, and wakes nothing under it. Three boxes asleep in a stack, hit from above by a fourth, used to wake on three steps in a row; with `steps: 1` only the top box now wakes, and the two under it hold it up asleep.

A world with sleeping on can settle along a slightly different path than before and fall asleep on a different step. A world with sleeping off is unchanged. A step in which a contact wakes a body tests the body pairs twice; no other step does.
