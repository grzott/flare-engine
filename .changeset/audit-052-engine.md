---
'@flare-engine/engine': patch
---

`createTier2Wiring` now reports a provider call that rejects. It called `track`, `submitScore` and `unlock` without keeping the promise they may return, so a provider that rejected, such as a leaderboard whose `submitScore` fails while the network is down, left an unhandled promise rejection that no caller could catch. The wiring still does not wait for the call, but a rejection is now passed to `console.error` with the name of the call, for example `[createTier2Wiring] leaderboards.submitScore() rejected`, followed by the error. A provider that returns nothing or a promise that resolves is called as before.

<!-- symbols-ok: submitScore -->
