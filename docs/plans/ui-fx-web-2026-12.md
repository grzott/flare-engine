# UI FX web effects layer: design, part 1 (2026-12-22)

- **Status:** proposed. Merging this file approves it. The date to approve by is 2027-01-05.
- **Covers:** the web work of 0.5.3 and 0.5.4, which is #690, #688, #697, #1006, #689 and step 3 of
  #1014. The other sub-issues of epic #699 get part 2 in February.
- **Base design:** [ui-fx-2026-11.md](ui-fx-2026-11.md). This file only adds to it.
- **Evidence:** §1. Line numbers are at `85b7c552`.

Every change here is an addition that ships as a `patch`. A page that sets none of the new options
draws what it draws today, with one exception, named in §7.

| Section | Issue | Release | New public surface | Path |
| --- | --- | --- | --- | --- |
| §2 | #690 enter on view | 0.5.3 | `enterOn` on `./dom` components and `FlareList` | Web Animations |
| §3 | #688 load CanvasKit early | 0.5.3 | `preload` on the web `FlareFxHost`, `useFlareFxKit()` | none |
| §4 | #697 collapse, round trip | 0.5.4 | `collapse()`, `roundTrip()`, `physics.heap` | CanvasKit overlay |
| §5 | #1006 endless strip | 0.5.4 | `FlareStrip` in `./dom` | Web Animations |
| §6 | #689 theme option | 0.5.4 | `theme` on the `./dom` `FlareProvider` | CanvasKit overlay, live `emerge` |
| §7 | #1014 step 3 | with #1014 | `./dom.css` | static CSS |

---

## 1. What was measured

Throwaway pages built from `src` for production and hydrated from server markup, on 2026-12-22, in
Playwright's headless Chromium 159, Firefox 159 and WebKit 27.2 on Windows. No phone and no real
Safari was tested.

**Hiding off-screen elements at hydration.** 30 sections, 3 in view at the top of the page.

| How the hidden start is decided | Flash at the top | Hydrated at 3,000 px | Scrolling 350 px a frame while hydrating |
| --- | --- | --- | --- |
| Hide every element, then observe (control) | WebKit in one of two runs | all three engines | 12 of 12 loads, each engine |
| In the observer's first callback | none | none | 0 of 12, each engine |
| From a rect read in the layout effect | none | none | 0 of 12, each engine |

- Each of the 27 hidden sections played exactly once as it scrolled in.
- Chromium reported a layout shift of 0. The other two engines do not report layout shift.
- Reading rects cost 0-5 ms for the 30 sections. The observer forces no layout.
- With print media on, all 27 hidden sections stayed hidden. Chromium fires `beforeprint` when it
  prints.
- Tabbing to a link in a hidden section showed it, in Chromium and Firefox. WebKit does not tab to
  links by default, so that is not tested.

**A strict Content-Security-Policy.** Everything `'self'` only, no `'unsafe-inline'`, no nonces.

| Finding | Engines |
| --- | --- |
| `style` attributes in served markup are blocked, and hydration does not put them back: the tooltip's anchor stayed `inline`, and an app's own `style` prop on a `FlareDiv` was lost | all |
| Styles set through `element.style`, and constructed style sheets, work | all |
| `setAttribute('style')` and `<style>` elements are blocked | all |
| `./dom` itself logs no other violation | all |
| `./fx` needs `'wasm-unsafe-eval'` in `script-src`; without it the preset plays its fallback | all |
| Without `data:` in `img-src` the capture is **blank, and the overlay still takes over**: the element vanishes with neither its effect nor its fallback | all |
| Without `blob:` in `connect-src` one violation is logged, and CanvasKit starts all the same | all |

**Other facts the sections rest on.**

- **An effect waits for CanvasKit.** With the binary delayed by 3 s, a pressed button did nothing for
  3.3-3.5 s and then played its snapshot exit, in all three engines. #688 says the live fallback
  plays meanwhile. It does not: `run` awaits the kit (`packages/ui-fx/src/web/fx-runtime.ts`).
- **`visibility: hidden` drops focus.** A focused button hidden that way lost focus in all three
  engines and took no click. Held at opacity 0 by an animation, it kept both.
- **A floor collapse makes a line, not a pile.** Grains do not rest on each other. A 160 by 48 px
  button makes 864 grains. With no force, the 5th to the 95th percentile of them ended at the height
  of the floor. With the default force, the same share spread over 650 px.
- **The FX host's own code is 17.7 KB gzipped** in the page's first load, as #688's comment says.

---

## 2. Enter on view (#690)

### API

```ts
interface EnterOnView {
  /** How much of the element has to be in view, 0..1. Default 0. */
  threshold?: number;
  /** Grows or shrinks the viewport, as an observer's `rootMargin`. Default '0px'. */
  margin?: string;
  /** Play again each time the element comes back into view. Default false. */
  repeat?: boolean;
}

enterOn?: 'mount' | 'view' | EnterOnView; // default 'mount', which is today's behaviour
```

It sits beside `exitOn`, on every `./dom` component and on `FlareList`. It is not on the native
entry: `./dom` components take `FlareElementOptions` plus this.

### Behaviour

1. **A served element is never hidden while it is in view.** The first observer callback decides. An
   element wholly outside the viewport is held hidden. Any other counts as entered, plays nothing,
   and does not call `onEntered`, as a served element today.
2. **An element mounted in the browser** is held from its layout effect, before its first paint. If
   the first callback finds it in view, it plays at once.
3. **The hold is opacity 0 and nothing else**, set by the element's driver. The preset's transform is
   not applied, so the box the observer watches does not move. The text stays in the accessibility
   tree and in find-in-page, and focus can reach it.
4. **`repeat`** holds the element again once it is wholly out of view. Callbacks that arrive while
   the enter plays are ignored, because the transform moves the box.
5. **Printing** releases every hold on `beforeprint`.
6. With JavaScript off, or before it runs, the page shows everything. No inline script is needed.

**The trap to avoid.** The decision to hide must use the bare viewport, never `margin` or
`threshold`. With a margin of -10%, an element in the bottom tenth of the screen would count as out
of view and vanish in front of the reader. So a new element is first observed with no margin, and
moves to the observer with its own options after that callback.

### One observer

The provider holds one `IntersectionObserver` per distinct pair of margin and threshold, made on
first use. A page that uses one setting has two: the bare one and its own. §3 and §5 reuse the bare
one.

### Lists

`FlareList enterOn="view"` observes each row. Rows that come into view in the same callback are
staggered by `stagger`, in document order, counting from 0 for each callback. Served rows take part,
which they cannot today. `animateInitial` keeps its meaning and is ignored with `enterOn="view"`.

### Limits

- A **snapshot** `enter` plays its live fallback with `enterOn="view"` for now. A capture copies the
  element's computed opacity, so a held element would be captured blank. #1029 (gather) solves it.
- `progress` wins over `enterOn`, with one warning in development.
- **Reduced motion:** nothing is ever held. If it is switched on later, every hold is released.
- **Cost:** one paused animation per held element. The build measures compositor layers with 30 held
  sections; if the browser keeps a layer for each, the hold moves to an inline `opacity`.

### Tests

End to end, in three engines: 30 served sections, each playing once; the three hydration cases of §1
with the same flash detector, and the hide-all control still caught by it; JavaScript off; print;
focus into a held section; reduced motion; a staggered served list.

---

## 3. Load CanvasKit early (#688)

### API

```ts
preload?: 'none' | 'interaction' | 'idle' | 'visible'; // on FlareFxHost, default 'none'

function useFlareFxKit(): {
  state: 'idle' | 'loading' | 'ready' | 'failed';
  /** Start loading now. Resolves with whether the kit is ready. */
  load(): Promise<boolean>;
};
```

| Mode | Starts the load |
| --- | --- |
| `'none'` | on the first snapshot effect, as today |
| `'interaction'` | on the first `pointerdown`, `keydown`, `wheel` or mouse `pointermove` |
| `'idle'` | after the `load` event, in an idle callback |
| `'visible'` | when an element with a snapshot `enter`, `exit` or `press` comes within 200 px of the viewport |

- `scroll` is not an interaction: the browser fires it by itself when it restores a position.
- The interaction handler only schedules the load, so the interaction's own frame does not pay.
- `'visible'` cannot see presets given to `play()`. A page that uses those calls `load()`.
- With reduced motion on, no mode loads anything. With the browser's data-saver on, `'idle'` and
  `'visible'` behave as `'interaction'`.
- A failed load can be tried again: `loadCanvasKit` already forgets a rejected one.

### An effect while the kit loads

Today the element waits, unchanged, for as long as the load takes. The binary is 3.15 MB gzipped,
which is 2.5 s at 10 Mbit/s, and a button that does nothing for that long reads as broken.

**Decision:** with any `preload` but `'none'`, an effect that starts before the kit is ready plays its
live fallback at once. With `'none'` it waits as today, because an app that never preloads would
otherwise never see its first effect.

So with `'interaction'`, the first press on a fast page usually plays the fallback, and later ones
play the sand. That is the honest limit of a page that may not load CanvasKit up front.

### The host's 17.7 KB

`FlareFxHost` becomes a thin shell: the context, the canvas root and a `run` that imports the runtime
and the effects on first use, or with the preload. A run is asynchronous before its handoff already,
so callers see no difference. This is a second pull request under #688. If it grows past `size:m`, it
becomes an issue of its own.

### Tests

End to end: each mode requests the binary when the table says and not before; `state` goes through
its values; a press during a delayed load plays the fallback at once with `'interaction'` and waits
with `'none'`; the first press 5 s after an idle preload draws on the overlay. Largest contentful
paint with `'idle'` stays within the noise of `'none'` over ten loads, in Chromium.

---

## 4. Collapse and round trip (#697)

### API

```ts
collapse(opts?): DisintegratePreset & PresetCommon;
roundTrip(preset?, { hold?: number, back?: number }): DisintegratePreset & PresetCommon;
```

`collapse()` is `disintegrate()` with tuned values: no outward force, a downward sweep, and
`collide: 'floor'`. `roundTrip()` takes `collapse()` unless it is given another `shatter` or
`disintegrate`, plays it, holds for `hold` seconds (0.25) and rebuilds the element in `back` seconds
(0.5).

```tsx
const fx = useFlareFx<HTMLButtonElement>();
<FlareButton
  ref={fx.ref}
  onClick={() => {
    send();
    void fx.play(roundTrip());
  }}
/>;
```

The action runs in the page's own `onClick`, at the press. ui-fx never delays it.

### The pile

**Decision:** add `physics.heap?: number`, 0..1, default 0. It gives each grain its own floor, so that
grains come to rest in a mound `heap` times the element's height, highest in the middle. It is set
once when the run starts and costs one more float per grain. At 0 every pose is what it is today, bit
for bit.

The alternative is to accept the flat line of §1 and tune around it. That needs no engine change, but
it reads as the element melting, not as sand. The collision code is shared with native, so `heap`
works there too and the node benchmark lane has to be recaptured, as for any ui-fx change.

### The way back

The run maps its time: forward to the end, held, then backwards. `rewind` already gives the forward
pose at any earlier time from checkpoints, so no second capture and no second simulation is needed.
An optional field on the two fragment presets carries it: `returns?: { hold: number; back: number }`.
`presetDuration` includes it.

Three things differ from other runs:

1. **The element is hidden by opacity, not `visibility`**, so that it keeps focus and stays clickable
   (§1).
2. **The element is shown again when the run ends.** After any other `play` of a snapshot preset it
   stays hidden, because only an enter's end reveals it.
3. **The run follows the element.** The overlay is fixed to the window, so after a scroll event the
   run measures its element again. Other exits leave the page and do not need this.

A press during a round trip runs the action again and does not restart the animation: that `play`
resolves `false`. If the button's label changes meanwhile, the old label is what rebuilds, and the new
one appears at the end.

### Colours and reduced motion

- Grains are cut from the capture, so they have the button's own colours on any page. Neither preset
  has a default colour, so neither depends on §6.
- **Reduced motion, or no kit:** `collapse` fades out. `roundTrip` dips to 0.6 opacity and back in
  0.24 s, with no movement, and never leaves the button hidden.

### Tests

Unit: `heap: 0` gives today's poses exactly; with a heap no grain ends below the floor; the round trip
ends on the home pose. End to end on a `FlareButton` in three engines: the action runs before the
animation, focus never leaves the button, it can be clicked during and after, and the reduced form
ends visible. The README shows each with a recording.

---

## 5. Endless strip (#1006)

### API

```tsx
<FlareStrip
  items={images}
  keyOf={(image) => image.id}
  render={(image) => <img src={image.src} alt={image.alt} />}
  speed={40} // px per second
  gap={16} // px
  direction="left"
  paused={paused} // the page's own button sets this
/>
```

`paused` is a plain controlled prop. The page owns the button and its state, and #685 joins later by
adding one more reason to pause.

### How it moves

- One Web Animation on the track, `transform` only, from 0 to minus one set's width, endless and
  linear. The distance is a percentage of the track, so a resize or a late image cannot open a seam.
- A `ResizeObserver` keeps the speed in pixels constant by changing the duration, not the position.
- **The server renders one set.** After hydration, copies are added after it, inside the clipped row,
  as many as the width needs plus one. Nothing that was painted moves.
- Copies are `aria-hidden` and `inert`: out of the accessibility tree and the tab order.

### When it stands still

| Reason | Effect |
| --- | --- |
| `paused` | stops on the current frame |
| Mouse over the strip | same; a touch does not count |
| Keyboard focus inside | same, and the strip moves so that the focused item is in view |
| Out of view, or a hidden tab | same |
| Reduced motion | no animation and no copies: a still row that scrolls by hand |

Pausing on hover alone does not meet WCAG 2.2.2, so the README says that a page must show a button.

### Two consequences

- **An inert copy takes no click.** A visitor will click one, because a copy looks like the item. The
  strip needs `onItemClick(item, key)`, which finds the item from the pointer's position. That belongs
  to #1030, the featured slot, which is what needs it.
- **The row needs its layout before hydration**, or the served images stack and then jump. That is
  what `dom.css` (§7) is for.

### Tests

End to end with eight images at 390 and 1,440 px: no gap at the loop point, sampled every frame across
two loops; no layout shift in Chromium; each row of the table; copies missing from the accessibility
tree; the served page readable with JavaScript off.

---

## 6. Theme option (#689)

### API

```ts
theme?: 'light' | 'dark' | 'auto' | (() => 'light' | 'dark'); // on the ./dom FlareProvider
```

- Without it, nothing changes.
- `'auto'` reads the element's computed `color-scheme` when the effect starts. When that allows both,
  the system's preference decides; when it is `normal`, the answer is light.
- The function form is for a page that switches themes in script. #689 proposed a source with `get`
  and `subscribe`. Effects read the theme once, when they start, so nothing would ever subscribe.

### What it changes

Only two presets have a default colour:

| Default | Dark, as today | Light |
| --- | --- | --- |
| `dust` edge | `#ffffff`, added to the grain | `#2b2b2b`, mixed into the grain |
| `emerge` shadow | `#000` at 0.6 | `#000` at 0.3 |

- `iris` rings and the `emerge` sheen have no default colour, and a modal's black backdrop works on
  both themes. None of them changes.
- **The dust edge needs a different blend, not only a different colour.** The shader adds the edge to
  the grain, and adding a dark colour does nothing. On a light page it mixes instead. The effect
  signals that through the edge colour's alpha, which the shader does not read today, so the exported
  uniform layout stays as it is.
- The light values are a starting point. The build checks them on the fixture's two pages.

### Knowing a default from a choice

A factory writes `'#ffffff'` into the preset, so a page that asked for white looks like one that asked
for nothing. The two factories therefore also set an optional `themed: true` when the caller gave no
colour. It survives copying, `delay()` and JSON.

### Colours from the page

A snapshot preset's colour may be `var(--name)` or `var(--name, #hex)`, resolved against the element
when the effect starts. That is also the per-preset choice #689 asks for: a custom property already
follows the page's theme. Live `emerge` hands its colour to CSS, so any CSS colour works there today.

The resolved value has to be hex until #1031. Anything else draws white, as today, with one warning
in development that names the preset, the field and the value.

**Cost:** one `getComputedStyle` when an effect starts, and nothing per frame.

### Tests

End to end: `dust` and `emerge` on a light and a dark page, with and without the option, compared by
the pixels at the edge; a theme switch changes the next effect; `var()` resolves; without the option
the frames equal those of 0.5.3.

---

## 7. Styles in served markup (#1014, step 3)

Only the tooltip's anchor carries a `style` attribute in the markup served for closed components. A
strict policy blocks it, and nothing puts it back (§1). The strip (§5) would add more.

| Option | Under a strict policy | First paint | Cost to the page |
| --- | --- | --- | --- |
| `style` attributes, as today | blocked, lost | right without a policy | none |
| Styles set from script | works | wrong until hydration | none |
| A small style sheet | works | right | one import |

**Decision: script by default, and the style sheet for a right first paint.**

- No ui-fx component renders a `style` attribute of its own on the server. It is left out of the
  served and the hydrating render, and set in the next one.
- `@flare-engine/ui-fx/dom.css` holds the same rules, keyed by `data-flare-*` attributes, for the
  tooltip's anchor and the strip. It stays under 1 KB. A page that uses `FlareStrip` should import it;
  for the tooltip it is optional.
- This is a rule for every later component, not only these two.

**The one visible change of this design:** without the style sheet, a tooltip's anchor is `inline`
until hydration, where today it is `inline-block` from the first byte. Around a single button that
rarely shows. The changeset says so.

A `style` prop the app writes itself is the app's to avoid. The CSP section of the README (#1014,
step 1) says that.

**Two findings that change the rest of #1014:**

1. The documented policy for `./fx` needs `'wasm-unsafe-eval'` in `script-src`, `data:` in `img-src`
   and `'self'` in `connect-src`. `blob:` in `connect-src` only silences one report. "No violation
   reported" therefore needs either `blob:` in the policy or a loader that skips the blob URL.
2. A blank capture must play the fallback. When a policy blocks `data:` images, the element vanishes
   today. A capture with no visible pixel should count as failed, whatever the cause. This is a
   defect, and #1014 is where it was found.

---

## 8. Order of work

| Release | Order | Why |
| --- | --- | --- |
| 0.5.2, December 28 | #1014 with §7 and the blank capture | `dom.css` exists before the strip needs it |
| 0.5.3, January 14 | #690, then #688 | `preload="visible"` uses the observer of #690 |
| 0.5.4, January 21 | #689, then #697; #1006 at any time | both edit `core/presets.ts`; the strip touches neither |

#1015, in 0.5.2, releases an element once its enter has come to rest. #690 builds on that: a hold
is a new reason not to be at rest.

Each pull request adds its lines to `docs/design/api-specs.md`, the README and the `api/` reports. A
changed signature, such as that of `FlareComponent` in #690, needs a `Widens:` line in the changeset.

## 9. Decisions to approve

| | Decision | Alternative |
| --- | --- | --- |
| 1 | With `preload` set, an effect that starts too early plays its fallback at once (§3) | wait for the load, as today |
| 2 | Add `physics.heap` so that sand piles up (§4) | accept a flat line of grains |
| 3 | A press during a round trip does not restart it (§4) | restart from the pile |
| 4 | Served markup carries no `style` attribute, and `dom.css` is optional (§7) | require the style sheet, or keep the attributes |
| 5 | A theme function, without `subscribe` (§6) | the `get` and `subscribe` source #689 proposed |
