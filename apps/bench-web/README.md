# bench-web

Headless CanvasKit runner for the render microbench suite, driven by Playwright
(`bun run bench:web`, see `scripts/run.ts`). Private app, not published.

## On-device Android lane

`bun run bench:web:android` runs the same 18 render scenarios on a USB-attached Android phone. It
appends `benchmarks/results/web-android-history.ndjson` and rewrites the gitignored
`web-android-latest.json` sidecar; the published `web-android.json` is written only by
`bun run bench:web:promote --lane android --runs N`, so one capture can never replace a folded
window with a single run.

**Requirements**

- Exactly one device listed as `device` in `adb devices`. The lane refuses zero, and refuses to pick
  between several — a capture that silently chose a phone has provenance nobody can check. States
  other than `device` (`unauthorized`, `offline`, `no permissions`) are ignored, so an unaccepted RSA
  prompt reads as "no device" up front rather than failing mid-capture.
- USB debugging enabled and the RSA prompt accepted.
- Screen unlocked and Chrome in front for the whole run: about a minute on a cool phone, longer on
  a warm one.

**How it connects.** The bench server runs on the host; `adb reverse tcp:<port> tcp:<port>` makes
`localhost:<port>` on the phone resolve back to it. The driver then attaches to the phone's Chrome
through its `@chrome_devtools_remote` abstract socket via `adb forward` + `connectOverCDP`.

Chrome is **attached to, never launched.** `playwright._android`'s `launchBrowser()` was tried first
and hangs indefinitely against retail Chrome here. Because the browser belongs to whoever is holding
the phone, the driver closes only the page it opened; the CDP session close leaves Chrome running
with its pid intact (verified on-device). Both adb tunnels are removed on the way out, including
after a failure.

**The page is touched, and its cores are recorded.** Chrome keeps a page's main thread off the
phone's fastest cores unless the page is loading or was touched in the last 2 s, and Android lowers
those cores' clock as the phone warms, long before it reports throttling. Either one moves a row
without the engine changing. So the driver:

- taps the page once a second, the state a player's touches put it in,
- holds each scenario back until the page may use the fastest cores and their clock is not capped,
- stores with each row the cores the page was allowed and the row's median clock cap (`cores`).

`bench:web:promote --lane android` refuses a window in which a row's cores changed or left out the
fastest ones, or its clock cap fell more than 10% below their top clock. If it refuses for the
clock, the phone was too warm: let it cool and capture a new window. Do not switch Chrome's feature
off to get the fast cores: players have it on.

**The window's thermal range is published, not the last capture's.** A folded row keeps the newest
capture's own `thermal` reading. Beside the rows, the fold writes `thermalWindow` to
`web-android.json`: the highest throttling status and the lowest and highest battery temperature
either side of every folded capture. That is what `bun run bench:md` publishes for the lane. A
baseline folded before this was recorded has no `thermalWindow`, and for it the published range is
still the newest capture's.

**Provenance comes from the hardware.** `ro.product.model` / `ro.product.device` / `ro.soc.model` /
`ro.build.version.release` are read via `getprop` at capture time and recorded on every row, so a
capture names the phone it actually ran on. The driver also refuses to write a result whose
`UNMASKED_RENDERER_WEBGL` reads as a software rasterizer — the same guard the desktop GPU lane uses.

**Known flake — and the exit code is not a reliable success signal because of it.** Bun panics with
`integer overflow` during process teardown, *after* every result file has been written. Measured
frequency across 17 runs on this machine: **CPU-raster 4/5, Android 1/7, desktop GPU 0/5** — so it
is common on the long-lived CPU-raster lane and rare elsewhere, not the one-off it first looked
like. It is a Bun bug by its own crash message, and it cannot cost a capture (the writes precede
teardown). Check for the written result files rather than trusting `$?`; a wrapper that gates on
exit status alone will report false failures on the CPU-raster lane most of the time.

## What a capture records about its conditions

Every capture, on all three lanes, records the commit and whether the tree was dirty (`gitDirty`):
uncommitted edits under `packages`, this app's `src` and `scripts`, or the three
`benchmarks/src` files the page imports. The two desktop lanes also record the Windows power plan,
the capture's CPU affinity mask and the host's physical and logical core counts.

`bun run bench:web:promote` refuses a window that holds:

- a capture taken from a dirty tree, since it names a commit that does not contain the code it ran,
- a desktop capture taken under the Power saver plan,
- a desktop capture that ran unpinned on a CPU with performance and efficiency cores,
- captures whose `host` differs: two machines, or a phone whose Android version changed.

So capture from a clean tree, and on such a CPU pin the capture to the performance cores.
`bun run bench:pinned` pins the node lane only; a web capture is pinned by the shell that starts
it, and the child processes inherit the mask:

```
cmd /c "start /affinity ffff /b /wait bun run bench:web"
```

In Git Bash write `cmd //c`. `ffff` is the mask for 8 performance cores with two threads each: one
bit per performance-core thread, `2 x (logical processors - cores)` of them, the derivation
`benchmarks/scripts/bench-pinned.mjs` uses. The same line with `bench:web:gpu` pins the GPU lane.

The fold is the first place that refuses, and by then the window is captured. So the capture
warns of the first three conditions itself, before it starts and again when it ends, and prints
the pin command with the mask worked out for the host. It warns and goes on: a capture nobody
means to fold may run from a dirty tree. What a capture did not record is not judged: captures
older than these fields still fold.

## TestingBot probe

`scripts/testingbot-probe.mjs` verifies the owner's TestingBot account/plan/device catalogue
**before** any TestingBot CI workflow, device matrix, or scenario wiring is written — the
required first step per `docs/plans/perf-measurement-2026-07.md` §11.7 (the "B21 ordering"): a
previous device lane in this project failed at exactly this step, silently, for eleven days.

The account is known to cover native Android device runs (used by a different repo). What is
unknown, and what this script answers, is whether the same account's plan also covers
real-browser (Selenium/WebDriver) automation — desktop and mobile — which bench-web needs.

Run it with Node (not Bun):

```
$env:TESTINGBOT_KEY="<your-testingbot-key>"
$env:TESTINGBOT_SECRET="<your-testingbot-secret>"
node apps/bench-web/scripts/testingbot-probe.mjs
```

It runs two checks, because one endpoint cannot answer the B21 question alone:

1. `GET /v1/browsers` — the public browser/device catalogue. TestingBot documents this as its
   one *unauthenticated* endpoint, confirmed directly (an unfiltered request 200s with or
   without valid credentials). Classifies the returned records into desktop browsers / mobile
   browsers (with a real-hardware sub-count) / native-device-only entries, prints a short
   sample, and reports whether Chrome is present. This proves the grid *advertises* these
   browsers — it does **not** prove the account can use them.
2. `GET /v1/user` — genuinely auth-gated (401 without valid credentials). A 401 here with
   credentials set means the key/secret pair is wrong, distinct from a network failure. A 200
   means the credentials are valid for this account; the response is inspected generically
   (every top-level field listed, anything key/secret/password/token/auth-named redacted
   unconditionally) since its real shape has never been observed by this script, and any
   field that looks plan/entitlement-related by name is called out — or the script says
   plainly that plan tier is not exposed, rather than guessing.

The final verdict keeps these three claims separate: what the public catalogue proves, what the
authenticated call proves, and what neither proves — that a real-browser session will actually
start under this plan, which only the TestingBot dashboard or one real session launch can settle.

Credentials are read from `TESTINGBOT_KEY` / `TESTINGBOT_SECRET` in the environment only; the
script never prints, logs, writes, or caches them anywhere. See the file's header comment for
the full investigation notes (the `?type=` query param, the catalogue's actual record shape, the
real-vs-emulated-device distinction, and the sensitive-field redaction rule).
